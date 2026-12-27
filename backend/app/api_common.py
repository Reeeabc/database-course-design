from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy.exc import IntegrityError


class InputModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


def http_database_error(error: IntegrityError) -> HTTPException:
    message = str(error.orig)
    pgcode = getattr(error.orig, "pgcode", None) or getattr(error.orig, "sqlstate", None)
    if "foreign key" in message.lower() or "violates foreign key" in message.lower():
        return HTTPException(status_code=422, detail="所选部门、负责人或项目不存在")
    if "unique" in message.lower() or "duplicate key" in message.lower():
        return HTTPException(status_code=409, detail="编号或名称已存在")
    if "实际结束日期不能早于项目开始日期" in message:
        return HTTPException(status_code=422, detail="实际结束日期不能早于项目开始日期")
    if "项目开始日期不能晚于实际结束日期" in message:
        return HTTPException(status_code=422, detail="项目开始日期不能晚于实际结束日期")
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
