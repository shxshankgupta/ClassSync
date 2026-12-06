/**
 * snapshot.ts — Board state persistence to Supabase.
 *
 * Stores the full Y.Doc state as a base64-encoded string in board_snapshots.
 * Called on a 60-second interval and on room teardown (final save).
 *
 * Uses direct fetch() against the Supabase REST API with the SERVICE ROLE key
 * so the relay can write without being blocked by RLS — and without requiring
 * @supabase/supabase-js (which mandates Node ≥22 from v2.112.3 onward).
 */

import * as Y from 'yjs';

// ─── Supabase REST helpers ────────────────────────────────────────────────────

function getConfig(): { url: string; key: string } {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      '[snapshot] SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the relay environment.'
    );
  }

  return { url, key };
}

function restHeaders(key: string): Record<string, string> {
  return {
    'apikey':        key,
    'Authorization': `Bearer ${key}`,
    'Content-Type':  'application/json',
    'Accept':        'application/json',
  };
}

// ─── Constants ────────────────────────────────────────────────────────────────

const SNAPSHOT_INTERVAL_MS = 60_000; // 60 seconds

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Loads the latest Yjs state for a room from Supabase.
 * Returns null if no snapshot exists (new room).
 */
export async function loadSnapshot(roomId: string): Promise<Uint8Array | null> {
  try {
    const { url, key } = getConfig();

    const endpoint = new URL(`${url}/rest/v1/board_snapshots`);
    endpoint.searchParams.set('select',      'yjs_state');
    endpoint.searchParams.set('room_id',     `eq.${roomId}`);
    endpoint.searchParams.set('page_number', 'eq.1');
    endpoint.searchParams.set('limit',       '1');

    const res = await fetch(endpoint.toString(), { headers: restHeaders(key) });

    if (!res.ok) {
      const body = await res.text();
      console.error('[snapshot] Load HTTP error:', res.status, body);
      return null;
    }

    const rows = (await res.json()) as { yjs_state: string }[];
    if (!rows.length || !rows[0]?.yjs_state) return null;

    // Stored as base64 text
    return Buffer.from(rows[0].yjs_state, 'base64');
  } catch (err: any) {
    console.error('[snapshot] Load exception:', err.message);
    return null;
  }
}

/**
 * Persists the current full Y.Doc state to Supabase.
 * Uses PostgREST's upsert (Prefer: resolution=merge-duplicates).
 */
export async function saveSnapshot(roomId: string, doc: Y.Doc): Promise<void> {
  try {
    const { url, key } = getConfig();

    const state  = Y.encodeStateAsUpdate(doc);
    const base64 = Buffer.from(state).toString('base64');

    const endpoint = new URL(`${url}/rest/v1/board_snapshots`);
    // on_conflict must match the unique constraint: (room_id, page_number)
    endpoint.searchParams.set('on_conflict', 'room_id,page_number');

    const res = await fetch(endpoint.toString(), {
      method:  'POST',
      headers: {
        ...restHeaders(key),
        'Prefer': 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        room_id:     roomId,
        page_number: 1,
        yjs_state:   base64,
        updated_at:  new Date().toISOString(),
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      console.error('[snapshot] Save HTTP error:', res.status, body);
    } else {
      console.log(`[snapshot] Saved ${state.length} bytes for room ${roomId}`);
    }
  } catch (err: any) {
    console.error('[snapshot] Save exception:', err.message);
  }
}

/**
 * Starts a periodic snapshot timer.
 * Returns the interval handle so the caller can cancel it on room teardown.
 */
export function scheduleSnapshot(
  roomId: string,
  doc: Y.Doc
): ReturnType<typeof setInterval> {
  return setInterval(() => saveSnapshot(roomId, doc), SNAPSHOT_INTERVAL_MS);
}
