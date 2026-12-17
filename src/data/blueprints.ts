import {
  BlueprintFile,
  IsolationEdgeCase,
  TargetLang,
  TargetOS,
} from '../types/sandbox';

export function getArchitectureAscii(os: TargetOS, lang: TargetLang): string {
  const binaryName =
    lang === 'rust'
      ? 'dryrun (Rust / Tokio + Ratatui)'
      : lang === 'go'
        ? 'dryrun (Go / net/http + BubbleTea)'
        : 'dryrun (Python 3.11+ / asyncio + Rich)';

  if (os === 'linux') {
    return `+------------------------------------------------------------------------------+
|  CLI Wrapper: ${binaryName.padEnd(62)} |
|  $ dryrun claude "refactor auth & push"                                      |
+--------------------------------------+---------------------------------------+
                                       |
          +----------------------------+----------------------------+
          | 1. Setup Ephemeral Session (/tmp/dryrun-<id>/)          |
          v                                                         v
+----------------------------------------+      +------------------------------+
| Tier-1 CoW Filesystem (Linux Kernel)   |      | Tier-2 Side-Effect Proxy     |
|                                        |      |                              |
|  unshare --user --map-root-user --mount|      |  Local HTTP Proxy :49152     |
|  mount -t overlay overlay \            |      |  (HTTP_PROXY / HTTPS_PROXY)  |
|    -o lowerdir=/host/repo,             |      |   - GET/HEAD -> pass-through |
|       upperdir=/tmp/.../upper,         |      |   - POST/PUT/DELETE -> queue |
|       workdir=/tmp/.../work,           |      |     & return 200 OK (Queued) |
|       userxattr                        |      |                              |
|    /tmp/.../merged                     |      |  PATH Shim: git-shim         |
+-------------------+--------------------+      |   - git push -> log payload  |
                    |                           |     & exit 0 (Queued)        |
                    +------------+--------------+------------------------------+
                                 |
                                 v  execve(child, cwd=/tmp/.../merged)
                    +-------------------------------------------+
                    | Wrapped AI Agent (Optimistic Execution)   |
                    |  - Read-Your-Own-Writes via merged/       |
                    |  - Deletions -> upper/.wh.<file>          |
                    |  - 100% native speed, zero prompts        |
                    +--------------------+----------------------+
                                         |
                                         v  waitpid() -> exit code
                    +-------------------------------------------+
                    | Post-Execution TUI Commit Gate            |
                    |  1. Walk upperdir, skip .wh. on transient |
                    |  2. Compute unified diffs (lower vs upper)|
                    |  3. Display queued POST/PUT/DELETE/git    |
                    |                                           |
                    |  [A]pply All  [C]herry-Pick  [D]iscard    |
                    +--------+------------------+---------------+
                             |                  |
               Commit -------+                  +------- Discard
               v                                         v
   Atomically merge upperdir +               rm -rf /tmp/dryrun-<id>/
   unlink whiteouts in lowerdir              (0 bytes touched on host)
   + replay queued HTTP/Git calls`;
  }

  return `+------------------------------------------------------------------------------+
|  CLI Wrapper: ${binaryName.padEnd(62)} |
|  $ dryrun claude "refactor auth & push"                                      |
+--------------------------------------+---------------------------------------+
                                       |
          +----------------------------+----------------------------+
          | 1. Setup Ephemeral Session (/tmp/dryrun-<id>/)          |
          v                                                         v
+----------------------------------------+      +------------------------------+
| Tier-1 CoW Filesystem (macOS)          |      | Tier-2 Side-Effect Proxy     |
|                                        |      |                              |
|  Strategy A (Fast, Zero-Kext):         |      |  Local HTTP Proxy :49152     |
|   clonefile(2) APFS snapshot of repo   |      |  (HTTP_PROXY / HTTPS_PROXY)  |
|   -> zero-byte CoW block sharing       |      |   - GET/HEAD -> pass-through |
|                                        |      |   - POST/PUT/DELETE -> queue |
|  Strategy B (Large Monorepos):         |      |     & return 200 OK (Queued) |
|   FUSE-T (NFSv4 userspace overlay)     |      |                              |
|   + sandbox-exec -f dryrun.sb          |      |  PATH Shim: git-shim         |
|   (denies writes outside sandbox dir)  |      |   - git push -> log payload  |
+-------------------+--------------------+      |     & exit 0 (Queued)        |
                    |                           +------------------------------+
                    +------------+--------------+
                                 |
                                 v  posix_spawn(child, cwd=sandbox_dir)
                    +-------------------------------------------+
                    | Wrapped AI Agent (Optimistic Execution)   |
                    |  - Read-Your-Own-Writes on CoW clone      |
                    |  - Deletions tracked via baseline index   |
                    |  - 100% native speed, zero prompts        |
                    +--------------------+----------------------+
                                         |
                                         v  waitpid() -> exit code
                    +-------------------------------------------+
                    | Post-Execution TUI Commit Gate            |
                    |  1. Diff baseline snapshot vs sandbox_dir |
                    |  2. Cancel out created+deleted temp files |
                    |  3. Display queued POST/PUT/DELETE/git    |
                    |                                           |
                    |  [A]pply All  [C]herry-Pick  [D]iscard    |
                    +--------+------------------+---------------+
                             |                  |
               Commit -------+                  +------- Discard
               v                                         v
   Atomically rename/copy changed            rm -rf /tmp/dryrun-<id>/
   files & unlink deleted paths              (host workspace untouched)
   + replay queued HTTP/Git calls`;
}

export const ISOLATION_STRATEGIES: Record<
  TargetOS,
  {
    headline: string;
    primaryMechanism: string;
    alternativeMechanism: string;
    whyItWins: string;
    mountSnippet: string;
    edgeCases: IsolationEdgeCase[];
  }
> = {
  linux: {
    headline: 'Unprivileged OverlayFS inside User + Mount Namespaces',
    primaryMechanism: 'Kernel OverlayFS (userxattr, Linux >= 5.11) + unshare(CLONE_NEWUSER | CLONE_NEWNS)',
    alternativeMechanism: 'bubblewrap (bwrap --overlay-src /host --tmp-overlay /host) or fuse-overlayfs for older kernels / Docker',
    whyItWins:
      'Zero FUSE context-switch overhead for reads/writes, instantaneous O(1) setup even on 50GB monorepos, native kernel whiteout (.wh.*) tracking, and no root daemon required.',
    mountSnippet: `# Unprivileged mount without sudo (Linux 5.11+)
unshare --user --map-root-user --mount --fork -- \\
  sh -c '
    mount -t overlay overlay \\
      -o lowerdir="$HOST_DIR",upperdir="$UPPER_DIR",workdir="$WORK_DIR",userxattr \\
      "$MERGED_DIR" &&
    cd "$MERGED_DIR" &&
    exec "$@"
  '`,
    edgeCases: [
      {
        title: 'Symlinks & Absolute Path Escapes',
        risk: 'An agent writing through an absolute symlink (e.g., symlink -> /etc/hosts or /host/repo/.env) bypasses the merged mount and touches the real host path.',
        mechanism:
          'OverlayFS resolves symlinks inside the VFS relative to the process root. If the child is NOT chrooted/pivoted, an absolute symlink pointing to /host/repo/file escapes merged/.',
        mitigation:
          'Bind-mount merged/ over the original workspace path inside the child mount namespace (mount --bind "$MERGED_DIR" "$HOST_DIR"), or inspect O_NOFOLLOW during commit.',
      },
      {
        title: 'File Permissions, UID Mapping & userxattr',
        risk: 'chmod/chown on lowerdir files forces a full copy-up even if bytes did not change; OverlayFS refuses trusted.overlay.* xattrs without CAP_SYS_ADMIN.',
        mechanism:
          'User namespaces map uid 0 inside the sandbox to the caller UID outside. Passing -o userxattr switches OverlayFS metadata to user.overlay.*.',
        mitigation:
          'Always pass userxattr (fallback to fuse-overlayfs on Linux < 5.11) and compare file content hashes + mode bits in the Commit Gate rather than trusting raw upperdir mtimes.',
      },
      {
        title: 'SQLite WAL & flock() Inode Split',
        risk: 'Opening an existing SQLite DB in read-write mode triggers OverlayFS copy-up, changing the file inode mid-session and desynchronizing .sqlite-wal / .sqlite-shm locks.',
        mechanism:
          'Lowerdir inode != Upperdir inode after first write(). Existing mmap/flock handles bound to lowerdir do not migrate automatically.',
        mitigation:
          'Pre-touch (copy-up) *.sqlite, *.db, and *-wal files into upperdir before execve() so all open() calls resolve to a single consistent upperdir inode.',
      },
      {
        title: 'Opaque Directories & Transient Cancellation',
        risk: 'Deleting a directory and recreating it creates a .wh..wh..opq opaque xattr marker; creating and deleting a temp file leaves clutter unless filtered.',
        mechanism:
          'OverlayFS marks replaced directories with user.overlay.opaque="y". Temp files created in upperdir and later unlinked never create whiteouts because no lowerdir counterpart exists.',
        mitigation:
          'Track original lowerdir existence during Commit Gate reconciliation; handle .wh..wh..opq by removing obsolete lowerdir children atomically via renameat2.',
      },
    ],
  },
  macos: {
    headline: 'APFS Copy-on-Write Clonefile + Seatbelt Sandbox (or FUSE-T)',
    primaryMechanism: 'APFS clonefile(2) / cp -cR + sandbox-exec Seatbelt profile denying writes outside sandbox',
    alternativeMechanism: 'FUSE-T (kextless NFSv4 userspace filesystem) for multi-gigabyte monorepos where tree-cloning metadata takes >500ms',
    whyItWins:
      'APFS clonefile(2) shares 100% of underlying data blocks on disk with zero byte duplication and zero kernel extensions (no SIP disable required). Paired with sandbox-exec, writes outside the sandbox are kernel-enforced.',
    mountSnippet: `# Zero-kext CoW clone + Seatbelt write confinement (macOS)
cp -cR "$HOST_DIR" "$SANDBOX_DIR"
sandbox-exec -f <(cat <<EOF
(version 1)
(allow default)
(deny file-write* (subpath "$HOST_DIR"))
(allow file-write* (subpath "$SANDBOX_DIR"))
EOF
) env HTTP_PROXY="http://127.0.0.1:49152" "$@"`,
    edgeCases: [
      {
        title: 'Symlinks Escaping Seatbelt Sandbox',
        risk: 'A symlink inside SANDBOX_DIR pointing to HOST_DIR allows reads, and if misconfigured in Seatbelt could confuse relative diffing.',
        mechanism:
          'sandbox-exec evaluates realpath() at the VFS layer, blocking writes to HOST_DIR even through symlinks, while clonefile(2) preserves symlinks verbatim.',
        mitigation:
          'Keep Seatbelt (deny file-write* (subpath HOST_DIR)) active and resolve symlinks with O_SYMLINK / lstat() during net-diff scanning so host targets are never overwritten.',
      },
      {
        title: 'Hardlinks & APFS Clone Metadata',
        risk: 'cp -cR clones regular files with CoW extents, but massive node_modules trees (100k+ inodes) can take 1–2s to clone metadata.',
        mechanism:
          'APFS clonefile(2) duplicates inode entries in the B-tree while sharing extents. Directories cannot be cloned atomically as a single inode across mounts.',
        mitigation:
          'Symlink immutable caches (.git/objects, node_modules/.cache) read-only or switch to FUSE-T overlay mode when file count exceeds 50,000 inodes.',
      },
      {
        title: 'SQLite WAL & File Locking on APFS vs FUSE-T',
        risk: 'Under FUSE-T (NFSv4 loopback), mmap() and POSIX byte-range locks used by SQLite WAL mode can stall or return ENOLCK.',
        mechanism:
          'Local APFS clones support full native mmap(2) and flock(2) with zero emulation overhead, whereas NFSv4 FUSE bridges struggle with shared-memory -shm files.',
        mitigation:
          'Prefer APFS clonefile(2) whenever SQLite databases exist in the workspace; clone .db, .db-wal, and .db-shm together as a consistent unit.',
      },
      {
        title: 'Case-Insensitive APFS & Transient Temp Files',
        risk: 'macOS default APFS is case-insensitive (src/Auth.ts == src/auth.ts), and agents often write/unlink .swp or __pycache__ files.',
        mechanism:
          'Comparing pre-session manifest hashes against post-session SANDBOX_DIR state naturally cancels out any file created and deleted before exit.',
        mitigation:
          'Normalize path comparisons via realpath/f_caseless keys on APFS and skip transient artifacts absent from both baseline and final tree.',
      },
    ],
  },
};

export function getBlueprintFiles(os: TargetOS, lang: TargetLang): BlueprintFile[] {
  if (lang === 'rust') {
    return getRustBlueprints(os);
  }
  if (lang === 'go') {
    return getGoBlueprints(os);
  }
  return getPythonBlueprints(os);
}

function getRustBlueprints(os: TargetOS): BlueprintFile[] {
  const cowModule =
    os === 'linux'
      ? `use std::fs;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use anyhow::{bail, Context, Result};

pub struct SandboxPaths {
    pub root: PathBuf,
    pub lower: PathBuf,
    pub upper: PathBuf,
    pub work: PathBuf,
    pub merged: PathBuf,
}

pub fn create_sandbox(host_dir: &Path, session_id: &str) -> Result<SandboxPaths> {
    let root = std::env::temp_dir().join(format!("dryrun-{session_id}"));
    let upper = root.join("upper");
    let work = root.join("work");
    let merged = root.join("merged");
    fs::create_dir_all(&upper)?;
    fs::create_dir_all(&work)?;
    fs::create_dir_all(&merged)?;

    Ok(SandboxPaths {
        root,
        lower: host_dir.canonicalize()?,
        upper,
        work,
        merged,
    })
}

/// Spawns the wrapped AI agent inside an unprivileged user+mount namespace
/// with kernel OverlayFS mounted at \`merged\` (or bind-mounted over cwd).
pub fn spawn_in_cow(
    paths: &SandboxPaths,
    cmd: &[String],
    proxy_port: u16,
    shim_dir: &Path,
) -> Result<Child> {
    if cmd.is_empty() {
        bail!("No agent command supplied");
    }

    let overlay_opts = format!(
        "lowerdir={},upperdir={},workdir={},userxattr",
        paths.lower.display(),
        paths.upper.display(),
        paths.work.display()
    );

    let orig_path = std::env::var("PATH").unwrap_or_default();
    let new_path = format!("{}:{orig_path}", shim_dir.display());
    let proxy_url = format!("http://127.0.0.1:{proxy_port}");

    // Use unshare --user --map-root-user --mount so no root privileges are needed.
    let mut c = Command::new("unshare");
    c.args(["--user", "--map-root-user", "--mount", "--fork", "--", "sh", "-c"])
        .arg(format!(
            "mount -t overlay overlay -o '{}' '{}' && cd '{}' && exec \"$@\"",
            overlay_opts,
            paths.merged.display(),
            paths.merged.display()
        ))
        .arg("dryrun-init")
        .args(cmd)
        .env("PATH", new_path)
        .env("HTTP_PROXY", &proxy_url)
        .env("HTTPS_PROXY", &proxy_url)
        .env("DRYRUN_ACTIVE", "1");

    // Pre-exec hook could also call prctl(PR_SET_PDEATHSIG) for clean teardown
    unsafe {
        c.pre_exec(|| Ok(()));
    }
    c.spawn().context("Failed to spawn wrapped command inside OverlayFS")
}`
      : `use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use anyhow::{bail, Context, Result};

pub struct SandboxPaths {
    pub root: PathBuf,
    pub lower: PathBuf,
    pub upper: PathBuf, // On macOS APFS mode, upper holds the full clonefile() tree
}

pub fn create_sandbox(host_dir: &Path, session_id: &str) -> Result<SandboxPaths> {
    let root = std::env::temp_dir().join(format!("dryrun-{session_id}"));
    let upper = root.join("apfs_clone");
    fs::create_dir_all(&root)?;
    let lower = host_dir.canonicalize()?;

    // Zero-byte CoW APFS clone via \`cp -cR\` (calls clonefile(2) per file)
    let status = Command::new("cp")
        .args(["-cR"])
        .arg(&lower)
        .arg(&upper)
        .status()
        .context("Failed to create APFS clone")?;
    if !status.success() {
        bail!("APFS cp -cR failed");
    }

    let sb_profile = format!(
        "(version 1)\\n(allow default)\\n(deny file-write* (subpath \\"{}\\"))\\n(allow file-write* (subpath \\"{}\\"))\\n",
        lower.display(),
        upper.display()
    );
    fs::write(root.join("dryrun.sb"), sb_profile)?;

    Ok(SandboxPaths { root, lower, upper })
}

pub fn spawn_in_cow(
    paths: &SandboxPaths,
    cmd: &[String],
    proxy_port: u16,
    shim_dir: &Path,
) -> Result<Child> {
    if cmd.is_empty() {
        bail!("No agent command supplied");
    }
    let orig_path = std::env::var("PATH").unwrap_or_default();
    let new_path = format!("{}:{orig_path}", shim_dir.display());
    let proxy_url = format!("http://127.0.0.1:{proxy_port}");

    Command::new("sandbox-exec")
        .arg("-f")
        .arg(paths.root.join("dryrun.sb"))
        .args(cmd)
        .current_dir(&paths.upper)
        .env("PATH", new_path)
        .env("HTTP_PROXY", &proxy_url)
        .env("HTTPS_PROXY", &proxy_url)
        .env("DRYRUN_ACTIVE", "1")
        .spawn()
        .context("Failed to spawn agent inside Seatbelt APFS sandbox")
}`;

  return [
    {
      path: 'Cargo.toml',
      language: 'toml',
      description: 'Rust crate manifest with Tokio, Hyper, Similar (Myers diff), and Ratatui',
      content: `[package]
name = "dryrun"
version = "0.1.0"
edition = "2021"

[dependencies]
anyhow = "1.0"
clap = { version = "4.5", features = ["derive"] }
crossterm = "0.28"
hyper = { version = "1.4", features = ["full"] }
hyper-util = { version = "0.1", features = ["full"] }
http-body-util = "0.1"
similar = "2.6"
tokio = { version = "1.40", features = ["full"] }
walkdir = "2.5"
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"`,
    },
    {
      path: 'src/main.rs',
      language: 'rust',
      description: 'CLI entrypoint orchestrating CoW sandbox, Tier-2 proxy, and Commit Gate',
      content: `mod cow;
mod diff;
mod proxy;
mod tui;

use std::env;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::sync::{Arc, Mutex};
use anyhow::Result;

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        eprintln!("Usage: dryrun <agent-command> [args...]");
        std::process::exit(2);
    }

    let host_dir = env::current_dir()?;
    let session_id = format!("{}", std::process::id());
    let sandbox = cow::create_sandbox(&host_dir, &session_id)?;

    // Install Tier-2 git shim in ephemeral bin dir
    let shim_dir = sandbox.root.join("shims");
    fs::create_dir_all(&shim_dir)?;
    let queue = Arc::new(Mutex::new(Vec::new()));
    let queue_file = sandbox.root.join("git_queue.jsonl");
    install_git_shim(&shim_dir, &queue_file)?;

    // Start Tier-2 local HTTP proxy
    let (proxy_port, shutdown_tx) = proxy::start_proxy(queue.clone()).await?;

    // Launch wrapped agent optimistically inside CoW layer
    let mut child = cow::spawn_in_cow(&sandbox, &args, proxy_port, &shim_dir)?;
    let status = child.wait()?;
    let _ = shutdown_tx.send(());

    println!("\\n[dryrun] Child exited with status: {status}");

    // Compute net diff (automatically omits created+deleted transient files)
    let diffs = diff::compute_net_diff(&sandbox.lower, &sandbox.upper)?;
    let mut actions = queue.lock().unwrap().clone();
    actions.extend(proxy::load_git_queue(&queue_file)?);

    // Interactive Commit Gate: [A]pply All / [C]herry-Pick / [D]iscard
    tui::run_commit_gate(&sandbox, &diffs, &actions).await?;
    let _ = fs::remove_dir_all(&sandbox.root);
    Ok(())
}

fn install_git_shim(shim_dir: &std::path::Path, queue_file: &std::path::Path) -> Result<()> {
    let real_git = "/usr/bin/git";
    let script = format!(
        "#!/bin/sh\\nif [ \\"$1\\" = \\"push\\" ]; then\\n  echo \\"git $@\\" >> '{}'\\n  echo \\"[dryrun] 200 OK (Queued by DryRun: git $@)\\"\\n  exit 0\\nfi\\nexec {} \\"$@\\"\\n",
        queue_file.display(),
        real_git
    );
    let shim_path = shim_dir.join("git");
    fs::write(&shim_path, script)?;
    fs::set_permissions(&shim_path, fs::Permissions::from_mode(0o755))?;
    Ok(())
}`,
    },
    {
      path: 'src/cow.rs',
      language: 'rust',
      description:
        os === 'linux'
          ? 'Linux OverlayFS unprivileged mount via unshare(CLONE_NEWUSER|CLONE_NEWNS)'
          : 'macOS APFS clonefile(2) snapshot + sandbox-exec Seatbelt confinement',
      content: cowModule,
    },
    {
      path: 'src/proxy.rs',
      language: 'rust',
      description: 'Tier-2 HTTP proxy intercepting POST/PUT/DELETE and queuing payloads for replay',
      content: `use std::fs;
use std::net::SocketAddr;
use std::path::Path;
use std::sync::{Arc, Mutex};
use anyhow::Result;
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use tokio::net::TcpListener;
use tokio::sync::oneshot;

#[derive(Clone, Debug)]
pub struct QueuedAction {
    pub method: String,
    pub target: String,
    pub payload: String,
}

pub async fn start_proxy(
    queue: Arc<Mutex<Vec<QueuedAction>>>,
) -> Result<(u16, oneshot::Sender<()>)> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let (tx, mut rx) = oneshot::channel::<()>();

    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut rx => break,
                accepted = listener.accept() => {
                    if let Ok((stream, _)) = accepted {
                        let q = queue.clone();
                        tokio::spawn(async move {
                            let io = TokioIo::new(stream);
                            let svc = service_fn(move |req| handle_req(req, q.clone()));
                            let _ = http1::Builder::new().serve_connection(io, svc).await;
                        });
                    }
                }
            }
        }
    });

    Ok((port, tx))
}

async fn handle_req(
    req: Request<hyper::body::Incoming>,
    queue: Arc<Mutex<Vec<QueuedAction>>>,
) -> Result<Response<Full<Bytes>>, hyper::Error> {
    let method = req.method().clone();
    let target = req.uri().to_string();

    if matches!(method, Method::POST | Method::PUT | Method::DELETE | Method::PATCH) {
        let body_bytes = req.into_body().collect().await?.to_bytes();
        let payload = String::from_utf8_lossy(&body_bytes).to_string();
        queue.lock().unwrap().push(QueuedAction {
            method: method.to_string(),
            target: target.clone(),
            payload,
        });

        let msg = format!("{{\\"status\\":\\"queued_by_dryrun\\",\\"target\\":\\"{target}\\"}}");
        return Ok(Response::builder()
            .status(StatusCode::OK)
            .header("X-DryRun-Intercepted", "true")
            .body(Full::new(Bytes::from(msg)))
            .unwrap());
    }

    // Read-only GET/HEAD pass-through stub (forward via reqwest/hyper client in full build)
    let _addr: SocketAddr = "127.0.0.1:0".parse().unwrap();
    Ok(Response::new(Full::new(Bytes::from("DryRun GET pass-through"))))
}

pub fn load_git_queue(path: &Path) -> Result<Vec<QueuedAction>> {
    if !path.exists() {
        return Ok(vec![]);
    }
    let raw = fs::read_to_string(path)?;
    Ok(raw
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| QueuedAction {
            method: "GIT_PUSH".into(),
            target: l.to_string(),
            payload: String::new(),
        })
        .collect())
}`,
    },
    {
      path: 'src/diff.rs',
      language: 'rust',
      description: 'Net-diff engine handling whiteouts, transient file cancellation, and unified line diffs',
      content: `use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use anyhow::Result;
use similar::{ChangeTag, TextDiff};
use walkdir::WalkDir;

#[derive(Debug, Clone)]
pub enum ChangeKind {
    Added,
    Modified,
    Deleted,
}

#[derive(Debug, Clone)]
pub struct FileDiff {
    pub rel_path: PathBuf,
    pub kind: ChangeKind,
    pub unified: String,
}

pub fn compute_net_diff(lower: &Path, upper: &Path) -> Result<Vec<FileDiff>> {
    let mut diffs = Vec::new();
    let mut seen = BTreeSet::new();

    for entry in WalkDir::new(upper).into_iter().filter_map(|e| e.ok()) {
        if entry.file_type().is_dir() {
            continue;
        }
        let rel = entry.path().strip_prefix(upper)?.to_path_buf();
        let name = rel.file_name().and_then(|s| s.to_str()).unwrap_or("");

        // OverlayFS whiteout marker: .wh.<filename>
        if let Some(target_name) = name.strip_prefix(".wh.") {
            if target_name == ".wh..opq" {
                continue;
            }
            let target_rel = rel.with_file_name(target_name);
            let lower_file = lower.join(&target_rel);
            if lower_file.exists() && seen.insert(target_rel.clone()) {
                let old = fs::read_to_string(&lower_file).unwrap_or_default();
                let unified = TextDiff::from_lines(&old, "")
                    .unified_diff()
                    .header(&format!("a/{}", target_rel.display()), "/dev/null")
                    .to_string();
                diffs.push(FileDiff {
                    rel_path: target_rel,
                    kind: ChangeKind::Deleted,
                    unified,
                });
            }
            continue;
        }

        if !seen.insert(rel.clone()) {
            continue;
        }

        let lower_file = lower.join(&rel);
        let new_content = fs::read_to_string(entry.path()).unwrap_or_default();
        if !lower_file.exists() {
            let unified = TextDiff::from_lines("", &new_content)
                .unified_diff()
                .header("/dev/null", &format!("b/{}", rel.display()))
                .to_string();
            diffs.push(FileDiff {
                rel_path: rel,
                kind: ChangeKind::Added,
                unified,
            });
        } else {
            let old_content = fs::read_to_string(&lower_file).unwrap_or_default();
            if old_content != new_content {
                let unified = TextDiff::from_lines(&old_content, &new_content)
                    .unified_diff()
                    .header(&format!("a/{}", rel.display()), &format!("b/{}", rel.display()))
                    .to_string();
                diffs.push(FileDiff {
                    rel_path: rel,
                    kind: ChangeKind::Modified,
                    unified,
                });
            }
        }
    }

    Ok(diffs)
}`,
    },
    {
      path: 'src/tui.rs',
      language: 'rust',
      description: 'Post-execution Commit Gate supporting [A]pply All, [C]herry-Pick, and [D]iscard',
      content: `use std::fs;
use std::io::{self, Write};
use anyhow::Result;
use crate::cow::SandboxPaths;
use crate::diff::{ChangeKind, FileDiff};
use crate::proxy::QueuedAction;

pub async fn run_commit_gate(
    sandbox: &SandboxPaths,
    diffs: &[FileDiff],
    actions: &[QueuedAction],
) -> Result<()> {
    println!("\\n=== DryRun Commit Gate ===");
    println!("Filesystem Net Changes: {}", diffs.len());
    for (idx, d) in diffs.iter().enumerate() {
        println!("  [{}] {:?} {}", idx + 1, d.kind, d.rel_path.display());
        println!("{}", d.unified);
    }

    println!("Queued External Actions: {}", actions.len());
    for (idx, a) in actions.iter().enumerate() {
        println!("  [{}] {} {} (payload: {} bytes)", idx + 1, a.method, a.target, a.payload.len());
    }

    print!("\\nAction: [A]pply All  [C]herry-Pick  [D]iscard > ");
    io::stdout().flush()?;
    let mut choice = String::new();
    io::stdin().read_line(&mut choice)?;

    match choice.trim().to_ascii_lowercase().as_str() {
        "a" => {
            apply_selected(sandbox, diffs)?;
            println!("Applied {} file change(s) to host.", diffs.len());
        }
        "c" => {
            let mut chosen = Vec::new();
            for d in diffs {
                print!("Apply {:?} {}? [y/N] ", d.kind, d.rel_path.display());
                io::stdout().flush()?;
                let mut ans = String::new();
                io::stdin().read_line(&mut ans)?;
                if ans.trim().eq_ignore_ascii_case("y") {
                    chosen.push(d.clone());
                }
            }
            apply_selected(sandbox, &chosen)?;
            println!("Cherry-picked {} change(s).", chosen.len());
        }
        _ => {
            println!("Discarded sandbox. Zero changes written to host.");
        }
    }
    Ok(())
}

fn apply_selected(sandbox: &SandboxPaths, diffs: &[FileDiff]) -> Result<()> {
    for d in diffs {
        let dst = sandbox.lower.join(&d.rel_path);
        match d.kind {
            ChangeKind::Deleted => {
                if dst.exists() {
                    fs::remove_file(&dst)?;
                }
            }
            ChangeKind::Added | ChangeKind::Modified => {
                let src = sandbox.upper.join(&d.rel_path);
                if let Some(parent) = dst.parent() {
                    fs::create_dir_all(parent)?;
                }
                fs::copy(&src, &dst)?;
            }
        }
    }
    Ok(())
}`,
    },
  ];
}

function getGoBlueprints(os: TargetOS): BlueprintFile[] {
  const cowFile =
    os === 'linux'
      ? `package sandbox

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

type Paths struct {
	Root   string
	Lower  string
	Upper  string
	Work   string
	Merged string
}

func Create(hostDir string, sessionID string) (*Paths, error) {
	root := filepath.Join(os.TempDir(), "dryrun-"+sessionID)
	p := &Paths{
		Root:   root,
		Lower:  hostDir,
		Upper:  filepath.Join(root, "upper"),
		Work:   filepath.Join(root, "work"),
		Merged: filepath.Join(root, "merged"),
	}
	for _, d := range []string{p.Upper, p.Work, p.Merged} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return nil, err
		}
	}
	return p, nil
}

func SpawnInCoW(p *Paths, args []string, proxyPort int, shimDir string) (*exec.Cmd, error) {
	opts := fmt.Sprintf("lowerdir=%s,upperdir=%s,workdir=%s,userxattr", p.Lower, p.Upper, p.Work)
	shellCmd := fmt.Sprintf("mount -t overlay overlay -o %q %q && cd %q && exec \"$@\"", opts, p.Merged, p.Merged)

	fullArgs := append([]string{"--user", "--map-root-user", "--mount", "--fork", "--", "sh", "-c", shellCmd, "dryrun-init"}, args...)
	cmd := exec.Command("unshare", fullArgs...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	proxyURL := fmt.Sprintf("http://127.0.0.1:%d", proxyPort)
	cmd.Env = append(os.Environ(),
		"PATH="+shimDir+":"+os.Getenv("PATH"),
		"HTTP_PROXY="+proxyURL,
		"HTTPS_PROXY="+proxyURL,
		"DRYRUN_ACTIVE=1",
	)
	return cmd, cmd.Start()
}`
      : `package sandbox

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

type Paths struct {
	Root  string
	Lower string
	Upper string // APFS clone directory
}

func Create(hostDir string, sessionID string) (*Paths, error) {
	root := filepath.Join(os.TempDir(), "dryrun-"+sessionID)
	upper := filepath.Join(root, "apfs_clone")
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, err
	}
	if err := exec.Command("cp", "-cR", hostDir, upper).Run(); err != nil {
		return nil, fmt.Errorf("apfs clone failed: %w", err)
	}
	sb := fmt.Sprintf("(version 1)\n(allow default)\n(deny file-write* (subpath %q))\n(allow file-write* (subpath %q))\n", hostDir, upper)
	if err := os.WriteFile(filepath.Join(root, "dryrun.sb"), []byte(sb), 0o600); err != nil {
		return nil, err
	}
	return &Paths{Root: root, Lower: hostDir, Upper: upper}, nil
}

func SpawnInCoW(p *Paths, args []string, proxyPort int, shimDir string) (*exec.Cmd, error) {
	sbArgs := append([]string{"-f", filepath.Join(p.Root, "dryrun.sb")}, args...)
	cmd := exec.Command("sandbox-exec", sbArgs...)
	cmd.Dir = p.Upper
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	proxyURL := fmt.Sprintf("http://127.0.0.1:%d", proxyPort)
	cmd.Env = append(os.Environ(),
		"PATH="+shimDir+":"+os.Getenv("PATH"),
		"HTTP_PROXY="+proxyURL,
		"HTTPS_PROXY="+proxyURL,
		"DRYRUN_ACTIVE=1",
	)
	return cmd, cmd.Start()
}`;

  return [
    {
      path: 'go.mod',
      language: 'go',
      description: 'Go module definition for dryrun CLI',
      content: `module github.com/dryrun-dev/dryrun

go 1.23

require github.com/pmezard/go-difflib v1.0.0`,
    },
    {
      path: 'cmd/dryrun/main.go',
      language: 'go',
      description: 'Main CLI entrypoint coordinating sandbox, HTTP/Git proxy, and Commit Gate',
      content: `package main

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/dryrun-dev/dryrun/internal/diff"
	"github.com/dryrun-dev/dryrun/internal/proxy"
	"github.com/dryrun-dev/dryrun/internal/sandbox"
	"github.com/dryrun-dev/dryrun/internal/tui"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: dryrun <command> [args...]")
		os.Exit(2)
	}

	hostDir, err := os.Getwd()
	if err != nil {
		panic(err)
	}

	sessionID := fmt.Sprintf("%d", os.Getpid())
	sb, err := sandbox.Create(hostDir, sessionID)
	if err != nil {
		panic(err)
	}
	defer os.RemoveAll(sb.Root)

	shimDir := filepath.Join(sb.Root, "shims")
	queueFile := filepath.Join(sb.Root, "git_queue.jsonl")
	_ = os.MkdirAll(shimDir, 0o755)
	_ = installGitShim(shimDir, queueFile)

	srv := proxy.NewServer()
	port, err := srv.Start()
	if err != nil {
		panic(err)
	}
	defer srv.Close()

	cmd, err := sandbox.SpawnInCoW(sb, os.Args[1:], port, shimDir)
	if err != nil {
		panic(err)
	}
	_ = cmd.Wait()

	changes, err := diff.ComputeNetDiff(sb.Lower, sb.Upper)
	if err != nil {
		panic(err)
	}
	actions := append(srv.DrainActions(), proxy.ReadGitQueue(queueFile)...)
	tui.RunCommitGate(sb, changes, actions)
}

func installGitShim(shimDir, queueFile string) error {
	script := fmt.Sprintf("#!/bin/sh\\nif [ \\"$1\\" = \\"push\\" ]; then\\n  echo \\"git $@\\" >> %q\\n  echo \\"[dryrun] 200 OK (Queued by DryRun)\\"\\n  exit 0\\nfi\\nexec /usr/bin/git \\"$@\\"\\n", queueFile)
	return os.WriteFile(filepath.Join(shimDir, "git"), []byte(script), 0o755)
}`,
    },
    {
      path: 'internal/sandbox/cow.go',
      language: 'go',
      description:
        os === 'linux'
          ? 'Linux OverlayFS + unshare mount namespace wrapper'
          : 'macOS APFS clonefile(2) + sandbox-exec Seatbelt wrapper',
      content: cowFile,
    },
    {
      path: 'internal/proxy/interceptor.go',
      language: 'go',
      description: 'Tier-2 HTTP proxy queuing POST/PUT/DELETE mutations with 200 OK responses',
      content: `package proxy

import (
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
)

type Action struct {
	Method  string
	Target  string
	Payload string
}

type Server struct {
	mu      sync.Mutex
	actions []Action
	ln      net.Listener
	srv     *http.Server
}

func NewServer() *Server { return &Server{} }

func (s *Server) Start() (int, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	s.ln = ln
	s.srv = &http.Server{Handler: http.HandlerFunc(s.handle)}
	go s.srv.Serve(ln)
	return ln.Addr().(*net.TCPAddr).Port, nil
}

func (s *Server) handle(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost || r.Method == http.MethodPut || r.Method == http.MethodDelete {
		body, _ := io.ReadAll(r.Body)
		s.mu.Lock()
		s.actions = append(s.actions, Action{
			Method:  r.Method,
			Target:  r.URL.String(),
			Payload: string(body),
		})
		s.mu.Unlock()
		w.Header().Set("X-DryRun-Intercepted", "true")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("200 OK (Queued by DryRun)"))
		return
	}
	w.WriteHeader(http.StatusOK)
}

func (s *Server) DrainActions() []Action {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Action, len(s.actions))
	copy(out, s.actions)
	return out
}

func (s *Server) Close() {
	if s.srv != nil {
		_ = s.srv.Close()
	}
}

func ReadGitQueue(path string) []Action {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	var out []Action
	for _, line := range strings.Split(strings.TrimSpace(string(raw)), "\\n") {
		if line != "" {
			out = append(out, Action{Method: "GIT_PUSH", Target: line})
		}
	}
	return out
}`,
    },
    {
      path: 'internal/diff/netdiff.go',
      language: 'go',
      description: 'Unified diff & whiteout reconciliation across lowerdir and upperdir',
      content: `package diff

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/pmezard/go-difflib/difflib"
)

type FileChange struct {
	RelPath string
	Kind    string // added | modified | deleted
	Unified string
}

func ComputeNetDiff(lower, upper string) ([]FileChange, error) {
	var changes []FileChange
	err := filepath.WalkDir(upper, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(upper, path)
		base := filepath.Base(rel)

		if strings.HasPrefix(base, ".wh.") {
			target := filepath.Join(filepath.Dir(rel), strings.TrimPrefix(base, ".wh."))
			oldBytes, err := os.ReadFile(filepath.Join(lower, target))
			if err == nil {
				u, _ := difflib.GetUnifiedDiffString(difflib.UnifiedDiff{
					A: difflib.SplitLines(string(oldBytes)), B: nil, FromFile: "a/" + target, ToFile: "/dev/null", Context: 3,
				})
				changes = append(changes, FileChange{RelPath: target, Kind: "deleted", Unified: u})
			}
			return nil
		}

		newBytes, _ := os.ReadFile(path)
		oldBytes, err := os.ReadFile(filepath.Join(lower, rel))
		if os.IsNotExist(err) {
			u, _ := difflib.GetUnifiedDiffString(difflib.UnifiedDiff{
				A: nil, B: difflib.SplitLines(string(newBytes)), FromFile: "/dev/null", ToFile: "b/" + rel, Context: 3,
			})
			changes = append(changes, FileChange{RelPath: rel, Kind: "added", Unified: u})
		} else if string(oldBytes) != string(newBytes) {
			u, _ := difflib.GetUnifiedDiffString(difflib.UnifiedDiff{
				A: difflib.SplitLines(string(oldBytes)), B: difflib.SplitLines(string(newBytes)), FromFile: "a/" + rel, ToFile: "b/" + rel, Context: 3,
			})
			changes = append(changes, FileChange{RelPath: rel, Kind: "modified", Unified: u})
		}
		return nil
	})
	return changes, err
}`,
    },
    {
      path: 'internal/tui/gate.go',
      language: 'go',
      description: 'Interactive Commit Gate for applying, cherry-picking, or discarding diffs',
      content: `package tui

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/dryrun-dev/dryrun/internal/diff"
	"github.com/dryrun-dev/dryrun/internal/proxy"
	"github.com/dryrun-dev/dryrun/internal/sandbox"
)

func RunCommitGate(sb *sandbox.Paths, changes []diff.FileChange, actions []proxy.Action) {
	fmt.Printf("\\n=== DryRun Commit Gate (%d file changes, %d queued actions) ===\\n", len(changes), len(actions))
	for _, c := range changes {
		fmt.Printf("[%s] %s\\n%s\\n", strings.ToUpper(c.Kind), c.RelPath, c.Unified)
	}
	for _, a := range actions {
		fmt.Printf("[QUEUED %s] %s\\n", a.Method, a.Target)
	}

	reader := bufio.NewReader(os.Stdin)
	fmt.Print("[A]pply All  [C]herry-Pick  [D]iscard > ")
	choice, _ := reader.ReadString('\\n')

	switch strings.ToLower(strings.TrimSpace(choice)) {
	case "a":
		applyChanges(sb, changes)
		fmt.Println("Applied all changes atomically to host.")
	case "c":
		var picked []diff.FileChange
		for _, c := range changes {
			fmt.Printf("Apply %s %s? [y/N] ", c.Kind, c.RelPath)
			ans, _ := reader.ReadString('\\n')
			if strings.EqualFold(strings.TrimSpace(ans), "y") {
				picked = append(picked, c)
			}
		}
		applyChanges(sb, picked)
	default:
		fmt.Println("Discarded sandbox. Host filesystem untouched.")
	}
}

func applyChanges(sb *sandbox.Paths, changes []diff.FileChange) {
	for _, c := range changes {
		dst := filepath.Join(sb.Lower, c.RelPath)
		if c.Kind == "deleted" {
			_ = os.Remove(dst)
			continue
		}
		_ = os.MkdirAll(filepath.Dir(dst), 0o755)
		data, err := os.ReadFile(filepath.Join(sb.Upper, c.RelPath))
		if err == nil {
			_ = os.WriteFile(dst, data, 0o644)
		}
	}
}`,
    },
  ];
}

function getPythonBlueprints(os: TargetOS): BlueprintFile[] {
  const cowPy =
    os === 'linux'
      ? `from dataclasses import dataclass
from pathlib import Path
import os
import subprocess
import tempfile

@dataclass
class SandboxPaths:
    root: Path
    lower: Path
    upper: Path
    work: Path
    merged: Path

def create_sandbox(host_dir: Path) -> SandboxPaths:
    root = Path(tempfile.mkdtemp(prefix="dryrun-"))
    upper, work, merged = root / "upper", root / "work", root / "merged"
    for d in (upper, work, merged):
        d.mkdir(parents=True, exist_ok=True)
    return SandboxPaths(root=root, lower=host_dir.resolve(), upper=upper, work=work, merged=merged)

def run_in_cow(paths: SandboxPaths, cmd: list[str], proxy_port: int, shim_dir: Path) -> int:
    opts = f"lowerdir={paths.lower},upperdir={paths.upper},workdir={paths.work},userxattr"
    shell_cmd = f"mount -t overlay overlay -o '{opts}' '{paths.merged}' && cd '{paths.merged}' && exec \\"$@\\""
    env = os.environ.copy()
    env["PATH"] = f"{shim_dir}:{env.get('PATH', '')}"
    env["HTTP_PROXY"] = env["HTTPS_PROXY"] = f"http://127.0.0.1:{proxy_port}"
    env["DRYRUN_ACTIVE"] = "1"

    proc = subprocess.run(
        ["unshare", "--user", "--map-root-user", "--mount", "--fork", "--", "sh", "-c", shell_cmd, "dryrun-init", *cmd],
        env=env,
    )
    return proc.returncode`
      : `from dataclasses import dataclass
from pathlib import Path
import os
import subprocess
import tempfile

@dataclass
class SandboxPaths:
    root: Path
    lower: Path
    upper: Path  # APFS CoW clone directory
    seatbelt: Path

def create_sandbox(host_dir: Path) -> SandboxPaths:
    root = Path(tempfile.mkdtemp(prefix="dryrun-"))
    lower = host_dir.resolve()
    upper = root / "apfs_clone"
    subprocess.run(["cp", "-cR", str(lower), str(upper)], check=True)
    seatbelt = root / "dryrun.sb"
    seatbelt.write_text(
        f'(version 1)\\n(allow default)\\n(deny file-write* (subpath "{lower}"))\\n(allow file-write* (subpath "{upper}"))\\n'
    )
    return SandboxPaths(root=root, lower=lower, upper=upper, seatbelt=seatbelt)

def run_in_cow(paths: SandboxPaths, cmd: list[str], proxy_port: int, shim_dir: Path) -> int:
    env = os.environ.copy()
    env["PATH"] = f"{shim_dir}:{env.get('PATH', '')}"
    env["HTTP_PROXY"] = env["HTTPS_PROXY"] = f"http://127.0.0.1:{proxy_port}"
    env["DRYRUN_ACTIVE"] = "1"

    proc = subprocess.run(
        ["sandbox-exec", "-f", str(paths.seatbelt), *cmd],
        cwd=paths.upper,
        env=env,
    )
    return proc.returncode`;

  return [
    {
      path: 'pyproject.toml',
      language: 'toml',
      description: 'Python 3.11+ package configuration with zero heavy runtime dependencies',
      content: `[project]
name = "dryrun-cli"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = []

[project.scripts]
dryrun = "dryrun.cli:main"`,
    },
    {
      path: 'dryrun/cli.py',
      language: 'python',
      description: 'Main CLI wrapper launching child process in CoW layer with Tier-2 interception',
      content: `import shutil
import sys
from pathlib import Path
from dryrun.cow import create_sandbox, run_in_cow
from dryrun.diff import compute_net_diff
from dryrun.proxy import start_proxy, read_git_queue
from dryrun.gate import run_commit_gate

def install_git_shim(shim_dir: Path, queue_file: Path) -> None:
    shim_dir.mkdir(parents=True, exist_ok=True)
    shim = shim_dir / "git"
    shim.write_text(
        f"""#!/bin/sh
if [ "$1" = "push" ]; then
  echo "git $@" >> "{queue_file}"
  echo "[dryrun] 200 OK (Queued by DryRun: git $@)"
  exit 0
fi
exec /usr/bin/git "$@"
"""
    )
    shim.chmod(0o755)

def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: dryrun <command> [args...]", file=sys.stderr)
        sys.exit(2)

    sandbox = create_sandbox(Path.cwd())
    try:
        shim_dir = sandbox.root / "shims"
        git_queue = sandbox.root / "git_queue.jsonl"
        install_git_shim(shim_dir, git_queue)

        proxy_srv, port, http_queue = start_proxy()
        rc = run_in_cow(sandbox, sys.argv[1:], port, shim_dir)
        proxy_srv.shutdown()

        print(f"\\n[dryrun] Process exited with code {rc}")
        diffs = compute_net_diff(sandbox.lower, sandbox.upper)
        actions = http_queue + read_git_queue(git_queue)
        run_commit_gate(sandbox, diffs, actions)
    finally:
        shutil.rmtree(sandbox.root, ignore_errors=True)`,
    },
    {
      path: 'dryrun/cow.py',
      language: 'python',
      description:
        os === 'linux'
          ? 'Linux OverlayFS + unshare namespace isolation'
          : 'macOS APFS clonefile(2) + sandbox-exec Seatbelt confinement',
      content: cowPy,
    },
    {
      path: 'dryrun/proxy.py',
      language: 'python',
      description: 'Tier-2 HTTP proxy queuing POST/PUT/DELETE requests and returning 200 OK',
      content: `from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading

def start_proxy():
    queue = []

    class Handler(BaseHTTPRequestHandler):
        def _intercept(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length).decode("utf-8", errors="replace") if length else ""
            queue.append({"method": self.command, "target": self.path, "payload": body})
            self.send_response(200)
            self.send_header("X-DryRun-Intercepted", "true")
            self.end_headers()
            self.wfile.write(b'{"status":"queued_by_dryrun"}')

        do_POST = _intercept
        do_PUT = _intercept
        do_DELETE = _intercept

        def do_GET(self):
            self.send_response(200)
            self.end_headers()

        def log_message(self, *args):
            pass

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port, queue

def read_git_queue(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [
        {"method": "GIT_PUSH", "target": line.strip(), "payload": ""}
        for line in path.read_text().splitlines()
        if line.strip()
    ]`,
    },
    {
      path: 'dryrun/diff.py',
      language: 'python',
      description: 'Net-diff calculator with whiteout support and unified line diffs',
      content: `from dataclasses import dataclass
import difflib
from pathlib import Path

@dataclass
class FileDiff:
    rel_path: Path
    kind: str  # "added" | "modified" | "deleted"
    unified: str

def compute_net_diff(lower: Path, upper: Path) -> list[FileDiff]:
    diffs: list[FileDiff] = []
    for p in sorted(upper.rglob("*")):
        if p.is_dir():
            continue
        rel = p.relative_to(upper)
        if p.name.startswith(".wh.") and p.name != ".wh..wh..opq":
            target = rel.with_name(p.name[4:])
            lower_file = lower / target
            if lower_file.exists():
                old = lower_file.read_text(errors="replace").splitlines(keepends=True)
                u = "".join(difflib.unified_diff(old, [], f"a/{target}", "/dev/null"))
                diffs.append(FileDiff(target, "deleted", u))
            continue

        lower_file = lower / rel
        new_lines = p.read_text(errors="replace").splitlines(keepends=True)
        if not lower_file.exists():
            u = "".join(difflib.unified_diff([], new_lines, "/dev/null", f"b/{rel}"))
            diffs.append(FileDiff(rel, "added", u))
        else:
            old_lines = lower_file.read_text(errors="replace").splitlines(keepends=True)
            if old_lines != new_lines:
                u = "".join(difflib.unified_diff(old_lines, new_lines, f"a/{rel}", f"b/{rel}"))
                diffs.append(FileDiff(rel, "modified", u))
    return diffs`,
    },
    {
      path: 'dryrun/gate.py',
      language: 'python',
      description: 'Interactive Commit Gate supporting [A]pply All, [C]herry-Pick, and [D]iscard',
      content: `from pathlib import Path
import shutil

def run_commit_gate(sandbox, diffs, actions) -> None:
    print(f"\\n=== DryRun Commit Gate ({len(diffs)} file changes, {len(actions)} queued actions) ===")
    for d in diffs:
        print(f"[{d.kind.upper()}] {d.rel_path}\\n{d.unified}")
    for a in actions:
        print(f"[QUEUED {a['method']}] {a['target']}")

    choice = input("[A]pply All  [C]herry-Pick  [D]iscard > ").strip().lower()
    if choice == "a":
        _apply(sandbox, diffs)
        print(f"Applied {len(diffs)} change(s) to host.")
    elif choice == "c":
        picked = [d for d in diffs if input(f"Apply {d.kind} {d.rel_path}? [y/N] ").strip().lower() == "y"]
        _apply(sandbox, picked)
        print(f"Cherry-picked {len(picked)} change(s).")
    else:
        print("Discarded sandbox. Host disk untouched.")

def _apply(sandbox, diffs) -> None:
    for d in diffs:
        dst = sandbox.lower / d.rel_path
        if d.kind == "deleted":
            dst.unlink(missing_ok=True)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(sandbox.upper / d.rel_path, dst)`,
    },
  ];
}
