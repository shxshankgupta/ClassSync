/**
 * useYjsSync.ts
 *
 * Manages the entire Yjs ↔ WebSocket relay lifecycle for the whiteboard:
 *   1. Fetches a short-lived JWT from /api/ws-token
 *   2. Opens a WebSocket to the relay and runs the 2-step sync handshake
 *   3. Exposes the shared Y.Doc and Awareness object to the canvas
 *   4. Reconnects automatically on disconnect (exponential backoff)
 *   5. Reconnects on canEdit state changes so fresh ws-token claims are applied
 */

'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

// ─── Constants ────────────────────────────────────────────────────────────────

const MSG_SYNC      = 0;
const MSG_AWARENESS = 1;
const SYNC_STEP_1   = 0;
const SYNC_STEP_2   = 1;
const SYNC_UPDATE   = 2;

const BASE_RECONNECT_MS = 500;
const MAX_RECONNECT_MS  = 16_000;

// ─── Types ────────────────────────────────────────────────────────────────────

export type SyncStatus = 'connecting' | 'syncing' | 'connected' | 'reconnecting' | 'error';

export interface YjsSyncHandle {
  ydoc:      Y.Doc;
  awareness: Awareness;
  status:    SyncStatus;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useYjsSync(
  roomCode: string,
  roomId: string,
  participantId: string,
  canEdit: boolean,
  displayName: string,
  cursorColor: string
): YjsSyncHandle {
  // Stable Y.Doc + Awareness for the lifetime of the component
  const ydocRef      = useRef<Y.Doc>(new Y.Doc());
  const awarenessRef = useRef<Awareness>(new Awareness(ydocRef.current));
  const wsRef             = useRef<WebSocket | null>(null);
  const attemptRef        = useRef(0);
  const unmountedRef      = useRef(false);
  const connectionGenRef  = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [status, setStatus] = useState<SyncStatus>('connecting');

  // ── Outbound update listener ───────────────────────────────────────────────
  const setupDocListener = useCallback((ws: WebSocket) => {
    const handler = (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote' || !ws || ws.readyState !== WebSocket.OPEN) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      encoding.writeVarUint(enc, SYNC_UPDATE);
      encoding.writeVarUint8Array(enc, update);
      ws.send(encoding.toUint8Array(enc));
    };
    ydocRef.current.on('update', handler);
    return () => ydocRef.current.off('update', handler);
  }, []);

  // ── Awareness outbound ────────────────────────────────────────────────────
  const setupAwarenessListener = useCallback((ws: WebSocket) => {
    const { encodeAwarenessUpdate } = require('y-protocols/awareness');
    const handler = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const changedClients = [...added, ...updated, ...removed];
      const update = encodeAwarenessUpdate(awarenessRef.current, changedClients);
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, update);
      ws.send(encoding.toUint8Array(enc));
    };
    awarenessRef.current.on('change', handler);
    return () => awarenessRef.current.off('change', handler);
  }, []);

  // ── Connect / reconnect ───────────────────────────────────────────────────
  const connect = useCallback(async (gen: number) => {
    if (unmountedRef.current || connectionGenRef.current !== gen || !roomCode || !roomId) return;

    setStatus(attemptRef.current === 0 ? 'connecting' : 'reconnecting');

    // Fetch a fresh JWT carrying current canEdit claim
    let token: string;
    try {
      const res = await fetch(`/api/ws-token?roomId=${roomId}`);
      if (unmountedRef.current || connectionGenRef.current !== gen) return;
      if (!res.ok) throw new Error(`Token fetch failed: ${res.status}`);
      ({ token } = await res.json());
      if (unmountedRef.current || connectionGenRef.current !== gen) return;
    } catch (err: any) {
      if (unmountedRef.current || connectionGenRef.current !== gen) return;
      console.error('[useYjsSync] Token fetch error:', err.message);
      setStatus('error');
      return;
    }

    const relayUrl = process.env.NEXT_PUBLIC_WS_RELAY_URL ?? 'ws://localhost:4000';
    const ws = new WebSocket(`${relayUrl}?token=${encodeURIComponent(token)}&room=${roomCode}`);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    const cleanupDocListener      = setupDocListener(ws);
    const cleanupAwarenessListener = setupAwarenessListener(ws);

    ws.onopen = () => {
      if (unmountedRef.current || connectionGenRef.current !== gen || wsRef.current !== ws) {
        ws.close(1000, 'stale connection');
        return;
      }
      console.log('[useYjsSync] WebSocket open');
      setStatus('syncing');
      attemptRef.current = 0;

      // Send SyncStep1
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      encoding.writeVarUint(enc, SYNC_STEP_1);
      encoding.writeVarUint8Array(enc, Y.encodeStateVector(ydocRef.current));
      ws.send(encoding.toUint8Array(enc));

      // Awareness
      awarenessRef.current.setLocalState({
        name:   displayName,
        color:  cursorColor,
        cursor: null,
      });
    };

    ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      const data = new Uint8Array(event.data);
      const dec  = decoding.createDecoder(data);
      const msgType = decoding.readVarUint(dec);

      if (msgType === MSG_SYNC) {
        const subType = decoding.readVarUint(dec);

        if (subType === SYNC_STEP_1) {
          const serverStateVector = decoding.readVarUint8Array(dec);
          const update = Y.encodeStateAsUpdate(ydocRef.current, serverStateVector);
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, MSG_SYNC);
          encoding.writeVarUint(enc, SYNC_STEP_2);
          encoding.writeVarUint8Array(enc, update);
          ws.send(encoding.toUint8Array(enc));

        } else if (subType === SYNC_STEP_2 || subType === SYNC_UPDATE) {
          const update = decoding.readVarUint8Array(dec);
          Y.applyUpdate(ydocRef.current, update, 'remote');
          if (subType === SYNC_STEP_2) setStatus('connected');
        }

      } else if (msgType === MSG_AWARENESS) {
        const { applyAwarenessUpdate } = require('y-protocols/awareness');
        const awarenessUpdate = decoding.readVarUint8Array(dec);
        applyAwarenessUpdate(awarenessRef.current, awarenessUpdate, 'remote');
      }
    };

    ws.onclose = (event) => {
      cleanupDocListener();
      cleanupAwarenessListener();
      awarenessRef.current.setLocalState(null);

      if (
        unmountedRef.current ||
        connectionGenRef.current !== gen ||
        wsRef.current !== ws ||
        event.code === 1000
      ) return;

      const delay = Math.min(BASE_RECONNECT_MS * 2 ** attemptRef.current, MAX_RECONNECT_MS);
      attemptRef.current++;
      console.log(`[useYjsSync] Disconnected (code=${event.code}). Reconnecting in ${delay}ms`);
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        connect(gen);
      }, delay);
    };

    ws.onerror = (err) => {
      console.error('[useYjsSync] WebSocket error:', err);
    };
  }, [roomCode, roomId, displayName, cursorColor, setupDocListener, setupAwarenessListener]);

  // Include canEdit in dependency array so WebSocket reconnects
  // with a fresh JWT whenever canEdit permission changes (e.g. participant promoted to co_host)
  useEffect(() => {
    unmountedRef.current = false;
    attemptRef.current = 0;
    const gen = ++connectionGenRef.current;
    connect(gen);

    return () => {
      unmountedRef.current = true;
      connectionGenRef.current += 1;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      awarenessRef.current.setLocalState(null);
      if (wsRef.current) {
        const socket = wsRef.current;
        wsRef.current = null;
        socket.close(1000, 'reconnect or unmount');
      }
    };
  }, [roomCode, roomId, canEdit, connect]);

  // Destroy Y.Doc only on unmount
  useEffect(() => {
    return () => {
      ydocRef.current.destroy();
    };
  }, []);

  return {
    ydoc:      ydocRef.current,
    awareness: awarenessRef.current,
    status,
  };
}
