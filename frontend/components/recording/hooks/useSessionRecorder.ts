'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import type { ParticipantMediaState } from '@/components/media/hooks/useLiveKitRoom';

export type TranscriptStatus = 'idle' | 'complete' | 'fallback' | 'failed';

export function useSessionRecorder(
  roomId?: string,
  roomCode?: string,
  participantsMedia?: Map<string, ParticipantMediaState>
) {
  const [isRecording, setIsRecording] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedSessionId, setRecordedSessionId] = useState<string | null>(null);
  const [recordedPublicUrl, setRecordedPublicUrl] = useState<string | null>(null);
  const [transcriptStatus, setTranscriptStatus] = useState<TranscriptStatus>('idle');
  const [transcriptNotice, setTranscriptNotice] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const connectedTrackIdsRef = useRef<Set<string>>(new Set());
  const micStreamRef = useRef<MediaStream | null>(null);
  const participantsMediaRef = useRef(participantsMedia);

  useEffect(() => {
    participantsMediaRef.current = participantsMedia;
  }, [participantsMedia]);

  const attachRemoteAudioTracks = useCallback((mediaMap?: Map<string, ParticipantMediaState>) => {
    const ctx = audioContextRef.current;
    const dest = audioDestRef.current;
    if (!ctx || !dest || !mediaMap) return;

    mediaMap.forEach((media) => {
      if (media.isLocal) return;
      const track = media.audioTrack?.mediaStreamTrack;
      if (!track || track.readyState !== 'live' || connectedTrackIdsRef.current.has(track.id)) {
        return;
      }
      try {
        const stream = new MediaStream([track]);
        const source = ctx.createMediaStreamSource(stream);
        source.connect(dest);
        connectedTrackIdsRef.current.add(track.id);
      } catch (e) {
        console.warn('[useSessionRecorder] Failed to attach remote audio track:', e);
      }
    });
  }, []);

  // Dynamically attach remote peer audio tracks that arrive mid-recording
  useEffect(() => {
    if (!isRecording) return;
    attachRemoteAudioTracks(participantsMedia);
  }, [isRecording, participantsMedia, attachRemoteAudioTracks]);

  // ── Cleanup on unmount ─────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  const startRecording = useCallback(async () => {
    if (isRecording || !roomId) return;

    try {
      recordedChunksRef.current = [];

      // 1. Locate the Whiteboard drawing canvas (prefer Fabric's lower-canvas)
      const canvasEl = (document.querySelector('canvas.lower-canvas') ||
        document.querySelector('canvas')) as HTMLCanvasElement;
      let videoStream: MediaStream;

      if (canvasEl && typeof canvasEl.captureStream === 'function') {
        videoStream = canvasEl.captureStream(30);
      } else {
        // Fallback: request display / window capture if canvas not directly accessible
        videoStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      }

      // 2. Capture Audio (Microphone + System Audio)
      let micStream: MediaStream | null = null;
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
          video: false,
        });
      } catch (e) {
        console.warn('Microphone stream capture skipped for recording:', e);
      }

      // 3. Compose combined MediaStream
      const compositeStream = new MediaStream();

      // Add video track from canvas
      const videoTrack = videoStream.getVideoTracks()[0];
      if (videoTrack) {
        compositeStream.addTrack(videoTrack);
      }

      // Mix local microphone + remote LiveKit peer audio tracks
      const remoteTracksExist = Array.from(participantsMediaRef.current?.values() ?? []).some(
        (m) => !m.isLocal && m.audioTrack?.mediaStreamTrack
      );
      micStreamRef.current = micStream;
      connectedTrackIdsRef.current.clear();

      if ((micStream && micStream.getAudioTracks().length > 0) || remoteTracksExist) {
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        audioContextRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();
        audioDestRef.current = dest;

        if (micStream && micStream.getAudioTracks().length > 0) {
          const micSource = audioCtx.createMediaStreamSource(micStream);
          micSource.connect(dest);
        }

        attachRemoteAudioTracks(participantsMediaRef.current);
        dest.stream.getAudioTracks().forEach((t) => compositeStream.addTrack(t));
      }

      // 4. Initialize MediaRecorder
      let mimeType = 'video/webm;codecs=vp8,opus';
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : '';
      }

      const recorder = mimeType
        ? new MediaRecorder(compositeStream, { mimeType })
        : new MediaRecorder(compositeStream);

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.start(1000); // 1-second chunks
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingSeconds(0);

      // Start elapsed timer
      timerIntervalRef.current = setInterval(() => {
        setRecordingSeconds((sec) => sec + 1);
      }, 1000);
    } catch (err: any) {
      console.error('[useSessionRecorder] Failed to start recording:', err);
      alert('Could not start recording: ' + err.message);
    }
  }, [isRecording, roomId]);

  const stopRecording = useCallback(async () => {
    if (!mediaRecorderRef.current || !isRecording || !roomId) return;

    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    const duration = recordingSeconds;
    setIsRecording(false);
    setIsUploading(true);
    setTranscriptStatus('idle');
    setTranscriptNotice(null);

    const recorder = mediaRecorderRef.current;

    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    audioDestRef.current = null;
    connectedTrackIdsRef.current.clear();

    try {
      const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
      if (blob.size === 0) {
        throw new Error('Recording captured 0 bytes.');
      }
      const filename = `recording-${Date.now()}.webm`;

      // 1. Request upload target (Cloudflare R2 or Supabase Storage fallback)
      const res = await fetch('/api/recording/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, filename }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Upload URL request failed: ${res.status}`);
      }

      const data = await res.json();
      const {
        storageProvider,
        uploadUrl,
        uploadPath,
        uploadToken,
        publicUrl,
        sessionId,
        simulated,
      } = data;

      // 2. Upload recording binary
      if (storageProvider === 'supabase' && uploadPath && uploadToken) {
        const supabase = createClient();
        const { error: supaErr } = await supabase.storage
          .from('recordings')
          .uploadToSignedUrl(uploadPath, uploadToken, blob, {
            contentType: 'video/webm',
          });
        if (supaErr) {
          throw new Error(`Supabase recording upload failed: ${supaErr.message}`);
        }
      } else if (uploadUrl && !simulated) {
        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'video/webm' },
          body: blob,
        });
        if (!putRes.ok) {
          throw new Error(`Recording upload failed: ${putRes.status}`);
        }
      }

      // 3. Trigger transcription pipeline (include recorded media when <= 18 MB for inline Gemini)
      const formData = new FormData();
      formData.append('sessionId', sessionId);
      formData.append('durationSeconds', String(duration));
      if (roomCode) formData.append('roomCode', roomCode);
      if (blob.size <= 18 * 1024 * 1024) {
        formData.append('media', blob, filename);
      }

      const transcribeRes = await fetch('/api/recording/transcribe', {
        method: 'POST',
        body: formData,
      });

      if (!transcribeRes.ok) {
        const errData = await transcribeRes.json().catch(() => ({}));
        setTranscriptStatus('failed');
        setTranscriptNotice(errData.error || `Transcription failed (${transcribeRes.status})`);
      } else {
        const trData = await transcribeRes.json();
        if (trData.simulated || trData.status === 'failed') {
          setTranscriptStatus('fallback');
          setTranscriptNotice(
            trData.fallbackReason || 'Used fallback transcript because live audio transcription failed.'
          );
        } else {
          setTranscriptStatus('complete');
          setTranscriptNotice(null);
        }
      }

      setRecordedSessionId(sessionId);
      setRecordedPublicUrl(publicUrl);
    } catch (err: any) {
      console.error('[useSessionRecorder] Failed to upload/process recording:', err);
      alert('Error uploading session recording: ' + err.message);
    } finally {
      setIsUploading(false);
    }
  }, [isRecording, roomId, recordingSeconds, roomCode]);

  return {
    isRecording,
    isUploading,
    recordingSeconds,
    recordedSessionId,
    recordedPublicUrl,
    transcriptStatus,
    transcriptNotice,
    startRecording,
    stopRecording,
  };
}
