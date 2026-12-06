'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';

export interface RoomPoll {
  id: string;
  question: string;
  options: string[];
  createdBy: string;
  isClosed: boolean;
}

export function useRoomPolls(
  roomCode?: string,
  currentUserId?: string,
  isAdmin?: boolean
) {
  const [activePoll, setActivePoll] = useState<RoomPoll | null>(null);
  const [votes, setVotes] = useState<Record<string, number>>({});
  const [isPollModalOpen, setIsPollModalOpen] = useState(false);

  const supabase = createClient();
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const activePollRef = useRef<RoomPoll | null>(null);
  const votesRef = useRef<Record<string, number>>({});
  const isAdminRef = useRef(isAdmin);

  useEffect(() => { activePollRef.current = activePoll; }, [activePoll]);
  useEffect(() => { votesRef.current = votes; }, [votes]);
  useEffect(() => { isAdminRef.current = isAdmin; }, [isAdmin]);

  useEffect(() => {
    if (!roomCode) return;

    const channel = supabase.channel(`room:${roomCode}:polls`);
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'poll:start' }, ({ payload }: { payload: RoomPoll }) => {
        setActivePoll(payload);
        setVotes({});
      })
      .on(
        'broadcast',
        { event: 'poll:vote' },
        ({ payload }: { payload: { pollId: string; userId: string; optionIndex: number } }) => {
          const current = activePollRef.current;
          if (!current || current.id !== payload.pollId || current.isClosed) return;
          setVotes((prev) => ({ ...prev, [payload.userId]: payload.optionIndex }));
        }
      )
      .on('broadcast', { event: 'poll:close' }, ({ payload }: { payload: { pollId: string } }) => {
        setActivePoll((prev) =>
          prev && prev.id === payload.pollId ? { ...prev, isClosed: true } : prev
        );
      })
      .on('broadcast', { event: 'poll:clear' }, () => {
        setActivePoll(null);
        setVotes({});
      })
      .on('broadcast', { event: 'poll:sync_request' }, () => {
        if (isAdminRef.current && activePollRef.current && channelRef.current) {
          channelRef.current.send({
            type: 'broadcast',
            event: 'poll:sync_state',
            payload: {
              poll: activePollRef.current,
              votes: votesRef.current,
            },
          });
        }
      })
      .on(
        'broadcast',
        { event: 'poll:sync_state' },
        ({ payload }: { payload: { poll: RoomPoll; votes: Record<string, number> } }) => {
          if (!activePollRef.current && payload?.poll) {
            setActivePoll(payload.poll);
            setVotes(payload.votes ?? {});
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channel.send({
            type: 'broadcast',
            event: 'poll:sync_request',
            payload: {},
          });
        }
      });

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomCode, supabase]);

  const launchPoll = useCallback(
    async (question: string, options: string[], creatorName: string) => {
      if (!roomCode || !isAdmin) return;
      const cleanQuestion = question.trim();
      const cleanOptions = options.map((o) => o.trim()).filter(Boolean);
      if (!cleanQuestion || cleanOptions.length < 2) return;

      const poll: RoomPoll = {
        id: crypto.randomUUID(),
        question: cleanQuestion,
        options: cleanOptions,
        createdBy: creatorName,
        isClosed: false,
      };

      setActivePoll(poll);
      setVotes({});
      setIsPollModalOpen(false);

      if (channelRef.current) {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'poll:start',
          payload: poll,
        });
      }
    },
    [roomCode, isAdmin]
  );

  const castVote = useCallback(
    async (optionIndex: number) => {
      if (!activePoll || activePoll.isClosed || !currentUserId) return;
      setVotes((prev) => ({ ...prev, [currentUserId]: optionIndex }));

      if (channelRef.current) {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'poll:vote',
          payload: {
            pollId: activePoll.id,
            userId: currentUserId,
            optionIndex,
          },
        });
      }
    },
    [activePoll, currentUserId]
  );

  const closePoll = useCallback(async () => {
    if (!activePoll || !isAdmin) return;
    setActivePoll((prev) => (prev ? { ...prev, isClosed: true } : null));

    if (channelRef.current) {
      await channelRef.current.send({
        type: 'broadcast',
        event: 'poll:close',
        payload: { pollId: activePoll.id },
      });
    }
  }, [activePoll, isAdmin]);

  const clearPoll = useCallback(async () => {
    if (!isAdmin) return;
    setActivePoll(null);
    setVotes({});

    if (channelRef.current) {
      await channelRef.current.send({
        type: 'broadcast',
        event: 'poll:clear',
        payload: {},
      });
    }
  }, [isAdmin]);

  return {
    activePoll,
    votes,
    myVote: currentUserId ? votes[currentUserId] : undefined,
    isPollModalOpen,
    setIsPollModalOpen,
    launchPoll,
    castVote,
    closePoll,
    clearPoll,
  };
}
