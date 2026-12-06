'use client';

import React from 'react';
import Link from 'next/link';
import { ExternalLink, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { TranscriptStatus } from './hooks/useSessionRecorder';

interface RecordingBadgeProps {
  isRecording: boolean;
  isUploading: boolean;
  recordingSeconds: number;
  recordedSessionId: string | null;
  transcriptStatus?: TranscriptStatus;
  transcriptNotice?: string | null;
}

export function RecordingBadge({
  isRecording,
  isUploading,
  recordingSeconds,
  recordedSessionId,
  transcriptStatus = 'idle',
  transcriptNotice = null,
}: RecordingBadgeProps) {
  const formatSeconds = (total: number) => {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  if (isRecording) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 bg-red-950/80 text-red-100 rounded-full border border-red-500/50 shadow-md text-xs font-mono font-bold select-none animate-in fade-in">
        <span className="flex h-2.5 w-2.5 relative">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500"></span>
        </span>
        <span>REC {formatSeconds(recordingSeconds)}</span>
      </div>
    );
  }

  if (isUploading) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-950/80 text-amber-200 rounded-full border border-amber-500/50 shadow-md text-xs font-medium select-none animate-pulse">
        <div className="h-3 w-3 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
        <span>Uploading & transcribing…</span>
      </div>
    );
  }

  if (recordedSessionId) {
    const isFallbackOrFailed =
      transcriptStatus === 'fallback' || transcriptStatus === 'failed';

    return (
      <div
        title={transcriptNotice ?? undefined}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full border shadow-md text-xs font-medium select-none animate-in slide-in-from-top-2 ${
          isFallbackOrFailed
            ? 'bg-amber-950/85 text-amber-100 border-amber-500/50'
            : 'bg-emerald-950/80 text-emerald-200 border-emerald-500/50'
        }`}
      >
        {isFallbackOrFailed ? (
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
        ) : (
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
        )}
        <span>
          {transcriptStatus === 'failed'
            ? 'Recording saved · Transcript failed'
            : transcriptStatus === 'fallback'
            ? 'Recording saved · Fallback transcript'
            : 'Recording saved!'}
        </span>
        <Link
          href={`/session/${recordedSessionId}`}
          target="_blank"
          className="inline-flex items-center gap-1 font-bold text-white underline hover:text-emerald-100 ml-1"
        >
          View Recording <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    );
  }

  return null;
}
