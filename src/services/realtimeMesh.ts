import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Room as LiveKitRoom,
  RoomEvent,
  Track,
  VideoPresets,
  RemoteParticipant,
  RemoteVideoTrack,
  Participant
} from 'livekit-client';
import { RoomOccupant, LiveSpeechMessage, VirtualGift, Room } from '../types';
import { getApiUrl, getWsUrl } from '../config/env';
import {
  startRelayAudioCapture,
  playRelayedPcmChunk,
  clearPeerRelayCursor,
  resumeRelayPlaybackAudio
} from './serverAudioRelay';

const livekitVideoTrackRegistry = new Map<string, RemoteVideoTrack>();

export type VideoClarityMode = 'auto' | 'night' | 'day';
const VIDEO_CLARITY_STORAGE_KEY = 'ow_video_clarity_mode';

function loadSavedClarityMode(): VideoClarityMode {
  try {
    const raw = localStorage.getItem(VIDEO_CLARITY_STORAGE_KEY);
    if (raw === 'night' || raw === 'day' || raw === 'auto') return raw;
  } catch {}
  return 'auto';
}

export function getBaseUserId(id?: string | null): string {
  return String(id || '').split('__')[0].trim();
}

export function isSameAccountId(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const baseA = getBaseUserId(a);
  const baseB = getBaseUserId(b);
  if (!baseA || !baseB) return false;
  if (baseA.startsWith('guest') || baseB.startsWith('guest')) return false;
  if (baseA === 'pending-auth' || baseB === 'pending-auth') return false;
  return baseA === baseB;
}

function purgeDuplicateAccountPeers(
  map: Map<string, RemotePeerData>,
  _incomingId: string,
  selfPeerId: string
): void {
  // Only prune exact same-tab peerId; distinct devices/tabs sharing an account stay connected simultaneously
  if (selfPeerId && map.has(selfPeerId)) {
    map.delete(selfPeerId);
  }
}

export function attachLiveKitVideoIfRegistered(
  stream: MediaStream | null | undefined,
  videoEl: HTMLVideoElement
): (() => void) | null {
  if (!stream) return null;
  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) return null;
  const lkTrack = livekitVideoTrackRegistry.get(videoTrack.id);
  if (!lkTrack) return null;
  lkTrack.attach(videoEl);
  return () => {
    try {
      lkTrack.detach(videoEl);
    } catch {}
  };
}

export interface RemotePeerData {
  id: string;
  name: string;
  avatar: string;
  country?: string;
  countryFlag?: string;
  role?: string;
  seatNumber?: number | null;
  isMuted: boolean;
  isVideoOn: boolean;
  isSpeaking: boolean;
  preferredLang?: string;
  stream?: MediaStream;
  relayVideoFrame?: string;
  connectionMode?: 'connecting' | 'p2p' | 'relay';
}

interface UseRealtimeRoomOptions {
  roomId: string;
  currentUser: {
    id: string;
    fullName: string;
    avatarUrl: string;
    roleTitle?: string;
    nationality?: string;
    preferredLang?: string;
  };
  enabled?: boolean;
  onMessageReceived?: (msg: LiveSpeechMessage) => void;
  onMessageUpdated?: (messageId: string, translations: Record<string, string>) => void;
  onRoomHistory?: (roomId: string, messages: LiveSpeechMessage[]) => void;
  onRoomCreated?: (room: Room) => void;
  onGiftReceived?: (gift: VirtualGift, senderName: string, recipientId?: string) => void;
  onSeatDenied?: (seatNumber: number, occupiedBy: string) => void;
}

const ICE_CACHE_KEY = 'ow_ice_config_v3';

const DEFAULT_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' }
  ],
  iceCandidatePoolSize: 4,
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require'
};

function loadCachedIceConfig(): RTCConfiguration {
  try {
    const raw = localStorage.getItem(ICE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.iceServers) && parsed.iceServers.length > 0) {
        return { ...DEFAULT_ICE_CONFIG, iceServers: parsed.iceServers };
      }
    }
  } catch {}
  return DEFAULT_ICE_CONFIG;
}

/**
 * Tune Opus audio & WebRTC video SDP parameters:
 * - Opus: 64kbps studio HD voice (32kbps on 2G/3G), 10ms minptime, in-band FEC & DTX
 * - Video: high start/min/max bitrates so WebRTC opens razor-sharp immediately without blurry ramp-up
 */
function optimizeSdpForVoice(sdp?: string): string | undefined {
  if (!sdp) return sdp;
  try {
    let tuned = sdp;
    const lowBw = isConstrainedNetwork();
    const targetAudioBps = lowBw ? 32000 : 64000;

    const opusMatch = tuned.match(/a=rtpmap:(\d+)\s+opus\/48000\/2/i);
    if (opusMatch) {
      const pt = opusMatch[1];
      const fmtpRegex = new RegExp(`a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'i');
      const extraAudioParams = `minptime=10;useinbandfec=1;usedtx=1;maxaveragebitrate=${targetAudioBps}`;
      if (fmtpRegex.test(tuned)) {
        tuned = tuned.replace(fmtpRegex, (_m, existing) => {
          const cleaned = existing
            .split(';')
            .map((s: string) => s.trim())
            .filter(
              (s: string) =>
                s &&
                !s.startsWith('maxaveragebitrate=') &&
                !s.startsWith('usedtx=') &&
                !s.startsWith('useinbandfec=') &&
                !s.startsWith('minptime=') &&
                !s.startsWith('cbr=')
            );
          cleaned.push(extraAudioParams);
          return `a=fmtp:${pt} ${cleaned.join(';')}`;
        });
      } else {
        tuned = tuned.replace(
          new RegExp(`a=rtpmap:${pt}\\s+opus\\/48000\\/2\\r?\\n`, 'i'),
          (match) => `${match}a=fmtp:${pt} ${extraAudioParams}\r\n`
        );
      }
    }

    const videoCodecMatches = Array.from(tuned.matchAll(/a=rtpmap:(\d+)\s+(VP8|VP9|H264|AV1)\/90000/gi));
    const videoBitrateHint = lowBw
      ? 'x-google-min-bitrate=250;x-google-start-bitrate=650;x-google-max-bitrate=1200'
      : 'x-google-min-bitrate=400;x-google-start-bitrate=1500;x-google-max-bitrate=2800';
    for (const m of videoCodecMatches) {
      const vpt = m[1];
      const fmtpRegex = new RegExp(`a=fmtp:${vpt}\\s+([^\\r\\n]+)`, 'i');
      if (fmtpRegex.test(tuned)) {
        tuned = tuned.replace(fmtpRegex, (_full, existing) => {
          const cleaned = existing
            .split(';')
            .map((s: string) => s.trim())
            .filter(
              (s: string) =>
                s &&
                !s.startsWith('x-google-min-bitrate=') &&
                !s.startsWith('x-google-start-bitrate=') &&
                !s.startsWith('x-google-max-bitrate=')
            );
          cleaned.push(videoBitrateHint);
          return `a=fmtp:${vpt} ${cleaned.join(';')}`;
        });
      } else {
        tuned = tuned.replace(
          new RegExp(`a=rtpmap:${vpt}\\s+(?:VP8|VP9|H264|AV1)\\/90000\\r?\\n`, 'i'),
          (match) => `${match}a=fmtp:${vpt} ${videoBitrateHint}\r\n`
        );
      }
    }

    return tuned;
  } catch {
    return sdp;
  }
}

function preferHardwareVideoCodecs(pc: RTCPeerConnection) {
  try {
    const caps = typeof RTCRtpReceiver !== 'undefined' && RTCRtpReceiver.getCapabilities
      ? RTCRtpReceiver.getCapabilities('video')
      : null;
    if (!caps?.codecs?.length) return;
    const priority = ['video/H264', 'video/VP9', 'video/AV1', 'video/VP8'];
    const sorted = [...caps.codecs].sort((a, b) => {
      const ia = priority.findIndex((p) => a.mimeType.toLowerCase() === p.toLowerCase());
      const ib = priority.findIndex((p) => b.mimeType.toLowerCase() === p.toLowerCase());
      const ra = ia === -1 ? 99 : ia;
      const rb = ib === -1 ? 99 : ib;
      return ra - rb;
    });
    pc.getTransceivers?.().forEach((tr) => {
      if (
        (tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video') &&
        typeof (tr as any).setCodecPreferences === 'function'
      ) {
        try {
          (tr as any).setCodecPreferences(sorted);
        } catch {}
      }
    });
  } catch {}
}

function tuneSenderParams(sender: RTCRtpSender, kind: 'audio' | 'video', lowBandwidth: boolean) {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    if (kind === 'audio') {
      params.encodings[0].maxBitrate = lowBandwidth ? 32_000 : 64_000;
      (params.encodings[0] as any).priority = 'high';
      (params.encodings[0] as any).networkPriority = 'high';
    } else {
      (params as any).degradationPreference = lowBandwidth ? 'balanced' : 'maintain-resolution';
      params.encodings[0].maxBitrate = lowBandwidth ? 750_000 : 2_500_000;
      params.encodings[0].maxFramerate = lowBandwidth ? 24 : 30;
      (params.encodings[0] as any).priority = 'medium';
      (params.encodings[0] as any).networkPriority = 'medium';
    }
    sender.setParameters(params).catch(() => {});
  } catch {}
}

function applyHardwareCameraEnhancements(
  track: MediaStreamTrack | null | undefined,
  _clarityMode: VideoClarityMode
) {
  if (!track || track.kind !== 'video' || track.readyState !== 'live') return;
  try {
    if ('contentHint' in track) {
      track.contentHint = 'motion';
    }
  } catch {}
  // Note: Day/Night HD exposure, contrast, and color balance are rendered cleanly via GPU CSS filters
  // in EdgeToEdgeVideo so Android/Samsung Camera2 drivers are never reconfigured or aborted mid-stream.
}

function isConstrainedNetwork(): boolean {
  try {
    const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    if (!conn) return false;
    if (conn.saveData) return true;
    const type = String(conn.effectiveType || '').toLowerCase();
    return type === 'slow-2g' || type === '2g' || type === '3g';
  } catch {
    return false;
  }
}

export function useRealtimeRoom({
  roomId,
  currentUser,
  enabled = true,
  onMessageReceived,
  onMessageUpdated,
  onRoomHistory,
  onRoomCreated,
  onGiftReceived,
  onSeatDenied
}: UseRealtimeRoomOptions) {
  const [isConnected, setIsConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const cameraErrorRef = useRef<string | null>(null);
  const setCameraErrorSafe = useCallback((err: string | null) => {
    cameraErrorRef.current = err;
    setCameraError(err);
  }, []);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [videoClarityMode, setVideoClarityModeState] = useState<VideoClarityMode>(loadSavedClarityMode);
  const [remotePeers, setRemotePeers] = useState<Map<string, RemotePeerData>>(new Map());
  const [seatNumber, setSeatNumber] = useState<number | null>(null);

  const videoClarityModeRef = useRef<VideoClarityMode>(videoClarityMode);
  videoClarityModeRef.current = videoClarityMode;

  const setVideoClarityMode = useCallback((mode: VideoClarityMode) => {
    setVideoClarityModeState(mode);
    videoClarityModeRef.current = mode;
    try {
      localStorage.setItem(VIDEO_CLARITY_STORAGE_KEY, mode);
    } catch {}
    const vTrack = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
    applyHardwareCameraEnhancements(vTrack, mode);
  }, []);

  const cycleVideoClarityMode = useCallback(() => {
    const order: VideoClarityMode[] = ['auto', 'night', 'day'];
    const next = order[(order.indexOf(videoClarityModeRef.current) + 1) % order.length];
    setVideoClarityMode(next);
  }, [setVideoClarityMode]);

  const socketRef = useRef<WebSocket | null>(null);
  const livekitRoomRef = useRef<LiveKitRoom | null>(null);
  const livekitActiveRef = useRef<boolean>(false);
  const livekitStatusRef = useRef<'pending' | 'active' | 'fallback'>('pending');
  const livekitInitPromiseRef = useRef<Promise<boolean> | null>(null);
  const sfuConfiguredRef = useRef<boolean | null>(null);
  const lastAcquireFacingRef = useRef<'user' | 'environment'>('user');
  const acquireInFlightRef = useRef<{ facing: 'user' | 'environment'; startedAt: number; promise: Promise<MediaStream | null> } | null>(null);
  const hiddenRelayVideoRef = useRef<HTMLVideoElement | null>(null);
  const triggerRelayFrameRef = useRef<(() => void) | null>(null);
  const trackEndedRetryRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const negotiatedTracksRef = useRef<WeakMap<RTCPeerConnection, Set<string>>>(new WeakMap());
  const pendingSyncPeersRef = useRef<Set<string>>(new Set());
  const syncingPeersRef = useRef<Set<string>>(new Set());
  const iceCandidateQueueRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const iceConfigRef = useRef<RTCConfiguration>(loadCachedIceConfig());
  const rtcConfigPromiseRef = useRef<Promise<void> | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const rawAudioTrackRef = useRef<MediaStreamTrack | null>(null);

  // Single consolidated AudioContext for speaking detection
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  const micSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micDestNodeRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const analyserSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const speakingTimerRef = useRef<number | null>(null);

  // Unique per-tab/per-device peer identity so two phones with the same account never kick each other out
  const tabIdRef = useRef<string>('');
  if (!tabIdRef.current) {
    try {
      const existing = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ow_tab_id') : null;
      if (existing) {
        tabIdRef.current = existing;
      } else {
        const created = Math.random().toString(36).slice(2, 8);
        tabIdRef.current = created;
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('ow_tab_id', created);
        }
      }
    } catch {
      tabIdRef.current = Math.random().toString(36).slice(2, 8);
    }
  }
  const selfPeerId =
    currentUser.id && currentUser.id !== 'pending-auth'
      ? `${currentUser.id}__${tabIdRef.current}`
      : `guest__${tabIdRef.current}`;

  // Server Media Relay Tracking (Fallback when LIVEKIT_URL is unconfigured or P2P NAT blocked)
  const p2pWatchdogTimersRef = useRef<Map<string, number>>(new Map());
  const relayIncomingPeersRef = useRef<Set<string>>(new Set());
  const relayOutgoingTargetsRef = useRef<Set<string>>(new Set());
  const verifiedP2PAudioPeersRef = useRef<Set<string>>(new Set());
  const verifiedP2PVideoPeersRef = useRef<Set<string>>(new Set());
  const lastRtpCountersRef = useRef<Map<string, { totalBytes: number; audioBytes: number; videoFrames: number }>>(new Map());
  const stopRelayAudioCaptureRef = useRef<(() => void) | null>(null);
  const relayVideoTimerRef = useRef<number | null>(null);

  // Fresh refs for callbacks & state
  const isMicMutedRef = useRef(isMicMuted);
  isMicMutedRef.current = isMicMuted;
  const isVideoOffRef = useRef(isVideoOff);
  isVideoOffRef.current = isVideoOff;
  const cameraFacingRef = useRef(cameraFacing);
  cameraFacingRef.current = cameraFacing;
  const seatNumberRef = useRef(seatNumber);
  seatNumberRef.current = seatNumber;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const selfPeerIdRef = useRef(selfPeerId);
  selfPeerIdRef.current = selfPeerId;
  const remotePeersRef = useRef(remotePeers);
  remotePeersRef.current = remotePeers;
  const callbacksRef = useRef({
    onMessageReceived,
    onMessageUpdated,
    onRoomHistory,
    onRoomCreated,
    onGiftReceived,
    onSeatDenied
  });
  callbacksRef.current = {
    onMessageReceived,
    onMessageUpdated,
    onRoomHistory,
    onRoomCreated,
    onGiftReceived,
    onSeatDenied
  };

  // Returns the single shared AudioContext instance to prevent duplicate mobile audio graphs
  const getSharedAudioContext = useCallback((): AudioContext | null => {
    try {
      if (sharedAudioCtxRef.current && sharedAudioCtxRef.current.state !== 'closed') {
        return sharedAudioCtxRef.current;
      }
      const userAct = (navigator as any).userActivation;
      if (userAct && userAct.hasBeenActive === false) {
        return null;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      sharedAudioCtxRef.current = ctx;
      return ctx;
    } catch {
      return null;
    }
  }, []);

  // Load & cache STUN + TURN config and SFU status from backend (awaited with short cap before first PC)
  useEffect(() => {
    let cancelled = false;
    const p = fetch(getApiUrl('/api/rtc-config'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (typeof data.sfuConfigured === 'boolean') {
          sfuConfiguredRef.current = data.sfuConfigured;
          if (!data.sfuConfigured && livekitStatusRef.current === 'pending') {
            livekitStatusRef.current = 'fallback';
          }
        }
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          const nextConfig: RTCConfiguration = {
            ...DEFAULT_ICE_CONFIG,
            iceServers: data.iceServers
          };
          iceConfigRef.current = nextConfig;
          try {
            localStorage.setItem(ICE_CACHE_KEY, JSON.stringify({ iceServers: data.iceServers }));
          } catch {}
        }
      })
      .catch(() => {});
    rtcConfigPromiseRef.current = p;
    return () => {
      cancelled = true;
    };
  }, []);

  // Synchronizes localStream tracks cleanly onto a PeerConnection & sends re-offer ONLY when stable & needed
  const syncTracksToPeer = useCallback(async (pc: RTCPeerConnection, targetPeerId: string): Promise<void> => {
    const stream = localStreamRef.current;
    if (!stream || stream.getTracks().length === 0 || pc.signalingState === 'closed') return;

    if (pc.signalingState !== 'stable' || syncingPeersRef.current.has(targetPeerId)) {
      // Even while signaling is mid-handshake, immediately bind live tracks to empty sendrecv senders
      const senders = pc.getSenders();
      stream.getTracks().forEach((track) => {
        const s = senders.find((sender) => sender.track?.kind === track.kind || (!sender.track && sender.dtmf !== undefined === (track.kind === 'audio')));
        if (s && !s.track) {
          s.replaceTrack(track).catch(() => {});
        }
      });
      pendingSyncPeersRef.current.add(targetPeerId);
      return;
    }
    pendingSyncPeersRef.current.delete(targetPeerId);
    syncingPeersRef.current.add(targetPeerId);

    try {
      const lowBandwidth = isConstrainedNetwork();
      const transceivers = pc.getTransceivers ? pc.getTransceivers() : [];
      const senders = pc.getSenders();
      let negotiated = negotiatedTracksRef.current.get(pc);
      if (!negotiated) {
        negotiated = new Set<string>();
        negotiatedTracksRef.current.set(pc, negotiated);
      }
      let needsRenegotiation = false;
      const replacePromises: Promise<void>[] = [];

      stream.getTracks().forEach((track) => {
        const matchingTransceiver = transceivers.find(
          (tr) => tr.sender?.track?.kind === track.kind || tr.receiver?.track?.kind === track.kind
        );
        const existingSender =
          matchingTransceiver?.sender || senders.find((s) => s.track?.kind === track.kind);

        if (existingSender) {
          const directionWasRecvOrInactive =
            matchingTransceiver &&
            (matchingTransceiver.direction === 'recvonly' ||
              matchingTransceiver.direction === 'inactive' ||
              matchingTransceiver.currentDirection === 'recvonly' ||
              matchingTransceiver.currentDirection === 'inactive');

          if (matchingTransceiver && directionWasRecvOrInactive) {
            try {
              matchingTransceiver.direction = 'sendrecv';
            } catch {}
            needsRenegotiation = true;
          }
          if (!matchingTransceiver || !existingSender.track) {
            needsRenegotiation = true;
          }
          if (existingSender.track?.id !== track.id) {
            replacePromises.push(
              existingSender.replaceTrack(track).catch(() => {})
            );
          }
          negotiated!.add(track.id);
          tuneSenderParams(existingSender, track.kind === 'audio' ? 'audio' : 'video', lowBandwidth);
        } else {
          const newSender = pc.addTrack(track, stream);
          tuneSenderParams(newSender, track.kind === 'audio' ? 'audio' : 'video', lowBandwidth);
          needsRenegotiation = true;
        }
      });

      if (replacePromises.length > 0) {
        await Promise.all(replacePromises);
      }

      if (needsRenegotiation && pc.signalingState === 'stable' && socketRef.current?.readyState === WebSocket.OPEN) {
        const user = currentUserRef.current;
        preferHardwareVideoCodecs(pc);
        const offer = await pc.createOffer();
        if (pc.signalingState !== 'stable') return;
        const tunedSdp = optimizeSdpForVoice(offer.sdp);
        await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
        stream.getTracks().forEach((t) => negotiated!.add(t.id));
        if (socketRef.current?.readyState === WebSocket.OPEN) {
          socketRef.current.send(JSON.stringify({
            type: 'webrtc-offer',
            targetPeerId,
            sdp: pc.localDescription,
            caller: {
              id: selfPeerIdRef.current,
              name: user.fullName,
              avatar: user.avatarUrl,
              role: user.roleTitle,
              preferredLang: user.preferredLang,
              isMuted: isMicMutedRef.current,
              isVideoOn: !isVideoOffRef.current,
              seatNumber: seatNumberRef.current
            }
          }));
        }
      }
    } catch {
    } finally {
      syncingPeersRef.current.delete(targetPeerId);
      if (pendingSyncPeersRef.current.has(targetPeerId) && pc.signalingState === 'stable') {
        void syncTracksToPeer(pc, targetPeerId);
      }
    }
  }, []);

  // Restart Server Media Relay PCM capture (only in non-LiveKit fallback mode)
  const ensureRelayAudioCapture = useCallback((stream: MediaStream | null) => {
    if (stopRelayAudioCaptureRef.current) {
      stopRelayAudioCaptureRef.current();
      stopRelayAudioCaptureRef.current = null;
    }
    if (livekitActiveRef.current) return;
    if (!stream || stream.getAudioTracks().length === 0) return;

    stopRelayAudioCaptureRef.current = startRelayAudioCapture(
      stream,
      () =>
        !livekitActiveRef.current &&
        !isMicMutedRef.current &&
        relayOutgoingTargetsRef.current.size > 0 &&
        socketRef.current?.readyState === WebSocket.OPEN,
      (pcm16Base64, sampleRate) => {
        if (
          !livekitActiveRef.current &&
          socketRef.current?.readyState === WebSocket.OPEN &&
          relayOutgoingTargetsRef.current.size > 0
        ) {
          socketRef.current.send(JSON.stringify({
            type: 'relay-media-audio',
            pcm16: pcm16Base64,
            sampleRate,
            targetPeerIds: Array.from(relayOutgoingTargetsRef.current)
          }));
        }
      }
    );
  }, []);

  // Attach low-CPU speaking detector onto the single shared AudioContext
  const attachSpeakingAnalyser = useCallback(
    (stream: MediaStream | null) => {
      if (speakingTimerRef.current) {
        window.clearInterval(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      if (analyserSourceNodeRef.current) {
        try {
          analyserSourceNodeRef.current.disconnect();
        } catch {}
        analyserSourceNodeRef.current = null;
      }
      analyserRef.current = null;

      if (!stream || stream.getAudioTracks().length === 0) return;

      const audioCtx = getSharedAudioContext();
      if (!audioCtx) return;

      try {
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        analyserSourceNodeRef.current = source;
        analyserRef.current = analyser;

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        speakingTimerRef.current = window.setInterval(() => {
          if (!analyserRef.current) return;
          if (isMicMutedRef.current) {
            setIsSpeaking((prev) => (prev ? false : prev));
            return;
          }
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          analyserRef.current.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < bufferLength; i++) {
            sum += dataArray[i];
          }
          const average = sum / bufferLength;
          const speaking = average > 18;
          setIsSpeaking((prev) => {
            if (prev !== speaking && socketRef.current?.readyState === WebSocket.OPEN) {
              socketRef.current.send(JSON.stringify({
                type: 'media-toggle',
                isSpeaking: speaking
              }));
            }
            return speaking;
          });
        }, 180);
      } catch {
        // Safely defer analyser setup if audio context is unavailable
      }
    },
    [getSharedAudioContext]
  );

  // Use clean hardware-processed microphone track directly so suspended AudioContext never silences outbound WebRTC voice
  const buildFarFieldAudioTrack = useCallback(
    (rawTrack: MediaStreamTrack): MediaStreamTrack => {
      rawAudioTrackRef.current = rawTrack;
      rawTrack.enabled = !isMicMutedRef.current;
      return rawTrack;
    },
    []
  );

  // Sync localStream from active LiveKit room publications (without dropping warm video mid-publish)
  const syncLiveKitLocalStream = useCallback(
    (lkRoom: LiveKitRoom, preserveWarmVideoIfPending = false) => {
      const tracks: MediaStreamTrack[] = [];
      const micPub =
        lkRoom.localParticipant.getTrackPublication(Track.Source.Microphone) ||
        Array.from(lkRoom.localParticipant.audioTrackPublications.values()).find(
          (p) => p.track?.mediaStreamTrack?.readyState === 'live'
        );
      const camPub =
        lkRoom.localParticipant.getTrackPublication(Track.Source.Camera) ||
        Array.from(lkRoom.localParticipant.videoTrackPublications.values()).find(
          (p) => p.track?.mediaStreamTrack?.readyState === 'live'
        );

      if (micPub?.track?.mediaStreamTrack && micPub.track.mediaStreamTrack.readyState === 'live') {
        tracks.push(micPub.track.mediaStreamTrack);
      }
      if (camPub?.track?.mediaStreamTrack && camPub.track.mediaStreamTrack.readyState === 'live') {
        applyHardwareCameraEnhancements(camPub.track.mediaStreamTrack, videoClarityModeRef.current);
        tracks.push(camPub.track.mediaStreamTrack);
      } else if (preserveWarmVideoIfPending && !isVideoOffRef.current) {
        const warmVideo = localStreamRef.current
          ?.getVideoTracks()
          .find((t) => t.readyState === 'live');
        if (warmVideo) {
          applyHardwareCameraEnhancements(warmVideo, videoClarityModeRef.current);
          tracks.push(warmVideo);
        }
      }

      const existingSig = localStreamRef.current
        ? localStreamRef.current.getTracks().map((t) => `${t.id}:${t.readyState}`).sort().join(',')
        : '';
      const nextSig = tracks.map((t) => `${t.id}:${t.readyState}`).sort().join(',');
      if (existingSig === nextSig && (tracks.length > 0 || localStreamRef.current === null)) {
        return;
      }

      const nextStream = tracks.length > 0 ? new MediaStream(tracks) : null;
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      attachSpeakingAnalyser(nextStream);
    },
    [attachSpeakingAnalyser]
  );

  // Hardware-safe direct camera acquisition ladder (used by both P2P/Relay and LiveKit fallback)
  const acquireHardwareVideoTrack = useCallback(async (facing: 'user' | 'environment'): Promise<MediaStream> => {
    const lowBandwidth = isConstrainedNetwork();
    const primaryConstraint: MediaTrackConstraints = lowBandwidth
      ? { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 }, facingMode: facing }
      : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 }, facingMode: facing };

    const isDenied = (e: any) => e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError';
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: false, video: primaryConstraint });
    } catch (e1: any) {
      if (isDenied(e1)) throw e1;
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing } });
      } catch (e2: any) {
        if (isDenied(e2)) throw e2;
        try {
          return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing } } });
        } catch (e3: any) {
          if (isDenied(e3)) throw e3;
          try {
            return await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
          } catch (e4: any) {
            if (isDenied(e4)) throw e4;
            await new Promise((r) => setTimeout(r, 150));
            if (navigator.mediaDevices.enumerateDevices) {
              const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
              const cam = devs.find((d) => d.kind === 'videoinput' && d.deviceId);
              if (cam?.deviceId) {
                return await navigator.mediaDevices.getUserMedia({
                  audio: false,
                  video: { deviceId: { exact: cam.deviceId } }
                });
              }
            }
            return await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
          }
        }
      }
    }
  }, []);

  // Downgrade smoothly from LiveKit SFU to WebRTC/WebSocket fallback WITHOUT killing working camera/mic hardware
  const downgradeLiveKitToFallback = useCallback(
    async (lkRoom: LiveKitRoom | null, keptStream: MediaStream | null) => {
      livekitActiveRef.current = false;
      livekitStatusRef.current = 'fallback';
      if (livekitRoomRef.current === lkRoom) {
        livekitRoomRef.current = null;
      }
      if (lkRoom) {
        const tracksToKeep = keptStream?.getTracks().filter((t) => t.readyState === 'live') || [];
        for (const t of tracksToKeep) {
          await lkRoom.localParticipant.unpublishTrack(t, false).catch(() => {});
        }
        lkRoom.disconnect().catch(() => {});
      }
      if (keptStream && keptStream.getTracks().some((t) => t.readyState === 'live')) {
        localStreamRef.current = keptStream;
        setLocalStream(keptStream);
        attachSpeakingAnalyser(keptStream);
        peerConnectionsRef.current.forEach((pc, pid) => void syncTracksToPeer(pc, pid));
        if (socketRef.current?.readyState === WebSocket.OPEN) {
          const hasVideo = keptStream.getVideoTracks().some((t) => t.readyState === 'live');
          const hasAudio = keptStream.getAudioTracks().some((t) => t.readyState === 'live');
          socketRef.current.send(JSON.stringify({
            type: 'media-ready',
            hasAudio,
            hasVideo,
            isMuted: isMicMutedRef.current,
            isVideoOn: !isVideoOffRef.current && hasVideo
          }));
        }
      }
    },
    [attachSpeakingAnalyser, syncTracksToPeer]
  );

  // Sync a remote LiveKit participant's subscribed audio/video tracks into remotePeers
  const syncLiveKitParticipant = useCallback((participant: RemoteParticipant) => {
    const peerId = participant.identity;
    if (!peerId || peerId === selfPeerIdRef.current || isSameAccountId(peerId, currentUserRef.current.id)) return;

    const tracks: MediaStreamTrack[] = [];
    let isAudioMuted = true;
    let isVideoOn = false;

    participant.trackPublications.forEach((pub) => {
      if (pub.kind === Track.Kind.Audio) {
        isAudioMuted = pub.isMuted || !pub.track;
        if (pub.track?.mediaStreamTrack && pub.track.mediaStreamTrack.readyState === 'live') {
          tracks.push(pub.track.mediaStreamTrack);
        }
      } else if (pub.kind === Track.Kind.Video) {
        isVideoOn = !!pub.track && !pub.isMuted;
        if (pub.track && pub.track.mediaStreamTrack && pub.track.mediaStreamTrack.readyState === 'live') {
          livekitVideoTrackRegistry.set(
            pub.track.mediaStreamTrack.id,
            pub.track as RemoteVideoTrack
          );
          tracks.push(pub.track.mediaStreamTrack);
        }
      }
    });

    const newSig = tracks.map((t) => t.id).sort().join(',');

    setRemotePeers((prev) => {
      const next = new Map(prev);
      const existing = next.get(peerId);
      const existingSig = existing?.stream
        ? existing.stream.getTracks().map((t) => t.id).sort().join(',')
        : '';

      const streamToUse =
        tracks.length === 0
          ? undefined
          : existing?.stream && existingSig === newSig
          ? existing.stream
          : new MediaStream(tracks);

      purgeDuplicateAccountPeers(next, peerId, currentUserRef.current.id);
      next.set(peerId, {
        id: peerId,
        name: existing?.name || participant.name || 'ተሳታፊ',
        avatar: existing?.avatar || '',
        country: existing?.country,
        countryFlag: existing?.countryFlag,
        role: existing?.role,
        seatNumber: existing?.seatNumber,
        preferredLang: existing?.preferredLang || 'am',
        isMuted: isAudioMuted,
        isVideoOn,
        isSpeaking: participant.isSpeaking || existing?.isSpeaking || false,
        stream: streamToUse,
        relayVideoFrame: undefined,
        connectionMode: 'p2p'
      });
      return next;
    });
  }, []);

  // Instant Single-Shot Media Acquisition (reuse warm tracks across all 16 houses & deduplicate StrictMode calls)
  // In LiveKit SFU mode, reuses LiveKit's capture pipeline and transparently falls back to direct getUserMedia + publishTrack.
  const acquireMedia = useCallback(async (
    facing: 'user' | 'environment' = 'user',
    preserveExistingAudio = false,
    forceRetry = false
  ) => {
    if (forceRetry) {
      isVideoOffRef.current = false;
      setIsVideoOff(false);
      setCameraErrorSafe(null);
    }

    if (livekitActiveRef.current && livekitRoomRef.current) {
      const lkRoom = livekitRoomRef.current;
      try {
        const existingCamPub =
          lkRoom.localParticipant.getTrackPublication(Track.Source.Camera) ||
          Array.from(lkRoom.localParticipant.videoTrackPublications.values()).find(
            (p) => p.track?.mediaStreamTrack?.readyState === 'live'
          );
        const existingLkVideo = existingCamPub?.track?.mediaStreamTrack;

        if (!isVideoOffRef.current) {
          if (
            existingLkVideo &&
            existingLkVideo.readyState === 'live' &&
            lastAcquireFacingRef.current === facing
          ) {
            existingLkVideo.enabled = true;
            applyHardwareCameraEnhancements(existingLkVideo, videoClarityModeRef.current);
          } else {
            if (existingLkVideo && lastAcquireFacingRef.current !== facing) {
              await lkRoom.localParticipant.setCameraEnabled(false).catch(() => {});
              await new Promise((r) => setTimeout(r, 140));
            }
            let enabledViaLiveKit = false;
            try {
              await lkRoom.localParticipant.setCameraEnabled(true, { facingMode: facing });
              enabledViaLiveKit =
                lkRoom.localParticipant
                  .getTrackPublication(Track.Source.Camera)
                  ?.track?.mediaStreamTrack?.readyState === 'live';
            } catch (camErr: any) {
              const camDenied = camErr?.name === 'NotAllowedError' || camErr?.name === 'PermissionDeniedError';
              if (camDenied) throw camErr;
            }

            if (!enabledViaLiveKit) {
              // Hardware-safe direct getUserMedia + publishTrack (avoids Camera2 LiveKit capture lock)
              const directStream = await acquireHardwareVideoTrack(facing);
              const rawVideo = directStream.getVideoTracks()[0];
              if (!rawVideo || rawVideo.readyState !== 'live') {
                throw new Error('NO_LIVE_VIDEO_TRACK');
              }
              applyHardwareCameraEnhancements(rawVideo, videoClarityModeRef.current);
              const existingAudio = localStreamRef.current
                ?.getAudioTracks()
                .filter((t) => t.readyState === 'live') || [];
              const previewStream = new MediaStream([...existingAudio, rawVideo]);
              localStreamRef.current = previewStream;
              setLocalStream(previewStream);
              setCameraErrorSafe(null);

              try {
                await lkRoom.localParticipant.publishTrack(rawVideo, {
                  name: 'camera',
                  source: Track.Source.Camera
                });
              } catch {
                // LiveKit SFU publish rejected (e.g. mobile carrier ICE/WebRTC block) -> keep camera & downgrade cleanly
                lastAcquireFacingRef.current = facing;
                await downgradeLiveKitToFallback(lkRoom, previewStream);
                ensureRelayAudioCapture(previewStream);
                if (relayOutgoingTargetsRef.current.size > 0) {
                  triggerRelayFrameRef.current?.();
                }
                return previewStream;
              }
            }
          }
        } else {
          await lkRoom.localParticipant.setCameraEnabled(false).catch(() => {});
        }

        if (!isMicMutedRef.current) {
          const existingMic =
            lkRoom.localParticipant.getTrackPublication(Track.Source.Microphone)
              ?.track?.mediaStreamTrack?.readyState === 'live';
          if (!existingMic) {
            await lkRoom.localParticipant.setMicrophoneEnabled(true).catch(() => {});
          }
        }
        setCameraErrorSafe(null);
        lastAcquireFacingRef.current = facing;
        syncLiveKitLocalStream(lkRoom);
      } catch (err: any) {
        const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
        setCameraErrorSafe(
          denied
            ? 'የካሜራ ወይም የድምፅ ፍቃድ አልተሰጠም። እባክዎ በስልክዎ/ብራውዘርዎ ፍቃድ ይስጡ።'
            : 'ካሜራ ወይም ማይክሮፎን ማግኘት አልተቻለም።'
        );
      }
      return localStreamRef.current;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraErrorSafe('ይህ ብራውዘር ወይም ዌብቪው ካሜራ/ማይክሮፎን አይደግፍም። እባክዎ በChrome ወይም Safari ይክፈቱ።');
      return null;
    }

    if (
      !preserveExistingAudio &&
      !forceRetry &&
      acquireInFlightRef.current &&
      acquireInFlightRef.current.facing === facing &&
      Date.now() - acquireInFlightRef.current.startedAt < 4000
    ) {
      return acquireInFlightRef.current.promise;
    }

    if (forceRetry && isVideoOffRef.current) {
      isVideoOffRef.current = false;
      setIsVideoOff(false);
    }

    const existingLiveAudioTrack =
      localStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live') || null;
    const existingLiveVideoTrack =
      localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') || null;

    // Zero-millisecond fast path: reuse existing live audio + video tracks when switching houses
    if (
      !preserveExistingAudio &&
      existingLiveAudioTrack &&
      (existingLiveVideoTrack || (isVideoOffRef.current && !forceRetry)) &&
      lastAcquireFacingRef.current === facing
    ) {
      existingLiveAudioTrack.enabled = !isMicMutedRef.current;
      if (existingLiveVideoTrack) {
        existingLiveVideoTrack.enabled = !isVideoOffRef.current;
        applyHardwareCameraEnhancements(existingLiveVideoTrack, videoClarityModeRef.current);
      }
      setCameraErrorSafe(null);
      setLocalStream(localStreamRef.current);
      ensureRelayAudioCapture(localStreamRef.current);
      if (!analyserRef.current) {
        attachSpeakingAnalyser(localStreamRef.current);
      }
      peerConnectionsRef.current.forEach((pc, pid) => void syncTracksToPeer(pc, pid));
      if (relayOutgoingTargetsRef.current.size > 0) {
        triggerRelayFrameRef.current?.();
      }
      if (socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({
          type: 'media-ready',
          hasAudio: true,
          hasVideo: !!existingLiveVideoTrack && !isVideoOffRef.current,
          isMuted: isMicMutedRef.current,
          isVideoOn: !isVideoOffRef.current && !!existingLiveVideoTrack
        }));
      }
      return localStreamRef.current;
    }

    const runAcquire = async (): Promise<MediaStream | null> => {
      const lowBandwidth = isConstrainedNetwork();
      const prevFacing = lastAcquireFacingRef.current;

      const audioConstraint: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: { ideal: 48000 }
      };
      // Use native camera sensor aspect & flexible ideal framerate (never invert W/H or set max framerate caps)
      const videoConstraint: MediaTrackConstraints = lowBandwidth
        ? {
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24 },
            facingMode: facing
          }
        : {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
            facingMode: facing
          };

      const isPermissionDeniedErr = (err: any) =>
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';

      const acquireAudioWithFallback = async (): Promise<MediaStream> => {
        try {
          return await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
        } catch (err: any) {
          if (isPermissionDeniedErr(err)) throw err;
          try {
            return await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
              video: false
            });
          } catch (err2: any) {
            if (isPermissionDeniedErr(err2)) throw err2;
            return await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          }
        }
      };

      const acquireVideoWithFallback = async (): Promise<MediaStream> => {
        try {
          return await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraint });
        } catch (err1: any) {
          if (isPermissionDeniedErr(err1)) throw err1;
          try {
            return await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: { facingMode: facing }
            });
          } catch (err2: any) {
            if (isPermissionDeniedErr(err2)) throw err2;
            try {
              return await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: { ideal: facing } }
              });
            } catch (err3: any) {
              if (isPermissionDeniedErr(err3)) throw err3;
              try {
                return await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
              } catch (err4: any) {
                if (isPermissionDeniedErr(err4)) throw err4;
                // Final hardware recovery: brief pause then pick first available videoinput deviceId
                await new Promise((r) => setTimeout(r, 120));
                if (navigator.mediaDevices.enumerateDevices) {
                  const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
                  const cam = devs.find((d) => d.kind === 'videoinput' && d.deviceId);
                  if (cam?.deviceId) {
                    return await navigator.mediaDevices.getUserMedia({
                      audio: false,
                      video: { deviceId: { exact: cam.deviceId } }
                    });
                  }
                }
                return await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
              }
            }
          }
        }
      };

      let activeAudioTrack: MediaStreamTrack | null = existingLiveAudioTrack;
      // Preserve an already-live video track for the same camera facing so a follow-up call never steals/kills it
      let activeVideoTrack: MediaStreamTrack | null =
        existingLiveVideoTrack &&
        existingLiveVideoTrack.readyState === 'live' &&
        facing === prevFacing &&
        !isVideoOffRef.current
          ? existingLiveVideoTrack
          : null;
      let combinedErr: any = null;
      let videoErr: any = null;

      // Fast path on initial open: request audio + video simultaneously ONLY when neither track is already open
      if (!activeAudioTrack && !activeVideoTrack && !isVideoOffRef.current) {
        try {
          const combinedStream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraint,
            video: videoConstraint
          });
          const rawAudio = combinedStream.getAudioTracks()[0] || null;
          if (rawAudio) {
            rawAudio.enabled = !isMicMutedRef.current;
            activeAudioTrack = buildFarFieldAudioTrack(rawAudio);
            activeAudioTrack.enabled = !isMicMutedRef.current;
          }
          activeVideoTrack = combinedStream.getVideoTracks()[0] || null;
        } catch (err: any) {
          combinedErr = err;
        }
      }

      // Sequential per-device fallback prevents Android Camera2 / WebView concurrent HAL lock
      if (!isVideoOffRef.current && (!activeVideoTrack || activeVideoTrack.readyState !== 'live')) {
        if (prevFacing !== facing && existingLiveVideoTrack) {
          try {
            existingLiveVideoTrack.stop();
          } catch {}
        }
        if (combinedErr?.name === 'NotReadableError' || combinedErr?.name === 'AbortError' || prevFacing !== facing) {
          await new Promise((r) => setTimeout(r, 80));
        }
        try {
          const vStream = await acquireVideoWithFallback();
          activeVideoTrack = vStream.getVideoTracks()[0] || null;
        } catch (err: any) {
          videoErr = err;
        }
      }

      if (!activeAudioTrack) {
        try {
          const aStream = await acquireAudioWithFallback();
          const rawAudio = aStream.getAudioTracks()[0] || null;
          if (rawAudio) {
            rawAudio.enabled = !isMicMutedRef.current;
            activeAudioTrack = buildFarFieldAudioTrack(rawAudio);
            activeAudioTrack.enabled = !isMicMutedRef.current;
          }
        } catch {
          // Audio optional when camera-only succeeds
        }
      }

      lastAcquireFacingRef.current = facing;

      const finalTracks: MediaStreamTrack[] = [];
      if (activeAudioTrack && activeAudioTrack.readyState === 'live') {
        activeAudioTrack.enabled = !isMicMutedRef.current;
        finalTracks.push(activeAudioTrack);
      }
      if (activeVideoTrack && activeVideoTrack.readyState === 'live') {
        activeVideoTrack.enabled = !isVideoOffRef.current;
        applyHardwareCameraEnhancements(activeVideoTrack, videoClarityModeRef.current);
        finalTracks.push(activeVideoTrack);
      } else if (
        existingLiveVideoTrack &&
        existingLiveVideoTrack.readyState === 'live' &&
        !preserveExistingAudio &&
        !isVideoOffRef.current &&
        facing === prevFacing
      ) {
        existingLiveVideoTrack.enabled = true;
        applyHardwareCameraEnhancements(existingLiveVideoTrack, videoClarityModeRef.current);
        finalTracks.push(existingLiveVideoTrack);
      }

      const liveVideoTrack = finalTracks.find((t) => t.kind === 'video') || null;
      const hasLiveVideoInFinal = !!liveVideoTrack;
      if (!isVideoOffRef.current && !hasLiveVideoInFinal) {
        const err = videoErr || combinedErr;
        const denied = isPermissionDeniedErr(err);
        const noCameraHardware =
          err?.name === 'NotFoundError' ||
          err?.name === 'DevicesNotFoundError';
        if (noCameraHardware && activeAudioTrack && !forceRetry) {
          // Audio-only PC or phone without camera: display clean avatar while keeping voice live
          isVideoOffRef.current = true;
          setIsVideoOff(true);
          setCameraErrorSafe(null);
        } else {
          setCameraErrorSafe(
            denied
              ? 'የካሜራ ፍቃድ አልተሰጠም። እባክዎ በስልክዎ/ብራውዘርዎ ፍቃድ ይስጡ።'
              : 'ካሜራ ማግኘት አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
          );
        }
      } else {
        setCameraErrorSafe(null);
      }

      if (finalTracks.length === 0) return localStreamRef.current;

      const mergedStream = new MediaStream(finalTracks);
      const keptIds = new Set(mergedStream.getTracks().map((t) => t.id));
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => {
          if (!keptIds.has(t.id)) t.stop();
        });
      }

      // Attach unexpected-ended recovery listener so OS/HAL camera hiccup recovers cleanly instead of dying silently
      if (liveVideoTrack && !(liveVideoTrack as any).__owEndedHooked) {
        (liveVideoTrack as any).__owEndedHooked = true;
        liveVideoTrack.addEventListener('ended', () => {
          if (!enabledRef.current || isVideoOffRef.current) return;
          const stillActiveTrack = localStreamRef.current?.getVideoTracks().some((t) => t.id === liveVideoTrack.id);
          if (!stillActiveTrack) return;
          const now = Date.now();
          if (now - trackEndedRetryRef.current.lastAt > 8000) {
            trackEndedRetryRef.current.count = 0;
          }
          if (trackEndedRetryRef.current.count < 2) {
            trackEndedRetryRef.current.count += 1;
            trackEndedRetryRef.current.lastAt = now;
            window.setTimeout(() => {
              if (enabledRef.current && !isVideoOffRef.current && !livekitActiveRef.current) {
                void acquireMedia(lastAcquireFacingRef.current, true, false);
              }
            }, 200);
          } else {
            // Reflect actual stopped state cleanly in React
            setLocalStream((prev) => (prev ? new MediaStream(prev.getTracks().filter((t) => t.readyState === 'live')) : null));
          }
        });
      }

      localStreamRef.current = mergedStream;
      setLocalStream(mergedStream);
      ensureRelayAudioCapture(mergedStream);
      resumeRelayPlaybackAudio();
      attachSpeakingAnalyser(mergedStream);

      peerConnectionsRef.current.forEach((pc, pid) => void syncTracksToPeer(pc, pid));
      if (relayOutgoingTargetsRef.current.size > 0) {
        triggerRelayFrameRef.current?.();
      }
      if (socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({
          type: 'media-ready',
          hasAudio: !!activeAudioTrack,
          hasVideo: hasLiveVideoInFinal,
          isMuted: isMicMutedRef.current,
          isVideoOn: !isVideoOffRef.current && hasLiveVideoInFinal
        }));
      }

      return mergedStream;
    };

    const acquirePromise = runAcquire().finally(() => {
      if (acquireInFlightRef.current?.promise === acquirePromise) {
        acquireInFlightRef.current = null;
      }
    });
    if (!preserveExistingAudio) {
      acquireInFlightRef.current = { facing, startedAt: Date.now(), promise: acquirePromise };
    }
    return acquirePromise;
  }, [
    acquireHardwareVideoTrack,
    attachSpeakingAnalyser,
    buildFarFieldAudioTrack,
    downgradeLiveKitToFallback,
    ensureRelayAudioCapture,
    setCameraErrorSafe,
    syncLiveKitLocalStream,
    syncTracksToPeer
  ]);

  // Adaptive smooth Video Relay Sender (STRICTLY disabled whenever LiveKit SFU is connected)
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;

    const lowBw = isConstrainedNetwork();
    const canvas = document.createElement('canvas');
    canvas.width = lowBw ? 320 : 560;
    canvas.height = lowBw ? 240 : 420;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }
    const supportsWebP = canvas.toDataURL('image/webp', 0.7).startsWith('data:image/webp');
    const relayMime = supportsWebP ? 'image/webp' : 'image/jpeg';

    const hiddenVideo = document.createElement('video');
    hiddenVideo.muted = true;
    hiddenVideo.playsInline = true;
    hiddenVideo.autoplay = true;
    hiddenVideo.setAttribute('playsinline', 'true');
    hiddenVideo.style.cssText =
      'position:fixed;top:0;left:0;width:16px;height:12px;opacity:0.01;pointer-events:none;z-index:-1;';
    document.body.appendChild(hiddenVideo);
    hiddenRelayVideoRef.current = hiddenVideo;

    let captureTrackId = '';
    let imageCaptureInstance: any = null;
    let captureInFlight = false;
    const intervalMs = lowBw ? 200 : 90; // Prioritizes clear real-time voice over redundant video frames on weak links
    const maxBufferedBytes = lowBw ? 12000 : 48000;
    const maxDim = lowBw ? 280 : 480;
    const maxFrameLength = lowBw ? 28000 : 72000;

    const encodeAdaptiveFrame = (srcW: number, srcH: number, drawFn: (w: number, h: number) => void): string | null => {
      if (!ctx || srcW <= 0 || srcH <= 0) return null;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const targetW = Math.max(120, Math.round(srcW * scale));
      const targetH = Math.max(120, Math.round(srcH * scale));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
      }
      drawFn(targetW, targetH);

      const qualities = lowBw ? [0.52, 0.36, 0.24] : [0.72, 0.54, 0.36];
      for (const q of qualities) {
        const candidate = canvas.toDataURL(relayMime, q);
        if (candidate && candidate.length < maxFrameLength) {
          return candidate;
        }
      }
      return canvas.toDataURL(relayMime, 0.22);
    };

    const captureAndSendFrame = async () => {
      if (captureInFlight || livekitActiveRef.current) return;
      const sock = socketRef.current;
      if (
        relayOutgoingTargetsRef.current.size === 0 ||
        isVideoOffRef.current ||
        !localStreamRef.current ||
        sock?.readyState !== WebSocket.OPEN ||
        sock.bufferedAmount > maxBufferedBytes ||
        !ctx
      ) {
        if (hiddenVideo.srcObject && relayOutgoingTargetsRef.current.size === 0) {
          hiddenVideo.srcObject = null;
        }
        return;
      }
      const videoTrack = localStreamRef.current.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled);
      if (!videoTrack) return;

      captureInFlight = true;
      let sent = false;
      try {
        try {
          const ImageCaptureCtor = (window as any).ImageCapture;
          if (ImageCaptureCtor) {
            if (captureTrackId !== videoTrack.id) {
              captureTrackId = videoTrack.id;
              imageCaptureInstance = new ImageCaptureCtor(videoTrack);
            }
            if (imageCaptureInstance?.grabFrame) {
              const bitmap = await Promise.race<any>([
                imageCaptureInstance.grabFrame(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('grabFrame-timeout')), 220))
              ]);
              if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
                const frame = encodeAdaptiveFrame(bitmap.width, bitmap.height, (w, h) => {
                  ctx.drawImage(bitmap, 0, 0, w, h);
                });
                bitmap.close?.();
                if (frame && socketRef.current?.readyState === WebSocket.OPEN && !livekitActiveRef.current) {
                  socketRef.current.send(JSON.stringify({
                    type: 'relay-media-video',
                    frame,
                    targetPeerIds: Array.from(relayOutgoingTargetsRef.current)
                  }));
                  sent = true;
                }
              } else {
                bitmap?.close?.();
              }
            }
          }
        } catch {
          captureTrackId = '';
          imageCaptureInstance = null;
        }

        if (sent || livekitActiveRef.current) return;

        if (hiddenVideo.srcObject !== localStreamRef.current) {
          hiddenVideo.onloadeddata = () => {
            hiddenVideo.onloadeddata = null;
            if (relayOutgoingTargetsRef.current.size > 0 && !livekitActiveRef.current) {
              triggerRelayFrameRef.current?.();
            }
          };
          hiddenVideo.srcObject = localStreamRef.current;
          hiddenVideo.play().catch(() => {});
        }
        if (hiddenVideo.readyState >= 2 && hiddenVideo.videoWidth > 0) {
          try {
            const frame = encodeAdaptiveFrame(hiddenVideo.videoWidth, hiddenVideo.videoHeight, (w, h) => {
              ctx.drawImage(hiddenVideo, 0, 0, w, h);
            });
            if (frame && socketRef.current?.readyState === WebSocket.OPEN && !livekitActiveRef.current) {
              socketRef.current.send(JSON.stringify({
                type: 'relay-media-video',
                frame,
                targetPeerIds: Array.from(relayOutgoingTargetsRef.current)
              }));
            }
          } catch {}
        }
      } finally {
        captureInFlight = false;
      }
    };

    triggerRelayFrameRef.current = () => {
      void captureAndSendFrame();
    };
    relayVideoTimerRef.current = window.setInterval(captureAndSendFrame, intervalMs);

    return () => {
      triggerRelayFrameRef.current = null;
      if (relayVideoTimerRef.current) {
        window.clearInterval(relayVideoTimerRef.current);
        relayVideoTimerRef.current = null;
      }
      if (hiddenRelayVideoRef.current === hiddenVideo) {
        hiddenRelayVideoRef.current = null;
      }
      hiddenVideo.srcObject = null;
      hiddenVideo.remove();
    };
  }, [enabled]);

  // Pre-warm hidden relay video ONLY when outbound relay targets are active
  useEffect(() => {
    if (!enabled || !localStream || relayOutgoingTargetsRef.current.size === 0) return;
    const hv = hiddenRelayVideoRef.current;
    if (hv && hv.srcObject !== localStream) {
      hv.srcObject = localStream;
      hv.play().catch(() => {});
    }
  }, [enabled, localStream]);

  // Persistent local hardware stream cleanup ONLY on logout/unmount (never torn down when switching houses)
  useEffect(() => {
    if (enabled) return;
    if (speakingTimerRef.current) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (stopRelayAudioCaptureRef.current) {
      stopRelayAudioCaptureRef.current();
      stopRelayAudioCaptureRef.current = null;
    }
    if (analyserSourceNodeRef.current) {
      try {
        analyserSourceNodeRef.current.disconnect();
      } catch {}
      analyserSourceNodeRef.current = null;
    }
    if (micSourceNodeRef.current) {
      try {
        micSourceNodeRef.current.disconnect();
      } catch {}
      micSourceNodeRef.current = null;
    }
    if (micDestNodeRef.current) {
      try {
        micDestNodeRef.current.disconnect();
      } catch {}
      micDestNodeRef.current = null;
    }
    if (sharedAudioCtxRef.current && sharedAudioCtxRef.current.state !== 'closed') {
      sharedAudioCtxRef.current.close().catch(() => {});
      sharedAudioCtxRef.current = null;
    }
    if (rawAudioTrackRef.current) {
      rawAudioTrackRef.current.stop();
      rawAudioTrackRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
  }, [enabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const releaseHardwareOnUnload = () => {
      if (speakingTimerRef.current) {
        window.clearInterval(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      if (stopRelayAudioCaptureRef.current) {
        stopRelayAudioCaptureRef.current();
        stopRelayAudioCaptureRef.current = null;
      }
      if (rawAudioTrackRef.current) {
        rawAudioTrackRef.current.stop();
        rawAudioTrackRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
    };
    window.addEventListener('pagehide', releaseHardwareOnUnload);
    return () => {
      window.removeEventListener('pagehide', releaseHardwareOnUnload);
    };
  }, []);

  // Primary LiveKit SFU Connection with Instant Parallel Local Video Acquisition & Automatic WebRTC/WS Fallback
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    livekitActiveRef.current = false;
    livekitStatusRef.current = sfuConfiguredRef.current === false ? 'fallback' : 'pending';

    const initMediaTransport = async (): Promise<boolean> => {
      // Zero-wait fast path: if SFU is not configured, acquire/reuse warm local media immediately without blocking signaling
      if (sfuConfiguredRef.current === false) {
        livekitActiveRef.current = false;
        livekitStatusRef.current = 'fallback';
        void acquireMedia(cameraFacingRef.current);
        return false;
      }

      // Start camera/mic acquisition immediately in parallel without letting getUserMedia block peer discovery
      const warmAcquirePromise =
        sfuConfiguredRef.current === null ? acquireMedia(cameraFacingRef.current) : null;

      try {
        const res = await fetch(getApiUrl('/api/livekit/token'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomId,
            participantId: selfPeerIdRef.current,
            participantName: currentUserRef.current.fullName || 'Oneworld Member'
          })
        });

        const data = res.ok ? await res.json() : null;
        if (!active) return false;

        sfuConfiguredRef.current = !!(data?.token && data?.url);

        if (data?.token && data?.url) {
          const lowLkBw = isConstrainedNetwork();
          const lkRoom = new LiveKitRoom({
            adaptiveStream: true,
            dynacast: true,
            videoCaptureDefaults: {
              resolution: lowLkBw ? VideoPresets.h540.resolution : VideoPresets.h720.resolution,
              frameRate: lowLkBw ? 24 : 30,
              facingMode: cameraFacingRef.current
            },
            audioCaptureDefaults: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true
            },
            publishDefaults: {
              simulcast: true,
              videoCodec: lowLkBw ? 'vp8' : 'h264',
              backupCodec: true,
              videoEncoding: {
                maxBitrate: lowLkBw ? 900_000 : 2_400_000,
                maxFramerate: lowLkBw ? 24 : 30
              },
              videoSimulcastLayers: lowLkBw
                ? [VideoPresets.h360, VideoPresets.h180]
                : [VideoPresets.h540, VideoPresets.h180],
              degradationPreference: 'maintain-resolution',
              dtx: true,
              red: true,
              audioPreset: { maxBitrate: lowLkBw ? 32_000 : 64_000 }
            }
          });

          // Attach all LiveKit room listeners BEFORE connect() so zero TrackSubscribed/Participant events are missed
          lkRoom.on(RoomEvent.ParticipantConnected, (participant) => {
            syncLiveKitParticipant(participant);
          });
          lkRoom.on(RoomEvent.ParticipantDisconnected, (participant) => {
            participant.trackPublications.forEach((pub) => {
              const id = pub.track?.mediaStreamTrack?.id;
              if (id) livekitVideoTrackRegistry.delete(id);
            });
            setRemotePeers((prev) => {
              const next = new Map(prev);
              next.delete(participant.identity);
              return next;
            });
          });
          lkRoom.on(RoomEvent.TrackSubscribed, (_track, _pub, participant) => {
            syncLiveKitParticipant(participant);
            lkRoom.startAudio().catch(() => {});
          });
          lkRoom.on(RoomEvent.TrackUnsubscribed, (track, _pub, participant) => {
            if (track.mediaStreamTrack?.id) {
              livekitVideoTrackRegistry.delete(track.mediaStreamTrack.id);
            }
            syncLiveKitParticipant(participant);
          });
          lkRoom.on(RoomEvent.TrackMuted, (_pub, participant) => {
            if (participant instanceof RemoteParticipant) {
              syncLiveKitParticipant(participant);
            }
          });
          lkRoom.on(RoomEvent.TrackUnmuted, (_pub, participant) => {
            if (participant instanceof RemoteParticipant) {
              syncLiveKitParticipant(participant);
            }
          });
          lkRoom.on(RoomEvent.LocalTrackPublished, () => syncLiveKitLocalStream(lkRoom, true));
          lkRoom.on(RoomEvent.LocalTrackUnpublished, () => syncLiveKitLocalStream(lkRoom, true));
          lkRoom.on(RoomEvent.Disconnected, () => {
            if (!active) return;
            if (livekitRoomRef.current === lkRoom) {
              livekitActiveRef.current = false;
              livekitStatusRef.current = 'fallback';
              livekitRoomRef.current = null;
              void acquireMedia(cameraFacingRef.current, false, false);
            }
          });
          lkRoom.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
            const activeIds = new Set(speakers.map((s) => s.identity));
            setRemotePeers((prev) => {
              let changed = false;
              const next = new Map(prev);
              for (const [pid, peer] of next.entries()) {
                const speakingNow = activeIds.has(pid);
                if (peer.isSpeaking !== speakingNow) {
                  next.set(pid, { ...peer, isSpeaking: speakingNow });
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
          });

          await Promise.race([
            lkRoom.connect(data.url, data.token),
            new Promise<never>((_resolve, reject) =>
              setTimeout(() => reject(new Error('LiveKit connect timeout')), 4500)
            )
          ]).catch((connectErr) => {
            lkRoom.disconnect().catch(() => {});
            throw connectErr;
          });
          if (!active) {
            lkRoom.disconnect().catch(() => {});
            return false;
          }

          livekitRoomRef.current = lkRoom;
          livekitActiveRef.current = true;
          livekitStatusRef.current = 'active';

          // Pause WebSocket media relay & legacy peer connections while LiveKit SFU is active
          if (stopRelayAudioCaptureRef.current) {
            stopRelayAudioCaptureRef.current();
            stopRelayAudioCaptureRef.current = null;
          }
          relayIncomingPeersRef.current.clear();
          relayOutgoingTargetsRef.current.clear();
          peerConnectionsRef.current.forEach((pc) => pc.close());
          peerConnectionsRef.current.clear();

          // Sync existing remote participants & unlock LiveKit audio IMMEDIATELY without waiting for local camera
          lkRoom.remoteParticipants.forEach((p) => syncLiveKitParticipant(p));
          lkRoom.startAudio().catch(() => {});

          if (warmAcquirePromise) {
            await Promise.race([
              warmAcquirePromise.catch(() => null),
              new Promise((r) => setTimeout(r, 900))
            ]);
          }

          // Capture already-warm live tracks BEFORE modifying refs so camera NEVER flashes off!
          const warmVideoTrack =
            localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') || null;
          const warmAudioTrack =
            localStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live') || null;

          // Publish warm tracks directly into LiveKit (zero camera teardown/re-open flash!)
          let publishFailed = false;
          if (!isVideoOffRef.current) {
            if (warmVideoTrack && warmVideoTrack.readyState === 'live') {
              warmVideoTrack.enabled = true;
              applyHardwareCameraEnhancements(warmVideoTrack, videoClarityModeRef.current);
              try {
                await lkRoom.localParticipant.publishTrack(warmVideoTrack, {
                  name: 'camera',
                  source: Track.Source.Camera
                });
              } catch {
                publishFailed = true;
              }
            } else {
              let lkCamOk = false;
              try {
                await lkRoom.localParticipant.setCameraEnabled(true, { facingMode: cameraFacingRef.current });
                lkCamOk =
                  lkRoom.localParticipant
                    .getTrackPublication(Track.Source.Camera)
                    ?.track?.mediaStreamTrack?.readyState === 'live';
              } catch (err: any) {
                const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
                if (denied) {
                  setCameraErrorSafe('የካሜራ ወይም የድምፅ ፍቃድ አልተሰጠም። እባክዎ በስልክዎ/ብራውዘርዎ ፍቃድ ይስጡ።');
                }
              }
              if (!lkCamOk && !cameraErrorRef.current) {
                try {
                  const fallbackStream = await acquireHardwareVideoTrack(cameraFacingRef.current);
                  const rawCam = fallbackStream.getVideoTracks()[0];
                  if (rawCam && rawCam.readyState === 'live') {
                    applyHardwareCameraEnhancements(rawCam, videoClarityModeRef.current);
                    const curAudio = warmAudioTrack?.readyState === 'live' ? [warmAudioTrack] : [];
                    const kept = new MediaStream([...curAudio, rawCam]);
                    localStreamRef.current = kept;
                    setLocalStream(kept);
                    try {
                      await lkRoom.localParticipant.publishTrack(rawCam, {
                        name: 'camera',
                        source: Track.Source.Camera
                      });
                    } catch {
                      publishFailed = true;
                    }
                  }
                } catch {}
              }
            }
          }

          if (!publishFailed && !isMicMutedRef.current) {
            if (warmAudioTrack && warmAudioTrack.readyState === 'live') {
              warmAudioTrack.enabled = true;
              await lkRoom.localParticipant
                .publishTrack(warmAudioTrack, {
                  name: 'microphone',
                  source: Track.Source.Microphone
                })
                .catch(() => lkRoom.localParticipant.setMicrophoneEnabled(true).catch(() => {}));
            } else {
              await lkRoom.localParticipant.setMicrophoneEnabled(true).catch(() => {});
            }
          }

          // If LiveKit SFU publishing failed on this network while hardware camera works, cleanly fall back to P2P/Relay
          if (publishFailed) {
            const kept = localStreamRef.current;
            await downgradeLiveKitToFallback(lkRoom, kept);
            ensureRelayAudioCapture(kept);
            return false;
          }

          syncLiveKitLocalStream(lkRoom);
          if (socketRef.current?.readyState === WebSocket.OPEN) {
            socketRef.current.send(JSON.stringify({
              type: 'media-ready',
              hasAudio: !isMicMutedRef.current,
              hasVideo: !isVideoOffRef.current,
              isMuted: isMicMutedRef.current,
              isVideoOn: !isVideoOffRef.current
            }));
          }
          return true;
        }
      } catch {
        // Cleanly fall back to WebRTC/WebSocket mesh
      }

      if (!active) return false;
      livekitActiveRef.current = false;
      livekitStatusRef.current = 'fallback';
      if (!warmAcquirePromise || !localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')) {
        void acquireMedia(cameraFacingRef.current);
      }
      return false;
    };

    livekitInitPromiseRef.current = initMediaTransport();

    const unlockMobileLiveAudio = () => {
      resumeRelayPlaybackAudio();
      const sharedCtx = getSharedAudioContext();
      if (sharedCtx?.state === 'suspended') {
        sharedCtx.resume().catch(() => {});
      }
      livekitRoomRef.current?.startAudio().catch(() => {});
    };
    window.addEventListener('pointerdown', unlockMobileLiveAudio, { passive: true });
    window.addEventListener('touchstart', unlockMobileLiveAudio, { passive: true });
    window.addEventListener('click', unlockMobileLiveAudio, { passive: true });

    return () => {
      active = false;
      window.removeEventListener('pointerdown', unlockMobileLiveAudio);
      window.removeEventListener('touchstart', unlockMobileLiveAudio);
      window.removeEventListener('click', unlockMobileLiveAudio);
      const wasLiveKit = livekitActiveRef.current;
      livekitActiveRef.current = false;
      livekitStatusRef.current = sfuConfiguredRef.current === false ? 'fallback' : 'pending';
      if (livekitRoomRef.current) {
        livekitRoomRef.current.disconnect().catch(() => {});
        livekitRoomRef.current = null;
      }
      livekitVideoTrackRegistry.clear();
      // If LiveKit was active, LiveKit owns its internal tracks which disconnect stops; clear ref cleanly
      if (wasLiveKit) {
        localStreamRef.current = null;
      }
    };
  }, [
    enabled,
    roomId,
    currentUser.id,
    acquireHardwareVideoTrack,
    acquireMedia,
    downgradeLiveKitToFallback,
    ensureRelayAudioCapture,
    getSharedAudioContext,
    setCameraErrorSafe,
    syncLiveKitLocalStream,
    syncLiveKitParticipant
  ]);

  // Flush queued ICE candidates once remote description is ready
  const flushIceCandidates = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = iceCandidateQueueRef.current.get(peerId);
    if (!queued || queued.length === 0) return;
    iceCandidateQueueRef.current.delete(peerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {}
    }
  }, []);

  // Activate Server Media Relay for a peer whose direct WebRTC failed or took > 2.2s (fallback mode only)
  const activateRelayForPeer = useCallback((targetPeerId: string) => {
    if (livekitActiveRef.current) return;
    relayIncomingPeersRef.current.add(targetPeerId);
    relayOutgoingTargetsRef.current.add(targetPeerId);
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'request-relay',
        targetPeerId
      }));
    }
    setRemotePeers((prev) => {
      const next = new Map(prev);
      const existing = next.get(targetPeerId);
      if (existing && existing.connectionMode !== 'p2p') {
        next.set(targetPeerId, { ...existing, connectionMode: 'relay' });
      }
      return next;
    });
  }, []);

  // Create Peer Connection helper (skipped completely when LiveKit SFU is active)
  const createPeerConnection = useCallback((targetPeerId: string, initiator: boolean, reuseExisting = false): RTCPeerConnection | null => {
    if (livekitActiveRef.current) return null;
    if (reuseExisting && peerConnectionsRef.current.has(targetPeerId)) {
      const existingPc = peerConnectionsRef.current.get(targetPeerId)!;
      if (
        existingPc.signalingState !== 'closed' &&
        existingPc.connectionState !== 'failed' &&
        existingPc.iceConnectionState !== 'failed'
      ) {
        return existingPc;
      }
    }

    if (peerConnectionsRef.current.has(targetPeerId)) {
      peerConnectionsRef.current.get(targetPeerId)?.close();
      peerConnectionsRef.current.delete(targetPeerId);
    }

    const oldWatchdog = p2pWatchdogTimersRef.current.get(targetPeerId);
    if (oldWatchdog) {
      window.clearTimeout(oldWatchdog);
      p2pWatchdogTimersRef.current.delete(targetPeerId);
    }

    const pc = new RTCPeerConnection(iceConfigRef.current);
    peerConnectionsRef.current.set(targetPeerId, pc);
    const negotiatedSet = new Set<string>();
    negotiatedTracksRef.current.set(pc, negotiatedSet);

    const lowBandwidth = isConstrainedNetwork();

    if (localStreamRef.current && localStreamRef.current.getTracks().length > 0) {
      localStreamRef.current.getTracks().forEach((track) => {
        const sender = pc.addTrack(track, localStreamRef.current!);
        negotiatedSet.add(track.id);
        tuneSenderParams(sender, track.kind === 'audio' ? 'audio' : 'video', lowBandwidth);
      });
    } else if (initiator) {
      try {
        pc.addTransceiver('audio', { direction: 'sendrecv' });
        pc.addTransceiver('video', { direction: 'sendrecv' });
      } catch {}
    }

    // Fast remote display fallback while WebRTC ICE + TURN keeps negotiating in background
    // and automatically sends stop-relay once real P2P RTP packets flow
    const hasTurnServer = (iceConfigRef.current.iceServers || []).some((srv) => {
      const urls = Array.isArray(srv.urls) ? srv.urls.join(',') : String(srv.urls || '');
      return urls.includes('turn:') || urls.includes('turns:');
    });
    const watchdog = window.setTimeout(() => {
      if (pc.signalingState === 'closed') return;
      const counters = lastRtpCountersRef.current.get(targetPeerId);
      const hasAnyInboundP2P =
        (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') &&
        ((counters?.totalBytes || 0) > 0 || verifiedP2PAudioPeersRef.current.has(targetPeerId) || verifiedP2PVideoPeersRef.current.has(targetPeerId));
      if (!hasAnyInboundP2P) {
        activateRelayForPeer(targetPeerId);
      }
    }, hasTurnServer ? 550 : 120);
    p2pWatchdogTimersRef.current.set(targetPeerId, watchdog);

    pc.onsignalingstatechange = () => {
      if (pc.signalingState === 'stable') {
        if (pendingSyncPeersRef.current.has(targetPeerId) || localStreamRef.current?.getTracks().some((t) => !negotiatedTracksRef.current.get(pc)?.has(t.id))) {
          void syncTracksToPeer(pc, targetPeerId);
        }
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({
          type: 'ice-candidate',
          targetPeerId,
          candidate: event.candidate
        }));
      }
    };

    const handleConnectionStateUpdate = () => {
      const iceReady =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed';

      const counters = lastRtpCountersRef.current.get(targetPeerId);
      const hasFlowingP2P =
        (counters?.totalBytes || 0) > 0 ||
        verifiedP2PAudioPeersRef.current.has(targetPeerId) ||
        verifiedP2PVideoPeersRef.current.has(targetPeerId);

      if (iceReady && hasFlowingP2P) {
        const wd = p2pWatchdogTimersRef.current.get(targetPeerId);
        if (wd) {
          window.clearTimeout(wd);
          p2pWatchdogTimersRef.current.delete(targetPeerId);
        }
        const existingPeer = remotePeersRef.current.get(targetPeerId);
        const videoVerified =
          !existingPeer?.isVideoOn || verifiedP2PVideoPeersRef.current.has(targetPeerId);
        if (videoVerified) {
          relayIncomingPeersRef.current.delete(targetPeerId);
          relayOutgoingTargetsRef.current.delete(targetPeerId);
          if (socketRef.current?.readyState === WebSocket.OPEN) {
            socketRef.current.send(JSON.stringify({ type: 'stop-relay', targetPeerId }));
          }
          setRemotePeers((curr) => {
            const next = new Map(curr);
            const existing = next.get(targetPeerId);
            if (existing) {
              next.set(targetPeerId, { ...existing, connectionMode: 'p2p', relayVideoFrame: undefined });
            }
            return next;
          });
        }
      }
    };

    pc.onconnectionstatechange = handleConnectionStateUpdate;

    // Automatic ICE restart + immediate Server Relay failover if network switches
    let disconnectTimer: number | null = null;
    pc.oniceconnectionstatechange = () => {
      handleConnectionStateUpdate();
      if (disconnectTimer) {
        window.clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      if (pc.iceConnectionState === 'failed') {
        activateRelayForPeer(targetPeerId);
        if (socketRef.current?.readyState === WebSocket.OPEN) {
          const user = currentUserRef.current;
          pc.createOffer({ iceRestart: true, offerToReceiveAudio: true, offerToReceiveVideo: true })
            .then((offer) => pc.setLocalDescription({ type: offer.type, sdp: optimizeSdpForVoice(offer.sdp) }))
            .then(() => {
              if (socketRef.current?.readyState === WebSocket.OPEN) {
                socketRef.current.send(JSON.stringify({
                  type: 'webrtc-offer',
                  targetPeerId,
                  sdp: pc.localDescription,
                  caller: {
                    id: selfPeerIdRef.current,
                    name: user.fullName,
                    avatar: user.avatarUrl,
                    role: user.roleTitle,
                    preferredLang: user.preferredLang,
                    isMuted: isMicMutedRef.current,
                    isVideoOn: !isVideoOffRef.current,
                    seatNumber: seatNumberRef.current
                  }
                }));
              }
            })
            .catch(() => {});
        }
      } else if (pc.iceConnectionState === 'disconnected') {
        disconnectTimer = window.setTimeout(() => {
          if (pc.iceConnectionState === 'disconnected') {
            activateRelayForPeer(targetPeerId);
            if (socketRef.current?.readyState === WebSocket.OPEN) {
              const user = currentUserRef.current;
              pc.createOffer({ iceRestart: true })
                .then((offer) => pc.setLocalDescription({ type: offer.type, sdp: optimizeSdpForVoice(offer.sdp) }))
                .then(() => {
                  if (socketRef.current?.readyState === WebSocket.OPEN) {
                    socketRef.current.send(JSON.stringify({
                      type: 'webrtc-offer',
                      targetPeerId,
                      sdp: pc.localDescription,
                      caller: {
                        id: selfPeerIdRef.current,
                        name: user.fullName,
                        avatar: user.avatarUrl,
                        role: user.roleTitle,
                        isMuted: isMicMutedRef.current,
                        isVideoOn: !isVideoOffRef.current,
                        seatNumber: seatNumberRef.current
                      }
                    }));
                  }
                })
                .catch(() => {});
            }
          }
        }, 1600);
      }
    };

    pc.ontrack = (event) => {
      const incomingStream = event.streams?.[0];
      setRemotePeers((prev) => {
        const next = new Map(prev);
        const peer = next.get(targetPeerId);
        let streamToUse: MediaStream;

        if (peer?.stream) {
          // Always create a new MediaStream reference when adding tracks because MediaStream.addTrack()
          // does NOT dispatch 'addtrack' in browsers, so React & EdgeToEdgeVideo otherwise miss new video/audio tracks!
          const existingTracks = peer.stream.getTracks();
          const existingTrackIds = new Set(existingTracks.map((t) => t.id));
          const mergedTracks = [...existingTracks];
          let addedNew = false;

          if (!existingTrackIds.has(event.track.id)) {
            mergedTracks.push(event.track);
            existingTrackIds.add(event.track.id);
            addedNew = true;
          }
          if (incomingStream) {
            incomingStream.getTracks().forEach((t) => {
              if (!existingTrackIds.has(t.id)) {
                mergedTracks.push(t);
                existingTrackIds.add(t.id);
                addedNew = true;
              }
            });
          }
          streamToUse = addedNew ? new MediaStream(mergedTracks) : peer.stream;
        } else if (incomingStream) {
          streamToUse = new MediaStream(incomingStream.getTracks());
        } else {
          streamToUse = new MediaStream([event.track]);
        }

        if (peer) {
          next.set(targetPeerId, {
            ...peer,
            stream: streamToUse,
            isVideoOn: streamToUse.getVideoTracks().length > 0 ? true : peer.isVideoOn
          });
        } else {
          next.set(targetPeerId, {
            id: targetPeerId,
            name: 'ተሳታፊ',
            avatar: '',
            isMuted: false,
            isVideoOn: streamToUse.getVideoTracks().length > 0,
            isSpeaking: false,
            stream: streamToUse,
            connectionMode: 'connecting'
          });
        }
        return next;
      });
    };

    if (initiator) {
      const user = currentUserRef.current;
      preferHardwareVideoCodecs(pc);
      pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true })
        .then((offer) => {
          const tunedSdp = optimizeSdpForVoice(offer.sdp);
          return pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
        })
        .then(() => {
          if (socketRef.current?.readyState === WebSocket.OPEN) {
            socketRef.current.send(JSON.stringify({
              type: 'webrtc-offer',
              targetPeerId,
              sdp: pc.localDescription,
              caller: {
                id: selfPeerIdRef.current,
                name: user.fullName,
                avatar: user.avatarUrl,
                role: user.roleTitle,
                preferredLang: user.preferredLang,
                isMuted: isMicMutedRef.current,
                isVideoOn: !isVideoOffRef.current,
                seatNumber: seatNumberRef.current
              }
            }));
          }
        })
        .catch((err) => console.error('Error creating offer:', err));
    } else {
      // Responder safety net: if initial offer from joiner never arrives within 1.6s, break any glare/race deadlock
      window.setTimeout(() => {
        if (
          !livekitActiveRef.current &&
          pc.signalingState === 'stable' &&
          !pc.remoteDescription &&
          peerConnectionsRef.current.get(targetPeerId) === pc &&
          socketRef.current?.readyState === WebSocket.OPEN
        ) {
          const user = currentUserRef.current;
          if (pc.getSenders().length === 0 && !localStreamRef.current?.getTracks().length) {
            try {
              pc.addTransceiver('audio', { direction: 'sendrecv' });
              pc.addTransceiver('video', { direction: 'sendrecv' });
            } catch {}
          } else if (localStreamRef.current && localStreamRef.current.getTracks().length > 0) {
            localStreamRef.current.getTracks().forEach((track) => {
              if (!pc.getSenders().some((s) => s.track?.id === track.id)) {
                const sender = pc.addTrack(track, localStreamRef.current!);
                negotiatedSet.add(track.id);
                tuneSenderParams(sender, track.kind === 'audio' ? 'audio' : 'video', lowBandwidth);
              }
            });
          }
          preferHardwareVideoCodecs(pc);
          pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true })
            .then((offer) => pc.setLocalDescription({ type: offer.type, sdp: optimizeSdpForVoice(offer.sdp) }))
            .then(() => {
              if (socketRef.current?.readyState === WebSocket.OPEN && pc.localDescription) {
                socketRef.current.send(JSON.stringify({
                  type: 'webrtc-offer',
                  targetPeerId,
                  sdp: pc.localDescription,
                  caller: {
                    id: selfPeerIdRef.current,
                    name: user.fullName,
                    avatar: user.avatarUrl,
                    role: user.roleTitle,
                    preferredLang: user.preferredLang,
                    isMuted: isMicMutedRef.current,
                    isVideoOn: !isVideoOffRef.current,
                    seatNumber: seatNumberRef.current
                  }
                }));
              }
            })
            .catch(() => {});
        }
      }, 800);
    }

    return pc;
  }, [activateRelayForPeer, syncTracksToPeer]);

  // Continuous WebRTC RTP Byte/Frame Verification (only in non-LiveKit fallback mode)
  useEffect(() => {
    if (!enabled) return;
    let statsTick = 0;
    const timer = window.setInterval(async () => {
      if (livekitActiveRef.current) return;
      statsTick++;
      for (const [peerId, pc] of peerConnectionsRef.current.entries()) {
        if (pc.signalingState === 'closed') continue;
        try {
          const stats = await pc.getStats();
          let audioBytes = 0;
          let videoBytes = 0;
          let videoFrames = 0;
          stats.forEach((report: any) => {
            if (report.type === 'inbound-rtp') {
              if (report.kind === 'audio' || report.mediaType === 'audio') {
                audioBytes += Number(report.bytesReceived || 0);
              } else if (report.kind === 'video' || report.mediaType === 'video') {
                videoBytes += Number(report.bytesReceived || 0);
                videoFrames += Number(report.framesDecoded || 0);
              }
            }
          });
          const totalBytes = audioBytes + videoBytes;
          const prev = lastRtpCountersRef.current.get(peerId) || { totalBytes: 0, audioBytes: 0, videoFrames: 0 };
          const audioFlowing = audioBytes > prev.audioBytes && audioBytes > 0;
          const videoFlowing = videoFrames > prev.videoFrames && videoFrames > 0;
          const anyMediaFlowing = totalBytes > prev.totalBytes && totalBytes > 0;
          lastRtpCountersRef.current.set(peerId, { totalBytes, audioBytes, videoFrames });

          if (audioFlowing || (anyMediaFlowing && audioBytes > 0)) {
            verifiedP2PAudioPeersRef.current.add(peerId);
          } else if (audioBytes === 0 || pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
            verifiedP2PAudioPeersRef.current.delete(peerId);
          }

          if (videoFlowing || (anyMediaFlowing && videoFrames > 0)) {
            verifiedP2PVideoPeersRef.current.add(peerId);
          } else if (videoFrames === 0 || pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
            verifiedP2PVideoPeersRef.current.delete(peerId);
          }

          const iceReady =
            pc.connectionState === 'connected' ||
            pc.iceConnectionState === 'connected' ||
            pc.iceConnectionState === 'completed';

          const existingPeer = remotePeersRef.current.get(peerId);
          const videoReadyOrOff =
            !existingPeer?.isVideoOn || verifiedP2PVideoPeersRef.current.has(peerId);

          if (iceReady && anyMediaFlowing && videoReadyOrOff) {
            if (relayIncomingPeersRef.current.has(peerId)) {
              relayIncomingPeersRef.current.delete(peerId);
              relayOutgoingTargetsRef.current.delete(peerId);
              if (socketRef.current?.readyState === WebSocket.OPEN) {
                socketRef.current.send(JSON.stringify({ type: 'stop-relay', targetPeerId: peerId }));
              }
            }
            setRemotePeers((curr) => {
              const ex = curr.get(peerId);
              if (ex && (ex.connectionMode !== 'p2p' || ex.relayVideoFrame)) {
                const next = new Map(curr);
                next.set(peerId, { ...ex, connectionMode: 'p2p', relayVideoFrame: undefined });
                return next;
              }
              return curr;
            });
          } else if (
            statsTick % 3 === 0 &&
            relayIncomingPeersRef.current.has(peerId) &&
            socketRef.current?.readyState === WebSocket.OPEN
          ) {
            // Re-request relay periodically while P2P isn't flowing so reconnecting peers start sending right away
            socketRef.current.send(JSON.stringify({ type: 'request-relay', targetPeerId: peerId }));
          }
        } catch {}
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [enabled]);

  // Connect to WebSocket Signaling + Media Relay Server
  useEffect(() => {
    if (!enabled) return;

    let ws: WebSocket;
    let reconnectTimeout: any;
    let pingInterval: any;
    let retryAttempt = 0;
    let unmounted = false;

    function resolveWsUrl() {
      return getWsUrl();
    }

    function connect() {
      if (unmounted) return;
      const wsUrl = resolveWsUrl();

      try {
        ws = new WebSocket(wsUrl);
        socketRef.current = ws;

        ws.onopen = () => {
          retryAttempt = 0;
          setIsConnected(true);
          const user = currentUserRef.current;
          ws.send(JSON.stringify({
            type: 'join-room',
            roomId,
            user: {
              id: selfPeerIdRef.current,
              name: user.fullName,
              avatar: user.avatarUrl,
              role: user.roleTitle,
              country: user.nationality || 'ኢትዮጵያ',
              preferredLang: user.preferredLang || 'am',
              seatNumber: seatNumberRef.current,
              isMuted: isMicMutedRef.current,
              isVideoOn: !isVideoOffRef.current,
              isSpeaking: false
            }
          }));

          clearInterval(pingInterval);
          pingInterval = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 16000);
        };

        ws.onmessage = async (evt) => {
          try {
            const data = JSON.parse(evt.data);

            switch (data.type) {
              case 'pong':
              case 'online-count': {
                if (typeof data.connectedUsers === 'number') {
                  setOnlineCount(Math.max(1, data.connectedUsers));
                }
                break;
              }

              case 'room-state': {
                if (typeof data.connectedUsers === 'number') {
                  setOnlineCount(Math.max(1, data.connectedUsers));
                }
                if (data.yourSeatNumber !== undefined) {
                  setSeatNumber(data.yourSeatNumber);
                }
                if (Array.isArray(data.messages) && callbacksRef.current.onRoomHistory) {
                  callbacksRef.current.onRoomHistory(data.roomId || roomId, data.messages);
                }

                const usingLiveKitNow = livekitActiveRef.current;
                const peerIdsToConnect: string[] = [];
                if (Array.isArray(data.peers)) {
                  data.peers.forEach((p: any) => {
                    if (p?.id && p.id !== selfPeerIdRef.current) {
                      peerIdsToConnect.push(p.id);
                    }
                  });
                }

                setRemotePeers((prev) => {
                  const map = new Map<string, RemotePeerData>();
                  const seenSeats = new Set<number>();
                  if (Array.isArray(data.peers)) {
                    data.peers.forEach((p: any) => {
                      if (!p?.id || p.id === selfPeerIdRef.current) {
                        return;
                      }
                      purgeDuplicateAccountPeers(map, p.id, selfPeerIdRef.current);
                      const existing = prev.get(p.id);
                      const resolvedSeat =
                        typeof p.seatNumber === 'number' && !seenSeats.has(p.seatNumber)
                          ? p.seatNumber
                          : undefined;
                      if (typeof resolvedSeat === 'number') {
                        seenSeats.add(resolvedSeat);
                      }
                      map.set(p.id, {
                        id: p.id,
                        name: p.name,
                        avatar: p.avatar,
                        country: p.country,
                        countryFlag: p.countryFlag,
                        role: p.role,
                        preferredLang: p.preferredLang || existing?.preferredLang || 'am',
                        seatNumber: resolvedSeat,
                        isMuted: usingLiveKitNow && existing?.stream ? existing.isMuted : p.isMuted,
                        isVideoOn: usingLiveKitNow && existing?.stream ? existing.isVideoOn : p.isVideoOn,
                        isSpeaking: existing?.isSpeaking || p.isSpeaking,
                        stream: existing?.stream,
                        relayVideoFrame: usingLiveKitNow ? undefined : existing?.relayVideoFrame,
                        connectionMode: usingLiveKitNow ? 'p2p' : (existing?.connectionMode || 'connecting')
                      });
                    });
                  }
                  if (usingLiveKitNow) {
                    for (const [eid, ePeer] of prev.entries()) {
                      if (
                        !map.has(eid) &&
                        ePeer.stream &&
                        eid !== selfPeerIdRef.current &&
                        livekitRoomRef.current?.remoteParticipants.has(eid)
                      ) {
                        purgeDuplicateAccountPeers(map, eid, selfPeerIdRef.current);
                        map.set(eid, ePeer);
                      }
                    }
                  }
                  return map;
                });

                // Re-announce live local media tracks cleanly right after joining a house
                if (localStreamRef.current && ws.readyState === WebSocket.OPEN) {
                  const hasLiveAudioNow = localStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live');
                  const hasLiveVideoNow = localStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live');
                  ws.send(JSON.stringify({
                    type: 'media-ready',
                    hasAudio: hasLiveAudioNow,
                    hasVideo: hasLiveVideoNow && !isVideoOffRef.current,
                    isMuted: isMicMutedRef.current,
                    isVideoOn: hasLiveVideoNow && !isVideoOffRef.current
                  }));
                }

                const hasTurnAlready = (iceConfigRef.current.iceServers || []).some((srv) => {
                  const urls = Array.isArray(srv.urls) ? srv.urls.join(',') : String(srv.urls || '');
                  return urls.includes('turn:') || urls.includes('turns:');
                });
                if (!hasTurnAlready && rtcConfigPromiseRef.current) {
                  await Promise.race([rtcConfigPromiseRef.current, new Promise((r) => setTimeout(r, 120))]);
                }
                if (
                  sfuConfiguredRef.current !== false &&
                  livekitStatusRef.current === 'pending' &&
                  livekitInitPromiseRef.current
                ) {
                  await Promise.race([livekitInitPromiseRef.current.catch(() => false), new Promise((r) => setTimeout(r, 750))]);
                }
                if (!livekitActiveRef.current) {
                  peerIdsToConnect.forEach((pid) => {
                    createPeerConnection(pid, true, true);
                  });
                }
                break;
              }

              case 'user-joined': {
                const p = data.peer;
                if (!p || p.id === selfPeerIdRef.current) return;
                const usingLiveKitNow = livekitActiveRef.current;
                setRemotePeers((prev) => {
                  const next = new Map(prev);
                  purgeDuplicateAccountPeers(next, p.id, selfPeerIdRef.current);
                  const existing = next.get(p.id);
                  next.set(p.id, {
                    ...existing,
                    id: p.id,
                    name: p.name,
                    avatar: p.avatar,
                    country: p.country,
                    countryFlag: p.countryFlag,
                    role: p.role,
                    preferredLang: p.preferredLang || existing?.preferredLang || 'am',
                    seatNumber: p.seatNumber,
                    isMuted: usingLiveKitNow && existing?.stream ? existing.isMuted : p.isMuted,
                    isVideoOn: usingLiveKitNow && existing?.stream ? existing.isVideoOn : p.isVideoOn,
                    isSpeaking: existing?.isSpeaking || p.isSpeaking,
                    connectionMode: usingLiveKitNow ? 'p2p' : (existing?.connectionMode || 'connecting')
                  });
                  return next;
                });
                const hasTurnNow = (iceConfigRef.current.iceServers || []).some((srv) => {
                  const urls = Array.isArray(srv.urls) ? srv.urls.join(',') : String(srv.urls || '');
                  return urls.includes('turn:') || urls.includes('turns:');
                });
                if (!hasTurnNow && rtcConfigPromiseRef.current) {
                  await Promise.race([rtcConfigPromiseRef.current, new Promise((r) => setTimeout(r, 120))]);
                }
                if (
                  sfuConfiguredRef.current !== false &&
                  livekitStatusRef.current === 'pending' &&
                  livekitInitPromiseRef.current
                ) {
                  await Promise.race([livekitInitPromiseRef.current.catch(() => false), new Promise((r) => setTimeout(r, 750))]);
                }
                if (!livekitActiveRef.current && !peerConnectionsRef.current.has(p.id)) {
                  createPeerConnection(p.id, false);
                }
                break;
              }

              case 'peer-media-ready': {
                const { peerId, peer } = data;
                if (!peerId || peerId === selfPeerIdRef.current) break;
                if (peer) {
                  setRemotePeers((prev) => {
                    const next = new Map(prev);
                    const existing = next.get(peerId);
                    if (existing) {
                      next.set(peerId, {
                        ...existing,
                        isMuted: peer.isMuted ?? existing.isMuted,
                        isVideoOn: peer.isVideoOn ?? existing.isVideoOn
                      });
                    }
                    return next;
                  });
                }
                break;
              }

              case 'relay-requested': {
                if (livekitActiveRef.current) break;
                const { fromPeerId } = data;
                if (fromPeerId) {
                  relayOutgoingTargetsRef.current.add(String(fromPeerId));
                  const hv = hiddenRelayVideoRef.current;
                  if (hv && localStreamRef.current && hv.srcObject !== localStreamRef.current) {
                    hv.onloadeddata = () => {
                      hv.onloadeddata = null;
                      if (relayOutgoingTargetsRef.current.size > 0 && !livekitActiveRef.current) {
                        triggerRelayFrameRef.current?.();
                      }
                    };
                    hv.srcObject = localStreamRef.current;
                    hv.play().catch(() => {});
                  }
                  triggerRelayFrameRef.current?.();
                }
                break;
              }

              case 'relay-stopped': {
                if (livekitActiveRef.current) break;
                const { fromPeerId } = data;
                if (fromPeerId) {
                  const counters = lastRtpCountersRef.current.get(String(fromPeerId));
                  if ((counters?.totalBytes || 0) > 0 || verifiedP2PAudioPeersRef.current.has(String(fromPeerId)) || verifiedP2PVideoPeersRef.current.has(String(fromPeerId))) {
                    relayOutgoingTargetsRef.current.delete(String(fromPeerId));
                  }
                }
                break;
              }

              case 'relay-media-audio': {
                if (livekitActiveRef.current) break;
                const { peerId, pcm16, sampleRate } = data;
                if (!peerId || !pcm16 || peerId === selfPeerIdRef.current) break;
                if (!verifiedP2PAudioPeersRef.current.has(peerId)) {
                  playRelayedPcmChunk(peerId, pcm16, sampleRate || 16000);
                }
                break;
              }

              case 'relay-media-video': {
                if (livekitActiveRef.current) break;
                const { peerId, frame } = data;
                if (!peerId || !frame || peerId === selfPeerIdRef.current) break;
                setRemotePeers((prev) => {
                  const next = new Map(prev);
                  const existing = next.get(peerId);
                  if (verifiedP2PVideoPeersRef.current.has(peerId)) return prev;
                  if (existing) {
                    next.set(peerId, {
                      ...existing,
                      isVideoOn: true,
                      relayVideoFrame: frame,
                      connectionMode: existing.connectionMode === 'p2p' ? 'p2p' : 'relay'
                    });
                  } else {
                    next.set(peerId, {
                      id: peerId,
                      name: 'ተሳታፊ',
                      avatar: '',
                      isMuted: false,
                      isVideoOn: true,
                      isSpeaking: false,
                      relayVideoFrame: frame,
                      connectionMode: 'relay'
                    });
                  }
                  return next;
                });
                break;
              }

              case 'webrtc-offer': {
                if (livekitActiveRef.current) break;
                const { callerId, sdp, caller } = data;
                if (!callerId || callerId === selfPeerIdRef.current) {
                  break;
                }
                if (caller) {
                  setRemotePeers((prev) => {
                    const next = new Map(prev);
                    purgeDuplicateAccountPeers(next, callerId, selfPeerIdRef.current);
                    const existing = next.get(callerId);
                    next.set(callerId, {
                      ...existing,
                      id: callerId,
                      name: caller.name,
                      avatar: caller.avatar,
                      country: caller.country,
                      countryFlag: caller.countryFlag,
                      role: caller.role,
                      preferredLang: caller.preferredLang || existing?.preferredLang || 'am',
                      seatNumber: caller.seatNumber,
                      isMuted: caller.isMuted,
                      isVideoOn: caller.isVideoOn,
                      isSpeaking: caller.isSpeaking,
                      connectionMode: existing?.connectionMode || 'connecting'
                    });
                    return next;
                  });
                }

                if (rtcConfigPromiseRef.current) {
                  await Promise.race([rtcConfigPromiseRef.current, new Promise((r) => setTimeout(r, 250))]);
                }
                const pc = createPeerConnection(callerId, false, true);
                if (!pc) break;
                if (pc.signalingState === 'have-local-offer') {
                  const isPolite = selfPeerIdRef.current < callerId;
                  const isRecovering = pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed';
                  if (!isPolite && !isRecovering) break;
                  await pc.setLocalDescription({ type: 'rollback' } as any).catch(() => {});
                }
                await pc.setRemoteDescription(new RTCSessionDescription(sdp));
                await flushIceCandidates(callerId, pc);

                // Ensure any local tracks acquired after initial PC creation are attached BEFORE creating the answer
                const localStreamNow = localStreamRef.current;
                if (localStreamNow && localStreamNow.getTracks().length > 0) {
                  const lowBw = isConstrainedNetwork();
                  const transceivers = pc.getTransceivers ? pc.getTransceivers() : [];
                  const senders = pc.getSenders();
                  localStreamNow.getTracks().forEach((track) => {
                    const tr = transceivers.find(
                      (t) => t.sender?.track?.kind === track.kind || t.receiver?.track?.kind === track.kind
                    );
                    const sender = tr?.sender || senders.find((s) => s.track?.kind === track.kind);
                    if (sender) {
                      if (tr && (tr.direction === 'recvonly' || tr.direction === 'inactive')) {
                        try { tr.direction = 'sendrecv'; } catch {}
                      }
                      if (sender.track?.id !== track.id) {
                        sender.replaceTrack(track).catch(() => {});
                      }
                      tuneSenderParams(sender, track.kind === 'audio' ? 'audio' : 'video', lowBw);
                    } else {
                      const newSender = pc.addTrack(track, localStreamNow);
                      tuneSenderParams(newSender, track.kind === 'audio' ? 'audio' : 'video', lowBw);
                    }
                  });
                }

                preferHardwareVideoCodecs(pc);
                const answer = await pc.createAnswer();
                const tunedAnswerSdp = optimizeSdpForVoice(answer.sdp);
                await pc.setLocalDescription({ type: answer.type, sdp: tunedAnswerSdp });

                let nSet = negotiatedTracksRef.current.get(pc);
                if (!nSet) {
                  nSet = new Set<string>();
                  negotiatedTracksRef.current.set(pc, nSet);
                }
                pc.getSenders().forEach((s) => {
                  if (s.track?.id) nSet!.add(s.track.id);
                });

                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({
                    type: 'webrtc-answer',
                    targetPeerId: callerId,
                    sdp: pc.localDescription,
                    responderId: selfPeerIdRef.current
                  }));
                }
                break;
              }

              case 'webrtc-answer': {
                if (livekitActiveRef.current) break;
                const { responderId, sdp } = data;
                const pc = peerConnectionsRef.current.get(responderId);
                if (pc && pc.signalingState === 'have-local-offer') {
                  await pc.setRemoteDescription(new RTCSessionDescription(sdp));
                  await flushIceCandidates(responderId, pc);
                }
                break;
              }

              case 'ice-candidate': {
                if (livekitActiveRef.current) break;
                const { senderId, candidate } = data;
                const pc = peerConnectionsRef.current.get(senderId);
                if (candidate) {
                  if (pc && pc.remoteDescription) {
                    try {
                      await pc.addIceCandidate(new RTCIceCandidate(candidate));
                    } catch {}
                  } else {
                    const list = iceCandidateQueueRef.current.get(senderId) || [];
                    list.push(candidate);
                    iceCandidateQueueRef.current.set(senderId, list);
                  }
                }
                break;
              }

              case 'seat-denied': {
                if (data.currentSeat !== undefined) {
                  setSeatNumber(data.currentSeat);
                }
                if (callbacksRef.current.onSeatDenied) {
                  callbacksRef.current.onSeatDenied(
                    Number(data.seatNumber),
                    String(data.occupiedBy || 'ሌላ ተሳታፊ')
                  );
                }
                break;
              }

              case 'peer-media-updated': {
                const p = data.peer;
                if (!p || p.id === selfPeerIdRef.current) return;
                const usingLiveKit = livekitActiveRef.current;
                setRemotePeers((prev) => {
                  const next = new Map(prev);
                  purgeDuplicateAccountPeers(next, p.id, selfPeerIdRef.current);
                  const existing = next.get(p.id);
                  if (existing) {
                    next.set(p.id, {
                      ...existing,
                      name: p.name ?? existing.name,
                      avatar: p.avatar ?? existing.avatar,
                      role: p.role ?? existing.role,
                      preferredLang: p.preferredLang ?? existing.preferredLang ?? 'am',
                      isMuted: usingLiveKit && existing.stream ? existing.isMuted : p.isMuted,
                      isVideoOn: usingLiveKit && existing.stream ? existing.isVideoOn : p.isVideoOn,
                      isSpeaking: usingLiveKit ? existing.isSpeaking : p.isSpeaking,
                      relayVideoFrame: p.isVideoOn === false ? undefined : existing.relayVideoFrame,
                      seatNumber: p.seatNumber !== undefined ? p.seatNumber : existing.seatNumber
                    });
                  } else {
                    next.set(p.id, {
                      id: p.id,
                      name: p.name || 'ተሳታፊ',
                      avatar: p.avatar || '',
                      country: p.country,
                      countryFlag: p.countryFlag,
                      role: p.role,
                      preferredLang: p.preferredLang || 'am',
                      seatNumber: p.seatNumber,
                      isMuted: !!p.isMuted,
                      isVideoOn: !!p.isVideoOn,
                      isSpeaking: !!p.isSpeaking,
                      connectionMode: usingLiveKit ? 'p2p' : 'connecting'
                    });
                  }
                  return next;
                });
                break;
              }

              case 'user-left': {
                const { peerId } = data;
                if (peerId) {
                  const wd = p2pWatchdogTimersRef.current.get(peerId);
                  if (wd) {
                    window.clearTimeout(wd);
                    p2pWatchdogTimersRef.current.delete(peerId);
                  }
                  relayIncomingPeersRef.current.delete(peerId);
                  relayOutgoingTargetsRef.current.delete(peerId);
                  verifiedP2PAudioPeersRef.current.delete(peerId);
                  verifiedP2PVideoPeersRef.current.delete(peerId);
                  lastRtpCountersRef.current.delete(peerId);
                  clearPeerRelayCursor(peerId);
                  peerConnectionsRef.current.get(peerId)?.close();
                  peerConnectionsRef.current.delete(peerId);
                  iceCandidateQueueRef.current.delete(peerId);
                  const stillInLiveKit =
                    livekitActiveRef.current &&
                    !!livekitRoomRef.current?.remoteParticipants.has(peerId);
                  if (!stillInLiveKit) {
                    setRemotePeers((prev) => {
                      const next = new Map(prev);
                      next.delete(peerId);
                      return next;
                    });
                  }
                }
                break;
              }

              case 'chat-message': {
                if (data.message && callbacksRef.current.onMessageReceived) {
                  callbacksRef.current.onMessageReceived(data.message);
                }
                break;
              }

              case 'chat-translation-update': {
                if (data.messageId && data.translations && callbacksRef.current.onMessageUpdated) {
                  callbacksRef.current.onMessageUpdated(data.messageId, data.translations);
                }
                break;
              }

              case 'room-created': {
                if (data.room && callbacksRef.current.onRoomCreated) {
                  callbacksRef.current.onRoomCreated(data.room);
                }
                break;
              }

              case 'gift-received': {
                if (data.gift && callbacksRef.current.onGiftReceived) {
                  callbacksRef.current.onGiftReceived(data.gift, data.senderName, data.recipientId);
                }
                break;
              }

              default:
                break;
            }
          } catch (e) {
            console.error('Error parsing signaling message:', e);
          }
        };

        ws.onclose = () => {
          clearInterval(pingInterval);
          setIsConnected(false);
          if (!unmounted) {
            const delay = Math.min(4000, 400 * Math.pow(1.5, retryAttempt++));
            reconnectTimeout = setTimeout(connect, delay);
          }
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {}
        };
      } catch {
        if (!unmounted) {
          reconnectTimeout = setTimeout(connect, 1000);
        }
      }
    }

    connect();

    const handleOnlineOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (!socketRef.current || socketRef.current.readyState === WebSocket.CLOSED || socketRef.current.readyState === WebSocket.CLOSING) {
        clearTimeout(reconnectTimeout);
        retryAttempt = 0;
        connect();
      }
    };
    window.addEventListener('online', handleOnlineOrVisible);
    document.addEventListener('visibilitychange', handleOnlineOrVisible);

    return () => {
      unmounted = true;
      window.removeEventListener('online', handleOnlineOrVisible);
      document.removeEventListener('visibilitychange', handleOnlineOrVisible);
      clearTimeout(reconnectTimeout);
      clearInterval(pingInterval);
      p2pWatchdogTimersRef.current.forEach((wd) => window.clearTimeout(wd));
      p2pWatchdogTimersRef.current.clear();
      relayIncomingPeersRef.current.clear();
      relayOutgoingTargetsRef.current.clear();
      if (socketRef.current) {
        try {
          socketRef.current.close();
        } catch {}
        socketRef.current = null;
      }
      peerConnectionsRef.current.forEach((pc) => pc.close());
      peerConnectionsRef.current.clear();
      iceCandidateQueueRef.current.clear();
      setRemotePeers(new Map());
      setSeatNumber(null);
    };
  }, [enabled, roomId, currentUser.id, createPeerConnection, flushIceCandidates]);

  // Broadcast live profile & language edits immediately to everyone in the room
  useEffect(() => {
    if (!enabled || socketRef.current?.readyState !== WebSocket.OPEN) return;
    socketRef.current.send(JSON.stringify({
      type: 'profile-update',
      name: currentUser.fullName,
      avatar: currentUser.avatarUrl,
      role: currentUser.roleTitle,
      preferredLang: currentUser.preferredLang
    }));
  }, [enabled, currentUser.fullName, currentUser.avatarUrl, currentUser.roleTitle, currentUser.preferredLang]);

  // Toggle Microphone (LiveKit SFU primary OR shared-AudioContext fallback)
  const toggleMic = useCallback(async () => {
    resumeRelayPlaybackAudio();
    const sharedCtx = getSharedAudioContext();
    if (sharedCtx?.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    const newMutedState = !isMicMutedRef.current;
    isMicMutedRef.current = newMutedState;
    setIsMicMuted(newMutedState);

    if (livekitActiveRef.current && livekitRoomRef.current) {
      const lkRoom = livekitRoomRef.current;
      lkRoom.startAudio().catch(() => {});
      await lkRoom.localParticipant.setMicrophoneEnabled(!newMutedState).catch(() => {});
      syncLiveKitLocalStream(lkRoom);
    } else {
      const hasLiveAudio = !!localStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live');
      if (!newMutedState && !hasLiveAudio) {
        await acquireMedia(cameraFacing, false, true);
      }

      if (rawAudioTrackRef.current) {
        rawAudioTrackRef.current.enabled = !newMutedState;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !newMutedState;
        });
      }
    }

    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'media-toggle',
        isMuted: newMutedState
      }));
    }
  }, [acquireMedia, cameraFacing, getSharedAudioContext, syncLiveKitLocalStream]);

  // Toggle Video Camera
  const toggleVideo = useCallback(async () => {
    resumeRelayPlaybackAudio();
    const sharedCtx = getSharedAudioContext();
    if (sharedCtx?.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    const newOffState = !isVideoOffRef.current;
    isVideoOffRef.current = newOffState;
    setIsVideoOff(newOffState);

    if (livekitActiveRef.current && livekitRoomRef.current) {
      const lkRoom = livekitRoomRef.current;
      lkRoom.startAudio().catch(() => {});
      try {
        await lkRoom.localParticipant.setCameraEnabled(!newOffState, { facingMode: cameraFacing });
      } catch {
        if (!newOffState) {
          await lkRoom.localParticipant.setCameraEnabled(true).catch(() => {});
        }
      }
      if (!newOffState) {
        const hasLiveCam =
          lkRoom.localParticipant
            .getTrackPublication(Track.Source.Camera)
            ?.track?.mediaStreamTrack?.readyState === 'live';
        if (!hasLiveCam) {
          await acquireMedia(cameraFacing, true, true);
          return;
        }
      }
      syncLiveKitLocalStream(lkRoom);
    } else {
      const hasLiveVideo = !!localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live');
      if (!newOffState && !hasLiveVideo) {
        await acquireMedia(cameraFacing, true, true);
      }

      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.enabled = !newOffState;
          if (!newOffState) {
            applyHardwareCameraEnhancements(t, videoClarityModeRef.current);
          }
        });
      }
      if (!newOffState && relayOutgoingTargetsRef.current.size > 0) {
        triggerRelayFrameRef.current?.();
      }
    }

    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'media-toggle',
        isVideoOn: !newOffState
      }));
    }
  }, [acquireMedia, cameraFacing, getSharedAudioContext, syncLiveKitLocalStream]);

  // Flip Front / Back Camera cleanly WITHOUT interrupting live microphone audio
  const flipCamera = useCallback(async () => {
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    cameraFacingRef.current = nextFacing;
    setCameraFacing(nextFacing);

    if (livekitActiveRef.current && livekitRoomRef.current) {
      const lkRoom = livekitRoomRef.current;
      const camPub = lkRoom.localParticipant.getTrackPublication(Track.Source.Camera);
      let flipped = false;
      if (camPub?.videoTrack) {
        try {
          await camPub.videoTrack.restartTrack({ facingMode: nextFacing });
          lastAcquireFacingRef.current = nextFacing;
          flipped = true;
        } catch {}
      }
      if (!flipped && !isVideoOffRef.current) {
        await acquireMedia(nextFacing, true, true);
        return;
      }
      syncLiveKitLocalStream(lkRoom);
      return;
    }

    await acquireMedia(nextFacing, true);
  }, [cameraFacing, acquireMedia, syncLiveKitLocalStream]);

  // Send real-time chat message
  const sendRealtimeMessage = useCallback((msg: LiveSpeechMessage) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'chat-message',
        roomId,
        message: msg
      }));
    }
  }, [roomId]);

  // Broadcast completed translations for a message to all peers
  const broadcastTranslationUpdate = useCallback((messageId: string, translations: Record<string, string>) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'chat-translation-update',
        roomId,
        messageId,
        translations
      }));
    }
  }, [roomId]);

  // Claim Seat Realtime
  const claimSeatRealtime = useCallback((seatNum: number): boolean => {
    resumeRelayPlaybackAudio();
    for (const rp of remotePeersRef.current.values()) {
      if (rp.seatNumber === seatNum) {
        if (callbacksRef.current.onSeatDenied) {
          callbacksRef.current.onSeatDenied(seatNum, rp.name);
        }
        return false;
      }
    }
    setSeatNumber(seatNum);
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'media-toggle',
        seatNumber: seatNum
      }));
    }
    return true;
  }, []);

  // Leave Seat Realtime
  const leaveSeatRealtime = useCallback(() => {
    setSeatNumber(null);
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'media-toggle',
        seatNumber: null
      }));
    }
  }, []);

  // Send Gift Realtime
  const sendGiftRealtime = useCallback((gift: VirtualGift, recipientId: string) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'send-gift',
        roomId,
        gift,
        recipientId,
        senderName: currentUserRef.current.fullName
      }));
    }
  }, [roomId]);

  const zoomIn = () => setZoomLevel((prev) => Math.min(prev + 0.25, 2.5));
  const zoomOut = () => setZoomLevel((prev) => Math.max(prev - 0.25, 0.75));
  const resetZoom = () => setZoomLevel(1);

  const combinedOccupants: RoomOccupant[] = [];
  const seenPeerIds = new Set<string>();
  const seenSeatNumbers = new Set<number>();

  if (seatNumber !== null && currentUser.id !== 'pending-auth') {
    seenPeerIds.add(selfPeerId);
    seenSeatNumbers.add(seatNumber);
    combinedOccupants.push({
      id: selfPeerId,
      name: currentUser.fullName,
      avatar: currentUser.avatarUrl,
      country: currentUser.nationality || 'ኢትዮጵያ',
      countryFlag: '🇪🇹',
      preferredLang: (currentUser.preferredLang as any) || 'am',
      isSpeaking,
      isMuted: isMicMuted,
      isVideoOn: !isVideoOff,
      seatNumber,
      titleBadge: currentUser.roleTitle
    });
  }

  for (const rp of remotePeers.values()) {
    if (rp.seatNumber === null || rp.seatNumber === undefined) continue;
    if (rp.id === selfPeerId || seenPeerIds.has(rp.id)) continue;
    if (seenSeatNumbers.has(rp.seatNumber)) continue;

    seenPeerIds.add(rp.id);
    seenSeatNumbers.add(rp.seatNumber);
    combinedOccupants.push({
      id: rp.id,
      name: rp.name,
      avatar: rp.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=160&q=80',
      country: rp.country || 'ኢትዮጵያ',
      countryFlag: rp.countryFlag || '🌍',
      preferredLang: (rp.preferredLang as any) || 'am',
      isSpeaking: rp.isSpeaking,
      isMuted: rp.isMuted,
      isVideoOn: rp.isVideoOn,
      seatNumber: rp.seatNumber,
      titleBadge: rp.role
    });
  }

  return {
    selfPeerId,
    isConnected,
    onlineCount,
    localStream,
    isMicMuted,
    isVideoOff,
    isSpeaking,
    cameraFacing,
    cameraError,
    getCameraError: () => cameraErrorRef.current,
    acquireMedia,
    flipCamera,
    toggleMic,
    toggleVideo,
    remotePeers,
    zoomLevel,
    zoomIn,
    zoomOut,
    resetZoom,
    videoClarityMode,
    setVideoClarityMode,
    cycleVideoClarityMode,
    seatNumber,
    claimSeatRealtime,
    leaveSeatRealtime,
    sendRealtimeMessage,
    broadcastTranslationUpdate,
    sendGiftRealtime,
    combinedOccupants
  };
}
