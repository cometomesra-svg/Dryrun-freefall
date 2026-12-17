import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { getArchitectureAscii } from '../data/blueprints';
import { TargetLang, TargetOS } from '../types/sandbox';

interface ArchitectureViewProps {
  os: TargetOS;
  lang: TargetLang;
  onChangeOS: (os: TargetOS) => void;
  onChangeLang: (lang: TargetLang) => void;
}

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({
  os,
  lang,
  onChangeOS,
  onChangeLang,
}) => {
  const [copied, setCopied] = useState(false);
  const ascii = getArchitectureAscii(os, lang);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(ascii);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              System Architecture & Two-Tier Execution Pipeline
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Select target OS and implementation language to inspect how the CLI wrapper, Copy-on-Write layer, Tier-2 proxy, and Commit Gate interact.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B0F17] p-1">
              <button
                type="button"
                onClick={() => onChangeOS('linux')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  os === 'linux' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Linux (OverlayFS)
              </button>
              <button
                type="button"
                onClick={() => onChangeOS('macos')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  os === 'macos' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                macOS (APFS / FUSE-T)
              </button>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B0F17] p-1">
              {(['rust', 'go', 'python'] as TargetLang[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => onChangeLang(l)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === l ? 'bg-slate-700 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ASCII Diagram */}
        <div className="mt-5 rounded-lg border border-slate-800 bg-[#0B0F17] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
            <span className="font-mono text-xs text-slate-400">
              architecture-{os}-{lang}.txt
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Diagram'}
            </button>
          </div>
          <pre className="overflow-x-auto p-5 font-mono text-xs leading-5 text-slate-200">
            {ascii}
          </pre>
        </div>
      </section>

      {/* Architectural Phase Breakdown */}
      <div className="grid gap-5 md:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-2">
          <div className="text-xs font-medium text-emerald-400">01. Optimistic Tier-1 Filesystem</div>
          <h3 className="text-base font-semibold text-slate-100">Read-Your-Own-Writes</h3>
          <p className="text-sm leading-relaxed text-slate-400">
            Every file creation, edit, chmod, or unlink executes immediately inside the ephemeral upper layer. Subsequent steps in the agent workflow read the modified state from the merged view with zero confirmation pauses.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-2">
          <div className="text-xs font-medium text-amber-300">02. Intercepted Tier-2 Side Effects</div>
          <h3 className="text-base font-semibold text-slate-100">Local HTTP Proxy & Git Shim</h3>
          <p className="text-sm leading-relaxed text-slate-400">
            Outbound <code className="text-slate-200">GET</code> requests pass through so the agent can fetch docs or package registries, while <code className="text-slate-200">POST/PUT/DELETE</code> and <code className="text-slate-200">git push</code> are logged and answered with <code className="text-slate-200">200 OK (Queued by DryRun)</code>.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-2">
          <div className="text-xs font-medium text-slate-300">03. Net-Diff Reconciliation</div>
          <h3 className="text-base font-semibold text-slate-100">Atomic Commit Gate</h3>
          <p className="text-sm leading-relaxed text-slate-400">
            On process exit, temporary files created and deleted in-session cancel out automatically. The user reviews a clean unified diff and chooses Apply All, Cherry-Pick, or Discard.
          </p>
        </div>
      </div>
    </div>
  );
};
