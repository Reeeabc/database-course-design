from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy.exc import IntegrityError


class InputModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


def validate_email_address(value: str) -> str:
    if not value:
        return value
    if any(ch.isspace() for ch in value) or value.count("@") != 1:
        raise ValueError("请输入有效的电子邮箱地址")
    local, domain = value.split("@", 1)
    labels = domain.split(".")
    if not local or len(labels) < 2 or any(not label for label in labels):
        raise ValueError("请输入有效的电子邮箱地址")
    return value


def http_database_error(error: IntegrityError, *, deleting: bool = False) -> HTTPException:
    message = str(error.orig)
    lower = message.lower()
    pgcode = getattr(error.orig, "pgcode", None) or getattr(error.orig, "sqlstate", None)
    is_fk_error = (
        pgcode in ("23503", "23001")
        or "foreign key" in lower
        or "violates foreign key" in lower
        or "外键约束" in message
    )
    if deleting and is_fk_error:
        if "projects_department_id_fkey" in message:
            return HTTPException(status_code=409, detail="该部门仍有关联的科研项目，无法删除")
        if "researchers_department_id_fkey" in message:
            return HTTPException(status_code=409, detail="该部门仍有关联的科研人员，无法删除")
        if "researcher_no_counters_department_id_fkey" in message:
            return HTTPException(status_code=409, detail="该部门存在工号流水记录，无法删除")
        return HTTPException(status_code=409, detail="该记录仍存在关联数据，无法删除")
    if is_fk_error:
        return HTTPException(status_code=422, detail="所选部门、负责人或项目不存在")
    if "app_users_username_key" in message:
        return HTTPException(status_code=409, detail="该用户名已被注册")
    if "app_users_researcher_id_key" in message:
        return HTTPException(status_code=409, detail="该科研人员已关联系统账号")
    if "researchers_employee_no_key" in message:
        return HTTPException(status_code=409, detail="工号冲突，请稍后重试")
    if "departments_code_key" in message:
        return HTTPException(status_code=409, detail="部门编号已存在")
    if "departments_name_key" in message:
        return HTTPException(status_code=409, detail="部门名称已存在")
    if "该部门当年工号流水已达上限" in message:
        return HTTPException(status_code=409, detail="该部门当年工号流水已达上限")
    if "unique" in message.lower() or "duplicate key" in message.lower():
        return HTTPException(status_code=409, detail="编号或名称已存在")
    if "实际结束日期不能早于项目开始日期" in message:
        return HTTPException(status_code=422, detail="实际结束日期不能早于项目开始日期")
    if "项目开始日期不能晚于实际结束日期" in message:
        return HTTPException(status_code=422, detail="项目开始日期不能晚于实际结束日期")
    if "closures_pass_requires_date" in message:
        return HTTPException(status_code=422, detail="经费审计通过时必须填写实际结束日期")
    if "closures_fail_clears_conclusion" in message:
        return HTTPException(status_code=422, detail="经费审计未通过时，实际结束日期与结题评价必须为空")
    if "closures_grade_requires_date" in message:
        return HTTPException(status_code=422, detail="未填写实际结束日期时不能评定结题评价")
    if "closures_not_empty" in message:
        return HTTPException(status_code=422, detail="请至少填写一项结题或审计信息")
    if pgcode == "23514" or "check constraint" in message.lower() or "violates check" in message.lower():
        return HTTPException(status_code=422, detail="数据不满足业务约束")
    return HTTPException(status_code=409, detail="数据冲突，请检查输入")


def validate_merged_input(model: type[InputModel], values: dict) -> dict:
    try:
        return model.model_validate(values).model_dump()
    except ValidationError as error:
        raise HTTPException(
            status_code=422,
            detail=error.errors(include_context=False, include_input=False, include_url=False),
        ) from error
