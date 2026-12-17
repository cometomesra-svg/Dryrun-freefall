import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { ISOLATION_STRATEGIES } from '../data/blueprints';
import { TargetOS } from '../types/sandbox';

interface IsolationViewProps {
  os: TargetOS;
  onChangeOS: (os: TargetOS) => void;
}

export const IsolationView: React.FC<IsolationViewProps> = ({ os, onChangeOS }) => {
  const [copied, setCopied] = useState(false);
  const strategy = ISOLATION_STRATEGIES[os];

  const handleCopySnippet = async () => {
    await navigator.clipboard.writeText(strategy.mountSnippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              OS-Specific Isolation Strategy & Kernel Edge Cases
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Lowest-overhead filesystem sandboxing without Docker startup latency or root privileges.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B0F17] p-1 shrink-0">
            <button
              type="button"
              onClick={() => onChangeOS('linux')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                os === 'linux' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Linux Strategy
            </button>
            <button
              type="button"
              onClick={() => onChangeOS('macos')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                os === 'macos' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              macOS Strategy
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-4">
            <div>
              <div className="text-xs font-medium text-emerald-400">Recommended Mechanism</div>
              <h3 className="mt-1 text-base font-semibold text-slate-100">{strategy.headline}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{strategy.whyItWins}</p>
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-4 text-xs">
              <div>
                <span className="text-slate-400">Primary: </span>
                <span className="font-mono text-slate-200">{strategy.primaryMechanism}</span>
              </div>
              <div>
                <span className="text-slate-400">Fallback: </span>
                <span className="font-mono text-slate-300">{strategy.alternativeMechanism}</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 rounded-lg border border-slate-800 bg-[#0B0F17] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
              <span className="font-mono text-xs text-slate-400">
                {os === 'linux' ? 'overlayfs-unshare.sh' : 'apfs-seatbelt.sh'}
              </span>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="p-4 font-mono text-xs leading-5 text-slate-200 overflow-x-auto flex-1">
              {strategy.mountSnippet}
            </pre>
          </div>
        </div>
      </section>

      {/* Edge Cases Matrix */}
      <section className="grid gap-5 md:grid-cols-2">
        {strategy.edgeCases.map((ec, idx) => (
          <article
            key={ec.title}
            className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3"
          >
            <div className="text-xs font-medium text-slate-400 tabular-nums">
              0{idx + 1}. Kernel & Filesystem Edge Case
            </div>
            <h3 className="text-base font-semibold text-slate-100">{ec.title}</h3>
            <div className="space-y-2 text-sm leading-relaxed">
              <p className="text-rose-300/90">
                <span className="font-semibold text-rose-300">Failure mode: </span>
                {ec.risk}
              </p>
              <p className="text-slate-400">
                <span className="font-semibold text-slate-200">Under the hood: </span>
                {ec.mechanism}
              </p>
              <p className="text-emerald-300/90">
                <span className="font-semibold text-emerald-300">Mitigation: </span>
                {ec.mitigation}
              </p>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
};
