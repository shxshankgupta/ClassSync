'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import { LogOut, Play, UserPlus, Sparkles, BookOpen, History } from 'lucide-react';
import { ThemeToggle } from '@/components/theme/ThemeToggle';

export default function Home() {
  const router = useRouter();
  const supabase = createClient();

  const [user, setUser] = useState<any>(null);
  const [userName, setUserName] = useState('');
  const [participantName, setParticipantName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function checkUser() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      setUser(user);
      if (user) {
        setUserName(
          user.user_metadata?.display_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Host'
        );
      }
      setLoading(false);
    }
    checkUser();
  }, [supabase]);

  const handleCreateRoom = async () => {
    if (!user) return;
    setError(null);
    setActionLoading(true);

    try {
      const { data: code, error: rpcError } = await supabase.rpc('create_room_and_join_host');

      if (rpcError) throw rpcError;
      if (!code) throw new Error('Failed to generate room code.');

      router.push(`/room/${code}`);
    } catch (err: any) {
      setError(err.message || 'Failed to create room.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanCode = joinCode.trim().toUpperCase();
    const cleanName = participantName.trim();

    if (!cleanCode) {
      setError('Please enter a room code.');
      return;
    }
    if (!cleanName) {
      setError('Please enter your name.');
      return;
    }

    setActionLoading(true);

    try {
      const { data: authData, error: authError } = await supabase.auth.signInAnonymously({
        options: { data: { display_name: cleanName } },
      });

      if (authError) throw authError;
      if (!authData.user) throw new Error('Authentication failed.');

      const { data: result, error: rpcError } = await supabase.rpc('join_room_by_code', {
        p_code: cleanCode,
        p_display_name: cleanName,
      });

      if (rpcError) throw rpcError;

      if (!result?.ok) {
        await supabase.auth.signOut();

        if (result?.error_code === 'not_found') {
          throw new Error('Room not found. Please check the code.');
        } else if (result?.error_code === 'ended') {
          throw new Error('This session has already ended.');
        } else if (result?.error_code === 'banned') {
          throw new Error('You have been removed from this room and cannot rejoin.');
        } else {
          throw new Error('Failed to join room. Please try again.');
        }
      }

      router.push(`/room/${cleanCode}`);
    } catch (err: any) {
      setError(err.message || 'Failed to join room.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setUserName('');
    router.refresh();
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#1E3A2F]">
        <div className="text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E8B84B] border-t-transparent mx-auto"></div>
          <p className="mt-4 text-[#F7F3E8] font-mono text-sm">Opening Studio…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#1E3A2F] text-[#F7F3E8] font-sans selection:bg-[#E8B84B] selection:text-[#1E3A2F]">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-white/10 bg-[#1E3A2F] px-6 py-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#2A4A3B] border border-white/10 flex items-center justify-center text-[#E8B84B] font-serif font-bold text-xl shadow-inner">
            C
          </div>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#F7F3E8]">
            Class<span className="text-[#E8B84B]">Sync</span>
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          {user && !user.is_anonymous ? (
            <div className="flex items-center gap-4">
              <span className="text-sm font-mono text-[#F7F3E8]/70">
                Logged in as <strong className="text-[#F7F3E8] font-semibold">{userName}</strong>
              </span>
              <Link
                href="/sessions"
                className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#2A4A3B] px-3.5 py-2 text-xs font-semibold text-[#E8B84B] hover:bg-[#345c4a] transition shadow-sm"
              >
                <History className="h-3.5 w-3.5" /> Session History
              </Link>
              <button
                onClick={handleSignOut}
                className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#2A4A3B] px-3.5 py-2 text-xs font-semibold text-[#F7F3E8] hover:bg-[#345c4a] transition shadow-sm"
              >
                <LogOut className="h-3.5 w-3.5 text-[#E86A4F]" /> Sign Out
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="flex items-center gap-1.5 rounded-xl bg-[#E8B84B] px-4 py-2 text-xs font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition shadow-md"
            >
              <UserPlus className="h-4 w-4" /> Host Login
            </Link>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex flex-1 flex-col items-center justify-center p-6 md:p-12">
        <div className="w-full max-w-4xl space-y-8">
          
          {/* Hero Section */}
          <div className="text-center space-y-3 max-w-2xl mx-auto">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#2A4A3B] border border-white/10 text-xs font-mono text-[#E8B84B] mb-2 shadow-sm">
              <Sparkles className="h-3.5 w-3.5" /> Virtual Chalkboard Studio
            </div>
            <h2 className="text-4xl md:text-5xl font-serif font-bold tracking-tight text-[#F7F3E8]">
              Interactive Classroom <span className="chalk-underline">Reimagined</span>
            </h2>
            <p className="text-[#F7F3E8]/70 text-sm md:text-base leading-relaxed">
              Real-time vector whiteboard, synchronized multi-page presentation, LiveKit audio/video, and interactive breakout rooms.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Left Column: Create Room (Hosts) */}
            <div className="flex flex-col justify-between space-y-6 bg-[#2A4A3B] p-8 rounded-2xl border border-white/10 shadow-lg relative overflow-hidden">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[#E8B84B]">
                  <BookOpen className="h-5 w-5" />
                  <span className="text-xs font-mono uppercase tracking-wider font-semibold">Teacher Studio</span>
                </div>
                <h3 className="text-2xl font-serif font-bold text-[#F7F3E8]">Host a Session</h3>
                <p className="text-[#F7F3E8]/70 text-sm leading-relaxed">
                  Start an active classroom room. Upload PDFs/presentations, annotate live, and manage student permissions.
                </p>
              </div>

              {user && !user.is_anonymous ? (
                <div className="space-y-4 pt-4">
                  <button
                    onClick={handleCreateRoom}
                    disabled={actionLoading}
                    className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#E8B84B] px-5 py-4 font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition disabled:opacity-50 text-base shadow-md"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    {actionLoading ? 'Creating Room…' : 'Create Room Studio'}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl bg-[#1E3A2F]/60 p-6 border border-white/10 space-y-4 text-center">
                  <p className="text-[#F7F3E8]/80 text-xs">
                    Sign in with a host account to initialize a new live room.
                  </p>
                  <Link
                    href="/login"
                    className="inline-block rounded-xl bg-[#E8B84B] px-5 py-2.5 text-xs font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition shadow-sm"
                  >
                    Host Sign In / Register
                  </Link>
                </div>
              )}
            </div>

            {/* Right Column: Join Room (Participants) */}
            <div className="flex flex-col justify-between space-y-6 bg-[#2A4A3B] p-8 rounded-2xl border border-white/10 shadow-lg">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[#E8B84B]">
                  <UserPlus className="h-5 w-5" />
                  <span className="text-xs font-mono uppercase tracking-wider font-semibold">Student Access</span>
                </div>
                <h3 className="text-2xl font-serif font-bold text-[#F7F3E8]">Join a Session</h3>
                <p className="text-[#F7F3E8]/70 text-sm leading-relaxed">
                  Enter your room code and display name to enter an ongoing live session.
                </p>
              </div>

              <form onSubmit={handleJoinRoom} className="space-y-4 pt-2">
                <div>
                  <label className="block text-xs font-mono font-semibold uppercase tracking-wider text-[#F7F3E8]/60 mb-1.5">
                    Room Code
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ABC-DEF"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    className="w-full rounded-xl bg-[#1E3A2F] border border-white/10 px-4 py-3.5 text-[#F7F3E8] placeholder-[#F7F3E8]/30 focus:border-[#E8B84B] focus:outline-none font-mono text-center tracking-widest text-lg uppercase shadow-inner"
                  />
                </div>

                <div>
                  <label className="block text-xs font-mono font-semibold uppercase tracking-wider text-[#F7F3E8]/60 mb-1.5">
                    Your Display Name
                  </label>
                  <input
                    type="text"
                    placeholder="Enter your name"
                    value={participantName}
                    onChange={(e) => setParticipantName(e.target.value)}
                    className="w-full rounded-xl bg-[#1E3A2F] border border-white/10 px-4 py-3 text-[#F7F3E8] placeholder-[#F7F3E8]/30 focus:border-[#E8B84B] focus:outline-none text-sm"
                  />
                </div>

                {error && <div className="text-xs font-semibold text-[#E86A4F] bg-[#1E3A2F] p-3 rounded-lg border border-[#E86A4F]/30">{error}</div>}

                <button
                  type="submit"
                  disabled={actionLoading}
                  className="w-full rounded-xl bg-[#F7F3E8] px-5 py-3.5 font-bold text-[#1E3A2F] hover:bg-white transition disabled:opacity-50 text-sm shadow-md"
                >
                  {actionLoading && !error ? 'Joining Session…' : 'Join Room'}
                </button>
              </form>
            </div>
          </div>

        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#1E3A2F] py-6 text-center text-xs font-mono text-[#F7F3E8]/40">
        &copy; {new Date().getFullYear()} ClassSync Chalkboard Studio. Built with Next.js, Supabase, and Yjs.
      </footer>
    </div>
  );
}
