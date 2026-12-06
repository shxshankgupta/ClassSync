/**
 * GET /api/livekit-token?roomCode=<CODE>&roomId=<UUID>
 *
 * Generates an AccessToken for connecting to LiveKit Cloud SFU.
 * Verifies that the user has an active, non-banned participant record in the room.
 */

import { NextRequest, NextResponse } from 'next/server';
import { AccessToken } from 'livekit-server-sdk';
import { createClient } from '@/utils/supabase/server';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const roomCode = searchParams.get('roomCode');
  const roomId = searchParams.get('roomId');

  if (!roomCode || !roomId) {
    return NextResponse.json(
      { error: 'roomCode and roomId are required query parameters' },
      { status: 400 }
    );
  }

  // ── Verify Supabase session ────────────────────────────────────────────────
  const supabase = await createClient();
  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();

  if (userErr || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // ── Verify participant status & moderation ─────────────────────────────────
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

  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const livekitUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL;

  // If LiveKit credentials are not configured, return simulated flag for local dev.
  // Log explicitly so misconfiguration is visible in server output rather than
  // silently falling back to simulated mode.
  if (!apiKey || !apiSecret || !livekitUrl) {
    const missing = [
      !apiKey       && 'LIVEKIT_API_KEY',
      !apiSecret    && 'LIVEKIT_API_SECRET',
      !livekitUrl   && 'NEXT_PUBLIC_LIVEKIT_URL / LIVEKIT_URL',
    ].filter(Boolean).join(', ');
    console.warn(`[livekit-token] Missing env vars: ${missing}. Returning simulated mode.`);
    return NextResponse.json({
      token: null,
      url: null,
      simulated: true,
      message: `LiveKit credentials not configured (missing: ${missing}). Using simulated media mode.`,
    });
  }

  // ── IMPORTANT — 401 on /rtc/v1/validate means a PROJECT MISMATCH ────────────
  // The token's `iss` field equals LIVEKIT_API_KEY. The LiveKit server validates
  // the token's signature using the secret bound to that API key IN ITS PROJECT.
  // A 401 occurs when NEXT_PUBLIC_LIVEKIT_URL (e.g. wss://my-app.livekit.cloud)
  // belongs to a different project than the LIVEKIT_API_KEY / LIVEKIT_API_SECRET.
  // Verify in LiveKit Cloud dashboard: Settings → API Keys — the key shown there
  // must match LIVEKIT_API_KEY, and the URL shown under "WebSocket URL" must match
  // NEXT_PUBLIC_LIVEKIT_URL — all three must come from the same project.
  // ────────────────────────────────────────────────────────────────────────────────

  const displayName = user.user_metadata?.display_name || 'Participant';

  // ── Create LiveKit AccessToken ─────────────────────────────────────────────
  const at = new AccessToken(apiKey, apiSecret, {
    identity: user.id,
    name: displayName,
    metadata: JSON.stringify({
      participantId: participant.id,
      role: participant.role,
      canEdit: participant.can_edit,
    }),
  });

  at.addGrant({
    room: roomCode,
    roomJoin: true,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });

  const token = await at.toJwt();

  return NextResponse.json({
    token,
    url: livekitUrl,
    simulated: false,
  });
}
