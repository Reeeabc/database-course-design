"""Root-owned SSH forced command. No checkout, shell commands or paths from the client."""

import fcntl
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path("/opt/research-projects")
WEB = Path("/var/www/research-projects")
REPO = "Reeeabc/database-course-design"
REPO_ID = "1515033882"
IMAGE = "research-projects-api"
BASELINE = f"localhost/{IMAGE}:baseline"
COMPOSE = ("docker", "compose", "--env-file", ".env.nginx", "-f", "compose.nginx.yaml")


def run(*args):
    return subprocess.check_output(args, stdin=subprocess.DEVNULL, text=True).strip()


def timeout(signum, frame):
    raise TimeoutError("Release transfer timed out")


def receive(stream, work):
    """Read one bounded header, the Sigstore JSON bundle, then the release until EOF."""
    header = re.fullmatch(rb"([0-9a-f]{40}) ([1-9][0-9]{0,5})\n", stream.readline(64))
    if not header:
        raise ValueError("Invalid release header")
    sha = header[1].decode()
    length = int(header[2])
    bundle = stream.read(length)
    if len(bundle) != length:
        raise ValueError("Truncated attestation")
    (work / "bundle.json").write_bytes(bundle)
    package = work / "release.tar.gz"
    with package.open("xb") as out:
        while chunk := stream.read(1024 * 1024):
            if out.tell() + len(chunk) > 16 * 1024 * 1024:
                raise ValueError("Release exceeds 16 MiB")
            out.write(chunk)
    return sha, package


def verify(sha, package):
    repo_id = run(
        "gh", "attestation", "verify", str(package), "--repo", REPO,
        "--bundle", str(package.with_name("bundle.json")),
        "--custom-trusted-root", str(ROOT / "trusted_root.jsonl"),
        "--signer-workflow", f"{REPO}/.github/workflows/deploy.yml",
        "--source-ref", "refs/heads/main", "--source-digest", sha,
        "--deny-self-hosted-runners", "--format", "json",
        "--jq", ".[].verificationResult.signature.certificate.sourceRepositoryIdentifier",
    )
    if repo_id != REPO_ID:
        raise ValueError("Unexpected repository identity")


def unpack(package, static):
    # Never extract links, ownership, permissions, or paths outside the staging area.
    with tarfile.open(package, "r|gz") as archive:
        for item in archive:
            path = Path(item.name)
            if path.is_absolute() or ".." in path.parts or not (item.isfile() or item.isdir()):
                raise ValueError("Invalid archive entry")
            if item.isdir():
                continue
            if path in (Path("version"), Path("backend/Dockerfile"), Path("backend/requirements.txt")):
                dest = package.parent / path
            elif path.parts[:2] == ("backend", "app"):
                dest = package.parent / path
            elif path.parts[:1] == ("dist",):
                dest = static / path.relative_to("dist")
            else:
                raise ValueError("Unexpected release file")
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as src, dest.open("xb") as out:
                shutil.copyfileobj(src, out)
    if not (static / "index.html").stat().st_size:
        raise ValueError("Empty frontend")
    return (package.parent / "version").read_text().strip()


def build_api(work, version):
    backend = work / "backend"
    for name in ("Dockerfile", "requirements.txt"):
        if (backend / name).read_bytes() != (ROOT / "backend" / name).read_bytes():
            raise ValueError(f"Update the host's trusted API baseline first ({name} changed)")
    if not (backend / "app/main.py").is_file():
        raise ValueError("Missing API application")
    run("docker", "image", "inspect", "--format", "{{.Id}}", BASELINE)
    run("docker", "build", "--network=none", "--pull=false",
        "-f", str(ROOT / "deploy/update.Dockerfile"), "-t", f"{IMAGE}:ci-{version}", str(backend))


def version_key(version):
    if not re.fullmatch(r"[0-9]{1,12}-[0-9]{1,6}", version):
        raise ValueError("Invalid release version")
    return tuple(map(int, version.split("-")))


def health():
    for path, expected in (
        ("health", {"status": "ok"}),
        ("auth/registration-config", {"invite_required": True}),
    ):
        with urllib.request.urlopen(f"http://127.0.0.1:18001/api/{path}", timeout=5) as res:
            if json.load(res) != expected:
                raise RuntimeError("API health or invitation check failed")


def activate(image):
    run("docker", "tag", image, f"{IMAGE}:live")
    run(*COMPOSE, "up", "-d", "--no-deps", "--no-build", "--wait", "--wait-timeout", "100", "api")
    health()


def publish(work, static, version):
    live = WEB / "dist"
    releases = WEB / "releases"
    old = live.readlink()
    if old.parent != releases or not (old / "index.html").is_file():
        raise RuntimeError("Expected a bootstrapped site")
    if version_key(version) <= version_key(old.name):
        raise ValueError("Stale release")
    configured = run(*COMPOSE, "config", "--images", "api")
    if f"{IMAGE}:live" not in configured.splitlines():
        raise RuntimeError("Unexpected API image configuration")
    health()
    container = run(*COMPOSE, "ps", "-q", "api")
    previous = run("docker", "inspect", "-f", "{{.Image}}", container)
    build_api(work, version)
    run("deploy/backup.sh")
    run("docker", "tag", previous, f"{IMAGE}:previous")
    target = releases / version
    static.chmod(0o755)
    static.rename(target)
    # The symlink rename is the last step. Until then Nginx serves the previous build.
    try:
        activate(f"{IMAGE}:ci-{version}")
        link = WEB / ".next-dist"
        link.unlink(missing_ok=True)
        link.symlink_to(target)
        link.replace(live)
    except Exception:
        activate(f"{IMAGE}:previous")
        target.rename(static)
        print("Publish failed, previous API restored", file=sys.stderr)
        raise


def main():
    os.chdir(ROOT)
    os.umask(0o022)
    with open(".deploy.lock", "a") as lock, tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        work = Path(tmp)
        signal.signal(signal.SIGALRM, timeout)
        signal.alarm(600)
        sha, package = receive(sys.stdin.buffer, work)
        signal.alarm(0)
        verify(sha, package)
        # Finish switching or rolling back even if the SSH client disconnects.
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
        with tempfile.TemporaryDirectory(dir=WEB / "releases") as stage:
            static = Path(stage) / "dist"
            version = unpack(package, static)
            publish(work, static, version)
        print(f"Published {sha} ({version})")


if __name__ == "__main__":
    main()
