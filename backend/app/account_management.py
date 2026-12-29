"""Admin-only operations on existing researcher accounts and registration."""

from hmac import compare_digest
from typing import Annotated

from fastapi import APIRouter, HTTPException, Response
from pydantic import Field, StrictBool, StringConstraints
from sqlalchemy import text

from .api_common import InputModel
from .auth import Admin
from .auth_limits import IpLimit
from .config import REGISTER_INVITE_CODE
from .db import engine
from .security import MAX_PASSWORD_LENGTH, hash_password, verify_password


router = APIRouter(prefix="/api/auth/admin")
_confirmation_limit = IpLimit(15)


class AdminConfirmation(InputModel):
    current_password: Annotated[
        str, StringConstraints(strip_whitespace=False, min_length=1, max_length=MAX_PASSWORD_LENGTH)
    ] = Field(repr=False)


class PasswordReset(AdminConfirmation):
    researcher_id: int = Field(gt=0)
    new_password: Annotated[
        str, StringConstraints(strip_whitespace=False, min_length=8, max_length=MAX_PASSWORD_LENGTH)
    ] = Field(repr=False)


class AccountStatusChange(AdminConfirmation):
    researcher_id: int = Field(gt=0)
    is_active: StrictBool


class InviteChange(AdminConfirmation):
    invite_code: str = Field(min_length=8, max_length=128, repr=False)


def confirm_admin(admin_id: int, password: str) -> None:
    _confirmation_limit.check(str(admin_id))
    with engine.connect() as connection:
        encoded = connection.execute(
            text("SELECT password_hash FROM app_users WHERE id = :id AND role = 'admin' AND is_active"),
            {"id": admin_id},
        ).scalar_one_or_none()
    if not encoded or not verify_password(password, encoded):
        raise HTTPException(status_code=400, detail="管理员当前密码不正确")


def invite_hash(connection) -> str | None:
    return connection.execute(text("SELECT invite_hash FROM registration_settings")).scalar_one_or_none()


def matches_invite(code: str, encoded: str | None, initial: str) -> bool:
    if encoded is not None:
        return bool(code) and verify_password(code, encoded)
    return not initial or compare_digest(code.encode(), initial.encode())


@router.get("/accounts")
def list_accounts(response: Response, admin: Admin):
    response.headers["Cache-Control"] = "no-store"
    with engine.connect() as connection:
        rows = connection.execute(text("""
            SELECT r.id AS researcher_id, r.name, r.employee_no, d.name AS department_name,
                   u.id AS account_id, u.username, u.is_active
            FROM app_users u
            JOIN researchers r ON r.id = u.researcher_id
            JOIN departments d ON d.id = r.department_id
            WHERE u.role = 'researcher'
            ORDER BY d.id, r.employee_no
        """)).mappings().all()
        changed = connection.execute(text("SELECT updated_at FROM registration_settings")).scalar_one_or_none()
    return {
        "items": [dict(row) for row in rows],
        "invite_required": changed is not None or bool(REGISTER_INVITE_CODE),
        "invite_updated_at": changed,
    }


@router.post("/accounts/{account_id}/reset-password")
def reset_password(account_id: int, payload: PasswordReset, admin: Admin):
    confirm_admin(admin["id"], payload.current_password)
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=422, detail="请勿将管理员密码用作科研人员密码")
    encoded = hash_password(payload.new_password)
    with engine.begin() as connection:
        updated = connection.execute(
            text("SELECT reset_researcher_password(:actor, :account, :researcher, :encoded)"),
            {"actor": admin["id"], "account": account_id,
             "researcher": payload.researcher_id, "encoded": encoded},
        ).scalar_one()
    if not updated:
        raise HTTPException(status_code=409, detail="账号已停用或绑定已变更，请刷新后重试")
    return {"status": "ok"}


@router.patch("/accounts/{account_id}/status")
def set_account_status(account_id: int, payload: AccountStatusChange, admin: Admin):
    confirm_admin(admin["id"], payload.current_password)
    with engine.begin() as connection:
        updated = connection.execute(
            text("SELECT set_researcher_account_active(:actor, :account, :researcher, :active)"),
            {
                "actor": admin["id"],
                "account": account_id,
                "researcher": payload.researcher_id,
                "active": payload.is_active,
            },
        ).scalar_one()
    if not updated:
        raise HTTPException(status_code=409, detail="账号状态或绑定已变更，请刷新后重试")
    return {"status": "ok", "is_active": payload.is_active}


@router.put("/registration-invite")
def change_invite(payload: InviteChange, admin: Admin):
    confirm_admin(admin["id"], payload.current_password)
    if payload.invite_code == payload.current_password.strip():
        raise HTTPException(status_code=422, detail="请勿将管理员密码用作邀请码")
    with engine.connect() as connection:
        current = invite_hash(connection)
    if (current is not None or REGISTER_INVITE_CODE) and matches_invite(
        payload.invite_code, current, REGISTER_INVITE_CODE
    ):
        raise HTTPException(status_code=422, detail="新邀请码不能与当前邀请码相同")
    encoded = hash_password(payload.invite_code)
    with engine.begin() as connection:
        updated = connection.execute(
            text("SELECT set_registration_invite(:actor, :encoded)"),
            {"actor": admin["id"], "encoded": encoded},
        ).scalar_one()
    if not updated:
        raise HTTPException(status_code=403, detail="当前管理员权限已失效")
    return {"status": "ok"}
