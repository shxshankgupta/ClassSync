'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import {
  ArrowLeft,
  Calendar,
  Download,
  FileText,
  Play,
  Search,
  Sparkles,
  Video,
  Clock,
  CheckCircle2,
  HelpCircle,
  History,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { SummaryView } from '@/components/session/SummaryView';
import { QuizPlayer } from '@/components/session/QuizPlayer';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { QuizQuestion } from '@/app/api/ai/quiz/route';

interface SessionData {
  id: string;
  room_id: string;
  recording_url: string | null;
  transcript: string | null;
  summary: string | null;
  quiz_json: QuizQuestion[] | null;
  status: string;
  created_at: string;
  rooms?: { code: string } | null;
}

export default function SessionPlaybackPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.id as string;
  const supabase = createClient();

  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'transcript' | 'summary' | 'quiz'>('transcript');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentTime, setCurrentTime] = useState(0);

  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
  const [isRetryingTranscribe, setIsRetryingTranscribe] = useState(false);
  const [transcribeNotice, setTranscribeNotice] = useState<string | null>(null);
  const [videoLoadError, setVideoLoadError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    async function loadSession() {
      if (!sessionId) return;
      try {
        const { data, error: err } = await supabase
          .from('sessions')
          .select('*, rooms(code)')
          .eq('id', sessionId)
          .single();

        if (err || !data) {
          throw new Error(err?.message || 'Session not found');
        }

        setSession(data as SessionData);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    }

    loadSession();
  }, [sessionId, supabase]);

  const handleGenerateSummary = async () => {
    if (!sessionId || isGeneratingSummary) return;
    setIsGeneratingSummary(true);
    try {
      const res = await fetch('/api/ai/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to generate summary');
      setSession((prev) => (prev ? { ...prev, summary: data.summary } : null));
    } catch (e: any) {
      alert('Error generating summary: ' + e.message);
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  const handleGenerateQuiz = async () => {
    if (!sessionId || isGeneratingQuiz) return;
    setIsGeneratingQuiz(true);
    try {
      const res = await fetch('/api/ai/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to generate quiz');
      setSession((prev) => (prev ? { ...prev, quiz_json: data.quiz } : null));
    } catch (e: any) {
      alert('Error generating quiz: ' + e.message);
    } finally {
      setIsGeneratingQuiz(false);
    }
  };

  const handleGenerateAllInsights = async () => {
    await Promise.all([handleGenerateSummary(), handleGenerateQuiz()]);
  };

  const handleDownloadStudyGuide = () => {
    if (!session) return;
    const code = session.rooms?.code || 'CLASS';
    const dateStr = new Date(session.created_at).toLocaleString();
    const sections: string[] = [
      `# ClassSync Study Guide — Room ${code}`,
      `Date: ${dateStr} | Session ID: ${session.id}`,
    ];

    if (session.summary) {
      sections.push(`---\n\n${session.summary}`);
    }

    if (session.quiz_json && session.quiz_json.length > 0) {
      const quizLines = session.quiz_json.map((q, idx) => {
        const opts = q.options
          .map((opt, oi) => `   ${String.fromCharCode(65 + oi)}. ${opt}`)
          .join('\n');
        const ansLetter = String.fromCharCode(65 + q.correctIndex);
        return `### Q${idx + 1} (${q.concept || 'Review'}): ${q.question}\n${opts}\n\n**Answer:** ${ansLetter} — ${q.explanation}`;
      });
      sections.push(`---\n\n## Interactive Flashcards & Practice Quiz\n\n${quizLines.join('\n\n')}`);
    }

    if (session.transcript) {
      sections.push(`---\n\n## Session Transcript\n\n${session.transcript}`);
    }

    const blob = new Blob([sections.join('\n\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ClassSync-StudyGuide-${code}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleRetryTranscribe = async () => {
    if (!sessionId || isRetryingTranscribe) return;
    setIsRetryingTranscribe(true);
    setTranscribeNotice(null);
    try {
      const res = await fetch('/api/recording/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          roomCode: session?.rooms?.code,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to generate transcript');
      if (data.simulated || data.status === 'failed') {
        setTranscribeNotice(data.fallbackReason || 'Audio transcription failed; fallback transcript loaded.');
      }
      setSession((prev) =>
        prev ? { ...prev, transcript: data.transcript, status: data.status } : null
      );
    } catch (e: any) {
      setTranscribeNotice(e.message || 'Failed to generate transcript.');
    } finally {
      setIsRetryingTranscribe(false);
    }
  };

  const parseTimestamp = (line: string): { timeSec: number; formatted: string; text: string } | null => {
    const match = line.match(/^\[(\d{2}):(\d{2})\]\s*(.*)$/);
    if (!match) return null;
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    return {
      timeSec: mins * 60 + secs,
      formatted: `${match[1]}:${match[2]}`,
      text: match[3],
    };
  };

  const handleSeek = (seconds: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
      videoRef.current.play().catch(() => {});
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-900 text-white font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 border-3 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium text-slate-400">Loading session playback…</p>
        </div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-900 text-white p-4 font-sans">
        <div className="max-w-md w-full bg-slate-800 border border-slate-700 rounded-3xl p-8 text-center space-y-4 shadow-2xl">
          <h2 className="text-xl font-bold text-red-400">Session Not Found</h2>
          <p className="text-sm text-slate-400">{error || 'Could not find this recording.'}</p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition"
          >
            <ArrowLeft className="h-4 w-4" /> Return to Home
          </Link>
        </div>
      </div>
    );
  }

  const roomCode = session.rooms?.code || 'CLASS';
  const createdDate = new Date(session.created_at).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const isFallbackTranscript =
    session.status === 'failed' ||
    Boolean(session.transcript?.startsWith('[FALLBACK TRANSCRIPT'));

  const rawTranscriptLines = session.transcript ? session.transcript.split('\n\n') : [];
  const filteredLines = rawTranscriptLines.filter((l) =>
    l.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#1E3A2F] text-[#F7F3E8] font-sans">
      {/* ── Top Bar ──────────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#1E3A2F] shrink-0">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center justify-center h-9 w-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-lg font-bold text-white leading-snug">
              Session Review & Study Hub — Room {roomCode}
            </h1>
            <p className="text-xs text-slate-400 flex items-center gap-2">
              <span className="flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" /> {createdDate}
              </span>
              <span>·</span>
              {isFallbackTranscript ? (
                <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5" /> Fallback Transcript (Audio Failed)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Ready for Review
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ThemeToggle />
          {(!session.summary || !session.quiz_json) && (
            <button
              onClick={handleGenerateAllInsights}
              disabled={isGeneratingSummary || isGeneratingQuiz}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#E8B84B] hover:bg-[#F2C866] text-[#1E3A2F] text-xs font-bold rounded-xl transition shadow-sm disabled:opacity-50"
            >
              <Sparkles className={`h-3.5 w-3.5 ${isGeneratingSummary || isGeneratingQuiz ? 'animate-spin' : ''}`} />
              <span>{isGeneratingSummary || isGeneratingQuiz ? 'Generating Insights…' : 'Generate AI Insights'}</span>
            </button>
          )}
          {(session.summary || session.quiz_json || session.transcript) && (
            <button
              onClick={handleDownloadStudyGuide}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#2A4A3B] hover:bg-[#345c4a] text-[#F7F3E8] text-xs font-semibold rounded-xl border border-white/10 transition"
            >
              <Download className="h-3.5 w-3.5 text-[#E8B84B]" /> Download Study Guide
            </button>
          )}
          <Link
            href="/sessions"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#2A4A3B] hover:bg-[#345c4a] text-[#F7F3E8] text-xs font-semibold rounded-xl border border-white/10 transition"
          >
            <History className="h-4 w-4 text-[#E8B84B]" /> Session History
          </Link>
          {session.recording_url && (
            <a
              href={session.recording_url}
              download={`classsync-session-${roomCode}.webm`}
              className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition"
            >
              <Download className="h-4 w-4" /> Download Video
            </a>
          )}
        </div>
      </header>

      {/* ── Main Content Grid ────────────────────────────────────────────── */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 overflow-hidden">
        {/* ── Left 7 Cols: Video Player ──────────────────────────────────── */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="relative aspect-video w-full bg-slate-900 rounded-3xl overflow-hidden border border-slate-800 shadow-2xl flex items-center justify-center">
            {session.recording_url && !videoLoadError ? (
              <video
                ref={videoRef}
                src={session.recording_url}
                controls
                playsInline
                onTimeUpdate={() => {
                  if (videoRef.current) {
                    setCurrentTime(videoRef.current.currentTime);
                  }
                }}
                onError={() => {
                  setVideoLoadError(
                    'Video failed to load from storage URL. Verify recordings bucket visibility or upload.'
                  );
                }}
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center p-8 space-y-3">
                <div className="h-14 w-14 bg-slate-800 rounded-2xl flex items-center justify-center text-slate-500">
                  <Video className="h-7 w-7" />
                </div>
                <p className="text-slate-300 font-bold text-base">
                  {videoLoadError ? 'Video Playback Unavailable' : 'No Recording URL Found'}
                </p>
                <p className="text-xs text-slate-400 max-w-sm">
                  {videoLoadError || 'Recorded media was not saved for this session.'}
                </p>
              </div>
            )}
          </div>

          {/* Quick info tile */}
          <div className="p-4 bg-slate-900/60 rounded-2xl border border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-blue-400" />
              Click any line in the transcript to jump playback to that timestamp.
            </span>
            <span className="font-mono text-slate-500">Session ID: {session.id.slice(0, 8)}</span>
          </div>
        </div>

        {/* ── Right 5 Cols: Multi-Tab Panel (Transcript, AI Summary, Quiz) ── */}
        <div className="lg:col-span-5 flex flex-col bg-slate-900/80 rounded-3xl border border-slate-800 shadow-2xl overflow-hidden">
          {/* Tabbed Navigation */}
          <div className="flex border-b border-slate-800 bg-slate-900 shrink-0 select-none">
            <button
              onClick={() => setActiveTab('transcript')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold transition border-b-2 ${
                activeTab === 'transcript'
                  ? 'border-blue-500 text-blue-400 bg-slate-950/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Transcript
            </button>

            <button
              onClick={() => setActiveTab('summary')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold transition border-b-2 ${
                activeTab === 'summary'
                  ? 'border-indigo-500 text-indigo-400 bg-slate-950/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              AI Summary
            </button>

            <button
              onClick={() => setActiveTab('quiz')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold transition border-b-2 ${
                activeTab === 'quiz'
                  ? 'border-amber-500 text-amber-400 bg-slate-950/40'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Quiz {session.quiz_json && `(${session.quiz_json.length})`}
            </button>
          </div>

          {/* Tab 1: Interactive Transcript */}
          {activeTab === 'transcript' && (
            <div className="flex flex-col flex-1 overflow-hidden">
              {/* Search Box */}
              <div className="p-3 border-b border-slate-800/80 bg-slate-950/40">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search transcript text…"
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Transcript Warning Banner on Failure/Fallback */}
              {(isFallbackTranscript || transcribeNotice) && (
                <div className="mx-3 mt-3 p-3 rounded-xl bg-amber-950/70 border border-amber-500/40 flex items-center justify-between gap-3 text-xs text-amber-200">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">
                      {transcribeNotice ||
                        'Live Gemini audio transcription failed or was unavailable — showing fallback transcript.'}
                    </span>
                  </div>
                  <button
                    onClick={handleRetryTranscribe}
                    disabled={isRetryingTranscribe}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${isRetryingTranscribe ? 'animate-spin' : ''}`} />
                    {isRetryingTranscribe ? 'Retrying…' : 'Retry'}
                  </button>
                </div>
              )}

              {/* Transcript Content Stream */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {filteredLines.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-xs space-y-3">
                    <p>
                      {rawTranscriptLines.length === 0
                        ? 'No transcript generated yet for this recording.'
                        : 'No matching transcript lines found.'}
                    </p>
                    {rawTranscriptLines.length === 0 && (
                      <button
                        onClick={handleRetryTranscribe}
                        disabled={isRetryingTranscribe}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs hover:bg-amber-400 transition disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isRetryingTranscribe ? 'animate-spin' : ''}`} />
                        {isRetryingTranscribe ? 'Transcribing…' : 'Generate Transcript'}
                      </button>
                    )}
                  </div>
                ) : (
                  filteredLines.map((line, idx) => {
                    const parsed = parseTimestamp(line);
                    if (!parsed) {
                      return (
                        <div key={idx} className="text-xs text-slate-300 leading-relaxed">
                          {line}
                        </div>
                      );
                    }

                    const isActive =
                      currentTime >= parsed.timeSec && currentTime < parsed.timeSec + 15;

                    return (
                      <div
                        key={idx}
                        onClick={() => handleSeek(parsed.timeSec)}
                        className={`group flex items-start gap-3 p-2.5 rounded-xl cursor-pointer transition border ${
                          isActive
                            ? 'bg-blue-950/60 border-blue-500/40'
                            : 'bg-slate-950/40 border-transparent hover:bg-slate-800/60 hover:border-slate-700/60'
                        }`}
                      >
                        <button
                          title={`Jump to ${parsed.formatted}`}
                          className="shrink-0 flex items-center gap-1 font-mono text-[11px] font-bold px-2 py-1 bg-slate-800 group-hover:bg-blue-600 text-slate-300 group-hover:text-white rounded-lg transition"
                        >
                          <Play className="h-2.5 w-2.5 fill-current" />
                          {parsed.formatted}
                        </button>
                        <p className="text-xs text-slate-200 leading-relaxed pt-0.5">
                          {parsed.text}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Tab 2: AI Summary */}
          {activeTab === 'summary' && (
            <SummaryView
              summary={session.summary}
              roomCode={roomCode}
              onGenerate={handleGenerateSummary}
              isGenerating={isGeneratingSummary}
            />
          )}

          {/* Tab 3: Interactive Quiz */}
          {activeTab === 'quiz' && (
            <QuizPlayer
              quiz={session.quiz_json}
              onGenerate={handleGenerateQuiz}
              isGenerating={isGeneratingQuiz}
            />
          )}
        </div>
      </div>
    </div>
  );
}
