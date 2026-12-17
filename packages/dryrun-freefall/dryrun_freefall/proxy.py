from __future__ import annotations

from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import threading
import urllib.request


@dataclass
class QueuedAction:
    method: str
    target: str
    payload: str


class Tier2Proxy:
    """Local HTTP proxy queuing POST/PUT/DELETE/PATCH with 200 OK (Queued by DryRun)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.actions: list[QueuedAction] = []
        self._server: ThreadingHTTPServer | None = None
        self.port: int = 0

    def start(self) -> int:
        proxy = self

        class Handler(BaseHTTPRequestHandler):
            def _queue_mutation(self) -> None:
                length = int(self.headers.get("Content-Length", "0"))
                body = (
                    self.rfile.read(length).decode("utf-8", errors="replace")
                    if length > 0
                    else ""
                )
                with proxy._lock:
                    proxy.actions.append(
                        QueuedAction(method=self.command, target=self.path, payload=body)
                    )
                resp = json.dumps(
                    {
                        "status": "queued_by_dryrun",
                        "method": self.command,
                        "target": self.path,
                    }
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("X-DryRun-Intercepted", "true")
                self.send_header("Content-Length", str(len(resp)))
                self.end_headers()
                self.wfile.write(resp)

            do_POST = _queue_mutation
            do_PUT = _queue_mutation
            do_DELETE = _queue_mutation
            do_PATCH = _queue_mutation

            def do_GET(self) -> None:
                # Forward read-only GET requests if absolute URL, else return 200 OK
                if self.path.startswith(("http://", "https://")):
                    try:
                        with urllib.request.urlopen(self.path, timeout=5) as upstream:
                            data = upstream.read()
                            self.send_response(upstream.status)
                            self.end_headers()
                            self.wfile.write(data)
                            return
                    except Exception as exc:
                        err = str(exc).encode("utf-8")
                        self.send_response(502)
                        self.end_headers()
                        self.wfile.write(err)
                        return
                self.send_response(200)
                self.end_headers()

            def log_message(self, *args: object) -> None:
                return

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = int(self._server.server_address[1])
        threading.Thread(target=self._server.serve_forever, daemon=True).start()
        return self.port

    def stop(self) -> None:
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None


def install_git_shim(shim_dir: Path, queue_file: Path) -> None:
    shim_dir.mkdir(parents=True, exist_ok=True)
    real_git = shutil.which("git") or "/usr/bin/git"
    shim = shim_dir / "git"
    shim.write_text(
        f"""#!/bin/sh
if [ "$1" = "push" ]; then
  printf 'git %s\\n' "$*" >> "{queue_file}"
  echo "[dryrun] 200 OK (Queued by DryRun: git $*)"
  exit 0
fi
exec "{real_git}" "$@"
"""
    )
    shim.chmod(0o755)


def read_git_queue(queue_file: Path) -> list[QueuedAction]:
    if not queue_file.exists():
        return []
    out: list[QueuedAction] = []
    for line in queue_file.read_text(encoding="utf-8", errors="replace").splitlines():
        clean = line.strip()
        if clean:
            out.append(QueuedAction(method="GIT_PUSH", target=clean, payload=""))
    return out
