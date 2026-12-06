'use client';

import React, { useEffect, useRef, useState } from 'react';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ThumbnailDrawerProps {
  open:         boolean;
  deckUrl:      string | null;
  totalPages:   number;
  currentPage:  number;
  onPageSelect: (page: number) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ThumbnailDrawer({
  open, deckUrl, totalPages, currentPage, onPageSelect,
}: ThumbnailDrawerProps) {
  const [thumbs,    setThumbs]    = useState<Map<number, string>>(new Map());
  const [loading,   setLoading]   = useState(false);
  const mountedRef  = useRef(true);
  const loadStarted = useRef<string | null>(null); // tracks deckUrl of last load

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Clear thumbnails when deckUrl changes
  useEffect(() => {
    setThumbs(new Map());
    loadStarted.current = null;
  }, [deckUrl]);

  // Load thumbnails in background when drawer opens
  useEffect(() => {
    if (!open || !deckUrl || totalPages === 0) return;
    if (loadStarted.current === deckUrl) return; // already loading / loaded
    loadStarted.current = deckUrl;
    setLoading(true);

    (async () => {
      const { renderThumbnail } = await import('@/utils/pdfRenderer');
      // Prioritise current page first, then rest in order
      const order = [
        currentPage,
        ...Array.from({ length: totalPages }, (_, i) => i + 1).filter((n) => n !== currentPage),
      ];
      for (const pageNum of order) {
        if (!mountedRef.current) break;
        const dataUrl = await renderThumbnail(deckUrl, pageNum);
        setThumbs((prev) => new Map(prev).set(pageNum, dataUrl));
      }
      if (mountedRef.current) setLoading(false);
    })();
  }, [open, deckUrl, totalPages, currentPage]);

  if (!open || !deckUrl) return null;

  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-20 flex items-end
                 bg-slate-900/96 border-t border-slate-700/70 backdrop-blur-md"
      style={{ height: '9.5rem' }}
    >
      <div className="flex items-center gap-2.5 overflow-x-auto px-3 py-2.5 w-full h-full">
        {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
          <button
            key={page}
            onClick={() => onPageSelect(page)}
            title={`Slide ${page}`}
            className={`shrink-0 flex flex-col items-center gap-1 rounded-lg
                        transition-all duration-150 group
                        ${currentPage === page
                          ? 'ring-2 ring-blue-400 ring-offset-2 ring-offset-slate-900 scale-105'
                          : 'hover:ring-1 hover:ring-slate-500 hover:ring-offset-1 hover:ring-offset-slate-900 hover:scale-105'}`}
          >
            {thumbs.has(page) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumbs.get(page)}
                alt={`Slide ${page}`}
                draggable={false}
                className="h-20 w-auto max-w-[9rem] rounded-md object-contain bg-white shadow-sm"
              />
            ) : (
              <div className="h-20 w-32 rounded-md bg-slate-800 flex items-center justify-center shadow-inner">
                <div className="h-4 w-4 border-2 border-slate-600 border-t-slate-400 rounded-full animate-spin" />
              </div>
            )}
            <span
              className={`text-[10px] font-mono leading-none pb-0.5
                          ${currentPage === page ? 'text-blue-400' : 'text-slate-500 group-hover:text-slate-400'}`}
            >
              {page}
            </span>
          </button>
        ))}

        {loading && thumbs.size < totalPages && (
          <div className="shrink-0 flex items-center gap-1 text-slate-500 text-xs pl-1">
            <div className="h-3.5 w-3.5 border-2 border-slate-600 border-t-slate-400 rounded-full animate-spin" />
            Loading…
          </div>
        )}
      </div>
    </div>
  );
}
