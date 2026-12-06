const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Y = require('yjs');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');
const { Awareness, encodeAwarenessUpdate } = require('y-protocols/awareness');
const { WebSocket } = require('ws');

const { getOrCreateRoom, addClient, removeClient } = require('../dist/room.js');
const { sendInitialSync, handleMessage } = require('../dist/sync.js');

function createMockWs() {
  const sent = [];
  return {
    readyState: WebSocket.OPEN,
    sent,
    send(msg) {
      sent.push(new Uint8Array(msg));
    },
  };
}

function encodeSyncUpdate(updateBytes) {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 0); // MESSAGE_SYNC
  encoding.writeVarUint(enc, 2); // SYNC_UPDATE
  encoding.writeVarUint8Array(enc, updateBytes);
  return encoding.toUint8Array(enc);
}

describe('ws-relay room isolation and sync permissions', () => {
  const createdRooms = [];

  afterEach(() => {
    while (createdRooms.length > 0) {
      const room = createdRooms.pop();
      if (room.snapshotTimer) clearInterval(room.snapshotTimer);
      if (room.teardownTimer) clearTimeout(room.teardownTimer);
      room.awareness.destroy();
      room.doc.destroy();
    }
  });

  it('marks breakout room codes as isBreakout and disables parent snapshot timer', async () => {
    const breakoutRoom = await getOrCreateRoom('ABC-DEF-b-12345678', 'parent-uuid-1');
    createdRooms.push(breakoutRoom);

    assert.equal(breakoutRoom.isBreakout, true);
    assert.equal(breakoutRoom.snapshotTimer, null);

    const mainRoom = await getOrCreateRoom('XYZ-123', 'parent-uuid-2');
    createdRooms.push(mainRoom);

    assert.equal(mainRoom.isBreakout, false);
    assert.notEqual(mainRoom.snapshotTimer, null);
  });

  it('drops SYNC_UPDATE from view-only clients and broadcasts updates from editors', async () => {
    const room = await getOrCreateRoom('TEST-01-b-abcdef12', 'room-uuid-test');
    createdRooms.push(room);

    const viewerWs = createMockWs();
    const editorWs = createMockWs();

    const viewerMeta = {
      userId: 'user-viewer',
      roomId: 'room-uuid-test',
      participantId: 'part-viewer',
      canEdit: false,
    };
    const editorMeta = {
      userId: 'user-editor',
      roomId: 'room-uuid-test',
      participantId: 'part-editor',
      canEdit: true,
    };

    addClient(room, viewerWs, viewerMeta);
    addClient(room, editorWs, editorMeta);

    // sendInitialSync sends SyncStep1 + initial Awareness state
    sendInitialSync(viewerWs, room);
    assert.equal(viewerWs.sent.length, 2);
    const decInitial = decoding.createDecoder(viewerWs.sent[0]);
    assert.equal(decoding.readVarUint(decInitial), 0); // MESSAGE_SYNC
    assert.equal(decoding.readVarUint(decInitial), 0); // SYNC_STEP_1
    const decAwarenessInit = decoding.createDecoder(viewerWs.sent[1]);
    assert.equal(decoding.readVarUint(decAwarenessInit), 1); // MESSAGE_AWARENESS
    viewerWs.sent.length = 0;

    // 1. Viewer attempts to push a Yjs update -> must be dropped
    const unauthorizedDoc = new Y.Doc();
    unauthorizedDoc.getMap('objects-page-1').set('bad-stroke', { type: 'rect' });
    const badMsg = encodeSyncUpdate(Y.encodeStateAsUpdate(unauthorizedDoc));

    handleMessage(viewerWs, room, viewerMeta, badMsg);
    assert.equal(room.doc.getMap('objects-page-1').has('bad-stroke'), false);
    assert.equal(editorWs.sent.length, 0);

    // 2. Editor pushes a Yjs update -> must apply and broadcast to viewer only
    const validDoc = new Y.Doc();
    validDoc.getMap('objects-page-1').set('good-stroke', { type: 'path' });
    const goodMsg = encodeSyncUpdate(Y.encodeStateAsUpdate(validDoc));

    handleMessage(editorWs, room, editorMeta, goodMsg);
    assert.deepEqual(room.doc.getMap('objects-page-1').get('good-stroke'), { type: 'path' });
    assert.equal(viewerWs.sent.length, 1);
    assert.equal(editorWs.sent.length, 0);

    // 3. Viewer sends awareness (cursor/laser) -> allowed for all clients
    const awarenessDoc = new Y.Doc();
    const clientAwareness = new Awareness(awarenessDoc);
    clientAwareness.setLocalState({ name: 'Viewer', cursor: { x: 100, y: 200 } });
    const awarenessPayload = encodeAwarenessUpdate(clientAwareness, [awarenessDoc.clientID]);
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 1); // MESSAGE_AWARENESS
    encoding.writeVarUint8Array(enc, awarenessPayload);

    handleMessage(viewerWs, room, viewerMeta, encoding.toUint8Array(enc));
    assert.equal(editorWs.sent.length, 1);

    clientAwareness.destroy();
    awarenessDoc.destroy();
    unauthorizedDoc.destroy();
    validDoc.destroy();

    removeClient(room, viewerWs);
    removeClient(room, editorWs);
  });
});
