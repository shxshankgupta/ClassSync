'use client';

import React, { useEffect, useState } from 'react';
import {
  Clock,
  Radio,
  ArrowRightLeft,
  XCircle,
  Megaphone,
  Home,
} from 'lucide-react';
import { BreakoutAssignment, BreakoutRoom } from './hooks/useBreakoutSession';

interface BreakoutActiveBarProps {
  activeBreakoutRoom?: BreakoutRoom;
  breakoutRooms: BreakoutRoom[];
  assignments?: BreakoutAssignment[];
  participants?: { id: string; users?: { name: string } | null }[];
  sessionEndTime: number | null;
  isAdmin: boolean;
  onHopToRoom: (breakoutId: string | null) => void;
  onOpenBroadcast: () => void;
  onEndBreakouts: () => void;
}

export function BreakoutActiveBar({
  activeBreakoutRoom,
  breakoutRooms,
  assignments = [],
  participants = [],
  sessionEndTime,
  isAdmin,
  onHopToRoom,
  onOpenBroadcast,
  onEndBreakouts,
}: BreakoutActiveBarProps) {
  const [timeLeft, setTimeLeft] = useState<string>('');

  const activeMembers = activeBreakoutRoom
    ? assignments
        .filter((a) => a.breakout_room_id === activeBreakoutRoom.id)
        .map((a) => participants.find((p) => p.id === a.participant_id)?.users?.name || 'Guest')
    : [];

  useEffect(() => {
    if (!sessionEndTime) {
      setTimeLeft('');
      return;
    }

    const updateTimer = () => {
      const now = Date.now();
      const diff = Math.max(0, sessionEndTime - now);
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [sessionEndTime]);

  return (
    <div className="flex items-center justify-between px-4 py-2 bg-[#2A4A3B] text-[#F7F3E8] rounded-2xl shadow-md border border-white/10 select-none shrink-0 animate-in slide-in-from-top duration-200">
      {/* ── Left: Active Room Label & Live Indicator ─────────────────────── */}
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="flex h-2.5 w-2.5 relative shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#E8B84B]">
            Breakout Session:
          </span>
          <span className="text-sm font-extrabold text-[#F7F3E8]">
            {activeBreakoutRoom ? activeBreakoutRoom.label : 'Main Room'}
          </span>
          {activeMembers.length > 0 && (
            <span className="hidden md:inline-block truncate max-w-[260px] text-[11px] font-medium text-[#F7F3E8]/70 ml-1">
              · {activeMembers.join(', ')}
            </span>
          )}
        </div>
      </div>

      {/* ── Center: Countdown Timer ───────────────────────────────────────── */}
      {timeLeft && (
        <div className="flex items-center gap-1.5 px-3 py-1 bg-[#1E3A2F] rounded-full border border-white/10 text-xs font-mono font-bold text-[#E8B84B]">
          <Clock className="h-3.5 w-3.5" />
          <span>{timeLeft} remaining</span>
        </div>
      )}

      {/* ── Right: Hopping, Broadcast, End Session Actions ────────────────── */}
      <div className="flex items-center gap-2">
        {/* Host room hopper */}
        {isAdmin && (
          <div className="flex items-center gap-1.5">
            <select
              value={activeBreakoutRoom?.id || 'main'}
              onChange={(e) => {
                const val = e.target.value;
                onHopToRoom(val === 'main' ? null : val);
              }}
              className="bg-[#1E3A2F] text-[#F7F3E8] text-xs font-semibold px-2.5 py-1.5 rounded-xl border border-white/10 focus:outline-none cursor-pointer"
            >
              <option value="main">🏠 Main Room</option>
              {breakoutRooms.map((r) => {
                const count = assignments.filter((a) => a.breakout_room_id === r.id).length;
                return (
                  <option key={r.id} value={r.id}>
                    🚪 {r.label} ({count})
                  </option>
                );
              })}
            </select>

            {/* Broadcast announcement button */}
            <button
              onClick={onOpenBroadcast}
              title="Broadcast message to all breakout rooms"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-[#E8B84B] hover:bg-[#F2C866] text-[#1E3A2F] text-xs font-bold rounded-xl transition shadow-sm"
            >
              <Megaphone className="h-3.5 w-3.5" />
              <span>Broadcast</span>
            </button>

            {/* End breakouts */}
            <button
              onClick={onEndBreakouts}
              title="Recall all participants to main room"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-[#E86A4F] hover:bg-[#e0563b] text-white text-xs font-bold rounded-xl transition shadow-sm"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>End Breakouts</span>
            </button>
          </div>
        )}

        {/* Non-admin return to main room (if allowed) */}
        {!isAdmin && activeBreakoutRoom && (
          <button
            onClick={() => onHopToRoom(null)}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1E3A2F] hover:bg-[#1E3A2F]/80 border border-white/10 text-[#F7F3E8] text-xs font-semibold rounded-xl transition"
          >
            <Home className="h-3.5 w-3.5 text-[#E8B84B]" />
            <span>Leave Breakout</span>
          </button>
        )}
      </div>
    </div>
  );
}
