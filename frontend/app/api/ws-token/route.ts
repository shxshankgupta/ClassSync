/**
 * GET /api/ws-token?roomId=<uuid>
 *
 * Issues a short-lived (5-minute) JWT the client passes to the WebSocket relay
 * as ?token=... query parameter. The relay verifies the JWT to authenticate
 * the connection without hitting Supabase on every message.
 *
 * Claims:
 *   sub           — userId (auth.uid())
 *   roomId        — Supabase rooms.id
 *   participantId — participants.id for this user in the room
 *   canEdit       — true if host, co_host, or can_edit flag is true
 *   exp           — 5 minutes from now
 */

import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { createClient } from '@/utils/supabase/server';

const JWT_SECRET = new TextEncoder().encode(
  process.env.WS_JWT_SECRET ?? 'dev-secret-change-in-prod-min-32-chars'
);

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const roomId = searchParams.get('roomId');

  if (!roomId) {
    return NextResponse.json({ error: 'roomId is required' }, { status: 400 });
  }

  // ── Verify Supabase session ────────────────────────────────────────────────
  const supabase = await createClient();
  const { data: { user }, error: userErr } = await supabase.auth.getUser();

  if (userErr || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // ── Verify participant is active and not kicked ────────────────────────────
  const { data: participant, error: partErr } = await supabase
    .from('participants')
    .select('id, role, can_edit, removed_by_host')
    .eq('room_id', roomId)
    .eq('user_id', user.id)
    .is('left_at', null)
    .maybeSingle();

  if (partErr || !participant) {
    return NextResponse.json(
      { error: 'You are not an active participant in this room' },
      { status: 403 }
    );
  }

  if (participant.removed_by_host) {
    return NextResponse.json(
      { error: 'You have been removed from this room' },
      { status: 403 }
    );
  }

  // Bug A Fix: canEdit claim is true for host, co_host, OR can_edit === true
  const canEdit = participant.can_edit || participant.role === 'host' || participant.role === 'co_host';

  // ── Sign JWT ───────────────────────────────────────────────────────────────
  const token = await new SignJWT({
    roomId,
    participantId: participant.id,
    canEdit,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(JWT_SECRET);

  return NextResponse.json({ token });
}
