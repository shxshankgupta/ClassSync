import http, { IncomingMessage, ServerResponse } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { jwtVerify } from "jose";
import { getOrCreateRoom, addClient, removeClient, RoomState } from "./room";
import { sendInitialSync, handleMessage } from "./sync";
import { saveSnapshot } from "./snapshot";

// ─── Environment ─────────────────────────────────────────────────────────────

const PORT = parseInt(process.env.PORT ?? "4000", 10);

if (!process.env.WS_JWT_SECRET) {
  console.warn(
    "[ws-relay] WARNING: WS_JWT_SECRET not set — using insecure default. Set it in production.",
  );
}

const JWT_SECRET = new TextEncoder().encode(
  process.env.WS_JWT_SECRET ?? "dev-secret-change-in-prod-min-32-chars",
);

interface JWTPayload {
  sub: string; // userId
  roomId: string; // Supabase rooms.id (uuid)
  participantId: string;
  canEdit: boolean;
  exp: number;
}

// ─── HTTP Health Check + WebSocket Server ─────────────────────────────────────

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  if (req.url === "/" || req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "classsync-ws-relay" }));
    return;
  }
  res.writeHead(404);
  res.end("Not Found");
});

const wss = new WebSocketServer({ server });

wss.on("connection", async (ws: WebSocket, req: IncomingMessage) => {
  // Parse URL params: ?token=...&room=ROOM-CODE
  const rawUrl = req.url ?? "/";
  const url = new URL(rawUrl, "http://localhost");
  const token = url.searchParams.get("token");
  const roomCode = url.searchParams.get("room");

  if (!token || !roomCode) {
    ws.close(4400, "Missing required query params: token and room");
    return;
  }

  // ── Verify JWT ─────────────────────────────────────────────────────────────
  let payload: JWTPayload;
  try {
    const { payload: p } = await jwtVerify(token, JWT_SECRET);
    payload = p as unknown as JWTPayload;
  } catch (err: any) {
    console.warn(`[ws-relay] Auth failure for room ${roomCode}:`, err.message);
    ws.close(4401, "Invalid or expired token");
    return;
  }

  const clientMeta = {
    userId: payload.sub,
    roomId: payload.roomId,
    participantId: payload.participantId,
    canEdit: payload.canEdit,
  };

  console.log(
    `[ws-relay] Connect  room=${roomCode} user=${clientMeta.userId} canEdit=${clientMeta.canEdit}`,
  );

  // ── Get or create in-memory room state ────────────────────────────────────
  let room: RoomState;
  try {
    room = await getOrCreateRoom(roomCode, payload.roomId);
  } catch (err: any) {
    console.error(
      `[ws-relay] Failed to initialise room ${roomCode}:`,
      err.message,
    );
    ws.close(4500, "Server error initialising room");
    return;
  }

  addClient(room, ws, clientMeta);

  // Send initial sync state + current awareness to the new client
  sendInitialSync(ws, room);

  // ── Message handler ────────────────────────────────────────────────────────
  ws.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
    const bytes =
      data instanceof Buffer
        ? new Uint8Array(data)
        : data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(Buffer.concat(data as Buffer[]));

    try {
      handleMessage(ws, room, clientMeta, bytes);
    } catch (err: any) {
      console.error(`[ws-relay] Message handling error:`, err.message);
    }
  });

  // ── Disconnect handler ─────────────────────────────────────────────────────
  ws.on("close", (code, reason) => {
    console.log(
      `[ws-relay] Disconnect room=${roomCode} user=${clientMeta.userId} code=${code}`,
    );
    removeClient(room, ws);
  });

  ws.on("error", (err) => {
    console.error(
      `[ws-relay] Socket error (${clientMeta.userId}):`,
      err.message,
    );
    removeClient(room, ws);
  });
});

wss.on("error", (err) => {
  console.error("[ws-relay] Server error:", err);
});

server.listen(PORT, () => {
  console.log(`[ws-relay] Listening on http/ws://0.0.0.0:${PORT}`);
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
process.on("SIGTERM", async () => {
  console.log(
    "[ws-relay] SIGTERM received — saving snapshots and shutting down",
  );
  wss.close();
  server.close();
  process.exit(0);
});
