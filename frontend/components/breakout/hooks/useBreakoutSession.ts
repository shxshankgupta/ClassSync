'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';

export interface BreakoutRoom {
  id: string;
  parent_room_id: string;
  label: string;
  is_active: boolean;
  duration_minutes: number | null;
  created_at: string;
}

export interface BreakoutAssignment {
  breakout_room_id: string;
  participant_id: string;
}

export interface BreakoutBroadcast {
  id: string;
  message: string;
  senderName: string;
  timestamp: string;
}

export function useBreakoutSession(
  parentRoomId?: string,
  parentRoomCode?: string,
  currentParticipantId?: string,
  isAdmin?: boolean
) {
  const [breakoutRooms, setBreakoutRooms] = useState<BreakoutRoom[]>([]);
  const [assignments, setAssignments] = useState<BreakoutAssignment[]>([]);
  const [currentBreakoutId, setCurrentBreakoutId] = useState<string | null>(null);
  const [sessionEndTime, setSessionEndTime] = useState<number | null>(null);
  const [broadcastAlert, setBroadcastAlert] = useState<BreakoutBroadcast | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);

  const supabase = createClient();
  const alertTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Stable ref to the subscribed breakout channel so broadcast actions can send on it
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  // Active breakout room for this participant
  const myAssignedBreakout = breakoutRooms.find((r) =>
    assignments.some(
      (a) => a.breakout_room_id === r.id && a.participant_id === currentParticipantId
    )
  );

  // Active room being viewed (host can hop, participant follows assignment)
  const activeBreakoutRoom = breakoutRooms.find((r) => r.id === currentBreakoutId);

  // Effective whiteboard & LiveKit room context
  const effectiveRoomCode = activeBreakoutRoom
    ? `${parentRoomCode}-b-${activeBreakoutRoom.id.slice(0, 8)}`
    : parentRoomCode || '';

  // ── Fetch Breakout State ───────────────────────────────────────────────────
  const fetchBreakoutState = useCallback(async () => {
    if (!parentRoomId) return;

    // 1. Fetch active breakout rooms
    const { data: rooms, error: roomsErr } = await supabase
      .from('breakout_rooms')
      .select('*')
      .eq('parent_room_id', parentRoomId)
      .eq('is_active', true);

    if (roomsErr || !rooms || rooms.length === 0) {
      setBreakoutRooms([]);
      setAssignments([]);
      setCurrentBreakoutId(null);
      setSessionEndTime(null);
      return;
    }

    const activeRooms = rooms as BreakoutRoom[];
    setBreakoutRooms(activeRooms);

    // 2. Fetch assignments for these rooms
    const roomIds = activeRooms.map((r) => r.id);
    const { data: assigns, error: assignErr } = await supabase
      .from('breakout_assignments')
      .select('*')
      .in('breakout_room_id', roomIds);

    if (!assignErr && assigns) {
      setAssignments(assigns as BreakoutAssignment[]);

      // Auto-assign non-admin participants to their room
      const myAssignment = (assigns as BreakoutAssignment[]).find(
        (a) => a.participant_id === currentParticipantId
      );
      if (myAssignment) {
        setCurrentBreakoutId(myAssignment.breakout_room_id);
      }
    }

    // Set duration timer if configured
    if (activeRooms[0]?.duration_minutes) {
      const createdAt = new Date(activeRooms[0].created_at).getTime();
      const durationMs = activeRooms[0].duration_minutes * 60 * 1000;
      setSessionEndTime(createdAt + durationMs);
    }
  }, [parentRoomId, currentParticipantId, supabase]);

  // ── Realtime Breakout Channel ──────────────────────────────────────────────
  useEffect(() => {
    if (!parentRoomId) return;
    fetchBreakoutState();

    const channel = supabase.channel(`room:${parentRoomId}:breakout`);
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'breakout:started' }, () => {
        fetchBreakoutState();
      })
      .on('broadcast', { event: 'breakout:ended' }, () => {
        setBreakoutRooms([]);
        setAssignments([]);
        setCurrentBreakoutId(null);
        setSessionEndTime(null);
      })
      .on('broadcast', { event: 'breakout:broadcast' }, ({ payload }: { payload: BreakoutBroadcast }) => {
        setBroadcastAlert(payload);
        if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
        alertTimeoutRef.current = setTimeout(() => {
          setBroadcastAlert(null);
        }, 8000);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
      if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
    };
  }, [parentRoomId, fetchBreakoutState, supabase]);

  // ── Host Actions ───────────────────────────────────────────────────────────

  const startBreakoutSession = useCallback(
    async ({
      roomCount,
      durationMinutes,
      participantsList,
      manualAssignments,
    }: {
      roomCount: number;
      durationMinutes?: number;
      participantsList: { id: string; role: string }[];
      manualAssignments?: Record<string, number>;
    }) => {
      if (!parentRoomId || !isAdmin) return;

      // Deactivate any stale active breakout rooms before creating new ones
      await supabase
        .from('breakout_rooms')
        .update({ is_active: false })
        .eq('parent_room_id', parentRoomId)
        .eq('is_active', true);

      // 1. Create breakout rooms in DB
      const roomsToInsert = Array.from({ length: roomCount }, (_, i) => ({
        parent_room_id: parentRoomId,
        label: `Room ${i + 1}`,
        is_active: true,
        duration_minutes: durationMinutes || null,
      }));

      const { data: createdRooms, error: createErr } = await supabase
        .from('breakout_rooms')
        .insert(roomsToInsert)
        .select();

      if (createErr || !createdRooms) {
        throw new Error(createErr?.message || 'Failed to create breakout rooms');
      }

      // 2. Assign eligible participants (manual mapping if provided, else round-robin)
      const eligible = participantsList.filter((p) => p.role === 'participant');
      const assignmentsToInsert: { breakout_room_id: string; participant_id: string }[] = [];

      eligible.forEach((p, idx) => {
        const requestedIdx = manualAssignments?.[p.id];
        const roomIdx =
          typeof requestedIdx === 'number' && requestedIdx >= 0 && requestedIdx < createdRooms.length
            ? requestedIdx
            : idx % createdRooms.length;
        const assignedRoom = createdRooms[roomIdx];
        assignmentsToInsert.push({
          breakout_room_id: assignedRoom.id,
          participant_id: p.id,
        });
      });

      if (assignmentsToInsert.length > 0) {
        await supabase.from('breakout_assignments').insert(assignmentsToInsert);
      }

      // 3. Broadcast to all peers via the already-subscribed channel
      if (channelRef.current) {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'breakout:started',
          payload: { roomCount },
        });
      }

      fetchBreakoutState();
      setIsModalOpen(false);
    },
    [parentRoomId, isAdmin, fetchBreakoutState, supabase]
  );

  const endBreakoutSession = useCallback(async () => {
    if (!parentRoomId || !isAdmin) return;

    await supabase
      .from('breakout_rooms')
      .update({ is_active: false })
      .eq('parent_room_id', parentRoomId)
      .eq('is_active', true);

    if (channelRef.current) {
      await channelRef.current.send({
        type: 'broadcast',
        event: 'breakout:ended',
        payload: {},
      });
    }

    setBreakoutRooms([]);
    setAssignments([]);
    setCurrentBreakoutId(null);
    setSessionEndTime(null);
  }, [parentRoomId, isAdmin, supabase]);

  // Auto-recall participants back to main room when countdown timer expires
  useEffect(() => {
    if (!isAdmin || breakoutRooms.length === 0 || sessionEndTime === null) return;
    const remainingMs = Math.max(0, sessionEndTime - Date.now());
    const timer = setTimeout(() => {
      endBreakoutSession();
    }, remainingMs);
    return () => clearTimeout(timer);
  }, [isAdmin, breakoutRooms.length, sessionEndTime, endBreakoutSession]);

  const broadcastToAll = useCallback(
    async (message: string, senderName: string) => {
      if (!parentRoomId || !isAdmin) return;

      const payload: BreakoutBroadcast = {
        id: crypto.randomUUID(),
        message,
        senderName,
        timestamp: new Date().toISOString(),
      };

      if (channelRef.current) {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'breakout:broadcast',
          payload,
        });
      }

      setBroadcastAlert(payload);
      setIsBroadcastModalOpen(false);
    },
    [parentRoomId, isAdmin, supabase]
  );

  const hopToRoom = useCallback((breakoutId: string | null) => {
    setCurrentBreakoutId(breakoutId);
  }, []);

  return {
    isBreakoutActive: breakoutRooms.length > 0,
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
  };
}
