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
    from app import main as main_module
    from app import projects as projects_module
    from app.api_common import http_database_error, validate_merged_input
    from app.main import LoginInput, RegisterInput
    from app.projects import ClosureInput, ProjectInput, ProjectPatch


class _FakeResult:
    def __init__(self, row=None, scalar=None):
        self._row = row
        self._scalar = scalar

    def mappings(self):
        return self

    def first(self):
        return self._row

    def one(self):
        return self._row

    def scalar_one(self):
        return self._scalar


ADMIN_USER = {
    "id": 1,
    "username": "admin",
    "role": "admin",
    "researcher_id": None,
    "researcher_name": None,
    "employee_no": None,
    "department_id": None,
    "department_name": None,
}

RESEARCHER_USER = {
    "id": 2,
    "username": "linzy",
    "role": "researcher",
    "researcher_id": 10,
    "researcher_name": "林知远",
    "employee_no": "XXGL2026001",
    "department_id": 1,
    "department_name": "信息管理系",
}


def _sample_project_row(leader_id: int = 10) -> dict:
    return {
        "name": "测试项目",
        "department_id": 1,
        "leader_id": leader_id,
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


def _mock_tx(side_effects):
    connection = MagicMock()
    connection.execute.side_effect = side_effects
    context = MagicMock()
    context.__enter__.return_value = connection
    context.__exit__.return_value = False
    return context, connection


class ValidationTests(TestCase):
    def test_login_preserves_password_whitespace(self):
        login = LoginInput(username=" test-account ", password=" sample password ")

        self.assertEqual(login.username, "test-account")
        self.assertEqual(login.password, " sample password ")

    def test_register_input_validation(self):
        valid = RegisterInput(
            username=" zhang_san ",
            password=" pass word 1 ",
            name=" 张三 ",
            department_id=1,
            title="讲师",
            email="zhang@example.edu.cn",
        )
        self.assertEqual(valid.username, "zhang_san")
        self.assertEqual(valid.password, " pass word 1 ")
        self.assertEqual(valid.name, "张三")

        with self.assertRaises(ValidationError):
            RegisterInput(
                username="bad user",
                password="password123",
                name="张三",
                department_id=1,
                title="讲师",
            )

        with self.assertRaises(ValidationError):
            RegisterInput(
                username="shortpw",
                password="1234567",
                name="张三",
                department_id=1,
                title="讲师",
            )

        with self.assertRaises(ValidationError):
            RegisterInput(
                username="badtitle",
                password="password123",
                name="张三",
                department_id=1,
                title="无效职称",  # type: ignore[arg-type]
            )

    def test_create_researcher_endpoint_forbidden_in_system(self):
        with self.assertRaises(HTTPException) as admin_err:
            main_module.create_researcher(ADMIN_USER)
        self.assertEqual(admin_err.exception.status_code, 403)

        with self.assertRaises(HTTPException) as user_err:
            main_module.create_researcher(RESEARCHER_USER)
        self.assertEqual(user_err.exception.status_code, 403)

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

    def test_researcher_cannot_create_project_for_others(self):
        payload = ProjectInput(
            name="科研测试项目",
            department_id=1,
            leader_id=99,
            start_date=date(2026, 3, 1),
            main_member_count=3,
            project_type="纵向",
            level="校级",
            budget=Decimal("10.00"),
        )
        with self.assertRaises(HTTPException) as error:
            projects_module.create_project(payload, RESEARCHER_USER)

        self.assertEqual(error.exception.status_code, 403)
        self.assertIn("仅可为本人创建", error.exception.detail)

    def test_researcher_cannot_edit_others_or_locked_project(self):
        # Other researcher's project
        ctx, _ = _mock_tx([_FakeResult(_sample_project_row(leader_id=99)), _FakeResult(None)])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.update_project(
                    "202602050001", ProjectPatch(name="篡改"), RESEARCHER_USER
                )
        self.assertEqual(error.exception.status_code, 403)

        # Own project but pending audit -> locked
        ctx, _ = _mock_tx([
            _FakeResult(_sample_project_row(leader_id=10)),
            _FakeResult({"actual_end_date": date(2026, 5, 1), "audit_status": "pending"}),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.update_project(
                    "202602050001", ProjectPatch(budget=Decimal("99.00")), RESEARCHER_USER
                )
        self.assertEqual(error.exception.status_code, 403)
        self.assertIn("待审计或已通过审计", error.exception.detail)

        # Own project trying to reassign leader_id -> forbidden
        ctx, _ = _mock_tx([_FakeResult(_sample_project_row(leader_id=10)), _FakeResult(None)])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.update_project(
                    "202602050001", ProjectPatch(leader_id=11), RESEARCHER_USER
                )
        self.assertEqual(error.exception.status_code, 403)

    def test_save_closure_rejects_actual_end_date_before_start_date(self):
        ctx, _ = _mock_tx([
            _FakeResult({"start_date": date(2026, 2, 5), "leader_id": 10}),
            _FakeResult(None),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(actual_end_date=date(2026, 2, 4), audit_status="pending"),
                    ADMIN_USER,
                )

        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(error.exception.detail, "实际结束日期不能早于项目开始日期")

    def test_save_closure_researcher_permissions(self):
        # Cannot set pass
        ctx, _ = _mock_tx([
            _FakeResult({"start_date": date(2026, 2, 5), "leader_id": 10}),
            _FakeResult({"audit_status": "pending", "grade": None, "evaluation": ""}),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(actual_end_date=date(2026, 6, 1), audit_status="pass"),
                    RESEARCHER_USER,
                )
        self.assertEqual(error.exception.status_code, 403)

        # Cannot edit passed closure
        ctx, _ = _mock_tx([
            _FakeResult({"start_date": date(2026, 2, 5), "leader_id": 10}),
            _FakeResult({"audit_status": "pass", "grade": "优", "evaluation": "良好"}),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(completion_summary="尝试修改", audit_status="pending"),
                    RESEARCHER_USER,
                )
        self.assertEqual(error.exception.status_code, 403)

        # Cannot self-assign grade
        ctx, _ = _mock_tx([
            _FakeResult({"start_date": date(2026, 2, 5), "leader_id": 10}),
            _FakeResult(None),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(
                        actual_end_date=date(2026, 6, 1),
                        audit_status="pending",
                        grade="优",
                    ),
                    RESEARCHER_USER,
                )
        self.assertEqual(error.exception.status_code, 403)

        # Rejected project cannot be reset to none by researcher
        ctx, _ = _mock_tx([
            _FakeResult({"start_date": date(2026, 2, 5), "leader_id": 10}),
            _FakeResult({"audit_status": "fail", "grade": None, "evaluation": "请补充发票"}),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(
                        completion_summary="修改材料",
                        audit_status="none",
                        evaluation="请补充发票",
                    ),
                    RESEARCHER_USER,
                )
        self.assertEqual(error.exception.status_code, 422)

    def test_save_closure_admin_must_follow_pending_first_transitions(self):
        # Admin cannot jump none -> pass
        ctx, _ = _mock_tx([
            _FakeResult({"start_date": date(2026, 2, 5), "leader_id": 10}),
            _FakeResult(None),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(actual_end_date=date(2026, 6, 1), audit_status="pass"),
                    ADMIN_USER,
                )
        self.assertEqual(error.exception.status_code, 422)
        self.assertIn("待审计", error.exception.detail)

        # Admin cannot jump fail -> pass
        ctx, _ = _mock_tx([
            _FakeResult({"start_date": date(2026, 2, 5), "leader_id": 10}),
            _FakeResult({"audit_status": "fail", "grade": None, "evaluation": "驳回"}),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.save_closure(
                    "202602050001",
                    ClosureInput(actual_end_date=date(2026, 6, 1), audit_status="pass"),
                    ADMIN_USER,
                )
        self.assertEqual(error.exception.status_code, 422)

    def test_update_project_rejects_start_date_after_actual_end_date(self):
        ctx, _ = _mock_tx([
            _FakeResult(_sample_project_row(leader_id=2)),
            _FakeResult({"actual_end_date": date(2026, 3, 1), "audit_status": "pending"}),
        ])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                projects_module.update_project(
                    "202602050001",
                    ProjectPatch(start_date=date(2026, 3, 2)),
                    ADMIN_USER,
                )

        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(error.exception.detail, "项目开始日期不能晚于实际结束日期")

    def test_http_database_error_maps_constraints(self):
        class _FakeOrig(Exception):
            pgcode = "23514"

        error = IntegrityError("INSERT ...", {}, _FakeOrig("实际结束日期不能早于项目开始日期"))
        exc = http_database_error(error)
        self.assertEqual(exc.status_code, 422)
        self.assertEqual(exc.detail, "实际结束日期不能早于项目开始日期")

        dup = IntegrityError("INSERT ...", {}, _FakeOrig('duplicate key value violates unique constraint "app_users_username_key"'))
        dup_exc = http_database_error(dup)
        self.assertEqual(dup_exc.status_code, 409)
        self.assertEqual(dup_exc.detail, "该用户名已被注册")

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
