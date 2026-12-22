from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text

from .db import engine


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
