import { LanguageCode } from '../types';
import { synthesizeSpeechWithGemini, transcribeAudioWithGemini } from './geminiService';

/**
 * Speech Recognition, 16kHz RIFF WAV Voice-Activity-Gated Server Transcription,
 * and Sequential Low-Latency Translated Dubbing Output across all 9 languages.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let recognition: any = null;
let shouldKeepListening = false;
let activeRecognitionSessionId = 0;
let interimFlushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingInterimText = '';

// VAD WAV transcription state
let vadActive = false;
let vadCtx: AudioContext | null = null;
let vadSource: MediaStreamAudioSourceNode | null = null;
let vadProcessor: ScriptProcessorNode | null = null;
let vadSilentGain: GainNode | null = null;

// Shared audio unlock state for mobile Safari / Chrome WebView
let sharedAudioContext: AudioContext | null = null;
let audioUnlocked = false;

// Sequential FIFO TTS playback queue so translated sentences never cut each other off
interface DubQueueItem {
  text: string;
  lang: LanguageCode;
  resolve: () => void;
}
const dubQueue: DubQueueItem[] = [];
let isPlayingDubQueue = false;
let currentDubAudio: HTMLAudioElement | null = null;
let currentDubStopFn: (() => void) | null = null;

const BCP47_MAP: Record<LanguageCode, string> = {
  am: 'am-ET',
  en: 'en-US',
  om: 'om-ET',
  ti: 'ti-ET',
  ar: 'ar-SA',
  fr: 'fr-FR',
  es: 'es-ES',
  zh: 'zh-CN',
  de: 'de-DE'
};

let isDubbingPlaybackActive = false;
let dubbingCooldownUntil = 0;
const DUBBING_COOLDOWN_MS = 350;

function setDubbingGateState(active: boolean) {
  isDubbingPlaybackActive = active;
  if (!active) {
    dubbingCooldownUntil = Date.now() + DUBBING_COOLDOWN_MS;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('oneworld:dubbing-state', (ev: Event) => {
    const customEv = ev as CustomEvent<{ active?: boolean }>;
    if (typeof customEv?.detail?.active === 'boolean') {
      setDubbingGateState(customEv.detail.active);
    }
  });
}

function dispatchDubbingState(active: boolean) {
  setDubbingGateState(active);
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('oneworld:dubbing-state', { detail: { active } }));
  } catch {
    // ignore
  }
}

function getOrCreateSharedAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioCtx();
    }
    if (sharedAudioContext.state === 'suspended') {
      sharedAudioContext.resume().catch(() => {});
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function unlockAudioPlayback(): void {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getOrCreateSharedAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      if (!audioUnlocked) {
        try {
          const primer = new SpeechSynthesisUtterance(' ');
          primer.volume = 0;
          primer.rate = 2;
          window.speechSynthesis.speak(primer);
        } catch {}
      }
    }
    audioUnlocked = true;
  } catch {
    // ignore
  }
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const win = window as any;
  return !!(win.SpeechRecognition || win.webkitSpeechRecognition);
}

/**
 * Starts continuous Speech Recognition that emits ONLY finalized sentences
 * (or flushes pending interim speech after ~1.1s pause) and automatically restarts
 * if the browser ends recognition mid-session.
 */
export function startSpeechRecognition(
  lang: LanguageCode,
  onFinalResult: (text: string) => void,
  onError?: (error: string) => void,
  onEnd?: () => void
): boolean {
  if (!isSpeechRecognitionSupported()) {
    if (onError) onError('SpeechRecognitionNotSupported');
    return false;
  }

  stopSpeechRecognition();
  shouldKeepListening = true;
  const sessionId = ++activeRecognitionSessionId;
  let lastEmitted = '';

  const flushSafe = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || clean === lastEmitted) return;
    lastEmitted = clean;
    pendingInterimText = '';
    if (interimFlushTimer) {
      clearTimeout(interimFlushTimer);
      interimFlushTimer = null;
    }
    onFinalResult(clean);
    setTimeout(() => {
      if (lastEmitted === clean) lastEmitted = '';
    }, 2500);
  };

  const launchInstance = () => {
    if (!shouldKeepListening || sessionId !== activeRecognitionSessionId) return;

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const win = window as any;
      const SpeechRecognitionClass = win.SpeechRecognition || win.webkitSpeechRecognition;
      const rec = new SpeechRecognitionClass();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = BCP47_MAP[lang] || 'en-US';
      recognition = rec;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onresult = (event: any) => {
        if (sessionId !== activeRecognitionSessionId) return;
        if (isDubbingPlaybackActive || Date.now() < dubbingCooldownUntil) return;
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const transcriptPiece = event.results[i]?.[0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += ' ' + transcriptPiece;
          } else {
            interimTranscript += ' ' + transcriptPiece;
          }
        }

        const cleanFinal = finalTranscript.trim();
        const cleanInterim = interimTranscript.trim();

        if (cleanFinal) {
          flushSafe(cleanFinal);
        } else if (cleanInterim) {
          pendingInterimText = cleanInterim;
          if (interimFlushTimer) clearTimeout(interimFlushTimer);
          interimFlushTimer = setTimeout(() => {
            if (shouldKeepListening && pendingInterimText && sessionId === activeRecognitionSessionId) {
              flushSafe(pendingInterimText);
            }
          }, 1150);
        }
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onerror = (event: any) => {
        const errCode = String(event?.error || 'speech-error');
        if (
          errCode === 'not-allowed' ||
          errCode === 'service-not-allowed' ||
          errCode === 'language-not-supported' ||
          errCode === 'audio-capture' ||
          errCode === 'aborted'
        ) {
          shouldKeepListening = false;
        }
        if (onError) onError(errCode);
      };

      rec.onend = () => {
        if (pendingInterimText && sessionId === activeRecognitionSessionId) {
          flushSafe(pendingInterimText);
        }
        if (shouldKeepListening && sessionId === activeRecognitionSessionId) {
          setTimeout(() => {
            if (shouldKeepListening && sessionId === activeRecognitionSessionId) {
              launchInstance();
            }
          }, 260);
        } else if (onEnd) {
          onEnd();
        }
      };

      rec.start();
    } catch (err) {
      shouldKeepListening = false;
      if (onError) onError(String(err));
    }
  };

  launchInstance();
  return true;
}

export function stopSpeechRecognition(): void {
  shouldKeepListening = false;
  activeRecognitionSessionId++;
  if (interimFlushTimer) {
    clearTimeout(interimFlushTimer);
    interimFlushTimer = null;
  }
  pendingInterimText = '';
  if (recognition) {
    try {
      recognition.onend = null;
      recognition.stop();
    } catch {
      // ignore
    }
    recognition = null;
  }
}

function downsampleFloatTo16kInt16(float32Input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate <= targetRate) {
    const out = new Int16Array(float32Input.length);
    for (let i = 0; i < float32Input.length; i++) {
      const s = Math.max(-1, Math.min(1, float32Input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetRate;
  const newLength = Math.floor(float32Input.length / ratio);
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < float32Input.length; i++) {
      accum += float32Input[i];
      count++;
    }
    const avg = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

function encodeInt16ToWavBase64(samples: Int16Array, sampleRate = 16000): string {
  const byteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, byteLength, true);

  const outBytes = new Uint8Array(buffer);
  outBytes.set(new Uint8Array(samples.buffer, samples.byteOffset, byteLength), 44);

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < outBytes.length; i += chunkSize) {
    binary += String.fromCharCode(...outBytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Reliable 16kHz RIFF WAV Voice-Activity-Gated (VAD) live transcription & translation.
 * Works identically on iOS Safari, Android Chrome, and Desktop even when WebRTC holds the mic,
 * and avoids sending silent noise frames to Gemini.
 */
export function startAudioChunkTranscription(
  stream: MediaStream,
  sourceLang: LanguageCode,
  onTranscript: (text: string, preTranslated?: Partial<Record<LanguageCode, string>>) => void,
  onError?: (err: string) => void,
  targetLangs?: LanguageCode[]
): boolean {
  stopAudioChunkTranscription();
  if (typeof window === 'undefined' || !stream) {
    onError?.('Stream unavailable');
    return false;
  }

  const audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
  if (audioTracks.length === 0) {
    onError?.('No live audio track');
    return false;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) {
      onError?.('AudioContext unavailable');
      return false;
    }

    vadActive = true;
    const audioOnlyStream = new MediaStream([audioTracks[0]]);
    vadCtx = new AudioCtx();
    vadSource = vadCtx.createMediaStreamSource(audioOnlyStream);
    vadProcessor = vadCtx.createScriptProcessor(2048, 1, 1);
    vadSilentGain = vadCtx.createGain();
    vadSilentGain.gain.value = 0;

    const PRE_ROLL_MAX = 4800; // 300ms @ 16kHz
    const MIN_SPEECH_SAMPLES = 7200; // 450ms minimum clip
    const MAX_SPEECH_SAMPLES = 56000; // 3.5s max phrase before forced flush
    const SILENCE_FLUSH_SAMPLES = 7200; // 450ms pause triggers fast sentence completion

    let preRoll: number[] = [];
    let speechBuffer: number[] = [];
    let inSpeech = false;
    let silenceCount = 0;
    let peakAmp = 0;
    let inFlightCount = 0;

    const flushSpeechSegment = () => {
      if (speechBuffer.length < MIN_SPEECH_SAMPLES || peakAmp < 650 || inFlightCount >= 4) {
        speechBuffer = [];
        inSpeech = false;
        silenceCount = 0;
        peakAmp = 0;
        return;
      }

      const pcm = new Int16Array(speechBuffer);
      speechBuffer = [];
      inSpeech = false;
      silenceCount = 0;
      peakAmp = 0;

      const wavBase64 = encodeInt16ToWavBase64(pcm, 16000);
      inFlightCount++;
      void transcribeAudioWithGemini(wavBase64, 'audio/wav', sourceLang, targetLangs)
        .then(({ transcript, translations }) => {
          if (vadActive && transcript && transcript.trim().length > 1) {
            onTranscript(transcript.trim(), translations);
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlightCount = Math.max(0, inFlightCount - 1);
        });
    };

    vadProcessor.onaudioprocess = (ev) => {
      if (!vadActive) return;
      if (vadCtx && vadCtx.state === 'suspended') {
        vadCtx.resume().catch(() => {});
      }

      if (isDubbingPlaybackActive || Date.now() < dubbingCooldownUntil) {
        speechBuffer = [];
        preRoll = [];
        inSpeech = false;
        silenceCount = 0;
        peakAmp = 0;
        return;
      }

      const track = audioTracks[0];
      if (!track || track.readyState !== 'live' || !track.enabled) {
        if (inSpeech && speechBuffer.length >= MIN_SPEECH_SAMPLES) {
          flushSpeechSegment();
        } else {
          speechBuffer = [];
          inSpeech = false;
          silenceCount = 0;
          peakAmp = 0;
        }
        return;
      }

      const input = ev.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) {
        sumSq += input[i] * input[i];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, input.length));
      const pcmChunk = downsampleFloatTo16kInt16(input, vadCtx?.sampleRate || 48000);

      let chunkPeak = 0;
      for (let i = 0; i < pcmChunk.length; i += 2) {
        const abs = Math.abs(pcmChunk[i]);
        if (abs > chunkPeak) chunkPeak = abs;
      }

      const hasVoiceEnergy = rms > 0.0085 || chunkPeak > 750;

      if (hasVoiceEnergy) {
        if (!inSpeech) {
          inSpeech = true;
          speechBuffer = preRoll.slice();
          peakAmp = chunkPeak;
        }
        silenceCount = 0;
        if (chunkPeak > peakAmp) peakAmp = chunkPeak;
        for (let i = 0; i < pcmChunk.length; i++) {
          speechBuffer.push(pcmChunk[i]);
        }
        if (speechBuffer.length >= MAX_SPEECH_SAMPLES) {
          flushSpeechSegment();
        }
      } else if (inSpeech) {
        for (let i = 0; i < pcmChunk.length; i++) {
          speechBuffer.push(pcmChunk[i]);
        }
        silenceCount += pcmChunk.length;
        if (silenceCount >= SILENCE_FLUSH_SAMPLES || speechBuffer.length >= MAX_SPEECH_SAMPLES) {
          flushSpeechSegment();
        }
      } else {
        for (let i = 0; i < pcmChunk.length; i++) {
          preRoll.push(pcmChunk[i]);
        }
        if (preRoll.length > PRE_ROLL_MAX) {
          preRoll = preRoll.slice(preRoll.length - PRE_ROLL_MAX);
        }
      }
    };

    vadSource.connect(vadProcessor);
    vadProcessor.connect(vadSilentGain);
    vadSilentGain.connect(vadCtx.destination);
    return true;
  } catch (err) {
    onError?.(String(err));
    stopAudioChunkTranscription();
    return false;
  }
}

export function stopAudioChunkTranscription(): void {
  vadActive = false;
  try {
    vadProcessor?.disconnect();
    vadSource?.disconnect();
    vadSilentGain?.disconnect();
    if (vadCtx && vadCtx.state !== 'closed') {
      vadCtx.close().catch(() => {});
    }
  } catch {
    // ignore
  }
  vadProcessor = null;
  vadSource = null;
  vadSilentGain = null;
  vadCtx = null;
}

async function playBase64Audio(audioBase64: string, mimeType: string): Promise<boolean> {
  try {
    const binaryStr = atob(audioBase64);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    // Primary: Decode & play through the already-unlocked WebAudio AudioContext
    // (Bypasses async HTMLAudioElement.play() autoplay blocks on Android Chrome & iOS Safari)
    const ctx = getOrCreateSharedAudioCtx();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state === 'running') {
        try {
          const decodedBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
          return await new Promise<boolean>((resolve) => {
            let done = false;
            const src = ctx.createBufferSource();
            src.buffer = decodedBuffer;
            src.connect(ctx.destination);

            const finish = (ok: boolean) => {
              if (done) return;
              done = true;
              if (currentDubStopFn === stopSrc) currentDubStopFn = null;
              resolve(ok);
            };
            const stopSrc = () => {
              try {
                src.stop();
                src.disconnect();
              } catch {}
              finish(true);
            };

            currentDubStopFn = stopSrc;
            src.onended = () => finish(true);
            src.start(0);
            setTimeout(() => finish(true), Math.ceil(decodedBuffer.duration * 1000) + 1200);
          });
        } catch {
          // Fallback to HTMLAudioElement below if decodeAudioData cannot parse mime
        }
      }
    }

    // Secondary Fallback: HTMLAudioElement Blob playback
    return await new Promise<boolean>((resolve) => {
      const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentDubAudio = audio;
      audio.volume = 1.0;

      const finish = (ok: boolean) => {
        if (currentDubAudio === audio) currentDubAudio = null;
        URL.revokeObjectURL(url);
        resolve(ok);
      };

      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      audio.play().catch(() => finish(false));
    });
  } catch {
    return false;
  }
}

const BROWSER_NATIVE_TTS_LANGS = new Set<LanguageCode>(['en', 'ar', 'fr', 'es', 'zh', 'de']);

async function speakWithBrowserTTS(text: string, lang: LanguageCode): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    return false;
  }

  try {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }

    const targetBcp = BCP47_MAP[lang] || 'en-US';
    let voices = window.speechSynthesis.getVoices();
    if (voices.length === 0 && typeof window.speechSynthesis.addEventListener === 'function') {
      await new Promise<void>((resolveVoices) => {
        let settled = false;
        const onChanged = () => {
          if (settled) return;
          settled = true;
          window.speechSynthesis.removeEventListener('voiceschanged', onChanged);
          resolveVoices();
        };
        window.speechSynthesis.addEventListener('voiceschanged', onChanged);
        setTimeout(onChanged, 250);
      });
      voices = window.speechSynthesis.getVoices();
    }

    const shortCode = targetBcp.substring(0, 2).toLowerCase();
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === targetBcp.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(shortCode));

    // If the device OS/browser has 0 voices loaded or lacks this language voice, fall back to Gemini TTS audio
    if (voices.length === 0 || !matchedVoice) {
      return false;
    }

    return await new Promise<boolean>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = targetBcp;
      utterance.rate = 1.04;
      utterance.pitch = 1.0;
      utterance.voice = matchedVoice;

      let done = false;
      let started = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok);
      };

      utterance.onstart = () => {
        started = true;
      };
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      setTimeout(() => finish(started), Math.min(14000, Math.max(3000, text.length * 110)));

      window.speechSynthesis.speak(utterance);
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    });
  } catch {
    return false;
  }
}

async function processDubQueue(): Promise<void> {
  if (isPlayingDubQueue) return;
  isPlayingDubQueue = true;

  if (dubQueue.length > 0) {
    dispatchDubbingState(true);
  }

  while (dubQueue.length > 0) {
    const item = dubQueue.shift()!;
    try {
      if (!audioUnlocked) unlockAudioPlayback();

      const useNativeFirst = BROWSER_NATIVE_TTS_LANGS.has(item.lang);
      let played = false;

      if (useNativeFirst) {
        // Instant 0ms local playback for languages with strong OS voice support
        played = await speakWithBrowserTTS(item.text, item.lang);
        if (!played) {
          const ttsResult = await synthesizeSpeechWithGemini(item.text, item.lang);
          if (ttsResult?.audioBase64) {
            played = await playBase64Audio(ttsResult.audioBase64, ttsResult.mimeType);
          }
        }
      } else {
        // Server-side Gemini TTS (gemini-3.8-flash-lite-tts) for Amharic, Afaan Oromoo, Tigrinya
        const ttsResult = await synthesizeSpeechWithGemini(item.text, item.lang);
        if (ttsResult?.audioBase64) {
          played = await playBase64Audio(ttsResult.audioBase64, ttsResult.mimeType);
        }
        if (!played) {
          await speakWithBrowserTTS(item.text, item.lang);
        }
      }
    } catch {
      await speakWithBrowserTTS(item.text, item.lang);
    } finally {
      item.resolve();
    }
  }

  dispatchDubbingState(false);
  isPlayingDubQueue = false;
}

/**
 * Queues translated speech so incoming messages play aloud sequentially without overlapping
 * and temporarily ducks remote peer raw audio during dubbing.
 */
export function speakTranslationQueued(text: string, lang: LanguageCode): Promise<void> {
  if (!text || !text.trim()) return Promise.resolve();
  return new Promise((resolve) => {
    if (dubQueue.length >= 6) {
      const dropped = dubQueue.shift();
      dropped?.resolve();
    }
    dubQueue.push({ text: text.trim(), lang, resolve });
    processDubQueue();
  });
}

export function clearDubbingQueue(): void {
  while (dubQueue.length > 0) {
    const item = dubQueue.shift();
    item?.resolve();
  }
  if (currentDubStopFn) {
    currentDubStopFn();
    currentDubStopFn = null;
  }
  if (currentDubAudio) {
    try {
      currentDubAudio.pause();
    } catch {
      // ignore
    }
    currentDubAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  dispatchDubbingState(false);
}

/**
 * Text to speech synthesizer for manual button clicks (uses server Gemini TTS + browser fallback)
 */
export function speakText(text: string, lang: LanguageCode): void {
  if (!text || text.trim() === '') return;
  unlockAudioPlayback();
  void speakTranslationQueued(text, lang);
}

/**
 * Synchronized Voice Announcement when user changes language
 */
export function announceLanguageSwitch(lang: LanguageCode | string): void {
  const announcements: Record<string, string> = {
    am: 'ቋንቋ ወደ አማርኛ ተቀይሯል። ወደ Oneworld እንኳን ደህና መጡ!',
    om: 'Afaan Oromoo filatameera. Baga gara Oneworld dhuftan!',
    ti: 'ቋንቋ ናብ ትግርኛ ተቐይሩ ኣሎ። ናብ Oneworld እንቋዕ ብደሓን መጻእኹም!',
    en: 'Language switched to English. Welcome to Oneworld!',
    fr: 'Langue changée en français. Bienvenue sur Oneworld !',
    zh: '语言已切换为中文。欢迎来到 Oneworld！',
    ar: 'تم تغيير اللغة إلى العربية. مرحباً بكم في Oneworld!',
    es: 'Idioma cambiado a español. ¡Bienvenido a Oneworld!',
    de: 'Sprache auf Deutsch umgestellt. Willkommen bei Oneworld!'
  };

  const text = announcements[lang] || announcements.am;
  unlockAudioPlayback();
  void speakTranslationQueued(text, lang as LanguageCode);
}
