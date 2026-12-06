'use client';

import React from 'react';
import { BarChart3, CheckCircle2, Lock, X } from 'lucide-react';
import type { RoomPoll } from './hooks/useRoomPolls';

interface PollBannerProps {
  poll: RoomPoll;
  votes: Record<string, number>;
  myVote?: number;
  isAdmin: boolean;
  onVote: (optionIndex: number) => void;
  onClosePoll: () => void;
  onClearPoll: () => void;
}

export function PollBanner({
  poll,
  votes,
  myVote,
  isAdmin,
  onVote,
  onClosePoll,
  onClearPoll,
}: PollBannerProps) {
  const voteValues = Object.values(votes);
  const totalVotes = voteValues.length;

  return (
    <div className="bg-[#2A4A3B] border border-white/10 rounded-2xl p-4 shadow-md space-y-3 shrink-0 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="h-4 w-4 text-[#E8B84B] shrink-0" />
          <span className="text-xs font-mono uppercase tracking-wider text-[#E8B84B] font-bold">
            Live Poll
          </span>
          {poll.isClosed && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-mono text-[#F7F3E8]/70">
              <Lock className="h-2.5 w-2.5" /> Closed
            </span>
          )}
          <span className="text-xs text-[#F7F3E8]/60 font-mono">
            · {totalVotes} vote{totalVotes === 1 ? '' : 's'}
          </span>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-1.5">
            {!poll.isClosed && (
              <button
                onClick={onClosePoll}
                className="px-2.5 py-1 rounded-lg bg-[#1E3A2F] border border-white/10 text-[11px] font-semibold text-[#F7F3E8] hover:bg-white/10 transition"
              >
                End Voting
              </button>
            )}
            <button
              onClick={onClearPoll}
              title="Dismiss poll"
              className="p-1 rounded-lg text-[#F7F3E8]/60 hover:text-[#E86A4F] hover:bg-white/10 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <p className="text-sm font-bold text-[#F7F3E8]">{poll.question}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {poll.options.map((opt, idx) => {
          const count = voteValues.filter((v) => v === idx).length;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const isSelected = myVote === idx;

          return (
            <button
              key={idx}
              type="button"
              disabled={poll.isClosed}
              onClick={() => onVote(idx)}
              className={`relative overflow-hidden text-left px-3 py-2 rounded-xl border transition ${
                isSelected
                  ? 'border-[#E8B84B] bg-[#1E3A2F]'
                  : 'border-white/10 bg-[#1E3A2F]/60 hover:bg-[#1E3A2F]'
              } disabled:cursor-default`}
            >
              <div
                className="absolute inset-y-0 left-0 bg-[#E8B84B]/15 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-[#F7F3E8] truncate">
                  {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-[#E8B84B] shrink-0" />}
                  <span className="truncate">{opt}</span>
                </span>
                <span className="font-mono text-[11px] text-[#F7F3E8]/80 shrink-0">
                  {count} ({pct}%)
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
