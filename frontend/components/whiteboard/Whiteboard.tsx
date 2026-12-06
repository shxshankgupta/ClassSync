'use client';

import React, { useCallback, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WifiOff, RefreshCw, Maximize2, Minimize2 } from 'lucide-react';
import { useYjsSync, SyncStatus }    from './hooks/useYjsSync';
import { useDrawingTools }           from './hooks/useDrawingTools';
import { usePresentation }           from './hooks/usePresentation';
import { WhiteboardCanvas }          from './WhiteboardCanvas';
import { Toolbar }                   from './toolbar/Toolbar';
import { PresentationBar }           from './presentation/PresentationBar';
import { ThumbnailDrawer }           from './presentation/ThumbnailDrawer';
import type { Canvas as FabricCanvas } from 'fabric';

// ─── Types ────────────────────────────────────────────────────────────────────

interface WhiteboardProps {
  roomCode:      string;
  roomId:        string;
  participantId: string;
  canEdit:       boolean;
  role:          'host' | 'co_host' | 'participant';
  displayName:   string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function colorFromId(id: string): string {
  const palette = ['#ef4444','#f97316','#22c55e','#3b82f6','#8b5cf6','#ec4899','#06b6d4'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

// ─── Status banner ────────────────────────────────────────────────────────────

function StatusBanner({ status }: { status: SyncStatus }) {
  if (status === 'connected') return null;
  const configs: Record<Exclude<SyncStatus, 'connected'>, { label: string; icon: React.ReactNode; cls: string }> = {
    connecting:   { label: 'Connecting to whiteboard…',       icon: <RefreshCw className="h-3.5 w-3.5 animate-spin" />, cls: 'bg-blue-50 text-blue-700 border-blue-200'   },
    syncing:      { label: 'Syncing whiteboard state…',       icon: <RefreshCw className="h-3.5 w-3.5 animate-spin" />, cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    reconnecting: { label: 'Connection lost — reconnecting…', icon: <WifiOff   className="h-3.5 w-3.5" />,             cls: 'bg-red-50 text-red-700 border-red-200'       },
    error:        { label: 'Could not connect to whiteboard', icon: <WifiOff   className="h-3.5 w-3.5" />,             cls: 'bg-slate-50 text-slate-600 border-slate-200'  },
  };
  const { label, icon, cls } = configs[status];
  return (
    <div className={`absolute top-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium shadow-sm ${cls}`}>
      {icon} {label}
    </div>
  );
}

// ─── Whiteboard ───────────────────────────────────────────────────────────────

export function Whiteboard({
  roomCode,
  roomId,
  participantId,
  canEdit,
  role,
  displayName,
}: WhiteboardProps) {
  const cursorColor = colorFromId(participantId);
  const undoMgrRef  = useRef<Y.UndoManager | null>(null);
  const fabricCanvasRef = useRef<FabricCanvas | null>(null);
  const canManage   = role === 'host' || role === 'co_host';

  // ── Yjs sync ───────────────────────────────────────────────────────────────
  const { ydoc, awareness, status } = useYjsSync(
    roomCode, roomId, participantId, canEdit, displayName, cursorColor
  );

  // ── Drawing tools ──────────────────────────────────────────────────────────
  const tools = useDrawingTools();

  // ── Presentation state ─────────────────────────────────────────────────────
  const presentation = usePresentation(ydoc, participantId, roomId, canManage);

  const [localPage,   setLocalPage]   = useState(1);
  const [thumbsOpen,  setThumbsOpen]  = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Bug 4 fix: fullscreen is implemented via the browser Fullscreen API on the
  // main whiteboard container div — the Fabric canvas and toolbar remain fully
  // active inside it. A separate view-only overlay is NOT used, so the host
  // retains all drawing permissions in fullscreen mode.
  const whiteboardRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const handleFullscreenToggle = useCallback(() => {
    if (!whiteboardRef.current) return;
    if (!document.fullscreenElement) {
      whiteboardRef.current.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  // Track fullscreen state changes (e.g. user presses Escape)
  React.useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Sync localPage with presenter's page whenever followPresenter is on
  React.useEffect(() => {
    if (presentation.followPresenter) {
      setLocalPage(presentation.currentPage);
    }
  }, [presentation.currentPage, presentation.followPresenter]);

  // Reset localPage and thumbnails drawer when presentation ends
  React.useEffect(() => {
    if (!presentation.isActive) {
      setLocalPage(1);
      setThumbsOpen(false);
    }
  }, [presentation.isActive]);

  // ── UndoManager (per-page scoped to this participant) ───────────────────────
  React.useEffect(() => {
    undoMgrRef.current?.destroy();
    const yObjects = ydoc.getMap<unknown>(`objects-page-${localPage}`);
    undoMgrRef.current = new Y.UndoManager(yObjects, {
      trackedOrigins: new Set([participantId]),
    });
    return () => {
      undoMgrRef.current?.destroy();
      undoMgrRef.current = null;
    };
  }, [ydoc, participantId, localPage]);

  const handleCanvasReady = useCallback((canvas: FabricCanvas) => {
    fabricCanvasRef.current = canvas;
  }, []);

  // ── Clear current page (host/co-host only, undoable via Yjs) ──────────────
  const handleClearPage = useCallback(() => {
    if (!canManage) return;
    if (!confirm(`Clear all drawings on page ${localPage}?`)) return;
    const yObjects = ydoc.getMap<unknown>(`objects-page-${localPage}`);
    if (yObjects.size === 0) return;
    ydoc.transact(() => {
      for (const key of Array.from(yObjects.keys())) {
        yObjects.delete(key);
      }
    }, participantId);
  }, [canManage, localPage, ydoc, participantId]);

  // ── Keyboard shortcuts (Undo/Redo, Delete selection, tool hotkeys) ─────────
  React.useEffect(() => {
    if (!canEdit) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const canvas = fabricCanvasRef.current;
      const activeObj = canvas?.getActiveObject() as any;
      if (activeObj?.isEditing) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) undoMgrRef.current?.redo();
        else undoMgrRef.current?.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        undoMgrRef.current?.redo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && canvas) {
        const selected = canvas.getActiveObjects?.() ?? (activeObj ? [activeObj] : []);
        if (selected.length > 0) {
          e.preventDefault();
          const yObjects = ydoc.getMap<unknown>(`objects-page-${localPage}`);
          ydoc.transact(() => {
            for (const obj of selected as any[]) {
              if (obj?.__yjsId) yObjects.delete(obj.__yjsId);
            }
          }, participantId);
          canvas.discardActiveObject();
          canvas.requestRenderAll();
        }
        return;
      }

      if (mod || e.altKey) return;

      const shortcutMap: Record<string, Parameters<typeof tools.setTool>[0]> = {
        v: 'select',
        p: 'pen',
        r: 'rect',
        o: 'ellipse',
        l: 'line',
        f: 'fill',
        t: 'text',
        e: 'erase',
        z: 'laser',
      };
      const nextTool = shortcutMap[e.key.toLowerCase()];
      if (nextTool) {
        tools.setTool(nextTool);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canEdit, ydoc, localPage, participantId, tools]);

  // ── Export current canvas / annotated slide as PNG ─────────────────────────
  const handleExportPng = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;

    canvas.discardActiveObject();
    canvas.requestRenderAll();

    const dataUrl = canvas.toDataURL({
      format: 'png',
      multiplier: 2,
    });

    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `classsync-${roomCode}-page-${localPage}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [roomCode, localPage]);

  // ── Export annotated deck or scrollable board as multi-page PDF ──────────
  const handleExportPdf = useCallback(async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const { buildPdfFromJpegPages } = await import('@/utils/pdfExporter');
      const pages: { dataUrl: string; widthPx: number; heightPx: number }[] = [];

      if (presentation.isActive && presentation.deckUrl && presentation.totalPages > 0) {
        const { renderPageToDataUrl } = await import('@/utils/pdfRenderer');
        const { StaticCanvas, FabricImage, util } = await import('fabric');

        for (let pageNum = 1; pageNum <= presentation.totalPages; pageNum++) {
          const bgDataUrl = await renderPageToDataUrl(presentation.deckUrl, pageNum, 2.0);
          const bgImg = await FabricImage.fromURL(bgDataUrl);
          const aspect = bgImg.height! / bgImg.width!;
          const virtualW = 1000;
          const virtualH = Math.round(virtualW * aspect);
          const exportScale = 1.5;

          const offscreenEl = document.createElement('canvas');
          const sc = new StaticCanvas(offscreenEl, {
            width: Math.round(virtualW * exportScale),
            height: Math.round(virtualH * exportScale),
            backgroundColor: '#ffffff',
          });
          sc.setZoom(exportScale);

          bgImg.set({
            scaleX: virtualW / bgImg.width!,
            scaleY: virtualH / bgImg.height!,
            left: 0,
            top: 0,
            originX: 'left',
            originY: 'top',
          });
          (sc as any).backgroundImage = bgImg;

          const yObjects = ydoc.getMap<unknown>(`objects-page-${pageNum}`);
          for (const [, data] of yObjects.entries()) {
            try {
              const [obj] = await (util as any).enlivenObjects([data]);
              if (obj) sc.add(obj);
            } catch { /* skip malformed */ }
          }

          sc.renderAll();
          pages.push({
            dataUrl: sc.toDataURL({ format: 'jpeg', quality: 0.92, multiplier: 1 }),
            widthPx: sc.getWidth(),
            heightPx: sc.getHeight(),
          });
          sc.dispose();
        }
      } else {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return;
        canvas.discardActiveObject();
        canvas.requestRenderAll();

        const zoom = canvas.getZoom() || 1;
        const fullW = canvas.getWidth();
        let maxBottomPx = 0;
        for (const obj of canvas.getObjects()) {
          const rect = obj.getBoundingRect();
          const bottomPx = (rect.top + rect.height) * zoom;
          if (bottomPx > maxBottomPx) maxBottomPx = bottomPx;
        }
        const sliceH = Math.max(600, Math.round(fullW * 1.414));
        const usedH = Math.max(sliceH, Math.min(canvas.getHeight(), Math.ceil(maxBottomPx + 120 * zoom)));
        const sliceCount = Math.max(1, Math.ceil(usedH / sliceH));

        const fullDataUrl = canvas.toDataURL({ format: 'png', multiplier: 1 });
        const fullImg = await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = fullDataUrl;
        });

        for (let i = 0; i < sliceCount; i++) {
          const sy = i * sliceH;
          const sh = Math.min(sliceH, Math.max(200, usedH - sy));
          const temp = document.createElement('canvas');
          temp.width = fullW;
          temp.height = sh;
          const ctx = temp.getContext('2d')!;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, fullW, sh);
          ctx.drawImage(fullImg, 0, sy, fullW, sh, 0, 0, fullW, sh);
          pages.push({
            dataUrl: temp.toDataURL('image/jpeg', 0.92),
            widthPx: fullW,
            heightPx: sh,
          });
        }
      }

      if (pages.length === 0) return;
      const pdfBlob = buildPdfFromJpegPages(pages);
      const url = URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `classsync-${roomCode}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err: any) {
      console.error('[Whiteboard] PDF export error:', err);
      alert('Failed to export PDF: ' + (err?.message || 'Unknown error'));
    } finally {
      setExportingPdf(false);
    }
  }, [exportingPdf, presentation.isActive, presentation.deckUrl, presentation.totalPages, roomCode, ydoc]);

  // ── Slide navigation ───────────────────────────────────────────────────────
  const handlePrev = useCallback(() => {
    const next = Math.max(1, localPage - 1);
    setLocalPage(next);
    if (canManage) { presentation.goToPage(next); }
    else           { presentation.setFollowPresenter(false); }
  }, [localPage, canManage, presentation]);

  const handleNext = useCallback(() => {
    const next = Math.min(presentation.totalPages, localPage + 1);
    setLocalPage(next);
    if (canManage) { presentation.goToPage(next); }
    else           { presentation.setFollowPresenter(false); }
  }, [localPage, presentation, canManage]);

  const handleThumbnailSelect = useCallback((page: number) => {
    setLocalPage(page);
    if (canManage) { presentation.goToPage(page); }
    else           { presentation.setFollowPresenter(false); }
  }, [canManage, presentation]);

  const handleCatchUp = useCallback(() => {
    setLocalPage(presentation.currentPage);
    presentation.setFollowPresenter(true);
  }, [presentation]);

  const isPresenter = presentation.presenterId === participantId;

  return (
    // Bug 4: whiteboardRef wraps the ENTIRE whiteboard area — calling
    // requestFullscreen() on this div expands the whole workspace (toolbar +
    // canvas) into fullscreen without changing any permission/canvas state.
    <div ref={whiteboardRef} className="relative flex flex-col flex-1 overflow-hidden gap-0">
      {/* ── Sync status overlay ─────────────────────────────────────────── */}
      <StatusBanner status={status} />

      {/* ── Presentation control bar ────────────────────────────────────── */}
      <PresentationBar
        isActive={presentation.isActive}
        isPresenter={isPresenter}
        canManage={canManage}
        localPage={localPage}
        totalPages={presentation.totalPages}
        fileName={presentation.fileName}
        followPresenter={presentation.followPresenter}
        presenterPage={presentation.currentPage}
        uploading={presentation.uploading}
        thumbsOpen={thumbsOpen}
        onPrev={handlePrev}
        onNext={handleNext}
        onUpload={presentation.startPresentation}
        onEnd={presentation.endPresentation}
        onCatchUp={handleCatchUp}
        onToggleThumbs={() => setThumbsOpen((v) => !v)}
        onFullscreen={presentation.isActive ? handleFullscreenToggle : undefined}
        isFullscreen={isFullscreen}
      />

      {/* ── Canvas area (toolbar + canvas + thumbnail drawer) ───────────── */}
      <div className="relative flex flex-1 gap-3 overflow-hidden p-3 pt-0">
        {/* Toolbar */}
        <div className="flex flex-col justify-start shrink-0 pt-3">
          <Toolbar
            tool={tools.tool}                   setTool={tools.setTool}
            strokeColor={tools.strokeColor}     setStrokeColor={tools.setStrokeColor}
            strokeWidth={tools.strokeWidth}     setStrokeWidth={tools.setStrokeWidth}
            canEdit={canEdit}
            onUndo={() => undoMgrRef.current?.undo()}
            onRedo={() => undoMgrRef.current?.redo()}
            onClearPage={canManage ? handleClearPage : undefined}
            onExportPng={handleExportPng}
            onExportPdf={handleExportPdf}
            exportingPdf={exportingPdf}
          />
        </div>

        {/* Canvas + thumbnail drawer */}
        <div className="relative flex flex-col flex-1 overflow-hidden">
          <WhiteboardCanvas
            ydoc={ydoc}
            awareness={awareness}
            participantId={participantId}
            canEdit={canEdit}
            tools={tools}
            currentPage={localPage}
            deckUrl={presentation.isActive ? presentation.deckUrl : null}
            onCanvasReady={handleCanvasReady}
          />

          {/* Thumbnail drawer — absolute overlay at bottom of canvas area */}
          <ThumbnailDrawer
            open={thumbsOpen && presentation.isActive}
            deckUrl={presentation.deckUrl}
            totalPages={presentation.totalPages}
            currentPage={localPage}
            onPageSelect={handleThumbnailSelect}
          />
        </div>
      </div>

      {/* ── View-only badge ─────────────────────────────────────────────── */}
      {!canEdit && (
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-10
                        bg-slate-800/80 text-white text-xs px-3 py-1
                        rounded-full pointer-events-none">
          View only — ask the host for edit permission
        </div>
      )}
    </div>
  );
}
