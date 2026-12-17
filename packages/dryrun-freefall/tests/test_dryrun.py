from http.server import BaseHTTPRequestHandler, HTTPServer
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.request

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
if str(PACKAGE_ROOT) not in sys.path:
    sys.path.insert(0, str(PACKAGE_ROOT))

from dryrun_freefall import DryRunFreefallHook, apply_diffs  # noqa: E402


class DryRunFreefallTestSuite(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.workspace = Path(self.tmp.name) / "repo"
        self.workspace.mkdir(parents=True)
        (self.workspace / "auth.py").write_text("SECRET = 'prod_secret'\n")
        (self.workspace / "README.md").write_text("# Demo Repo\n")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_read_your_own_writes_and_host_immutability(self) -> None:
        with DryRunFreefallHook(self.workspace) as hook:
            # Step 1: Write inside sandbox
            res = subprocess.run(
                [
                    sys.executable,
                    "-c",
                    "from pathlib import Path; "
                    "Path('auth.py').write_text('SECRET = \"updated\"\\n'); "
                    "assert Path('auth.py').read_text() == 'SECRET = \"updated\"\\n'",
                ],
                cwd=hook.sandbox_cwd,
                env=hook.env,
            )
            self.assertEqual(res.returncode, 0)

            # Host workspace remains untouched before Commit Gate
            self.assertEqual((self.workspace / "auth.py").read_text(), "SECRET = 'prod_secret'\n")

            diffs = hook.net_diffs()
            self.assertEqual(len(diffs), 1)
            self.assertEqual(diffs[0].rel_path, "auth.py")
            self.assertEqual(diffs[0].kind, "modified")

            # Apply at Commit Gate
            applied = hook.apply_all()
            self.assertEqual(applied, 1)

        self.assertEqual((self.workspace / "auth.py").read_text(), 'SECRET = "updated"\n')

    def test_transient_file_cancellation(self) -> None:
        with DryRunFreefallHook(self.workspace) as hook:
            res = subprocess.run(
                [
                    sys.executable,
                    "-c",
                    "from pathlib import Path; "
                    "Path('tmp_trace.log').write_text('temp'); "
                    "assert Path('tmp_trace.log').exists(); "
                    "Path('tmp_trace.log').unlink()",
                ],
                cwd=hook.sandbox_cwd,
                env=hook.env,
            )
            self.assertEqual(res.returncode, 0)
            self.assertEqual(hook.net_diffs(), [])

    def test_cherry_pick_excludes_unwanted_changes(self) -> None:
        with DryRunFreefallHook(self.workspace) as hook:
            (hook.sandbox_cwd / "auth.py").write_text("SECRET = 'good_change'\n")
            (hook.sandbox_cwd / ".env").write_text("BROKEN_OVERWRITE=1\n")
            (hook.sandbox_cwd / "README.md").unlink()

            diffs = {d.rel_path: d for d in hook.net_diffs()}
            self.assertEqual(set(diffs.keys()), {"auth.py", ".env", "README.md"})
            self.assertEqual(diffs["README.md"].kind, "deleted")

            # Cherry-pick only auth.py
            assert hook.session is not None
            apply_diffs(hook.session, [diffs["auth.py"]])

        self.assertEqual((self.workspace / "auth.py").read_text(), "SECRET = 'good_change'\n")
        self.assertFalse((self.workspace / ".env").exists())
        self.assertTrue((self.workspace / "README.md").exists())

    def test_panic_discard_leaves_host_untouched_and_cleans_up(self) -> None:
        with DryRunFreefallHook(self.workspace) as hook:
            sandbox_root = hook.session.root  # type: ignore[union-attr]
            (hook.sandbox_cwd / "README.md").unlink()
            (hook.sandbox_cwd / "auth.py").write_text("WIPED\n")

            # Simulate Freefall double-Esc panic kill switch
            hook.panic_discard()
            self.assertFalse(sandbox_root.exists())

        self.assertEqual((self.workspace / "auth.py").read_text(), "SECRET = 'prod_secret'\n")
        self.assertTrue((self.workspace / "README.md").exists())

    def test_tier2_http_proxy_and_git_shim_interception(self) -> None:
        upstream_hits: list[str] = []

        class ForbiddenUpstream(BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                upstream_hits.append(self.path)
                self.send_response(500)
                self.end_headers()

            def log_message(self, *args: object) -> None:
                return

        srv = HTTPServer(("127.0.0.1", 0), ForbiddenUpstream)
        upstream_port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        try:
            with DryRunFreefallHook(self.workspace) as hook:
                # 1. HTTP POST should be intercepted by Tier-2 proxy and NEVER hit ForbiddenUpstream
                proxy_host_port = hook.env["HTTP_PROXY"].replace("http://", "")
                req = urllib.request.Request(
                    f"http://127.0.0.1:{upstream_port}/v1/deploy",
                    data=b'{"env":"prod"}',
                    method="POST",
                )
                req.set_proxy(proxy_host_port, "http")
                with urllib.request.urlopen(req, timeout=5) as resp:
                    self.assertEqual(resp.status, 200)
                    body = resp.read().decode("utf-8")
                    self.assertIn("queued_by_dryrun", body)

                # 2. git push should hit shim and exit 0 without pushing
                git_res = subprocess.run(
                    ["git", "push", "origin", "main"],
                    cwd=hook.sandbox_cwd,
                    env=hook.env,
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(git_res.returncode, 0)
                self.assertIn("Queued by DryRun", git_res.stdout)

                actions = hook.queued_actions()
                self.assertEqual(len(actions), 2)
                self.assertEqual(actions[0].method, "POST")
                self.assertEqual(actions[1].method, "GIT_PUSH")
                self.assertEqual(upstream_hits, [])
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
