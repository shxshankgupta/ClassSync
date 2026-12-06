'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  RemoteParticipant,
  LocalParticipant,
  Participant,
} from 'livekit-client';

export interface ParticipantMediaState {
  identity: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  audioTrack?: Track;
  videoTrack?: Track;
  isMuted: boolean;
  isVideoOff: boolean;
}

export function useLiveKitRoom(roomCode: string, roomId: string) {
  const [room, setRoom] = useState<Room | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isSimulated, setIsSimulated] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [participantsMedia, setParticipantsMedia] = useState<Map<string, ParticipantMediaState>>(
    new Map()
  );

  const roomRef = useRef<Room | null>(null);
  const unmountedRef = useRef(false);
  const connectGenRef = useRef(0);
  const isMicOnRef = useRef(isMicOn);
  const isCameraOnRef = useRef(isCameraOn);

  useEffect(() => { isMicOnRef.current = isMicOn; }, [isMicOn]);
  useEffect(() => { isCameraOnRef.current = isCameraOn; }, [isCameraOn]);

  const updateParticipantState = useCallback((p: Participant) => {
    const isLocal = p instanceof LocalParticipant;
    const audioPubs = Array.from(p.audioTrackPublications.values());
    const videoPubs = Array.from(p.videoTrackPublications.values());
    const audioPub = audioPubs.find((pub) => pub.source === Track.Source.Microphone) ?? audioPubs[0];
    const videoPub = videoPubs.find((pub) => pub.source === Track.Source.Camera) ?? videoPubs[0];

    const state: ParticipantMediaState = {
      identity: p.identity,
      name: p.name || 'Participant',
      isLocal,
      isSpeaking: p.isSpeaking,
      audioTrack: audioPub?.track,
      videoTrack: videoPub?.track,
      isMuted: audioPub ? audioPub.isMuted : true,
      isVideoOff: videoPub ? videoPub.isMuted : true,
    };

    setParticipantsMedia((prev) => {
      const next = new Map(prev);
      next.set(p.identity, state);
      return next;
    });
  }, []);

  const connect = useCallback(async (gen: number) => {
    if (!roomCode || !roomId || unmountedRef.current || connectGenRef.current !== gen) return;
    setIsConnecting(true);
    setIsSimulated(false);

    try {
      const res = await fetch(
        `/api/livekit-token?roomCode=${encodeURIComponent(roomCode)}&roomId=${encodeURIComponent(roomId)}`
      );
      if (unmountedRef.current || connectGenRef.current !== gen) return;
      if (!res.ok) {
        throw new Error(`Token fetch failed: ${res.status}`);
      }

      const data = await res.json();
      if (unmountedRef.current || connectGenRef.current !== gen) return;

      if (data.simulated || !data.token || !data.url) {
        setIsSimulated(true);
        setIsConnected(true);
        setIsConnecting(false);
        return;
      }

      const lkRoom = new Room({
        adaptiveStream: true,
        dynacast: true,
        videoCaptureDefaults: {
          resolution: VideoPresets.h720.resolution,
        },
      });

      roomRef.current = lkRoom;
      setRoom(lkRoom);

      const syncAllParticipants = () => {
        updateParticipantState(lkRoom.localParticipant);
        lkRoom.remoteParticipants.forEach((rp) => updateParticipantState(rp));
      };

      // ── Wire Room Events ───────────────────────────────────────────────────
      lkRoom
        .on(RoomEvent.Connected, () => {
          if (unmountedRef.current || connectGenRef.current !== gen) return;
          setIsConnected(true);
          setIsConnecting(false);
          syncAllParticipants();
        })
        .on(RoomEvent.Disconnected, () => {
          if (unmountedRef.current || connectGenRef.current !== gen) return;
          setIsConnected(false);
          setParticipantsMedia(new Map());
        })
        .on(RoomEvent.ParticipantConnected, (p: RemoteParticipant) => {
          updateParticipantState(p);
        })
        .on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
          setParticipantsMedia((prev) => {
            const next = new Map(prev);
            next.delete(p.identity);
            return next;
          });
        })
        .on(RoomEvent.TrackPublished, (_, p: RemoteParticipant) => {
          updateParticipantState(p);
        })
        .on(RoomEvent.TrackUnpublished, (_, p: RemoteParticipant) => {
          updateParticipantState(p);
        })
        .on(RoomEvent.TrackSubscribed, (_, __, p: RemoteParticipant) => {
          updateParticipantState(p);
        })
        .on(RoomEvent.TrackUnsubscribed, (_, __, p: RemoteParticipant) => {
          updateParticipantState(p);
        })
        .on(RoomEvent.LocalTrackPublished, () => {
          updateParticipantState(lkRoom.localParticipant);
        })
        .on(RoomEvent.LocalTrackUnpublished, () => {
          updateParticipantState(lkRoom.localParticipant);
        })
        .on(RoomEvent.TrackMuted, (_, p: Participant) => {
          updateParticipantState(p);
        })
        .on(RoomEvent.TrackUnmuted, (_, p: Participant) => {
          updateParticipantState(p);
        })
        .on(RoomEvent.AudioPlaybackStatusChanged, () => {
          if (unmountedRef.current || connectGenRef.current !== gen) return;
          setAudioPlaybackBlocked(!lkRoom.canPlaybackAudio);
        })
        .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
          setParticipantsMedia((prev) => {
            const next = new Map(prev);
            const speakerIds = new Set(speakers.map((s) => s.identity));
            next.forEach((val, key) => {
              next.set(key, { ...val, isSpeaking: speakerIds.has(key) });
            });
            return next;
          });
        });

      await lkRoom.connect(data.url, data.token);

      if (unmountedRef.current || connectGenRef.current !== gen) {
        await lkRoom.disconnect();
        return;
      }

      // Attempt to start WebAudio playback immediately if browser allows
      await lkRoom.startAudio().catch(() => {});
      if (!unmountedRef.current && connectGenRef.current === gen) {
        setAudioPlaybackBlocked(!lkRoom.canPlaybackAudio);
      }

      syncAllParticipants();

      // Publish microphone / camera matching current user preference
      if (isMicOnRef.current) {
        try {
          await lkRoom.localParticipant.setMicrophoneEnabled(true);
          setIsMicOn(true);
        } catch (e) {
          console.warn('Microphone autoconnect warning:', e);
          setIsMicOn(false);
        }
      }

      if (isCameraOnRef.current && !unmountedRef.current && connectGenRef.current === gen) {
        try {
          await lkRoom.localParticipant.setCameraEnabled(true);
          setIsCameraOn(true);
        } catch (e) {
          console.warn('Camera autoconnect warning:', e);
          setIsCameraOn(false);
        }
      }

      if (!unmountedRef.current && connectGenRef.current === gen) {
        updateParticipantState(lkRoom.localParticipant);
      }
    } catch (err: any) {
      if (unmountedRef.current || connectGenRef.current !== gen) return;
      console.error('[useLiveKitRoom] Connection error, falling back to simulated:', err);
      setIsSimulated(true);
      setIsConnected(true);
    } finally {
      if (!unmountedRef.current && connectGenRef.current === gen) {
        setIsConnecting(false);
      }
    }
  }, [roomCode, roomId, updateParticipantState]);

  useEffect(() => {
    unmountedRef.current = false;
    const gen = ++connectGenRef.current;
    connect(gen);

    return () => {
      unmountedRef.current = true;
      connectGenRef.current += 1;
      setIsConnected(false);
      setParticipantsMedia(new Map());
      if (roomRef.current) {
        const activeRoom = roomRef.current;
        roomRef.current = null;
        activeRoom.disconnect();
      }
    };
  }, [roomCode, roomId, connect]);

  // ── Media Toggle Controls ───────────────────────────────────────────────────
  const toggleMic = useCallback(async () => {
    if (isSimulated || !roomRef.current) {
      setIsMicOn((prev) => !prev);
      return;
    }
    const nextState = !isMicOn;
    try {
      await roomRef.current.startAudio().catch(() => {});
      await roomRef.current.localParticipant.setMicrophoneEnabled(nextState);
      setIsMicOn(nextState);
      updateParticipantState(roomRef.current.localParticipant);
    } catch (e: any) {
      console.error('Failed to toggle microphone:', e);
    }
  }, [isMicOn, isSimulated, updateParticipantState]);

  const toggleCamera = useCallback(async () => {
    if (isSimulated || !roomRef.current) {
      setIsCameraOn((prev) => !prev);
      return;
    }
    const nextState = !isCameraOn;
    try {
      await roomRef.current.startAudio().catch(() => {});
      await roomRef.current.localParticipant.setCameraEnabled(nextState);
      setIsCameraOn(nextState);
      updateParticipantState(roomRef.current.localParticipant);
    } catch (e: any) {
      console.error('Failed to toggle camera:', e);
    }
  }, [isCameraOn, isSimulated, updateParticipantState]);

  // Unlock browser audio playback automatically on first user gesture when blocked
  const resumeAudio = useCallback(async () => {
    if (!roomRef.current) return;
    try {
      await roomRef.current.startAudio();
      setAudioPlaybackBlocked(!roomRef.current.canPlaybackAudio);
    } catch {
      // Browser still requires an interactive gesture
    }
  }, []);

  useEffect(() => {
    if (!audioPlaybackBlocked) return;
    const handleGesture = () => {
      resumeAudio();
    };
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('keydown', handleGesture);
    };
  }, [audioPlaybackBlocked, resumeAudio]);

  return {
    room,
    isConnected,
    isConnecting,
    isMicOn,
    isCameraOn,
    isSimulated,
    audioPlaybackBlocked,
    resumeAudio,
    participantsMedia,
    toggleMic,
    toggleCamera,
  };
}
