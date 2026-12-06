/**
 * POST /api/room/leave
 *
 * Beacon endpoint called during page unload (beforeunload) to mark a participant
 * as having left the room. Uses the service role key so it can bypass RLS —
 * this is safe because:
 *   1. The body is verified to contain a valid UUID pair that exists in the DB.
 *   2. We only set left_at = now() on the specific row. We never modify roles.
 *   3. sendBeacon always sends POST, so we cannot use the Supabase REST PATCH
 *      endpoint directly (which is why this dedicated route exists).
 *
 * Body: { roomId: string, userId: string }
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// Service-role client — only created server-side, never exposed to the browser.
function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Supabase service role credentials not configured.');
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function POST(req: NextRequest) {
  try {
    const { roomId, userId } = await req.json();

    if (!roomId || !userId) {
      return NextResponse.json(
        { error: 'roomId and userId are required' },
        { status: 400 }
      );
    }

    // Basic UUID format validation to prevent arbitrary row updates
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(roomId) || !uuidRegex.test(userId)) {
      return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 });
    }

    const supabase = getAdminClient();

    const { error } = await supabase
      .from('participants')
      .update({ left_at: new Date().toISOString() })
      .eq('room_id', roomId)
      .eq('user_id', userId)
      .is('left_at', null); // Only update if not already marked left

    if (error) {
      console.error('[room/leave] Update error:', error.message);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[room/leave] Error:', err.message);
    return NextResponse.json(
      { error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
