import React, { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { resumeRelayPlaybackAudio } from '../services/serverAudioRelay';

interface RemoteAudioPlayerProps {
  stream: MediaStream | undefined | null;
  suppressRawAudio?: boolean;
}

/**
 * Dedicated low-latency, stall-resistant remote peer audio player.
 * - Avoids re-binding srcObject when only video tracks change (prevents audio dropouts).
 * - Automatically resumes if mobile OS / WebView pauses or stalls audio.
 * - Mutes original foreign-language audio cleanly when listener uses simultaneous translation,
 *   and ducks volume smoothly while a translated voice dubbing utterance is playing.
 */
export const RemoteAudioPlayer: React.FC<RemoteAudioPlayerProps> = ({ stream, suppressRawAudio = false }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastAudioSigRef = useRef<string>('');
  const suppressRef = useRef<boolean>(suppressRawAudio);
  const dubbingDuckedRef = useRef<boolean>(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [relayBlocked, setRelayBlocked] = useState(false);

  const autoplayBlockedRef = useRef<boolean>(false);
  autoplayBlockedRef.current = autoplayBlocked;
  suppressRef.current = suppressRawAudio;

  useEffect(() => {
    const onRelayBlocked = (ev: Event) => {
      const customEv = ev as CustomEvent<{ blocked?: boolean }>;
      setRelayBlocked(!!customEv?.detail?.blocked);
    };
    window.addEventListener('oneworld:relay-audio-blocked', onRelayBlocked as EventListener);
    return () => {
      window.removeEventListener('oneworld:relay-audio-blocked', onRelayBlocked as EventListener);
    };
  }, []);

  useEffect(() => {
    const target = audioRef.current;
    if (!target) return;
    target.muted = suppressRawAudio;
    target.volume = suppressRawAudio ? 0 : (dubbingDuckedRef.current ? 0.12 : 1.0);
  }, [suppressRawAudio]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !stream) return;

    const getAudioSignature = (s: MediaStream) =>
      s
        .getAudioTracks()
        .map((t) => t.id)
        .sort()
        .join(',');

    const tryPlay = (forcePlay = false) => {
      const target = audioRef.current;
      if (!target || !stream) return;

      const sig = getAudioSignature(stream);
      if (target.srcObject !== stream || (sig && sig !== lastAudioSigRef.current)) {
        lastAudioSigRef.current = sig;
        if (target.srcObject !== stream) {
          target.srcObject = stream;
        }
      }

      target.muted = suppressRef.current;
      target.volume = suppressRef.current ? 0 : (dubbingDuckedRef.current ? 0.12 : 1.0);

      if (stream.getAudioTracks().length === 0) return;

      if (target.paused || forcePlay) {
        const playPromise = target.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => setAutoplayBlocked(false))
            .catch(() => setAutoplayBlocked(true));
        }
      }
    };

    const handleGestureUnlock = () => {
      const target = audioRef.current;
      if (!target) return;
      if (autoplayBlockedRef.current || target.paused) {
        target
          .play()
          .then(() => setAutoplayBlocked(false))
          .catch(() => {});
      }
    };

    const handleDubbingState = (ev: Event) => {
      const target = audioRef.current;
      const custom = ev as CustomEvent<{ active: boolean }>;
      dubbingDuckedRef.current = !!custom.detail?.active;
      if (!target) return;
      target.muted = suppressRef.current;
      target.volume = suppressRef.current ? 0 : (dubbingDuckedRef.current ? 0.12 : 1.0);
    };

    const handleTrackUnmute = () => {
      tryPlay(true);
    };

    const bindTrackListeners = () => {
      stream.getAudioTracks().forEach((tr) => {
        tr.removeEventListener('unmute', handleTrackUnmute);
        tr.addEventListener('unmute', handleTrackUnmute);
      });
    };

    const handleTrackAdd = (ev: MediaStreamTrackEvent) => {
      if (ev.track.kind === 'audio') {
        lastAudioSigRef.current = '';
        bindTrackListeners();
        tryPlay(true);
      }
    };

    bindTrackListeners();
    tryPlay();
    stream.addEventListener('addtrack', handleTrackAdd);
    window.addEventListener('pointerdown', handleGestureUnlock, { passive: true });
    window.addEventListener('touchstart', handleGestureUnlock, { passive: true });
    window.addEventListener('click', handleGestureUnlock, { passive: true });
    window.addEventListener('oneworld:dubbing-state', handleDubbingState as EventListener);

    return () => {
      stream.getAudioTracks().forEach((tr) => tr.removeEventListener('unmute', handleTrackUnmute));
      stream.removeEventListener('addtrack', handleTrackAdd);
      window.removeEventListener('pointerdown', handleGestureUnlock);
      window.removeEventListener('touchstart', handleGestureUnlock);
      window.removeEventListener('click', handleGestureUnlock);
      window.removeEventListener('oneworld:dubbing-state', handleDubbingState as EventListener);
    };
  }, [stream]);

  const showUnlockButton = (!!stream && autoplayBlocked) || relayBlocked;
  if (!stream && !showUnlockButton) return null;

  return (
    <>
      {stream && (
        <audio
          ref={audioRef}
          autoPlay
          playsInline
          onPause={() => {
            const el = audioRef.current;
            if (el && stream.getAudioTracks().some((t) => t.readyState === 'live')) {
              el.play().catch(() => {});
            }
          }}
          className="fixed -top-10 -left-10 w-px h-px opacity-0 pointer-events-none"
        />
      )}
      {showUnlockButton && (
        <button
          type="button"
          onClick={() => {
            resumeRelayPlaybackAudio();
            setRelayBlocked(false);
            audioRef.current
              ?.play()
              .then(() => setAutoplayBlocked(false))
              .catch(() => {});
          }}
          className="fixed bottom-20 left-4 z-50 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-2xl flex items-center gap-1.5 cursor-pointer animate-pulse"
        >
          <Volume2 className="w-4 h-4" />
          <span>ድምፅ ክፈት (Tap to Unmute Audio)</span>
        </button>
      )}
    </>
  );
};
