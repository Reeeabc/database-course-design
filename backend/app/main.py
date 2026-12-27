from datetime import date
import os
from typing import Annotated

from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import Field, StringConstraints
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from starlette.middleware.sessions import SessionMiddleware

from .api_common import InputModel, http_database_error, validate_merged_input
from .auth import Admin, User
from .config import (
    SESSION_MAX_AGE_SECONDS,
    SESSION_SECRET,
    SESSION_SECURE,
)
from .db import engine
from .projects import router as projects_router
from .security import MAX_PASSWORD_LENGTH, verify_password


app = FastAPI(title="科研项目管理系统 API", version="1.0.0")
app.add_middleware(
    SessionMiddleware,
    secret_key=SESSION_SECRET,
    session_cookie="research_session",
    max_age=SESSION_MAX_AGE_SECONDS,
    same_site="lax",
    https_only=SESSION_SECURE,
)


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
        raise http_database_error(error) from error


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
            values = validate_merged_input(DepartmentInput, {**dict(current), **changes})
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
        raise http_database_error(error) from error


@app.get("/api/researchers")
def list_researchers(user: User, include_project_stats: bool = False):
    stats_columns = ""
    stats_join = ""
    if include_project_stats:
        stats_columns = """,
                       COALESCE(stats.project_count, 0) AS project_count,
                       COALESCE(stats.total_budget, 0)::text AS total_budget"""
        stats_join = """
                LEFT JOIN (
                    SELECT leader_id, count(*) AS project_count, sum(budget) AS total_budget
                    FROM projects
                    GROUP BY leader_id
                ) AS stats ON stats.leader_id = researcher.id"""
    with engine.connect() as connection:
        rows = connection.execute(
            text(
                f"""
                SELECT researcher.id, researcher.employee_no, researcher.name,
                       researcher.department_id, department.name AS department_name,
                       researcher.title, researcher.email, researcher.phone,
                       researcher.joined_at{stats_columns}
                FROM researchers AS researcher
                JOIN departments AS department ON department.id = researcher.department_id
                {stats_join}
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
        raise http_database_error(error) from error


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
            values = validate_merged_input(ResearcherInput, {**dict(current), **changes})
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
        raise http_database_error(error) from error


app.include_router(projects_router)


@app.get("/api/dashboard")
def dashboard(user: User):
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as connection:
        summary = connection.execute(
            text(
                """
                SELECT count(*) AS project_count,
                       COALESCE(sum(project.budget), 0)::NUMERIC(12,2) AS total_budget,
                       count(*) FILTER (
                           WHERE closure.actual_end_date IS NOT NULL
                             AND closure.audit_passed IS NOT FALSE
                       ) AS closed_count,
                       count(*) FILTER (WHERE closure.audit_passed IS NULL) AS pending_audit_count,
                       count(*) FILTER (WHERE closure.audit_passed IS TRUE) AS passed_audit_count,
                       count(*) FILTER (WHERE closure.audit_passed IS FALSE) AS failed_audit_count
                FROM projects AS project
                LEFT JOIN closures AS closure ON closure.project_no = project.project_no
                """
            )
        ).mappings().one()
        departments = connection.execute(
            text(
                """
                SELECT department.id, department.name, count(project.project_no) AS project_count,
                       COALESCE(sum(project.budget), 0)::NUMERIC(12,2) AS total_budget
                FROM departments AS department
                LEFT JOIN projects AS project ON project.department_id = department.id
                GROUP BY department.id, department.name
                ORDER BY total_budget DESC, department.name
                """
            )
        ).mappings().all()
        level_counts = connection.execute(
            text("SELECT level, count(*) FROM projects GROUP BY level")
        ).all()
    return {
        "project_count": summary["project_count"],
        "total_budget": str(summary["total_budget"]),
        "closed_count": summary["closed_count"],
        "pending_audit_count": summary["pending_audit_count"],
        "audit_counts": {
            "pending": summary["pending_audit_count"],
            "pass": summary["passed_audit_count"],
            "fail": summary["failed_audit_count"],
        },
        "level_counts": dict(level_counts),
        "departments": [
            {
                "id": row["id"],
                "name": row["name"],
                "project_count": row["project_count"],
                "total_budget": str(row["total_budget"]),
            }
            for row in departments
        ],
    }
