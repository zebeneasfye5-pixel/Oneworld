import React, { useState, useEffect, lazy, Suspense } from 'react';
import { 
  Room, 
  RoomOccupant, 
  LiveSpeechMessage, 
  VirtualGift,
  LanguageCode
} from './types';
import { 
  INITIAL_ROOMS 
} from './data/initialData';
import { AppLanguage, TRANSLATIONS } from './i18n/translations';
import { Header } from './components/Header';
import { Navigation, MainNavigationTarget } from './components/Navigation';
import { MasterDrawer, HouseId } from './components/MasterDrawer';
import type { UserProfile } from './components/AuthModal';
import type { HouseMemberRecord } from './components/HouseStageMedia';
import {
  announceLanguageSwitch,
  unlockAudioPlayback,
  speakTranslationQueued,
  clearDubbingQueue,
  startSpeechRecognition,
  stopSpeechRecognition,
  startAudioChunkTranscription,
  stopAudioChunkTranscription,
  isSpeechRecognitionSupported
} from './services/speechService';
import { resumeRelayPlaybackAudio, setRelaySuppressedPeers } from './services/serverAudioRelay';
import {
  translateBatchWithGemini,
  translateTextWithGemini
} from './services/geminiService';
import { ENV_CONFIG, getApiUrl } from './config/env';
import { useScreenWakeLock } from './services/wakeLock';
import {
  loadSyncAuth,
  savePersistentAuth,
  restorePersistentAuthAsync,
  clearPersistentAuth,
  getStoredSessionToken
} from './services/authStorage';

// Lazy-loaded on-demand views & modals for ultra-fast initial page speed
const HouseStageMedia = lazy(() => import('./components/HouseStageMedia').then((m) => ({ default: m.HouseStageMedia })));
const BuilderVaultModal = lazy(() => import('./components/BuilderVaultModal').then((m) => ({ default: m.BuilderVaultModal })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const FoundingCharterModal = lazy(() => import('./components/FoundingCharterModal').then((m) => ({ default: m.FoundingCharterModal })));
const HouseSelectorModal = lazy(() => import('./components/HouseSelectorModal').then((m) => ({ default: m.HouseSelectorModal })));
const RevenueFormulaModal = lazy(() => import('./components/RevenueFormulaModal').then((m) => ({ default: m.RevenueFormulaModal })));
const AdminAuditDashboard = lazy(() => import('./admin/AdminAuditDashboard').then((m) => ({ default: m.AdminAuditDashboard })));
const InviteAndShareModal = lazy(() => import('./components/InviteAndShareModal').then((m) => ({ default: m.InviteAndShareModal })));

// Primary Foreground Live Social Agora: House 1 (Rendered eagerly)
import { RoomStage } from './components/RoomStage';
import { useRealtimeRoom } from './services/realtimeMesh';

// Performance Architecture: React.lazy() for all 15 hidden specialized houses (h2-h16)
const HouseFamilyKinship = lazy(() => import('./components/houses/HouseFamilyKinship').then((m) => ({ default: m.HouseFamilyKinship })));
const HouseLeadership = lazy(() => import('./components/houses/HouseLeadership').then((m) => ({ default: m.HouseLeadership })));
const HouseConfidentialCourtship = lazy(() => import('./components/houses/HouseConfidentialCourtship').then((m) => ({ default: m.HouseConfidentialCourtship })));
const HouseVirtualWedding = lazy(() => import('./components/houses/HouseVirtualWedding').then((m) => ({ default: m.HouseVirtualWedding })));
const HouseFaith = lazy(() => import('./components/houses/HouseFaith').then((m) => ({ default: m.HouseFaith })));
const HouseSecurityChamber = lazy(() => import('./components/houses/HouseSecurityChamber').then((m) => ({ default: m.HouseSecurityChamber })));
const TalentShow = lazy(() => import('./components/TalentShow').then((m) => ({ default: m.TalentShow })));
const HouseMarketplaceExpo = lazy(() => import('./components/houses/HouseMarketplaceExpo').then((m) => ({ default: m.HouseMarketplaceExpo })));
const AIAcademy = lazy(() => import('./components/AIAcademy').then((m) => ({ default: m.AIAcademy })));
const HouseInstitutionalTraining = lazy(() => import('./components/houses/HouseInstitutionalTraining').then((m) => ({ default: m.HouseInstitutionalTraining })));
const HousePsychologyCounseling = lazy(() => import('./components/houses/HousePsychologyCounseling').then((m) => ({ default: m.HousePsychologyCounseling })));
const HouseBrokerageMatching = lazy(() => import('./components/houses/HouseBrokerageMatching').then((m) => ({ default: m.HouseBrokerageMatching })));
const HouseJudicialTribunal = lazy(() => import('./components/houses/HouseJudicialTribunal').then((m) => ({ default: m.HouseJudicialTribunal })));
const HouseUtilityPayments = lazy(() => import('./components/houses/HouseUtilityPayments').then((m) => ({ default: m.HouseUtilityPayments })));
const HouseTourismHeritage = lazy(() => import('./components/houses/HouseTourismHeritage').then((m) => ({ default: m.HouseTourismHeritage })));

// Auxiliary views lazy-loaded on demand
const GamesArena = lazy(() => import('./components/GamesArena').then((m) => ({ default: m.GamesArena })));
const EqubAndLottery = lazy(() => import('./components/EqubAndLottery').then((m) => ({ default: m.EqubAndLottery })));
const BankingWallet = lazy(() => import('./components/BankingWallet').then((m) => ({ default: m.BankingWallet })));

const safeConfetti = (opts?: any) => {
  import('canvas-confetti')
    .then((m) => m.default?.(opts))
    .catch(() => {
      // safe fallback on constrained mobile devices
    });
};

const getHouseMeta = (houseKey: string, lang: AppLanguage) => {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.am;
  const house = (dict.houses as any)[houseKey];
  if (house) {
    return {
      title: house.title,
      desc: house.desc,
      roles: house.roles || ['Member', 'Leader']
    };
  }
  return {
    title: `House ${houseKey}`,
    desc: '',
    roles: ['Member']
  };
};

export default function App() {
  const [currentLang, setCurrentLang] = useState<AppLanguage>('am');
  const [activeTarget, setActiveTarget] = useState<MainNavigationTarget>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const houseParam = params.get('house');
        if (houseParam && /^h(?:[1-9]|1[0-6])$/.test(houseParam)) {
          return houseParam as MainNavigationTarget;
        }
      }
    } catch {}
    return 'h1';
  });
  const houseMeta = (id: string) => getHouseMeta(id, currentLang);

  // Modals state
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isBuilderVaultOpen, setIsBuilderVaultOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isCharterOpen, setIsCharterOpen] = useState(false);
  const [isHouseHubOpen, setIsHouseHubOpen] = useState(false);
  const [isRevenueFormulaOpen, setIsRevenueFormulaOpen] = useState(false);
  const [isAdminAuditOpen, setIsAdminAuditOpen] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);

  // PWA Install State
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(true);

  // House Memberships Registry (Ensures each house requires distinct registration)
  const [houseMemberships, setHouseMemberships] = useState<Record<string, HouseMemberRecord>>(() => {
    try {
      const saved = localStorage.getItem('oneworld_house_memberships');
      if (saved) return JSON.parse(saved);
    } catch {
      // safe fallback
    }
    return {};
  });

  const handleRegisterHouseMember = (record: HouseMemberRecord) => {
    setHouseMemberships((prev) => {
      const updated = { ...prev, [record.houseId]: record };
      try {
        localStorage.setItem('oneworld_house_memberships', JSON.stringify(updated));
      } catch {
        // safe fallback
      }
      return updated;
    });
    fetch(getApiUrl(`/api/houses/${encodeURIComponent(record.houseId)}/register`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record)
    }).catch(() => {});
  };

  // Listen for beforeinstallprompt
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
      setIsInstallable(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  // 100% Offline Autonomy & Network State Synchronization
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      showToast('🟢 ኢንተርኔት ተመልሷል - መስመር ላይ ነዎት (Online)');
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('⚡ ኢንተርኔት የለም - ሙሉ በሙሉ ከመስመር ውጭ (100% Offline Mode) በመስራት ላይ ነዎት');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) {
      showToast('መተግበሪያውን ወደ ስልክዎ ለመጫን በብራውዘርዎ የ"Add to Home Screen" አማራጭ ይጠቀሙ።');
      return;
    }
    try {
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstallable(false);
        setDeferredInstallPrompt(null);
        safeConfetti({ particleCount: 70, spread: 70, origin: { y: 0.6 } });
        showToast('Oneworld በስልክዎ ላይ በተሳካ ሁኔታ ተጭኗል!');
      }
    } catch (err) {
      console.warn(err);
    }
  };

  // Prevent mobile phone screen from dimming or sleeping while Oneworld is open
  useScreenWakeLock(true);

  // Persistent Authenticated Session: never re-asks password unless user explicitly logs out
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => loadSyncAuth());
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(() => !loadSyncAuth());

  useEffect(() => {
    if (currentUser) {
      setIsRestoringSession(false);
      return;
    }
    let cancelled = false;
    restorePersistentAuthAsync()
      .then((restored) => {
        if (!cancelled && restored) {
          setCurrentUser(restored);
        }
      })
      .finally(() => {
        if (!cancelled) setIsRestoringSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Financial Balances with 100% Offline LocalStorage Persistence (Zero fake pre-loaded numbers)
  const [balanceETB, setBalanceETB] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('oneworld_balance_etb');
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });
  const [balanceUSD, setBalanceUSD] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('oneworld_balance_usd');
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });
  const [royaltyPoints, setRoyaltyPoints] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('oneworld_royalty_points');
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });
  const [builderReserveETB, setBuilderReserveETB] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('oneworld_builder_reserve');
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });

  // Save balances automatically to localStorage cache
  useEffect(() => {
    try {
      localStorage.setItem('oneworld_balance_etb', balanceETB.toString());
      localStorage.setItem('oneworld_balance_usd', balanceUSD.toString());
      localStorage.setItem('oneworld_royalty_points', royaltyPoints.toString());
      localStorage.setItem('oneworld_builder_reserve', builderReserveETB.toString());
    } catch {}
  }, [balanceETB, balanceUSD, royaltyPoints, builderReserveETB]);

  const applyServerWallet = React.useCallback(
    (wallet?: {
      balanceETB?: number;
      balanceUSD?: number;
      royaltyPoints?: number;
      builderReserveETB?: number;
    }) => {
      if (!wallet) return;
      if (typeof wallet.balanceETB === 'number') setBalanceETB(wallet.balanceETB);
      if (typeof wallet.balanceUSD === 'number') setBalanceUSD(wallet.balanceUSD);
      if (typeof wallet.royaltyPoints === 'number') setRoyaltyPoints(wallet.royaltyPoints);
      if (typeof wallet.builderReserveETB === 'number') setBuilderReserveETB(wallet.builderReserveETB);
    },
    []
  );

  const syncWalletFromServer = React.useCallback(async (explicitToken?: string) => {
    const token = explicitToken || getStoredSessionToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      const res = await fetch(getApiUrl('/api/wallet'), {
        credentials: 'include',
        headers
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.wallet) {
          applyServerWallet(data.wallet);
        }
      }
    } catch {
      // Offline cache remains intact
    }
  }, [applyServerWallet]);

  useEffect(() => {
    if (!currentUser || currentUser.isGuest) return;
    void syncWalletFromServer();
  }, [currentUser?.idNumber, syncWalletFromServer]);

  // Virtual Rooms & Live Messages State (Zero fake messages)
  const [rooms, setRooms] = useState<Room[]>(INITIAL_ROOMS);
  const [currentRoom, setCurrentRoom] = useState<Room>(INITIAL_ROOMS[0]);
  const [messages, setMessages] = useState<LiveSpeechMessage[]>([]);

  // Live Cross-Language Voice Dubbing state (ON by default so listeners hear translations instantly)
  const [autoDubEnabled, setAutoDubEnabled] = useState<boolean>(true);
  const currentLangRef = React.useRef<AppLanguage>(currentLang);
  const autoDubRef = React.useRef<boolean>(autoDubEnabled);
  const currentUserRef = React.useRef<UserProfile | null>(currentUser);
  const messagesRef = React.useRef<LiveSpeechMessage[]>(messages);
  const spokenMessageKeysRef = React.useRef<Set<string>>(new Set());
  const pendingListenerTranslationTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastSpokenUtteranceRef = React.useRef<{ text: string; ts: number }>({ text: '', ts: 0 });
  const selfPeerIdRef = React.useRef<string>('');

  useEffect(() => {
    currentLangRef.current = currentLang;
  }, [currentLang]);
  useEffect(() => {
    autoDubRef.current = autoDubEnabled;
  }, [autoDubEnabled]);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Keep mobile browser AudioContext & SpeechSynthesis unlocked across user taps
  useEffect(() => {
    const handleUnlock = () => {
      unlockAudioPlayback();
      resumeRelayPlaybackAudio();
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('touchstart', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('touchstart', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  // Fetch server-persisted custom rooms on startup & honor ?room= deep-link parameter
  useEffect(() => {
    let deepLinkRoomId: string | null = null;
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        deepLinkRoomId = params.get('room');
        const refParam = params.get('ref');
        if (refParam) {
          localStorage.setItem('oneworld_invited_by', refParam);
        }
      }
    } catch {}

    if (deepLinkRoomId) {
      const initialMatch = INITIAL_ROOMS.find((r) => r.id === deepLinkRoomId);
      if (initialMatch) setCurrentRoom(initialMatch);
    }

    fetch(getApiUrl('/api/rooms'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.rooms && Array.isArray(data.rooms) && data.rooms.length > 0) {
          setRooms((prev) => {
            const seen = new Set(prev.map((r) => r.id));
            const newRooms = data.rooms.filter((r: Room) => r?.id && !seen.has(r.id));
            return newRooms.length > 0 ? [...newRooms, ...prev] : prev;
          });
          if (deepLinkRoomId) {
            const serverMatch = data.rooms.find((r: Room) => r?.id === deepLinkRoomId);
            if (serverMatch) setCurrentRoom(serverMatch);
          }
        }
      })
      .catch(() => {});
  }, []);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const syncWalletTransaction = React.useCallback(
    async (
      payload: {
        type: 'deposit' | 'withdraw' | 'deduct' | 'gift' | 'credit_split' | 'add_royalty' | 'convert_royalties';
        amount?: number;
        points?: number;
        source: string;
        gateway?: string;
      },
      onRejected?: (errMsg: string) => void
    ) => {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      try {
        const res = await fetch(getApiUrl('/api/wallet/transaction'), {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.wallet) {
          applyServerWallet(data.wallet);
        } else if (res.status === 400 || res.status === 409) {
          void syncWalletFromServer();
          onRejected?.(data?.error || '⚠️ የሂሳብ ግብይቱ በሰርቨር አልተፈቀደም።');
        }
      } catch {
        // Offline resilience
      }
    },
    [applyServerWallet, syncWalletFromServer]
  );

  const activeRealtimeRoomId =
    activeTarget === 'h1'
      ? currentRoom?.id && currentRoom.id !== 'room-1'
        ? currentRoom.id
        : 'h1'
      : activeTarget.startsWith('h')
      ? activeTarget
      : 'h1';

  // Helper: Resolve & speak incoming foreign-language message aloud for the listener
  const handleIncomingTranslationPlayback = React.useCallback((msg: LiveSpeechMessage) => {
    const listenerLang = currentLangRef.current as LanguageCode;
    const selfId = currentUserRef.current?.idNumber;
    const myPeerId = selfPeerIdRef.current;
    const isSelfSender = Boolean(
      (msg.senderPeerId && myPeerId && msg.senderPeerId === myPeerId) ||
      (!msg.senderPeerId && msg.senderId && selfId && msg.senderId === selfId && msg.sourceLang === listenerLang)
    );
    if (isSelfSender) return;
    if (msg.sourceLang === listenerLang) return;

    const spokenKey = `${msg.id}:${listenerLang}`;
    const existingTranslation = msg.translations?.[listenerLang];

    if (existingTranslation && existingTranslation.trim()) {
      const pendingTimer = pendingListenerTranslationTimersRef.current.get(msg.id);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingListenerTranslationTimersRef.current.delete(msg.id);
      }
      if (autoDubRef.current && !spokenMessageKeysRef.current.has(spokenKey)) {
        spokenMessageKeysRef.current.add(spokenKey);
        void speakTranslationQueued(existingTranslation, listenerLang);
      }
      return;
    }

    // If batch translation from sender hasn't arrived within 420ms, listener translates directly
    if (!pendingListenerTranslationTimersRef.current.has(msg.id)) {
      const timer = setTimeout(async () => {
        pendingListenerTranslationTimersRef.current.delete(msg.id);
        const latestMsg = messagesRef.current.find((m) => m.id === msg.id) || msg;
        const targetLang = currentLangRef.current as LanguageCode;
        if (latestMsg.sourceLang === targetLang) return;

        let resolved = latestMsg.translations?.[targetLang];
        if (!resolved) {
          resolved = (await translateTextWithGemini(latestMsg.originalText, latestMsg.sourceLang, targetLang)) || undefined;
          if (resolved) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msg.id
                  ? { ...m, translationError: undefined, translations: { ...m.translations, [targetLang]: resolved } }
                  : m
              )
            );
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msg.id
                  ? { ...m, translationError: 'Translation unavailable' }
                  : m
              )
            );
          }
        }

        const keyAfter = `${msg.id}:${targetLang}`;
        if (resolved && autoDubRef.current && !spokenMessageKeysRef.current.has(keyAfter)) {
          spokenMessageKeysRef.current.add(keyAfter);
          void speakTranslationQueued(resolved, targetLang);
        }
      }, 420);
      pendingListenerTranslationTimersRef.current.set(msg.id, timer);
    }
  }, []);

  // Live Multi-User WebRTC & WebSocket Mesh Connection
  const realtime = useRealtimeRoom({
    roomId: activeRealtimeRoomId,
    enabled: !!currentUser,
    currentUser: {
      id: currentUser?.idNumber || 'pending-auth',
      fullName: currentUser?.fullName || 'ተጠቃሚ',
      avatarUrl: currentUser?.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=160&q=80',
      roleTitle: currentUser?.roleTitle || 'የማህበረሰብ አባል',
      nationality: currentUser?.nationality || 'ኢትዮጵያ',
      preferredLang: currentLang
    },
    onMessageReceived: (msg) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      handleIncomingTranslationPlayback(msg);
    },
    onMessageUpdated: (messageId, translations) => {
      let updatedMsg: LiveSpeechMessage | null = null;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === messageId) {
            updatedMsg = {
              ...m,
              translationError: undefined,
              translations: { ...m.translations, ...translations }
            };
            return updatedMsg;
          }
          return m;
        })
      );
      if (updatedMsg) {
        handleIncomingTranslationPlayback(updatedMsg);
      } else {
        const listenerLang = currentLangRef.current as LanguageCode;
        const translatedVal = translations?.[listenerLang];
        const spokenKey = `${messageId}:${listenerLang}`;
        if (translatedVal && autoDubRef.current && !spokenMessageKeysRef.current.has(spokenKey)) {
          const pendingTimer = pendingListenerTranslationTimersRef.current.get(messageId);
          if (pendingTimer) {
            clearTimeout(pendingTimer);
            pendingListenerTranslationTimersRef.current.delete(messageId);
          }
          spokenMessageKeysRef.current.add(spokenKey);
          void speakTranslationQueued(translatedVal, listenerLang);
        }
      }
    },
    onRoomHistory: (_rid, historyMsgs) => {
      setMessages(historyMsgs || []);
    },
    onRoomCreated: (newRoom) => {
      setRooms((prev) => (prev.some((r) => r.id === newRoom.id) ? prev : [newRoom, ...prev]));
    },
    onGiftReceived: (gift, senderName) => {
      showToast(`🎁 ${gift.nameAm} ከ ${senderName} ተልኮልዎታል!`);
      safeConfetti({ particleCount: 60, spread: 70, origin: { y: 0.6 } });
    },
    onSeatDenied: (takenSeat, occupiedBy) => {
      showToast(`⚠️ ወንበር ${takenSeat} በ ${occupiedBy} ተይዟል! እባክዎ ሌላ ክፍት ወንበር ይምረጡ።`);
    }
  });

  selfPeerIdRef.current = realtime.selfPeerId;

  // Silence raw server-relayed PCM voice from speakers using another language when auto-dubbing is ON
  useEffect(() => {
    const suppressed = new Set<string>();
    if (autoDubEnabled) {
      for (const peer of realtime.remotePeers.values()) {
        if (peer.preferredLang && peer.preferredLang !== currentLang) {
          suppressed.add(peer.id);
        }
      }
    }
    setRelaySuppressedPeers(suppressed);
  }, [autoDubEnabled, currentLang, realtime.remotePeers]);

  // Synchronized Language Change (Switches UI text, WebRTC mesh preference & Voice Audio)
  const handleLanguageChange = (lang: AppLanguage) => {
    unlockAudioPlayback();
    setCurrentLang(lang);
    announceLanguageSwitch(lang);
    const langNames: Record<AppLanguage, string> = {
      am: 'አማርኛ (Amharic)',
      om: 'Afaan Oromoo',
      ti: 'ትግርኛ (Tigrinya)',
      en: 'English',
      fr: 'Français (French)',
      zh: '中文 (Chinese)',
      ar: 'العربية (Arabic)',
      de: 'Deutsch (German)'
    };
    showToast(`🌐 ቋንቋ / Language: ${langNames[lang] || lang}`);

    // Synchronize HTML dir attribute for RTL support (Arabic)
    if (typeof document !== 'undefined') {
      if (lang === 'ar') {
        document.documentElement.setAttribute('dir', 'rtl');
        document.documentElement.setAttribute('lang', 'ar');
      } else {
        document.documentElement.setAttribute('dir', 'ltr');
        document.documentElement.setAttribute('lang', lang);
      }
    }
  };

  const t = TRANSLATIONS[currentLang] || TRANSLATIONS.am;

  // House 1 & Unified Seat Actions
  const handleClaimSeat = (seatNumber: number) => {
    if (!currentUser) {
      setIsAuthOpen(true);
      showToast('እባክዎ ወንበር ከመያዝዎ በፊት መጀመሪያ ወደ መለያዎ ይግቡ ወይም ይመዝገቡ!');
      return;
    }
    const claimed = realtime.claimSeatRealtime(seatNumber);
    if (claimed) {
      showToast(`${t.chairs.seatPrefix}${seatNumber}: ${t.announcements.seatClaimed}`);
    }
  };

  const handleLeaveSeat = () => {
    realtime.leaveSeatRealtime();
    showToast(t.announcements.seatLeft);
  };

  const handleSendMessage = React.useCallback((msg: LiveSpeechMessage) => {
    const enrichedMsg: LiveSpeechMessage = msg.senderPeerId
      ? msg
      : { ...msg, senderPeerId: selfPeerIdRef.current };
    setMessages((prev) => (prev.some((m) => m.id === enrichedMsg.id) ? prev : [...prev, enrichedMsg]));
    realtime.sendRealtimeMessage(enrichedMsg);
  }, [realtime]);

  const handleTranslationComplete = React.useCallback((messageId: string, translations: Record<string, string>) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, translationError: undefined, translations: { ...m.translations, ...translations } }
          : m
      )
    );
    realtime.broadcastTranslationUpdate(messageId, translations);
  }, [realtime]);

  const handleRetryTranslation = React.useCallback(async (msg: LiveSpeechMessage) => {
    const targetLang = currentLangRef.current as LanguageCode;
    if (msg.sourceLang === targetLang) return;
    const translated = await translateTextWithGemini(msg.originalText, msg.sourceLang, targetLang);
    if (translated) {
      handleTranslationComplete(msg.id, { [targetLang]: translated });
      if (autoDubRef.current) {
        spokenMessageKeysRef.current.add(`${msg.id}:${targetLang}`);
        void speakTranslationQueued(translated, targetLang);
      }
    } else {
      showToast('⚠️ ትርጉሙን ከሰርቨር ማምጣት አልተቻለም። እባክዎ ቆይተው እንደገና ይሞክሩ።');
    }
  }, [handleTranslationComplete]);

  // Broadcast spoken sentence immediately + translate in ONE single Gemini batch call
  const handleBroadcastSpokenUtterance = React.useCallback((
    rawText: string,
    preTranslated?: Partial<Record<LanguageCode, string>>
  ) => {
    const cleanText = (rawText || '').trim();
    if (!cleanText || cleanText.length < 2) return;

    const now = Date.now();
    if (
      lastSpokenUtteranceRef.current.text === cleanText &&
      now - lastSpokenUtteranceRef.current.ts < 3000
    ) {
      return;
    }
    lastSpokenUtteranceRef.current = { text: cleanText, ts: now };

    const activeLang = currentLangRef.current as LanguageCode;
    const user = currentUserRef.current;
    const msgId = `voice-${now}-${Math.floor(Math.random() * 1000)}`;
    const initialTranslations: Partial<Record<LanguageCode, string>> = {
      ...(preTranslated || {}),
      [activeLang]: cleanText
    };

    const newMsg: LiveSpeechMessage = {
      id: msgId,
      senderId: user?.idNumber,
      senderPeerId: selfPeerIdRef.current,
      speakerName: user?.fullName || 'ተጠቃሚ',
      speakerAvatar: user?.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=160&q=80',
      sourceLang: activeLang,
      originalText: cleanText,
      translations: initialTranslations,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      seatNumber: realtime.seatNumber || 1
    };

    handleSendMessage(newMsg);
    setRoyaltyPoints((prev) => prev + 25);
    void syncWalletTransaction({
      type: 'add_royalty',
      points: 25,
      source: 'Live Speech Translation',
      gateway: 'Oneworld Royalty'
    });

    const targetLangs: LanguageCode[] = (
      ['am', 'en', 'om', 'ti', 'ar', 'fr', 'es', 'zh', 'de'] as LanguageCode[]
    ).filter((l) => l !== activeLang && !(preTranslated?.[l] && preTranslated[l]!.trim().length > 0) && !initialTranslations[l]);

    if (targetLangs.length === 0) {
      return;
    }

    (async () => {
      const { translations, error } = await translateBatchWithGemini(
        cleanText,
        activeLang,
        targetLangs
      );

      const updatedKeys = Object.keys(translations).filter((k) => k !== activeLang);
      if (updatedKeys.length > 0) {
        handleTranslationComplete(msgId, translations as Record<string, string>);
      } else if (error) {
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, translationError: error } : m))
        );
      }
    })();
  }, [handleSendMessage, handleTranslationComplete, realtime.seatNumber, syncWalletTransaction]);

  // Global Mic Speech Capture across ALL 16 Houses (Server Gemini VAD WAV + Web Speech API)
  useEffect(() => {
    const shouldCaptureSpeech =
      !realtime.isMicMuted && !!currentUser && activeTarget.startsWith('h');

    if (!shouldCaptureSpeech) {
      stopSpeechRecognition();
      stopAudioChunkTranscription();
      return;
    }

    const activePeerLangs = (
      ['am', 'en', 'om', 'ti', 'ar', 'fr', 'es', 'zh', 'de'] as LanguageCode[]
    ).filter((l) => l !== (currentLang as LanguageCode));

    let usingVadServerCapture = false;
    let gotBrowserSpeechResult = false;
    let silentWatchdog: ReturnType<typeof setTimeout> | null = null;

    const startVadServerCapture = () => {
      if (usingVadServerCapture || !realtime.localStream) return;
      usingVadServerCapture = true;
      stopSpeechRecognition();
      if (silentWatchdog) {
        clearTimeout(silentWatchdog);
        silentWatchdog = null;
      }
      startAudioChunkTranscription(
        realtime.localStream,
        currentLang as LanguageCode,
        (transcript, preTranslated) => handleBroadcastSpokenUtterance(transcript, preTranslated),
        () => {},
        activePeerLangs
      );
    };

    // Ethiopian languages (am, om, ti) fail/stall frequently on mobile browser SpeechRecognition while WebRTC holds the mic;
    // route directly through Gemini 16kHz VAD WAV transcription + translation on the server.
    const preferGeminiTranscription =
      currentLang === 'am' || currentLang === 'om' || currentLang === 'ti';

    if (!preferGeminiTranscription && isSpeechRecognitionSupported()) {
      const started = startSpeechRecognition(
        currentLang as LanguageCode,
        (finalText) => {
          gotBrowserSpeechResult = true;
          handleBroadcastSpokenUtterance(finalText);
        },
        (err) => {
          if (
            err === 'language-not-supported' ||
            err === 'service-not-allowed' ||
            err === 'SpeechRecognitionNotSupported' ||
            err === 'network' ||
            err === 'audio-capture' ||
            err === 'aborted'
          ) {
            startVadServerCapture();
          }
        }
      );
      if (!started) {
        startVadServerCapture();
      } else {
        // Safety watchdog: if Android/iOS browser SpeechRecognition locks silently for 4.5s, switch cleanly to Gemini VAD
        silentWatchdog = setTimeout(() => {
          if (!gotBrowserSpeechResult && !usingVadServerCapture) {
            startVadServerCapture();
          }
        }, 4500);
      }
    } else {
      startVadServerCapture();
    }

    return () => {
      if (silentWatchdog) clearTimeout(silentWatchdog);
      stopSpeechRecognition();
      stopAudioChunkTranscription();
    };
  }, [
    realtime.isMicMuted,
    realtime.localStream,
    currentUser,
    activeTarget,
    currentLang,
    handleBroadcastSpokenUtterance
  ]);

  const handleSendGift = (gift: VirtualGift, recipient: RoomOccupant) => {
    if (balanceETB < gift.priceETB) {
      showToast(`⚠️ ${t.announcements.insufficientFunds}`);
      return;
    }
    setBalanceETB((prev) => prev - gift.priceETB);
    const builderCut = Math.round(gift.priceETB * 0.10);
    setBuilderReserveETB((prev) => prev + builderCut);
    realtime.sendGiftRealtime(gift, recipient.id);
    void syncWalletTransaction(
      {
        type: 'gift',
        amount: gift.priceETB,
        source: `Virtual Gift -> ${recipient.name}`,
        gateway: 'Oneworld Gifts'
      },
      (err) => showToast(err)
    );
    showToast(`${gift.icon} ${gift.nameAm} -> ${recipient.name} (${t.announcements.giftSent})`);
    safeConfetti({ particleCount: 50, spread: 60, origin: { y: 0.6 } });
  };

  const handleCreatePersonalRoom = (newRoom: Room) => {
    setRooms((prev) => (prev.some((r) => r.id === newRoom.id) ? prev : [newRoom, ...prev]));
    setCurrentRoom(newRoom);
    realtime.claimSeatRealtime(1);
    fetch(getApiUrl('/api/rooms'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newRoom)
    }).catch(() => {});
    showToast(`"${newRoom.titleAm}" አዳራሽ ተከፍቷል!`);
  };

  // General Financial Handlers (Formula: 80% Member, 10% Bank, 10% Founder ዘበነ አስፍዬ)
  const handleDeposit = (amount: number, bankName: string) => {
    setBalanceETB((prev) => prev + amount);
    const devCut = Math.round(amount * 0.10);
    setBuilderReserveETB((prev) => prev + devCut);
    void syncWalletTransaction({
      type: 'deposit',
      amount,
      source: `Deposit via ${bankName}`,
      gateway: bankName
    });
    showToast(`የ${amount.toLocaleString()} ብር ገቢ በ${bankName} ተፈፅሟል!`);
  };

  const handleWithdraw = (amount: number, bankName: string): boolean => {
    if (balanceETB < amount) {
      showToast(`⚠️ ይቅርታ፣ በቂ ሂሳብ የለዎትም። የሂሳብዎ ቀሪ፡ ${balanceETB.toLocaleString()} ብር ነው`);
      return false;
    }
    setBalanceETB((prev) => prev - amount);
    const devCut = Math.round(amount * 0.10);
    setBuilderReserveETB((prev) => prev + devCut);
    void syncWalletTransaction(
      {
        type: 'withdraw',
        amount,
        source: `Withdraw to ${bankName}`,
        gateway: bankName
      },
      (err) => showToast(err)
    );
    showToast(`የ${amount.toLocaleString()} ብር ወጪ ወደ ${bankName} ተላልፏል!`);
    return true;
  };

  const handleDeductBalance = (amount: number, reason: string): boolean => {
    if (balanceETB < amount) {
      showToast('⚠️ ይቅርታ፣ በቂ ሂሳብ የለዎትም።');
      return false;
    }
    setBalanceETB((prev) => prev - amount);
    const devCut = Math.round(amount * 0.10);
    setBuilderReserveETB((prev) => prev + devCut);
    void syncWalletTransaction(
      {
        type: 'deduct',
        amount,
        source: reason,
        gateway: 'Oneworld Wallet'
      },
      (err) => showToast(err)
    );
    showToast(`${amount.toLocaleString()} ብር ተከፍሏል (${reason})`);
    return true;
  };

  const handleSaveProfile = (profile: UserProfile, sessionToken?: string) => {
    const wasEditing = !!(currentUser && !currentUser.isGuest && currentUser.idNumber === profile.idNumber);
    const updated = { ...profile, isGuest: false };
    setCurrentUser(updated);
    savePersistentAuth(updated, sessionToken);
    void syncWalletFromServer(sessionToken);
    showToast(
      wasEditing
        ? `✅ ፕሮፋይልዎ (${profile.fullName}) በተሳካ ሁኔታ ተስተካክሏል!`
        : `🎉 እንኳን ደህና መጡ ${profile.fullName}! መለያዎ ጸድቋል`
    );
  };

  const handleLogout = () => {
    clearPersistentAuth();
    setCurrentUser(null);
    setHouseMemberships({});
    setBalanceETB(0);
    setBalanceUSD(0);
    setRoyaltyPoints(0);
    setBuilderReserveETB(0);
    setIsAuthOpen(true);
    showToast('ከመለያዎ በተሳካ ሁኔታ ወጥተዋል (Logged Out)። በድጋሚ ለመግባት ፓስዋርድዎን ያስገቡ።');
  };

  const handleCreditBalance = (amount: number, reason: string) => {
    const memberShare = Math.round(amount * 0.80); // 80% to member
    const devCut = Math.round(amount * 0.10);      // 10% to builder ዘበነ አስፍዬ
    setBalanceETB((prev) => prev + memberShare);
    setBuilderReserveETB((prev) => prev + devCut);
    void syncWalletTransaction({
      type: 'credit_split',
      amount,
      source: reason,
      gateway: 'Oneworld Ledger'
    });
    showToast(`+${memberShare.toLocaleString()} ብር ገቢ ተደርጓል (የ80% አባል ድርሻ - ${reason})`);
  };

  const handleAddRoyalty = (points: number, reason: string) => {
    setRoyaltyPoints((prev) => prev + points);
    const bonusETB = Math.round(points * 0.80); // 80% to member
    setBalanceETB((prev) => prev + bonusETB);
    const devCut = Math.round(bonusETB * 0.10); // 10% to builder ዘበነ አስፍዬ
    setBuilderReserveETB((prev) => prev + devCut);
    void syncWalletTransaction({
      type: 'add_royalty',
      points,
      source: reason,
      gateway: 'Oneworld Royalty'
    });
    showToast(`+${points} የእንቅስቃሴ ነጥብና +${bonusETB} ብር ሮያሊቲ አግኝተዋል! (${reason})`);
  };

  const handleConvertRoyalties = (points: number) => {
    if (royaltyPoints < points) return;
    setRoyaltyPoints((prev) => prev - points);
    setBalanceETB((prev) => prev + points);
    void syncWalletTransaction(
      {
        type: 'convert_royalties',
        points,
        source: 'Royalty Conversion',
        gateway: 'Oneworld Royalty'
      },
      (err) => showToast(err)
    );
    showToast(`${points} የሮያሊቲ ነጥብ ወደ ${points} ብር ተቀይሯል!`);
    safeConfetti({ particleCount: 40, spread: 50, origin: { y: 0.6 } });
  };

  const handleDisburseToCBE = (amount: number, vaultToken?: string) => {
    setBuilderReserveETB(0);
    if (vaultToken) {
      fetch(getApiUrl('/api/wallet/disburse'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${vaultToken}`
        }
      }).catch(() => {});
    }
    showToast(`የ${amount.toLocaleString()} ብር ክፍያ ወደ CBE አካውንት ${ENV_CONFIG.CBE_ACCOUNT_NUMBER} (${ENV_CONFIG.FOUNDER_NAME_AM}) ተላልፏል!`);
  };

  return (
    <div className="min-h-screen bg-[#0c0f17] text-white flex flex-col font-sans font-extrabold selection:bg-amber-500 selection:text-slate-950">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-50 p-3.5 sm:p-4 bg-emerald-950/95 border border-emerald-500/60 text-emerald-200 text-xs font-bold rounded-2xl shadow-2xl backdrop-blur-md flex items-center gap-2 animate-bounce">
          <span className="flex-shrink-0">✨</span>
          <span className="break-words">{toastMessage}</span>
        </div>
      )}

      {/* Offline Mode Active Banner */}
      {!isOnline && (
        <div className="bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 text-slate-950 font-black text-xs py-2 px-4 text-center flex items-center justify-center gap-2 shadow-lg z-50">
          <span>⚡</span>
          <span>ኢንተርኔት የለም — መተግበሪያው ሙሉ በሙሉ ከመስመር ውጭ (100% Offline Mode) ያለገደብ በመስራት ላይ ነው</span>
        </div>
      )}

      {/* Global Top Header with 3-bar hamburger & 8 languages */}
      <Header
        currentLang={currentLang}
        onLanguageChange={handleLanguageChange}
        balanceETB={balanceETB}
        balanceUSD={balanceUSD}
        royaltyPoints={royaltyPoints}
        onlineCount={realtime.onlineCount}
        onOpenWallet={() => setActiveTarget('bank')}
        onOpenDrawer={() => setIsDrawerOpen(true)}
        onOpenBuilderVault={() => setIsBuilderVaultOpen(true)}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenInvite={() => setIsInviteOpen(true)}
        user={currentUser}
        onInstallPwa={handleInstallPwa}
        isInstallable={isInstallable}
      />

      {/* Quick Navigation Ribbon */}
      <Navigation
        activeTarget={activeTarget}
        onSelectTarget={setActiveTarget}
        currentLang={currentLang}
        onOpenHouseHub={() => setIsHouseHubOpen(true)}
        onOpenCharter={() => setIsCharterOpen(true)}
        onOpenRevenueFormula={() => setIsRevenueFormulaOpen(true)}
      />

      {/* Master Left-Side 3-Bar Drawer */}
      <MasterDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        activeHouse={activeTarget.startsWith('h') ? (activeTarget as HouseId) : 'h1'}
        onSelectHouse={(hId) => setActiveTarget(hId)}
        currentLang={currentLang}
        onLanguageChange={handleLanguageChange}
        user={currentUser}
        balanceETB={balanceETB}
        balanceUSD={balanceUSD}
        royaltyPoints={royaltyPoints}
        onOpenWallet={() => {
          setIsDrawerOpen(false);
          setActiveTarget('bank');
        }}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenBuilderVault={() => setIsBuilderVaultOpen(true)}
        onOpenCharter={() => setIsCharterOpen(true)}
        onOpenAdminAudit={() => setIsAdminAuditOpen(true)}
        onOpenInvite={() => setIsInviteOpen(true)}
        onInstallPwa={handleInstallPwa}
        isInstallable={isInstallable}
        onLogout={handleLogout}
      />

      {/* Lazy-Loaded Auxiliary Modals (Loaded only when opened for zero initial overhead) */}
      <Suspense fallback={null}>
        {/* 16 Houses Hub Modal (Collapsed selector for all 16 houses) */}
        {isHouseHubOpen && (
          <HouseSelectorModal
            isOpen={isHouseHubOpen}
            onClose={() => setIsHouseHubOpen(false)}
            activeHouse={activeTarget.startsWith('h') ? (activeTarget as HouseId) : 'h1'}
            onSelectHouse={(hId) => setActiveTarget(hId)}
            currentLang={currentLang}
          />
        )}

        {/* Revenue Formula Modal (80% Member · 10% Bank · 10% Founder Zebene Asfye) */}
        {isRevenueFormulaOpen && (
          <RevenueFormulaModal
            isOpen={isRevenueFormulaOpen}
            onClose={() => setIsRevenueFormulaOpen(false)}
            currentLang={currentLang}
          />
        )}

        {/* Builder Sovereign Vault Modal (Direct Access, Founder: ዘበነ አስፍዬ - Zebene Asfye) */}
        {isBuilderVaultOpen && (
          <BuilderVaultModal
            isOpen={isBuilderVaultOpen}
            onClose={() => setIsBuilderVaultOpen(false)}
            builderReserveETB={builderReserveETB}
            onDisburseToCBE={handleDisburseToCBE}
          />
        )}

        {/* Persistent Authentication Gate: only prompts if unauthenticated and restoration check completed */}
        {((!currentUser && !isRestoringSession) || isAuthOpen) && (
          <AuthModal
            isOpen={(!currentUser && !isRestoringSession) || isAuthOpen}
            onClose={() => {
              if (currentUser) setIsAuthOpen(false);
            }}
            currentUser={currentUser}
            onSaveProfile={handleSaveProfile}
            onLogout={handleLogout}
            canDismiss={!!currentUser}
            currentLang={currentLang}
            onSelectLang={handleLanguageChange}
          />
        )}

        {/* Founding Charter Modal */}
        {isCharterOpen && (
          <FoundingCharterModal
            isOpen={isCharterOpen}
            onClose={() => setIsCharterOpen(false)}
            currentLang={currentLang}
          />
        )}

        {/* Admin Audit & Operations Dashboard */}
        {isAdminAuditOpen && (
          <AdminAuditDashboard
            isOpen={isAdminAuditOpen}
            onClose={() => setIsAdminAuditOpen(false)}
          />
        )}

        {/* Contacts & Social Direct Link Invite Modal */}
        {isInviteOpen && (
          <InviteAndShareModal
            isOpen={isInviteOpen}
            onClose={() => setIsInviteOpen(false)}
            activeHouseId={activeTarget.startsWith('h') ? activeTarget : 'h1'}
            activeHouseTitle={houseMeta(activeTarget.startsWith('h') ? activeTarget : 'h1').title}
            activeRoomId={activeTarget === 'h1' ? currentRoom?.id : undefined}
            activeRoomTitle={
              activeTarget === 'h1' && currentRoom
                ? currentLang === 'am'
                  ? currentRoom.titleAm
                  : currentRoom.titleEn || currentRoom.titleAm
                : undefined
            }
            inviterName={currentUser?.fullName}
            inviterId={currentUser?.idNumber}
            currentLang={currentLang}
            onShowToast={showToast}
          />
        )}
      </Suspense>

      {/* Main Content Dashboard */}
      <main className="flex-1 pb-16 pt-2">
        <Suspense fallback={
          <div className="max-w-7xl mx-auto px-4 lg:px-8 py-16 flex flex-col items-center justify-center space-y-4">
            <div className="w-12 h-12 border-4 border-amber-500/30 border-t-amber-500 rounded-full animate-spin shadow-lg" />
            <p className="text-sm font-bold text-amber-400">የሉዓላዊ ቤቱ ይዘት በመጫን ላይ (Loading House View)...</p>
          </div>
        }>
        {/* House 1: የሁሉም የጋራ ቤት */}
        {activeTarget === 'h1' && (
          <RoomStage
            rooms={rooms}
            currentRoom={currentRoom}
            onSelectRoom={setCurrentRoom}
            userLang={currentLang as any}
            userBalanceETB={balanceETB}
            currentUser={currentUser}
            occupants={realtime.combinedOccupants}
            messages={messages}
            remotePeers={realtime.remotePeers}
            localStream={realtime.localStream}
            isMicMuted={realtime.isMicMuted}
            isVideoOff={realtime.isVideoOff}
            isSpeaking={realtime.isSpeaking}
            cameraFacing={realtime.cameraFacing}
            cameraError={realtime.cameraError}
            clarityMode={realtime.videoClarityMode}
            onCycleClarityMode={realtime.cycleVideoClarityMode}
            onOpenInvite={() => setIsInviteOpen(true)}
            onToggleMic={realtime.toggleMic}
            onToggleVideo={realtime.toggleVideo}
            onFlipCamera={realtime.flipCamera}
            onRetryCamera={() => realtime.acquireMedia(realtime.cameraFacing)}
            onTranslationComplete={handleTranslationComplete}
            onSendMessage={handleSendMessage}
            onSendGift={handleSendGift}
            onCreatePersonalRoom={handleCreatePersonalRoom}
            onClaimSeat={handleClaimSeat}
            onLeaveSeat={handleLeaveSeat}
            userSeatedNumber={realtime.seatNumber}
            onAddRoyalty={handleAddRoyalty}
            autoDubEnabled={autoDubEnabled}
            onToggleAutoDub={() => {
              unlockAudioPlayback();
              setAutoDubEnabled((prev) => {
                const next = !prev;
                if (!next) clearDubbingQueue();
                return next;
              });
            }}
            onRetryTranslation={handleRetryTranslation}
          />
        )}

        {/* Houses 2 to 16: Live WebRTC Media Stage, Membership Gate & Specialized Content */}
        {(['h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9', 'h10', 'h11', 'h12', 'h13', 'h14', 'h15', 'h16'] as const).includes(activeTarget as any) && (
          <div className="max-w-7xl mx-auto px-4 lg:px-8 space-y-6">
            <HouseStageMedia
              houseId={activeTarget}
              houseTitle={houseMeta(activeTarget).title}
              houseDescription={houseMeta(activeTarget).desc}
              houseRoleOptions={houseMeta(activeTarget).roles}
              currentUser={currentUser}
              currentLang={currentLang}
              houseMemberships={houseMemberships}
              onRegisterHouseMember={handleRegisterHouseMember}
              onShowToast={showToast}
              onGoBack={() => setActiveTarget('h1')}
              localStream={realtime.localStream}
              remotePeers={realtime.remotePeers}
              isMicMuted={realtime.isMicMuted}
              isVideoOff={realtime.isVideoOff}
              isSpeaking={realtime.isSpeaking}
              cameraFacing={realtime.cameraFacing}
              cameraError={realtime.cameraError}
              clarityMode={realtime.videoClarityMode}
              onCycleClarityMode={realtime.cycleVideoClarityMode}
              onOpenInvite={() => setIsInviteOpen(true)}
              onToggleMic={realtime.toggleMic}
              onToggleVideo={realtime.toggleVideo}
              onFlipCamera={realtime.flipCamera}
              onRetryCamera={() => realtime.acquireMedia(realtime.cameraFacing)}
              userSeat={realtime.seatNumber}
              onClaimSeat={handleClaimSeat}
              onLeaveSeat={handleLeaveSeat}
              messages={messages}
              autoDubEnabled={autoDubEnabled}
              onToggleAutoDub={() => {
                unlockAudioPlayback();
                setAutoDubEnabled((prev) => {
                  const next = !prev;
                  if (!next) clearDubbingQueue();
                  return next;
                });
              }}
              onSendMessage={handleSendMessage}
              onTranslationComplete={handleTranslationComplete}
              onRetryTranslation={handleRetryTranslation}
            />
            {houseMemberships[activeTarget] && (
              <>
                {activeTarget === 'h2' && <HouseFamilyKinship />}
                {activeTarget === 'h3' && <HouseLeadership />}
                {activeTarget === 'h4' && <HouseConfidentialCourtship />}
                {activeTarget === 'h5' && <HouseVirtualWedding />}
                {activeTarget === 'h6' && <HouseFaith />}
                {activeTarget === 'h7' && <HouseSecurityChamber />}
                {activeTarget === 'h8' && <TalentShow onEarnRoyalty={handleAddRoyalty} />}
                {activeTarget === 'h9' && (
                  <HouseMarketplaceExpo userBalanceETB={balanceETB} onPurchase={handleDeductBalance} />
                )}
                {activeTarget === 'h10' && (
                  <AIAcademy userLang={currentLang as any} onEarnRoyalty={handleAddRoyalty} />
                )}
                {activeTarget === 'h11' && <HouseInstitutionalTraining />}
                {activeTarget === 'h12' && <HousePsychologyCounseling />}
                {activeTarget === 'h13' && <HouseBrokerageMatching />}
                {activeTarget === 'h14' && <HouseJudicialTribunal />}
                {activeTarget === 'h15' && (
                  <HouseUtilityPayments userBalanceETB={balanceETB} onPayBill={handleDeductBalance} />
                )}
                {activeTarget === 'h16' && <HouseTourismHeritage currentLang={currentLang} />}
              </>
            )}
          </div>
        )}

        {/* Aux Modules */}
        {activeTarget === 'equb' && (
          <EqubAndLottery
            userBalanceETB={balanceETB}
            onDeductBalance={handleDeductBalance}
            onCreditBalance={handleCreditBalance}
          />
        )}

        {activeTarget === 'games' && (
          <GamesArena
            currentLang={currentLang}
            onEarnPrize={(prize, gameTitle) => handleCreditBalance(prize, gameTitle)}
          />
        )}

        {activeTarget === 'bank' && (
          <BankingWallet
            balanceETB={balanceETB}
            balanceUSD={balanceUSD}
            royaltyPoints={royaltyPoints}
            onDeposit={handleDeposit}
            onWithdraw={handleWithdraw}
            onConvertRoyalties={handleConvertRoyalties}
          />
        )}
        </Suspense>
      </main>

      {/* Platform Sovereign Footer strictly branded Oneworld */}
      <footer className="bg-[#090c13] border-t border-slate-800/80 py-8 px-4 text-center text-xs text-slate-500">
        <div className="max-w-5xl mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-center gap-6 text-slate-400 font-medium">
            <span>Oneworld · መስራች፡ ዘበነ አስፍዬ (Zebene Asfye)</span>
            <span>·</span>
            <span>16ቱ ዋና ዋና ቤቶች (16 Sovereign Houses)</span>
            <span>·</span>
            <span>ሉዓላዊ ካዝና እና አለም አቀፍ የክፍያ ጥበቃ</span>
          </div>
          <p className="text-[11px] text-slate-600">
            የአለማችን ህዝቦች በሁለንተናዊ መልካም አስተሳሰብ፣ በቴክኖሎጂ እውቀት፣ በስጋ ዝምድና፣ በሰርግ ውል፣ በፍትህና በጋራ ልማት ተሳስረው የሚኖሩበት አለም አቀፍ ሉዓላዊ አጎራ።
          </p>
        </div>
      </footer>
    </div>
  );
}
