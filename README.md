# DryRun (`dryrun-freefall`) — Optimistic Copy-on-Write Sandbox & Commit Gate

An open-source, OS-level **Dry-Run Sandbox Wrapper** and **Python Hook** (`dryrun-freefall`) that gives autonomous local AI agents—such as [Freefall](https://github.com/walidboulanouar/freefall), Claude Code, and custom CLI agents—an instant `Cmd+Z` / `Ctrl+Z` undo gate without slowing down execution.

---

## 1. The Problem Statement

Autonomous desktop and coding agents can execute complex, multi-step workflows across a user's filesystem, terminal, and web APIs. However, running them unsupervised forces an unacceptable trade-off:

| Approach | Speed | Multi-Step Compatibility | Safety |
| :--- | :--- | :--- | :--- |
| **YOLO Mode (No Sandbox)** | Instant | Works | One hallucination (`rm -rf`, `.env` overwrite, `git push`) causes permanent damage |
| **Step-by-Step Prompts** | Slow | Causes alert fatigue | Breaks autonomous background execution |
| **Heavy Containers / VMs** | Slow startup | Disconnected from desktop state | Heavy setup for everyday local workflows |

Simply blocking writes until user approval breaks multi-step workflows immediately because later steps depend on reading or executing files created in earlier steps.

### How `dryrun-freefall` Complements Freefall

[Freefall](https://github.com/walidboulanouar/freefall) already includes a **screen-only dry-run** (drawing target indicators without dispatching mouse/keyboard clicks) and **risky-action confirmations**. When running `--live` or invoking terminal/MCP tools, `dryrun-freefall` closes the remaining gap:

- **Optimistic Filesystem Isolation (Read-Your-Own-Writes):** Agents write, edit, and delete files at 100% native speed inside an ephemeral Copy-on-Write layer (`APFS clonefile` + `sandbox-exec` on macOS, `OverlayFS` + `unshare` on Linux) while the real host directory remains untouched.
- **Tier-2 Network & Git Interception:** Outbound `POST`, `PUT`, `DELETE`, `PATCH`, and `git push` calls are intercepted by a local proxy and `git` shim that return `200 OK (Queued by DryRun)` so the agent stays unblocked while payloads are logged.
- **Post-Execution Atomic Commit Gate:** When the agent exits, temporary files created and deleted in the same session cancel out automatically, and the user reviews a clean net unified diff to choose **`[A]pply All`**, **`[C]herry-Pick`**, or **`[D]iscard`**.

---

## 2. How It Works

```text
  $ dryrun freefall run --live "refactor auth and deploy"
                     │
     ┌───────────────┴───────────────┐
     ▼                               ▼
Tier-1 CoW Filesystem          Tier-2 Local Proxy & Shim
- macOS: APFS cp -cR +         - HTTP_PROXY queues POST/PUT/DELETE/PATCH
  sandbox-exec Seatbelt          & returns 200 OK (Queued by DryRun)
- Linux: OverlayFS + unshare   - PATH git-shim queues `git push`
     │                               │
     └───────────────┬───────────────┘
                     ▼
        Agent Executes at Full Speed
      (Reads its own writes immediately)
                     │
                     ▼  exit / double-Esc panic
         Post-Execution Commit Gate
    [A]pply All  │  [C]herry-Pick  │  [D]iscard
```

1. **Setup:** Snapshots baseline file hashes and initializes an isolated CoW workspace plus a local ephemeral HTTP proxy (`127.0.0.1:<port>`) and `git` shim.
2. **Optimistic Execution:** Launches the wrapped agent (`freefall`, `claude`, `python agent.py`) inside the sandbox (`HTTP_PROXY` / `HTTPS_PROXY` / `PATH` configured automatically).
3. **Net-Diff Reconciliation:** On exit, compares the final sandbox state against the baseline—automatically cancelling out transient files created and deleted mid-run—and displays unified line diffs alongside queued network/git actions.
4. **Atomic Commit or Instant Rollback:** Applies only approved changes to the host workspace (and optionally replays queued actions) or deletes the ephemeral sandbox directory with zero host mutations.

---

## 3. Repository Layout

- `packages/dryrun-freefall/` — Zero-dependency Python 3.11+ package (`dryrun` CLI, `DryRunFreefallHook`, Tier-2 proxy, net-diff engine, Commit Gate, and automated `unittest` suite).
- `src/` — Interactive **DryRun Sandbox Workbench** web app (in-browser CoW simulator, OS isolation reference, and starter code blueprints in Rust, Go, and Python).
- `LICENSE` — MIT License.

---

## 4. How to Plug Into Freefall & Test

### Prerequisites
- Python `3.11+`
- For live Freefall integration: macOS 14+ (Apple Silicon) with [`walidboulanouar/freefall`](https://github.com/walidboulanouar/freefall) installed.

### Step 1: Install `dryrun-freefall`

```bash
git clone <your-github-repo-url>
cd <repo-folder>
pip install -e ./packages/dryrun-freefall
```

### Step 2: Run the Automated Test Suite

Verify CoW isolation, Read-Your-Own-Writes, transient file cancellation, cherry-picking, panic-discard rollback, and Tier-2 HTTP/`git push` interception:

```bash
python3 -m unittest discover -s packages/dryrun-freefall/tests -v
```

### Step 3: Plug Into Freefall

#### Option A — CLI Wrapper (Zero Changes to Freefall)

Wrap Freefall or an MCP client driving Freefall's MCP server:

```bash
# Test Freefall's deterministic offline demo inside the sandbox first
dryrun freefall run --provider fake:demo --decider local --text "hi"

# Wrap Freefall live mode with CoW + Tier-2 rollback protection
dryrun freefall run --live "update auth config and push"

# Or wrap Claude Code driving Freefall's MCP server
dryrun claude
```

#### Option B — Embed `DryRunFreefallHook` in Freefall's Python Backend

Import `DryRunFreefallHook` inside Freefall's execution loop / safety gate and wire its rollback directly to Freefall's double-`Esc` kill switch:

```python
from pathlib import Path
from dryrun_freefall import DryRunFreefallHook

with DryRunFreefallHook(Path.cwd()) as hook:
    # Run Freefall's tool/shell executor inside hook.sandbox_cwd with hook.env
    rc = run_freefall_workflow(cwd=hook.sandbox_cwd, env=hook.env)

    # Wire Freefall's double-Esc panic switch to instant rollback
    if user_triggered_panic_esc:
        hook.panic_discard()
    else:
        hook.prompt_commit_gate()  # [A]pply All, [C]herry-Pick, [D]iscard
```

---

## 5. Interactive Web Workbench (Optional)

To run the visual Copy-on-Write simulator and Rust/Go/Python code exporter locally:

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.
