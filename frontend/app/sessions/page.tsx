'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import {
  ArrowLeft,
  Calendar,
  ExternalLink,
  FileText,
  HelpCircle,
  History,
  Play,
  Trash2,
  Video,
} from 'lucide-react';

interface RoomHistoryItem {
  id: string;
  code: string;
  status: 'active' | 'ended';
  created_at: string;
}

interface SessionHistoryItem {
  id: string;
  room_id: string;
  recording_url: string | null;
  transcript: string | null;
  summary: string | null;
  quiz_json: unknown[] | null;
  status: string;
  created_at: string;
}

export default function SessionsHistoryPage() {
  const router = useRouter();
  const supabase = createClient();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [rooms, setRooms] = useState<RoomHistoryItem[]>([]);
  const [sessionsByRoom, setSessionsByRoom] = useState<Record<string, SessionHistoryItem[]>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadHistory() {
      try {
        const {
          data: { user: authUser },
          error: userErr,
        } = await supabase.auth.getUser();

        if (userErr || !authUser || authUser.is_anonymous) {
          setUser(null);
          setLoading(false);
          return;
        }
        setUser(authUser);

        const { data: roomRows, error: roomsErr } = await supabase
          .from('rooms')
          .select('id, code, status, created_at')
          .eq('host_id', authUser.id)
          .order('created_at', { ascending: false })
          .limit(50);

        if (roomsErr) throw roomsErr;

        const loadedRooms = (roomRows as RoomHistoryItem[]) ?? [];
        setRooms(loadedRooms);

        if (loadedRooms.length > 0) {
          const roomIds = loadedRooms.map((r) => r.id);
          const { data: sessionRows, error: sessErr } = await supabase
            .from('sessions')
            .select('id, room_id, recording_url, transcript, summary, quiz_json, status, created_at')
            .in('room_id', roomIds)
            .order('created_at', { ascending: false });

          if (sessErr) throw sessErr;

          const grouped: Record<string, SessionHistoryItem[]> = {};
          for (const s of (sessionRows as SessionHistoryItem[]) ?? []) {
            if (!grouped[s.room_id]) grouped[s.room_id] = [];
            grouped[s.room_id].push(s);
          }
          setSessionsByRoom(grouped);
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load session history.');
      } finally {
        setLoading(false);
      }
    }

    loadHistory();
  }, [supabase]);

  const handleDeleteSession = async (roomId: string, sessionId: string) => {
    if (!confirm('Delete this recorded session entry?')) return;
    const { error: delErr } = await supabase
      .from('sessions')
      .delete()
      .eq('id', sessionId);
    if (delErr) {
      alert('Failed to delete session: ' + delErr.message);
      return;
    }
    setSessionsByRoom((prev) => ({
      ...prev,
      [roomId]: (prev[roomId] ?? []).filter((s) => s.id !== sessionId),
    }));
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#1E3A2F]">
        <div className="text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E8B84B] border-t-transparent mx-auto" />
          <p className="mt-4 text-[#F7F3E8] font-mono text-sm">Loading Session History…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#1E3A2F] text-[#F7F3E8] font-sans selection:bg-[#E8B84B] selection:text-[#1E3A2F]">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-white/10 bg-[#1E3A2F] px-6 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#2A4A3B] px-3 py-1.5 text-xs font-semibold text-[#F7F3E8] hover:bg-[#345c4a] transition"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#E8B84B]" /> Home
          </Link>
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[#E8B84B]" />
            <h1 className="text-xl font-serif font-bold tracking-tight text-[#F7F3E8]">
              Session History
            </h1>
          </div>
        </div>
        <ThemeToggle />
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto p-6 md:p-10 space-y-6">
        {!user ? (
          <div className="bg-[#2A4A3B] border border-white/10 rounded-2xl p-8 text-center space-y-4 shadow-lg">
            <h2 className="text-2xl font-serif font-bold text-[#F7F3E8]">Host Sign-In Required</h2>
            <p className="text-sm text-[#F7F3E8]/70">
              Sign in with a host account to view your past rooms, recordings, transcripts, and AI study notes.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-xl bg-[#E8B84B] px-5 py-2.5 text-sm font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition"
            >
              Host Login
            </Link>
          </div>
        ) : error ? (
          <div className="bg-[#2A4A3B] border border-[#E86A4F]/40 rounded-2xl p-6 text-sm text-[#E86A4F]">
            {error}
          </div>
        ) : rooms.length === 0 ? (
          <div className="bg-[#2A4A3B] border border-white/10 rounded-2xl p-10 text-center space-y-4 shadow-lg">
            <p className="text-lg font-serif font-bold text-[#F7F3E8]">No Hosted Rooms Yet</p>
            <p className="text-sm text-[#F7F3E8]/70">
              Create a room from the home studio to start hosting and recording sessions.
            </p>
            <Link
              href="/"
              className="inline-block rounded-xl bg-[#E8B84B] px-5 py-2.5 text-sm font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition"
            >
              Go to Studio
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {rooms.map((room) => {
              const roomSessions = sessionsByRoom[room.id] ?? [];
              return (
                <div
                  key={room.id}
                  className="bg-[#2A4A3B] border border-white/10 rounded-2xl p-5 shadow-md space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-[#E8B84B] bg-[#1E3A2F] px-3 py-1 rounded-lg border border-white/10 text-sm">
                        {room.code}
                      </span>
                      <span
                        className={`text-[11px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full ${
                          room.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                            : 'bg-white/10 text-[#F7F3E8]/60'
                        }`}
                      >
                        {room.status}
                      </span>
                      <span className="flex items-center gap-1.5 text-xs text-[#F7F3E8]/60">
                        <Calendar className="h-3.5 w-3.5" />
                        {new Date(room.created_at).toLocaleString()}
                      </span>
                    </div>

                    {room.status === 'active' && (
                      <button
                        onClick={() => router.push(`/room/${room.code}`)}
                        className="flex items-center gap-1.5 rounded-xl bg-[#E8B84B] px-3.5 py-1.5 text-xs font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" /> Rejoin Room
                      </button>
                    )}
                  </div>

                  {roomSessions.length > 0 ? (
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      {roomSessions.map((sess) => (
                        <div
                          key={sess.id}
                          className="flex flex-wrap items-center justify-between gap-3 bg-[#1E3A2F]/60 rounded-xl px-4 py-3 border border-white/5"
                        >
                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span className="flex items-center gap-1.5 font-semibold text-[#F7F3E8]">
                              <Video className="h-3.5 w-3.5 text-[#E8B84B]" />
                              Recorded {new Date(sess.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            {sess.transcript && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-[#F7F3E8]/80 text-[11px]">
                                <FileText className="h-3 w-3" /> Transcript
                              </span>
                            )}
                            {sess.summary && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px]">
                                AI Summary
                              </span>
                            )}
                            {Array.isArray(sess.quiz_json) && sess.quiz_json.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px]">
                                <HelpCircle className="h-3 w-3" /> Quiz ({sess.quiz_json.length})
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            <Link
                              href={`/session/${sess.id}`}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E8B84B] hover:underline"
                            >
                              Open Playback & Notes <ExternalLink className="h-3.5 w-3.5" />
                            </Link>
                            <button
                              onClick={() => handleDeleteSession(room.id, sess.id)}
                              title="Delete session recording"
                              className="p-1.5 rounded-lg text-[#F7F3E8]/40 hover:text-[#E86A4F] hover:bg-white/5 transition"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#F7F3E8]/40 pt-1">
                      No recordings saved for this room.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
