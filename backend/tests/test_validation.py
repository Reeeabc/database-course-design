from datetime import date
from decimal import Decimal
import json
from unittest import TestCase
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

with patch.dict(
    "os.environ",
    {"DATABASE_URL": "postgresql+psycopg://localhost/test_unused", "SESSION_SECRET": "0" * 32},
):
    from app import projects as projects_module
    from app.api_common import http_database_error, validate_merged_input
    from app.main import LoginInput
    from app.projects import ClosureInput, ProjectInput, ProjectPatch


class _FakeResult:
    def __init__(self, row):
        self._row = row

    def mappings(self):
        return self

    def first(self):
        return self._row


class ValidationTests(TestCase):
    def test_login_preserves_password_whitespace(self):
        login = LoginInput(username=" test-account ", password=" sample password ")

        self.assertEqual(login.username, "test-account")
        self.assertEqual(login.password, " sample password ")

    def test_project_patch_date_error_can_be_returned_as_json(self):
        values = {
            "name": "测试项目",
            "department_id": 1,
            "leader_id": 2,
            "start_date": date(2026, 12, 1),
            "end_date": date(2026, 11, 30),
            "main_member_count": 1,
            "project_type": "纵向",
            "level": "校级",
            "budget": Decimal("12.30"),
        }

        with self.assertRaises(HTTPException) as error:
            validate_merged_input(ProjectInput, values)

        self.assertEqual(error.exception.status_code, 422)
        self.assertIn("end_date", json.dumps(error.exception.detail))

    def test_save_closure_rejects_actual_end_date_before_start_date(self):
        connection = MagicMock()
        connection.execute.return_value = _FakeResult({"start_date": date(2026, 2, 5)})
        context = MagicMock()
        context.__enter__.return_value = connection
        context.__exit__.return_value = False

        with patch.object(projects_module.engine, "begin", return_value=context):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(actual_end_date=date(2026, 2, 4)),
                    {"username": "admin", "role": "admin"},
                )

        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(error.exception.detail, "实际结束日期不能早于项目开始日期")

    def test_update_project_rejects_start_date_after_actual_end_date(self):
        current = {
            "name": "测试项目",
            "department_id": 1,
            "leader_id": 2,
            "start_date": date(2026, 2, 5),
            "end_date": date(2027, 2, 4),
            "main_member_count": 6,
            "commissioning_org": "",
            "project_type": "纵向",
            "level": "市级",
            "discipline": "",
            "contract_url": "",
            "budget": Decimal("14.50"),
        }
        connection = MagicMock()
        connection.execute.side_effect = [
            _FakeResult(current),
            _FakeResult({"actual_end_date": date(2026, 3, 1)}),
        ]
        context = MagicMock()
        context.__enter__.return_value = connection
        context.__exit__.return_value = False

        with patch.object(projects_module.engine, "begin", return_value=context):
            with self.assertRaises(HTTPException) as error:
                projects_module.update_project(
                    "202602050001",
                    ProjectPatch(start_date=date(2026, 3, 2)),
                    {"username": "admin", "role": "admin"},
                )

        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(error.exception.detail, "项目开始日期不能晚于实际结束日期")

    def test_http_database_error_maps_date_trigger_check_violation(self):
        class _FakeOrig(Exception):
            pgcode = "23514"

        error = IntegrityError("INSERT ...", {}, _FakeOrig("实际结束日期不能早于项目开始日期"))
        exc = http_database_error(error)

        self.assertEqual(exc.status_code, 422)
        self.assertEqual(exc.detail, "实际结束日期不能早于项目开始日期")

    def test_closure_pass_requires_actual_end_date(self):
        with self.assertRaises(ValidationError) as error:
            ClosureInput(audit_status="pass", actual_end_date=None)

        self.assertIn("经费审计通过时必须填写实际结束日期", str(error.exception))

    def test_closure_fail_forbids_actual_end_date_and_grade(self):
        with self.assertRaises(ValidationError) as error:
            ClosureInput(audit_status="fail", actual_end_date=date(2026, 3, 1))
        self.assertIn("经费审计未通过时，实际结束日期与结题评价必须为空", str(error.exception))

        with self.assertRaises(ValidationError) as error:
            ClosureInput(audit_status="fail", grade="优")
        self.assertIn("经费审计未通过时，实际结束日期与结题评价必须为空", str(error.exception))

        valid = ClosureInput(audit_status="fail", evaluation="经费明细缺失，请补充后重审")
        self.assertEqual(valid.audit_status, "fail")
        self.assertIsNone(valid.actual_end_date)
        self.assertIsNone(valid.grade)

    def test_closure_grade_requires_actual_end_date(self):
        with self.assertRaises(ValidationError) as error:
            ClosureInput(audit_status="pending", actual_end_date=None, grade="良")

        self.assertIn("未填写实际结束日期时不能评定结题评价", str(error.exception))

    def test_closure_rejects_all_empty_payload(self):
        with self.assertRaises(ValidationError) as error:
            ClosureInput()

        self.assertIn("请至少填写一项结题或审计信息", str(error.exception))
