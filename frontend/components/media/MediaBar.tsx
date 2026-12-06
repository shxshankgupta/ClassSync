'use client';

import React from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Hand,
  MessageSquare,
  Power,
  ArrowLeft,
  CircleDot,
  Square,
} from 'lucide-react';

interface MediaBarProps {
  isMicOn: boolean;
  isCameraOn: boolean;
  isHandRaised: boolean;
  isChatOpen: boolean;
  unreadChatCount: number;
  isHost: boolean;
  isAdmin?: boolean;
  isRecording?: boolean;
  isUploading?: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleHandRaise: () => void;
  onToggleChat: () => void;
  onToggleRecord?: () => void;
  onLeaveRoom: () => void;
  onEndSession?: () => void;
}

export function MediaBar({
  isMicOn,
  isCameraOn,
  isHandRaised,
  isChatOpen,
  unreadChatCount,
  isHost,
  isAdmin = false,
  isRecording = false,
  isUploading = false,
  onToggleMic,
  onToggleCamera,
  onToggleHandRaise,
  onToggleChat,
  onToggleRecord,
  onLeaveRoom,
  onEndSession,
}: MediaBarProps) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5 bg-[#2A4A3B] backdrop-blur-md rounded-2xl border border-white/10 shadow-xl select-none text-[#F7F3E8]">
      {/* Left Controls: Media Toggles */}
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleMic}
          title={isMicOn ? 'Mute Microphone' : 'Unmute Microphone'}
          className={`flex items-center justify-center h-10 w-10 rounded-xl transition border ${
            isMicOn
              ? 'bg-[#1E3A2F] border-white/10 text-[#F7F3E8] hover:bg-[#1E3A2F]/80'
              : 'bg-[#E86A4F]/20 text-[#E86A4F] border-[#E86A4F]/40 hover:bg-[#E86A4F]/30'
          }`}
        >
          {isMicOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
        </button>

        <button
          onClick={onToggleCamera}
          title={isCameraOn ? 'Turn Off Camera' : 'Turn On Camera'}
          className={`flex items-center justify-center h-10 w-10 rounded-xl transition border ${
            isCameraOn
              ? 'bg-[#1E3A2F] border-white/10 text-[#F7F3E8] hover:bg-[#1E3A2F]/80'
              : 'bg-[#E86A4F]/20 text-[#E86A4F] border-[#E86A4F]/40 hover:bg-[#E86A4F]/30'
          }`}
        >
          {isCameraOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
        </button>
      </div>

      {/* Center Controls: Hand Raise & Collaboration */}
      <div className="flex items-center gap-2">
        {!isAdmin && (
          <button
            onClick={onToggleHandRaise}
            title={isHandRaised ? 'Lower Hand' : 'Raise Hand'}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition border ${
              isHandRaised
                ? 'bg-[#E8B84B] text-[#1E3A2F] border-[#E8B84B] shadow-md animate-pulse'
                : 'bg-[#1E3A2F] text-[#F7F3E8] border-white/10 hover:bg-[#1E3A2F]/80'
            }`}
          >
            <Hand className="h-4 w-4" />
            <span>{isHandRaised ? 'Hand Raised' : 'Raise Hand'}</span>
          </button>
        )}

        <button
          onClick={onToggleChat}
          title="Toggle In-Room Chat"
          className={`relative flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition border ${
            isChatOpen
              ? 'bg-[#E8B84B] text-[#1E3A2F] border-[#E8B84B] shadow-sm'
              : 'bg-[#1E3A2F] text-[#F7F3E8] border-white/10 hover:bg-[#1E3A2F]/80'
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          <span>Chat</span>
          {unreadChatCount > 0 && !isChatOpen && (
            <span className="absolute -top-1.5 -right-1.5 h-5 min-w-[20px] px-1 bg-[#E86A4F] text-[#F7F3E8] text-[10px] font-extrabold rounded-full flex items-center justify-center ring-2 ring-[#2A4A3B] animate-bounce">
              {unreadChatCount}
            </span>
          )}
        </button>

        {isAdmin && onToggleRecord && (
          <button
            onClick={onToggleRecord}
            disabled={isUploading}
            title={isRecording ? 'Stop Recording' : 'Start Recording Session'}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition border ${
              isRecording
                ? 'bg-[#E86A4F] text-white border-[#E86A4F] shadow-lg animate-pulse'
                : 'bg-[#1E3A2F] text-[#F7F3E8] border-white/10 hover:bg-[#1E3A2F]/80'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop Rec</span>
              </>
            ) : (
              <>
                <CircleDot className="h-4 w-4 text-[#E86A4F]" />
                <span>Record</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Right Controls: Session End / Leave */}
      <div className="flex items-center gap-2">
        {isHost ? (
          <button
            onClick={onEndSession}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E86A4F] text-white text-xs font-bold hover:bg-[#e0563b] transition shadow-sm"
          >
            <Power className="h-4 w-4" />
            <span>End Session</span>
          </button>
        ) : (
          <button
            onClick={onLeaveRoom}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E3A2F] hover:bg-[#1E3A2F]/80 border border-white/10 text-[#F7F3E8] text-xs font-bold transition"
          >
            <ArrowLeft className="h-4 w-4 text-[#E86A4F]" />
            <span>Leave</span>
          </button>
        )}
      </div>
    </div>
  );
}
