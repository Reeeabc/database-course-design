from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text

from .db import engine


USER_CONTEXT_SELECT = """
    SELECT u.id, u.username, u.password_hash, u.role, u.is_active, u.reset_version,
           u.researcher_id, r.name AS researcher_name, r.employee_no,
           r.department_id, d.name AS department_name,
           r.title, r.email, r.phone
    FROM app_users AS u
    LEFT JOIN researchers AS r ON r.id = u.researcher_id
    LEFT JOIN departments AS d ON d.id = r.department_id
"""


def serialize_user(row) -> dict:
    return {
        "username": row["username"],
        "role": row["role"],
        "researcher_id": row["researcher_id"],
        "researcher_name": row["researcher_name"],
        "employee_no": row["employee_no"],
        "department_id": row["department_id"],
        "department_name": row["department_name"],
        "title": row.get("title"),
        "email": row.get("email"),
        "phone": row.get("phone"),
    }


def current_user(request: Request) -> dict:
    account_id = request.session.get("user_id")
    if not account_id:
        raise HTTPException(status_code=401, detail="请先登录")
    with engine.connect() as connection:
        row = connection.execute(
            text(USER_CONTEXT_SELECT + " WHERE u.id = :id"),
            {"id": account_id},
        ).mappings().first()
    if (
        not row
        or not row["is_active"]
        or request.session.get("reset_version", 0) != row["reset_version"]
        or row["role"] not in ("admin", "researcher")
        or (row["role"] == "researcher" and row["researcher_id"] is None)
    ):
        request.session.clear()
        raise HTTPException(status_code=401, detail="登录状态已失效")
    return {"id": row["id"], **serialize_user(row)}


def administrator(user: Annotated[dict, Depends(current_user)]) -> dict:
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="此操作仅限管理员")
    return user


User = Annotated[dict, Depends(current_user)]
Admin = Annotated[dict, Depends(administrator)]
