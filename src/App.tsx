import React, { useState, useEffect, lazy, Suspense } from 'react';
import { 
  Room, 
  RoomOccupant, 
  LiveSpeechMessage, 
  VirtualGift,
  LanguageCode,
  VipTier,
  WalletCurrency,
  CreatorPayoutMethod,
  CreatorTierInfo,
  AutoPayoutConfig,
  WalletReferralInfo
} from './types';
import { 
  INITIAL_ROOMS 
} from './data/initialData';
import { AppLanguage, TRANSLATIONS } from './i18n/translations';
import { Header } from './components/Header';
import type { MainNavigationTarget } from './components/Navigation';
import { MasterDrawer, HouseId } from './components/MasterDrawer';
import type { UserProfile } from './components/AuthModal';
import type { HouseMemberRecord } from './components/HouseStageMedia';
import { LegalTrustFooter, type LegalDocType } from './components/LegalTrustFooter';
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
import { ENV_CONFIG, getApiUrl, warmBackend } from './config/env';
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
const PersonalRoomModal = lazy(() => import('./components/PersonalRoomModal').then((m) => ({ default: m.PersonalRoomModal })));
const LegalPolicyModal = lazy(() => import('./components/LegalPolicyModal').then((m) => ({ default: m.LegalPolicyModal })));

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
  const [isCreateRoomOpen, setIsCreateRoomOpen] = useState(false);
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocType | null>(null);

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
    const token = getStoredSessionToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(getApiUrl(`/api/houses/${encodeURIComponent(record.houseId)}/register`), {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(record)
    }).catch(() => {});
  };

  // User Safety State: Persistent Block List
  const [blockedUsers, setBlockedUsers] = useState<{ id: string; name: string }[]>(() => {
    try {
      const saved = localStorage.getItem('oneworld_blocked_users');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const blockedUserIds = React.useMemo(() => blockedUsers.map((u) => u.id), [blockedUsers]);
  const blockedUserIdsRef = React.useRef<Set<string>>(new Set(blockedUserIds));
  useEffect(() => {
    blockedUserIdsRef.current = new Set(blockedUserIds);
    try {
      localStorage.setItem('oneworld_blocked_users', JSON.stringify(blockedUsers));
    } catch {}
  }, [blockedUsers, blockedUserIds]);

  // Wake up Render backend & pre-warm API / WS edge immediately on launch
  useEffect(() => {
    void warmBackend();
  }, []);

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
  const [balanceOWC, setBalanceOWC] = useState<number>(() => {
    try {
      const savedOwc = localStorage.getItem('oneworld_balance_owc');
      if (savedOwc !== null) return Number(savedOwc) || 0;
      const savedEtb = localStorage.getItem('oneworld_balance_etb');
      return savedEtb ? Math.round(Number(savedEtb) / ENV_CONFIG.ETB_PER_OWC) : 0;
    } catch {
      return 0;
    }
  });
  const [bonusOWC, setBonusOWC] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('oneworld_bonus_owc');
      return saved ? Number(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });
  const [earnedGiftOWC, setEarnedGiftOWC] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('oneworld_earned_gift_owc');
      return saved ? Number(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });
  const [vipTier, setVipTier] = useState<VipTier>(() => {
    try {
      const saved = localStorage.getItem('oneworld_vip_tier');
      if (saved === 'plus' || saved === 'vip') return saved;
    } catch {}
    return 'free';
  });
  const [vipExpiresAt, setVipExpiresAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem('oneworld_vip_expires');
    } catch {
      return null;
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

  const [creatorTier, setCreatorTier] = useState<CreatorTierInfo>(() => ({
    id: 'standard',
    labelEn: 'Standard Creator (70/30)',
    labelAm: 'መደበኛ ፈጣሪ (70/30)',
    creatorPercent: 70,
    platformPercent: 30,
    nextTierLabelEn: 'Silver / Plus (75%)',
    nextTierLabelAm: 'ብር / Plus (75%)',
    nextTierTargetOWC: 50000
  }));
  const [referralInfo, setReferralInfo] = useState<WalletReferralInfo>({
    referralCode: '',
    referredBy: null,
    referralBoundAt: null,
    referralEarningsOWC: 0,
    referredUsersCount: 0
  });
  const [autoPayoutConfig, setAutoPayoutConfig] = useState<AutoPayoutConfig & { nextFridayISO?: string }>({
    enabled: false,
    method: 'telebirr',
    accountDetail: ''
  });

  // Save balances automatically to localStorage cache
  useEffect(() => {
    try {
      localStorage.setItem('oneworld_balance_etb', balanceETB.toString());
      localStorage.setItem('oneworld_balance_usd', balanceUSD.toString());
      localStorage.setItem('oneworld_balance_owc', balanceOWC.toString());
      localStorage.setItem('oneworld_bonus_owc', bonusOWC.toString());
      localStorage.setItem('oneworld_earned_gift_owc', earnedGiftOWC.toString());
      localStorage.setItem('oneworld_vip_tier', vipTier);
      if (vipExpiresAt) localStorage.setItem('oneworld_vip_expires', vipExpiresAt);
      else localStorage.removeItem('oneworld_vip_expires');
      localStorage.setItem('oneworld_royalty_points', royaltyPoints.toString());
      localStorage.setItem('oneworld_builder_reserve', builderReserveETB.toString());
    } catch {}
  }, [balanceETB, balanceUSD, balanceOWC, bonusOWC, earnedGiftOWC, vipTier, vipExpiresAt, royaltyPoints, builderReserveETB]);

  const applyServerWallet = React.useCallback(
    (wallet?: {
      balanceETB?: number;
      balanceUSD?: number;
      balanceOWC?: number;
      bonusOWC?: number;
      earnedGiftOWC?: number;
      vipTier?: VipTier;
      vipExpiresAt?: string | null;
      royaltyPoints?: number;
      builderReserveETB?: number;
      creatorTier?: CreatorTierInfo;
      referral?: WalletReferralInfo;
      autoPayout?: AutoPayoutConfig & { nextFridayISO?: string };
    }) => {
      if (!wallet) return;
      if (typeof wallet.balanceETB === 'number') setBalanceETB(wallet.balanceETB);
      if (typeof wallet.balanceUSD === 'number') setBalanceUSD(wallet.balanceUSD);
      if (typeof wallet.balanceOWC === 'number') setBalanceOWC(wallet.balanceOWC);
      else if (typeof wallet.balanceETB === 'number') setBalanceOWC(Math.round(wallet.balanceETB / ENV_CONFIG.ETB_PER_OWC));
      if (typeof wallet.bonusOWC === 'number') setBonusOWC(wallet.bonusOWC);
      if (typeof wallet.earnedGiftOWC === 'number') setEarnedGiftOWC(wallet.earnedGiftOWC);
      if (wallet.vipTier === 'free' || wallet.vipTier === 'plus' || wallet.vipTier === 'vip') {
        setVipTier(wallet.vipTier);
      }
      if (wallet.vipExpiresAt !== undefined) setVipExpiresAt(wallet.vipExpiresAt);
      if (typeof wallet.royaltyPoints === 'number') setRoyaltyPoints(wallet.royaltyPoints);
      if (typeof wallet.builderReserveETB === 'number') setBuilderReserveETB(wallet.builderReserveETB);
      if (wallet.creatorTier) setCreatorTier(wallet.creatorTier);
      if (wallet.referral) setReferralInfo(wallet.referral);
      if (wallet.autoPayout) setAutoPayoutConfig(wallet.autoPayout);
    },
    []
  );

  const syncWalletFromServer = React.useCallback(async (explicitToken?: string) => {
    const token = explicitToken || getStoredSessionToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      if (!explicitToken) {
        const sessRes = await fetch(getApiUrl('/api/auth/session'), {
          credentials: 'include',
          headers
        });
        if (!sessRes.ok) return;
        const sessData = await sessRes.json().catch(() => null);
        if (!sessData?.profile) return;
      }
      const res = await fetch(getApiUrl('/api/wallet'), {
        credentials: 'include',
        headers
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.wallet) {
          applyServerWallet(data.wallet);
          try {
            const pendingRef = localStorage.getItem('oneworld_invited_by');
            if (
              pendingRef &&
              !data.wallet.referral?.referredBy &&
              pendingRef.toUpperCase() !== String(data.wallet.referral?.referralCode || '').toUpperCase()
            ) {
              const bindRes = await fetch(getApiUrl('/api/wallet/referral/bind'), {
                method: 'POST',
                credentials: 'include',
                headers: { ...headers, 'Content-Type': 'application/json' },
                body: JSON.stringify({ code: pendingRef })
              });
              const bindData = await bindRes.json().catch(() => null);
              if (bindRes.ok && bindData?.wallet) {
                applyServerWallet(bindData.wallet);
              }
              localStorage.removeItem('oneworld_invited_by');
            }
          } catch {}
        }
      }
    } catch {
      // Offline cache remains intact
    }
  }, [applyServerWallet]);

  useEffect(() => {
    if (!currentUser || currentUser.isGuest) return;
    void syncWalletFromServer();
    const token = getStoredSessionToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(getApiUrl('/api/safety/blocks'), {
      credentials: 'include',
      headers
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.blockedIds)) {
          setBlockedUsers((prev) => {
            const existingMap = new Map(prev.map((u) => [u.id, u]));
            for (const id of data.blockedIds) {
              const strId = String(id || '').trim();
              if (strId && !existingMap.has(strId)) {
                existingMap.set(strId, { id: strId, name: strId });
              }
            }
            return Array.from(existingMap.values());
          });
        }
      })
      .catch(() => {});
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
        type:
          | 'deposit'
          | 'withdraw'
          | 'deduct'
          | 'gift'
          | 'earn_gift'
          | 'buy_coins'
          | 'subscribe_vip'
          | 'creator_withdraw'
          | 'credit_split'
          | 'add_royalty'
          | 'convert_royalties';
        amount?: number;
        points?: number;
        coinsOWC?: number;
        packageId?: string;
        vipTier?: 'plus' | 'vip';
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
    if (
      (msg.senderPeerId && blockedUserIdsRef.current.has(msg.senderPeerId)) ||
      (msg.senderId && blockedUserIdsRef.current.has(msg.senderId))
    ) {
      return;
    }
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
    onGiftReceived: (gift, senderName, recipientId) => {
      const isForMe = Boolean(
        recipientId &&
          (recipientId === selfPeerIdRef.current ||
            (currentUserRef.current?.idNumber && recipientId.startsWith(currentUserRef.current.idNumber)))
      );
      if (isForMe) {
        setEarnedGiftOWC((prev) => prev + gift.priceETB);
        void syncWalletTransaction({
          type: 'earn_gift',
          amount: Math.round(gift.priceETB * 0.12),
          coinsOWC: gift.priceETB,
          source: `Received Gift (${gift.nameEn}) from ${senderName}`,
          gateway: 'Oneworld Gifts'
        });
      }
      showToast(`🎁 ${gift.nameAm} (${gift.priceETB} OWC) ከ ${senderName} ተልኮልዎታል!`);
      safeConfetti({ particleCount: 60, spread: 70, origin: { y: 0.6 } });
    },
    onSeatDenied: (takenSeat, occupiedBy) => {
      showToast(`⚠️ ወንበር ${takenSeat} በ ${occupiedBy} ተይዟል! እባክዎ ሌላ ክፍት ወንበር ይምረጡ።`);
    }
  });

  selfPeerIdRef.current = realtime.selfPeerId;

  const handleRetryCamera = React.useCallback(async () => {
    const stream = await realtime.acquireMedia(realtime.cameraFacing, false, true);
    const hasVideo = !!stream?.getVideoTracks().some((t) => t.readyState === 'live');
    if (!hasVideo) {
      showToast(
        realtime.getCameraError?.() ||
          'የካሜራ ፍቃድ አልተሰጠም ወይም ካሜራ አልተገኘም። እባክዎ የብራውዘር ካሜራ ፍቃድ ይፍቀዱ።'
      );
    }
  }, [realtime, showToast]);

  // Silence raw server-relayed PCM voice from foreign-language speakers (when auto-dubbing is ON) and blocked users
  useEffect(() => {
    const suppressed = new Set<string>(blockedUserIds);
    if (autoDubEnabled) {
      for (const peer of realtime.remotePeers.values()) {
        if (peer.preferredLang && peer.preferredLang !== currentLang) {
          suppressed.add(peer.id);
        }
      }
    }
    setRelaySuppressedPeers(suppressed);
  }, [autoDubEnabled, currentLang, realtime.remotePeers, blockedUserIds]);

  const handleBlockUser = React.useCallback((userId: string, userName: string) => {
    if (!userId) return;
    setBlockedUsers((prev) => (prev.some((u) => u.id === userId) ? prev : [...prev, { id: userId, name: userName || userId }]));
    if (currentUserRef.current && !currentUserRef.current.isGuest) {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      fetch(getApiUrl('/api/safety/blocks'), {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ targetId: userId })
      }).catch(() => {});
    }
    showToast(`🚫 ${userName || 'ተጠቃሚ'} ታግዷል (Blocked)`);
  }, []);

  const handleUnblockUser = React.useCallback((userId: string) => {
    setBlockedUsers((prev) => prev.filter((u) => u.id !== userId));
    if (currentUserRef.current && !currentUserRef.current.isGuest) {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      fetch(getApiUrl(`/api/safety/blocks/${encodeURIComponent(userId)}`), {
        method: 'DELETE',
        credentials: 'include',
        headers
      }).catch(() => {});
    }
    showToast('✅ እገዳው ተነስቷል (Unblocked)');
  }, []);

  const handleReportUser = React.useCallback(
    async (payload: { targetUserId: string; targetName: string; reason: string; details?: string; roomId: string }) => {
      try {
        const token = getStoredSessionToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        await fetch(getApiUrl('/api/safety/report'), {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            ...payload,
            reporterId: currentUserRef.current?.idNumber || selfPeerIdRef.current || 'guest',
            reporterName: currentUserRef.current?.fullName || 'Guest'
          })
        });
      } catch {
        // Offline resilience
      }
      showToast('✅ ሪፖርትዎ ተልኳል — የደህንነት ቡድናችን ይመረምረዋል።');
    },
    []
  );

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
      es: 'Español (Spanish)',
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
    let usingBrowserSpeech = false;

    const startBrowserSpeechFallback = () => {
      if (usingBrowserSpeech || !isSpeechRecognitionSupported()) return;
      usingBrowserSpeech = true;
      stopAudioChunkTranscription();
      startSpeechRecognition(
        currentLang as LanguageCode,
        (finalText) => handleBroadcastSpokenUtterance(finalText),
        () => {}
      );
    };

    // Prefer tapping the already-open WebRTC MediaStream via AudioContext VAD across all 9 languages
    // so mobile Chrome SpeechRecognition never locks hardware microphone focus away from WebRTC audio.
    if (realtime.localStream && realtime.localStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      usingVadServerCapture = startAudioChunkTranscription(
        realtime.localStream,
        currentLang as LanguageCode,
        (transcript, preTranslated) => handleBroadcastSpokenUtterance(transcript, preTranslated),
        (err) => {
          if (err && err.toLowerCase().includes('unconfigured') && currentLang !== 'am' && currentLang !== 'om' && currentLang !== 'ti') {
            startBrowserSpeechFallback();
          }
        },
        activePeerLangs
      );
    }

    if (!usingVadServerCapture && currentLang !== 'am' && currentLang !== 'om' && currentLang !== 'ti') {
      startBrowserSpeechFallback();
    }

    return () => {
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

  const handleSendGift = async (gift: VirtualGift, recipient: RoomOccupant) => {
    const giftCostOWC = gift.priceETB;
    if (balanceOWC < giftCostOWC) {
      showToast(`⚠️ ${t.announcements.insufficientFunds} (${giftCostOWC} OWC needed)`);
      return;
    }

    if (currentUser && !currentUser.isGuest) {
      try {
        const token = getStoredSessionToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(getApiUrl('/api/gifts/send'), {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            recipientId: recipient.id,
            coinsOWC: giftCostOWC,
            giftName: gift.nameAm || gift.nameEn
          })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          void syncWalletFromServer();
          showToast(`⚠️ ${data?.error || t.announcements.insufficientFunds}`);
          return;
        }
        if (data?.wallet) {
          applyServerWallet(data.wallet);
        }
        realtime.sendGiftRealtime(gift, recipient.id);
        showToast(`${gift.icon} ${gift.nameAm} (${giftCostOWC} OWC) -> ${recipient.name} (${t.announcements.giftSent})`);
        safeConfetti({ particleCount: 50, spread: 60, origin: { y: 0.6 } });
        return;
      } catch {
        showToast('⚠️ ከሰርቨሩ ጋር መገናኘት አልተቻለም። ስጦታ ለመላክ ኢንተርኔት ያረጋግጡ።');
        return;
      }
    }

    showToast('⚠️ ስጦታ ለመላክ እባክዎ መጀመሪያ ይግቡ (Please sign in to send gifts).');
  };

  const handleCreatePersonalRoom = (newRoom: Room) => {
    setRooms((prev) => (prev.some((r) => r.id === newRoom.id) ? prev : [newRoom, ...prev]));
    setCurrentRoom(newRoom);
    realtime.claimSeatRealtime(1);
    const token = getStoredSessionToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(getApiUrl('/api/rooms'), {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(newRoom)
    }).catch(() => {});
    showToast(`"${newRoom.titleAm}" አዳራሽ ተከፍቷል!`);
  };

  // Global Coin Purchase, VIP Upgrade & Creator Payout Handlers (1,000 OWC = $1.00 USD / dynamic ETB rate)
  const handleCoinsPurchased = (coinsOWC: number, priceETB: number, gatewayLabel: string) => {
    const nextOWC = balanceOWC + coinsOWC;
    setBalanceOWC(nextOWC);
    setBalanceETB(Math.round(nextOWC * ENV_CONFIG.ETB_PER_OWC));
    setBalanceUSD(Number((nextOWC / 1000).toFixed(2)));
    setBuilderReserveETB((prev) => prev + Math.round(priceETB * 0.15));
    showToast(`🎉 +${coinsOWC.toLocaleString()} OWC በ${gatewayLabel} ገብቷል!`);
  };

  const handleVipUpgraded = (tier: 'plus' | 'vip', priceETB: number, gatewayLabel: string) => {
    setVipTier(tier);
    setVipExpiresAt(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString());
    setBuilderReserveETB((prev) => prev + Math.round(priceETB * 0.15));
    showToast(`👑 Oneworld ${tier === 'vip' ? 'VIP' : 'Plus'} አባልነትዎ በ${gatewayLabel} ነቅቷል!`);
  };

  const handleCreatorWithdraw = (
    coinsOWC: number,
    method: CreatorPayoutMethod,
    accountDetail: string,
    currency: WalletCurrency,
    coHostAccount?: string,
    coHostPercent?: number
  ): boolean => {
    if (coinsOWC < 10000) {
      showToast('⚠️ ዝቅተኛው የገቢ ማውጫ መጠን 10,000 OWC ($10 / 1,200 ብር) ነው።');
      return false;
    }
    if (coinsOWC > 500000) {
      showToast('⚠️ በ24 ሰዓት ውስጥ ከፍተኛው የገቢ ማውጫ ገደብ 500,000 OWC ነው።');
      return false;
    }
    if (earnedGiftOWC < coinsOWC) {
      showToast(`⚠️ በቂ የተከማቸ የስጦታ OWC የለዎትም (${earnedGiftOWC.toLocaleString()} OWC)።`);
      return false;
    }
    const creatorPct =
      vipTier === 'vip' || earnedGiftOWC >= 200000
        ? 80
        : vipTier === 'plus' || earnedGiftOWC >= 50000
        ? 75
        : 70;
    const platformHalfRate = (100 - creatorPct) / 200;
    setEarnedGiftOWC((prev) => prev - coinsOWC);
    const grossETB = Math.round(coinsOWC * ENV_CONFIG.ETB_PER_OWC);
    setBuilderReserveETB((prev) => prev + Math.round(grossETB * platformHalfRate));
    showToast(`⏳ የ${Math.round(coinsOWC * (creatorPct / 100)).toLocaleString()} OWC (${creatorPct}% Creator Share) ጥያቄዎ ተመዝግቧል። በ24 ሰዓት ውስጥ ተረጋግጦ ይከፈላል! (${method}${coHostAccount && coHostPercent ? ` · +${coHostPercent}% Co-Host` : ''})`);
    return true;
  };

  const handleDeductBalance = (amount: number, reason: string): boolean => {
    const costOWC = Math.ceil(amount / 0.12);
    if (balanceOWC < costOWC && balanceETB < amount) {
      showToast('⚠️ ይቅርታ፣ በቂ OWC ሳንቲም የለዎትም።');
      return false;
    }
    const nextOWC = Math.max(0, balanceOWC - costOWC);
    setBalanceOWC(nextOWC);
    setBalanceETB(Math.round(nextOWC * 0.12));
    setBalanceUSD(Number((nextOWC / 1000).toFixed(2)));
    const devCut = Math.round(amount * 0.15);
    setBuilderReserveETB((prev) => prev + devCut);
    void syncWalletTransaction(
      {
        type: 'deduct',
        amount,
        coinsOWC: costOWC,
        source: reason,
        gateway: 'Oneworld Global Wallet'
      },
      (err) => showToast(err)
    );
    showToast(`${costOWC.toLocaleString()} OWC (${amount.toLocaleString()} ETB) ተከፍሏል (${reason})`);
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
    setBalanceOWC(0);
    setBonusOWC(0);
    setEarnedGiftOWC(0);
    setVipTier('free');
    setVipExpiresAt(null);
    setRoyaltyPoints(0);
    setBuilderReserveETB(0);
    setReferralInfo({
      referralCode: '',
      referredBy: null,
      referralBoundAt: null,
      referralEarningsOWC: 0,
      referredUsersCount: 0
    });
    setAutoPayoutConfig({
      enabled: false,
      method: 'telebirr',
      accountDetail: ''
    });
    setIsAuthOpen(true);
    showToast('ከመለያዎ በተሳካ ሁኔታ ወጥተዋል (Logged Out)። በድጋሚ ለመግባት ፓስዋርድዎን ያስገቡ።');
  };

  const handleCreditBalance = (xpAmount: number, reason: string) => {
    setRoyaltyPoints((prev) => prev + Math.max(0, Math.round(xpAmount)));
    showToast(`✨ +${Math.max(0, Math.round(xpAmount)).toLocaleString()} ነጻ XP ነጥብ (${reason})`);
  };

  const handleAddRoyalty = (points: number, reason: string) => {
    setRoyaltyPoints((prev) => prev + points);
    showToast(`+${points} የእንቅስቃሴ ነጥብ (XP) አግኝተዋል! (${reason})`);
  };

  const handleConvertRoyalties = (points: number) => {
    if (royaltyPoints < points) return;
    setRoyaltyPoints((prev) => prev - points);
    const nextOWC = balanceOWC + points;
    setBalanceOWC(nextOWC);
    setBalanceETB(Math.round(nextOWC * 0.12));
    setBalanceUSD(Number((nextOWC / 1000).toFixed(2)));
    void syncWalletTransaction(
      {
        type: 'convert_royalties',
        points,
        source: 'Royalty Conversion',
        gateway: 'Oneworld Royalty'
      },
      (err) => showToast(err)
    );
    showToast(`${points} የሮያሊቲ ነጥብ ወደ ${points} OWC ተቀይሯል!`);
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

      {/* Global Top Header (Dashboard Drawer Trigger + Primary Title + OWC Balance + Live Counter) */}
      <Header
        currentLang={currentLang}
        balanceETB={balanceETB}
        balanceOWC={balanceOWC}
        vipTier={vipTier}
        onlineCount={realtime.onlineCount}
        onOpenWallet={() => setActiveTarget('bank')}
        onOpenDrawer={() => setIsDrawerOpen(true)}
      />

      {/* Master Left-Side 3-Bar Dashboard Drawer */}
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
        balanceOWC={balanceOWC}
        vipTier={vipTier}
        royaltyPoints={royaltyPoints}
        onOpenWallet={() => {
          setIsDrawerOpen(false);
          setActiveTarget('bank');
        }}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenBuilderVault={() => setIsBuilderVaultOpen(true)}
        onOpenCharter={() => setIsCharterOpen(true)}
        onOpenRevenueFormula={() => setIsRevenueFormulaOpen(true)}
        onOpenAdminAudit={() => setIsAdminAuditOpen(true)}
        onOpenInvite={() => setIsInviteOpen(true)}
        onSelectAuxTarget={(target) => setActiveTarget(target)}
        rooms={rooms}
        currentRoomId={currentRoom?.id}
        onSelectRoom={(room) => setCurrentRoom(room)}
        onOpenCreateRoom={() => setIsCreateRoomOpen(true)}
        isOnline={isOnline}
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

        {/* Revenue Formula Modal (70% Creator/Member · 30% Platform, Gateway & Architect) */}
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
            onOpenLegalDoc={(doc) => setActiveLegalDoc(doc)}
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
            inviterId={referralInfo.referralCode || currentUser?.idNumber}
            currentLang={currentLang}
            onShowToast={showToast}
          />
        )}

        {/* Personal Sub-Hall Creation Modal (opened from Dashboard Drawer) */}
        {isCreateRoomOpen && (
          <PersonalRoomModal
            isOpen={isCreateRoomOpen}
            onClose={() => setIsCreateRoomOpen(false)}
            onCreateRoom={handleCreatePersonalRoom}
          />
        )}

        {/* Legal & Trust Reading Modal (Terms, Privacy, Refund/Payout, Contact Support) */}
        {activeLegalDoc && (
          <LegalPolicyModal
            isOpen={!!activeLegalDoc}
            activeDoc={activeLegalDoc}
            currentLang={currentLang}
            userEmailOrPhone={currentUser?.phoneNumber}
            userName={currentUser?.fullName}
            onSelectDoc={(doc) => setActiveLegalDoc(doc)}
            onClose={() => setActiveLegalDoc(null)}
            onShowToast={showToast}
          />
        )}
      </Suspense>

      {/* Main Content Dashboard */}
      <main className="flex-1 pb-10 pt-2">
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
            userBalanceETB={balanceOWC}
            currentUser={currentUser}
            occupants={realtime.combinedOccupants}
            messages={messages}
            remotePeers={realtime.remotePeers}
            selfPeerId={realtime.selfPeerId}
            localStream={realtime.localStream}
            isMicMuted={realtime.isMicMuted}
            isVideoOff={realtime.isVideoOff}
            isSpeaking={realtime.isSpeaking}
            cameraFacing={realtime.cameraFacing}
            clarityMode={realtime.videoClarityMode}
            onCycleClarityMode={realtime.cycleVideoClarityMode}
            onOpenInvite={() => setIsInviteOpen(true)}
            onToggleMic={realtime.toggleMic}
            onToggleVideo={realtime.toggleVideo}
            onFlipCamera={realtime.flipCamera}
            onRetryCamera={handleRetryCamera}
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
            blockedUsers={blockedUsers}
            blockedUserIds={blockedUserIds}
            onBlockUser={handleBlockUser}
            onUnblockUser={handleUnblockUser}
            onReportUser={handleReportUser}
          />
        )}

        {/* Houses 2 to 16: Live WebRTC Media Stage, Membership Gate & Specialized Content */}
        {(['h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9', 'h10', 'h11', 'h12', 'h13', 'h14', 'h15', 'h16'] as const).includes(activeTarget as any) && (
          <div className="max-w-7xl mx-auto px-4 lg:px-8 space-y-6">
            <HouseStageMedia
              key={activeTarget}
              houseId={activeTarget}
              houseTitle={houseMeta(activeTarget).title}
              houseDescription={houseMeta(activeTarget).desc}
              houseRoleOptions={houseMeta(activeTarget).roles}
              currentUser={currentUser}
              currentLang={currentLang}
              selfPeerId={realtime.selfPeerId}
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
              clarityMode={realtime.videoClarityMode}
              onCycleClarityMode={realtime.cycleVideoClarityMode}
              onOpenInvite={() => setIsInviteOpen(true)}
              onToggleMic={realtime.toggleMic}
              onToggleVideo={realtime.toggleVideo}
              onFlipCamera={realtime.flipCamera}
              onRetryCamera={handleRetryCamera}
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
              blockedUsers={blockedUsers}
              blockedUserIds={blockedUserIds}
              onBlockUser={handleBlockUser}
              onUnblockUser={handleUnblockUser}
              onReportUser={handleReportUser}
            />
            {houseMemberships[activeTarget] && (
              <>
                {activeTarget === 'h2' && <HouseFamilyKinship />}
                {activeTarget === 'h3' && <HouseLeadership onShowToast={showToast} />}
                {activeTarget === 'h4' && <HouseConfidentialCourtship />}
                {activeTarget === 'h5' && <HouseVirtualWedding />}
                {activeTarget === 'h6' && <HouseFaith />}
                {activeTarget === 'h7' && <HouseSecurityChamber />}
                {activeTarget === 'h8' && <TalentShow onEarnRoyalty={handleAddRoyalty} />}
                {activeTarget === 'h9' && (
                  <HouseMarketplaceExpo
                    userBalanceETB={balanceETB}
                    onPurchase={handleDeductBalance}
                    isVipMember={vipTier === 'vip'}
                    onShowToast={showToast}
                  />
                )}
                {activeTarget === 'h10' && (
                  <AIAcademy userLang={currentLang as any} onEarnRoyalty={handleAddRoyalty} />
                )}
                {activeTarget === 'h11' && <HouseInstitutionalTraining onShowToast={showToast} />}
                {activeTarget === 'h12' && <HousePsychologyCounseling />}
                {activeTarget === 'h13' && <HouseBrokerageMatching onShowToast={showToast} />}
                {activeTarget === 'h14' && <HouseJudicialTribunal />}
                {activeTarget === 'h15' && <HouseUtilityPayments />}
                {activeTarget === 'h16' && <HouseTourismHeritage currentLang={currentLang} />}
              </>
            )}
          </div>
        )}

        {/* Aux Modules */}
        {(activeTarget === 'equb' || activeTarget === 'games' || activeTarget === 'bank') && (
          <div className="max-w-7xl mx-auto px-4 lg:px-8 pt-2 pb-1">
            <button
              type="button"
              onClick={() => setActiveTarget('h1')}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-amber-300 text-xs font-black cursor-pointer transition"
            >
              ← ወደ ዋናው ቤት ተመለስ
            </button>
          </div>
        )}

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
            balanceOWC={balanceOWC}
            bonusOWC={bonusOWC}
            earnedGiftOWC={earnedGiftOWC}
            vipTier={vipTier}
            vipExpiresAt={vipExpiresAt}
            royaltyPoints={royaltyPoints}
            creatorTier={creatorTier}
            referralInfo={referralInfo}
            autoPayoutConfig={autoPayoutConfig}
            currentLang={currentLang}
            onCoinsPurchased={handleCoinsPurchased}
            onVipUpgraded={handleVipUpgraded}
            onCreatorWithdraw={handleCreatorWithdraw}
            onConvertRoyalties={handleConvertRoyalties}
            onWalletSynced={applyServerWallet}
            onShowToast={showToast}
          />
        )}
        </Suspense>
      </main>

      {/* Global Legal & Trust Footer */}
      <LegalTrustFooter
        currentLang={currentLang}
        onOpenDoc={(doc) => setActiveLegalDoc(doc)}
      />
    </div>
  );
}
