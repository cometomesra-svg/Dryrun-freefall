from __future__ import annotations

from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile


IGNORED_DIRS = {".git", "node_modules", "__pycache__", ".venv"}


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def snapshot_tree(root: Path) -> dict[str, str]:
    """Captures baseline relative-path -> sha256 map before sandbox execution."""
    baseline: dict[str, str] = {}
    for p in sorted(root.rglob("*")):
        if any(part in IGNORED_DIRS for part in p.relative_to(root).parts):
            continue
        if p.is_file() and not p.is_symlink():
            rel = p.relative_to(root).as_posix()
            baseline[rel] = _sha256_file(p)
    return baseline


@dataclass
class SandboxSession:
    root: Path
    lower: Path
    upper: Path
    work: Path
    merged: Path
    baseline_hashes: dict[str, str]
    backend: str  # "macos-apfs" | "linux-overlayfs" | "cow-staging"
    seatbelt_profile: Path | None = None

    @property
    def active_cwd(self) -> Path:
        return self.merged if self.backend == "linux-overlayfs" else self.upper


def _can_use_linux_overlay() -> bool:
    if platform.system() != "Linux":
        return False
    return shutil.which("unshare") is not None and os.environ.get("DRYRUN_FORCE_STAGING") != "1"


def _copy_workspace(src: Path, dst: Path) -> None:
    def _ignore(_dir: str, names: list[str]) -> set[str]:
        return {n for n in names if n in IGNORED_DIRS}

    shutil.copytree(src, dst, symlinks=True, ignore=_ignore)


def create_sandbox(host_dir: Path) -> SandboxSession:
    lower = host_dir.resolve()
    root = Path(tempfile.mkdtemp(prefix="dryrun-"))
    upper = root / "upper"
    work = root / "work"
    merged = root / "merged"
    baseline = snapshot_tree(lower)

    system = platform.system()

    if system == "Darwin":
        # Prefer native APFS zero-byte CoW clone (clonefile(2))
        res = subprocess.run(["cp", "-cR", str(lower), str(upper)], capture_output=True)
        if res.returncode != 0:
            _copy_workspace(lower, upper)
        seatbelt = root / "dryrun.sb"
        seatbelt.write_text(
            f'(version 1)\n(allow default)\n'
            f'(deny file-write* (subpath "{lower}"))\n'
            f'(allow file-write* (subpath "{upper}"))\n'
        )
        return SandboxSession(
            root=root,
            lower=lower,
            upper=upper,
            work=work,
            merged=merged,
            baseline_hashes=baseline,
            backend="macos-apfs",
            seatbelt_profile=seatbelt,
        )

    if _can_use_linux_overlay():
        # Probe whether unprivileged overlay mount works in this kernel/container
        upper.mkdir(parents=True, exist_ok=True)
        work.mkdir(parents=True, exist_ok=True)
        merged.mkdir(parents=True, exist_ok=True)
        opts = f"lowerdir={lower},upperdir={upper},workdir={work},userxattr"
        probe = subprocess.run(
            [
                "unshare",
                "--user",
                "--map-root-user",
                "--mount",
                "--",
                "sh",
                "-c",
                f"mount -t overlay overlay -o '{opts}' '{merged}'",
            ],
            capture_output=True,
        )
        if probe.returncode == 0:
            return SandboxSession(
                root=root,
                lower=lower,
                upper=upper,
                work=work,
                merged=merged,
                baseline_hashes=baseline,
                backend="linux-overlayfs",
            )
        shutil.rmtree(upper, ignore_errors=True)

    # Portable snapshot-staging fallback (works in restricted containers/CI)
    _copy_workspace(lower, upper)
    return SandboxSession(
        root=root,
        lower=lower,
        upper=upper,
        work=work,
        merged=merged,
        baseline_hashes=baseline,
        backend="cow-staging",
    )


def run_in_sandbox(
    session: SandboxSession,
    cmd: list[str],
    env: dict[str, str],
) -> int:
    if session.backend == "macos-apfs" and session.seatbelt_profile and shutil.which("sandbox-exec"):
        proc = subprocess.run(
            ["sandbox-exec", "-f", str(session.seatbelt_profile), *cmd],
            cwd=session.upper,
            env=env,
        )
        return proc.returncode

    if session.backend == "linux-overlayfs":
        opts = (
            f"lowerdir={session.lower},"
            f"upperdir={session.upper},"
            f"workdir={session.work},userxattr"
        )
        shell_cmd = (
            f"mount -t overlay overlay -o '{opts}' '{session.merged}' && "
            f"cd '{session.merged}' && exec \"$@\""
        )
        proc = subprocess.run(
            [
                "unshare",
                "--user",
                "--map-root-user",
                "--mount",
                "--fork",
                "--",
                "sh",
                "-c",
                shell_cmd,
                "dryrun-init",
                *cmd,
            ],
            env=env,
        )
        return proc.returncode

    proc = subprocess.run(cmd, cwd=session.upper, env=env)
    return proc.returncode
