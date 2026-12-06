'use client';

/**
 * usePresentation.ts
 *
 * Manages the shared presentation state in Yjs and exposes actions for:
 *  - Starting a presentation (upload PDF → Supabase Storage → set Yjs state)
 *  - Navigating slides (presenter only)
 *  - Ending the presentation
 *  - "Follow presenter" toggle for participants
 *
 * Shared state is stored in ydoc.getMap('presentation'):
 *   isActive    : boolean
 *   deckUrl     : string  (Supabase Storage public URL)
 *   fileName    : string
 *   totalPages  : number
 *   currentPage : number  (presenter drives this)
 *   presenterId : string  (participantId of current presenter)
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { createClient } from '@/utils/supabase/client';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PresentationState {
  isActive:    boolean;
  deckUrl:     string | null;
  fileName:    string | null;
  totalPages:  number;
  currentPage: number;  // authoritative page driven by presenter
  presenterId: string | null;
}

export interface PresentationHandle extends PresentationState {
  /** Whether this client is tracking the presenter's current page */
  followPresenter:    boolean;
  /** True while a PDF is being uploaded to Supabase */
  uploading:          boolean;
  setFollowPresenter: (v: boolean) => void;
  /** Host/co-host: upload and start presenting a PDF */
  startPresentation:  (file: File) => Promise<void>;
  /** Presenter: navigate to a specific 1-indexed page */
  goToPage:           (page: number) => void;
  /** Presenter: end presentation and clear state */
  endPresentation:    () => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function readState(map: Y.Map<unknown>): PresentationState {
  return {
    isActive:    (map.get('isActive')    as boolean | undefined) ?? false,
    deckUrl:     (map.get('deckUrl')     as string  | undefined) ?? null,
    fileName:    (map.get('fileName')    as string  | undefined) ?? null,
    totalPages:  (map.get('totalPages')  as number  | undefined) ?? 0,
    currentPage: (map.get('currentPage') as number  | undefined) ?? 1,
    presenterId: (map.get('presenterId') as string  | undefined) ?? null,
  };
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function usePresentation(
  ydoc:          Y.Doc,
  participantId: string,
  roomId:        string,
  /** true for host or co-host — allowed to upload and drive slides */
  canManage:     boolean,
): PresentationHandle {
  const supabase  = createClient();
  const yMapRef   = useRef<Y.Map<unknown>>(ydoc.getMap('presentation'));

  const [state,     setState]     = useState<PresentationState>(() => readState(yMapRef.current));
  const [following, setFollowing] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Sync local React state whenever the Yjs map changes
  useEffect(() => {
    const map      = yMapRef.current;
    const observer = () => setState(readState(map));
    map.observe(observer);
    // Hydrate immediately in case map was already populated before mount
    observer();
    return () => map.unobserve(observer);
  }, []);

  // ── Actions ───────────────────────────────────────────────────────────────

  const goToPage = useCallback((page: number) => {
    if (!canManage) return;
    yMapRef.current.doc!.transact(() => {
      yMapRef.current.set('currentPage', page);
    });
  }, [canManage]);

  const startPresentation = useCallback(async (file: File) => {
    if (!canManage) return;
    setUploading(true);
    try {
      // 1. Upload to Supabase Storage (bucket must be public: see setup notes)
      const filePath = `${roomId}/${Date.now()}-${file.name}`;
      const { error: uploadErr } = await supabase.storage
        .from('presentations')
        .upload(filePath, file, { contentType: 'application/pdf', upsert: false });
      if (uploadErr) throw new Error(`Upload failed: ${uploadErr.message}`);

      const { data: urlData } = supabase.storage
        .from('presentations')
        .getPublicUrl(filePath);
      const publicUrl = urlData.publicUrl;

      // 2. Count pages (loads the PDF client-side via PDF.js)
      const { getTotalPages } = await import('@/utils/pdfRenderer');
      const totalPages = await getTotalPages(publicUrl);

      // 3. Write to shared Yjs map — all peers receive this via WebSocket relay
      yMapRef.current.doc!.transact(() => {
        yMapRef.current.set('isActive',    true);
        yMapRef.current.set('deckUrl',     publicUrl);
        yMapRef.current.set('fileName',    file.name);
        yMapRef.current.set('totalPages',  totalPages);
        yMapRef.current.set('currentPage', 1);
        yMapRef.current.set('presenterId', participantId);
      });
    } catch (err: any) {
      console.error('[usePresentation] startPresentation error:', err.message);
      alert('Failed to start presentation: ' + err.message);
    } finally {
      setUploading(false);
    }
  }, [canManage, participantId, roomId, supabase]);

  const endPresentation = useCallback(() => {
    if (!canManage) return;
    // Clear the PDF cache on the local client
    import('@/utils/pdfRenderer').then(({ clearPdfCache }) => clearPdfCache());

    yMapRef.current.doc!.transact(() => {
      yMapRef.current.set('isActive',    false);
      yMapRef.current.set('deckUrl',     null);
      yMapRef.current.set('fileName',    null);
      yMapRef.current.set('totalPages',  0);
      yMapRef.current.set('currentPage', 1);
      yMapRef.current.set('presenterId', null);
    });
  }, [canManage]);

  return {
    ...state,
    followPresenter:    following,
    uploading,
    setFollowPresenter: setFollowing,
    startPresentation,
    goToPage,
    endPresentation,
  };
}
