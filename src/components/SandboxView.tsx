import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FolderGit2,
  Globe,
  Layers,
  Play,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { AGENT_SCENARIOS } from '../data/scenarios';
import {
  appendTerminal,
  applyCommit,
  applyDeleteOp,
  applyWriteOp,
  computeNetDiff,
  discardSandbox,
  resolveMergedView,
  runInteractiveShellCommand,
  toWhiteoutPath,
} from '../engine/cowEngine';
import { SandboxState } from '../types/sandbox';

interface SandboxViewProps {
  sandbox: SandboxState;
  setSandbox: React.Dispatch<React.SetStateAction<SandboxState>>;
  onResetAll: () => void;
}

type LayerTab = 'merged' | 'upper' | 'lower';

export const SandboxView: React.FC<SandboxViewProps> = ({
  sandbox,
  setSandbox,
  onResetAll,
}) => {
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(AGENT_SCENARIOS[0].id);
  const [layerTab, setLayerTab] = useState<LayerTab>('merged');
  const [inspectedPath, setInspectedPath] = useState<string>('src/auth.ts');
  const [shellInput, setShellInput] = useState<string>('');
  const [cherryPickMode, setCherryPickMode] = useState<boolean>(false);
  const [pickedFiles, setPickedFiles] = useState<Set<string>>(new Set());
  const [pickedNetwork, setPickedNetwork] = useState<Set<string>>(new Set());
  const [expandedDiffs, setExpandedDiffs] = useState<Set<string>>(new Set());

  const timersRef = useRef<number[]>([]);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  const mergedView = useMemo(
    () => resolveMergedView(sandbox.lowerdir, sandbox.upperdir),
    [sandbox.lowerdir, sandbox.upperdir]
  );

  const netDiff = useMemo(() => computeNetDiff(sandbox), [sandbox]);

  const upperEntries = useMemo(
    () => Object.values(sandbox.upperdir).sort((a, b) => a.path.localeCompare(b.path)),
    [sandbox.upperdir]
  );

  const queuedActions = useMemo(
    () => sandbox.networkQueue.filter((q) => q.status === 'queued'),
    [sandbox.networkQueue]
  );

  const netDiffKey = netDiff.items.map((i) => i.path).join('|');
  const queuedKey = queuedActions.map((q) => q.id).join('|');

  // Sync cherry-pick defaults whenever netDiff or queue updates
  useEffect(() => {
    setPickedFiles(new Set(netDiff.items.map((item) => item.path)));
    setExpandedDiffs(new Set(netDiff.items.map((item) => item.path)));
  }, [netDiffKey]);

  useEffect(() => {
    setPickedNetwork(new Set(queuedActions.map((a) => a.id)));
  }, [queuedKey]);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sandbox.terminal.length]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  const runScenario = (scenarioId: string) => {
    const scenario = AGENT_SCENARIOS.find((s) => s.id === scenarioId);
    if (!scenario) return;
    clearTimers();
    setCherryPickMode(false);

    setSandbox((prev) => ({
      ...prev,
      upperdir: {},
      sessionCreatedPaths: [],
      networkQueue: [],
      sessionStatus: 'running',
      activeCommand: scenario.command,
      terminal: [
        {
          id: `run-${Date.now()}`,
          stream: 'cow',
          text: `Mounted CoW overlay (lowerdir untouched). Executing: ${scenario.command}`,
          timestamp: new Date().toTimeString().slice(0, 8),
        },
      ],
    }));

    let cumulativeDelay = 0;
    scenario.steps.forEach((step, idx) => {
      cumulativeDelay += step.delayMs;
      const timerId = window.setTimeout(() => {
        setSandbox((prev) => {
          let next = prev;

          if (step.fsOp) {
            if (step.fsOp.type === 'write') {
              next = applyWriteOp(next, step.fsOp.path, step.fsOp.content, step.fsOp.mode);
              setInspectedPath(step.fsOp.path);
            } else if (step.fsOp.type === 'delete') {
              next = applyDeleteOp(next, step.fsOp.path).nextState;
            }
          }

          if (step.networkOp) {
            const netOp = step.networkOp;
            next = {
              ...next,
              networkQueue: [
                ...next.networkQueue,
                {
                  id: `net-${Date.now()}-${idx}`,
                  kind: netOp.kind,
                  method: netOp.method,
                  target: netOp.target,
                  payload: netOp.payload,
                  simulatedResponse: '200 OK (Queued by DryRun)',
                  timestamp: new Date().toTimeString().slice(0, 8),
                  status: 'queued',
                },
              ],
            };
          }

          if (step.terminal) {
            next = appendTerminal(next, step.terminal.stream, step.terminal.text);
          }

          if (idx === scenario.steps.length - 1) {
            next = { ...next, sessionStatus: 'review' };
          }
          return next;
        });
      }, cumulativeDelay);
      timersRef.current.push(timerId);
    });
  };

  const handleShellSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shellInput.trim() || sandbox.sessionStatus === 'running') return;
    const cmd = shellInput;
    setShellInput('');
    setSandbox((prev) => runInteractiveShellCommand(prev, cmd));
  };

  const handleApplyAll = () => {
    const allFiles = new Set(netDiff.items.map((i) => i.path));
    const allNet = new Set(queuedActions.map((q) => q.id));
    setSandbox((prev) => applyCommit(prev, allFiles, allNet));
    setCherryPickMode(false);
  };

  const handleApplyCherryPick = () => {
    setSandbox((prev) => applyCommit(prev, pickedFiles, pickedNetwork));
    setCherryPickMode(false);
  };

  const handleDiscard = () => {
    setSandbox((prev) => discardSandbox(prev));
    setCherryPickMode(false);
  };

  const toggleFilePick = (path: string) => {
    setPickedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleNetworkPick = (id: string) => {
    setPickedNetwork((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDiffExpand = (path: string) => {
    setExpandedDiffs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const activeScenario = AGENT_SCENARIOS.find((s) => s.id === selectedScenarioId) ?? AGENT_SCENARIOS[0];
  const hasPendingChanges = netDiff.items.length > 0 || queuedActions.length > 0;
  const showCommitGate = sandbox.sessionStatus === 'review' || (hasPendingChanges && sandbox.sessionStatus !== 'running');

  const inspectedContent = useMemo(() => {
    if (layerTab === 'lower') {
      const f = sandbox.lowerdir[inspectedPath];
      return f ? { label: 'lowerdir (host ro)', mode: f.mode, text: f.content } : null;
    }
    if (layerTab === 'upper') {
      const u = sandbox.upperdir[inspectedPath];
      if (!u) return null;
      if (u.kind === 'whiteout') {
        return {
          label: `upperdir (${toWhiteoutPath(u.path)})`,
          mode: 'whiteout',
          text: `[OverlayFS whiteout marker: hides '${u.path}' from merged/ while leaving host lowerdir untouched]`,
        };
      }
      return { label: `upperdir (${u.path})`, mode: u.mode ?? '0644', text: u.content ?? '' };
    }
    const m = mergedView[inspectedPath];
    return m
      ? {
          label: `merged (${m.origin === 'lower' ? 'from lowerdir' : 'Read-Your-Own-Writes upperdir'})`,
          mode: m.mode,
          text: m.content,
        }
      : null;
  }, [layerTab, inspectedPath, sandbox.lowerdir, sandbox.upperdir, mergedView]);

  return (
    <div className="space-y-6">
      {/* Scenario Launcher Strip */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-50">
              Optimistic Copy-on-Write Sandbox Simulator
            </h2>
            <p className="text-sm text-slate-400">
              Execute an AI agent workflow or type shell commands directly. Writes stay in the ephemeral{' '}
              <code className="text-slate-200">upperdir</code> while{' '}
              <code className="text-slate-200">lowerdir</code> remains untouched until you commit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => runScenario(selectedScenarioId)}
              disabled={sandbox.sessionStatus === 'running'}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-4 w-4" />
              {sandbox.sessionStatus === 'running' ? 'Agent Running...' : 'Run Agent Scenario'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearTimers();
                onResetAll();
                setCherryPickMode(false);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3.5 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Reset Host
            </button>
          </div>
        </div>

        {/* Scenario Tabs */}
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {AGENT_SCENARIOS.map((sc) => {
            const active = sc.id === selectedScenarioId;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => setSelectedScenarioId(sc.id)}
                className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : 'border-slate-800 bg-[#0B0F17]/70 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-100 truncate">{sc.name}</span>
                  {active && <Check className="h-4 w-4 text-emerald-400 shrink-0" />}
                </div>
                <div className="mt-1.5 font-mono text-xs text-slate-400 truncate">{sc.command}</div>
                <p className="mt-2 text-xs leading-relaxed text-slate-400 line-clamp-2">
                  {sc.summary}
                </p>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
          {activeScenario.highlights.map((h, i) => (
            <React.Fragment key={h}>
              {i > 0 && <span aria-hidden="true">·</span>}
              <span>{h}</span>
            </React.Fragment>
          ))}
        </div>
      </section>

      {/* Main Split: Agent Terminal + 3-Layer CoW Inspector */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Live Agent Terminal & Interactive Shell */}
        <section className="lg:col-span-6 flex flex-col rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
              <Terminal className="h-4 w-4 text-emerald-400" />
              <span>Sandbox Execution Stream</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
              <span>{sandbox.sessionStatus === 'running' ? 'Running' : sandbox.sessionStatus === 'review' ? 'Awaiting Commit' : 'Ready'}</span>
              <span aria-hidden="true">·</span>
              <span>{queuedActions.length} queued</span>
            </div>
          </div>

          <div className="flex-1 min-h-[320px] max-h-[420px] overflow-y-auto bg-[#0B0F17] p-4 font-mono text-xs leading-relaxed space-y-2">
            {sandbox.terminal.map((line) => {
              const colorClass =
                line.stream === 'cmd'
                  ? 'text-slate-100 font-semibold'
                  : line.stream === 'cow'
                    ? 'text-emerald-400'
                    : line.stream === 'proxy'
                      ? 'text-amber-300'
                      : line.stream === 'stderr'
                        ? 'text-rose-400'
                        : 'text-slate-300';
              return (
                <div key={line.id} className="flex gap-3">
                  <span className="text-slate-600 select-none shrink-0 tabular-nums">
                    {line.timestamp}
                  </span>
                  <pre className={`whitespace-pre-wrap break-words ${colorClass}`}>{line.text}</pre>
                </div>
              );
            })}
            <div ref={terminalEndRef} />
          </div>

          <form
            onSubmit={handleShellSubmit}
            className="flex items-center gap-2 border-t border-slate-800 bg-[#0D131F] px-4 py-2.5"
          >
            <span className="font-mono text-xs text-emerald-400 shrink-0">dryrun$</span>
            <input
              type="text"
              value={shellInput}
              onChange={(e) => setShellInput(e.target.value)}
              disabled={sandbox.sessionStatus === 'running'}
              placeholder="Try: ls · cat src/auth.ts · echo 'x=1' > .env · rm README.md · git push · help"
              className="w-full bg-transparent font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sandbox.sessionStatus === 'running' || !shellInput.trim()}
              className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Run
            </button>
          </form>
        </section>

        {/* Right: 3-Layer CoW Filesystem Inspector */}
        <section className="lg:col-span-6 flex flex-col rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
              <Layers className="h-4 w-4 text-slate-400" />
              <span>Copy-on-Write Layers</span>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-[#0B0F17] p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => setLayerTab('merged')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  layerTab === 'merged'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                merged ({Object.keys(mergedView).length})
              </button>
              <button
                type="button"
                onClick={() => setLayerTab('upper')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  layerTab === 'upper'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                upperdir ({upperEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setLayerTab('lower')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  layerTab === 'lower'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                lowerdir ({Object.keys(sandbox.lowerdir).length})
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-800/80 max-h-[210px] overflow-y-auto">
            {layerTab === 'merged' &&
              Object.values(mergedView)
                .sort((a, b) => a.path.localeCompare(b.path))
                .map((f) => {
                  const selected = inspectedPath === f.path;
                  return (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setInspectedPath(f.path)}
                      className={`w-full flex items-center justify-between px-4 py-2 text-left text-xs transition-colors cursor-pointer ${
                        selected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileCode2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="font-mono text-slate-200 truncate">{f.path}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                        <span
                          className={
                            f.origin === 'upper-new'
                              ? 'text-emerald-400'
                              : f.origin === 'upper-mod'
                                ? 'text-amber-300'
                                : 'text-slate-500'
                          }
                        >
                          {f.origin === 'upper-new'
                            ? 'upper:added'
                            : f.origin === 'upper-mod'
                              ? 'upper:modified'
                              : 'lower:ro'}
                        </span>
                        <span className="text-slate-500 w-14 text-right">{f.sizeBytes} B</span>
                      </div>
                    </button>
                  );
                })}

            {layerTab === 'upper' &&
              (upperEntries.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  upperdir is clean. Run a scenario or write a file in the shell to observe CoW isolation.
                </div>
              ) : (
                upperEntries.map((u) => {
                  const displayPath = u.kind === 'whiteout' ? toWhiteoutPath(u.path) : u.path;
                  const selected = inspectedPath === u.path;
                  return (
                    <button
                      key={u.path}
                      type="button"
                      onClick={() => setInspectedPath(u.path)}
                      className={`w-full flex items-center justify-between px-4 py-2 text-left text-xs transition-colors cursor-pointer ${
                        selected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileCode2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="font-mono text-slate-200 truncate">{displayPath}</span>
                      </div>
                      <span
                        className={`font-mono shrink-0 ${
                          u.kind === 'whiteout' ? 'text-rose-400' : 'text-amber-300'
                        }`}
                      >
                        {u.kind === 'whiteout' ? 'whiteout' : 'copy-up'}
                      </span>
                    </button>
                  );
                })
              ))}

            {layerTab === 'lower' &&
              Object.values(sandbox.lowerdir)
                .sort((a, b) => a.path.localeCompare(b.path))
                .map((f) => {
                  const selected = inspectedPath === f.path;
                  return (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setInspectedPath(f.path)}
                      className={`w-full flex items-center justify-between px-4 py-2 text-left text-xs transition-colors cursor-pointer ${
                        selected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileCode2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="font-mono text-slate-200 truncate">{f.path}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums text-slate-500">
                        <span>{f.mode}</span>
                        <span className="w-14 text-right">{f.sizeBytes} B</span>
                      </div>
                    </button>
                  );
                })}
          </div>

          {/* File Content Preview */}
          <div className="flex-1 border-t border-slate-800 bg-[#0B0F17] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span className="font-mono text-slate-200">{inspectedPath}</span>
              <span>{inspectedContent?.label ?? 'Not present in this layer'}</span>
            </div>
            <pre className="max-h-[150px] overflow-auto font-mono text-xs leading-relaxed text-slate-300 whitespace-pre-wrap break-words">
              {inspectedContent?.text ?? '— File does not exist in selected layer —'}
            </pre>
          </div>
        </section>
      </div>

      {/* Post-Execution TUI Commit Gate */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-800 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-50">
                Post-Execution Commit Gate
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {netDiff.items.length} net filesystem change(s) · {queuedActions.length} queued external action(s)
              {netDiff.cancelledTransientPaths.length > 0 &&
                ` · ${netDiff.cancelledTransientPaths.length} transient file(s) omitted (${netDiff.cancelledTransientPaths.join(', ')})`}
            </p>
          </div>

          {showCommitGate && hasPendingChanges && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleApplyAll}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                [A]pply All
              </button>
              <button
                type="button"
                onClick={() => setCherryPickMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  cherryPickMode
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                [C]herry-Pick
              </button>
              {cherryPickMode && (
                <button
                  type="button"
                  onClick={handleApplyCherryPick}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-500 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Apply Selected ({pickedFiles.size + pickedNetwork.size})
                </button>
              )}
              <button
                type="button"
                onClick={handleDiscard}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                [D]iscard
              </button>
            </div>
          )}
        </div>

        {!hasPendingChanges ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">
            {sandbox.sessionStatus === 'committed'
              ? 'Changes committed to host lowerdir. Run another scenario or reset host state to test again.'
              : sandbox.sessionStatus === 'discarded'
                ? 'Sandbox discarded cleanly with zero host mutations.'
                : 'No pending mutations yet. Run an agent scenario above to inspect net unified diffs and queued network calls.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {/* Net Filesystem Diffs */}
            {netDiff.items.map((item) => {
              const expanded = expandedDiffs.has(item.path);
              const checked = pickedFiles.has(item.path);
              const typeColor =
                item.changeType === 'added'
                  ? 'text-emerald-400'
                  : item.changeType === 'modified'
                    ? 'text-amber-300'
                    : 'text-rose-400';

              return (
                <div key={item.id} className="bg-[#0E1420]">
                  <div className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {cherryPickMode && (
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFilePick(item.path)}
                          aria-label={`Select ${item.path}`}
                          className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => toggleDiffExpand(item.path)}
                        className="flex items-center gap-2 text-left min-w-0 cursor-pointer"
                      >
                        {expanded ? (
                          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <span className={`font-mono text-xs uppercase font-semibold w-20 shrink-0 ${typeColor}`}>
                          {item.changeType}
                        </span>
                        <span className="font-mono text-sm text-slate-100 truncate">
                          {item.path}
                        </span>
                      </button>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                      <span className="text-emerald-400">+{item.additions}</span>
                      <span className="text-rose-400">-{item.deletions}</span>
                    </div>
                  </div>

                  {expanded && (
                    <div className="border-t border-slate-800/80 bg-[#0B0F17] px-5 py-3 overflow-x-auto">
                      <div className="font-mono text-xs leading-5">
                        {item.diffLines.map((dl, i) => (
                          <div
                            key={i}
                            className={`flex gap-3 px-2 rounded-sm ${
                              dl.type === 'add'
                                ? 'bg-emerald-500/10 text-emerald-300'
                                : dl.type === 'remove'
                                  ? 'bg-rose-500/10 text-rose-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            <span className="w-7 text-right text-slate-600 select-none tabular-nums">
                              {dl.oldLine ?? ''}
                            </span>
                            <span className="w-7 text-right text-slate-600 select-none tabular-nums">
                              {dl.newLine ?? ''}
                            </span>
                            <span className="w-3 select-none">
                              {dl.type === 'add' ? '+' : dl.type === 'remove' ? '-' : ' '}
                            </span>
                            <span className="whitespace-pre">{dl.text}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Tier-2 Queued Network & Git Actions */}
            {queuedActions.length > 0 && (
              <div className="p-5 space-y-3 bg-[#111827]">
                <div className="text-xs font-semibold text-slate-300">
                  Tier-2 Queued External Actions (Intercepted & Held for Replay)
                </div>
                <div className="space-y-2">
                  {queuedActions.map((act) => (
                    <div
                      key={act.id}
                      className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {cherryPickMode && (
                          <input
                            type="checkbox"
                            checked={pickedNetwork.has(act.id)}
                            onChange={() => toggleNetworkPick(act.id)}
                            aria-label={`Select ${act.method} ${act.target}`}
                            className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500 cursor-pointer"
                          />
                        )}
                        {act.kind === 'git' ? (
                          <FolderGit2 className="h-4 w-4 text-amber-300 mt-0.5 shrink-0" />
                        ) : (
                          <Globe className="h-4 w-4 text-amber-300 mt-0.5 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                            <span className="font-semibold text-amber-300">{act.method}</span>
                            <span className="text-slate-100 break-all">{act.target}</span>
                          </div>
                          <div className="mt-1 font-mono text-xs text-slate-400 break-all">
                            {act.payload}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-xs text-slate-400 shrink-0 tabular-nums">
                        {act.simulatedResponse}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
