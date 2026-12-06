'use client';

import React, { useState } from 'react';
import { Megaphone, X, Send } from 'lucide-react';
import { BreakoutBroadcast } from './hooks/useBreakoutSession';

interface BroadcastModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSend: (message: string) => Promise<void>;
}

export function BroadcastModal({ isOpen, onClose, onSend }: BroadcastModalProps) {
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;

    setIsSubmitting(true);
    try {
      await onSend(message.trim());
      setMessage('');
    } catch (e: any) {
      alert('Failed to send broadcast: ' + e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 select-none animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 bg-indigo-100 text-indigo-600 rounded-xl flex items-center justify-center">
              <Megaphone className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base leading-snug">
                Broadcast Announcement
              </h3>
              <p className="text-xs text-slate-500">
                Send a notification banner to all breakout rooms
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
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              Message Content
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. 2 minutes remaining! Please wrap up and prepare to share."
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!message.trim() || isSubmitting}
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition shadow-md flex items-center gap-2 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{isSubmitting ? 'Sending…' : 'Broadcast to All'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function BroadcastAlertBanner({ alert }: { alert: BreakoutBroadcast | null }) {
  if (!alert) return null;

  return (
    <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 max-w-lg w-[90%] bg-gradient-to-r from-amber-500 to-orange-500 text-white px-4 py-3 rounded-2xl shadow-2xl border border-amber-300/40 flex items-center gap-3 animate-in slide-in-from-top-4 duration-300 select-none">
      <div className="h-9 w-9 bg-white/20 rounded-xl flex items-center justify-center shrink-0">
        <Megaphone className="h-5 w-5 text-white animate-bounce" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-amber-100 uppercase tracking-wider">
          Host Announcement ({alert.senderName})
        </p>
        <p className="text-sm font-extrabold text-white leading-snug">{alert.message}</p>
      </div>
    </div>
  );
}
