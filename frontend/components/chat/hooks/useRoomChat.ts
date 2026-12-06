'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  text: string;
  timestamp: string;
}

export function useRoomChat(
  roomCode: string,
  currentUser?: { id: string; user_metadata?: { display_name?: string } },
  currentRole?: string
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const isChatOpenRef = useRef(false);
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>['channel']> | null>(null);
  const currentUserIdRef = useRef<string | undefined>(currentUser?.id);

  useEffect(() => {
    currentUserIdRef.current = currentUser?.id;
  }, [currentUser?.id]);

  const setChatOpen = useCallback((isOpen: boolean) => {
    isChatOpenRef.current = isOpen;
    if (isOpen) {
      setUnreadCount(0);
    }
  }, []);

  useEffect(() => {
    const cleanCode = roomCode?.trim().toUpperCase();
    setMessages([]);
    setUnreadCount(0);
    if (!cleanCode) return;

    const supabase = createClient();
    const channelName = `room:${cleanCode}:chat`;

    const channel = supabase
      .channel(channelName)
      .on('broadcast', { event: 'message' }, ({ payload }: { payload: ChatMessage }) => {
        if (!payload || !payload.id) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === payload.id)) return prev;
          return [...prev, payload];
        });

        if (!isChatOpenRef.current && payload.senderId !== currentUserIdRef.current) {
          setUnreadCount((count) => count + 1);
        }
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomCode]);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !roomCode || !currentUser || !channelRef.current) return;

      const message: ChatMessage = {
        id: crypto.randomUUID(),
        senderId: currentUser.id,
        senderName: currentUser.user_metadata?.display_name || 'Guest',
        senderRole: currentRole || 'participant',
        text: trimmed,
        timestamp: new Date().toISOString(),
      };

      // Append locally immediately for instant feedback
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });

      // Broadcast to all peers in the room
      try {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'message',
          payload: message,
        });
      } catch (err) {
        console.error('[useRoomChat] Broadcast send error:', err);
      }
    },
    [roomCode, currentUser, currentRole]
  );

  return {
    messages,
    unreadCount,
    sendMessage,
    setChatOpen,
  };
}
