import { useState } from 'react';
import { Code2, Cpu, Network, Shield, TerminalSquare } from 'lucide-react';
import { ArchitectureView } from './components/ArchitectureView';
import { CodebaseView } from './components/CodebaseView';
import { IsolationView } from './components/IsolationView';
import { SandboxView } from './components/SandboxView';
import { createInitialSandboxState } from './engine/cowEngine';
import { SandboxState, TargetLang, TargetOS, WorkspaceTab } from './types/sandbox';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  subtitle: string;
  icon: typeof TerminalSquare;
}> = [
  {
    id: 'sandbox',
    label: 'Interactive Sandbox',
    subtitle: 'CoW execution & commit gate',
    icon: TerminalSquare,
  },
  {
    id: 'architecture',
    label: 'System Architecture',
    subtitle: 'Two-tier pipeline diagram',
    icon: Network,
  },
  {
    id: 'isolation',
    label: 'OS Isolation Strategy',
    subtitle: 'OverlayFS, APFS & edge cases',
    icon: Cpu,
  },
  {
    id: 'codebase',
    label: 'CLI Starter Code',
    subtitle: 'Rust, Go & Python MVPs',
    icon: Code2,
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('sandbox');
  const [targetOS, setTargetOS] = useState<TargetOS>('linux');
  const [targetLang, setTargetLang] = useState<TargetLang>('rust');
  const [sandbox, setSandbox] = useState<SandboxState>(() => createInitialSandboxState());

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col lg:flex-row">
      {/* Left Sidebar Navigation */}
      <aside className="w-full lg:w-[260px] lg:shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0E131E] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-emerald-400 shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap">
              dryrun
            </span>
          </div>
          <span className="font-mono text-xs text-slate-500 whitespace-nowrap">
            {targetOS}/{targetLang}
          </span>
        </div>

        <nav className="flex lg:flex-col gap-1 p-3 overflow-x-auto lg:overflow-x-visible">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-800/90 text-slate-50'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                }`}
              >
                <Icon
                  className={`h-4 w-4 mt-0.5 shrink-0 ${
                    active ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium whitespace-nowrap">{item.label}</div>
                  <div className="hidden lg:block text-xs text-slate-500 truncate">
                    {item.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block mt-auto border-t border-slate-800 p-4 text-xs text-slate-400 space-y-2">
          <div className="font-medium text-slate-300">Target Stack Defaults</div>
          <div className="flex items-center justify-between">
            <span>Host OS</span>
            <select
              aria-label="Target OS"
              value={targetOS}
              onChange={(e) => setTargetOS(e.target.value as TargetOS)}
              className="rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 font-mono text-xs text-slate-200 focus:outline-none"
            >
              <option value="linux">Linux</option>
              <option value="macos">macOS</option>
            </select>
          </div>
          <div className="flex items-center justify-between">
            <span>Language</span>
            <select
              aria-label="Preferred Language"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value as TargetLang)}
              className="rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 font-mono text-xs text-slate-200 focus:outline-none"
            >
              <option value="rust">Rust</option>
              <option value="go">Go</option>
              <option value="python">Python</option>
            </select>
          </div>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Contextual Top Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 bg-[#0E131E]/60 px-6 py-4">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 whitespace-nowrap">dryrun</span>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <h1 className="font-display font-semibold text-slate-100 truncate">
              {activeNav.label}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'codebase' ? 'sandbox' : 'codebase')}
            className="rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeTab === 'codebase' ? 'Open Sandbox' : 'View Starter Code'}
          </button>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'sandbox' && (
            <SandboxView
              sandbox={sandbox}
              setSandbox={setSandbox}
              onResetAll={() => setSandbox(createInitialSandboxState())}
            />
          )}

          {activeTab === 'architecture' && (
            <ArchitectureView
              os={targetOS}
              lang={targetLang}
              onChangeOS={setTargetOS}
              onChangeLang={setTargetLang}
            />
          )}

          {activeTab === 'isolation' && (
            <IsolationView os={targetOS} onChangeOS={setTargetOS} />
          )}

          {activeTab === 'codebase' && (
            <CodebaseView
              os={targetOS}
              lang={targetLang}
              onChangeOS={setTargetOS}
              onChangeLang={setTargetLang}
            />
          )}
        </main>
      </div>
    </div>
  );
}
