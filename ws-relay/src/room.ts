import * as Y from 'yjs';
import { Awareness, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { WebSocket } from 'ws';
import { loadSnapshot, scheduleSnapshot } from './snapshot';
import { saveSnapshot } from './snapshot';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ClientMeta {
  userId: string;
  roomId: string;
  participantId: string;
  canEdit: boolean;
}

export interface RoomState {
  code: string;
  roomId: string;
  isBreakout: boolean;
  doc: Y.Doc;
  awareness: Awareness;
  clients: Map<WebSocket, ClientMeta>;
  /** Maps WebSocket → Yjs awarenessClientID so we can clean up on disconnect */
  clientIds: Map<WebSocket, number>;
  snapshotTimer: ReturnType<typeof setInterval> | null;
  teardownTimer: ReturnType<typeof setTimeout> | null;
}

// ─── Room registry ────────────────────────────────────────────────────────────

const rooms = new Map<string, RoomState>();

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Returns the existing room or creates a new one, loading its persisted
 * Yjs snapshot from Supabase if this is the first client to connect.
 */
export async function getOrCreateRoom(code: string, roomId: string): Promise<RoomState> {
  const existing = rooms.get(code);
  if (existing) {
    // Cancel any pending teardown (another client reconnected in time)
    if (existing.teardownTimer !== null) {
      clearTimeout(existing.teardownTimer);
      existing.teardownTimer = null;
    }
    return existing;
  }

  // Breakout rooms use synthetic codes (${parentCode}-b-${shortId}) that share
  // the parent's DB roomId for auth, so they must not read/overwrite main snapshots.
  const isBreakout = /-b-[0-9a-f]{8}$/i.test(code);

  // New room — create Y.Doc and load snapshot (main rooms only)
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);

  const snapshot = isBreakout ? null : await loadSnapshot(roomId);
  if (snapshot) {
    Y.applyUpdate(doc, snapshot, 'snapshot-load');
    console.log(`[room] Loaded snapshot for room ${code} (${snapshot.length} bytes)`);
  }

  const room: RoomState = {
    code,
    roomId,
    isBreakout,
    doc,
    awareness,
    clients: new Map(),
    clientIds: new Map(),
    snapshotTimer: isBreakout ? null : scheduleSnapshot(roomId, doc),
    teardownTimer: null,
  };

  rooms.set(code, room);
  console.log(`[room] Created room ${code} (total rooms: ${rooms.size})`);
  return room;
}

/**
 * Registers a new WebSocket client in the room.
 * The client's awareness clientID is looked up lazily when they send
 * their first awareness update.
 */
export function addClient(room: RoomState, ws: WebSocket, meta: ClientMeta): void {
  room.clients.set(ws, meta);
  console.log(`[room] ${room.code}: +client (${room.clients.size} total)`);
}

/**
 * Removes a WebSocket client from the room.
 * Cleans up their awareness state so other clients see them disappear.
 * Schedules room teardown if no clients remain (30 s grace period).
 */
export function removeClient(room: RoomState, ws: WebSocket): void {
  room.clients.delete(ws);

  // Remove awareness state for this client
  const awarenessId = room.clientIds.get(ws);
  if (awarenessId !== undefined) {
    removeAwarenessStates(room.awareness, [awarenessId], 'disconnect');
    room.clientIds.delete(ws);
  }

  console.log(`[room] ${room.code}: -client (${room.clients.size} remaining)`);

  // Schedule teardown if nobody is left (grace period lets brief reconnects reuse state)
  if (room.clients.size === 0) {
    room.teardownTimer = setTimeout(() => teardownRoom(room), 30_000);
  }
}

/**
 * Broadcasts a binary message to all connected clients except the optional
 * `except` socket (typically the sender).
 */
export function broadcast(room: RoomState, msg: Uint8Array, except?: WebSocket): void {
  for (const [client] of room.clients) {
    if (client !== except && client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

// ─── Private ──────────────────────────────────────────────────────────────────

async function teardownRoom(room: RoomState): Promise<void> {
  console.log(`[room] Tearing down room ${room.code}`);

  // Final snapshot save before destroying (main rooms only)
  if (!room.isBreakout) {
    try {
      await saveSnapshot(room.roomId, room.doc);
    } catch (err: any) {
      console.error(`[room] Final snapshot save failed for ${room.code}:`, err.message);
    }
  }

  if (room.snapshotTimer !== null) clearInterval(room.snapshotTimer);
  room.awareness.destroy();
  room.doc.destroy();
  rooms.delete(room.code);
  console.log(`[room] Destroyed room ${room.code} (total rooms: ${rooms.size})`);
}
