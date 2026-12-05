import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { attachLiveKitVideoIfRegistered, VideoClarityMode } from '../services/realtimeMesh';

interface EdgeToEdgeVideoProps {
  stream: MediaStream | null | undefined;
  fallbackFrame?: string | null;
  posterUrl?: string | null;
  muted?: boolean;
  mirror?: boolean;
  zoom?: number;
  clarityMode?: VideoClarityMode;
  className?: string;
}

type LightCondition = 'deep-night' | 'dim' | 'indoor' | 'daylight';

function classifyLuminance(luma: number): LightCondition {
  if (luma < 42) return 'deep-night';
  if (luma < 74) return 'dim';
  if (luma < 120) return 'indoor';
  return 'daylight';
}

/**
 * EdgeToEdgeVideo (Ultra-Clear Day & Night HD Video Renderer + custom zoom 0.3x - 2.5x)
 * Eliminates black letterboxing/pillarboxing while dynamically balancing dark/nighttime low-light
 * frames and bright daylight highlights across both WebRTC/LiveKit streams and WS relay frames.
 */
export const EdgeToEdgeVideo: React.FC<EdgeToEdgeVideoProps> = ({
  stream,
  fallbackFrame = null,
  posterUrl = null,
  muted = false,
  mirror = false,
  zoom = 1,
  clarityMode = 'auto',
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lumaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedLumaRef = useRef<number>(95);

  const [boxSize, setBoxSize] = useState<{ w: number; h: number } | null>(null);
  const [hasDecodedVideoFrame, setHasDecodedVideoFrame] = useState(false);
  const [trackRevision, setTrackRevision] = useState(0);
  const [autoCondition, setAutoCondition] = useState<LightCondition>('indoor');

  const hasLiveVideoStream = useMemo(
    () =>
      !!(
        stream &&
        stream.getVideoTracks().some((tr) => tr.readyState === 'live')
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stream, trackRevision]
  );

  const recalculateCover = useCallback(() => {
    const container = containerRef.current;
    const video = videoRef.current;
    if (!container || !video) return;

    const vW = video.videoWidth;
    const vH = video.videoHeight;

    if (vW > 0 && vH > 0) {
      setHasDecodedVideoFrame(true);
      const cW = container.clientWidth;
      const cH = container.clientHeight;
      if (cW > 0 && cH > 0) {
        const coverScale = Math.max(cW / vW, cH / vH);
        const nextW = Math.ceil(vW * coverScale) + 2;
        const nextH = Math.ceil(vH * coverScale) + 2;
        setBoxSize((prev) =>
          prev && prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }
        );
      }
    }
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) {
      setHasDecodedVideoFrame(false);
      setBoxSize(null);
      if (video && video.srcObject) {
        video.srcObject = null;
      }
      return;
    }

    const tryPlay = () => {
      const v = videoRef.current;
      if (!v) return;
      v.muted = muted;
      v.playsInline = true;
      v.autoplay = true;
      if (v.paused) {
        v.play().catch(() => {});
      }
    };

    video.muted = muted;
    video.playsInline = true;
    video.autoplay = true;
    const detachLiveKit = attachLiveKitVideoIfRegistered(stream, video);
    if (!detachLiveKit && video.srcObject !== stream) {
      video.srcObject = stream;
    }
    tryPlay();

    if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
      setHasDecodedVideoFrame(true);
    } else {
      setHasDecodedVideoFrame(false);
    }
    recalculateCover();

    // Active lightweight poll in case mobile WebView/Safari decodes first frame without re-firing events
    let pollCount = 0;
    const decodePoll = window.setInterval(() => {
      pollCount++;
      const v = videoRef.current;
      if (!v) return;
      if (v.paused && stream.getVideoTracks().some((t) => t.readyState === 'live')) {
        v.play().catch(() => {});
      }
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        recalculateCover();
        window.clearInterval(decodePoll);
      } else if (pollCount >= 45) {
        window.clearInterval(decodePoll);
      }
    }, 90);

    const handleGesturePlay = () => {
      const v = videoRef.current;
      if (v && v.paused) {
        v.play().catch(() => {});
      }
      recalculateCover();
    };
    window.addEventListener('pointerdown', handleGesturePlay, { passive: true });
    window.addEventListener('touchstart', handleGesturePlay, { passive: true });

    const handleTrackChange = () => {
      setTrackRevision((r) => r + 1);
      if (videoRef.current) {
        if (!detachLiveKit && videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
        }
        tryPlay();
      }
      recalculateCover();
    };
    const bindVideoTrackListeners = () => {
      stream.getVideoTracks().forEach((vt) => {
        vt.removeEventListener('unmute', handleTrackChange);
        vt.removeEventListener('ended', handleTrackChange);
        vt.addEventListener('unmute', handleTrackChange);
        vt.addEventListener('ended', handleTrackChange);
      });
    };
    const handleAddOrRemoveTrack = (ev: MediaStreamTrackEvent) => {
      if (ev.track.kind === 'video') {
        bindVideoTrackListeners();
        handleTrackChange();
      }
    };
    bindVideoTrackListeners();
    stream.addEventListener('addtrack', handleAddOrRemoveTrack);
    stream.addEventListener('removetrack', handleAddOrRemoveTrack);
    return () => {
      window.clearInterval(decodePoll);
      window.removeEventListener('pointerdown', handleGesturePlay);
      window.removeEventListener('touchstart', handleGesturePlay);
      stream.getVideoTracks().forEach((vt) => {
        vt.removeEventListener('unmute', handleTrackChange);
        vt.removeEventListener('ended', handleTrackChange);
      });
      stream.removeEventListener('addtrack', handleAddOrRemoveTrack);
      stream.removeEventListener('removetrack', handleAddOrRemoveTrack);
      detachLiveKit?.();
    };
  }, [stream, muted, recalculateCover]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    recalculateCover();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        recalculateCover();
      });
      ro.observe(container);
    }

    window.addEventListener('resize', recalculateCover);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', recalculateCover);
    };
  }, [recalculateCover]);

  // Real-time lightweight 16x16 scene luminance meter for Auto Day/Night Crystal Clarity
  useEffect(() => {
    if (clarityMode !== 'auto' || typeof document === 'undefined') return;
    if (!hasLiveVideoStream && !fallbackFrame) return;

    if (!lumaCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      lumaCanvasRef.current = c;
    }

    const sampleSceneLuminance = () => {
      const video = videoRef.current;
      const canvas = lumaCanvasRef.current;
      if (!video || !canvas || video.videoWidth <= 0 || video.readyState < 2) return;
      try {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, 16, 16);
        const pixels = ctx.getImageData(0, 0, 16, 16).data;
        let totalLuma = 0;
        const count = pixels.length / 4;
        for (let i = 0; i < pixels.length; i += 4) {
          totalLuma += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        }
        const avgLuma = totalLuma / Math.max(1, count);
        smoothedLumaRef.current = smoothedLumaRef.current * 0.62 + avgLuma * 0.38;
        const nextCond = classifyLuminance(smoothedLumaRef.current);
        setAutoCondition((prev) => (prev === nextCond ? prev : nextCond));
      } catch {
        // Safely ignore if video source is unavailable
      }
    };

    const initialTimer = window.setTimeout(sampleSceneLuminance, 220);
    const intervalId = window.setInterval(sampleSceneLuminance, 950);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [clarityMode, hasLiveVideoStream, fallbackFrame]);

  const { clarityFilter, isNightBoostActive } = useMemo(() => {
    if (clarityMode === 'night') {
      return {
        clarityFilter: 'brightness(1.46) contrast(1.22) saturate(1.14)',
        isNightBoostActive: true
      };
    }
    if (clarityMode === 'day') {
      return {
        clarityFilter: 'brightness(1.02) contrast(1.14) saturate(1.10)',
        isNightBoostActive: false
      };
    }
    switch (autoCondition) {
      case 'deep-night':
        return {
          clarityFilter: 'brightness(1.50) contrast(1.22) saturate(1.12)',
          isNightBoostActive: true
        };
      case 'dim':
        return {
          clarityFilter: 'brightness(1.26) contrast(1.17) saturate(1.10)',
          isNightBoostActive: true
        };
      case 'daylight':
        return {
          clarityFilter: 'brightness(1.01) contrast(1.12) saturate(1.08)',
          isNightBoostActive: false
        };
      case 'indoor':
      default:
        return {
          clarityFilter: 'brightness(1.07) contrast(1.14) saturate(1.09)',
          isNightBoostActive: false
        };
    }
  }, [clarityMode, autoCondition]);

  const clampedZoom = Math.max(0.3, Math.min(2.5, zoom));
  const scaleTransform = `scale(${clampedZoom})`;
  const mirrorTransform = mirror ? 'scaleX(-1)' : '';
  const centeredTransform = ['translate(-50%, -50%)', scaleTransform, mirrorTransform].filter(Boolean).join(' ');
  const fallbackTransform = [scaleTransform, mirrorTransform].filter(Boolean).join(' ');

  const videoStyle: React.CSSProperties = boxSize
    ? {
        position: 'absolute',
        top: '50%',
        left: '50%',
        width: `${boxSize.w}px`,
        height: `${boxSize.h}px`,
        maxWidth: 'none',
        maxHeight: 'none',
        objectFit: 'cover',
        objectPosition: 'center center',
        display: 'block',
        transformOrigin: 'center center',
        transition: 'transform 200ms ease-out, filter 450ms ease-out',
        transform: centeredTransform,
        filter: clarityFilter,
        willChange: 'transform, filter',
        backfaceVisibility: 'hidden',
      }
    : {
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        maxWidth: 'none',
        maxHeight: 'none',
        objectFit: 'cover',
        objectPosition: 'center center',
        display: 'block',
        transformOrigin: 'center center',
        transition: 'transform 200ms ease-out, filter 450ms ease-out',
        transform: fallbackTransform,
        filter: clarityFilter,
        willChange: 'transform, filter',
        backfaceVisibility: 'hidden',
      };

  const hasBackdropFallback = Boolean(fallbackFrame || posterUrl);
  const showRelayOverlay = !!fallbackFrame && (!hasLiveVideoStream || !hasDecodedVideoFrame);
  const showConnectingPoster = !!posterUrl && !showRelayOverlay && (!hasLiveVideoStream || !hasDecodedVideoFrame);
  // Never trap local or un-postered live video at opacity: 0 waiting on a browser decode event
  const videoVisible = hasLiveVideoStream && (hasDecodedVideoFrame || !hasBackdropFallback);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden bg-slate-950 ${className}`}
    >
      {showConnectingPoster && (
        <div className="absolute inset-0 z-0 flex items-center justify-center bg-slate-950">
          <img
            src={posterUrl!}
            alt=""
            className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover border-2 border-emerald-400/70 animate-pulse shadow-2xl"
          />
        </div>
      )}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        onLoadedMetadata={recalculateCover}
        onLoadedData={recalculateCover}
        onCanPlay={recalculateCover}
        onResize={recalculateCover}
        onPlaying={recalculateCover}
        onTimeUpdate={recalculateCover}
        style={{
          ...videoStyle,
          opacity: videoVisible ? 1 : 0
        }}
      />
      {showRelayOverlay && (
        <img
          src={fallbackFrame!}
          alt="Live Video Relay"
          className="absolute inset-0 z-[1] w-full h-full object-cover object-center select-none"
          style={{
            transform: fallbackTransform,
            filter: clarityFilter,
            transition: 'transform 200ms ease-out, filter 450ms ease-out',
            willChange: 'transform, filter',
            backfaceVisibility: 'hidden',
          }}
        />
      )}
      {mirror && isNightBoostActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[2] ring-2 ring-inset ring-amber-100/20 shadow-[inset_0_0_28px_rgba(255,248,230,0.16)]"
        />
      )}
    </div>
  );
};
