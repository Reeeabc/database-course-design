import asyncio
from contextlib import asynccontextmanager
from datetime import date
import json
import os
import re
import secrets
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import Field, StringConstraints, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from starlette.middleware.sessions import SessionMiddleware

from .account_management import invite_hash, matches_invite, router as accounts_router
from .api_common import (
    InputModel,
    http_database_error,
    validate_email_address,
    validate_merged_input,
)
from .auth import Admin, USER_CONTEXT_SELECT, User, serialize_user
from .auth_limits import IpLimit, LoginGuard
from .config import (
    DATABASE_URL,
    MAX_RESEARCHER_ACCOUNTS,
    REGISTER_INVITE_CODE,
    SESSION_MAX_AGE_SECONDS,
    SESSION_SECRET,
    SESSION_SECURE,
)
from .db import engine
from .projects import router as projects_router
from .realtime import RealtimeBroker
from .security import MAX_PASSWORD_LENGTH, hash_password, verify_password


ResearcherTitle = Literal["教授", "副教授", "讲师", "助教", "研究员", "副研究员"]
RESEARCHER_MIN_PASSWORD_LENGTH = 8
ADMIN_MIN_PASSWORD_LENGTH = 12
_USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_.-]+$")
_login_limit = IpLimit(30)
_register_limit = IpLimit(15)
_login_guard = LoginGuard()
# Keep password verification work comparable for unknown and existing usernames.
_dummy_hash = hash_password(secrets.token_hex(32))


realtime_broker = RealtimeBroker(DATABASE_URL)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await realtime_broker.start()
    try:
        yield
    finally:
        await realtime_broker.stop()


app = FastAPI(title="科研项目管理系统 API", version="1.0.0", lifespan=lifespan)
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


class ResearcherUpdateInput(InputModel):
    name: str = Field(min_length=1, max_length=30)
    department_id: int = Field(gt=0)
    title: ResearcherTitle | Literal[""] = ""
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=30)
    joined_at: date | None = None

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, value: str) -> str:
        return validate_email_address(value)


class ResearcherPatch(InputModel):
    name: str | None = Field(default=None, max_length=30)
    department_id: int | None = Field(default=None, gt=0)
    title: ResearcherTitle | Literal[""] | None = None
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=30)
    joined_at: date | None = None


class LoginInput(InputModel):
    username: str = Field(min_length=1, max_length=50)
    password: Annotated[
        str, StringConstraints(strip_whitespace=False, min_length=1, max_length=MAX_PASSWORD_LENGTH)
    ]


class RegisterInput(InputModel):
    invite_code: str = Field(default="", max_length=128, repr=False)
    username: str = Field(min_length=3, max_length=50)
    password: Annotated[
        str,
        StringConstraints(
            strip_whitespace=False,
            min_length=RESEARCHER_MIN_PASSWORD_LENGTH,
            max_length=MAX_PASSWORD_LENGTH,
        ),
    ]
    name: str = Field(min_length=1, max_length=30)
    department_id: int = Field(gt=0)
    title: ResearcherTitle
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=30)

    @field_validator("username")
    @classmethod
    def validate_username_format(cls, value: str) -> str:
        if not _USERNAME_PATTERN.fullmatch(value):
            raise ValueError("用户名仅支持字母、数字、下划线、短横线和点号")
        return value

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, value: str) -> str:
        return validate_email_address(value)


class ChangePasswordInput(InputModel):
    current_password: Annotated[
        str, StringConstraints(strip_whitespace=False, min_length=1, max_length=MAX_PASSWORD_LENGTH)
    ]
    new_password: Annotated[
        str, StringConstraints(strip_whitespace=False, min_length=1, max_length=MAX_PASSWORD_LENGTH)
    ]


class ProfileUpdateInput(InputModel):
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=30)

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, value: str) -> str:
        return validate_email_address(value)


class ProfilePatch(InputModel):
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=30)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    if not request.url.path.startswith("/api/auth/"):
        return await request_validation_exception_handler(request, exc)
    # FastAPI normally echoes the rejected input, including secrets in invalid bodies.
    detail = [
        {key: error[key] for key in ("loc", "type", "msg")} for error in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": detail})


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


@app.get("/api/events")
async def stream_events(request: Request, user: User):
    queue = realtime_broker.subscribe()

    async def event_stream():
        try:
            yield 'retry: 3000\nevent: connected\ndata: {"status":"ok"}\n\n'
            while not realtime_broker.is_stopped:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=25.0)
                except TimeoutError:
                    if await request.is_disconnected():
                        break
                    yield ": keepalive\n\n"
                    continue
                if event is None:
                    break
                yield f"event: change\ndata: {json.dumps(event, separators=(',', ':'))}\n\n"
        except asyncio.CancelledError:
            raise
        finally:
            realtime_broker.unsubscribe(queue)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/auth/departments")
def list_public_departments():
    with engine.connect() as connection:
        rows = connection.execute(
            text("SELECT id, code, name FROM departments ORDER BY name")
        ).mappings().all()
    return [dict(row) for row in rows]


@app.get("/api/auth/registration-config")
def registration_config(response: Response):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as connection:
        required = bool(REGISTER_INVITE_CODE) or invite_hash(connection) is not None
    return {"invite_required": required}


@app.post("/api/auth/register")
def register(request: Request, payload: RegisterInput):
    client_key = request.client.host if request.client else "unknown"
    _register_limit.check(client_key)
    with engine.connect() as connection:
        current_invite = invite_hash(connection)
    if not matches_invite(payload.invite_code, current_invite, REGISTER_INVITE_CODE):
        raise HTTPException(status_code=403, detail="注册邀请码无效，请向管理员确认")
    password_hash = hash_password(payload.password)
    try:
        with engine.begin() as connection:
            # Serialize the quota check and insertion across concurrent registrations.
            connection.execute(text("SELECT pg_advisory_xact_lock(18276, 1)"))
            if invite_hash(connection) != current_invite:
                raise HTTPException(status_code=403, detail="注册邀请码已更新，请向管理员确认")
            count = connection.execute(
                text("SELECT count(*) FROM app_users WHERE role = 'researcher'")
            ).scalar_one()
            if count >= MAX_RESEARCHER_ACCOUNTS:
                raise HTTPException(status_code=403, detail="注册名额已满，请联系管理员")
            row = connection.execute(
                text(
                    """
                    SELECT user_id, username, role, researcher_id, researcher_name,
                           employee_no, department_id, department_name
                    FROM register_researcher_account(
                        :username, :password_hash, :name, :department_id,
                        :title, :email, :phone
                    )
                    """
                ),
                {
                    "username": payload.username,
                    "password_hash": password_hash,
                    "name": payload.name,
                    "department_id": payload.department_id,
                    "title": payload.title,
                    "email": payload.email,
                    "phone": payload.phone,
                },
            ).mappings().one()
    except IntegrityError as error:
        raise http_database_error(error) from error

    request.session.clear()
    request.session.update({"user_id": row["user_id"]})
    return serialize_user(
        {
            **dict(row),
            "title": payload.title,
            "email": payload.email,
            "phone": payload.phone,
        }
    )


@app.post("/api/auth/login")
def login(request: Request, payload: LoginInput):
    _login_limit.check(request.client.host if request.client else "unknown")
    username = payload.username.strip()
    with _login_guard.attempt(username):
        with engine.connect() as connection:
            row = connection.execute(
                text(USER_CONTEXT_SELECT + " WHERE u.username = :username"),
                {"username": username},
            ).mappings().first()
        valid_password = verify_password(payload.password, row["password_hash"] if row else _dummy_hash)
        if (
            not row
            or not row["is_active"]
            or row["role"] not in ("admin", "researcher")
            or (row["role"] == "researcher" and row["researcher_id"] is None)
            or not valid_password
        ):
            raise HTTPException(status_code=401, detail="用户名或密码不正确")

    request.session.clear()
    request.session.update({"user_id": row["id"], "reset_version": row["reset_version"]})
    return serialize_user(row)


@app.get("/api/auth/me")
def me(user: User):
    return serialize_user(user)


@app.post("/api/auth/change-password")
def change_password(request: Request, payload: ChangePasswordInput, user: User):
    min_length = (
        ADMIN_MIN_PASSWORD_LENGTH
        if user["role"] == "admin"
        else RESEARCHER_MIN_PASSWORD_LENGTH
    )
    if len(payload.new_password) < min_length:
        role_label = "管理员" if user["role"] == "admin" else ""
        raise HTTPException(
            status_code=422,
            detail=f"{role_label}新密码长度需为 {min_length} 至 {MAX_PASSWORD_LENGTH} 位",
        )

    with engine.connect() as connection:
        row = connection.execute(
            text("SELECT password_hash, is_active FROM app_users WHERE id = :id"),
            {"id": user["id"]},
        ).mappings().first()
    if not row or not row["is_active"]:
        request.session.clear()
        raise HTTPException(status_code=401, detail="登录状态已失效")
    if not verify_password(payload.current_password, row["password_hash"]):
        raise HTTPException(status_code=400, detail="当前密码不正确")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=422, detail="新密码不能与当前密码相同")

    new_hash = hash_password(payload.new_password)
    try:
        with engine.begin() as connection:
            connection.execute(text("SELECT pg_advisory_xact_lock(:id)"), {"id": user["id"]})
            updated = connection.execute(
                text("""
                    SELECT CASE WHEN EXISTS (
                        SELECT 1 FROM app_users WHERE id = :user_id AND password_hash = :previous
                        AND reset_version = :version
                    ) THEN change_own_password(:user_id, :password_hash) ELSE FALSE END
                """),
                {"user_id": user["id"], "password_hash": new_hash, "previous": row["password_hash"],
                 "version": request.session.get("reset_version", 0)},
            ).scalar_one()
    except IntegrityError as error:
        raise http_database_error(error) from error

    if not updated:
        request.session.clear()
        raise HTTPException(status_code=401, detail="登录状态已失效")

    # Preserve the reset version from the authenticated session.
    return {"status": "ok"}


@app.patch("/api/auth/profile")
def update_own_profile(payload: ProfilePatch, user: User):
    if user["role"] != "researcher" or user.get("researcher_id") is None:
        raise HTTPException(status_code=403, detail="仅绑定科研人员档案的账号可维护个人联系方式")
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="请至少填写一项需要修改的内容")
    try:
        with engine.begin() as connection:
            current = connection.execute(
                text("SELECT email, phone FROM researchers WHERE id = :id FOR UPDATE"),
                {"id": user["researcher_id"]},
            ).mappings().first()
            if not current:
                raise HTTPException(status_code=404, detail="未找到当前账号关联的科研人员档案")
            values = validate_merged_input(ProfileUpdateInput, {**dict(current), **changes})
            connection.execute(
                text(
                    "UPDATE researchers SET email = :email, phone = :phone, updated_at = now() "
                    "WHERE id = :id"
                ),
                {**values, "id": user["researcher_id"]},
            )
            row = connection.execute(
                text(USER_CONTEXT_SELECT + " WHERE u.id = :id"),
                {"id": user["id"]},
            ).mappings().first()
    except IntegrityError as error:
        raise http_database_error(error) from error

    if not row:
        raise HTTPException(status_code=401, detail="登录状态已失效")
    return serialize_user(row)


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


@app.delete("/api/departments/{department_id}")
def delete_department(department_id: int, user: Admin):
    try:
        with engine.begin() as connection:
            current = connection.execute(
                text("SELECT id, name FROM departments WHERE id = :id FOR UPDATE"),
                {"id": department_id},
            ).mappings().first()
            if not current:
                raise HTTPException(status_code=404, detail="未找到该部门")
            project_count = connection.execute(
                text("SELECT count(*) FROM projects WHERE department_id = :id"),
                {"id": department_id},
            ).scalar_one()
            researcher_count = connection.execute(
                text("SELECT count(*) FROM researchers WHERE department_id = :id"),
                {"id": department_id},
            ).scalar_one()
            if project_count or researcher_count:
                reasons = []
                if project_count:
                    reasons.append(f"{project_count} 个科研项目")
                if researcher_count:
                    reasons.append(f"{researcher_count} 名科研人员")
                raise HTTPException(
                    status_code=409,
                    detail=f"该部门仍关联 {'、'.join(reasons)}，无法删除",
                )
            connection.execute(
                text("DELETE FROM departments WHERE id = :id"),
                {"id": department_id},
            )
        return {
            "status": "ok",
            "id": current["id"],
            "name": current["name"],
        }
    except IntegrityError as error:
        raise http_database_error(error, deleting=True) from error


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
def create_researcher(user: User):
    raise HTTPException(
        status_code=403,
        detail="禁止在系统内直接新增科研人员，请通过未登录页面注册账号",
    )


@app.patch("/api/researchers/{researcher_id}")
def update_researcher(researcher_id: int, payload: ResearcherPatch, user: Admin):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="请至少填写一项需要修改的内容")
    try:
        with engine.begin() as connection:
            current = connection.execute(
                text(
                    "SELECT name, department_id, title, email, phone, joined_at "
                    "FROM researchers WHERE id = :id FOR UPDATE"
                ),
                {"id": researcher_id},
            ).mappings().first()
            if not current:
                raise HTTPException(status_code=404, detail="未找到该科研人员")
            values = validate_merged_input(ResearcherUpdateInput, {**dict(current), **changes})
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


app.include_router(accounts_router)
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
                             AND closure.audit_status = 'pass'
                       ) AS closed_count,
                       count(*) FILTER (WHERE closure.audit_status IS NULL) AS none_audit_count,
                       count(*) FILTER (WHERE closure.audit_status = 'pending') AS pending_audit_count,
                       count(*) FILTER (WHERE closure.audit_status = 'pass') AS passed_audit_count,
                       count(*) FILTER (WHERE closure.audit_status = 'fail') AS failed_audit_count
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
            "none": summary["none_audit_count"],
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
