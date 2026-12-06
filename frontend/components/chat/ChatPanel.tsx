'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Send, Shield } from 'lucide-react';
import { ChatMessage } from './hooks/useRoomChat';

interface ChatPanelProps {
  messages: ChatMessage[];
  currentUserId?: string;
  onSendMessage: (text: string) => void;
}

export function ChatPanel({ messages, currentUserId, onSendMessage }: ChatPanelProps) {
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    onSendMessage(input);
    setInput('');
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-[#2A4A3B] text-[#F7F3E8] select-none">
      {/* ── Messages List ────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-[#F7F3E8]/50 text-xs px-4">
            <p className="font-semibold text-[#F7F3E8]/70 mb-1">No messages yet</p>
            <p>Send a message to start classroom discussion.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.senderId === currentUserId;
            const isHost = msg.senderRole === 'host';
            const isCoHost = msg.senderRole === 'co_host';

            const timeStr = new Date(msg.timestamp).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-[#F7F3E8]/60">
                  <span className="font-semibold text-[#F7F3E8]">{msg.senderName}</span>
                  {isHost && (
                    <span className="inline-flex items-center gap-0.5 bg-[#E8B84B] text-[#1E3A2F] px-1.5 py-0.2 rounded text-[10px] font-bold">
                      <Shield className="h-2.5 w-2.5 fill-current" /> Host
                    </span>
                  )}
                  {isCoHost && (
                    <span className="inline-flex items-center gap-0.5 bg-[#2A4A3B] text-[#E8B84B] border border-[#E8B84B]/40 px-1.5 py-0.2 rounded text-[10px] font-bold">
                      <Shield className="h-2.5 w-2.5 fill-current" /> Co-Host
                    </span>
                  )}
                  <span className="text-[#F7F3E8]/40 font-mono">{timeStr}</span>
                </div>

                <div
                  className={`px-3.5 py-2 rounded-2xl max-w-[85%] text-sm break-words border ${
                    isMe
                      ? 'bg-[#E8B84B] text-[#1E3A2F] font-medium border-[#E8B84B] rounded-tr-xs shadow-sm'
                      : 'bg-[#1E3A2F] text-[#F7F3E8] border-white/10 rounded-tl-xs'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* ── Input Box ─────────────────────────────────────────────────────── */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-white/10 bg-[#1E3A2F]/60 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type a message…"
          className="flex-1 px-3.5 py-2.5 text-sm bg-[#1E3A2F] border border-white/10 rounded-xl focus:outline-none focus:border-[#E8B84B] text-[#F7F3E8] placeholder-[#F7F3E8]/40"
        />
        <button
          type="submit"
          disabled={!input.trim()}
          title="Send message"
          className="flex items-center justify-center h-9 w-9 bg-[#E8B84B] hover:bg-[#F2C866] disabled:opacity-40 text-[#1E3A2F] font-bold rounded-xl transition shadow-sm shrink-0"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
