'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { createClient } from '@/utils/supabase/client';

// Dynamically import Whiteboard — Fabric.js is client-only and large
const Whiteboard = dynamic(
  () => import('@/components/whiteboard/Whiteboard').then((m) => m.Whiteboard),
  { ssr: false, loading: () => <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">Loading whiteboard…</div> }
);
import {
  Shield,
  ShieldAlert,
  User,
  Users,
  Power,
  Lock,
  Unlock,
  ArrowLeft,
  UserX,
  WifiOff,
  Hand,
  MessageSquare,
  Layers,
  BarChart3,
  Copy,
  Check,
} from 'lucide-react';
import { VideoStrip } from '@/components/media/VideoStrip';
import { MediaBar } from '@/components/media/MediaBar';
import { useLiveKitRoom } from '@/components/media/hooks/useLiveKitRoom';
import { useRoomChat } from '@/components/chat/hooks/useRoomChat';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { useHandRaises } from '@/components/moderation/hooks/useHandRaises';
import { useBreakoutSession } from '@/components/breakout/hooks/useBreakoutSession';
import { BreakoutModal } from '@/components/breakout/BreakoutModal';
import { BreakoutActiveBar } from '@/components/breakout/BreakoutActiveBar';
import { BroadcastModal, BroadcastAlertBanner } from '@/components/breakout/BroadcastModal';
import { useSessionRecorder } from '@/components/recording/hooks/useSessionRecorder';
import { RecordingBadge } from '@/components/recording/RecordingBadge';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { useRoomPolls } from '@/components/polls/hooks/useRoomPolls';
import { PollModal } from '@/components/polls/PollModal';
import { PollBanner } from '@/components/polls/PollBanner';

// ─── Types ──────────────────────────────────────────────────────────────────

interface ParticipantRow {
  id: string;
  room_id: string;
  user_id: string;
  role: 'host' | 'co_host' | 'participant';
  can_edit: boolean;
  removed_by_host: boolean;
  joined_at: string;
  left_at: string | null;
  users: { name: string; is_anonymous: boolean } | null;
}

interface RoomRow {
  id: string;
  code: string;
  host_id: string;
  status: 'active' | 'ended';
}

// ─── Permission helpers (called on both client and server side) ──────────────

function canManageParticipants(p: ParticipantRow | null): boolean {
  return p?.role === 'host' || p?.role === 'co_host';
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function RoomPage() {
  const params = useParams();
  const router = useRouter();
  const supabase = createClient();
  const code = (params.code as string).toUpperCase();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removedBanner, setRemovedBanner] = useState(false);
  const [room, setRoom] = useState<RoomRow | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [currentParticipant, setCurrentParticipant] = useState<ParticipantRow | null>(null);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [activeTab, setActiveTab] = useState<'participants' | 'chat'>('participants');
  const [copiedCode, setCopiedCode] = useState(false);

  const handleCopyRoomCode = useCallback(() => {
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }).catch(() => {});
  }, [code]);

  const isAdmin = canManageParticipants(currentParticipant);
  const isHost = currentParticipant?.role === 'host';

  // ── Phase 5 Hook: Breakout Rooms ──────────────────────────────────────────
  const {
    isBreakoutActive,
    breakoutRooms,
    assignments,
    activeBreakoutRoom,
    effectiveRoomCode,
    sessionEndTime,
    broadcastAlert,
    isModalOpen,
    isBroadcastModalOpen,
    setIsModalOpen,
    setIsBroadcastModalOpen,
    startBreakoutSession,
    endBreakoutSession,
    broadcastToAll,
    hopToRoom,
  } = useBreakoutSession(room?.id, code, currentParticipant?.id, isAdmin);

  // ── Phase 4 Hooks: Audio/Video, Chat, Hand Raises ─────────────────────────
  const {
    isMicOn,
    isCameraOn,
    isSimulated,
    audioPlaybackBlocked,
    resumeAudio,
    participantsMedia,
    toggleMic,
    toggleCamera,
  } = useLiveKitRoom(effectiveRoomCode, room?.id ?? '');

  const {
    messages,
    unreadCount,
    sendMessage,
    setChatOpen,
  } = useRoomChat(effectiveRoomCode, currentUser, currentParticipant?.role);

  const {
    handRaises,
    isHandRaised,
    toggleHandRaise,
    lowerParticipantHand,
  } = useHandRaises(room?.id, currentParticipant?.id);

  // ── Phase 6 Hook: Session Recording ───────────────────────────────────────
  const {
    isRecording,
    isUploading,
    recordingSeconds,
    recordedSessionId,
    transcriptStatus,
    transcriptNotice,
    startRecording,
    stopRecording,
  } = useSessionRecorder(room?.id, code, participantsMedia);

  // ── Live Classroom Polls ──────────────────────────────────────────────────
  const {
    activePoll,
    votes,
    myVote,
    isPollModalOpen,
    setIsPollModalOpen,
    launchPoll,
    castVote,
    closePoll,
    clearPoll,
  } = useRoomPolls(code, currentUser?.id, isAdmin);

  // Sync unread counter status with chat panel open state
  useEffect(() => {
    setChatOpen(activeTab === 'chat');
  }, [activeTab, setChatOpen]);

  // Stable refs so interval/cleanup callbacks always see current values
  const roomRef = useRef<RoomRow | null>(null);
  const currentParticipantRef = useRef<ParticipantRow | null>(null);
  const currentUserRef = useRef<any>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingLeaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMarkedLeftRef = useRef(false);
  const moderationChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  useEffect(() => { roomRef.current = room; }, [room]);
  useEffect(() => { currentParticipantRef.current = currentParticipant; }, [currentParticipant]);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);

  const stopHeartbeat = useCallback(() => {
    if (heartbeatRef.current !== null) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
  }, []);

  // Trigger clean local exit when removed/kicked by host
  const triggerRemovedByHost = useCallback(async () => {
    if (hasMarkedLeftRef.current) return;
    hasMarkedLeftRef.current = true;
    stopHeartbeat();
    setRemovedBanner(true);
    await supabase.auth.signOut().catch(() => {});
    setTimeout(() => {
      router.push('/');
      router.refresh();
    }, 3500);
  }, [stopHeartbeat, supabase, router]);

  // ── Fetch active participants ─────────────────────────────────────────────

  const refreshParticipants = useCallback(
    async (roomId: string, callerId: string) => {
      const { data, error: fetchErr } = await supabase
        .from('participants')
        .select('*, users(name, is_anonymous)')
        .eq('room_id', roomId)
        .eq('removed_by_host', false)
        .is('left_at', null);

      if (fetchErr) {
        console.error('[ClassSync] refreshParticipants error:', fetchErr.message);
        return;
      }

      const activeList = (data as ParticipantRow[]) ?? [];
      setParticipants(activeList);

      // Refresh our own record from the server (role/can_edit may have changed)
      const mine = activeList.find((p) => p.user_id === callerId);
      if (mine) {
        setCurrentParticipant(mine);
      } else if (currentParticipantRef.current && !hasMarkedLeftRef.current) {
        // RLS hides our participant row when removed_by_host flips to true,
        // so double-check room_bans (which allows self-read) to detect removal.
        const { data: banRow } = await supabase
          .from('room_bans')
          .select('id')
          .eq('room_id', roomId)
          .eq('user_id', callerId)
          .maybeSingle();

        if (banRow) {
          await triggerRemovedByHost();
        }
      }
    },
    [supabase, triggerRemovedByHost]
  );

  // ── Heartbeat ─────────────────────────────────────────────────────────────

  const startHeartbeat = useCallback(
    (roomId: string, callerId: string) => {
      // Fire immediately, then every 15 s
      const beat = async () => {
        if (heartbeatRef.current === null) return;
        try {
          const { error: rpcErr } = await supabase.rpc('update_presence', {
            room_uuid: roomId,
          });
          if (rpcErr && heartbeatRef.current !== null) {
            console.warn('[ClassSync] heartbeat warning:', rpcErr.message);
          }
          // Periodically sync own participant state & ban status as fallback
          if (heartbeatRef.current !== null) {
            await refreshParticipants(roomId, callerId);
          }
        } catch {
          // Ignore network errors during page teardown/unmount
        }
      };

      beat();
      heartbeatRef.current = setInterval(beat, 15_000);
    },
    [supabase, refreshParticipants]
  );

  // ── Mark self as left (best-effort) ──────────────────────────────────────

  const markSelfLeft = useCallback(async () => {
    if (hasMarkedLeftRef.current) return;
    const p = currentParticipantRef.current;
    if (!p || p.left_at !== null) return;
    hasMarkedLeftRef.current = true;
    await supabase
      .from('participants')
      .update({ left_at: new Date().toISOString() })
      .match({ room_id: p.room_id, user_id: p.user_id });
  }, [supabase]);

  // ── Leave room (clean voluntary exit for any role) ────────────────────────

  const handleLeaveRoom = useCallback(async () => {
    stopHeartbeat();
    await markSelfLeft();
    await supabase.auth.signOut();
    router.push('/');
    router.refresh();
  }, [stopHeartbeat, markSelfLeft, supabase, router]);

  // ── End session (host explicit action) ───────────────────────────────────

  const handleEndSession = useCallback(async () => {
    const r = roomRef.current;
    const u = currentUserRef.current;
    if (!r || !u || r.host_id !== u.id) return;
    if (!confirm('End this session for everyone?')) return;

    stopHeartbeat();

    // Mark room ended — the trigger will mark remaining participants left
    const { error: roomErr } = await supabase
      .from('rooms')
      .update({ status: 'ended' })
      .eq('id', r.id);

    if (roomErr) {
      console.error('[ClassSync] end session error:', roomErr.message);
      alert('Failed to end session: ' + roomErr.message);
      return;
    }

    // Mark self left, then sign out
    await markSelfLeft();
    await supabase.auth.signOut();
    router.push('/');
    router.refresh();
  }, [stopHeartbeat, markSelfLeft, supabase, router]);

  // ── Kick a participant ────────────────────────────────────────────────────

  const handleKick = useCallback(
    async (target: ParticipantRow) => {
      const me = currentParticipantRef.current;
      if (!canManageParticipants(me)) return;
      // Priority 0 Security: No one can kick the room host
      if (target.role === 'host') return;
      // Co-hosts cannot kick other co-hosts
      if (me?.role === 'co_host' && target.role === 'co_host') return;

      if (!confirm(`Remove "${target.users?.name}" from this room?`)) return;

      const r = roomRef.current;
      if (!r) return;

      // 1. Set left_at + removed_by_host on target
      const { error: kickErr } = await supabase
        .from('participants')
        .update({
          left_at: new Date().toISOString(),
          removed_by_host: true,
        })
        .eq('id', target.id);

      if (kickErr) {
        console.error('[ClassSync] kick error:', kickErr.message);
        alert('Failed to remove participant: ' + kickErr.message);
        return;
      }

      // 2. Insert ban record (user_id + display name soft-ban)
      const banPayload: Record<string, unknown> = { room_id: r.id };
      if (target.user_id) banPayload.user_id = target.user_id;
      if (target.users?.name) banPayload.banned_display_name = target.users.name;

      const { error: banErr } = await supabase
        .from('room_bans')
        .upsert(banPayload, { onConflict: 'room_id,user_id' });

      if (banErr) {
        console.error('[ClassSync] ban insert error:', banErr.message);
      }

      // 3. Broadcast immediate kick signal (bypasses RLS SELECT suppression on postgres_changes)
      if (moderationChannelRef.current) {
        await moderationChannelRef.current.send({
          type: 'broadcast',
          event: 'participant:kicked',
          payload: { participantId: target.id, userId: target.user_id },
        });
      }

      // Remove from local roster immediately
      setParticipants((prev) => prev.filter((p) => p.id !== target.id));
    },
    [supabase]
  );

  // ── Toggle edit permission ────────────────────────────────────────────────

  const handleToggleEdit = useCallback(
    async (target: ParticipantRow) => {
      const me = currentParticipantRef.current;
      if (!canManageParticipants(me)) return;
      // Priority 0 Security: No one can alter the host's permissions
      if (target.role === 'host') return;

      const nextCanEdit = !target.can_edit;
      const { error } = await supabase
        .from('participants')
        .update({ can_edit: nextCanEdit })
        .eq('id', target.id);
      if (error) {
        console.error('[ClassSync] toggleEdit error:', error.message);
        alert('Failed to update edit permission: ' + error.message);
        return;
      }

      if (moderationChannelRef.current) {
        await moderationChannelRef.current.send({
          type: 'broadcast',
          event: 'participant:updated',
          payload: {
            participantId: target.id,
            userId: target.user_id,
            can_edit: nextCanEdit,
          },
        });
      }
    },
    [supabase]
  );

  // ── Toggle co-host role ───────────────────────────────────────────────────

  const handleToggleCoHost = useCallback(
    async (target: ParticipantRow) => {
      // Priority 0 Security: ONLY the room host can manage co-host roles
      if (currentParticipantRef.current?.role !== 'host') return;
      if (target.role === 'host') return;

      const newRole = target.role === 'co_host' ? 'participant' : 'co_host';
      const nextCanEdit = newRole === 'co_host';
      const { error } = await supabase
        .from('participants')
        .update({ role: newRole, can_edit: nextCanEdit })
        .eq('id', target.id);
      if (error) {
        console.error('[ClassSync] toggleCoHost error:', error.message);
        alert('Failed to update role: ' + error.message);
        return;
      }

      if (moderationChannelRef.current) {
        await moderationChannelRef.current.send({
          type: 'broadcast',
          event: 'participant:updated',
          payload: {
            participantId: target.id,
            userId: target.user_id,
            role: newRole,
            can_edit: nextCanEdit,
          },
        });
      }
    },
    [supabase]
  );

  // ── Main initialization ───────────────────────────────────────────────────

  useEffect(() => {
    // Cancel any deferred leave from a StrictMode/Fast Refresh cleanup on the same instance
    if (pendingLeaveTimerRef.current !== null) {
      clearTimeout(pendingLeaveTimerRef.current);
      pendingLeaveTimerRef.current = null;
    }
    hasMarkedLeftRef.current = false;

    // isCancelled guards against React StrictMode's double-invocation race:
    // If the cleanup function fires before the async init() reaches the channel
    // creation lines, the stale execution bails here instead of subscribing an
    // already-subscribed channel (which throws "cannot add postgres_changes
    // callbacks after subscribe()").
    let isCancelled = false;
    let roomChannel: ReturnType<typeof supabase.channel> | null = null;
    let participantsChannel: ReturnType<typeof supabase.channel> | null = null;
    let selfChannel: ReturnType<typeof supabase.channel> | null = null;
    let moderationChannel: ReturnType<typeof supabase.channel> | null = null;

    async function init() {
      try {
        // 1. Verify session
        const { data: { user }, error: userErr } = await supabase.auth.getUser();
        if (isCancelled) return;
        if (userErr || !user) throw new Error('You must be signed in to access this room.');
        setCurrentUser(user);

        // 2. Fetch room (sanitize child breakout codes if present e.g. CODE-b-12345678 -> CODE)
        const parentCode = code.split('-b-')[0].split('-B-')[0];
        const { data: roomData, error: roomErr } = await supabase
          .from('rooms')
          .select('id, code, host_id, status')
          .eq('code', parentCode)
          .single();

        if (isCancelled) return;
        if (roomErr || !roomData) throw new Error('Room not found. Check the code and try again.');
        if (roomData.status === 'ended') throw new Error('This session has already ended.');

        setRoom(roomData as RoomRow);

        // 2b. Check if caller is already banned from this room (e.g. kicked & refreshed)
        const { data: existingBan } = await supabase
          .from('room_bans')
          .select('id')
          .eq('room_id', roomData.id)
          .eq('user_id', user.id)
          .maybeSingle();

        if (isCancelled) return;
        if (existingBan) {
          await triggerRemovedByHost();
          setLoading(false);
          return;
        }

        // 3. Upsert participant record (handles both first-join and rejoin)
        const isHost = roomData.host_id === user.id;
        const { data: partData, error: partErr } = await supabase
          .from('participants')
          .upsert(
            {
              room_id: roomData.id,
              user_id: user.id,
              role: isHost ? 'host' : 'participant',
              can_edit: isHost,
              left_at: null,
              last_seen_at: new Date().toISOString(),
            },
            { onConflict: 'room_id,user_id' }
          )
          .select('*, users(name, is_anonymous)')
          .single();

        if (isCancelled) return;
        if (partErr) throw new Error('Failed to join room: ' + partErr.message);
        setCurrentParticipant(partData as ParticipantRow);

        // 4. Fetch all active participants
        await refreshParticipants(roomData.id, user.id);
        if (isCancelled) return;

        // 5. Start heartbeat
        startHeartbeat(roomData.id, user.id);

        // ── Realtime: room status (host ends session or trigger ends it) ──
        roomChannel = supabase
          .channel(`room_status:${roomData.id}`)
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomData.id}` },
            (payload) => {
              const updated = payload.new as RoomRow;
              setRoom(updated);
              if (updated.status === 'ended') {
                stopHeartbeat();
                setError('This session has ended.');
                setTimeout(() => { router.push('/'); router.refresh(); }, 3000);
              }
            }
          )
          .subscribe();

        // ── Realtime: participant list changes ────────────────────────────
        participantsChannel = supabase
          .channel(`room_participants:${roomData.id}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'participants', filter: `room_id=eq.${roomData.id}` },
            () => refreshParticipants(roomData.id, user.id)
          )
          .subscribe();

        // ── Realtime: watch OWN participant row for removal ───────────────
        selfChannel = supabase
          .channel(`self_participant:${partData.id}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'participants',
              filter: `id=eq.${partData.id}`,
            },
            async (payload) => {
              const updated = payload.new as ParticipantRow;
              if (updated.removed_by_host === true) {
                await triggerRemovedByHost();
                return;
              }
              // Role or permission change — merge own record preserving nested users
              setCurrentParticipant((prev) =>
                prev ? { ...prev, ...updated, users: prev.users } : updated
              );
            }
          )
          .subscribe();

        // ── Realtime Broadcast: instant moderation (kick + role/edit revoke) ──
        moderationChannel = supabase
          .channel(`room_moderation:${roomData.id}`)
          .on('broadcast', { event: 'participant:kicked' }, async ({ payload }) => {
            if (
              payload?.userId === user.id ||
              payload?.participantId === partData.id
            ) {
              await triggerRemovedByHost();
            } else {
              await refreshParticipants(roomData.id, user.id);
            }
          })
          .on('broadcast', { event: 'participant:updated' }, async ({ payload }) => {
            if (
              payload?.userId === user.id ||
              payload?.participantId === partData.id
            ) {
              setCurrentParticipant((prev) =>
                prev
                  ? {
                      ...prev,
                      role: payload.role ?? prev.role,
                      can_edit:
                        typeof payload.can_edit === 'boolean'
                          ? payload.can_edit
                          : prev.can_edit,
                    }
                  : prev
              );
            }
            await refreshParticipants(roomData.id, user.id);
          })
          .subscribe();
        moderationChannelRef.current = moderationChannel;

        setLoading(false);
      } catch (err: any) {
        if (isCancelled) return;
        console.error('[ClassSync] init error:', err.message);
        setError(err.message ?? 'Failed to load room.');
        setLoading(false);
      }
    }

    init();

    // ── Cleanup on unmount / route change ────────────────────────────────
    return () => {
      isCancelled = true; // prevent stale async init() from creating channels
      stopHeartbeat();
      // Defer markSelfLeft slightly so React StrictMode / Fast Refresh remounts
      // cancel it instead of firing on_participant_left and ending a fresh room.
      if (!hasMarkedLeftRef.current) {
        pendingLeaveTimerRef.current = setTimeout(() => {
          pendingLeaveTimerRef.current = null;
          markSelfLeft();
        }, 100);
      }
      if (roomChannel) supabase.removeChannel(roomChannel);
      if (participantsChannel) supabase.removeChannel(participantsChannel);
      if (selfChannel) supabase.removeChannel(selfChannel);
      if (moderationChannel) supabase.removeChannel(moderationChannel);
      moderationChannelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);


  // ── beforeunload: best-effort for tab close / crash ──────────────────────
  useEffect(() => {
    const handler = () => {
      stopHeartbeat();
      // sendBeacon is the only reliable way to fire a request during page unload.
      // We POST to our own API route (which uses the service role key server-side)
      // because: (1) sendBeacon cannot send PATCH, (2) Supabase REST requires
      // an auth JWT which isn't available during beacon — a server-side route
      // bypasses both constraints.
      const p = currentParticipantRef.current;
      // Do not mark the host left on beforeunload (page refresh / dev HMR reload)
      // because the DB trigger ends the entire room immediately when the host leaves.
      // Hosts exit via End Session or are timed out by update_presence if disconnected.
      if (!p || p.role === 'host') return;
      const body = JSON.stringify({ roomId: p.room_id, userId: p.user_id });
      navigator.sendBeacon(
        '/api/room/leave',
        new Blob([body], { type: 'application/json' })
      );
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [stopHeartbeat]);

  // ─── Render ──────────────────────────────────────────────────────────────

  if (removedBanner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#1E3A2F] px-4">
        <div className="w-full max-w-md bg-[#2A4A3B] p-8 rounded-2xl shadow-xl border border-white/10 text-center space-y-4">
          <div className="h-12 w-12 rounded-full bg-[#E86A4F]/20 flex items-center justify-center mx-auto">
            <UserX className="h-6 w-6 text-[#E86A4F]" />
          </div>
          <h2 className="text-2xl font-serif font-bold text-[#F7F3E8]">You Were Removed</h2>
          <p className="text-[#F7F3E8]/70 text-sm">
            The host has removed you from this session. You will be redirected shortly.
          </p>
          <div className="h-1.5 w-full bg-[#1E3A2F] rounded-full overflow-hidden">
            <div className="h-full bg-[#E86A4F] rounded-full animate-[shrink_3.5s_linear_forwards]" />
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#1E3A2F]">
        <div className="text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E8B84B] border-t-transparent mx-auto" />
          <p className="mt-4 text-[#F7F3E8] font-mono text-sm">Entering room…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#1E3A2F] px-4">
        <div className="w-full max-w-md bg-[#2A4A3B] p-8 rounded-2xl shadow-xl border border-white/10 text-center space-y-4">
          <div className="h-12 w-12 rounded-full bg-[#E8B84B]/20 flex items-center justify-center mx-auto">
            <WifiOff className="h-6 w-6 text-[#E8B84B]" />
          </div>
          <h2 className="text-2xl font-serif font-bold text-[#F7F3E8]">Session Error</h2>
          <p className="text-[#F7F3E8]/70 text-sm">{error}</p>
          <button
            onClick={() => { router.push('/'); router.refresh(); }}
            className="w-full rounded-xl bg-[#E8B84B] px-4 py-2.5 text-sm font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition shadow-md"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-[#1E3A2F] font-sans text-[#F7F3E8] overflow-hidden selection:bg-[#E8B84B] selection:text-[#1E3A2F]">
      {/* ── Floating Broadcast Alert Banner ─────────────────────────────── */}
      <BroadcastAlertBanner alert={broadcastAlert} />

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between border-b border-white/10 bg-[#1E3A2F] px-6 py-3 shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-xl bg-[#2A4A3B] border border-white/10 flex items-center justify-center text-[#E8B84B] font-serif font-bold text-lg shadow-inner">
            C
          </div>
          <div>
            <h1 className="text-base font-serif font-bold text-[#F7F3E8] leading-tight">
              Class<span className="text-[#E8B84B]">Sync</span>
            </h1>
            <p className="text-xs text-[#F7F3E8]/60 flex items-center gap-1.5">
              Room&nbsp;
              <span className="font-mono font-bold text-[#E8B84B] bg-[#2A4A3B] px-1.5 py-0.5 rounded text-[11px] border border-white/10">{effectiveRoomCode}</span>
              <button
                type="button"
                onClick={handleCopyRoomCode}
                title={copiedCode ? 'Copied!' : `Copy room code (${code})`}
                className="inline-flex items-center justify-center h-5 w-5 rounded-md bg-[#2A4A3B] border border-white/10 text-[#F7F3E8]/70 hover:text-[#E8B84B] hover:border-[#E8B84B]/40 transition"
              >
                {copiedCode ? (
                  <Check className="h-3 w-3 text-[#22c55e]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
              &nbsp;·&nbsp;
              <span className="capitalize text-[#F7F3E8]/80 font-medium">{currentParticipant?.role.replace('_', '-')}</span>
              &nbsp;·&nbsp;
              <span className={currentParticipant?.can_edit ? 'text-[#22c55e] font-semibold' : 'text-[#E8B84B] font-semibold'}>
                {currentParticipant?.can_edit ? 'Can draw' : 'View only'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <ThemeToggle />
          {/* Live Recording Badge */}
          <RecordingBadge
            isRecording={isRecording}
            isUploading={isUploading}
            recordingSeconds={recordingSeconds}
            recordedSessionId={recordedSessionId}
            transcriptStatus={transcriptStatus}
            transcriptNotice={transcriptNotice}
          />

          {isAdmin && (
            <>
              <button
                onClick={() => setIsPollModalOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-[#2A4A3B] border border-white/10 text-[#E8B84B] px-3.5 py-2 text-xs font-bold hover:bg-[#345c4a] transition shadow-sm"
              >
                <BarChart3 className="h-4 w-4" /> Polls
              </button>
              <button
                onClick={() => setIsModalOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-[#2A4A3B] border border-white/10 text-[#E8B84B] px-3.5 py-2 text-xs font-bold hover:bg-[#345c4a] transition shadow-sm"
              >
                <Layers className="h-4 w-4" /> Breakout Rooms
              </button>
            </>
          )}

          <div className="flex items-center gap-1.5 rounded-xl bg-[#2A4A3B] border border-white/10 px-3 py-1.5 text-xs font-mono font-bold text-[#F7F3E8]">
            <Users className="h-3.5 w-3.5 text-[#E8B84B]" />
            {participants.length}
          </div>

          {isHost ? (
            <button
              onClick={handleEndSession}
              className="flex items-center gap-1.5 rounded-xl bg-[#E86A4F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#e0563b] transition shadow-md"
            >
              <Power className="h-4 w-4" /> End Session
            </button>
          ) : (
            <button
              onClick={handleLeaveRoom}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#2A4A3B] px-3.5 py-2 text-xs font-bold text-[#F7F3E8] hover:bg-[#345c4a] transition shadow-sm"
            >
              <ArrowLeft className="h-4 w-4 text-[#E86A4F]" /> Leave
            </button>
          )}
        </div>
      </header>

      {/* ── Active Breakout Session Banner ──────────────────────────────── */}
      {isBreakoutActive && (
        <div className="px-4 pt-3 shrink-0">
          <BreakoutActiveBar
            activeBreakoutRoom={activeBreakoutRoom}
            breakoutRooms={breakoutRooms}
            assignments={assignments}
            participants={participants}
            sessionEndTime={sessionEndTime}
            isAdmin={isAdmin}
            onHopToRoom={hopToRoom}
            onOpenBroadcast={() => setIsBroadcastModalOpen(true)}
            onEndBreakouts={endBreakoutSession}
          />
        </div>
      )}

      {/* ── Live Poll Banner ────────────────────────────────────────────── */}
      {activePoll && (
        <div className="px-4 pt-3 shrink-0">
          <PollBanner
            poll={activePoll}
            votes={votes}
            myVote={myVote}
            isAdmin={isAdmin}
            onVote={castVote}
            onClosePoll={closePoll}
            onClearPoll={clearPoll}
          />
        </div>
      )}

      {/* ── Body ───────────────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden p-4 gap-4">

        {/* Left Column: Video Strip + Whiteboard + Media Bar */}
        <div className="flex flex-col flex-1 gap-3 overflow-hidden">
          {/* LiveKit Video Strip */}
          <VideoStrip
            participants={participants}
            currentUserId={currentUser?.id}
            participantsMedia={participantsMedia}
            isMicOn={isMicOn}
            isCameraOn={isCameraOn}
            isSimulated={isSimulated}
            audioPlaybackBlocked={audioPlaybackBlocked}
            onEnableAudio={resumeAudio}
          />

          {/* Whiteboard — live Yjs-powered collaborative canvas (keyed per room/breakout for isolation) */}
          <Whiteboard
            key={effectiveRoomCode}
            roomCode={effectiveRoomCode}
            roomId={room?.id ?? ''}
            participantId={currentParticipant?.id ?? ''}
            canEdit={currentParticipant?.can_edit ?? false}
            role={(currentParticipant?.role ?? 'participant') as 'host' | 'co_host' | 'participant'}
            displayName={currentUser?.user_metadata?.display_name ?? 'Guest'}
          />

          {/* Media Control Dock */}
          <MediaBar
            isMicOn={isMicOn}
            isCameraOn={isCameraOn}
            isHandRaised={isHandRaised}
            isChatOpen={activeTab === 'chat'}
            unreadChatCount={unreadCount}
            isHost={isHost}
            isAdmin={isAdmin}
            isRecording={isRecording}
            isUploading={isUploading}
            onToggleMic={toggleMic}
            onToggleCamera={toggleCamera}
            onToggleHandRaise={toggleHandRaise}
            onToggleChat={() => setActiveTab((tab) => (tab === 'chat' ? 'participants' : 'chat'))}
            onToggleRecord={() => (isRecording ? stopRecording() : startRecording())}
            onLeaveRoom={handleLeaveRoom}
            onEndSession={handleEndSession}
          />
        </div>

        {/* ── Tabbed Sidebar: Participants & In-Room Chat ─────────────────── */}
        <aside className="w-80 flex flex-col rounded-2xl bg-[#2A4A3B] shadow-xl border border-white/10 overflow-hidden shrink-0">
          <div className="flex border-b border-white/10 bg-[#1E3A2F]/60 shrink-0 select-none">
            <button
              onClick={() => setActiveTab('participants')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold transition border-b-2 ${
                activeTab === 'participants'
                  ? 'border-[#E8B84B] text-[#E8B84B] bg-[#2A4A3B]'
                  : 'border-transparent text-[#F7F3E8]/60 hover:text-[#F7F3E8]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Participants ({participants.length})
              {handRaises.length > 0 && (
                <span className="bg-[#E8B84B] text-[#1E3A2F] text-[10px] font-extrabold px-1.5 py-0.5 rounded-full animate-pulse">
                  {handRaises.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('chat')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold transition border-b-2 relative ${
                activeTab === 'chat'
                  ? 'border-[#E8B84B] text-[#E8B84B] bg-[#2A4A3B]'
                  : 'border-transparent text-[#F7F3E8]/60 hover:text-[#F7F3E8]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Chat
              {unreadCount > 0 && activeTab !== 'chat' && (
                <span className="bg-[#E86A4F] text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-full">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>

          {activeTab === 'chat' ? (
            <ChatPanel
              messages={messages}
              currentUserId={currentUser?.id}
              onSendMessage={sendMessage}
            />
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {participants.map((p) => {
                const isMe = p.user_id === currentUser?.id;
                const isTargetHost = p.role === 'host';
                const isTargetCoHost = p.role === 'co_host';
                const hasRaisedHand = handRaises.some(
                  (hr) => hr.participant_id === p.id && hr.status === 'pending'
                );

                return (
                  <div key={p.id} className="flex items-center justify-between px-3.5 py-3 hover:bg-[#1E3A2F]/40 transition group">

                    {/* Avatar + name + hand raise badge */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0 h-8 w-8 rounded-full bg-[#1E3A2F] border border-white/10 flex items-center justify-center text-[#F7F3E8]">
                        <User className="h-3.5 w-3.5 text-[#F7F3E8]/70" />
                        {isTargetHost && (
                          <span className="absolute -top-1 -right-1 bg-[#E8B84B] text-[#1E3A2F] rounded-full p-0.5 border border-[#2A4A3B]">
                            <Shield className="h-2 w-2 fill-current" />
                          </span>
                        )}
                        {isTargetCoHost && (
                          <span className="absolute -top-1 -right-1 bg-blue-400 text-[#1E3A2F] rounded-full p-0.5 border border-[#2A4A3B]">
                            <Shield className="h-2 w-2 fill-current" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-[#F7F3E8] truncate">
                            {p.users?.name ?? 'Guest'}
                            {isMe && <span className="ml-1 text-[10px] font-mono text-[#E8B84B]">(you)</span>}
                          </p>
                          {hasRaisedHand && (
                            <span
                              title="Hand is raised"
                              className="inline-flex items-center gap-0.5 bg-[#E8B84B] text-[#1E3A2F] px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 animate-bounce"
                            >
                              <Hand className="h-2.5 w-2.5" /> Hand
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] font-mono text-[#F7F3E8]/50 capitalize">{p.role.replace('_', '-')}</p>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      {/* Host action to lower hand */}
                      {isAdmin && hasRaisedHand && (
                        <button
                          onClick={() => lowerParticipantHand(p.id)}
                          title="Lower participant hand"
                          className="rounded p-1 text-[#E8B84B] hover:bg-white/10 transition"
                        >
                          <Hand className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {/* Edit permission toggle */}
                      {isAdmin && !isTargetHost && !isMe ? (
                        <button
                          onClick={() => handleToggleEdit(p)}
                          title={p.can_edit ? 'Revoke edit' : 'Grant edit'}
                          className={`rounded p-1 transition ${
                            p.can_edit
                              ? 'text-[#22c55e] hover:bg-green-500/10'
                              : 'text-[#F7F3E8]/40 hover:text-[#F7F3E8] hover:bg-white/10'
                          }`}
                        >
                          {p.can_edit ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        </button>
                      ) : (
                        !isMe && (
                          <span className={`p-1 ${p.can_edit ? 'text-[#22c55e]' : 'text-[#F7F3E8]/30'}`}>
                            {p.can_edit ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          </span>
                        )
                      )}

                      {/* Co-host promotion (host only) */}
                      {isHost && !isMe && !isTargetHost && (
                        <button
                          onClick={() => handleToggleCoHost(p)}
                          title={isTargetCoHost ? 'Demote from co-host' : 'Promote to co-host'}
                          className={`rounded p-1 transition ${
                            isTargetCoHost
                              ? 'text-blue-400 hover:bg-blue-400/10'
                              : 'text-[#F7F3E8]/30 hover:text-blue-400 hover:bg-blue-400/10'
                          }`}
                        >
                          <Shield className={`h-3.5 w-3.5 ${isTargetCoHost ? 'fill-current' : ''}`} />
                        </button>
                      )}

                      {/* Kick / remove (admin only, not self, not other host) */}
                      {isAdmin && !isMe && !isTargetHost && (
                        <button
                          onClick={() => handleKick(p)}
                          title="Remove from room"
                          className="rounded p-1 text-[#F7F3E8]/30 hover:text-[#E86A4F] hover:bg-[#E86A4F]/10 transition opacity-0 group-hover:opacity-100"
                        >
                          <UserX className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* ── Breakout Creation Modal ─────────────────────────────────────── */}
      <BreakoutModal
        isOpen={isModalOpen}
        participants={participants}
        onClose={() => setIsModalOpen(false)}
        onStart={startBreakoutSession}
      />

      {/* ── Host Broadcast Modal ────────────────────────────────────────── */}
      <BroadcastModal
        isOpen={isBroadcastModalOpen}
        onClose={() => setIsBroadcastModalOpen(false)}
        onSend={(msg) => broadcastToAll(msg, currentUser?.user_metadata?.display_name || 'Host')}
      />

      {/* ── Live Poll Creation Modal ────────────────────────────────────── */}
      <PollModal
        isOpen={isPollModalOpen}
        onClose={() => setIsPollModalOpen(false)}
        onLaunch={(q, opts) =>
          launchPoll(q, opts, currentUser?.user_metadata?.display_name || 'Host')
        }
      />
    </div>
  );
}
