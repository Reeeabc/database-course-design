from datetime import date
from decimal import Decimal
import json
from unittest import TestCase
from unittest.mock import patch

from fastapi import HTTPException

with patch.dict(
    "os.environ",
    {"DATABASE_URL": "postgresql+psycopg://localhost/test_unused", "SESSION_SECRET": "0" * 32},
):
    from app.api_common import validate_merged_input
    from app.main import LoginInput
    from app.projects import ProjectInput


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
