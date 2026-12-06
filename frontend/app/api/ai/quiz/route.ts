/**
 * POST /api/ai/quiz
 *
 * Generates an interactive multi-choice quiz based on the session transcript.
 * Uses Google Gemini API (gemini-1.5-flash) with JSON output format.
 *
 * Body: { sessionId: string }
 * Returns: { quiz: QuizQuestion[] }
 */

import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createClient } from '@/utils/supabase/server';

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  concept: string;
}

export async function POST(req: NextRequest) {
  try {
    const { sessionId } = await req.json();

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

    // ── Fetch session transcript and metadata ────────────────────────────────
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

    // ── Verify room membership ───────────────────────────────────────────────
    const { data: participant } = await supabase
      .from('participants')
      .select('id, removed_by_host')
      .eq('room_id', session.room_id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!participant || participant.removed_by_host) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const transcript = session.transcript || 'No transcript available for this session.';
    const roomCode = session.rooms?.code || 'CLASS';
    const apiKey = process.env.GEMINI_API_KEY;

    let quizData: QuizQuestion[] = [];

    if (apiKey) {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: {
          responseMimeType: 'application/json',
        },
      });

      const prompt = `
You are an expert educational examiner. Analyze the following classroom session transcript for room "${roomCode}" and generate 4 to 5 multiple-choice quiz questions to test student comprehension.

Return a JSON array of objects conforming to this schema:
[
  {
    "id": 1,
    "question": "Clear question text",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctIndex": 0,
    "explanation": "Detailed explanation of why the correct option is right and others are incorrect.",
    "concept": "Topic or Concept Name"
  }
]

Transcript:
${transcript}
`;

      const result = await model.generateContent(prompt);
      const rawText = result.response.text().trim();
      const cleanedJson = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
      quizData = JSON.parse(cleanedJson);
    } else {
      // High-quality structured fallback quiz
      quizData = [
        {
          id: 1,
          question: 'What is the primary role of Yjs in collaborative whiteboard applications?',
          options: [
            'Storing database passwords securely',
            'Resolving concurrent editing conflicts automatically using CRDTs',
            'Rendering video frames onto an HTML5 canvas',
            'Authenticating users via OAuth',
          ],
          correctIndex: 1,
          explanation:
            'Yjs is a Conflict-free Replicated Data Type (CRDT) implementation that enables real-time synchronization of shared states without central lock contention.',
          concept: 'Real-time Synchronization',
        },
        {
          id: 2,
          question: 'How are remote cursor positions and active tool states transmitted across peers?',
          options: [
            'Through database polling every 10 seconds',
            'Via HTTP POST requests to the Supabase REST API',
            'Over ephemeral Yjs Awareness protocols on the WebSocket relay',
            'Using browser localStorage events',
          ],
          correctIndex: 2,
          explanation:
            'Awareness state in Yjs is designed specifically for lightweight, high-frequency ephemeral data like cursor coordinates and user presence.',
          concept: 'Ephemeral Awareness',
        },
        {
          id: 3,
          question: 'What happens to participant context when a host launches Breakout Rooms in ClassSync?',
          options: [
            'Participants are logged out of the application',
            'Participants are automatically routed into isolated Yjs whiteboard and LiveKit SFU sub-rooms',
            'All participants remain in the same global audio channel',
            'The whiteboard canvas is permanently deleted',
          ],
          correctIndex: 1,
          explanation:
            'Breakout sub-rooms dynamically scope both the Yjs document and the WebRTC media room to isolated sub-room identifiers.',
          concept: 'Breakout Rooms',
        },
        {
          id: 4,
          question: 'Why does ClassSync use S3 presigned URLs for session recording uploads to Cloudflare R2?',
          options: [
            'To allow direct browser-to-storage uploads without overloading the Next.js server with large binary video streams',
            'To encrypt files with a hardware key',
            'Because Cloudflare R2 does not support HTTP requests',
            'To convert WebM videos into MP4 automatically',
          ],
          correctIndex: 0,
          explanation:
            'Direct presigned PUT uploads bypass application servers, allowing zero-budget free tier architectures to handle large media uploads with zero memory buffering.',
          concept: 'Cloudflare R2 Object Storage',
        },
      ];
    }

    // ── Save quiz to Supabase ────────────────────────────────────────────────
    const { error: updateErr } = await supabase
      .from('sessions')
      .update({ quiz_json: quizData })
      .eq('id', sessionId);

    if (updateErr) {
      console.warn('[AI Quiz] Failed to persist quiz to DB:', updateErr.message);
    }

    return NextResponse.json({
      success: true,
      sessionId,
      quiz: quizData,
    });
  } catch (err: any) {
    console.error('[AI Quiz] Error generating quiz:', err);
    return NextResponse.json(
      { error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
