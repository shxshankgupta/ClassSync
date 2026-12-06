'use client';

import React, { useState } from 'react';
import { Users, Clock, X, Sparkles } from 'lucide-react';

interface BreakoutModalProps {
  isOpen: boolean;
  participants: { id: string; role: string; users?: { name: string } | null }[];
  onClose: () => void;
  onStart: (params: {
    roomCount: number;
    durationMinutes?: number;
    participantsList: { id: string; role: string }[];
    manualAssignments?: Record<string, number>;
  }) => Promise<void>;
}

export function BreakoutModal({
  isOpen,
  participants,
  onClose,
  onStart,
}: BreakoutModalProps) {
  const [roomCount, setRoomCount] = useState(2);
  const [durationMinutes, setDurationMinutes] = useState<number | undefined>(10);
  const [assignmentMode, setAssignmentMode] = useState<'auto' | 'manual'>('auto');
  const [manualMap, setManualMap] = useState<Record<string, number>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const eligibleParticipants = participants.filter((p) => p.role === 'participant');
  const perRoomCount =
    roomCount > 0
      ? Math.ceil(eligibleParticipants.length / roomCount)
      : eligibleParticipants.length;

  const getAssignedRoomIdx = (participantId: string, idx: number) => {
    const val = manualMap[participantId];
    if (typeof val === 'number' && val >= 0 && val < roomCount) return val;
    return idx % roomCount;
  };

  const handleStart = async () => {
    setIsSubmitting(true);
    try {
      const resolvedManual =
        assignmentMode === 'manual'
          ? Object.fromEntries(
              eligibleParticipants.map((p, idx) => [p.id, getAssignedRoomIdx(p.id, idx)])
            )
          : undefined;
      await onStart({
        roomCount,
        durationMinutes,
        participantsList: participants,
        manualAssignments: resolvedManual,
      });
    } catch (e: any) {
      alert('Error creating breakout rooms: ' + e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 select-none animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base leading-snug">
                Create Breakout Rooms
              </h3>
              <p className="text-xs text-slate-500">
                Split {eligibleParticipants.length} participant{eligibleParticipants.length === 1 ? '' : 's'} into sub-groups
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ── Body ──────────────────────────────────────────────────────── */}
        <div className="p-6 space-y-5">
          {/* Room Count Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              Number of Breakout Rooms
            </label>
            <div className="flex items-center gap-2">
              {[2, 3, 4, 5].map((count) => (
                <button
                  key={count}
                  onClick={() => setRoomCount(count)}
                  className={`flex-1 py-2 rounded-xl font-bold text-sm transition border ${
                    roomCount === count
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {count} Rooms
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              ~{perRoomCount} participant{perRoomCount === 1 ? '' : 's'} per room
            </p>
          </div>

          {/* Duration Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" /> Session Duration
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[5, 10, 15, 30].map((mins) => (
                <button
                  key={mins}
                  onClick={() => setDurationMinutes(mins)}
                  className={`py-2 rounded-xl font-semibold text-xs transition border ${
                    durationMinutes === mins
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {mins} mins
                </button>
              ))}
            </div>
          </div>

          {/* Assignment Mode Selector */}
          {eligibleParticipants.length > 0 && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Participant Assignment
              </label>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => setAssignmentMode('auto')}
                  className={`py-2 rounded-xl font-semibold text-xs transition border ${
                    assignmentMode === 'auto'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Auto Split
                </button>
                <button
                  type="button"
                  onClick={() => setAssignmentMode('manual')}
                  className={`py-2 rounded-xl font-semibold text-xs transition border ${
                    assignmentMode === 'manual'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Manual Assign
                </button>
              </div>

              {assignmentMode === 'manual' && (
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-slate-50/50">
                  {eligibleParticipants.map((p, idx) => (
                    <div key={p.id} className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="font-medium text-slate-700 truncate pr-2">
                        {p.users?.name || 'Guest'}
                      </span>
                      <select
                        value={getAssignedRoomIdx(p.id, idx)}
                        onChange={(e) => {
                          const roomIdx = Number(e.target.value);
                          setManualMap((prev) => ({ ...prev, [p.id]: roomIdx }));
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none"
                      >
                        {Array.from({ length: roomCount }, (_, rIdx) => (
                          <option key={rIdx} value={rIdx}>
                            Room {rIdx + 1}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Info Card */}
          <div className="p-3.5 bg-blue-50/70 border border-blue-100 rounded-2xl flex items-start gap-2.5 text-xs text-blue-900">
            <Sparkles className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
            <p>
              Each breakout room gets its own <strong>isolated whiteboard</strong> and <strong>dedicated audio/video channel</strong>. You can hop between rooms anytime.
            </p>
          </div>
        </div>

        {/* ── Footer ────────────────────────────────────────────────────── */}
        <div className="p-5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-200/60 transition"
          >
            Cancel
          </button>
          <button
            onClick={handleStart}
            disabled={isSubmitting}
            className="px-5 py-2 rounded-xl text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 transition shadow-md flex items-center gap-2 disabled:opacity-50"
          >
            {isSubmitting ? 'Starting…' : 'Start Breakout Session'}
          </button>
        </div>
      </div>
    </div>
  );
}
