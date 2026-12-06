'use client';

import React from 'react';
import {
  MousePointer2, Pen, Square, Circle, Minus, Type, Eraser,
  Undo2, Redo2, Zap, PaintBucket, Download, Trash2, FileDown,
} from 'lucide-react';
import type { Tool } from '../hooks/useDrawingTools';

interface ToolbarProps {
  tool:           Tool;
  setTool:        (t: Tool) => void;
  strokeColor:    string;
  setStrokeColor: (c: string) => void;
  strokeWidth:    number;
  setStrokeWidth: (w: number) => void;
  canEdit:        boolean;
  onUndo:         () => void;
  onRedo:         () => void;
  onClearPage?:   () => void;
  onExportPng?:   () => void;
  onExportPdf?:   () => void;
  exportingPdf?:  boolean;
}

const TOOLS: { id: Tool; icon: React.ReactNode; label: string }[] = [
  { id: 'select',  icon: <MousePointer2 className="h-4 w-4" />, label: 'Select'        },
  { id: 'pen',     icon: <Pen           className="h-4 w-4" />, label: 'Pen'           },
  { id: 'rect',    icon: <Square        className="h-4 w-4" />, label: 'Rectangle'     },
  { id: 'ellipse', icon: <Circle        className="h-4 w-4" />, label: 'Ellipse'       },
  { id: 'line',    icon: <Minus         className="h-4 w-4" />, label: 'Line'          },
  { id: 'fill',    icon: <PaintBucket   className="h-4 w-4" />, label: 'Shape Fill'    },
  { id: 'text',    icon: <Type          className="h-4 w-4" />, label: 'Text'          },
  { id: 'erase',   icon: <Eraser        className="h-4 w-4" />, label: 'Erase'         },
  { id: 'laser',   icon: <Zap           className="h-4 w-4" />, label: 'Laser Pointer' },
];

const QUICK_COLORS = [
  { hex: '#1e293b', label: 'Black'  },
  { hex: '#ef4444', label: 'Red'    },
  { hex: '#22c55e', label: 'Green'  },
  { hex: '#3b82f6', label: 'Blue'   },
  { hex: '#eab308', label: 'Yellow' },
];

const EXTRA_COLORS = [
  '#f97316', // orange
  '#8b5cf6', // purple
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#ffffff', // white
];

export function Toolbar({
  tool, setTool,
  strokeColor, setStrokeColor,
  strokeWidth, setStrokeWidth,
  canEdit,
  onUndo, onRedo,
  onClearPage,
  onExportPng,
  onExportPdf,
  exportingPdf = false,
}: ToolbarProps) {
  return (
    <div
      className="flex flex-col gap-1.5 p-2 bg-[#2A4A3B] border border-white/10 rounded-2xl shadow-xl select-none overflow-y-auto max-h-full"
    >
      {/* ── Drawing & edit controls (disabled in view-only mode) ──────── */}
      <div
        className={`flex flex-col gap-1.5 ${!canEdit ? 'opacity-50 pointer-events-none' : ''}`}
        title={!canEdit ? 'View-only mode — you do not have edit permission' : undefined}
      >
        {/* ── Drawing tools ─────────────────────────────────────────────── */}
        <div className="flex flex-col gap-1">
          {TOOLS.map(({ id, icon, label }) => (
            <button
              key={id}
              title={label}
              onClick={() => setTool(id)}
              className={`flex items-center justify-center h-8 w-8 rounded-xl transition
                ${tool === id
                  ? 'bg-[#E8B84B] text-[#1E3A2F] font-bold shadow-md'
                  : 'text-[#F7F3E8]/70 hover:bg-white/10 hover:text-[#F7F3E8]'}`}
            >
              {icon}
            </button>
          ))}
        </div>

        <div className="h-px bg-white/10 shrink-0" />

        {/* ── Undo / Redo / Clear ───────────────────────────────────────── */}
        <div className="flex flex-col gap-1">
          <button title="Undo (Ctrl/Cmd+Z)" onClick={onUndo}
            className="flex items-center justify-center h-8 w-8 rounded-xl text-[#F7F3E8]/70 hover:bg-white/10 hover:text-[#F7F3E8] transition">
            <Undo2 className="h-4 w-4" />
          </button>
          <button title="Redo (Ctrl/Cmd+Shift+Z)" onClick={onRedo}
            className="flex items-center justify-center h-8 w-8 rounded-xl text-[#F7F3E8]/70 hover:bg-white/10 hover:text-[#F7F3E8] transition">
            <Redo2 className="h-4 w-4" />
          </button>
          {onClearPage && (
            <button title="Clear current page" onClick={onClearPage}
              className="flex items-center justify-center h-8 w-8 rounded-xl text-[#E86A4F]/80 hover:bg-[#E86A4F]/15 hover:text-[#E86A4F] transition">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="h-px bg-white/10 shrink-0" />

        {/* ── Stroke width ──────────────────────────────────────────────── */}
        <div className="flex flex-col gap-1 items-center">
          {[2, 4, 8].map((w) => (
            <button
              key={w}
              title={`Stroke width ${w}`}
              onClick={() => setStrokeWidth(w)}
              className={`flex items-center justify-center h-8 w-8 rounded-xl transition
                ${strokeWidth === w ? 'bg-white/15 ring-1 ring-[#E8B84B]' : 'hover:bg-white/5'}`}
            >
              <div className="rounded-full bg-[#757f9c]" style={{ width: w * 2, height: w * 2 }} />
            </button>
          ))}
        </div>

        <div className="h-px bg-white/10 shrink-0" />

        {/* ── Quick colors (5 core colors — always visible) ─────────────── */}
        <div className="flex flex-col gap-1 items-center">
          {QUICK_COLORS.map(({ hex, label }) => (
            <button
              key={hex}
              title={label}
              onClick={() => setStrokeColor(hex)}
              className={`h-5.5 w-5.5 rounded-full border-2 transition shrink-0
                ${strokeColor === hex ? 'border-[#E8B84B] scale-110 shadow-sm' : 'border-white/20 hover:border-white/40'}`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>

        <div className="h-px bg-white/10 shrink-0" />

        {/* ── Extended palette ──────────────────────────────────────────── */}
        <div className="flex flex-col gap-1 items-center">
          {EXTRA_COLORS.map((hex) => (
            <button
              key={hex}
              title={hex}
              onClick={() => setStrokeColor(hex)}
              className={`h-5 w-5 rounded-full border-2 transition shrink-0
                ${strokeColor === hex ? 'border-[#E8B84B] scale-110' : 'border-white/20 hover:border-white/40'}`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </div>

      {/* ── Export PNG / PDF (always accessible, even in view-only mode) ─ */}
      {(onExportPng || onExportPdf) && (
        <>
          <div className="h-px bg-white/10 shrink-0" />
          <div className="flex flex-col gap-1">
            {onExportPng && (
              <button
                title="Export current page as PNG"
                onClick={onExportPng}
                className="flex items-center justify-center h-8 w-8 rounded-xl text-[#E8B84B] hover:bg-white/10 transition"
              >
                <Download className="h-4 w-4" />
              </button>
            )}
            {onExportPdf && (
              <button
                title="Export board / annotated slides as PDF"
                onClick={onExportPdf}
                disabled={exportingPdf}
                className="flex items-center justify-center h-8 w-8 rounded-xl text-[#E8B84B] hover:bg-white/10 transition disabled:opacity-40"
              >
                <FileDown className={`h-4 w-4 ${exportingPdf ? 'animate-pulse' : ''}`} />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
