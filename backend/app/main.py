from datetime import date
from decimal import Decimal
import os
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.engine import Connection
from starlette.middleware.sessions import SessionMiddleware

from .config import (
    SESSION_MAX_AGE_SECONDS,
    SESSION_SECRET,
    SESSION_SECURE,
)
from .db import engine
from .security import MAX_PASSWORD_LENGTH, verify_password


AuditStatus = Literal["pending", "pass", "fail"]
ProjectType = Literal["横向", "纵向"]
ProjectLevel = Literal["国家级", "省部级", "市级", "校级"]
Grade = Literal["优", "良", "中", "差"]

app = FastAPI(title="科研项目管理系统 API", version="1.0.0")
app.add_middleware(
    SessionMiddleware,
    secret_key=SESSION_SECRET,
    session_cookie="research_session",
    max_age=SESSION_MAX_AGE_SECONDS,
    same_site="lax",
    https_only=SESSION_SECURE,
)


class InputModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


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


class DepartmentInput(InputModel):
    code: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=60)
    office: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=300)


class DepartmentPatch(InputModel):
    code: str | None = Field(default=None, max_length=20)
    name: str | None = Field(default=None, max_length=60)
    office: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=300)


class ResearcherInput(InputModel):
    employee_no: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=30)
    department_id: int = Field(gt=0)
    title: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=30)
    joined_at: date | None = None


class ResearcherPatch(InputModel):
    employee_no: str | None = Field(default=None, max_length=20)
    name: str | None = Field(default=None, max_length=30)
    department_id: int | None = Field(default=None, gt=0)
    title: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=30)
    joined_at: date | None = None


class LoginInput(InputModel):
    username: str = Field(min_length=1, max_length=50)
    password: Annotated[
        str, StringConstraints(strip_whitespace=False, min_length=1, max_length=MAX_PASSWORD_LENGTH)
    ]


def _validate_web_url(value: str, field_name: str) -> None:
    if value and not value.startswith(("https://", "http://")):
        raise ValueError(f"{field_name} must be an http or https URL")


def _same_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if not origin:
        raise HTTPException(status_code=403, detail="请求来源缺失")

    allowed = {
        item.strip().rstrip("/")
        for item in os.getenv(
            "APP_ORIGIN", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if item.strip()
    }
    request_origin = origin.rstrip("/")
    if request_origin not in allowed:
        raise HTTPException(status_code=403, detail="请求来源不受信任")


def current_user(request: Request) -> dict:
    account_id = request.session.get("user_id")
    if not account_id:
        raise HTTPException(status_code=401, detail="请先登录")
    with engine.connect() as connection:
        row = connection.execute(
            text(
                "SELECT id, username, role, is_active FROM app_users WHERE id = :id"
            ),
            {"id": account_id},
        ).mappings().first()
    if not row or not row["is_active"]:
        request.session.clear()
        raise HTTPException(status_code=401, detail="登录状态已失效")
    return {"id": row["id"], "username": row["username"], "role": row["role"]}


def administrator(user: Annotated[dict, Depends(current_user)]) -> dict:
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="此操作仅限管理员")
    return user


User = Annotated[dict, Depends(current_user)]
Admin = Annotated[dict, Depends(administrator)]


@app.middleware("http")
async def protect_state_changes(request: Request, call_next):
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        try:
            _same_origin(request)
        except HTTPException as error:
            return Response(
                content='{"detail":"' + error.detail + '"}',
                status_code=error.status_code,
                media_type="application/json",
            )
    return await call_next(request)


def _http_database_error(error: IntegrityError) -> HTTPException:
    message = str(error.orig)
    if "foreign key" in message.lower() or "violates foreign key" in message.lower():
        return HTTPException(status_code=422, detail="所选部门、负责人或项目不存在")
    if "unique" in message.lower() or "duplicate key" in message.lower():
        return HTTPException(status_code=409, detail="编号或名称已存在")
    if "check constraint" in message.lower() or "violates check" in message.lower():
        return HTTPException(status_code=422, detail="数据不满足业务约束")
    return HTTPException(status_code=409, detail="数据冲突，请检查输入")


def _validate_merged_input(model: type[InputModel], values: dict) -> dict:
    try:
        return model.model_validate(values).model_dump()
    except ValidationError as error:
        raise HTTPException(
            status_code=422,
            detail=error.errors(include_context=False, include_input=False, include_url=False),
        ) from error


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


@app.get("/api/health")
def health():
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.post("/api/auth/login")
def login(request: Request, payload: LoginInput):
    username = payload.username
    password = payload.password
    with engine.connect() as connection:
        row = connection.execute(
            text(
                """
                SELECT id, username, password_hash, role, is_active
                FROM app_users WHERE username = :username
                """
            ),
            {"username": username.strip()},
        ).mappings().first()
    if not row or not row["is_active"] or not verify_password(password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="用户名或密码不正确")

    request.session.clear()
    request.session.update({"user_id": row["id"]})
    return {"username": row["username"], "role": row["role"]}


@app.get("/api/auth/me")
def me(user: User):
    return {"username": user["username"], "role": user["role"]}


@app.post("/api/auth/logout")
def logout(request: Request, user: User):
    request.session.clear()
    return {"status": "ok"}


@app.get("/api/departments")
def list_departments(user: User):
    with engine.connect() as connection:
        rows = connection.execute(
            text(
                "SELECT id, code, name, office, description FROM departments ORDER BY name"
            )
        ).mappings().all()
    return [dict(row) for row in rows]


@app.post("/api/departments")
def create_department(payload: DepartmentInput, user: Admin):
    try:
        with engine.begin() as connection:
            row = connection.execute(
                text(
                    """
                    INSERT INTO departments (code, name, office, description)
                    VALUES (:code, :name, :office, :description)
                    RETURNING id, code, name, office, description
                    """
                ),
                payload.model_dump(),
            ).mappings().one()
        return dict(row)
    except IntegrityError as error:
        raise _http_database_error(error) from error


@app.patch("/api/departments/{department_id}")
def update_department(department_id: int, payload: DepartmentPatch, user: Admin):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="请至少填写一项需要修改的内容")
    try:
        with engine.begin() as connection:
            current = connection.execute(
                text(
                    "SELECT code, name, office, description FROM departments "
                    "WHERE id = :id FOR UPDATE"
                ),
                {"id": department_id},
            ).mappings().first()
            if not current:
                raise HTTPException(status_code=404, detail="未找到该部门")
            values = _validate_merged_input(DepartmentInput, {**dict(current), **changes})
            assignments = ", ".join(f"{key} = :{key}" for key in values)
            row = connection.execute(
                text(
                    f"UPDATE departments SET {assignments}, updated_at = now() "
                    "WHERE id = :id RETURNING id, code, name, office, description"
                ),
                {**values, "id": department_id},
            ).mappings().first()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该部门")
        return dict(row)
    except IntegrityError as error:
        raise _http_database_error(error) from error


@app.get("/api/researchers")
def list_researchers(user: User):
    with engine.connect() as connection:
        rows = connection.execute(
            text(
                """
                SELECT researcher.id, researcher.employee_no, researcher.name,
                       researcher.department_id, department.name AS department_name,
                       researcher.title, researcher.email, researcher.phone,
                       researcher.joined_at
                FROM researchers AS researcher
                JOIN departments AS department ON department.id = researcher.department_id
                ORDER BY department.name, researcher.name
                """
            )
        ).mappings().all()
    return [dict(row) for row in rows]


@app.post("/api/researchers")
def create_researcher(payload: ResearcherInput, user: Admin):
    try:
        with engine.begin() as connection:
            row = connection.execute(
                text(
                    """
                    INSERT INTO researchers (employee_no, name, department_id, title,
                                             email, phone, joined_at)
                    VALUES (:employee_no, :name, :department_id, :title,
                            :email, :phone, :joined_at)
                    RETURNING id, employee_no, name, department_id, title, email,
                              phone, joined_at
                    """
                ),
                payload.model_dump(),
            ).mappings().one()
            department = connection.execute(
                text("SELECT name FROM departments WHERE id = :id"),
                {"id": row["department_id"]},
            ).scalar_one()
        return {**dict(row), "department_name": department}
    except IntegrityError as error:
        raise _http_database_error(error) from error


@app.patch("/api/researchers/{researcher_id}")
def update_researcher(researcher_id: int, payload: ResearcherPatch, user: Admin):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="请至少填写一项需要修改的内容")
    try:
        with engine.begin() as connection:
            current = connection.execute(
                text(
                    "SELECT employee_no, name, department_id, title, email, phone, joined_at "
                    "FROM researchers WHERE id = :id FOR UPDATE"
                ),
                {"id": researcher_id},
            ).mappings().first()
            if not current:
                raise HTTPException(status_code=404, detail="未找到该科研人员")
            values = _validate_merged_input(ResearcherInput, {**dict(current), **changes})
            assignments = ", ".join(f"{key} = :{key}" for key in values)
            row = connection.execute(
                text(
                    f"UPDATE researchers SET {assignments}, updated_at = now() "
                    "WHERE id = :id RETURNING id, employee_no, name, department_id, "
                    "title, email, phone, joined_at"
                ),
                {**values, "id": researcher_id},
            ).mappings().first()
            if not row:
                raise HTTPException(status_code=404, detail="未找到该科研人员")
            department = connection.execute(
                text("SELECT name FROM departments WHERE id = :id"),
                {"id": row["department_id"]},
            ).scalar_one()
        return {**dict(row), "department_name": department}
    except IntegrityError as error:
        raise _http_database_error(error) from error


@app.get("/api/projects")
def list_projects(
    user: User,
    q: str = Query(default="", pattern=r"^[^\x00]*$"),
    department_id: int | None = None,
    level: ProjectLevel | None = None,
    audit_status: AuditStatus | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=100),
    sort: Literal["created_desc", "project_no_desc", "name_asc", "budget_desc"] = "created_desc",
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
    where = " WHERE " + " AND ".join(filters) if filters else ""
    order_by = {
        "created_desc": "project.created_at DESC, project.project_no DESC",
        "project_no_desc": "project.project_no DESC",
        "name_asc": "project.name ASC, project.project_no DESC",
        "budget_desc": "project.budget DESC, project.project_no DESC",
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


@app.get("/api/projects/{project_no}")
def project_detail(project_no: str, user: User):
    with engine.connect() as connection:
        return _get_project(connection, project_no)


@app.post("/api/projects")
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
        raise _http_database_error(error) from error


@app.patch("/api/projects/{project_no}")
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
            values = _validate_merged_input(ProjectInput, {**dict(current), **changes})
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
        raise _http_database_error(error) from error


@app.put("/api/projects/{project_no}/closure")
def save_closure(project_no: str, payload: ClosureInput, user: Admin):
    values = payload.model_dump()
    audit_passed = {"pending": None, "pass": True, "fail": False}[values.pop("audit_status")]
    try:
        with engine.begin() as connection:
            exists = connection.execute(
                text("SELECT 1 FROM projects WHERE project_no = :project_no"),
                {"project_no": project_no},
            ).first()
            if not exists:
                raise HTTPException(status_code=404, detail="未找到该科研项目")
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
        raise _http_database_error(error) from error


@app.get("/api/projects/{project_no}/audit-history")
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


@app.get("/api/dashboard")
def dashboard(user: User):
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as connection:
        summary = connection.execute(
            text(
                """
                SELECT count(*) AS project_count,
                       COALESCE(sum(project.budget), 0)::NUMERIC(12,2) AS total_budget,
                       count(*) FILTER (WHERE closure.actual_end_date IS NOT NULL) AS closed_count,
                       count(*) FILTER (WHERE closure.audit_passed IS NULL) AS pending_audit_count
                FROM projects AS project
                LEFT JOIN closures AS closure ON closure.project_no = project.project_no
                """
            )
        ).mappings().one()
        departments = connection.execute(
            text(
                """
                SELECT department.name, count(project.project_no) AS project_count,
                       COALESCE(sum(project.budget), 0)::NUMERIC(12,2) AS total_budget
                FROM departments AS department
                LEFT JOIN projects AS project ON project.department_id = department.id
                GROUP BY department.id, department.name
                ORDER BY total_budget DESC, department.name
                """
            )
        ).mappings().all()
    return {
        "project_count": summary["project_count"],
        "total_budget": str(summary["total_budget"]),
        "closed_count": summary["closed_count"],
        "pending_audit_count": summary["pending_audit_count"],
        "departments": [
            {
                "name": row["name"],
                "project_count": row["project_count"],
                "total_budget": str(row["total_budget"]),
            }
            for row in departments
        ],
    }
