'use client';

import React, { useState } from 'react';
import { Copy, Check, Download, Sparkles, RefreshCw } from 'lucide-react';

interface SummaryViewProps {
  summary: string | null;
  roomCode: string;
  onGenerate: () => Promise<void>;
  isGenerating: boolean;
}

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={idx} className="font-semibold text-white">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    )
  );
}

export function SummaryView({
  summary,
  roomCode,
  onGenerate,
  isGenerating,
}: SummaryViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!summary) return;
    navigator.clipboard.writeText(summary);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    if (!summary) return;
    const blob = new Blob([summary], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ClassSync-StudyGuide-${roomCode}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!summary) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center space-y-4">
        <div className="h-14 w-14 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 rounded-2xl flex items-center justify-center">
          <Sparkles className="h-7 w-7" />
        </div>
        <div>
          <h4 className="font-bold text-white text-base">Generate AI Summary</h4>
          <p className="text-xs text-slate-400 max-w-sm mt-1">
            Let Gemini AI analyze the session transcript to synthesize key concepts, action items, and a glossary.
          </p>
        </div>
        <button
          onClick={onGenerate}
          disabled={isGenerating}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold transition shadow-lg disabled:opacity-50"
        >
          {isGenerating ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>Synthesizing Summary…</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>Generate Summary & Key Points</span>
            </>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* ── Action Toolbar ──────────────────────────────────────────────── */}
      <div className="flex items-center justify-between p-3 border-b border-slate-800 bg-slate-950/60 shrink-0">
        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span className="font-medium">AI Synthesized Notes</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onGenerate}
            disabled={isGenerating}
            title="Regenerate AI summary"
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition border border-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isGenerating ? 'animate-spin' : ''}`} />
            <span>{isGenerating ? 'Refreshing…' : 'Regenerate'}</span>
          </button>
          <button
            onClick={handleCopy}
            title="Copy summary to clipboard"
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition border border-slate-700"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            onClick={handleDownload}
            title="Download formatted markdown notes"
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition shadow-sm"
          >
            <Download className="h-3 w-3" />
            <span>Export Notes</span>
          </button>
        </div>
      </div>

      {/* ── Formatted Content Stream ────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs leading-relaxed text-slate-300">
        {summary.split('\n\n').map((block, idx) => {
          const trimmed = block.trim();
          if (trimmed.startsWith('### ') || trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
            return (
              <h3
                key={idx}
                className="text-sm font-bold pt-2 pb-1 border-b border-slate-800/80 text-indigo-300 flex items-center gap-1.5"
              >
                {renderInlineBold(trimmed.replace(/^#{1,3}\s*/, ''))}
              </h3>
            );
          }
          if (trimmed.startsWith('* ') || trimmed.startsWith('- ')) {
            return (
              <ul key={idx} className="space-y-1.5 list-disc list-inside text-slate-300">
                {trimmed.split('\n').map((item, itemIdx) => (
                  <li key={itemIdx} className="leading-normal">
                    {renderInlineBold(item.replace(/^[-*]\s*/, ''))}
                  </li>
                ))}
              </ul>
            );
          }
          return (
            <p key={idx} className="text-slate-300 leading-relaxed whitespace-pre-line">
              {renderInlineBold(trimmed)}
            </p>
          );
        })}
      </div>
    </div>
  );
}
