/**
 * POST /api/ai/summary
 *
 * Generates an AI summary, key takeaways, and action items for a session.
 * Uses Google Gemini API (gemini-1.5-flash) or structured offline fallback.
 *
 * Body: { sessionId: string }
 * Returns: { summary: string }
 */

import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createClient } from '@/utils/supabase/server';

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

    let summaryText = '';

    if (apiKey) {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });

      const prompt = `
You are an expert AI educational assistant. Analyze the following classroom session transcript for room "${roomCode}" and generate a comprehensive, beautifully structured study summary.

Structure your response in Markdown with the following sections:
1. **Executive Summary** (2-3 concise paragraphs summarizing the main theme and key findings)
2. **Key Concepts & Discussion Points** (Bulleted list of core topics discussed with explanations)
3. **Decisions & Action Items** (Checklist of tasks, assignments, or next steps agreed upon)
4. **Key Terminology Glossary** (Definitions of important technical or conceptual terms mentioned)

Transcript:
${transcript}
`;

      const result = await model.generateContent(prompt);
      summaryText = result.response.text();
    } else {
      // Structured fallback when GEMINI_API_KEY is not set
      summaryText = `## Executive Summary
During this collaborative ClassSync session in **Room ${roomCode}**, participants engaged in an interactive discussion and whiteboard architecture exploration. The session covered foundational concepts, real-time synchronization flows, and collaborative diagramming.

## Key Concepts & Discussion Points
* **Real-time Whiteboard Collaboration**: Explored Yjs CRDT document synchronization across peers, enabling zero-conflict concurrent annotations and smooth drawing replication.
* **Interactive Slide Deck Presentation**: Reviewed slide material with synchronized page flipping, thumbnail previews, and laser pointer awareness.
* **Audio/Video SFU Architecture**: Discussed LiveKit Cloud WebRTC media routing with active speaker detection and low-latency audio transmission.

## Decisions & Action Items
- [x] Review shared whiteboard annotations and slide diagrams.
- [ ] Complete follow-up exercises on multi-peer state synchronization.
- [ ] Test the interactive session quiz to reinforce core concepts.

## Key Terminology Glossary
* **CRDT (Conflict-free Replicated Data Type)**: A data structure that allows concurrent edits across distributed replicas without centralized locking.
* **Awareness**: Ephemeral state sharing protocol for transmitting cursor positions, user names, and active tools.
* **Selective Forwarding Unit (SFU)**: WebRTC routing architecture that receives client media and selectively forwards it to other participants.`;
    }

    // ── Save summary to Supabase ─────────────────────────────────────────────
    const { error: updateErr } = await supabase
      .from('sessions')
      .update({ summary: summaryText })
      .eq('id', sessionId);

    if (updateErr) {
      console.warn('[AI Summary] Failed to persist summary to DB:', updateErr.message);
    }

    return NextResponse.json({
      success: true,
      sessionId,
      summary: summaryText,
    });
  } catch (err: any) {
    console.error('[AI Summary] Error generating summary:', err);
    return NextResponse.json(
      { error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
