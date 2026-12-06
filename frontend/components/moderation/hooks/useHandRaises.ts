'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';

export interface HandRaise {
  id: string;
  room_id: string;
  participant_id: string;
  status: 'pending' | 'approved' | 'denied';
  created_at: string;
}

export function useHandRaises(roomId?: string, currentParticipantId?: string) {
  const [handRaises, setHandRaises] = useState<HandRaise[]>([]);
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>['channel']> | null>(null);

  const isHandRaised = handRaises.some(
    (hr) => hr.participant_id === currentParticipantId && hr.status === 'pending'
  );

  const fetchHandRaises = useCallback(async () => {
    if (!roomId) return;
    const supabase = createClient();
    const { data, error } = await supabase
      .from('hand_raises')
      .select('*')
      .eq('room_id', roomId)
      .eq('status', 'pending');

    if (!error && data) {
      setHandRaises(data as HandRaise[]);
    }
  }, [roomId]);

  useEffect(() => {
    if (!roomId) return;
    fetchHandRaises();

    const supabase = createClient();
    const channel = supabase
      .channel(`room:${roomId}:hand_raises`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'hand_raises',
          filter: `room_id=eq.${roomId}`,
        },
        () => {
          fetchHandRaises();
        }
      )
      .on('broadcast', { event: 'hand_raise_change' }, () => {
        fetchHandRaises();
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomId, fetchHandRaises]);

  const toggleHandRaise = useCallback(async () => {
    if (!roomId || !currentParticipantId) return;
    const supabase = createClient();

    if (isHandRaised) {
      // Lower own hand
      await supabase
        .from('hand_raises')
        .update({ status: 'denied' })
        .eq('room_id', roomId)
        .eq('participant_id', currentParticipantId)
        .eq('status', 'pending');
    } else {
      // Raise hand
      await supabase.from('hand_raises').insert({
        room_id: roomId,
        participant_id: currentParticipantId,
        status: 'pending',
      });
    }

    // Broadcast instant update signal to room peers
    try {
      await channelRef.current?.send({
        type: 'broadcast',
        event: 'hand_raise_change',
      });
    } catch { /* non-fatal broadcast fallback */ }

    fetchHandRaises();
  }, [roomId, currentParticipantId, isHandRaised, fetchHandRaises]);

  const lowerParticipantHand = useCallback(
    async (participantId: string) => {
      if (!roomId) return;
      const supabase = createClient();

      await supabase
        .from('hand_raises')
        .update({ status: 'approved' })
        .eq('room_id', roomId)
        .eq('participant_id', participantId)
        .eq('status', 'pending');

      // Broadcast instant update signal to room peers
      try {
        await channelRef.current?.send({
          type: 'broadcast',
          event: 'hand_raise_change',
        });
      } catch { /* non-fatal broadcast fallback */ }

      fetchHandRaises();
    },
    [roomId, fetchHandRaises]
  );

  return {
    handRaises,
    isHandRaised,
    toggleHandRaise,
    lowerParticipantHand,
  };
}
