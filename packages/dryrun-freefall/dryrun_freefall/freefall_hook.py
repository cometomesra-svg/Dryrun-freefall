from __future__ import annotations

import os
from pathlib import Path
import shutil
import sys

from dryrun_freefall.cow import SandboxSession, create_sandbox, run_in_sandbox
from dryrun_freefall.diff import FileDiff, compute_net_diff
from dryrun_freefall.gate import apply_diffs, run_commit_gate
from dryrun_freefall.proxy import QueuedAction, Tier2Proxy, install_git_shim, read_git_queue


class DryRunFreefallHook:
    """
    Plug-in lifecycle hook for Freefall (or any Python-hosted agent runner).

    Usage inside Freefall's execution loop:
        with DryRunFreefallHook(Path.cwd()) as hook:
            rc = run_freefall_tool_loop(cwd=hook.sandbox_cwd, env=hook.env)
            if panic_esc_pressed:
                hook.panic_discard()
            else:
                hook.prompt_commit_gate()
    """

    def __init__(self, workspace: Path) -> None:
        self.workspace = workspace.resolve()
        self.session: SandboxSession | None = None
        self.proxy: Tier2Proxy | None = None
        self.shim_dir: Path | None = None
        self.git_queue_file: Path | None = None
        self._discarded = False

    def __enter__(self) -> DryRunFreefallHook:
        self.session = create_sandbox(self.workspace)
        self.shim_dir = self.session.root / "shims"
        self.git_queue_file = self.session.root / "git_queue.jsonl"
        install_git_shim(self.shim_dir, self.git_queue_file)

        self.proxy = Tier2Proxy()
        self.proxy.start()
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.cleanup()

    @property
    def sandbox_cwd(self) -> Path:
        if not self.session:
            raise RuntimeError("DryRunFreefallHook must be entered before accessing sandbox_cwd")
        return self.session.active_cwd

    @property
    def env(self) -> dict[str, str]:
        if not self.proxy or not self.shim_dir:
            raise RuntimeError("DryRunFreefallHook must be entered before accessing env")
        merged_env = os.environ.copy()
        merged_env["PATH"] = f"{self.shim_dir}:{merged_env.get('PATH', '')}"
        proxy_url = f"http://127.0.0.1:{self.proxy.port}"
        merged_env["HTTP_PROXY"] = proxy_url
        merged_env["HTTPS_PROXY"] = proxy_url
        merged_env["DRYRUN_ACTIVE"] = "1"
        return merged_env

    def net_diffs(self) -> list[FileDiff]:
        if not self.session or self._discarded:
            return []
        return compute_net_diff(self.session)

    def queued_actions(self) -> list[QueuedAction]:
        actions: list[QueuedAction] = []
        if self.proxy:
            actions.extend(self.proxy.actions)
        if self.git_queue_file:
            actions.extend(read_git_queue(self.git_queue_file))
        return actions

    def apply_all(self) -> int:
        if not self.session or self._discarded:
            return 0
        return apply_diffs(self.session, self.net_diffs())

    def panic_discard(self) -> None:
        """Immediate rollback hook for Freefall's double-Esc emergency kill switch."""
        self._discarded = True
        self.cleanup()

    def prompt_commit_gate(self, replay_network: bool = False) -> str:
        if not self.session or self._discarded:
            return "discarded"
        return run_commit_gate(
            self.session,
            self.net_diffs(),
            self.queued_actions(),
            replay_network=replay_network,
        )

    def cleanup(self) -> None:
        if self.proxy:
            self.proxy.stop()
            self.proxy = None
        if self.session:
            shutil.rmtree(self.session.root, ignore_errors=True)
            self.session = None


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: dryrun <agent-command> [args...]", file=sys.stderr)
        sys.exit(2)

    cmd = sys.argv[1:]
    with DryRunFreefallHook(Path.cwd()) as hook:
        assert hook.session is not None
        rc = run_in_sandbox(hook.session, cmd, hook.env)
        print(f"\n[dryrun] Child exited ({rc}) via {hook.session.backend}")
        hook.prompt_commit_gate()


if __name__ == "__main__":
    main()
