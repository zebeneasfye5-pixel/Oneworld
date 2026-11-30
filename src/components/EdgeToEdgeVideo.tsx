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
  const [autoCondition, setAutoCondition] = useState<LightCondition>('indoor');

  const hasLiveVideoStream = !!(
    stream &&
    stream.getVideoTracks().some((tr) => tr.readyState === 'live')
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
        setBoxSize({
          w: Math.ceil(vW * coverScale) + 2,
          h: Math.ceil(vH * coverScale) + 2,
        });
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

    video.muted = muted;
    video.playsInline = true;
    video.autoplay = true;
    const detachLiveKit = attachLiveKitVideoIfRegistered(stream, video);
    if (!detachLiveKit && video.srcObject !== stream) {
      video.srcObject = stream;
    }
    video.muted = muted;
    video.playsInline = true;
    video.autoplay = true;
    video.play().catch(() => {});

    if (video.videoWidth > 0 && video.videoHeight > 0) {
      setHasDecodedVideoFrame(true);
    } else {
      setHasDecodedVideoFrame(false);
    }
    recalculateCover();

    const handleTrackChange = () => {
      if (videoRef.current) {
        if (!detachLiveKit && videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
        }
        videoRef.current.play().catch(() => {});
      }
      recalculateCover();
    };
    const bindVideoTrackUnmute = () => {
      stream.getVideoTracks().forEach((vt) => {
        vt.removeEventListener('unmute', handleTrackChange);
        vt.addEventListener('unmute', handleTrackChange);
      });
    };
    const handleAddTrack = (ev: MediaStreamTrackEvent) => {
      if (ev.track.kind === 'video') {
        bindVideoTrackUnmute();
        handleTrackChange();
      }
    };
    bindVideoTrackUnmute();
    stream.addEventListener('addtrack', handleAddTrack);
    return () => {
      stream.getVideoTracks().forEach((vt) => vt.removeEventListener('unmute', handleTrackChange));
      stream.removeEventListener('addtrack', handleAddTrack);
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
        clarityFilter: 'brightness(1.48) contrast(1.18) saturate(1.12)',
        isNightBoostActive: true
      };
    }
    if (clarityMode === 'day') {
      return {
        clarityFilter: 'brightness(1.02) contrast(1.10) saturate(1.08)',
        isNightBoostActive: false
      };
    }
    switch (autoCondition) {
      case 'deep-night':
        return {
          clarityFilter: 'brightness(1.52) contrast(1.18) saturate(1.10)',
          isNightBoostActive: true
        };
      case 'dim':
        return {
          clarityFilter: 'brightness(1.28) contrast(1.13) saturate(1.08)',
          isNightBoostActive: true
        };
      case 'daylight':
        return {
          clarityFilter: 'brightness(1.01) contrast(1.09) saturate(1.06)',
          isNightBoostActive: false
        };
      case 'indoor':
      default:
        return {
          clarityFilter: 'brightness(1.08) contrast(1.10) saturate(1.07)',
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
      };

  const showRelayOverlay = !!fallbackFrame && (!hasLiveVideoStream || !hasDecodedVideoFrame);
  const showConnectingPoster = !!posterUrl && !showRelayOverlay && (!hasLiveVideoStream || !hasDecodedVideoFrame);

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
        style={{
          ...videoStyle,
          opacity: hasLiveVideoStream && hasDecodedVideoFrame ? 1 : 0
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

