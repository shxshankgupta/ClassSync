/**
 * sync.ts — y-protocols binary message handling for the ClassSync relay.
 *
 * Wire message format (all messages are binary, framed by y-protocols):
 *   Byte 0: message type  (0 = sync, 1 = awareness)
 *   Remaining bytes: type-specific payload (see y-protocols/sync and /awareness)
 *
 * Sync sub-types (inside a MESSAGE_SYNC frame):
 *   0 = SyncStep1  — sender's state vector
 *   1 = SyncStep2  — delta update for receiver
 *   2 = Update     — incremental update to apply and broadcast
 *
 * Permission gate:
 *   Only SyncStep2 and Update messages from clients are gated on canEdit.
 *   SyncStep1 (handshake), Awareness (cursors) are always allowed.
 */

import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import {
  encodeAwarenessUpdate,
  applyAwarenessUpdate,
} from 'y-protocols/awareness';
import { WebSocket } from 'ws';
import { RoomState, ClientMeta, broadcast } from './room';

// ─── Constants ────────────────────────────────────────────────────────────────

const MESSAGE_SYNC      = 0;
const MESSAGE_AWARENESS = 1;

const SYNC_STEP_1 = 0; // sender's state vector → receiver responds with SyncStep2
const SYNC_STEP_2 = 1; // delta update carrying missing ops
const SYNC_UPDATE = 2; // incremental update to apply

// ─── Helpers ──────────────────────────────────────────────────────────────────

function send(ws: WebSocket, msg: Uint8Array): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(msg);
}

function buildSyncStep1(doc: Y.Doc): Uint8Array {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MESSAGE_SYNC);
  encoding.writeVarUint(enc, SYNC_STEP_1);
  encoding.writeVarUint8Array(enc, Y.encodeStateVector(doc));
  return encoding.toUint8Array(enc);
}

function buildSyncStep2(doc: Y.Doc, clientStateVector: Uint8Array): Uint8Array {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MESSAGE_SYNC);
  encoding.writeVarUint(enc, SYNC_STEP_2);
  encoding.writeVarUint8Array(enc, Y.encodeStateAsUpdate(doc, clientStateVector));
  return encoding.toUint8Array(enc);
}

function buildUpdate(update: Uint8Array): Uint8Array {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MESSAGE_SYNC);
  encoding.writeVarUint(enc, SYNC_UPDATE);
  encoding.writeVarUint8Array(enc, update);
  return encoding.toUint8Array(enc);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Called immediately after a client connects.
 * 1. Sends SyncStep1 (server state vector) so the client knows what we have.
 * 2. Sends current awareness states so the new client can render remote cursors.
 */
export function sendInitialSync(ws: WebSocket, room: RoomState): void {
  // SyncStep1
  send(ws, buildSyncStep1(room.doc));

  // Awareness — send all current states to the new client
  const states = room.awareness.getStates();
  if (states.size > 0) {
    const awarenessUpdate = encodeAwarenessUpdate(
      room.awareness,
      Array.from(states.keys())
    );
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(enc, awarenessUpdate);
    send(ws, encoding.toUint8Array(enc));
  }
}

/**
 * Handles a binary message from a connected client.
 * Routes to sync or awareness handler based on the first byte.
 */
export function handleMessage(
  ws: WebSocket,
  room: RoomState,
  meta: ClientMeta,
  data: Uint8Array
): void {
  const dec = decoding.createDecoder(data);
  const msgType = decoding.readVarUint(dec);

  switch (msgType) {
    case MESSAGE_SYNC:
      handleSyncMessage(ws, room, meta, dec);
      break;

    case MESSAGE_AWARENESS:
      handleAwarenessMessage(ws, room, meta, dec);
      break;

    default:
      console.warn(`[sync] Unknown message type ${msgType} from ${meta.userId}`);
  }
}

// ─── Private handlers ─────────────────────────────────────────────────────────

function handleSyncMessage(
  ws: WebSocket,
  room: RoomState,
  meta: ClientMeta,
  dec: decoding.Decoder
): void {
  const subType = decoding.readVarUint(dec);

  switch (subType) {
    case SYNC_STEP_1: {
      // Client sent its state vector.
      // Respond with SyncStep2: everything the client is missing.
      const clientStateVector = decoding.readVarUint8Array(dec);
      send(ws, buildSyncStep2(room.doc, clientStateVector));
      break;
    }

    case SYNC_STEP_2:
    case SYNC_UPDATE: {
      // Client is sending an update (either the initial catch-up or an incremental).
      // Permission gate: view-only clients must not modify the shared document.
      if (!meta.canEdit) {
        console.warn(
          `[sync] Dropping update from view-only client ${meta.userId} in room ${room.code}`
        );
        return;
      }

      const update = decoding.readVarUint8Array(dec);

      // Apply with the participant's ID as the transaction origin.
      // Y.UndoManager on the client side uses this origin to scope undo history.
      Y.applyUpdate(room.doc, update, meta.participantId);

      // Broadcast the update to all OTHER clients in the room.
      broadcast(room, buildUpdate(update), ws);
      break;
    }

    default:
      console.warn(`[sync] Unknown sync sub-type ${subType} from ${meta.userId}`);
  }
}

function handleAwarenessMessage(
  ws: WebSocket,
  room: RoomState,
  meta: ClientMeta,
  dec: decoding.Decoder
): void {
  // Awareness messages (cursor positions, user name, colour) are always allowed
  // regardless of canEdit — a viewer should still see and be seen.
  const awarenessUpdate = decoding.readVarUint8Array(dec);

  // Apply locally so the server awareness state is up to date
  applyAwarenessUpdate(room.awareness, awarenessUpdate, ws);

  // Broadcast to all other clients
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(enc, awarenessUpdate);
  broadcast(room, encoding.toUint8Array(enc), ws);
}
