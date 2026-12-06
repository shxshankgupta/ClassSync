/**
 * useDrawingTools.ts
 *
 * Manages active drawing tool and pointer event handlers.
 * Includes:
 *  - Shape Fill tool (`fill`) with closed-loop detection for hand-drawn figures.
 *  - Double-click to edit existing text boxes (`IText`).
 */

'use client';

import { useCallback, useRef, useState } from 'react';
import type { Canvas as FabricCanvas } from 'fabric';
import type * as Y from 'yjs';
import { getStroke } from 'perfect-freehand';

// ─── Types ────────────────────────────────────────────────────────────────────

export type Tool =
  | 'select'
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'fill'
  | 'text'
  | 'erase'
  | 'laser';

export interface DrawingToolsHandle {
  tool:           Tool;
  setTool:        (t: Tool) => void;
  strokeColor:    string;
  setStrokeColor: (c: string) => void;
  strokeWidth:    number;
  setStrokeWidth: (w: number) => void;
  bindCanvas: (
    canvas:        FabricCanvas,
    yObjects:      Y.Map<unknown>,
    participantId: string,
    canEditRef:    React.MutableRefObject<boolean>,
  ) => () => void;
}

function getSvgPathFromStroke(stroke: number[][]): string {
  if (!stroke.length) return '';
  const d: (string | number)[] = ['M', stroke[0][0], stroke[0][1], 'Q'];
  for (let i = 0; i < stroke.length; i++) {
    const [x0, y0] = stroke[i];
    const [x1, y1] = stroke[(i + 1) % stroke.length];
    d.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  d.push('Z');
  return d.join(' ');
}

/**
 * Checks whether a hand-drawn path target forms a closed loop
 * by comparing its start and end trajectory coordinates against bounding size.
 */
function checkClosedLoop(target: any): { isClosed: boolean; points: number[][] } {
  let points: number[][] = [];

  if (Array.isArray(target.__rawPoints) && target.__rawPoints.length >= 3) {
    points = target.__rawPoints.map((pt: any) => [pt[0], pt[1]]);
  } else if (Array.isArray(target.path)) {
    for (const cmd of target.path) {
      if (cmd[0] === 'M' || cmd[0] === 'L') {
        points.push([cmd[1], cmd[2]]);
      } else if (cmd[0] === 'Q') {
        points.push([cmd[3], cmd[4]]);
      } else if (cmd[0] === 'C') {
        points.push([cmd[5], cmd[6]]);
      }
    }
  }

  if (points.length < 4) return { isClosed: false, points: [] };

  const start = points[0];
  const end   = points[points.length - 1];

  const dx   = end[0] - start[0];
  const dy   = end[1] - start[1];
  const dist = Math.hypot(dx, dy);

  const width  = target.width ?? 100;
  const height = target.height ?? 100;
  const diag   = Math.hypot(width, height);

  const threshold = Math.max(45, diag * 0.35);
  const isClosed  = dist <= threshold;

  return { isClosed, points };
}

export function useDrawingTools(): DrawingToolsHandle {
  const [tool, setToolState]          = useState<Tool>('select');
  const [strokeColor, setStrokeColor] = useState('#1e293b');
  const [strokeWidth, setStrokeWidth] = useState(4);

  const toolRef         = useRef<Tool>('select');
  const colorRef        = useRef('#1e293b');
  const widthRef        = useRef(4);
  const isDrawingRef    = useRef(false);
  const startPointRef   = useRef<{ x: number; y: number } | null>(null);
  const previewObjRef   = useRef<any>(null);
  const penPointsRef    = useRef<number[][]>([]);
  const penPreviewIdRef = useRef<string | null>(null);
  const isRemoteApply   = useRef(false);

  const setTool = useCallback((t: Tool) => { toolRef.current = t; setToolState(t); }, []);
  const setColor = useCallback((c: string) => { colorRef.current = c; setStrokeColor(c); }, []);
  const setWidth = useCallback((w: number) => { widthRef.current = w; setStrokeWidth(w); }, []);

  const bindCanvas = useCallback(
    (
      canvas:        FabricCanvas,
      yObjects:      Y.Map<unknown>,
      participantId: string,
      canEditRef:    React.MutableRefObject<boolean>,
    ): (() => void) => {

      let FabricPath:    any = null;
      let FabricRect:    any = null;
      let FabricEllipse: any = null;
      let FabricLine:    any = null;
      let FabricIText:   any = null;
      let fabricUtil:    any = null;

      import('fabric').then((fab) => {
        FabricPath    = fab.Path;
        FabricRect    = fab.Rect;
        FabricEllipse = fab.Ellipse;
        FabricLine    = fab.Line;
        FabricIText   = fab.IText;
        fabricUtil    = fab.util;
      });

      // Helper to apply strict tool-based permissions to Fabric objects
      const applyObjectPermissions = (obj: any) => {
        const canEdit  = canEditRef.current;
        const isSelect = toolRef.current === 'select';
        const isErase  = toolRef.current === 'erase';
        const isFill   = toolRef.current === 'fill';

        obj.selectable = canEdit && isSelect;
        obj.evented    = canEdit && (isSelect || isErase || isFill);
      };

      // Yjs → Fabric (remote changes)
      const yjsObserver = (event: Y.YMapEvent<unknown>) => {
        const changeEntries = Array.from(event.changes.keys.entries());
        if (changeEntries.length === 0) return;

        (async () => {
          try {
            const util = fabricUtil ?? (await import('fabric')).util;
            isRemoteApply.current = true;
            try {
              for (const [key, change] of changeEntries) {
                if (change.action === 'delete') {
                  const obj = canvas.getObjects().find((o: any) => o.__yjsId === key);
                  if (obj) { canvas.remove(obj); canvas.requestRenderAll(); }
                  continue;
                }
                const data: any = yObjects.get(key);
                if (!data) continue;

                const existing = canvas.getObjects().find((o: any) => o.__yjsId === key);
                if (existing) canvas.remove(existing);

                const [fabricObj] = await (util as any).enlivenObjects([data]);
                if (!fabricObj) continue;
                (fabricObj as any).__yjsId = key;
                if (data.__rawPoints) (fabricObj as any).__rawPoints = data.__rawPoints;

                applyObjectPermissions(fabricObj);

                canvas.add(fabricObj);
                canvas.requestRenderAll();
              }
            } finally {
              isRemoteApply.current = false;
            }
          } catch (err: any) {
            isRemoteApply.current = false;
            console.error('[useDrawingTools] yjsObserver error:', err?.message ?? err);
          }
        })();
      };

      yObjects.observe(yjsObserver);

      // Fabric → Yjs (local changes)
      const commitToYjs = (fabricObj: any, id?: string) => {
        if (isRemoteApply.current) return;
        const yjsId = id ?? fabricObj.__yjsId ?? crypto.randomUUID();
        fabricObj.__yjsId = yjsId;
        const json = fabricObj.toObject(['__yjsId', '__rawPoints']);
        if (fabricObj.__rawPoints) json.__rawPoints = fabricObj.__rawPoints;
        yObjects.doc!.transact(() => { yObjects.set(yjsId, json); }, participantId);
      };

      const removeFromYjs = (fabricObj: any) => {
        if (isRemoteApply.current) return;
        const yjsId = (fabricObj as any).__yjsId;
        if (!yjsId) return;
        yObjects.doc!.transact(() => { yObjects.delete(yjsId); }, participantId);
      };

      canvas.on('object:modified', (e: any) => commitToYjs(e.target));

      // Double-click to edit existing text boxes
      const onDoubleClick = (e: any) => {
        if (!canEditRef.current) return;
        const target = e.target;
        if (target && (target.type === 'i-text' || target.type === 'text') && canEditRef.current) {
          canvas.setActiveObject(target);
          if (typeof target.enterEditing === 'function') {
            target.enterEditing();
            target.selectAll();
            canvas.requestRenderAll();

            target.off('editing:exited');
            target.on('editing:exited', () => {
              const val = (target.text ?? '').trim();
              if (val) {
                commitToYjs(target);
              } else {
                removeFromYjs(target);
                canvas.remove(target);
              }
              canvas.requestRenderAll();
            });
          }
        }
      };

      // Pointer event handlers
      const onMouseDown = (e: any) => {
        if (!canEditRef.current) return;
        const t = toolRef.current;
        if (t === 'laser') return;
        const pointer = canvas.getPointer(e.e);
        isDrawingRef.current  = true;
        startPointRef.current = { x: pointer.x, y: pointer.y };

        // Shape Fill Tool: Vector shapes OR Hand-Drawn Closed Loops
        if (t === 'fill') {
          const target = canvas.findTarget(e.e);
          if (target) {
            const type = target.type;

            // Case A: Standard vector shapes (Rectangle, Ellipse, Polygon)
            if (type === 'rect' || type === 'ellipse' || type === 'polygon') {
              target.set('fill', colorRef.current);
              commitToYjs(target);
              canvas.requestRenderAll();
              isDrawingRef.current = false;
              return;
            }

            // Case B: Hand-drawn path (Pen stroke / Loop)
            if (type === 'path') {
              const { isClosed, points } = checkClosedLoop(target);

              if (isClosed && points.length >= 3 && FabricPath) {
                // Build closed SVG path string: M x0 y0 L x1 y1 ... Z
                const d: string[] = [`M ${points[0][0]} ${points[0][1]}`];
                for (let i = 1; i < points.length; i++) {
                  d.push(`L ${points[i][0]} ${points[i][1]}`);
                }
                d.push('Z');
                const fillPathData = d.join(' ');

                const fillObj = new FabricPath(fillPathData, {
                  fill:        colorRef.current,
                  stroke:      null,
                  strokeWidth: 0,
                  selectable:  false,
                  evented:     false,
                });

                const fillId = crypto.randomUUID();
                (fillObj as any).__yjsId = fillId;

                const targetIndex = canvas.getObjects().indexOf(target);
                if (targetIndex >= 0) {
                  canvas.insertAt(targetIndex, fillObj);
                } else {
                  canvas.add(fillObj);
                }

                applyObjectPermissions(fillObj);
                commitToYjs(fillObj, fillId);
                canvas.requestRenderAll();
              } else {
                console.log('[Fill] Path is open — fill operation safely ignored.');
              }
            }
          }
          isDrawingRef.current = false;
          return;
        }

        if (t === 'pen') {
          penPointsRef.current    = [[pointer.x, pointer.y, (e.e as PointerEvent).pressure ?? 0.5]];
          penPreviewIdRef.current = crypto.randomUUID();
          return;
        }

        if (t === 'text') {
          if (!FabricIText) return;
          const PLACEHOLDER = 'Type here…';
          const text = new FabricIText(PLACEHOLDER, {
            left:       pointer.x,
            top:        pointer.y,
            fontSize:   18,
            fill:       colorRef.current,
            fontFamily: 'Inter, sans-serif',
          });
          (text as any).__yjsId = crypto.randomUUID();
          applyObjectPermissions(text);

          canvas.add(text);
          canvas.setActiveObject(text);
          text.enterEditing();
          text.selectAll();
          canvas.requestRenderAll();

          text.on('editing:exited', () => {
            const value = (text.text ?? '').trim();
            if (value && value !== PLACEHOLDER) {
              commitToYjs(text);
            } else {
              canvas.remove(text);
              canvas.requestRenderAll();
            }
          });
          isDrawingRef.current = false;
          return;
        }

        if (t === 'erase') {
          const target = canvas.findTarget(e.e);
          if (target) {
            removeFromYjs(target);
            canvas.remove(target);
            canvas.requestRenderAll();
          }
        }
      };

      const onMouseMove = (e: any) => {
        if (!canEditRef.current) {
          isDrawingRef.current = false;
          startPointRef.current = null;
          return;
        }
        if (toolRef.current === 'laser') return;
        if (!isDrawingRef.current || !startPointRef.current) return;
        const t       = toolRef.current;
        const pointer = canvas.getPointer(e.e);
        const { x: sx, y: sy } = startPointRef.current;

        if (t === 'erase') {
          const target = canvas.findTarget(e.e);
          if (target) {
            removeFromYjs(target);
            canvas.remove(target);
            canvas.requestRenderAll();
          }
          return;
        }

        if (t === 'pen') {
          penPointsRef.current.push([pointer.x, pointer.y, (e.e as PointerEvent).pressure ?? 0.5]);
          const stroke   = getStroke(penPointsRef.current, {
            size:       widthRef.current * 2,
            thinning:   0.5,
            smoothing:  0.6,
            streamline: 0.6,
          });
          const pathData = getSvgPathFromStroke(stroke);
          if (!pathData || !FabricPath) return;

          const prev = canvas.getObjects().find((o: any) => o.__yjsId === penPreviewIdRef.current);
          if (prev) canvas.remove(prev);

          const path = new FabricPath(pathData, {
            fill:        colorRef.current,
            stroke:      null,
            strokeWidth: 0,
            selectable:  false,
            evented:     false,
          });
          (path as any).__yjsId     = penPreviewIdRef.current;
          (path as any).__rawPoints = [...penPointsRef.current];

          canvas.add(path);
          canvas.requestRenderAll();
          return;
        }

        if (previewObjRef.current) { canvas.remove(previewObjRef.current); previewObjRef.current = null; }
        const w = pointer.x - sx;
        const h = pointer.y - sy;

        if (t === 'rect' && FabricRect) {
          const r = new FabricRect({
            left: Math.min(sx, pointer.x), top: Math.min(sy, pointer.y),
            width: Math.abs(w), height: Math.abs(h),
            fill: 'transparent', stroke: colorRef.current,
            strokeWidth: widthRef.current, selectable: false, evented: false,
          });
          previewObjRef.current = r; canvas.add(r);
        } else if (t === 'ellipse' && FabricEllipse) {
          const el = new FabricEllipse({
            left: Math.min(sx, pointer.x), top: Math.min(sy, pointer.y),
            rx: Math.abs(w) / 2, ry: Math.abs(h) / 2,
            fill: 'transparent', stroke: colorRef.current,
            strokeWidth: widthRef.current, selectable: false, evented: false,
          });
          previewObjRef.current = el; canvas.add(el);
        } else if (t === 'line' && FabricLine) {
          const l = new FabricLine([sx, sy, pointer.x, pointer.y], {
            stroke: colorRef.current, strokeWidth: widthRef.current, selectable: false, evented: false,
          });
          previewObjRef.current = l; canvas.add(l);
        }
        canvas.requestRenderAll();
      };

      const onMouseUp = () => {
        if (!canEditRef.current) {
          isDrawingRef.current = false;
          startPointRef.current = null;
          if (previewObjRef.current) {
            canvas.remove(previewObjRef.current);
            previewObjRef.current = null;
          }
          penPointsRef.current = [];
          penPreviewIdRef.current = null;
          canvas.requestRenderAll();
          return;
        }
        if (toolRef.current === 'laser') return;
        if (!isDrawingRef.current) return;
        isDrawingRef.current = false;
        const t = toolRef.current;

        if (t === 'pen' && penPreviewIdRef.current) {
          const finalObj = canvas.getObjects().find((o: any) => o.__yjsId === penPreviewIdRef.current);
          if (finalObj) {
            (finalObj as any).__rawPoints = [...penPointsRef.current];
            applyObjectPermissions(finalObj);
            commitToYjs(finalObj, penPreviewIdRef.current!);
          }
          penPointsRef.current    = [];
          penPreviewIdRef.current = null;
        } else if (previewObjRef.current) {
          const obj = previewObjRef.current;
          applyObjectPermissions(obj);
          commitToYjs(obj);
          previewObjRef.current = null;
        }

        startPointRef.current = null;
        canvas.requestRenderAll();
      };

      canvas.on('mouse:down',     onMouseDown);
      canvas.on('mouse:move',     onMouseMove);
      canvas.on('mouse:up',       onMouseUp);
      canvas.on('mouse:dblclick', onDoubleClick);

      return () => {
        yObjects.unobserve(yjsObserver);
        canvas.off('mouse:down',     onMouseDown);
        canvas.off('mouse:move',     onMouseMove);
        canvas.off('mouse:up',       onMouseUp);
        canvas.off('mouse:dblclick', onDoubleClick);
        canvas.off('object:modified');
      };
    },
    []
  );

  return {
    tool,        setTool,
    strokeColor, setStrokeColor: setColor,
    strokeWidth, setStrokeWidth: setWidth,
    bindCanvas,
  };
}
