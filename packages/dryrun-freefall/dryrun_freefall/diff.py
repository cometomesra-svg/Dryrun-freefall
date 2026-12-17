from __future__ import annotations

from dataclasses import dataclass
import difflib
from pathlib import Path

from dryrun_freefall.cow import IGNORED_DIRS, SandboxSession


@dataclass
class FileDiff:
    rel_path: str
    kind: str  # "added" | "modified" | "deleted"
    unified: str


def _scan_files(root: Path) -> set[str]:
    found: set[str] = set()
    if not root.exists():
        return found
    for p in root.rglob("*"):
        if any(part in IGNORED_DIRS for part in p.relative_to(root).parts):
            continue
        if p.is_file() and not p.is_symlink():
            found.add(p.relative_to(root).as_posix())
    return found


def compute_net_diff(session: SandboxSession) -> list[FileDiff]:
    """
    Computes net filesystem changes across added, modified, and deleted paths.
    Files created and deleted inside the same session do not appear in baseline
    or final upper, so transient temp files cancel out automatically.
    """
    if session.backend == "linux-overlayfs":
        return _compute_overlayfs_diff(session.lower, session.upper)
    return _compute_snapshot_diff(session.lower, session.upper, session.baseline_hashes)


def _compute_snapshot_diff(
    lower: Path,
    upper: Path,
    baseline_hashes: dict[str, str],
) -> list[FileDiff]:
    diffs: list[FileDiff] = []
    upper_files = _scan_files(upper)
    baseline_paths = set(baseline_hashes.keys())

    # Deleted files: present in baseline, absent from upper
    for rel in sorted(baseline_paths - upper_files):
        old_lines = (lower / rel).read_text(errors="replace").splitlines(keepends=True)
        unified = "".join(
            difflib.unified_diff(old_lines, [], fromfile=f"a/{rel}", tofile="/dev/null")
        )
        diffs.append(FileDiff(rel_path=rel, kind="deleted", unified=unified))

    # Added or Modified files
    for rel in sorted(upper_files):
        new_path = upper / rel
        new_lines = new_path.read_text(errors="replace").splitlines(keepends=True)
        if rel not in baseline_paths:
            unified = "".join(
                difflib.unified_diff([], new_lines, fromfile="/dev/null", tofile=f"b/{rel}")
            )
            diffs.append(FileDiff(rel_path=rel, kind="added", unified=unified))
        else:
            old_lines = (lower / rel).read_text(errors="replace").splitlines(keepends=True)
            if old_lines != new_lines:
                unified = "".join(
                    difflib.unified_diff(
                        old_lines, new_lines, fromfile=f"a/{rel}", tofile=f"b/{rel}"
                    )
                )
                diffs.append(FileDiff(rel_path=rel, kind="modified", unified=unified))

    return diffs


def _compute_overlayfs_diff(lower: Path, upper: Path) -> list[FileDiff]:
    diffs: list[FileDiff] = []
    for p in sorted(upper.rglob("*")):
        if p.is_dir():
            continue
        rel = p.relative_to(upper)
        if p.name.startswith(".wh.") and p.name != ".wh..wh..opq":
            target = rel.with_name(p.name[4:]).as_posix()
            lower_file = lower / target
            if lower_file.exists():
                old = lower_file.read_text(errors="replace").splitlines(keepends=True)
                u = "".join(difflib.unified_diff(old, [], f"a/{target}", "/dev/null"))
                diffs.append(FileDiff(rel_path=target, kind="deleted", unified=u))
            continue

        rel_str = rel.as_posix()
        lower_file = lower / rel
        new_lines = p.read_text(errors="replace").splitlines(keepends=True)
        if not lower_file.exists():
            u = "".join(difflib.unified_diff([], new_lines, "/dev/null", f"b/{rel_str}"))
            diffs.append(FileDiff(rel_path=rel_str, kind="added", unified=u))
        else:
            old_lines = lower_file.read_text(errors="replace").splitlines(keepends=True)
            if old_lines != new_lines:
                u = "".join(
                    difflib.unified_diff(old_lines, new_lines, f"a/{rel_str}", f"b/{rel_str}")
                )
                diffs.append(FileDiff(rel_path=rel_str, kind="modified", unified=u))
    return diffs
