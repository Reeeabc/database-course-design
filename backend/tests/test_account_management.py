import asyncio
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from fastapi import HTTPException, Response
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

with patch.dict("os.environ", {
    "DATABASE_URL": "postgresql+psycopg://localhost/test_unused",
    "SESSION_SECRET": "0" * 32,
}):
    from app import account_management as management, auth, main
    from app.security import hash_password, verify_password


class AccountManagementTests(TestCase):
    def test_admin_required_and_old_researcher_sessions_rejected(self):
        with self.assertRaises(HTTPException) as error:
            auth.administrator({"role": "researcher"})
        self.assertEqual(error.exception.status_code, 403)
        for session in ({"user_id": 7}, {"user_id": 7, "reset_version": 1}):
            with patch.object(auth.engine, "connect") as connect:
                query = connect.return_value.__enter__.return_value.execute
                query.return_value.mappings.return_value.first.return_value = {
                    "id": 7, "role": "researcher", "is_active": True, "reset_version": 2,
                }
                with self.assertRaises(HTTPException) as error:
                    auth.current_user(SimpleNamespace(session=session))
                self.assertEqual(error.exception.status_code, 401)
                self.assertEqual(session, {})

    def test_confirmation_and_secret_validation(self):
        reset = management.PasswordReset(
            researcher_id=7, current_password=" admin password ", new_password=" new pass ",
        )
        self.assertEqual(reset.current_password, " admin password ")
        self.assertEqual(reset.new_password, " new pass ")
        self.assertNotIn("new pass", repr(reset))
        for invalid in ("", " " * 12, "1234567", "x" * 129):
            with self.assertRaises(ValidationError):
                management.InviteChange(current_password="test", invite_code=invalid)
        with self.assertRaises(ValidationError):
            management.PasswordReset(researcher_id=7, current_password="test", new_password="short")
        with patch.object(management.engine, "connect") as connect, patch.object(management.engine, "begin") as begin:
            query = connect.return_value.__enter__.return_value.execute
            query.return_value.scalar_one_or_none.return_value = hash_password("different")
            with self.assertRaises(HTTPException) as error:
                management.reset_password(8, reset, {"id": 1})
            self.assertEqual(error.exception.status_code, 400)
            begin.assert_not_called()

    def test_reset_targets_account_and_binding_and_only_sends_hash(self):
        reset = management.PasswordReset(
            researcher_id=7, current_password="admin password", new_password=" new pass ",
        )
        with patch.object(management, "confirm_admin"), patch.object(management.engine, "begin") as begin:
            query = begin.return_value.__enter__.return_value.execute
            query.return_value.scalar_one.return_value = False
            with self.assertRaises(HTTPException) as error:
                management.reset_password(8, reset, {"id": 1})
            self.assertEqual(error.exception.status_code, 409)
            statement, params = query.call_args.args
            self.assertIn("reset_researcher_password", str(statement))
            self.assertEqual((params["actor"], params["account"], params["researcher"]), (1, 8, 7))
            self.assertTrue(verify_password(reset.new_password, params["encoded"]))
            self.assertNotIn(reset.current_password, params.values())

    def test_invite_override_never_falls_back_to_initial_code(self):
        encoded = hash_password("new code")
        self.assertTrue(management.matches_invite("new code", encoded, "initial"))
        self.assertFalse(management.matches_invite("initial", encoded, "initial"))
        self.assertFalse(management.matches_invite("", encoded, ""))
        self.assertFalse(management.matches_invite("initial", "invalid", "initial"))
        self.assertTrue(management.matches_invite("", None, ""))

    def test_rotation_during_registration_rejects_stale_code(self):
        request = SimpleNamespace(client=SimpleNamespace(host="test"), session={})
        payload = main.RegisterInput(
            username="new-user", password="test value", name="示例", title="讲师",
            department_id=1, invite_code="initial",
        )
        with (
            patch.object(main, "REGISTER_INVITE_CODE", "initial"),
            patch.object(main, "invite_hash", side_effect=[None, "changed"]),
            patch.object(main.engine, "connect"),
            patch.object(main.engine, "begin") as begin,
            self.assertRaises(HTTPException) as error,
        ):
            main.register(request, payload)
        self.assertEqual(error.exception.status_code, 403)
        query = begin.return_value.__enter__.return_value.execute
        self.assertEqual(query.call_count, 1)
        self.assertIn("pg_advisory_xact_lock", str(query.call_args.args[0]))

    def test_admin_validation_never_echoes_secrets(self):
        for path in ("/api/auth/admin/registration-invite", "/api/auth/admin/accounts/8/status"):
            error = RequestValidationError([{
                "type": "missing", "loc": ("body", "is_active"), "msg": "Field required",
                "input": {"current_password": "sensitive", "new_password": "sensitive"},
            }])
            request = SimpleNamespace(url=SimpleNamespace(path=path))
            response = asyncio.run(main.validation_error(request, error))
            self.assertEqual(response.status_code, 422)
            self.assertNotIn(b"sensitive", response.body)

    def test_status_change_validates_strict_bool_and_admin_password(self):
        payload = management.AccountStatusChange(
            researcher_id=7, is_active=False, current_password=" admin pass ",
        )
        self.assertEqual(payload.current_password, " admin pass ")
        self.assertNotIn("admin pass", repr(payload))
        for invalid in ("false", "true", 0, 1, None):
            with self.assertRaises(ValidationError):
                management.AccountStatusChange(
                    researcher_id=7, is_active=invalid, current_password="admin pass",
                )
        with patch.object(management.engine, "connect") as connect, patch.object(management.engine, "begin") as begin:
            query = connect.return_value.__enter__.return_value.execute
            query.return_value.scalar_one_or_none.return_value = hash_password("different")
            with self.assertRaises(HTTPException) as error:
                management.set_account_status(8, payload, {"id": 1})
            self.assertEqual(error.exception.status_code, 400)
            begin.assert_not_called()

    def test_status_change_targets_binding_and_handles_conflict(self):
        for desired in (False, True):
            payload = management.AccountStatusChange(
                researcher_id=7, is_active=desired, current_password="admin pass",
            )
            with patch.object(management, "confirm_admin"), patch.object(management.engine, "begin") as begin:
                query = begin.return_value.__enter__.return_value.execute
                query.return_value.scalar_one.return_value = True
                result = management.set_account_status(8, payload, {"id": 1})
                self.assertEqual(result, {"status": "ok", "is_active": desired})
                statement, params = query.call_args.args
                self.assertIn("set_researcher_account_active", str(statement))
                self.assertEqual(
                    (params["actor"], params["account"], params["researcher"], params["active"]),
                    (1, 8, 7, desired),
                )
                self.assertNotIn(payload.current_password, params.values())
        with patch.object(management, "confirm_admin"), patch.object(management.engine, "begin") as begin:
            query = begin.return_value.__enter__.return_value.execute
            query.return_value.scalar_one.return_value = False
            with self.assertRaises(HTTPException) as error:
                management.set_account_status(
                    8,
                    management.AccountStatusChange(
                        researcher_id=7, is_active=False, current_password="admin pass",
                    ),
                    {"id": 1},
                )
            self.assertEqual(error.exception.status_code, 409)

    def test_disabled_session_rejected_even_when_version_matches(self):
        session = {"user_id": 7, "reset_version": 0}
        with patch.object(auth.engine, "connect") as connect:
            query = connect.return_value.__enter__.return_value.execute
            query.return_value.mappings.return_value.first.return_value = {
                "id": 7, "role": "researcher", "researcher_id": 7, "is_active": False, "reset_version": 0,
            }
            with self.assertRaises(HTTPException) as error:
                auth.current_user(SimpleNamespace(session=session))
            self.assertEqual(error.exception.status_code, 401)
            self.assertEqual(session, {})

    def test_list_accounts_only_queries_provisioned_researcher_accounts(self):
        response = Response()
        row = {
            "researcher_id": 2, "name": "林知远", "employee_no": "XXGL2021001",
            "department_name": "信息管理系", "account_id": 7, "username": "linzhiyuan", "is_active": True,
        }
        with patch.object(management.engine, "connect") as connect:
            conn = connect.return_value.__enter__.return_value
            list_result = SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: [row]))
            invite_result = SimpleNamespace(scalar_one_or_none=lambda: None)
            conn.execute.side_effect = [list_result, invite_result]
            body = management.list_accounts(response, {"id": 1})
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(body["items"], [row])
        sql = str(conn.execute.call_args_list[0].args[0])
        self.assertNotIn("LEFT JOIN", sql)
        self.assertIn("FROM app_users u", sql)
        self.assertIn("WHERE u.role = 'researcher'", sql)
