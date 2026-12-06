'use client';

import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import { ParticipantMediaState } from './hooks/useLiveKitRoom';

interface VideoTileProps {
  media: ParticipantMediaState;
  participant?: {
    users?: { name?: string };
    role?: string;
  };
}

function VideoTrackElement({ track }: { track?: import('livekit-client').Track }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      className="w-full h-full object-cover rounded-xl"
    />
  );
}

function AudioTrackElement({ track }: { track?: import('livekit-client').Track }) {
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track) return;
    track.attach(el);
    el.play().catch(() => {});
    return () => {
      track.detach(el);
    };
  }, [track]);

  return <audio ref={audioRef} autoPlay />;
}

export function VideoTile({ media, participant }: VideoTileProps) {
  const name = participant?.users?.name || media.name || 'Participant';
  const role = participant?.role || 'participant';
  const isHost = role === 'host';
  const isCoHost = role === 'co_host';

  const hasVideo = !!media.videoTrack && !media.isVideoOff;

  return (
    <div
      className={`relative w-44 h-28 bg-slate-900 rounded-xl overflow-hidden shadow-md flex items-center justify-center shrink-0 transition-all duration-200 ${
        media.isSpeaking
          ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-slate-900 scale-[1.02]'
          : 'ring-1 ring-slate-800'
      }`}
    >
      {/* Remote audio playback */}
      {!media.isLocal && media.audioTrack && <AudioTrackElement track={media.audioTrack} />}

      {/* Video stream or fallback avatar */}
      {hasVideo ? (
        <VideoTrackElement track={media.videoTrack} />
      ) : (
        <div className="flex flex-col items-center justify-center text-slate-400 gap-1 select-none">
          <div className="h-10 w-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 font-bold text-sm">
            {name.charAt(0).toUpperCase()}
          </div>
        </div>
      )}

      {/* Bottom overlay: Name and Mic status */}
      <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between px-2 py-1 bg-slate-950/75 backdrop-blur-sm rounded-lg text-xs text-white">
        <span className="truncate max-w-[90px] font-medium">
          {name} {media.isLocal && '(You)'}
        </span>
        <div className="flex items-center gap-1">
          {isHost && (
            <span className="text-[10px] bg-amber-500/30 text-amber-300 px-1 rounded font-semibold">
              Host
            </span>
          )}
          {isCoHost && (
            <span className="text-[10px] bg-blue-500/30 text-blue-300 px-1 rounded font-semibold">
              Co-Host
            </span>
          )}
          {media.isMuted ? (
            <MicOff className="h-3 w-3 text-red-400" />
          ) : (
            <Mic className="h-3 w-3 text-emerald-400" />
          )}
        </div>
      </div>
    </div>
  );
}

interface VideoStripProps {
  participants: any[];
  currentUserId?: string;
  participantsMedia: Map<string, ParticipantMediaState>;
  isMicOn: boolean;
  isCameraOn: boolean;
  isSimulated?: boolean;
  audioPlaybackBlocked?: boolean;
  onEnableAudio?: () => void;
}

export function VideoStrip({
  participants,
  currentUserId,
  participantsMedia,
  isMicOn,
  isCameraOn,
  isSimulated,
  audioPlaybackBlocked,
  onEnableAudio,
}: VideoStripProps) {
  return (
    <div className="flex items-center gap-3 overflow-x-auto pb-2 shrink-0 select-none">
      {participants.map((p) => {
        const isLocal = p.user_id === currentUserId;
        const liveMedia = participantsMedia.get(p.user_id);

        // Build fallback/simulated media state without mutating existing map entry
        const baseState: ParticipantMediaState = liveMedia || {
          identity: p.user_id,
          name: p.users?.name || 'Guest',
          isLocal,
          isSpeaking: false,
          isMuted: isLocal ? !isMicOn : true,
          isVideoOff: isLocal ? !isCameraOn : true,
        };

        const mediaState: ParticipantMediaState = isLocal
          ? {
              ...baseState,
              isMuted: !isMicOn,
              isVideoOff: !isCameraOn,
            }
          : baseState;

        return <VideoTile key={p.id} media={mediaState} participant={p} />;
      })}
      {isSimulated && (
        <span className="shrink-0 text-[10px] font-mono px-2 py-1 rounded-lg bg-[#2A4A3B] border border-white/10 text-[#F7F3E8]/60">
          Simulated A/V
        </span>
      )}
      {audioPlaybackBlocked && onEnableAudio && (
        <button
          type="button"
          onClick={onEnableAudio}
          className="shrink-0 inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl bg-[#E8B84B] text-[#1E3A2F] hover:bg-[#F2C866] transition shadow-sm"
        >
          <Volume2 className="h-3.5 w-3.5" />
          Enable Audio
        </button>
      )}
    </div>
  );
}
