'use client';

import React, { useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Upload,
  X,
  LayoutGrid,
  RefreshCcw,
  Maximize2,
  Minimize2,
} from 'lucide-react';

interface PresentationBarProps {
  isActive:        boolean;
  isPresenter:     boolean;
  canManage:       boolean;
  localPage:       number;
  totalPages:      number;
  fileName:        string | null;
  followPresenter: boolean;
  presenterPage:   number;
  uploading:       boolean;
  thumbsOpen:      boolean;
  onPrev:          () => void;
  onNext:          () => void;
  onUpload:        (file: File) => Promise<void>;
  onEnd:           () => void;
  onCatchUp:       () => void;
  onToggleThumbs:  () => void;
  onFullscreen?:   () => void;
  isFullscreen?:   boolean;
}

export function PresentationBar({
  isActive, isPresenter, canManage,
  localPage, totalPages, fileName,
  followPresenter, presenterPage,
  uploading, thumbsOpen,
  onPrev, onNext, onUpload, onEnd, onCatchUp, onToggleThumbs,
  onFullscreen,
  isFullscreen = false,
}: PresentationBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isActive && !canManage) return null;

  const showCatchUp =
    isActive &&
    !isPresenter &&
    !followPresenter &&
    presenterPage !== localPage;

  return (
    <div className="flex items-center h-10 px-3 bg-[#2A4A3B] border-b border-white/10 rounded-t-xl shrink-0 gap-2 select-none text-[#F7F3E8]">

      {/* Left: thumbnails toggle + file name */}
      <div className="flex items-center gap-2 flex-1 min-w-0">
        {isActive && (
          <button
            onClick={onToggleThumbs}
            title={thumbsOpen ? 'Hide thumbnails' : 'Show slide thumbnails'}
            className={`shrink-0 p-1.5 rounded-lg transition ${
              thumbsOpen
                ? 'bg-[#E8B84B] text-[#1E3A2F]'
                : 'text-[#F7F3E8]/70 hover:text-[#F7F3E8] hover:bg-white/10'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
        )}
        {isActive && fileName && (
          <span className="text-[#F7F3E8]/90 text-xs truncate font-mono">{fileName}</span>
        )}
        {!isActive && canManage && (
          <span className="text-[#F7F3E8]/60 text-xs">No presentation — upload a PDF to present</span>
        )}
      </div>

      {/* Center: slide navigation */}
      {isActive && (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onPrev}
            disabled={!isPresenter || localPage <= 1}
            title="Previous slide"
            className="p-1 text-[#F7F3E8]/80 hover:text-[#F7F3E8] disabled:opacity-25 transition rounded"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span className="text-[#E8B84B] text-xs font-mono tabular-nums min-w-[56px] text-center font-semibold">
            {localPage} / {totalPages}
          </span>

          <button
            onClick={onNext}
            disabled={!isPresenter || localPage >= totalPages}
            title="Next slide"
            className="p-1 text-[#F7F3E8]/80 hover:text-[#F7F3E8] disabled:opacity-25 transition rounded"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Right: actions */}
      <div className="flex items-center gap-2 shrink-0">
        {showCatchUp && (
          <button
            onClick={onCatchUp}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full
                       bg-[#E8B84B]/20 border border-[#E8B84B]/40
                       text-[#E8B84B] text-xs font-semibold hover:bg-[#E8B84B]/30 transition"
          >
            <RefreshCcw className="h-3 w-3" />
            Catch up (Slide {presenterPage})
          </button>
        )}

        {canManage && (
          <>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              title="Upload PDF to present"
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg
                         bg-[#1E3A2F] text-[#E8B84B] text-xs font-semibold border border-white/10
                         hover:bg-[#1E3A2F]/80 transition disabled:opacity-50 shadow-sm"
            >
              {uploading ? (
                <div className="h-3.5 w-3.5 border-2 border-[#E8B84B] border-t-transparent rounded-full animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {uploading ? 'Uploading…' : (isActive ? 'Replace PDF' : 'Present PDF')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUpload(f).catch(console.error);
                e.target.value = '';
              }}
            />
          </>
        )}

        {isActive && onFullscreen && (
          <button
            onClick={onFullscreen}
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen view'}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg
                       bg-[#1E3A2F] text-[#F7F3E8] text-xs font-semibold border border-white/10
                       hover:text-[#E8B84B] transition"
          >
            {isFullscreen
              ? <><Minimize2 className="h-3.5 w-3.5" /> Exit</>  
              : <><Maximize2 className="h-3.5 w-3.5" /> Fullscreen</>}
          </button>
        )}

        {isActive && isPresenter && (
          <button
            onClick={onEnd}
            title="End presentation"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg
                       bg-[#E86A4F]/20 border border-[#E86A4F]/40
                       text-[#E86A4F] text-xs font-semibold hover:bg-[#E86A4F]/30 transition"
          >
            <X className="h-3.5 w-3.5" />
            End
          </button>
        )}
      </div>
    </div>
  );
}
