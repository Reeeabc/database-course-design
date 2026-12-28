import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import call, patch

from deploy import receive


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)
        self.static = self.work / "stage"
        self.package = self.work / "release.tar.gz"

    def test_wire_format(self):
        sha = b"a" * 40
        stream = io.BytesIO(sha + b" 2\n{}binary\x00data")
        commit, package = receive.receive(stream, self.work)
        self.assertEqual(commit, sha.decode())
        self.assertEqual((self.work / "bundle.json").read_bytes(), b"{}")
        self.assertEqual(package.read_bytes(), b"binary\x00data")

    def test_reject_bad_header_or_truncated_bundle(self):
        for wire in (b"shell\n", b"a" * 40 + b" 1000000\n", b"b" * 40 + b" 10\n{}"):
            with self.assertRaises(ValueError):
                receive.receive(io.BytesIO(wire), self.work)

    @patch.object(receive, "run", return_value="wrong-repository")
    def test_attestation_policy(self, run):
        sha = "f" * 40
        with self.assertRaises(ValueError):
            receive.verify(sha, self.package)
        args = run.call_args.args
        self.assertEqual(args[args.index("--source-ref") + 1], "refs/heads/main")
        self.assertEqual(args[args.index("--source-digest") + 1], sha)
        self.assertIn(f"{receive.REPO}/.github/workflows/deploy.yml", args)
        self.assertIn("--deny-self-hosted-runners", args)

    def test_archive_cannot_replace_control_files_or_create_links(self):
        for name in ("dist/../../.env.nginx", "/etc/passwd", "compose.nginx.yaml", "dist/link"):
            with tarfile.open(self.package, "w:gz") as tar:
                member = tarfile.TarInfo(name)
                if name == "dist/link":
                    member.type = tarfile.SYMTYPE
                    member.linkname = "/etc"
                tar.addfile(member)
            with self.assertRaises(ValueError):
                receive.unpack(self.package, self.static)

    def prepare_site(self):
        self.enterContext(patch.object(receive, "build_api"))
        old = self.work / "releases/9-1"
        old.mkdir(parents=True)
        (old / "index.html").write_text("old")
        (self.work / "dist").symlink_to(old)
        self.static.mkdir()
        (self.static / "index.html").write_text("new")
        self.enterContext(patch.object(receive, "WEB", self.work))
        self.enterContext(patch.object(receive, "health"))
        return self.enterContext(patch.object(receive, "run", return_value=f"{receive.IMAGE}:live\npostgres:18"))

    def test_replayed_release_is_rejected_before_backup(self):
        run = self.prepare_site()
        with self.assertRaises(ValueError):
            receive.publish(self.work, self.static, "9-1")
        run.assert_not_called()

    def test_only_switch_after_backup_and_api_success(self):
        run = self.prepare_site()
        receive.publish(self.work, self.static, "10-1")
        self.assertEqual((self.work / "dist/index.html").read_text(), "new")
        calls = run.call_args_list
        self.assertLess(calls.index(call("deploy/backup.sh")),
                        calls.index(call("docker", "tag", f"{receive.IMAGE}:ci-10-1", f"{receive.IMAGE}:live")))
        self.assertIn(call(*receive.COMPOSE, "up", "-d", "--no-deps", "--no-build",
                           "--wait", "--wait-timeout", "100", "api"), calls)

    def test_failure_rolls_back_api_and_keeps_old_frontend(self):
        self.prepare_site()
        with patch.object(receive, "activate", side_effect=[RuntimeError, None]) as activate:
            with self.assertRaises(RuntimeError):
                receive.publish(self.work, self.static, "10-1")
        self.assertEqual(activate.call_args_list, [
            call(f"{receive.IMAGE}:ci-10-1"), call(f"{receive.IMAGE}:previous"),
        ])
        self.assertEqual((self.work / "dist/index.html").read_text(), "old")
        self.assertFalse((self.work / "releases/10-1").exists())

    @patch.object(receive, "run")
    def test_changed_baseline_stops_before_docker(self, run):
        root = Path(__file__).resolve().parents[2]
        with patch.object(receive, "ROOT", root):
            backend = self.work / "backend"
            backend.mkdir()
            for name in ("Dockerfile", "requirements.txt"):
                (backend / name).write_bytes((root / "backend" / name).read_bytes())
            (backend / "requirements.txt").write_text("changed")
            with self.assertRaisesRegex(ValueError, "baseline"):
                receive.build_api(self.work, "10-1")
            run.assert_not_called()

    @patch.object(receive, "run")
    def test_build_uses_host_recipe_offline(self, run):
        root = Path(__file__).resolve().parents[2]
        with patch.object(receive, "ROOT", root):
            receive.build_api(root, "10-1")
        args = run.call_args.args
        self.assertIn("--network=none", args)
        self.assertEqual(args[args.index("-f") + 1], str(root / "deploy/update.Dockerfile"))
