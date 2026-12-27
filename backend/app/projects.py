from datetime import date
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import Field, field_validator, model_validator
from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from .api_common import InputModel, http_database_error, validate_merged_input
from .auth import Admin, User
from .db import engine


router = APIRouter(prefix="/api/projects")

AuditStatus = Literal["pending", "pass", "fail"]
ProjectType = Literal["横向", "纵向"]
ProjectLevel = Literal["国家级", "省部级", "市级", "校级"]
Grade = Literal["优", "良", "中", "差"]

class ProjectInput(InputModel):
    name: str = Field(min_length=1, max_length=60)
    department_id: int = Field(gt=0)
    leader_id: int = Field(gt=0)
    start_date: date
    end_date: date | None = None
    main_member_count: int = Field(ge=1, le=32767)
    commissioning_org: str = Field(default="", max_length=60)
    project_type: ProjectType
    level: ProjectLevel
    discipline: str = Field(default="", max_length=20)
    contract_url: str = Field(default="", max_length=100)
    budget: Decimal = Field(ge=0, max_digits=8, decimal_places=2)

    @field_validator("contract_url")
    @classmethod
    def contract_url_is_web_link(cls, value: str) -> str:
        _validate_web_url(value, "contract_url")
        return value

    @model_validator(mode="after")
    def end_date_follows_start(self):
        if self.end_date and self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class ProjectPatch(InputModel):
    name: str | None = Field(default=None, max_length=60)
    department_id: int | None = Field(default=None, gt=0)
    leader_id: int | None = Field(default=None, gt=0)
    start_date: date | None = None
    end_date: date | None = None
    main_member_count: int | None = Field(default=None, ge=1, le=32767)
    commissioning_org: str | None = Field(default=None, max_length=60)
    project_type: ProjectType | None = None
    level: ProjectLevel | None = None
    discipline: str | None = Field(default=None, max_length=20)
    contract_url: str | None = Field(default=None, max_length=100)
    budget: Decimal | None = Field(default=None, ge=0, max_digits=8, decimal_places=2)


class ClosureInput(InputModel):
    actual_end_date: date | None = None
    completion_summary: str = Field(default="", max_length=20000)
    audit_status: AuditStatus = "pending"
    report_url: str = Field(default="", max_length=50)
    grade: Grade | None = None
    evaluation: str = Field(default="", max_length=20000)

    @field_validator("report_url")
    @classmethod
    def report_url_is_web_link(cls, value: str) -> str:
        _validate_web_url(value, "report_url")
        return value

    @model_validator(mode="after")
    def validate_closure_rules(self):
        if self.audit_status == "pass" and self.actual_end_date is None:
            raise ValueError("经费审计通过时必须填写实际结束日期")
        if self.audit_status == "fail" and (self.actual_end_date is not None or self.grade is not None):
            raise ValueError("经费审计未通过时，实际结束日期与结题评价必须为空")
        if self.actual_end_date is None and self.grade is not None:
            raise ValueError("未填写实际结束日期时不能评定结题评价")
        if (
            self.actual_end_date is None
            and self.audit_status == "pending"
            and self.grade is None
            and not self.completion_summary
            and not self.evaluation
            and not self.report_url
        ):
            raise ValueError("请至少填写一项结题或审计信息")
        return self


def _validate_web_url(value: str, field_name: str) -> None:
    if value and not value.startswith(("https://", "http://")):
        raise ValueError(f"{field_name} must be an http or https URL")


def _audit_status(audit_passed: bool | None) -> str:
    if audit_passed is None:
        return "pending"
    return "pass" if audit_passed else "fail"


def _api_audit_status(database_status: str) -> str:
    return {"待审": "pending", "通过": "pass", "未通过": "fail"}[database_status]


def _project_from_row(row) -> dict:
    if row is None:
        raise HTTPException(status_code=404, detail="未找到该科研项目")
    closure = None
    if row["closure_exists"]:
        closure = {
            "actual_end_date": row["actual_end_date"],
            "completion_summary": row["completion_summary"],
            "audit_status": _audit_status(row["audit_passed"]),
            "report_url": row["report_url"],
            "grade": row["grade"],
            "evaluation": row["evaluation"],
        }
    return {
        "project_no": str(row["project_no"]).strip(),
        "name": row["name"],
        "department_id": row["department_id"],
        "department_name": row["department_name"],
        "leader_id": row["leader_id"],
        "leader_name": row["leader_name"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "main_member_count": row["main_member_count"],
        "commissioning_org": row["commissioning_org"],
        "project_type": row["project_type"],
        "level": row["level"],
        "discipline": row["discipline"],
        "contract_url": row["contract_url"],
        "budget": str(row["budget"]),
        "closure": closure,
    }


_PROJECT_SELECT = """
    SELECT project.project_no, project.name, project.department_id,
           department.name AS department_name, project.leader_id,
           researcher.name AS leader_name, project.start_date, project.end_date,
           project.main_member_count, project.commissioning_org, project.project_type,
           project.level, project.discipline, project.contract_url, project.budget,
           (closure.project_no IS NOT NULL) AS closure_exists,
           closure.actual_end_date, closure.completion_summary, closure.audit_passed,
           closure.report_url, closure.grade, closure.evaluation
    FROM projects AS project
    JOIN departments AS department ON department.id = project.department_id
    JOIN researchers AS researcher ON researcher.id = project.leader_id
    LEFT JOIN closures AS closure ON closure.project_no = project.project_no
"""


def _get_project(connection: Connection, project_no: str) -> dict:
    row = connection.execute(
        text(_PROJECT_SELECT + " WHERE project.project_no = :project_no"),
        {"project_no": project_no},
    ).mappings().first()
    return _project_from_row(row)


@router.get("")
def list_projects(
    user: User,
    q: str = Query(default="", pattern=r"^[^\x00]*$"),
    department_id: int | None = None,
    level: ProjectLevel | None = None,
    audit_status: AuditStatus | None = None,
    closure_status: Literal["closed", "open"] | None = None,
    leader_id: int | None = Query(default=None, gt=0),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=100),
    sort: Literal["created_desc", "project_no_desc", "name_asc", "budget_desc", "pending_first"] = "created_desc",
):
    filters = []
    params: dict = {}
    if q.strip():
        filters.append("(project.name ILIKE :query OR project.project_no LIKE :query)")
        params["query"] = f"%{q.strip()}%"
    if department_id:
        filters.append("project.department_id = :department_id")
        params["department_id"] = department_id
    if level:
        filters.append("project.level = :level")
        params["level"] = level
    if audit_status:
        filters.append(
            "COALESCE(CASE WHEN closure.audit_passed IS NULL THEN 'pending' "
            "WHEN closure.audit_passed THEN 'pass' ELSE 'fail' END, 'pending') = :audit_status"
        )
        params["audit_status"] = audit_status
    if closure_status == "closed":
        filters.append("closure.actual_end_date IS NOT NULL AND closure.audit_passed IS NOT FALSE")
    elif closure_status == "open":
        filters.append("(closure.actual_end_date IS NULL OR closure.audit_passed IS FALSE)")
    if leader_id is not None:
        filters.append("project.leader_id = :leader_id")
        params["leader_id"] = leader_id
    where = " WHERE " + " AND ".join(filters) if filters else ""
    order_by = {
        "created_desc": "project.created_at DESC, project.project_no DESC",
        "project_no_desc": "project.project_no DESC",
        "name_asc": "project.name ASC, project.project_no DESC",
        "budget_desc": "project.budget DESC, project.project_no DESC",
        "pending_first": "(closure.audit_passed IS NULL) DESC, project.created_at DESC, project.project_no DESC",
    }[sort]

    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as connection:
        total = connection.execute(
            text(
                "SELECT count(*) FROM projects AS project "
                "LEFT JOIN closures AS closure ON closure.project_no = project.project_no"
                + where
            ),
            params,
        ).scalar_one()
        offset = (page - 1) * page_size
        rows = []
        if offset < total:
            rows = connection.execute(
                text(_PROJECT_SELECT + where + f" ORDER BY {order_by} LIMIT :limit OFFSET :offset"),
                {**params, "limit": page_size, "offset": offset},
            ).mappings().all()
    return {
        "items": [_project_from_row(row) for row in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/{project_no}")
def project_detail(project_no: str, user: User):
    with engine.connect() as connection:
        return _get_project(connection, project_no)


@router.post("")
def create_project(payload: ProjectInput, user: Admin):
    fields = payload.model_dump()
    try:
        with engine.begin() as connection:
            row = connection.execute(
                text(
                    """
                    INSERT INTO projects (
                        name, department_id, leader_id, start_date, end_date,
                        main_member_count, commissioning_org, project_type, level,
                        discipline, contract_url, budget
                    ) VALUES (
                        :name, :department_id, :leader_id, :start_date, :end_date,
                        :main_member_count, :commissioning_org, :project_type, :level,
                        :discipline, :contract_url, :budget
                    ) RETURNING project_no
                    """
                ),
                fields,
            ).scalar_one()
            project = _get_project(connection, str(row).strip())
        return project
    except IntegrityError as error:
        raise http_database_error(error) from error


@router.patch("/{project_no}")
def update_project(project_no: str, payload: ProjectPatch, user: Admin):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="请至少填写一项需要修改的内容")
    try:
        with engine.begin() as connection:
            current = connection.execute(
                text(
                    "SELECT name, department_id, leader_id, start_date, end_date, "
                    "main_member_count, commissioning_org, project_type, level, "
                    "discipline, contract_url, budget FROM projects "
                    "WHERE project_no = :project_no FOR UPDATE"
                ),
                {"project_no": project_no},
            ).mappings().first()
            if not current:
                raise HTTPException(status_code=404, detail="未找到该科研项目")
            values = validate_merged_input(ProjectInput, {**dict(current), **changes})
            closure_row = connection.execute(
                text("SELECT actual_end_date FROM closures WHERE project_no = :project_no FOR UPDATE"),
                {"project_no": project_no},
            ).mappings().first()
            if (
                closure_row
                and closure_row["actual_end_date"]
                and values["start_date"] > closure_row["actual_end_date"]
            ):
                raise HTTPException(status_code=422, detail="项目开始日期不能晚于实际结束日期")
            assignments = ", ".join(f"{key} = :{key}" for key in values)
            connection.execute(
                text(
                    f"UPDATE projects SET {assignments}, updated_at = now() "
                    "WHERE project_no = :project_no"
                ),
                {**values, "project_no": project_no},
            )
            project = _get_project(connection, project_no)
        return project
    except IntegrityError as error:
        raise http_database_error(error) from error


@router.put("/{project_no}/closure")
def save_closure(project_no: str, payload: ClosureInput, user: Admin):
    values = payload.model_dump()
    audit_passed = {"pending": None, "pass": True, "fail": False}[values.pop("audit_status")]
    try:
        with engine.begin() as connection:
            project_row = connection.execute(
                text("SELECT start_date FROM projects WHERE project_no = :project_no FOR SHARE"),
                {"project_no": project_no},
            ).mappings().first()
            if not project_row:
                raise HTTPException(status_code=404, detail="未找到该科研项目")
            if values["actual_end_date"] and values["actual_end_date"] < project_row["start_date"]:
                raise HTTPException(status_code=422, detail="实际结束日期不能早于项目开始日期")
            connection.execute(
                text(
                    """
                    INSERT INTO closures (project_no, actual_end_date, completion_summary,
                                          audit_passed, report_url, grade, evaluation)
                    VALUES (:project_no, :actual_end_date, :completion_summary,
                            :audit_passed, :report_url, :grade, :evaluation)
                    ON CONFLICT (project_no) DO UPDATE SET
                        actual_end_date = EXCLUDED.actual_end_date,
                        completion_summary = EXCLUDED.completion_summary,
                        audit_passed = EXCLUDED.audit_passed,
                        report_url = EXCLUDED.report_url,
                        grade = EXCLUDED.grade,
                        evaluation = EXCLUDED.evaluation,
                        updated_at = now()
                    """
                ),
                {**values, "project_no": project_no, "audit_passed": audit_passed},
            )
            project = _get_project(connection, project_no)
        return project
    except IntegrityError as error:
        raise http_database_error(error) from error


@router.get("/{project_no}/audit-history")
def audit_history(project_no: str, user: User):
    with engine.connect() as connection:
        exists = connection.execute(
            text("SELECT 1 FROM projects WHERE project_no = :project_no"),
            {"project_no": project_no},
        ).first()
        if not exists:
            raise HTTPException(status_code=404, detail="未找到该科研项目")
        rows = connection.execute(
            text(
                """
                SELECT id, old_status, new_status, changed_at
                FROM audit_history WHERE project_no = :project_no
                ORDER BY changed_at DESC, id DESC
                """
            ),
            {"project_no": project_no},
        ).mappings().all()
    return [
        {
            **dict(row),
            "old_status": _api_audit_status(row["old_status"]),
            "new_status": _api_audit_status(row["new_status"]),
        }
        for row in rows
    ]
