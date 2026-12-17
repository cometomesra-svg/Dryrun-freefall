import {
  DiffLine,
  NetDiffItem,
  NetDiffSummary,
  QueuedNetworkAction,
  SandboxState,
  TerminalEntry,
  UpperEntry,
  VirtualFile,
} from '../types/sandbox';

export function nowTime(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

export function createInitialLowerdir(): Record<string, VirtualFile> {
  const ts = '2026-12-17 04:40:00';
  const files: Array<{ path: string; content: string; mode?: string }> = [
    {
      path: '.env',
      mode: '0600',
      content: [
        'NODE_ENV=production',
        'DATABASE_URL=postgres://app_prod:s3cr3t@10.0.4.12:5432/core',
        'JWT_SECRET=prod_9f8e7d6c5b4a3210_do_not_overwrite',
        'STRIPE_LIVE_KEY=sk_live_51Nx92Kj8v00example',
      ].join('\n'),
    },
    {
      path: 'package.json',
      mode: '0644',
      content: [
        '{',
        '  "name": "acme-billing-api",',
        '  "version": "2.4.1",',
        '  "scripts": {',
        '    "dev": "tsx src/server.ts",',
        '    "test": "vitest run"',
        '  },',
        '  "dependencies": {',
        '    "express": "^4.21.2",',
        '    "jsonwebtoken": "^9.0.2"',
        '  }',
        '}',
      ].join('\n'),
    },
    {
      path: 'src/server.ts',
      mode: '0644',
      content: [
        "import express from 'express';",
        "import { verifySession } from './auth';",
        '',
        'const app = express();',
        'app.use(express.json());',
        '',
        "app.get('/health', (_req, res) => {",
        "  res.json({ ok: true, service: 'billing-api' });",
        '});',
        '',
        "app.post('/v1/invoices/charge', verifySession, (req, res) => {",
        '  res.status(200).json({ charged: true, id: req.body.invoiceId });',
        '});',
        '',
        'app.listen(8080);',
      ].join('\n'),
    },
    {
      path: 'src/auth.ts',
      mode: '0644',
      content: [
        "import jwt from 'jsonwebtoken';",
        "import type { Request, Response, NextFunction } from 'express';",
        '',
        'export function verifySession(req: Request, res: Response, next: NextFunction) {',
        "  const token = req.headers.authorization?.replace('Bearer ', '');",
        '  if (!token) return res.status(401).json({ error: "Missing token" });',
        '  try {',
        '    jwt.verify(token, process.env.JWT_SECRET!);',
        '    next();',
        '  } catch {',
        '    res.status(403).json({ error: "Invalid token" });',
        '  }',
        '}',
      ].join('\n'),
    },
    {
      path: 'db/sessions.sqlite',
      mode: '0644',
      content: '[SQLite 3.45 binary header · 142 active session rows · WAL=off]',
    },
    {
      path: 'README.md',
      mode: '0644',
      content: [
        '# Acme Billing API',
        '',
        'Production invoice and session verification service.',
        '',
        '## Runbooks',
        '- Never modify `.env` in automated tasks.',
        '- Run `npm test` before tagging a release.',
      ].join('\n'),
    },
  ];

  const out: Record<string, VirtualFile> = {};
  for (const f of files) {
    out[f.path] = {
      path: f.path,
      content: f.content,
      mode: f.mode ?? '0644',
      sizeBytes: new Blob([f.content]).size,
      updatedAt: ts,
    };
  }
  return out;
}

export function createInitialSandboxState(): SandboxState {
  return {
    lowerdir: createInitialLowerdir(),
    upperdir: {},
    sessionCreatedPaths: [],
    networkQueue: [],
    terminal: [
      {
        id: 'init-1',
        stream: 'cow',
        text: 'Overlay mount ready: lowerdir=/host/acme-billing-api (ro) · upperdir=/tmp/dryrun-7f2a/upper (rw)',
        timestamp: nowTime(),
      },
      {
        id: 'init-2',
        stream: 'proxy',
        text: 'Tier-2 HTTP/Git proxy listening on 127.0.0.1:49152 (POST/PUT/DELETE/git-push intercepted)',
        timestamp: nowTime(),
      },
    ],
    sessionStatus: 'idle',
    activeCommand: '',
  };
}

export function normalizePath(p: string): string {
  return p.trim().replace(/^\.\/+/, '').replace(/^\/+/, '');
}

/**
 * Formats the OverlayFS whiteout filename convention (.wh.<basename>)
 * for display in the upperdir inspector.
 */
export function toWhiteoutPath(filePath: string): string {
  const parts = filePath.split('/');
  const base = parts.pop() ?? filePath;
  return [...parts, `.wh.${base}`].join('/');
}

/**
 * Read-Your-Own-Writes: Resolves the merged filesystem view seen by the agent.
 */
export function resolveMergedView(
  lowerdir: Record<string, VirtualFile>,
  upperdir: Record<string, UpperEntry>
): Record<string, VirtualFile & { origin: 'lower' | 'upper-new' | 'upper-mod' }> {
  const merged: Record<string, VirtualFile & { origin: 'lower' | 'upper-new' | 'upper-mod' }> = {};

  for (const [path, file] of Object.entries(lowerdir)) {
    const up = upperdir[path];
    if (up?.kind === 'whiteout') {
      continue;
    }
    if (up?.kind === 'write') {
      const content = up.content ?? '';
      merged[path] = {
        path,
        content,
        mode: up.mode ?? file.mode,
        sizeBytes: new Blob([content]).size,
        updatedAt: up.timestamp,
        origin: 'upper-mod',
      };
    } else {
      merged[path] = { ...file, origin: 'lower' };
    }
  }

  for (const [path, up] of Object.entries(upperdir)) {
    if (up.kind === 'write' && !lowerdir[path]) {
      const content = up.content ?? '';
      merged[path] = {
        path,
        content,
        mode: up.mode ?? '0644',
        sizeBytes: new Blob([content]).size,
        updatedAt: up.timestamp,
        origin: 'upper-new',
      };
    }
  }

  return merged;
}

export function applyWriteOp(
  state: SandboxState,
  rawPath: string,
  content: string,
  mode = '0644'
): SandboxState {
  const path = normalizePath(rawPath);
  const existsInLower = Boolean(state.lowerdir[path]);
  const alreadyCreated = state.sessionCreatedPaths.includes(path);
  const createdInSession = !existsInLower && (alreadyCreated || !state.upperdir[path]);

  const nextUpper: Record<string, UpperEntry> = {
    ...state.upperdir,
    [path]: {
      path,
      kind: 'write',
      content,
      mode: state.lowerdir[path]?.mode ?? mode,
      createdInSession,
      timestamp: nowTime(),
    },
  };

  const nextCreated =
    createdInSession && !alreadyCreated
      ? [...state.sessionCreatedPaths, path]
      : state.sessionCreatedPaths;

  return {
    ...state,
    upperdir: nextUpper,
    sessionCreatedPaths: nextCreated,
  };
}

export function applyDeleteOp(state: SandboxState, rawPath: string): {
  nextState: SandboxState;
  wasTransientCancelled: boolean;
  existed: boolean;
} {
  const path = normalizePath(rawPath);
  const merged = resolveMergedView(state.lowerdir, state.upperdir);
  if (!merged[path]) {
    return { nextState: state, wasTransientCancelled: false, existed: false };
  }

  const existsInLower = Boolean(state.lowerdir[path]);
  const nextUpper = { ...state.upperdir };

  if (!existsInLower) {
    // Created and deleted inside the same session -> cancel out cleanly without a whiteout!
    delete nextUpper[path];
    return {
      nextState: { ...state, upperdir: nextUpper },
      wasTransientCancelled: true,
      existed: true,
    };
  }

  // Exists on host lowerdir -> insert whiteout marker in upperdir
  nextUpper[path] = {
    path,
    kind: 'whiteout',
    createdInSession: false,
    timestamp: nowTime(),
  };
  return {
    nextState: { ...state, upperdir: nextUpper },
    wasTransientCancelled: false,
    existed: true,
  };
}

/**
 * Computes line-level unified diff via Myers/LCS dynamic programming.
 */
export function computeUnifiedDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText === '' ? [] : oldText.split('\n');
  const b = newText === '' ? [] : newText.split('\n');
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldLn = 1;
  let newLn = 1;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({ type: 'context', oldLine: oldLn++, newLine: newLn++, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'remove', oldLine: oldLn++, text: a[i] });
      i++;
    } else {
      result.push({ type: 'add', newLine: newLn++, text: b[j] });
      j++;
    }
  }

  while (i < m) {
    result.push({ type: 'remove', oldLine: oldLn++, text: a[i++] });
  }
  while (j < n) {
    result.push({ type: 'add', newLine: newLn++, text: b[j++] });
  }

  return result;
}

export function computeNetDiff(state: SandboxState): NetDiffSummary {
  const items: NetDiffItem[] = [];

  const sortedPaths = Object.keys(state.upperdir).sort();
  for (const path of sortedPaths) {
    const up = state.upperdir[path];
    const lower = state.lowerdir[path];

    if (up.kind === 'whiteout') {
      if (!lower) continue;
      const diffLines = computeUnifiedDiff(lower.content, '');
      items.push({
        id: `diff:${path}`,
        path,
        changeType: 'deleted',
        diffLines,
        additions: 0,
        deletions: diffLines.filter((d) => d.type === 'remove').length,
      });
    } else if (up.kind === 'write') {
      const nextContent = up.content ?? '';
      if (!lower) {
        const diffLines = computeUnifiedDiff('', nextContent);
        items.push({
          id: `diff:${path}`,
          path,
          changeType: 'added',
          diffLines,
          additions: diffLines.filter((d) => d.type === 'add').length,
          deletions: 0,
        });
      } else if (lower.content !== nextContent) {
        const diffLines = computeUnifiedDiff(lower.content, nextContent);
        items.push({
          id: `diff:${path}`,
          path,
          changeType: 'modified',
          diffLines,
          additions: diffLines.filter((d) => d.type === 'add').length,
          deletions: diffLines.filter((d) => d.type === 'remove').length,
        });
      }
    }
  }

  // Any path in sessionCreatedPaths that is no longer present in upperdir was created & deleted
  const cancelledTransientPaths = state.sessionCreatedPaths.filter(
    (p) => !state.upperdir[p] && !state.lowerdir[p]
  );

  return { items, cancelledTransientPaths };
}

export function applyCommit(
  state: SandboxState,
  selectedFilePaths: Set<string>,
  selectedNetworkIds: Set<string>
): SandboxState {
  const nextLower = { ...state.lowerdir };
  const ts = nowTime();

  for (const path of selectedFilePaths) {
    const up = state.upperdir[path];
    if (!up) continue;
    if (up.kind === 'whiteout') {
      delete nextLower[path];
    } else if (up.kind === 'write') {
      const content = up.content ?? '';
      nextLower[path] = {
        path,
        content,
        mode: up.mode ?? nextLower[path]?.mode ?? '0644',
        sizeBytes: new Blob([content]).size,
        updatedAt: ts,
      };
    }
  }

  const nextQueue: QueuedNetworkAction[] = state.networkQueue.map((act) => ({
    ...act,
    status: selectedNetworkIds.has(act.id) ? 'replayed' : 'discarded',
  }));

  const appliedFiles = selectedFilePaths.size;
  const replayedNet = nextQueue.filter((q) => q.status === 'replayed').length;

  return {
    ...state,
    lowerdir: nextLower,
    upperdir: {},
    sessionCreatedPaths: [],
    networkQueue: nextQueue,
    sessionStatus: 'committed',
    terminal: [
      ...state.terminal,
      {
        id: `commit-${Date.now()}`,
        stream: 'cow',
        text: `Atomic commit complete: merged ${appliedFiles} file change(s) to host lowerdir; replayed ${replayedNet} queued network action(s).`,
        timestamp: ts,
      },
    ],
  };
}

export function discardSandbox(state: SandboxState): SandboxState {
  const ts = nowTime();
  return {
    ...state,
    upperdir: {},
    sessionCreatedPaths: [],
    networkQueue: state.networkQueue.map((q) => ({ ...q, status: 'discarded' })),
    sessionStatus: 'discarded',
    terminal: [
      ...state.terminal,
      {
        id: `discard-${Date.now()}`,
        stream: 'cow',
        text: 'Sandbox discarded: removed ephemeral upperdir & cleared network queue. Host lowerdir remains untouched.',
        timestamp: ts,
      },
    ],
  };
}

export function appendTerminal(
  state: SandboxState,
  stream: TerminalEntry['stream'],
  text: string
): SandboxState {
  return {
    ...state,
    terminal: [
      ...state.terminal,
      {
        id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        stream,
        text,
        timestamp: nowTime(),
      },
    ],
  };
}

export function runInteractiveShellCommand(state: SandboxState, rawInput: string): SandboxState {
  const input = rawInput.trim();
  if (!input) return state;

  let next = appendTerminal(state, 'cmd', `$ ${input}`);
  const ts = nowTime();

  if (input === 'help') {
    return appendTerminal(
      next,
      'stdout',
      [
        'Interactive CoW Shell Commands:',
        '  ls                              List files in merged agent view',
        '  cat <path>                      Read file (Read-Your-Own-Writes)',
        '  echo "<text>" > <path>          Write or overwrite file in upperdir',
        '  rm <path>                       Delete file (creates whiteout if in lowerdir)',
        '  curl -X POST <url> -d <json>    Test Tier-2 HTTP proxy interception',
        '  git push <remote> <branch>      Test Tier-2 Git shim interception',
        '  exit                            Exit agent process & open Commit Gate',
        '  clear                           Clear terminal output',
      ].join('\n')
    );
  }

  if (input === 'clear') {
    return { ...next, terminal: [] };
  }

  if (input === 'exit') {
    next = appendTerminal(next, 'cow', 'Child exited (code 0). Computing net diff for Commit Gate...');
    return { ...next, sessionStatus: 'review' };
  }

  if (input === 'ls') {
    const merged = resolveMergedView(next.lowerdir, next.upperdir);
    const list = Object.keys(merged)
      .sort()
      .map((p) => {
        const tag =
          merged[p].origin === 'upper-new'
            ? '[upper:new]'
            : merged[p].origin === 'upper-mod'
              ? '[upper:mod]'
              : '[lower]    ';
        return `${tag} ${merged[p].mode}  ${p}`;
      });
    return appendTerminal(next, 'stdout', list.join('\n') || '(empty)');
  }

  if (input.startsWith('cat ')) {
    const target = normalizePath(input.slice(4));
    const merged = resolveMergedView(next.lowerdir, next.upperdir);
    const file = merged[target];
    if (!file) {
      return appendTerminal(next, 'stderr', `cat: ${target}: No such file or directory`);
    }
    next = appendTerminal(
      next,
      'cow',
      `Read-Your-Own-Writes resolved '${target}' from ${file.origin === 'lower' ? 'lowerdir (host ro)' : 'upperdir (sandbox rw)'}`
    );
    return appendTerminal(next, 'stdout', file.content);
  }

  // echo "content" > file
  const echoMatch = input.match(/^echo\s+["']?([\s\S]*?)["']?\s*>\s*(\S+)$/);
  if (echoMatch) {
    const content = echoMatch[1];
    const target = normalizePath(echoMatch[2]);
    next = applyWriteOp(next, target, content);
    return appendTerminal(
      next,
      'cow',
      `CoW write redirected to upperdir/${target} (host lowerdir untouched)`
    );
  }

  if (input.startsWith('rm ')) {
    const target = normalizePath(input.slice(3).replace('-rf', '').trim());
    const { nextState, wasTransientCancelled, existed } = applyDeleteOp(next, target);
    if (!existed) {
      return appendTerminal(next, 'stderr', `rm: cannot remove '${target}': No such file`);
    }
    next = nextState;
    if (wasTransientCancelled) {
      return appendTerminal(
        next,
        'cow',
        `Transient file '${target}' created & deleted in-session -> cancelled out (0 net diff)`
      );
    }
    return appendTerminal(
      next,
      'cow',
      `Created whiteout ${toWhiteoutPath(target)} in upperdir (host file preserved)`
    );
  }

  if (input.startsWith('curl ')) {
    const methodMatch = input.match(/-X\s+(POST|PUT|DELETE)/i);
    const method = (methodMatch?.[1]?.toUpperCase() ?? 'POST') as 'POST' | 'PUT' | 'DELETE';
    const urlMatch = input.match(/https?:\/\/\S+/);
    const url = urlMatch?.[0] ?? 'https://api.example.com/v1/webhook';
    const dataMatch = input.match(/-d\s+['"](.+?)['"]/);
    const payload = dataMatch?.[1] ?? '{"dryrun":true}';
    const action: QueuedNetworkAction = {
      id: `net-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'http',
      method,
      target: url,
      payload,
      simulatedResponse: 'HTTP/1.1 200 OK (Queued by DryRun)',
      timestamp: ts,
      status: 'queued',
    };
    next = {
      ...next,
      networkQueue: [...next.networkQueue, action],
    };
    return appendTerminal(
      next,
      'proxy',
      `Intercepted ${method} ${url} -> returned 200 OK (Queued by DryRun)`
    );
  }

  if (input.startsWith('git push')) {
    const target = input.replace(/^git\s+push\s*/, '') || 'origin main';
    const action: QueuedNetworkAction = {
      id: `git-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'git',
      method: 'GIT_PUSH',
      target,
      payload: `refs/heads/main -> ${target} (3 objects packed)`,
      simulatedResponse: '200 OK (Queued by DryRun git-shim)',
      timestamp: ts,
      status: 'queued',
    };
    next = {
      ...next,
      networkQueue: [...next.networkQueue, action],
    };
    return appendTerminal(
      next,
      'proxy',
      `Intercepted 'git push ${target}' -> returned 200 OK (Queued by DryRun)`
    );
  }

  return appendTerminal(
    next,
    'stderr',
    `dryrun-sh: command not recognized in simulator ('help' for supported commands)`
  );
}
