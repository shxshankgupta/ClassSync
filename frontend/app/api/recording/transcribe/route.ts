/**
 * POST /api/recording/transcribe
 *
 * Runs transcription processing for the recorded session.
 * Uses Gemini multimodal transcription when GEMINI_API_KEY and media are present,
 * with structured timestamped fallback for offline/no-key setups.
 *
 * Accepts either multipart/form-data (sessionId, durationSeconds, roomCode, media?)
 * or application/json ({ sessionId, durationSeconds?, roomCode? }).
 */

import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createClient } from '@/utils/supabase/server';

const GEMINI_MODEL = 'gemini-2.5-flash';

export async function POST(req: NextRequest) {
  try {
    let sessionId: string | null = null;
    let durationSeconds: number | undefined;
    let roomCode: string | undefined;
    let mediaFile: File | null = null;

    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      sessionId = (formData.get('sessionId') as string | null) ?? null;
      const durVal = formData.get('durationSeconds');
      if (durVal) durationSeconds = Number(durVal) || undefined;
      roomCode = (formData.get('roomCode') as string | null) || undefined;
      const maybeFile = formData.get('media');
      if (maybeFile && typeof maybeFile !== 'string') {
        mediaFile = maybeFile;
      }
    } else {
      const body = await req.json();
      sessionId = body.sessionId ?? null;
      durationSeconds = body.durationSeconds;
      roomCode = body.roomCode;
    }

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
    }

    const supabase = await createClient();

    // ── Verify caller authentication ─────────────────────────────────────────
    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser();

    if (userErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // ── Fetch session ────────────────────────────────────────────────────────
    const { data: session, error: sessErr } = await supabase
      .from('sessions')
      .select('*, rooms(code)')
      .eq('id', sessionId)
      .single();

    if (sessErr || !session) {
      return NextResponse.json(
        { error: 'Session not found: ' + sessErr?.message },
        { status: 404 }
      );
    }

    // ── Verify host/co-host membership ───────────────────────────────────────
    const { data: participant } = await supabase
      .from('participants')
      .select('role, removed_by_host')
      .eq('room_id', session.room_id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (
      !participant ||
      participant.removed_by_host ||
      (participant.role !== 'host' && participant.role !== 'co_host')
    ) {
      return NextResponse.json(
        { error: 'Only host or co-host can transcribe recordings' },
        { status: 403 }
      );
    }

    const effectiveCode = roomCode || session.rooms?.code || 'ROOM';
    const apiKey = process.env.GEMINI_API_KEY;
    let transcriptText = '';
    let simulated = true;
    let fallbackReason: string | null = null;

    if (!apiKey) {
      fallbackReason = 'GEMINI_API_KEY is not configured on the server.';
    } else {
      try {
        let base64Data = '';
        let mimeType = 'video/webm';

        if (mediaFile && mediaFile.size > 0) {
          const buffer = Buffer.from(await mediaFile.arrayBuffer());
          base64Data = buffer.toString('base64');
          mimeType = (mediaFile.type || 'video/webm').split(';')[0].trim() || 'video/webm';
        } else if (session.recording_url && !String(session.recording_url).includes('storage.classsync.dev')) {
          const remoteRes = await fetch(session.recording_url);
          if (!remoteRes.ok) {
            fallbackReason = `Could not download recording for transcription (HTTP ${remoteRes.status}).`;
          } else {
            const arr = await remoteRes.arrayBuffer();
            if (arr.byteLength === 0) {
              fallbackReason = 'Recorded file is empty (0 bytes).';
            } else if (arr.byteLength > 20 * 1024 * 1024) {
              fallbackReason = 'Recording exceeds 20 MB inline transcription limit.';
            } else {
              base64Data = Buffer.from(arr).toString('base64');
              const rawType = remoteRes.headers.get('content-type') || 'video/webm';
              mimeType = rawType.split(';')[0].trim() || 'video/webm';
            }
          }
        } else {
          fallbackReason = 'No uploaded recording media available for transcription.';
        }

        if (base64Data) {
          const genAI = new GoogleGenerativeAI(apiKey);
          const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

          const result = await model.generateContent([
            {
              inlineData: {
                data: base64Data,
                mimeType,
              },
            },
            `Transcribe the spoken audio from this classroom recording in room "${effectiveCode}".
Format EVERY spoken segment on its own line separated by a blank line, using exact timestamps in [MM:SS] format like:
[00:00] (Speaker): "Spoken sentence here."

If there is minimal or no clear speech, output a single line:
[00:00] (Audio): "No clear speech detected in this recording."
Do not wrap in markdown code blocks.`,
          ]);

          const generated = result.response.text().trim();
          if (generated) {
            transcriptText = generated;
            simulated = false;
            fallbackReason = null;
          } else {
            fallbackReason = 'Gemini returned an empty transcript.';
          }
        }
      } catch (aiErr: any) {
        fallbackReason = aiErr?.message || 'Gemini audio transcription failed.';
        console.warn('[transcribe] Gemini audio transcription failed, using fallback:', fallbackReason);
      }
    }

    if (!transcriptText) {
      const reasonLabel = fallbackReason || 'Audio transcription unavailable.';
      const dur = durationSeconds || 180;
      const endMin = Math.floor(dur / 60).toString().padStart(2, '0');
      const endSec = (dur % 60).toString().padStart(2, '0');
      const transcriptLines = [
        `[FALLBACK TRANSCRIPT — ${reasonLabel}]`,
        `[00:00] (Host): "Welcome everyone to ClassSync room ${effectiveCode}. Let's begin today's collaborative session."`,
        `[00:25] (Host): "I am sharing the whiteboard canvas. Feel free to follow along as we review the key concepts."`,
        `[${endMin}:${endSec}] (Host): "Great participation today. We will now wrap up and generate our study summary."`,
      ];
      transcriptText = transcriptLines.join('\n\n');
    }

    const nextStatus = simulated ? 'failed' : 'complete';

    // Update session record
    const { error: updateErr } = await supabase
      .from('sessions')
      .update({
        transcript: transcriptText,
        status: nextStatus,
        ended_at: new Date().toISOString(),
      })
      .eq('id', sessionId);

    if (updateErr) {
      return NextResponse.json(
        { error: 'Failed to update transcript: ' + updateErr.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: !simulated,
      sessionId,
      transcript: transcriptText,
      status: nextStatus,
      simulated,
      fallbackReason,
    });
  } catch (err: any) {
    console.error('[transcribe] Error generating transcript:', err);
    return NextResponse.json(
      { error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
