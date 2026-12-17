import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree } from 'lucide-react';
import { getBlueprintFiles } from '../data/blueprints';
import { TargetLang, TargetOS } from '../types/sandbox';

interface CodebaseViewProps {
  os: TargetOS;
  lang: TargetLang;
  onChangeOS: (os: TargetOS) => void;
  onChangeLang: (lang: TargetLang) => void;
}

export const CodebaseView: React.FC<CodebaseViewProps> = ({
  os,
  lang,
  onChangeOS,
  onChangeLang,
}) => {
  const files = getBlueprintFiles(os, lang);
  const [activePath, setActivePath] = useState<string>(files[0].path);
  const [copiedFile, setCopiedFile] = useState(false);

  useEffect(() => {
    setActivePath(files[0].path);
  }, [os, lang]);

  const currentFile = files.find((f) => f.path === activePath) ?? files[0];

  const handleCopyFile = async () => {
    await navigator.clipboard.writeText(currentFile.content);
    setCopiedFile(true);
    window.setTimeout(() => setCopiedFile(false), 1800);
  };

  const handleDownloadScaffold = () => {
    const lines: string[] = [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      `# DryRun MVP Starter Scaffold (${os} / ${lang})`,
      'mkdir -p dryrun-cli && cd dryrun-cli',
      '',
    ];
    for (const f of files) {
      const dir = f.path.includes('/') ? f.path.split('/').slice(0, -1).join('/') : '';
      if (dir) {
        lines.push(`mkdir -p "${dir}"`);
      }
      lines.push(`cat <<'__DRYRUN_EOF__' > "${f.path}"`);
      lines.push(f.content);
      lines.push('__DRYRUN_EOF__');
      lines.push('');
    }
    lines.push('echo "Scaffolded dryrun-cli in $(pwd)"');

    const blob = new Blob([lines.join('\n')], { type: 'text/x-shellscript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `setup-dryrun-${os}-${lang}.sh`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header & Selector */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              Directory Structure & Working MVP Starter Code
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Browse the full CLI wrapper implementation (CoW launcher, Tier-2 proxy, net-diff reconciler, and Commit Gate) or download a single-command bootstrap script.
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
                Linux
              </button>
              <button
                type="button"
                onClick={() => onChangeOS('macos')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  os === 'macos' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                macOS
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

            <button
              type="button"
              onClick={handleDownloadScaffold}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Download Bootstrap (.sh)
            </button>
          </div>
        </div>
      </section>

      {/* Code Explorer Split */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Project Tree */}
        <aside className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#111827] overflow-hidden self-start">
          <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3 text-sm font-medium text-slate-200">
            <FolderTree className="h-4 w-4 text-emerald-400" />
            <span>dryrun-cli/</span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {files.map((f) => {
              const active = f.path === currentFile.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setActivePath(f.path)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-slate-800/70' : 'hover:bg-slate-800/35'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <FileCode2
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    />
                    <span className="font-mono text-xs font-medium text-slate-100 truncate">
                      {f.path}
                    </span>
                  </div>
                  <p className="mt-1 pl-6 text-xs text-slate-400 line-clamp-2">{f.description}</p>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right: Code Viewer */}
        <section className="lg:col-span-8 rounded-xl border border-slate-800 bg-[#0B0F17] overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#111827] px-4 py-3">
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-slate-100 truncate">
                {currentFile.path}
              </div>
              <div className="mt-0.5 text-xs text-slate-400 truncate">
                {currentFile.description}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyFile}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedFile ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedFile ? 'Copied' : 'Copy File'}
            </button>
          </div>

          <pre className="flex-1 overflow-auto p-5 font-mono text-xs leading-5 text-slate-200">
            <code>{currentFile.content}</code>
          </pre>
        </section>
      </div>
    </div>
  );
};
