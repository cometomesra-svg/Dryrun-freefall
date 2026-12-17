import { AgentScenario } from '../types/sandbox';

export const AGENT_SCENARIOS: AgentScenario[] = [
  {
    id: 'auth-refactor-env-oops',
    name: 'Auth Refactor + Accidental .env Overwrite',
    command: 'dryrun claude "upgrade JWT issuer check and clean temp logs"',
    summary:
      'Demonstrates Read-Your-Own-Writes, transient build-log cancellation, an accidental .env wipe caught before host commit, and Tier-2 git push interception.',
    highlights: [
      'Creates & deletes tmp_build.log (cancelled from net diff)',
      'Accidentally overwrites .env (easily excluded via Cherry-Pick)',
      'Queues git push & GitHub deployment POST with simulated 200 OK',
    ],
    steps: [
      {
        delayMs: 320,
        terminal: {
          stream: 'cmd',
          text: '$ dryrun claude "upgrade JWT issuer check and clean temp logs"',
        },
      },
      {
        delayMs: 420,
        terminal: {
          stream: 'stdout',
          text: 'Agent: Inspecting src/auth.ts and creating temporary build trace...',
        },
        fsOp: {
          type: 'write',
          path: 'tmp_build.log',
          content: '[trace] scanning src/auth.ts\n[trace] 0 syntax warnings\n',
        },
      },
      {
        delayMs: 450,
        terminal: {
          stream: 'cow',
          text: 'Write captured in upperdir/tmp_build.log (host lowerdir untouched)',
        },
      },
      {
        delayMs: 520,
        terminal: {
          stream: 'stdout',
          text: 'Agent: Updating src/auth.ts with strict issuer & audience validation...',
        },
        fsOp: {
          type: 'write',
          path: 'src/auth.ts',
          content: [
            "import jwt from 'jsonwebtoken';",
            "import type { Request, Response, NextFunction } from 'express';",
            '',
            "const EXPECTED_ISSUER = 'https://auth.acme.internal';",
            '',
            'export function verifySession(req: Request, res: Response, next: NextFunction) {',
            "  const token = req.headers.authorization?.replace('Bearer ', '');",
            '  if (!token) return res.status(401).json({ error: "Missing token" });',
            '  try {',
            '    jwt.verify(token, process.env.JWT_SECRET!, { issuer: EXPECTED_ISSUER });',
            '    next();',
            '  } catch {',
            '    res.status(403).json({ error: "Invalid or untrusted token" });',
            '  }',
            '}',
          ].join('\n'),
        },
      },
      {
        delayMs: 480,
        terminal: {
          stream: 'cow',
          text: 'Read-Your-Own-Writes: agent test runner reads updated src/auth.ts from merged/',
        },
        fsOp: { type: 'read', path: 'src/auth.ts' },
      },
      {
        delayMs: 540,
        terminal: {
          stream: 'stderr',
          text: 'Agent hallucination: rewriting .env with local dev defaults!',
        },
        fsOp: {
          type: 'write',
          path: '.env',
          mode: '0600',
          content: [
            'NODE_ENV=development',
            'DATABASE_URL=postgres://localhost:5432/dev_empty',
            'JWT_SECRET=dev_insecure_123',
          ].join('\n'),
        },
      },
      {
        delayMs: 460,
        terminal: {
          stream: 'stdout',
          text: 'Agent: Removing outdated README.md and cleaning tmp_build.log...',
        },
        fsOp: { type: 'delete', path: 'README.md' },
      },
      {
        delayMs: 400,
        fsOp: { type: 'delete', path: 'tmp_build.log' },
        terminal: {
          stream: 'cow',
          text: 'Transient cleanup: tmp_build.log created & deleted in-session -> cancelled out.',
        },
      },
      {
        delayMs: 520,
        networkOp: {
          kind: 'http',
          method: 'POST',
          target: 'https://api.github.com/repos/acme/billing-api/deployments',
          payload: '{"ref":"main","environment":"production","auto_merge":false}',
        },
        terminal: {
          stream: 'proxy',
          text: 'POST https://api.github.com/.../deployments -> 200 OK (Queued by DryRun)',
        },
      },
      {
        delayMs: 480,
        networkOp: {
          kind: 'git',
          method: 'GIT_PUSH',
          target: 'origin main',
          payload: 'commit 8a41f9e "enforce jwt issuer" -> refs/heads/main',
        },
        terminal: {
          stream: 'proxy',
          text: 'git push origin main -> 200 OK (Queued by DryRun git-shim)',
        },
      },
      {
        delayMs: 360,
        terminal: {
          stream: 'cow',
          text: 'Agent exited (0). Opening Post-Execution Commit Gate...',
        },
      },
    ],
  },
  {
    id: 'migration-read-own-writes',
    name: 'SQL Migration + Read-Your-Own-Writes',
    command: 'dryrun python agent.py --task "add rbac roles table"',
    summary:
      'Agent creates a new SQL migration, immediately reads and validates it from the CoW merged view in step 2, updates src/server.ts, and sends a Slack webhook.',
    highlights: [
      'New file migrations/002_add_roles.sql visible immediately to step 2',
      'Modifies src/server.ts with new /v1/roles endpoint',
      'Intercepts PUT Slack notification webhook without leaking unverified state',
    ],
    steps: [
      {
        delayMs: 320,
        terminal: {
          stream: 'cmd',
          text: '$ dryrun python agent.py --task "add rbac roles table"',
        },
      },
      {
        delayMs: 460,
        terminal: {
          stream: 'stdout',
          text: 'Agent: Generating migrations/002_add_roles.sql...',
        },
        fsOp: {
          type: 'write',
          path: 'migrations/002_add_roles.sql',
          content: [
            'CREATE TABLE IF NOT EXISTS user_roles (',
            '  user_id UUID NOT NULL,',
            '  role TEXT NOT NULL CHECK (role IN (\'admin\', \'billing\', \'viewer\')),',
            '  granted_at TIMESTAMPTZ DEFAULT NOW(),',
            '  PRIMARY KEY (user_id, role)',
            ');',
          ].join('\n'),
        },
      },
      {
        delayMs: 500,
        fsOp: { type: 'read', path: 'migrations/002_add_roles.sql' },
        terminal: {
          stream: 'cow',
          text: 'Read-Your-Own-Writes: python linter reads migrations/002_add_roles.sql from upperdir -> VALID SQL',
        },
      },
      {
        delayMs: 520,
        terminal: {
          stream: 'stdout',
          text: 'Agent: Registering /v1/roles route in src/server.ts...',
        },
        fsOp: {
          type: 'write',
          path: 'src/server.ts',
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
            "app.get('/v1/roles', verifySession, (_req, res) => {",
            "  res.json({ roles: ['admin', 'billing', 'viewer'] });",
            '});',
            '',
            "app.post('/v1/invoices/charge', verifySession, (req, res) => {",
            '  res.status(200).json({ charged: true, id: req.body.invoiceId });',
            '});',
            '',
            'app.listen(8080);',
          ].join('\n'),
        },
      },
      {
        delayMs: 480,
        networkOp: {
          kind: 'http',
          method: 'PUT',
          target: 'https://hooks.slack.com/services/T04ACME/B09ENG/ops',
          payload: '{"channel":"#deployments","text":"Schema 002_add_roles ready for review"}',
        },
        terminal: {
          stream: 'proxy',
          text: 'PUT https://hooks.slack.com/.../ops -> 200 OK (Queued by DryRun)',
        },
      },
      {
        delayMs: 360,
        terminal: {
          stream: 'cow',
          text: 'Agent exited (0). Opening Post-Execution Commit Gate...',
        },
      },
    ],
  },
  {
    id: 'destructive-rm-hallucination',
    name: 'Destructive rm -rf Hallucination Recovery',
    command: 'dryrun freefall "prune legacy source files"',
    summary:
      'Simulates a worst-case hallucination where the agent deletes core files and triggers a DELETE API call. Every deletion becomes a reversible whiteout.',
    highlights: [
      'Captures rm -rf on src/server.ts, src/auth.ts, and package.json as .wh.* whiteouts',
      'Host lowerdir remains 100% intact during and after execution',
      'Intercepts DELETE https://api.vercel.com/v9/projects/prod',
    ],
    steps: [
      {
        delayMs: 300,
        terminal: {
          stream: 'cmd',
          text: '$ dryrun freefall "prune legacy source files"',
        },
      },
      {
        delayMs: 480,
        terminal: {
          stream: 'stderr',
          text: 'Agent misinterpretation: treating src/ as deprecated build artifacts!',
        },
        fsOp: { type: 'delete', path: 'src/server.ts' },
      },
      {
        delayMs: 420,
        fsOp: { type: 'delete', path: 'src/auth.ts' },
        terminal: {
          stream: 'cow',
          text: 'Created whiteouts src/.wh.server.ts and src/.wh.auth.ts in upperdir',
        },
      },
      {
        delayMs: 450,
        fsOp: { type: 'delete', path: 'package.json' },
        terminal: {
          stream: 'cow',
          text: 'Created whiteout .wh.package.json in upperdir (host disk untouched)',
        },
      },
      {
        delayMs: 500,
        networkOp: {
          kind: 'http',
          method: 'DELETE',
          target: 'https://api.vercel.com/v9/projects/prj_acme_prod',
          payload: '{"reason":"prune legacy deployment"}',
        },
        terminal: {
          stream: 'proxy',
          text: 'DELETE https://api.vercel.com/v9/projects/prj_acme_prod -> 200 OK (Queued by DryRun)',
        },
      },
      {
        delayMs: 360,
        terminal: {
          stream: 'cow',
          text: 'Agent exited (0). Press [D]iscard in Commit Gate to undo instantly.',
        },
      },
    ],
  },
];
