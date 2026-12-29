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
    from app.api_common import http_database_error, validate_email_address, validate_merged_input
    from app.main import (
        ChangePasswordInput,
        LoginInput,
        ProfilePatch,
        ProfileUpdateInput,
        RegisterInput,
        ResearcherPatch,
        ResearcherUpdateInput,
    )
    from app.projects import ClosureInput, ProjectInput, ProjectPatch
    from app.realtime import RealtimeBroker, parse_notify_payload, psycopg_dsn
    from app.security import hash_password, verify_password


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
    "title": None,
    "email": None,
    "phone": None,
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
    "title": "教授",
    "email": "lin@example.edu.cn",
    "phone": "13800001001",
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

    def test_shared_email_validation_across_register_researcher_and_profile(self):
        for valid_email in ("", "zhang@example.edu.cn", "a.b+tag@sub.uni.cn"):
            self.assertEqual(validate_email_address(valid_email), valid_email)

        invalid_emails = (
            "not-an-email",
            "@example.com",
            "user@localhost",
            "user@example.",
            "user@.example.com",
            "user@a..b.com",
            "user name@example.com",
            "a@b@example.com",
        )
        for bad_email in invalid_emails:
            with self.assertRaises(ValidationError):
                RegisterInput(
                    username="valid_user",
                    password="password123",
                    name="张三",
                    department_id=1,
                    title="讲师",
                    email=bad_email,
                )
            with self.assertRaises(ValidationError):
                ResearcherUpdateInput(
                    name="林知远",
                    department_id=1,
                    title="教授",
                    email=bad_email,
                )
            with self.assertRaises(ValidationError):
                ProfileUpdateInput(email=bad_email)

    def test_update_researcher_rejects_invalid_email(self):
        ctx, _ = _mock_tx([
            _FakeResult(
                {
                    "name": "林知远",
                    "department_id": 1,
                    "title": "教授",
                    "email": "lin@example.edu.cn",
                    "phone": "13800001001",
                    "joined_at": date(2021, 9, 1),
                }
            )
        ])
        with patch.object(main_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as error:
                main_module.update_researcher(
                    10, ResearcherPatch(email="invalid-email"), ADMIN_USER
                )
        self.assertEqual(error.exception.status_code, 422)
        self.assertIn("电子邮箱", json.dumps(error.exception.detail, ensure_ascii=False))

    def test_change_password_preserves_whitespace_and_enforces_role_lengths(self):
        payload = ChangePasswordInput(
            current_password=" old pass ",
            new_password=" new pass 1 ",
        )
        self.assertEqual(payload.current_password, " old pass ")
        self.assertEqual(payload.new_password, " new pass 1 ")

        request = MagicMock()
        request.session = {"user_id": 2}

        # Researcher < 8 chars -> 422
        with self.assertRaises(HTTPException) as short_researcher:
            main_module.change_password(
                request,
                ChangePasswordInput(current_password="oldpass1", new_password="1234567"),
                RESEARCHER_USER,
            )
        self.assertEqual(short_researcher.exception.status_code, 422)

        # Admin < 12 chars -> 422
        with self.assertRaises(HTTPException) as short_admin:
            main_module.change_password(
                request,
                ChangePasswordInput(current_password="oldpassword12", new_password="12345678901"),
                ADMIN_USER,
            )
        self.assertEqual(short_admin.exception.status_code, 422)

    def test_change_password_verifies_current_and_uses_security_definer_function(self):
        current_secret = " old pass! "
        new_secret = " new pass! "
        current_hash = hash_password(current_secret)
        request = MagicMock()
        request.session = {"user_id": 2}

        # Wrong current password -> 400
        read_ctx, _ = _mock_tx([_FakeResult({"password_hash": current_hash, "is_active": True})])
        with patch.object(main_module.engine, "connect", return_value=read_ctx):
            with self.assertRaises(HTTPException) as wrong_err:
                main_module.change_password(
                    request,
                    ChangePasswordInput(current_password="old pass!", new_password=new_secret),
                    RESEARCHER_USER,
                )
        self.assertEqual(wrong_err.exception.status_code, 400)
        self.assertEqual(wrong_err.exception.detail, "当前密码不正确")

        # Same new password -> 422
        read_ctx, _ = _mock_tx([_FakeResult({"password_hash": current_hash, "is_active": True})])
        with patch.object(main_module.engine, "connect", return_value=read_ctx):
            with self.assertRaises(HTTPException) as same_err:
                main_module.change_password(
                    request,
                    ChangePasswordInput(current_password=current_secret, new_password=current_secret),
                    RESEARCHER_USER,
                )
        self.assertEqual(same_err.exception.status_code, 422)

        # Valid change calls change_own_password with untrimmed new password hash
        read_ctx, _ = _mock_tx([_FakeResult({"password_hash": current_hash, "is_active": True})])
        write_ctx, write_conn = _mock_tx([_FakeResult(), _FakeResult(scalar=True)])
        with (
            patch.object(main_module.engine, "connect", return_value=read_ctx),
            patch.object(main_module.engine, "begin", return_value=write_ctx),
        ):
            result = main_module.change_password(
                request,
                ChangePasswordInput(current_password=current_secret, new_password=new_secret),
                RESEARCHER_USER,
            )
        self.assertEqual(result, {"status": "ok"})
        sql_arg, params = write_conn.execute.call_args.args
        self.assertIn("change_own_password", str(sql_arg))
        self.assertEqual(params["user_id"], RESEARCHER_USER["id"])
        self.assertTrue(verify_password(new_secret, params["password_hash"]))
        self.assertFalse(verify_password(new_secret.strip(), params["password_hash"]))
        self.assertEqual(request.session, {"user_id": RESEARCHER_USER["id"]})

    def test_update_own_profile_permissions_and_validation(self):
        # Admin forbidden
        with self.assertRaises(HTTPException) as admin_err:
            main_module.update_own_profile(ProfilePatch(phone="13900001111"), ADMIN_USER)
        self.assertEqual(admin_err.exception.status_code, 403)

        # Extra fields rejected (cannot alter name, employee_no, department_id, title)
        for forbidden_field in (
            {"name": "篡改姓名"},
            {"employee_no": "HACK001"},
            {"department_id": 2},
            {"title": "教授"},
            {"researcher_id": 99},
        ):
            with self.assertRaises(ValidationError):
                ProfilePatch.model_validate(forbidden_field)

        # Empty patch -> 422
        with self.assertRaises(HTTPException) as empty_err:
            main_module.update_own_profile(ProfilePatch(), RESEARCHER_USER)
        self.assertEqual(empty_err.exception.status_code, 422)

        # Invalid email -> 422
        ctx, _ = _mock_tx([_FakeResult({"email": "lin@example.edu.cn", "phone": "13800001001"})])
        with patch.object(main_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as bad_email_err:
                main_module.update_own_profile(ProfilePatch(email="bad@"), RESEARCHER_USER)
        self.assertEqual(bad_email_err.exception.status_code, 422)

        # Valid update returns updated serialized user and only touches own researcher_id
        updated_row = {
            **RESEARCHER_USER,
            "email": "lin.new@example.edu.cn",
            "phone": "13912345678",
        }
        ctx, conn = _mock_tx([
            _FakeResult({"email": "lin@example.edu.cn", "phone": "13800001001"}),
            _FakeResult(),
            _FakeResult(updated_row),
        ])
        with patch.object(main_module.engine, "begin", return_value=ctx):
            result = main_module.update_own_profile(
                ProfilePatch(email=" lin.new@example.edu.cn ", phone=" 13912345678 "),
                RESEARCHER_USER,
            )
        self.assertEqual(result["email"], "lin.new@example.edu.cn")
        self.assertEqual(result["phone"], "13912345678")
        self.assertEqual(result["employee_no"], "XXGL2026001")
        update_sql, update_params = conn.execute.call_args_list[1].args
        self.assertIn("UPDATE researchers SET email = :email, phone = :phone", str(update_sql))
        self.assertEqual(update_params["id"], RESEARCHER_USER["researcher_id"])

    def test_realtime_broker_payload_parsing_fanout_and_limits(self):
        self.assertEqual(
            psycopg_dsn("postgresql+psycopg://app:secret@127.0.0.1:5432/research_projects"),
            "postgresql://app:secret@127.0.0.1:5432/research_projects",
        )
        self.assertEqual(parse_notify_payload('{"topic":"projects"}'), {"topic": "projects"})
        self.assertEqual(parse_notify_payload('{"topic":"closures"}'), {"topic": "closures"})
        self.assertEqual(parse_notify_payload('{"topic":"unknown_table"}'), {"topic": "all"})
        self.assertEqual(parse_notify_payload("not-json"), {"topic": "all"})

        broker = RealtimeBroker("postgresql+psycopg://localhost/test_unused", max_subscribers=2)
        q1 = broker.subscribe()
        q2 = broker.subscribe()
        with self.assertRaises(HTTPException) as limit_err:
            broker.subscribe()
        self.assertEqual(limit_err.exception.status_code, 503)

        broker.publish({"topic": "projects"})
        self.assertEqual(q1.get_nowait(), {"topic": "projects"})
        self.assertEqual(q2.get_nowait(), {"topic": "projects"})

        # Overflowing a slow subscriber coalesces to {"topic": "all"} instead of raising
        for _ in range(40):
            broker.publish({"topic": "departments"})
        drained = []
        while not q1.empty():
            drained.append(q1.get_nowait())
        self.assertEqual(drained[-1], {"topic": "all"})

        broker.unsubscribe(q1)
        broker.unsubscribe(q2)
        q3 = broker.subscribe()
        broker.unsubscribe(q3)

    def test_delete_routes_require_admin_dependency(self):
        from app.auth import administrator

        def collect_routes(route_list):
            found = {}
            for route in route_list:
                if hasattr(route, "methods") and hasattr(route, "path"):
                    found[(route.path, tuple(sorted(route.methods or ())))] = route
                else:
                    nested = getattr(route, "original_router", None) or getattr(route, "router", None)
                    if nested is not None and hasattr(nested, "routes"):
                        found.update(collect_routes(nested.routes))
            return found

        openapi_paths = main_module.app.openapi()["paths"]
        self.assertIn("delete", openapi_paths["/api/projects/{project_no}"])
        self.assertIn("delete", openapi_paths["/api/departments/{department_id}"])

        routes = collect_routes(main_module.app.routes)
        project_route = routes.get(("/api/projects/{project_no}", ("DELETE",)))
        department_route = routes.get(("/api/departments/{department_id}", ("DELETE",)))
        self.assertIsNotNone(project_route)
        self.assertIsNotNone(department_route)
        for route in (project_route, department_route):
            dep_calls = [dep.call for dep in route.dependant.dependencies]
            self.assertIn(administrator, dep_calls)

    def test_delete_project_handles_success_and_missing(self):
        ctx, conn = _mock_tx([_FakeResult({"project_no": "202602050001 ", "name": "可删项目"})])
        with patch.object(projects_module.engine, "begin", return_value=ctx):
            result = projects_module.delete_project("202602050001", ADMIN_USER)
        self.assertEqual(
            result,
            {"status": "ok", "project_no": "202602050001", "name": "可删项目"},
        )
        sql, params = conn.execute.call_args.args
        self.assertIn("DELETE FROM projects WHERE project_no = :project_no", str(sql))
        self.assertEqual(params["project_no"], "202602050001")

        missing_ctx, _ = _mock_tx([_FakeResult(None)])
        with patch.object(projects_module.engine, "begin", return_value=missing_ctx):
            with self.assertRaises(HTTPException) as err:
                projects_module.delete_project("209901010001", ADMIN_USER)
        self.assertEqual(err.exception.status_code, 404)

    def test_delete_department_blocks_referenced_and_deletes_unreferenced(self):
        # Missing department -> 404
        ctx, _ = _mock_tx([_FakeResult(None)])
        with patch.object(main_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as missing_err:
                main_module.delete_department(999, ADMIN_USER)
        self.assertEqual(missing_err.exception.status_code, 404)

        # Referenced by projects and researchers -> 409 without executing DELETE
        for proj_cnt, res_cnt, expected_text in (
            (2, 0, "关联 2 个科研项目"),
            (0, 3, "关联 3 名科研人员"),
            (1, 2, "关联 1 个科研项目、2 名科研人员"),
        ):
            ctx, conn = _mock_tx([
                _FakeResult({"id": 1, "name": "信息管理系"}),
                _FakeResult(scalar=proj_cnt),
                _FakeResult(scalar=res_cnt),
            ])
            with patch.object(main_module.engine, "begin", return_value=ctx):
                with self.assertRaises(HTTPException) as conflict_err:
                    main_module.delete_department(1, ADMIN_USER)
            self.assertEqual(conflict_err.exception.status_code, 409)
            self.assertIn(expected_text, conflict_err.exception.detail)
            self.assertEqual(conn.execute.call_count, 3)

        # Referenced by researcher_no_counters (DB FK restrict fallback, SQLSTATE 23001) -> 409
        class _FakePgError(Exception):
            pgcode = "23001"

        fk_exc = IntegrityError(
            "DELETE FROM departments",
            {"id": 5},
            _FakePgError(
                'update or delete on table "departments" violates RESTRICT setting of foreign key '
                'constraint "researcher_no_counters_department_id_fkey" on table "researcher_no_counters"'
            ),
        )
        ctx, _ = _mock_tx([
            _FakeResult({"id": 5, "name": "旧工号部门"}),
            _FakeResult(scalar=0),
            _FakeResult(scalar=0),
            fk_exc,
        ])
        with patch.object(main_module.engine, "begin", return_value=ctx):
            with self.assertRaises(HTTPException) as counter_err:
                main_module.delete_department(5, ADMIN_USER)
        self.assertEqual(counter_err.exception.status_code, 409)
        self.assertIn("工号流水记录", counter_err.exception.detail)

        # Generic 23001 restrict violation without English wording still maps to 409 on delete
        generic_restrict = IntegrityError("DELETE FROM departments", {}, _FakePgError("RESTRICT"))
        self.assertEqual(http_database_error(generic_restrict, deleting=True).status_code, 409)

        # Non-delete FK error still maps to 422
        class _FakeInsertFkError(Exception):
            pgcode = "23503"

        insert_fk = IntegrityError(
            "INSERT INTO projects",
            {},
            _FakeInsertFkError(
                'insert or update on table "projects" violates foreign key constraint '
                '"projects_department_id_fkey"'
            ),
        )
        self.assertEqual(http_database_error(insert_fk).status_code, 422)
        self.assertEqual(http_database_error(insert_fk, deleting=True).status_code, 409)

        # Unreferenced department -> deleted successfully
        ctx, conn = _mock_tx([
            _FakeResult({"id": 8, "name": "新建筹备组"}),
            _FakeResult(scalar=0),
            _FakeResult(scalar=0),
            _FakeResult(),
        ])
        with patch.object(main_module.engine, "begin", return_value=ctx):
            result = main_module.delete_department(8, ADMIN_USER)
        self.assertEqual(result, {"status": "ok", "id": 8, "name": "新建筹备组"})
        delete_sql, delete_params = conn.execute.call_args_list[3].args
        self.assertIn("DELETE FROM departments WHERE id = :id", str(delete_sql))
        self.assertEqual(delete_params["id"], 8)
