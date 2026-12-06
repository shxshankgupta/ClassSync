'use client';

import { useCallback, useEffect, useRef } from 'react';
import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import type { DrawingToolsHandle } from './hooks/useDrawingTools';

interface WhiteboardCanvasProps {
  ydoc:          Y.Doc;
  awareness:     Awareness;
  participantId: string;
  canEdit:       boolean;
  tools:         DrawingToolsHandle;
  currentPage?:  number;
  deckUrl?:      string | null;
  onCanvasReady?: (canvas: import('fabric').Canvas) => void;
}

const VIRTUAL_CANVAS_WIDTH = 1000;
const BLANK_DEFAULT_HEIGHT = 3000;
const BLANK_EXPAND_MARGIN  = 600;
const BLANK_EXPAND_STEP    = 1000;

export function WhiteboardCanvas({
  ydoc,
  awareness,
  participantId,
  canEdit,
  tools,
  currentPage = 1,
  deckUrl,
  onCanvasReady,
}: WhiteboardCanvasProps) {
  const canvasRef            = useRef<HTMLCanvasElement>(null);
  const containerRef         = useRef<HTMLDivElement>(null);
  const cursorLayerRef       = useRef<HTMLDivElement>(null);
  const fabricRef            = useRef<import('fabric').Canvas | null>(null);

  const cleanupPageRef       = useRef<(() => void) | null>(null);
  const cleanupInitRef       = useRef<(() => void) | null>(null);
  const virtualDimensionsRef = useRef<{ w: number; h: number } | null>(null);
  const zoomRef              = useRef<number>(1);

  const canEditRef       = useRef(canEdit);
  const activeToolRef    = useRef(tools.tool);
  const deckUrlRef       = useRef(deckUrl);
  const initializedRef   = useRef(false);
  const currentPageRef   = useRef(currentPage);

  useEffect(() => { canEditRef.current    = canEdit;    }, [canEdit]);
  useEffect(() => { activeToolRef.current = tools.tool; }, [tools.tool]);
  useEffect(() => { deckUrlRef.current    = deckUrl;    }, [deckUrl]);

  const applyCanvasSize = useCallback((cv: import('fabric').Canvas, cont: HTMLDivElement) => {
    const dims = virtualDimensionsRef.current;
    if (!dims) return;
    const containerW = deckUrlRef.current
      ? Math.max(cont.clientWidth - 32, 600)
      : Math.max(cont.clientWidth, 320);
    const zoom     = containerW / dims.w;
    zoomRef.current = zoom;
    const displayW = Math.round(dims.w * zoom);
    const displayH = Math.round(dims.h * zoom);

    cv.setDimensions({ width: displayW, height: displayH });
    cv.setZoom(zoom);
    cv.requestRenderAll();
  }, []);

  const getRequiredBlankHeight = useCallback((cv: import('fabric').Canvas) => {
    let maxBottom = 0;
    for (const obj of cv.getObjects()) {
      const rect = obj.getBoundingRect();
      const bottom = rect.top + rect.height;
      if (bottom > maxBottom) maxBottom = bottom;
    }
    if (maxBottom + BLANK_EXPAND_MARGIN <= BLANK_DEFAULT_HEIGHT) {
      return BLANK_DEFAULT_HEIGHT;
    }
    return Math.ceil((maxBottom + BLANK_EXPAND_MARGIN) / BLANK_EXPAND_STEP) * BLANK_EXPAND_STEP;
  }, []);

  // Page switch
  const switchToPage = useCallback(async (page: number) => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    cleanupPageRef.current?.();
    cleanupPageRef.current = null;

    const objs = canvas.getObjects().slice();
    objs.forEach((o) => canvas.remove(o));
    canvas.requestRenderAll();

    const yObjects = ydoc.getMap<unknown>(`objects-page-${page}`);
    cleanupPageRef.current = tools.bindCanvas(canvas, yObjects, participantId, canEditRef);

    const { util } = await import('fabric');
    const isSelect = activeToolRef.current === 'select';
    const isErase  = activeToolRef.current === 'erase';
    const isFill   = activeToolRef.current === 'fill';

    for (const [key, data] of yObjects.entries()) {
      try {
        const [obj] = await (util as any).enlivenObjects([data]);
        if (obj) {
          (obj as any).__yjsId = key;
          (obj as any).selectable = canEditRef.current && isSelect;
          (obj as any).evented    = canEditRef.current && (isSelect || isErase || isFill);
          canvas.add(obj);
        }
      } catch { /* skip malformed */ }
    }
    canvas.requestRenderAll();
    currentPageRef.current = page;

    if (!deckUrlRef.current && containerRef.current) {
      virtualDimensionsRef.current = {
        w: VIRTUAL_CANVAS_WIDTH,
        h: getRequiredBlankHeight(canvas),
      };
      applyCanvasSize(canvas, containerRef.current);
    }
  }, [ydoc, participantId, tools, getRequiredBlankHeight, applyCanvasSize]);

  // Canvas init & Awareness Laser Pointer Sync
  useEffect(() => {
    let disposed = false;

    async function init() {
      if (!canvasRef.current || !containerRef.current) return;

      const { Canvas } = await import('fabric');
      const container  = containerRef.current!;

      const isSelect = activeToolRef.current === 'select';

      const fabricCanvas = new Canvas(canvasRef.current!, {
        width:           container.clientWidth  || 1200,
        height:          BLANK_DEFAULT_HEIGHT,
        backgroundColor: '#ffffff',
        selection:       canEditRef.current && isSelect,
        isDrawingMode:   false,
      });

      if (!deckUrlRef.current) {
        virtualDimensionsRef.current = {
          w: VIRTUAL_CANVAS_WIDTH,
          h: BLANK_DEFAULT_HEIGHT,
        };
        applyCanvasSize(fabricCanvas, container);
      }

      if (disposed) { fabricCanvas.dispose(); return; }
      fabricRef.current = fabricCanvas;

      const isErase = activeToolRef.current === 'erase';
      const isFill  = activeToolRef.current === 'fill';
      fabricCanvas.forEachObject((o: any) => {
        o.selectable = canEditRef.current && isSelect;
        o.evented    = canEditRef.current && (isSelect || isErase || isFill);
      });

      // Item 1: Laser Pointer Mouse Events (Local → Awareness)
      fabricCanvas.on('mouse:move', (e: any) => {
        if (activeToolRef.current === 'laser' && canEditRef.current) {
          const pointer = fabricCanvas.getPointer(e.e);
          awareness.setLocalStateField('cursor', {
            x:       pointer.x,
            y:       pointer.y,
            isLaser: true,
            page:    currentPageRef.current,
          });
        }
      });

      fabricCanvas.on('mouse:out', () => {
        if (activeToolRef.current === 'laser') {
          awareness.setLocalStateField('cursor', null);
        }
      });

      // Item 1: Awareness Laser Pointer Rendering (Remote → Canvas Overlay)
      const renderAwarenessCursors = () => {
        const layer = cursorLayerRef.current;
        if (!layer) return;

        const states = awareness.getStates();
        const laserElements: string[] = [];

        states.forEach((state: any, clientID: number) => {
          if (clientID === awareness.clientID) return; // Skip local user
          const cursor = state?.cursor;
          if (cursor && cursor.isLaser && cursor.page === currentPageRef.current) {
            const zoom = zoomRef.current || 1;
            const x = Math.round(cursor.x * zoom);
            const y = Math.round(cursor.y * zoom);
            const name = state.name || 'User';

            laserElements.push(`
              <div class="absolute flex items-center gap-1.5 pointer-events-none transition-all duration-75 ease-out z-20"
                   style="transform: translate(${x}px, ${y}px);">
                <div class="h-4 w-4 rounded-full bg-red-500 ring-4 ring-red-400/50 shadow-lg animate-pulse"></div>
                <span class="bg-red-600 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-full shadow-sm whitespace-nowrap">
                  ${name}
                </span>
              </div>
            `);
          }
        });

        layer.innerHTML = laserElements.join('');
      };

      awareness.on('change', renderAwarenessCursors);

      // Responsive ResizeObserver
      const resizeObserver = new ResizeObserver(() => {
        const cv = fabricRef.current;
        const cont = containerRef.current;
        if (!cont || !cv) return;

        if (!virtualDimensionsRef.current && !deckUrlRef.current) {
          virtualDimensionsRef.current = {
            w: VIRTUAL_CANVAS_WIDTH,
            h: getRequiredBlankHeight(cv),
          };
        }

        if (virtualDimensionsRef.current) {
          applyCanvasSize(cv, cont);
        } else {
          zoomRef.current = 1;
          cv.setZoom(1);
          cv.setDimensions({
            width:  cont.clientWidth  || 1200,
            height: cont.clientHeight || 700,
          });
          cv.requestRenderAll();
        }
        renderAwarenessCursors();
      });
      resizeObserver.observe(container);

      const maybeExpandBlankHeight = (e: any) => {
        if (deckUrlRef.current || !e?.target || !containerRef.current) return;
        const currentDims = virtualDimensionsRef.current ?? {
          w: VIRTUAL_CANVAS_WIDTH,
          h: BLANK_DEFAULT_HEIGHT,
        };
        const rect = e.target.getBoundingRect();
        const bottom = rect.top + rect.height;
        if (bottom + BLANK_EXPAND_MARGIN > currentDims.h) {
          const nextH =
            Math.ceil((bottom + BLANK_EXPAND_MARGIN) / BLANK_EXPAND_STEP) * BLANK_EXPAND_STEP;
          virtualDimensionsRef.current = { w: currentDims.w, h: nextH };
          applyCanvasSize(fabricCanvas, containerRef.current);
          renderAwarenessCursors();
        }
      };

      fabricCanvas.on('object:added', maybeExpandBlankHeight);
      fabricCanvas.on('object:modified', maybeExpandBlankHeight);

      initializedRef.current = true;
      await switchToPage(currentPageRef.current);

      onCanvasReady?.(fabricCanvas);

      cleanupInitRef.current = () => {
        awareness.off('change', renderAwarenessCursors);
        fabricCanvas.off('object:added', maybeExpandBlankHeight);
        fabricCanvas.off('object:modified', maybeExpandBlankHeight);
        resizeObserver.disconnect();
      };
    }

    init();

    return () => {
      disposed = true;
      initializedRef.current = false;
      cleanupPageRef.current?.();
      cleanupPageRef.current = null;
      cleanupInitRef.current?.();
      cleanupInitRef.current = null;
      fabricRef.current?.dispose();
      fabricRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ydoc, participantId]);

  // Page switching effect
  useEffect(() => {
    if (!initializedRef.current) return;
    if (currentPage === currentPageRef.current) return;
    switchToPage(currentPage);
  }, [currentPage, switchToPage]);

  // Clear laser pointer when tool changes away from laser
  useEffect(() => {
    if (tools.tool !== 'laser') {
      awareness.setLocalStateField('cursor', null);
    }
  }, [tools.tool, awareness]);

  // PDF background rendering
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    if (!deckUrl) {
      (canvas as any).backgroundImage = null;
      canvas.backgroundColor = '#ffffff';
      virtualDimensionsRef.current = {
        w: VIRTUAL_CANVAS_WIDTH,
        h: getRequiredBlankHeight(canvas),
      };
      if (containerRef.current) {
        applyCanvasSize(canvas, containerRef.current);
      } else {
        canvas.requestRenderAll();
      }
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const { renderPageToDataUrl } = await import('@/utils/pdfRenderer');
        const { FabricImage }         = await import('fabric');

        const dataUrl = await renderPageToDataUrl(deckUrl, currentPage, 2.0);
        if (cancelled) return;

        const bgImg = await FabricImage.fromURL(dataUrl);
        if (cancelled || !fabricRef.current || !containerRef.current) return;

        const cv        = fabricRef.current;
        const container = containerRef.current;

        const aspect   = bgImg.height! / bgImg.width!;
        const virtualW = VIRTUAL_CANVAS_WIDTH;
        const virtualH = Math.round(VIRTUAL_CANVAS_WIDTH * aspect);
        virtualDimensionsRef.current = { w: virtualW, h: virtualH };

        const scaleX = virtualW / bgImg.width!;
        const scaleY = virtualH / bgImg.height!;

        bgImg.set({
          scaleX,
          scaleY,
          left:       0,
          top:        0,
          originX:    'left',
          originY:    'top',
          selectable: false,
          evented:    false,
        });

        (cv as any).backgroundImage = bgImg;

        const containerW = Math.max(container.clientWidth - 32, 600);
        const zoom       = containerW / virtualW;
        zoomRef.current  = zoom;
        const displayW   = Math.round(virtualW * zoom);
        const displayH   = Math.round(virtualH * zoom);

        cv.setDimensions({ width: displayW, height: displayH });
        cv.setZoom(zoom);
        cv.requestRenderAll();
      } catch (err: any) {
        if (!cancelled) console.error('[WhiteboardCanvas] PDF render error:', err.message);
      }
    })();

    return () => { cancelled = true; };
  }, [deckUrl, currentPage, getRequiredBlankHeight, applyCanvasSize]);

  // canEdit / tool mode sync
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const isSelect = tools.tool === 'select';
    const isErase  = tools.tool === 'erase';
    const isFill   = tools.tool === 'fill';

    if (!canEdit) {
      const active = canvas.getActiveObject() as any;
      if (active?.isEditing && typeof active.exitEditing === 'function') {
        active.exitEditing();
      }
      canvas.discardActiveObject();
      awareness.setLocalStateField('cursor', null);
    }

    canvas.selection = canEdit && isSelect;
    canvas.forEachObject((obj: any) => {
      obj.selectable = canEdit && isSelect;
      obj.evented    = canEdit && (isSelect || isErase || isFill);
    });
    canvas.requestRenderAll();
  }, [canEdit, tools.tool, awareness]);

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 rounded-b-2xl shadow-inner ${
        deckUrl ? 'overflow-y-auto p-4 bg-slate-100 text-center' : 'overflow-y-auto overflow-x-hidden bg-white'
      }`}
    >
      <div className={deckUrl ? 'inline-block text-left shadow-md rounded-lg bg-white my-2 relative' : 'relative w-full'}>
        {/* Remote Laser Pointer Cursors Overlay */}
        <div ref={cursorLayerRef} className="absolute inset-0 overflow-hidden pointer-events-none z-20" />
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
