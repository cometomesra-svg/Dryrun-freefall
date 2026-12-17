from __future__ import annotations

import shutil
import subprocess
import urllib.request

from dryrun_freefall.cow import SandboxSession
from dryrun_freefall.diff import FileDiff
from dryrun_freefall.proxy import QueuedAction


def apply_diffs(session: SandboxSession, diffs: list[FileDiff]) -> int:
    applied = 0
    for d in diffs:
        dst = session.lower / d.rel_path
        if d.kind == "deleted":
            if dst.exists():
                dst.unlink()
                applied += 1
        else:
            src = session.upper / d.rel_path
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            applied += 1
    return applied


def replay_actions(actions: list[QueuedAction], cwd: str) -> int:
    replayed = 0
    for act in actions:
        if act.method == "GIT_PUSH":
            parts = act.target.split()
            if parts and parts[0] == "git":
                subprocess.run(parts, cwd=cwd, check=False)
                replayed += 1
        else:
            req = urllib.request.Request(
                act.target,
                data=act.payload.encode("utf-8") if act.payload else None,
                method=act.method,
            )
            with urllib.request.urlopen(req, timeout=10):
                replayed += 1
    return replayed


def run_commit_gate(
    session: SandboxSession,
    diffs: list[FileDiff],
    actions: list[QueuedAction],
    replay_network: bool = False,
) -> str:
    print(f"\n=== DryRun Commit Gate ({len(diffs)} net file changes, {len(actions)} queued actions) ===")
    for idx, d in enumerate(diffs, 1):
        print(f"[{idx}] {d.kind.upper()} {d.rel_path}")
        if d.unified:
            print(d.unified)

    for idx, a in enumerate(actions, 1):
        print(f"[ACTION {idx}] {a.method} {a.target} ({len(a.payload)} bytes)")

    if not diffs and not actions:
        print("No net changes detected. Host workspace untouched.")
        return "discarded"

    choice = input("\n[A]pply All  [C]herry-Pick  [D]iscard > ").strip().lower()
    if choice == "a":
        count = apply_diffs(session, diffs)
        print(f"Applied {count} file change(s) to {session.lower}.")
        if replay_network and actions:
            replayed = replay_actions(actions, str(session.lower))
            print(f"Replayed {replayed} queued action(s).")
        return "applied"

    if choice == "c":
        picked_diffs = [
            d
            for d in diffs
            if input(f"Apply {d.kind} {d.rel_path}? [y/N] ").strip().lower() == "y"
        ]
        count = apply_diffs(session, picked_diffs)
        print(f"Cherry-picked {count} file change(s).")
        if replay_network and actions:
            picked_actions = [
                a
                for a in actions
                if input(f"Replay {a.method} {a.target}? [y/N] ").strip().lower() == "y"
            ]
            replayed = replay_actions(picked_actions, str(session.lower))
            print(f"Replayed {replayed} queued action(s).")
        return "cherry-picked"

    print("Discarded sandbox. Zero changes written to host.")
    return "discarded"
