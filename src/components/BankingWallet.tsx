import React, { useState, useEffect } from 'react';
import {
  AutoPayoutConfig,
  CoinPackage,
  CreatorPayoutMethod,
  CreatorTierInfo,
  PaymentRegionGateway,
  TransactionRecord,
  VipMembershipPlan,
  VipTier,
  WalletCurrency,
  WalletReferralInfo
} from '../types';
import { INITIAL_TRANSACTIONS } from '../data/initialData';
import confetti from 'canvas-confetti';
import {
  Coins,
  Crown,
  Sparkles,
  CheckCircle2,
  X,
  ArrowUpRight,
  Globe,
  ShieldCheck,
  CreditCard,
  Smartphone,
  Building2,
  Bitcoin,
  History,
  Award,
  Zap,
  Gift,
  Star,
  Lock,
  ExternalLink,
  Users,
  Calendar,
  Share2,
  Copy,
  Check,
  TrendingUp
} from 'lucide-react';
import { ENV_CONFIG, getApiUrl } from '../config/env';
import { getStoredSessionToken } from '../services/authStorage';

export const COIN_PACKAGES: CoinPackage[] = [
  {
    id: 'starter',
    nameEn: 'Starter Pack',
    nameAm: 'መነሻ ፓኬጅ (Starter)',
    baseCoins: 1000,
    bonusCoins: 0,
    totalCoins: 1000,
    priceETB: 120,
    priceUSD: 1.0
  },
  {
    id: 'popular',
    nameEn: 'Popular Pack',
    nameAm: 'ተወዳጅ ፓኬጅ (Popular)',
    baseCoins: 5000,
    bonusCoins: 500,
    totalCoins: 5500,
    priceETB: 600,
    priceUSD: 5.0,
    badgeEn: 'Best Value',
    badgeAm: 'ምርጥ ምርጫ'
  },
  {
    id: 'pro',
    nameEn: 'Pro Pack',
    nameAm: 'ፕሮ ፓኬጅ (Pro)',
    baseCoins: 10000,
    bonusCoins: 2000,
    totalCoins: 12000,
    priceETB: 1200,
    priceUSD: 10.0,
    badgeEn: '+2,000 Bonus',
    badgeAm: '+2,000 ቦነስ'
  },
  {
    id: 'royal',
    nameEn: 'Royal Pack',
    nameAm: 'ሮያል ፓኬጅ (Royal)',
    baseCoins: 50000,
    bonusCoins: 15000,
    totalCoins: 65000,
    priceETB: 6000,
    priceUSD: 50.0,
    badgeEn: '+15,000 Bonus',
    badgeAm: '+15,000 ቦነስ'
  }
];

export const VIP_PLANS: VipMembershipPlan[] = [
  {
    id: 'free',
    nameEn: 'Free Member',
    nameAm: 'ነጻ አባል (Free Member)',
    priceETB: 0,
    priceUSD: 0,
    periodLabelEn: 'Forever Free',
    periodLabelAm: 'ሁልጊዜ ነጻ',
    featuresEn: [
      'Unlimited live voice translation (9 languages)',
      'Full access to all 16 public houses',
      'Send & receive live OWC gifts'
    ],
    featuresAm: [
      'ያልተገደበ የ9-ቋንቋ ቀጥታ የድምፅ ትርጉም',
      'ሁሉንም 16 የጋራ ቤቶች የመጠቀም መብት',
      'የቀጥታ OWC ስጦታዎችን መላክና መቀበል'
    ]
  },
  {
    id: 'plus',
    nameEn: 'Oneworld Plus',
    nameAm: 'Oneworld Plus አባልነት',
    priceETB: 350,
    priceUSD: 2.99,
    periodLabelEn: '/ month',
    periodLabelAm: '/ በወር',
    featuresEn: [
      'Unlimited live voice translation (9 languages)',
      'Ad-free experience across all rooms',
      'Official "Plus" profile verification badge'
    ],
    featuresAm: [
      'ያልተገደበ የ9-ቋንቋ ቀጥታ የድምፅ ትርጉም',
      'ያለምንም ማስታወቂያ ንጹህ አገልግሎት',
      'የ"Plus" ፕሮፋይል መለያ ባጅ'
    ]
  },
  {
    id: 'vip',
    nameEn: 'Oneworld VIP',
    nameAm: 'Oneworld VIP ልዩ አባልነት',
    priceETB: 1100,
    priceUSD: 9.99,
    periodLabelEn: '/ month',
    periodLabelAm: '/ በወር',
    featuresEn: [
      'Create private HD video rooms anytime',
      'Promote products in Room 9 (World Market)',
      'Auto HD video quality & Golden VIP Crown badge'
    ],
    featuresAm: [
      'የግል HD የቪዲዮ አዳራሾችን የመክፈት መብት',
      'በቤት 9 (ገበያ) ምርቶችን ከፊት ማስተዋወቅ',
      'Auto HD ቪዲዮ ጥራት እና የወርቅ VIP አክሊል ባጅ'
    ]
  }
];

interface BankingWalletProps {
  balanceOWC: number;
  bonusOWC?: number;
  earnedGiftOWC: number;
  vipTier: VipTier;
  vipExpiresAt?: string | null;
  royaltyPoints: number;
  creatorTier?: CreatorTierInfo;
  referralInfo?: WalletReferralInfo;
  autoPayoutConfig?: AutoPayoutConfig & { nextFridayISO?: string };
  currentLang?: string;
  onCoinsPurchased: (coinsOWC: number, priceETB: number, gatewayLabel: string, pkgId?: string) => void;
  onVipUpgraded: (tier: 'plus' | 'vip', priceETB: number, gatewayLabel: string) => void;
  onCreatorWithdraw: (
    coinsOWC: number,
    method: CreatorPayoutMethod,
    accountDetail: string,
    currency: WalletCurrency,
    coHostAccount?: string,
    coHostPercent?: number
  ) => boolean;
  onConvertRoyalties: (points: number) => void;
  onWalletSynced?: (wallet: any) => void;
  onShowToast?: (msg: string) => void;
}

const detectDefaultRegion = (): 'ET' | 'INTL' => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz === 'Africa/Addis_Ababa') return 'ET';
    const langs = typeof navigator !== 'undefined' ? [navigator.language, ...(navigator.languages || [])] : [];
    for (const l of langs) {
      if (!l) continue;
      const lower = l.toLowerCase();
      if (lower.startsWith('am') || lower.startsWith('om') || lower.startsWith('ti') || lower.endsWith('-et')) {
        return 'ET';
      }
    }
  } catch {}
  return 'INTL';
};

type WalletTab = 'topup' | 'vip' | 'withdraw' | 'history';

export const BankingWallet: React.FC<BankingWalletProps> = ({
  balanceOWC,
  bonusOWC = 0,
  earnedGiftOWC,
  vipTier,
  vipExpiresAt,
  royaltyPoints,
  creatorTier,
  referralInfo,
  autoPayoutConfig,
  currentLang = 'am',
  onCoinsPurchased,
  onVipUpgraded,
  onCreatorWithdraw,
  onConvertRoyalties,
  onWalletSynced,
  onShowToast
}) => {
  const isAm = currentLang === 'am';

  // Compute Performance Tier fallback if not yet synced
  const effectiveTier: CreatorTierInfo = creatorTier || (
    vipTier === 'vip' || earnedGiftOWC >= 200000
      ? {
          id: 'vip_gold',
          labelEn: 'VIP Gold Creator (80/20)',
          labelAm: 'የወርቅ VIP ፈጣሪ (80/20)',
          creatorPercent: 80,
          platformPercent: 20
        }
      : vipTier === 'plus' || earnedGiftOWC >= 50000
      ? {
          id: 'plus_silver',
          labelEn: 'Silver / Plus Creator (75/25)',
          labelAm: 'የብር / Plus ፈጣሪ (75/25)',
          creatorPercent: 75,
          platformPercent: 25,
          nextTierLabelEn: 'VIP Gold (80%)',
          nextTierLabelAm: 'ወርቅ VIP (80%)',
          nextTierTargetOWC: 200000
        }
      : {
          id: 'standard',
          labelEn: 'Standard Creator (70/30)',
          labelAm: 'መደበኛ ፈጣሪ (70/30)',
          creatorPercent: 70,
          platformPercent: 30,
          nextTierLabelEn: 'Silver / Plus (75%)',
          nextTierLabelAm: 'ብር / Plus (75%)',
          nextTierTargetOWC: 50000
        }
  );

  // Geo-Location Region (ET vs INTL) & Currency Display Toggle
  const [userRegion, setUserRegion] = useState<'ET' | 'INTL'>(() => detectDefaultRegion());
  const [displayCurrency, setDisplayCurrency] = useState<WalletCurrency>(() =>
    detectDefaultRegion() === 'ET' ? 'ETB' : 'USD'
  );
  const [activeTab, setActiveTab] = useState<WalletTab>('topup');
  const [transactions, setTransactions] = useState<TransactionRecord[]>(INITIAL_TRANSACTIONS);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Checkout Modal State
  const [checkoutItem, setCheckoutItem] = useState<
    | { kind: 'coins'; pkg: CoinPackage }
    | { kind: 'vip'; plan: VipMembershipPlan }
    | null
  >(null);
  const [selectedGateway, setSelectedGateway] = useState<PaymentRegionGateway>(() =>
    detectDefaultRegion() === 'ET' ? 'chapa' : 'lemonsqueezy'
  );
  const [chapaChannel, setChapaChannel] = useState<'telebirr' | 'cbe_birr' | 'awash' | 'abyssinia' | 'amole'>('telebirr');
  const [intlChannel, setIntlChannel] = useState<'visa' | 'mastercard' | 'apple_pay' | 'google_pay' | 'paypal'>('visa');
  const [cryptoChannel, setCryptoChannel] = useState<'usdt_trc20' | 'btc'>('usdt_trc20');
  const [directP2pChannel, setDirectP2pChannel] = useState<'telebirr_p2p' | 'cbe_p2p' | 'bank_p2p'>('telebirr_p2p');
  const [directReceiptRef, setDirectReceiptRef] = useState<string>('');
  const [isTestMode, setIsTestMode] = useState<boolean>(true);
  const [isProcessingCheckout, setIsProcessingCheckout] = useState<boolean>(false);
  const [externalCheckoutLink, setExternalCheckoutLink] = useState<{ url: string; label: string; reference: string } | null>(null);
  const [pendingPaypalOrder, setPendingPaypalOrder] = useState<{ orderId: string; approveUrl: string | null } | null>(null);
  const [p2pInfo, setP2pInfo] = useState<{
    configured: boolean;
    cbeAccount: string;
    cbeName: string;
    telebirrPhone: string;
    telebirrName: string;
    supportEmail?: string;
  } | null>(null);

  useEffect(() => {
    setExternalCheckoutLink(null);
    setPendingPaypalOrder(null);
    if (userRegion === 'ET') {
      if (selectedGateway !== 'chapa' && selectedGateway !== 'direct_p2p') {
        setSelectedGateway('chapa');
      }
    } else if (selectedGateway === 'chapa' || selectedGateway === 'direct_p2p') {
      setSelectedGateway('lemonsqueezy');
    }
  }, [userRegion, checkoutItem]);

  useEffect(() => {
    if (!checkoutItem || userRegion !== 'ET') return;
    let cancelled = false;
    const token = getStoredSessionToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(getApiUrl('/api/wallet/p2p-instructions'), {
      credentials: 'include',
      headers
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setP2pInfo(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [checkoutItem, userRegion]);

  // Referral Binding State
  const [refCodeInput, setRefCodeInput] = useState<string>('');
  const [isBindingRef, setIsBindingRef] = useState<boolean>(false);
  const [copiedRefCode, setCopiedRefCode] = useState<boolean>(false);

  // Withdraw Tab State (Minimum 10,000 OWC = $10 / 1,200 ETB)
  const [withdrawCoinsInput, setWithdrawCoinsInput] = useState<number>(Math.max(10000, earnedGiftOWC >= 10000 ? earnedGiftOWC : 10000));
  const [payoutMethod, setPayoutMethod] = useState<CreatorPayoutMethod>('telebirr');
  const [payoutAccount, setPayoutAccount] = useState<string>('');
  const [isProcessingWithdraw, setIsProcessingWithdraw] = useState<boolean>(false);

  // Co-Host / Moderator Split State
  const [coHostEnabled, setCoHostEnabled] = useState<boolean>(false);
  const [coHostAccount, setCoHostAccount] = useState<string>('');
  const [coHostPercent, setCoHostPercent] = useState<number>(20);

  // 24/7 Default Instant Payout Account Preferences
  const [autoEnabled, setAutoEnabled] = useState<boolean>(Boolean(autoPayoutConfig?.enabled));
  const [autoMethod, setAutoMethod] = useState<CreatorPayoutMethod>(autoPayoutConfig?.method || 'telebirr');
  const [autoAccount, setAutoAccount] = useState<string>(autoPayoutConfig?.accountDetail || '');
  const [isSavingAutoPayout, setIsSavingAutoPayout] = useState<boolean>(false);

  useEffect(() => {
    if (autoPayoutConfig) {
      setAutoEnabled(Boolean(autoPayoutConfig.enabled));
      if (autoPayoutConfig.method) setAutoMethod(autoPayoutConfig.method);
      if (autoPayoutConfig.accountDetail !== undefined) setAutoAccount(autoPayoutConfig.accountDetail);
    }
  }, [autoPayoutConfig]);

  const notify = (msg: string) => {
    setStatusNotice(msg);
    onShowToast?.(msg);
    setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 5000);
  };

  // Rate: 1,000 OWC = $1.00 USD / dynamic ETB per USD
  const formatConverted = (coins: number, currency: WalletCurrency = displayCurrency) => {
    if (currency === 'USD') {
      return `$${(coins / 1000).toFixed(2)} USD`;
    }
    return `${Math.round(coins * ENV_CONFIG.ETB_PER_OWC).toLocaleString()} ETB (ብር)`;
  };

  const formatPackagePrice = (priceETB: number, priceUSD: number) => {
    if (displayCurrency === 'USD') {
      return `$${priceUSD.toFixed(2)} USD`;
    }
    return `${priceETB.toLocaleString()} ETB (ብር)`;
  };

  const hasValidLemonSqueezyUrl =
    typeof ENV_CONFIG.LEMONSQUEEZY_STORE_URL === 'string' &&
    /^https:\/\/[a-z0-9.-]+/i.test(ENV_CONFIG.LEMONSQUEEZY_STORE_URL.trim());

  const handleConfirmCheckout = async () => {
    if (!checkoutItem) return;
    setIsProcessingCheckout(true);

    const subMethod =
      selectedGateway === 'chapa'
        ? chapaChannel
        : selectedGateway === 'lemonsqueezy'
        ? intlChannel
        : selectedGateway === 'nowpayments'
        ? cryptoChannel
        : directP2pChannel;

    const cleanRef = directReceiptRef.trim();
    const gatewayLabel =
      selectedGateway === 'chapa'
        ? `Chapa (${chapaChannel.toUpperCase()})`
        : selectedGateway === 'lemonsqueezy'
        ? `Lemon Squeezy / Stripe (${intlChannel.toUpperCase()})`
        : selectedGateway === 'nowpayments'
        ? `NOWPayments (${cryptoChannel.toUpperCase()})`
        : `Direct P2P (${directP2pChannel.toUpperCase()}${cleanRef ? ` · ${cleanRef}` : ''})`;

    try {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const bodyPayload =
        checkoutItem.kind === 'coins'
          ? {
              itemType: 'coins',
              packageId: checkoutItem.pkg.id,
              gateway: selectedGateway,
              subMethod,
              receiptRef: selectedGateway === 'direct_p2p' ? cleanRef : undefined,
              simulatedTest: selectedGateway === 'direct_p2p' ? false : isTestMode
            }
          : {
              itemType: 'vip',
              vipTier: checkoutItem.plan.id,
              gateway: selectedGateway,
              subMethod,
              receiptRef: selectedGateway === 'direct_p2p' ? cleanRef : undefined,
              simulatedTest: selectedGateway === 'direct_p2p' ? false : isTestMode
            };



      let serverCompleted = false;
      try {
        const res = await fetch(getApiUrl('/api/wallet/checkout'), {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify(bodyPayload)
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.status === 'redirect' && typeof data.checkoutUrl === 'string' && /^https:\/\//i.test(data.checkoutUrl)) {
          setExternalCheckoutLink({
            url: data.checkoutUrl,
            label: gatewayLabel,
            reference: String(data.reference || '')
          });
          notify(
            isAm
              ? `🌐 የ${gatewayLabel} የክፍያ ገጽ ተዘጋጅቷል — ከታች ያለውን ሊንክ በመክፈት ክፍያውን ያጠናቅቁ (${data.reference})።`
              : `🌐 ${gatewayLabel} checkout ready — open the secure payment link below (${data.reference}).`
          );
          setIsProcessingCheckout(false);
          return;
        }
        if (res.ok && data?.status === 'paypal_order' && data?.orderId) {
          setPendingPaypalOrder({
            orderId: String(data.orderId),
            approveUrl: typeof data.approveUrl === 'string' ? data.approveUrl : null
          });
          notify(
            isAm
              ? `🌐 የPayPal ትዕዛዝ (${data.orderId}) ተፈጥሯል። ከከፈሉ በኋላ "Verify & Capture PayPal" ይጫኑ።`
              : `🌐 PayPal order created (${data.orderId}). Approve in PayPal then click Verify & Capture.`
          );
          setIsProcessingCheckout(false);
          return;
        }
        if (res.ok && data?.status === 'pending_verification') {
          const pendingTx: TransactionRecord = {
            id: data?.transaction?.id || `P2P-${Date.now().toString().slice(-6)}`,
            date: isAm ? 'አሁን (Pending)' : 'Pending Verification',
            type: 'DEPOSIT',
            descriptionAm:
              checkoutItem.kind === 'coins'
                ? `${checkoutItem.pkg.nameAm} — ${checkoutItem.pkg.totalCoins.toLocaleString()} OWC (${gatewayLabel})`
                : `${checkoutItem.plan.nameAm} — ${gatewayLabel}`,
            amount: 0,
            currency: displayCurrency,
            status: 'በሂደት ላይ (Processing)'
          };
          setTransactions((prev) => [pendingTx, ...prev]);
          setDirectReceiptRef('');
          notify(
            isAm
              ? `⏳ የDirect P2P ደረሰኝ ቁጥር (${cleanRef}) ለአስተዳዳሪ ማረጋገጫ ተመዝግቧል። ከተረጋገጠ በኋላ OWC/VIP ይገባል።`
              : `⏳ Direct P2P receipt (${cleanRef}) recorded for admin verification. Credits apply once verified.`
          );
          setCheckoutItem(null);
          setIsProcessingCheckout(false);
          return;
        }
        if (!res.ok) {
          notify(`⚠️ ${data?.error || (isAm ? 'ክፍያው አልተሳካም።' : 'Checkout could not be completed.')}`);
          setIsProcessingCheckout(false);
          return;
        }
        if (res.ok && data?.wallet) {
          onWalletSynced?.(data.wallet);
          serverCompleted = true;
        }
      } catch {
        if (!isTestMode || selectedGateway === 'direct_p2p') {
          notify(
            isAm
              ? '⚠️ ከሰርቨር ጋር መገናኘት አልተቻለም። እውነተኛ ክፍያ ለማረጋገጥ ኢንተርኔት ያስፈልጋል።'
              : '⚠️ Unable to reach payment server. Live verification requires network connectivity.'
          );
          setIsProcessingCheckout(false);
          return;
        }
      }

      if (!serverCompleted && (!isTestMode || selectedGateway === 'direct_p2p')) {
        setIsProcessingCheckout(false);
        return;
      }

      if (checkoutItem.kind === 'coins') {
        if (!serverCompleted) {
          onCoinsPurchased(checkoutItem.pkg.totalCoins, checkoutItem.pkg.priceETB, gatewayLabel, checkoutItem.pkg.id);
        } else {
          onShowToast?.(
            `✅ +${checkoutItem.pkg.totalCoins.toLocaleString()} OWC (${checkoutItem.pkg.nameEn}) via ${gatewayLabel}!`
          );
        }
        const tx: TransactionRecord = {
          id: `OWC-${Date.now().toString().slice(-6)}`,
          date: isAm ? 'አሁን (Just now)' : 'Just now',
          type: 'DEPOSIT',
          descriptionAm: `${checkoutItem.pkg.nameAm} — +${checkoutItem.pkg.totalCoins.toLocaleString()} OWC (${gatewayLabel})`,
          amount: checkoutItem.pkg.totalCoins,
          currency: displayCurrency,
          status: 'የተጠናቀቀ (Completed)'
        };
        setTransactions((prev) => [tx, ...prev]);
        notify(
          isAm
            ? `🎉 +${checkoutItem.pkg.totalCoins.toLocaleString()} OWC ወደ ቦርሳዎ ገብቷል! (${gatewayLabel})`
            : `🎉 +${checkoutItem.pkg.totalCoins.toLocaleString()} OWC credited to your wallet via ${gatewayLabel}!`
        );
      } else {
        const planTier = checkoutItem.plan.id as 'plus' | 'vip';
        if (!serverCompleted) {
          onVipUpgraded(planTier, checkoutItem.plan.priceETB, gatewayLabel);
        } else {
          onShowToast?.(`👑 ${checkoutItem.plan.nameEn} Activated via ${gatewayLabel}!`);
        }
        const tx: TransactionRecord = {
          id: `VIP-${Date.now().toString().slice(-6)}`,
          date: isAm ? 'አሁን (Just now)' : 'Just now',
          type: 'EARNING',
          descriptionAm: `${checkoutItem.plan.nameAm} — ${gatewayLabel}`,
          amount: checkoutItem.plan.priceETB,
          currency: displayCurrency,
          status: 'የተጠናቀቀ (Completed)'
        };
        setTransactions((prev) => [tx, ...prev]);
        notify(
          isAm
            ? `👑 ${checkoutItem.plan.nameAm} አባልነትዎ በተሳካ ሁኔታ ነቅቷል!`
            : `👑 ${checkoutItem.plan.nameEn} membership activated!`
        );
      }

      confetti({ particleCount: 65, spread: 70, origin: { y: 0.6 } });
      setCheckoutItem(null);
    } finally {
      setIsProcessingCheckout(false);
    }
  };

  const handleCapturePaypalOrder = async () => {
    if (!pendingPaypalOrder?.orderId) return;
    setIsProcessingCheckout(true);
    try {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(getApiUrl('/api/payments/paypal/capture-order'), {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ orderId: pendingPaypalOrder.orderId })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.wallet) {
        onWalletSynced?.(data.wallet);
        setPendingPaypalOrder(null);
        setCheckoutItem(null);
        confetti({ particleCount: 65, spread: 70, origin: { y: 0.6 } });
        notify(isAm ? '🎉 የPayPal ክፍያዎ ተረጋግጦ ገብቷል!' : '🎉 PayPal payment captured and credited!');
      } else {
        notify(`⚠️ ${data?.error || 'PayPal capture pending approval.'}`);
      }
    } catch {
      notify(isAm ? '⚠️ የPayPal ማረጋገጫ አልተሳካም።' : '⚠️ Unable to reach PayPal capture endpoint.');
    } finally {
      setIsProcessingCheckout(false);
    }
  };

  const handleBindReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = refCodeInput.trim();
    if (clean.length < 3) {
      notify(isAm ? '⚠️ እባክዎ ትክክለኛ የግብዣ ኮድ ያስገቡ።' : '⚠️ Please enter a valid referral code.');
      return;
    }
    setIsBindingRef(true);
    try {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(getApiUrl('/api/wallet/referral/bind'), {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ code: clean })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.wallet) {
        onWalletSynced?.(data.wallet);
        setRefCodeInput('');
        notify(isAm ? '✅ የግብዣ ኮድ ተያይዟል! ለ90 ቀናት 5% ከመድረኩ ድርሻ ይሰላል።' : '✅ Referral code bound for 90-day 5% platform reward!');
      } else {
        notify(`⚠️ ${data?.error || 'Referral binding failed'}`);
      }
    } catch {
      notify(isAm ? '⚠️ ከሰርቨር ጋር መገናኘት አልተቻለም።' : '⚠️ Network error while binding referral.');
    } finally {
      setIsBindingRef(false);
    }
  };

  const handleSaveAutoPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (autoEnabled && autoAccount.trim().length < 4) {
      notify(isAm ? '⚠️ ለ24/7 ፈጣን ክፍያ ትክክለኛ አካውንት ያስገቡ።' : '⚠️ Enter a valid account for 24/7 instant payout.');
      return;
    }
    setIsSavingAutoPayout(true);
    try {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(getApiUrl('/api/wallet/auto-payout'), {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          enabled: autoEnabled,
          method: autoMethod,
          accountDetail: autoAccount.trim()
        })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.wallet) {
        onWalletSynced?.(data.wallet);
        notify(
          autoEnabled
            ? isAm
              ? `✅ ነባሪ የ24/7 ፈጣን ክፍያ አካውንትዎ ተቀምጧል (≥ 10,000 OWC)።`
              : `✅ Default 24/7 Instant Payout account saved (≥ 10,000 OWC).`
            : isAm
            ? '⏸️ ነባሪ የ24/7 ፈጣን ክፍያ ምርጫ ቆሟል።'
            : '⏸️ Saved 24/7 payout preference paused.'
        );
      } else {
        notify(`⚠️ ${data?.error || 'Could not save 24/7 payout setting'}`);
      }
    } catch {
      notify(isAm ? '⚠️ ከሰርቨር ጋር መገናኘት አልተቻለም።' : '⚠️ Network error saving 24/7 payout setting.');
    } finally {
      setIsSavingAutoPayout(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const coinsToWithdraw = Math.round(Number(withdrawCoinsInput) || 0);
    if (coinsToWithdraw < 10000) {
      notify(
        isAm
          ? '⚠️ ዝቅተኛው የገቢ ማውጫ መጠን 10,000 OWC ($10 USD / 1,200 ETB) ነው።'
          : '⚠️ Minimum withdrawal threshold is 10,000 OWC ($10 USD / 1,200 ETB).'
      );
      return;
    }
    if (coinsToWithdraw > 500000) {
      notify(
        isAm
          ? '⚠️ በ24 ሰዓት ውስጥ ከፍተኛው የገቢ ማውጫ ገደብ 500,000 OWC ነው።'
          : '⚠️ Maximum daily withdrawal limit is 500,000 OWC per 24 hours.'
      );
      return;
    }
    if (earnedGiftOWC < coinsToWithdraw) {
      notify(
        isAm
          ? `⚠️ በቂ የተከማቸ የስጦታ OWC የለዎትም። አሁን ያለዎት፡ ${earnedGiftOWC.toLocaleString()} OWC`
          : `⚠️ Insufficient earned gift coins. Available: ${earnedGiftOWC.toLocaleString()} OWC`
      );
      return;
    }
    if (!payoutAccount.trim() || payoutAccount.trim().length < 4) {
      notify(
        isAm
          ? '⚠️ እባክዎ ትክክለኛ የቴሌብር፣ የባንክ ወይም የPayoneer አካውንት ያስገቡ።'
          : '⚠️ Please enter a valid Telebirr, Bank Account, or Payoneer ID.'
      );
      return;
    }
    if (coHostEnabled && coHostAccount.trim().length < 3) {
      notify(
        isAm
          ? '⚠️ የCo-Host ስልክ ቁጥር ወይም ኮድ ያስገቡ (ወይም Co-Host Split ያጥፉ)።'
          : '⚠️ Please enter the Co-Host phone or referral code (or disable Co-Host split).'
      );
      return;
    }

    setIsProcessingWithdraw(true);
    try {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      let syncedServer = false;
      let serverMeta: any = null;
      try {
        const res = await fetch(getApiUrl('/api/wallet/creator-withdraw'), {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            coinsOWC: coinsToWithdraw,
            method: payoutMethod,
            accountDetail: payoutAccount.trim(),
            currency: displayCurrency,
            coHostAccount: coHostEnabled ? coHostAccount.trim() : undefined,
            coHostPercent: coHostEnabled ? coHostPercent : 0
          })
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.wallet) {
          onWalletSynced?.(data.wallet);
          serverMeta = { ...(data?.meta || {}), status: data?.status || 'pending_review' };
          syncedServer = true;
        } else if (res.status === 400 || res.status === 403 || res.status === 409 || res.status === 429) {
          notify(`⚠️ ${data?.error || 'Withdrawal rejected'}`);
          setIsProcessingWithdraw(false);
          return;
        }
      } catch {
        // Fallback to local withdrawal handler
      }

      if (!syncedServer) {
        const ok = onCreatorWithdraw(
          coinsToWithdraw,
          payoutMethod,
          payoutAccount.trim(),
          displayCurrency,
          coHostEnabled ? coHostAccount.trim() : undefined,
          coHostEnabled ? coHostPercent : 0
        );
        if (!ok) {
          setIsProcessingWithdraw(false);
          return;
        }
      }

      const usedCreatorPct = serverMeta?.creatorPercent || effectiveTier.creatorPercent;
      const usedCoHostPct = coHostEnabled ? Math.min(25, coHostPercent) : 0;
      const hostPct = Math.max(10, usedCreatorPct - usedCoHostPct);
      const hostCoins = Math.round(coinsToWithdraw * (hostPct / 100));
      const coHostCoins = coHostEnabled ? Math.round(coinsToWithdraw * (usedCoHostPct / 100)) : 0;
      const platformCoins = Math.max(0, coinsToWithdraw - hostCoins - coHostCoins);
      const methodLabel =
        payoutMethod === 'telebirr'
          ? 'Telebirr'
          : payoutMethod === 'ethiopian_bank'
          ? 'Ethiopian Bank Transfer'
          : 'Payoneer';

      const isPendingReview = !serverMeta || serverMeta?.status === 'pending_review';
      const newTx: TransactionRecord = {
        id: `PAY-${Date.now().toString().slice(-6)}`,
        date: isAm ? 'አሁን (Just now)' : 'Just now',
        type: 'WITHDRAW',
        descriptionAm: `Creator Payout (${methodLabel}: ${payoutAccount.trim()}) — ${hostPct}% Host: ${hostCoins.toLocaleString()} OWC${coHostCoins > 0 ? ` + ${usedCoHostPct}% Co-Host: ${coHostCoins.toLocaleString()} OWC` : ''} / ${effectiveTier.platformPercent}% Fee: ${platformCoins.toLocaleString()} OWC`,
        amount: -coinsToWithdraw,
        currency: displayCurrency,
        status: isPendingReview ? 'በሂደት ላይ (Processing)' : 'የተጠናቀቀ (Completed)',
        netAmount: hostCoins
      };
      setTransactions((prev) => [newTx, ...prev]);
      setPayoutAccount('');
      confetti({ particleCount: 55, spread: 60, origin: { y: 0.6 } });
      notify(
        isAm
          ? `⏳ የ${hostCoins.toLocaleString()} OWC (${hostPct}% ድርሻ = ${formatConverted(hostCoins)}) የማውጣት ጥያቄዎ ተመዝግቧል። በ24 ሰዓት ውስጥ ተረጋግጦ ወደ ${methodLabel} ይከፈላል።`
          : `⏳ Payout request for ${hostCoins.toLocaleString()} OWC (${hostPct}% = ${formatConverted(hostCoins)}) queued. Verified & paid to ${methodLabel} within 24 hours.`
      );
    } finally {
      setIsProcessingWithdraw(false);
    }
  };

  const activeCoHostPct = coHostEnabled ? Math.min(25, coHostPercent) : 0;
  const activeHostPct = Math.max(10, effectiveTier.creatorPercent - activeCoHostPct);
  const hostSharePreviewCoins = Math.round((withdrawCoinsInput || 0) * (activeHostPct / 100));
  const coHostSharePreviewCoins = coHostEnabled ? Math.round((withdrawCoinsInput || 0) * (activeCoHostPct / 100)) : 0;
  const platformFeePreviewCoins = Math.max(0, (withdrawCoinsInput || 0) - hostSharePreviewCoins - coHostSharePreviewCoins);

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-6">
      {/* Inline Status Notification */}
      {statusNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 text-xs font-bold flex items-center justify-between gap-3 shadow-lg">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-emerald-300 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Banner with Currency Display Toggle */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 bg-gradient-to-r from-[#141b2d] via-[#1c1812] to-[#101626] border border-amber-500/35 p-5 rounded-2xl shadow-xl">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/20 shrink-0">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                Oneworld Global Wallet & Coin System
              </h2>
              <p className="text-xs text-amber-300 font-bold">
                ቦርሳ እና ዓለም አቀፍ ክፍያ (ETB & USD Dual-Currency)
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-400 pt-1">
            {isAm
              ? 'ህጋዊ የOneworld Coins (OWC) ሥርዓት · ተመን፦ 1,000 OWC = $1.00 USD / 120 ETB (ብር)'
              : 'Compliant Oneworld Coins (OWC) Economy · Exchange Rate: 1,000 OWC = $1.00 USD / 120 ETB'}
          </p>
        </div>

        {/* Region & Currency Display Switcher */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 shrink-0 flex-wrap">
          <div className="inline-flex p-1 rounded-xl bg-slate-950 border border-slate-700/80 shadow-inner">
            <button
              type="button"
              onClick={() => {
                setUserRegion('ET');
                setDisplayCurrency('ETB');
              }}
              className={`px-3 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                userRegion === 'ET'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <span>🇪🇹</span>
              <span>{isAm ? 'ኢትዮጵያ (ET)' : 'Ethiopia (ET)'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setUserRegion('INTL');
                setDisplayCurrency('USD');
              }}
              className={`px-3 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                userRegion === 'INTL'
                  ? 'bg-sky-400 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <span>🌍</span>
              <span>{isAm ? 'ውጭ ሀገር (INTL)' : 'International'}</span>
            </button>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-slate-950 border border-slate-700/80 shadow-inner">
            <button
              type="button"
              onClick={() => setDisplayCurrency('ETB')}
              className={`px-3.5 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                displayCurrency === 'ETB'
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <span>🇪🇹</span>
              <span>ETB (ብር)</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayCurrency('USD')}
              className={`px-3.5 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                displayCurrency === 'USD'
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <span>🌍</span>
              <span>USD ($)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Summary Cards (Coins, Earned Gift Coins, VIP Status, Royalty Points) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Primary Universal Coin Balance */}
        <div className="p-5 bg-gradient-to-br from-[#161c2e] to-[#0f1422] border border-amber-500/40 rounded-2xl shadow-xl flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">
              {isAm ? 'ዋና የሳንቲም ቀሪ (Balance)' : 'Oneworld Coins Balance'}
            </span>
            <div className="w-7 h-7 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
              <Coins className="w-4 h-4 text-amber-400" />
            </div>
          </div>
          <div>
            <div className="text-2xl font-black text-white flex items-baseline gap-1.5 tabular-nums">
              <span>{balanceOWC.toLocaleString()}</span>
              <span className="text-sm font-black text-amber-400">OWC</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-semibold">
              Oneworld Coins · ≈ {formatConverted(balanceOWC)}
            </p>
            {bonusOWC > 0 && (
              <p className="text-[10px] text-amber-300/90 mt-0.5 font-semibold">
                {isAm
                  ? `ቦነስ: ${bonusOWC.toLocaleString()} OWC (ለስጦታ ብቻ — ወደ ገንዘብ አይቀየርም)`
                  : `Bonus: ${bonusOWC.toLocaleString()} OWC (giftable, non-withdrawable)`}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('topup')}
            className="text-[11px] font-black text-amber-400 hover:text-amber-300 text-left cursor-pointer"
          >
            + {isAm ? 'ሳንቲም ይግዙ (Top-Up OWC)' : 'Buy More OWC Coins'} →
          </button>
        </div>

        {/* 2. Earned Gift Coins (Creator Payout Pool) */}
        <div className="p-5 bg-[#101626] border border-slate-800 rounded-2xl shadow-xl flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
              {isAm ? 'የተገኙ የስጦታ ሳንቲሞች' : 'Earned Gift Coins'}
            </span>
            <Gift className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <div className="text-2xl font-black text-emerald-300 tabular-nums">
              {earnedGiftOWC.toLocaleString()} <span className="text-sm font-bold text-slate-400">OWC</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {isAm
                ? '70% ለፈጣሪ / 30% ለመድረክ (Plus 75% · VIP Gold 80%)'
                : '70% Creator / 30% Platform (Plus 75% · VIP Gold 80%)'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('withdraw')}
            className="text-[11px] font-black text-emerald-400 hover:text-emerald-300 text-left cursor-pointer"
          >
            {isAm ? 'ገቢ አውጣ (Withdraw)' : 'Withdraw Creator Earnings'} →
          </button>
        </div>

        {/* 3. VIP Membership Tier */}
        <div className="p-5 bg-[#101626] border border-slate-800 rounded-2xl shadow-xl flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
              {isAm ? 'የአባልነት ደረጃ (VIP Tier)' : 'Membership Status'}
            </span>
            <Crown className={`w-4 h-4 ${vipTier === 'vip' ? 'text-amber-400' : vipTier === 'plus' ? 'text-sky-400' : 'text-slate-400'}`} />
          </div>
          <div>
            <div className="text-xl font-black text-white flex items-center gap-2">
              {vipTier === 'vip' ? (
                <span className="text-amber-300">👑 Oneworld VIP</span>
              ) : vipTier === 'plus' ? (
                <span className="text-sky-300">⭐ Oneworld Plus</span>
              ) : (
                <span>{isAm ? 'ነጻ አባል (Free Member)' : 'Free Member'}</span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {vipTier === 'free'
                ? isAm
                  ? 'ያልተገደበ የ9-ቋንቋ ቀጥታ ትርጉም'
                  : 'Unlimited live 9-language translation'
                : vipExpiresAt
                ? `${isAm ? 'ያልተገደበ · እስከ' : 'Unlimited · Active thru'} ${new Date(vipExpiresAt).toLocaleDateString()}`
                : isAm
                ? 'ያልተገደበ የ9-ቋንቋ ትርጉም'
                : 'Unlimited live translation'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('vip')}
            className="text-[11px] font-black text-amber-400 hover:text-amber-300 text-left cursor-pointer"
          >
            {vipTier === 'vip'
              ? isAm
                ? 'የVIP ጥቅሞችን ይመልከቱ'
                : 'View VIP Perks'
              : isAm
              ? 'ወደ Plus / VIP አሳድግ'
              : 'Upgrade Membership'} →
          </button>
        </div>

        {/* 4. Activity Royalty Points */}
        <div className="p-5 bg-[#101626] border border-slate-800 rounded-2xl shadow-xl flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              {isAm ? 'የእንቅስቃሴ ሮያሊቲ ነጥቦች' : 'Activity Royalty Points'}
            </span>
            <Sparkles className="w-4 h-4 text-amber-400" />
          </div>
          <div>
            <div className="text-2xl font-black text-amber-300 tabular-nums">
              {royaltyPoints.toLocaleString()} <span className="text-sm font-semibold text-slate-400">pts</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {isAm ? 'በተሳትፎና ውይይት የሚገኝ ሽልማት' : 'Earned from active speaking & learning'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onConvertRoyalties(50)}
            disabled={royaltyPoints < 50}
            className="text-[11px] font-black text-amber-400 hover:text-amber-300 disabled:opacity-40 text-left cursor-pointer"
          >
            {isAm ? '50 ነጥብ → +50 OWC ቀይር' : 'Convert 50 pts → +50 OWC'} →
          </button>
        </div>
      </div>

      {/* Wallet Navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-[#0e1320] p-1.5 rounded-2xl border border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('topup')}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
            activeTab === 'topup'
              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow-md'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
          }`}
        >
          <Coins className="w-4 h-4 shrink-0" />
          <span>{isAm ? 'ሳንቲም ግዛ (Top-Up)' : 'Buy OWC Coins'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('vip')}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
            activeTab === 'vip'
              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow-md'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
          }`}
        >
          <Crown className="w-4 h-4 shrink-0" />
          <span>{isAm ? 'VIP አባልነት (VIP Memberships)' : 'VIP Memberships'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('withdraw')}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
            activeTab === 'withdraw'
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-md'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
          }`}
        >
          <ArrowUpRight className="w-4 h-4 shrink-0" />
          <span>{isAm ? 'ገንዘብ ማውጫ (Withdraw)' : 'Withdraw (Creator)'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
            activeTab === 'history'
              ? 'bg-slate-700 text-white shadow-md'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
          }`}
        >
          <History className="w-4 h-4 shrink-0" />
          <span>{isAm ? 'የግብይት መዝገብ (History)' : 'Transaction History'}</span>
        </button>
      </div>

      {/* TAB 1: COIN TOP-UP PACKAGES */}
      {activeTab === 'topup' && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <Coins className="w-5 h-5 text-amber-400" />
                <span>{isAm ? 'የሳንቲም መግዣ ፓኬጆች (Coin Top-Up Packages)' : 'Coin Top-Up Packages'}</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {isAm
                  ? `1,000 OWC = $1.00 USD / ${ENV_CONFIG.ETB_PER_USD} ETB · የቦነስ ሳንቲሞች ለስጦታ ያገለግላሉ ግን በፈጣሪ ገቢ ማውጫ ወደ ገንዘብ አይቀየሩም።`
                  : `1,000 OWC = $1.00 USD / ${ENV_CONFIG.ETB_PER_USD} ETB · Promotional bonus coins can be gifted in-app and are non-withdrawable.`}
              </p>
            </div>
            <div className="text-[11px] font-bold text-amber-300 bg-amber-950/40 border border-amber-500/30 px-3 py-1.5 rounded-xl w-fit">
              {displayCurrency === 'ETB' ? '🇪🇹 Displaying ETB (ብር)' : '🌍 Displaying USD ($)'}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {COIN_PACKAGES.map((pkg) => {
              const isPopular = pkg.id === 'popular';
              return (
                <div
                  key={pkg.id}
                  className={`relative p-5 rounded-2xl border flex flex-col justify-between space-y-4 transition-all ${
                    isPopular
                      ? 'bg-gradient-to-b from-amber-950/35 via-[#141a2c] to-[#101626] border-amber-400 shadow-xl shadow-amber-500/10 ring-1 ring-amber-400/30'
                      : 'bg-[#101626] border-slate-800 hover:border-amber-500/50 shadow-lg'
                  }`}
                >
                  {pkg.badgeEn && (
                    <div
                      className={`absolute -top-3 right-4 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wide shadow ${
                        isPopular
                          ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950'
                          : 'bg-emerald-950 text-emerald-300 border border-emerald-500/50'
                      }`}
                    >
                      {isPopular ? `⭐ Best Value · ${pkg.badgeAm}` : isAm ? pkg.badgeAm : pkg.badgeEn}
                    </div>
                  )}

                  <div className="space-y-3 pt-1">
                    <div className="text-xs font-extrabold text-slate-300">
                      {isAm ? pkg.nameAm : pkg.nameEn}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shadow-md shrink-0">
                        <Coins className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="text-2xl font-black text-white tabular-nums">
                          {pkg.totalCoins.toLocaleString()} <span className="text-sm text-amber-400">OWC</span>
                        </div>
                        {pkg.bonusCoins > 0 ? (
                          <span className="text-[11px] font-bold text-emerald-400">
                            {isAm
                              ? `(${pkg.baseCoins.toLocaleString()} + ${pkg.bonusCoins.toLocaleString()} ቦነስ)`
                              : `Includes +${pkg.bonusCoins.toLocaleString()} Bonus`}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {isAm ? 'መሰረታዊ ሳንቲም' : 'Standard Rate'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-800/90 flex items-baseline justify-between">
                      <span className="text-lg font-black text-amber-300 tabular-nums">
                        {formatPackagePrice(pkg.priceETB, pkg.priceUSD)}
                      </span>
                      <span className="text-[10px] text-slate-500 font-semibold">
                        {displayCurrency === 'ETB' ? `$${pkg.priceUSD.toFixed(2)}` : `${pkg.priceETB.toLocaleString()} ETB`}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCheckoutItem({ kind: 'coins', pkg })}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      isPopular
                        ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 text-slate-950 shadow-md shadow-amber-500/20'
                        : 'bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{isAm ? 'አሁን ግዛ (Buy Now)' : 'Buy Package'}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* 5% Referral Commission Card (90 Days from Platform 30% Share) */}
          <div className="p-5 rounded-2xl bg-gradient-to-r from-[#101c28] via-[#101626] to-[#1b1610] border border-emerald-500/35 shadow-xl grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-7 space-y-2">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-black uppercase">
                <Share2 className="w-4 h-4" />
                <span>{isAm ? '5% የግብዣ ኮሚሽን (90 ቀናት · ከመድረኩ 30% ድርሻ)' : '5% Referral Commission (90 Days · From Platform 30% Share)'}</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isAm
                  ? 'ጓደኛዎን በግብዣ ኮድዎ ሲጋብዙ የሚገዙት OWC ሳንቲም ወይም VIP ላይ 5% በቀጥታ ወደ OWC ቦርሳዎ ይገባል። የፈጣሪዎችን 70% ድርሻ አይነካም!'
                  : 'Invite creators & members with your code to earn 5% OWC on their coin & VIP purchases for 90 days, funded purely from the Platform 30% share.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="px-3 py-1.5 rounded-xl bg-slate-950 border border-amber-500/40 text-amber-300 font-mono text-xs font-black">
                  {referralInfo?.referralCode || 'OW-MEMBER'}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const code = referralInfo?.referralCode || '';
                    const url = typeof window !== 'undefined' ? `${window.location.origin}/?ref=${encodeURIComponent(code)}` : code;
                    try {
                      await navigator.clipboard.writeText(url);
                      setCopiedRefCode(true);
                      setTimeout(() => setCopiedRefCode(false), 2000);
                      notify(isAm ? '📋 የግብዣ ሊንክ ተቀድቷል!' : '📋 Referral invite link copied!');
                    } catch {}
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedRefCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{isAm ? 'የግብዣ ሊንክ ቅዳ' : 'Copy Invite Link'}</span>
                </button>
                <span className="text-[11px] text-emerald-300 font-bold">
                  {isAm
                    ? `የተጋበዙ፡ ${referralInfo?.referredUsersCount || 0} · የተገኘ ኮሚሽን፡ ${(referralInfo?.referralEarningsOWC || 0).toLocaleString()} OWC`
                    : `Referred: ${referralInfo?.referredUsersCount || 0} · Earned: ${(referralInfo?.referralEarningsOWC || 0).toLocaleString()} OWC`}
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              {referralInfo?.referredBy ? (
                <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs space-y-1">
                  <div className="font-black text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isAm ? 'የጋባዥ ኮድ ተያይዟል' : 'Referral Code Active'}</span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    {isAm ? 'የሚገዙት ግብይት ለጋባዥዎ 5% ቦነስ ይሰጣል።' : 'Your purchases reward your referrer 5% from Platform fee for 90 days.'}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleBindReferral} className="space-y-2">
                  <label className="block text-[11px] font-bold text-slate-300">
                    {isAm ? 'የጋበዘዎት ሰው ኮድ ካለዎት እዚህ ያስገቡ (Optional):' : 'Have a referrer code? Bind it here:'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={refCodeInput}
                      onChange={(e) => setRefCodeInput(e.target.value)}
                      placeholder="OW-XXXXXX"
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    <button
                      type="submit"
                      disabled={isBindingRef || !refCodeInput.trim()}
                      className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-black text-xs cursor-pointer"
                    >
                      {isBindingRef ? '...' : isAm ? 'አስገባ' : 'Bind'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: MONTHLY VIP MEMBERSHIP TIERS */}
      {activeTab === 'vip' && (
        <section className="space-y-4">
          <div>
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Crown className="w-5 h-5 text-amber-400" />
              <span>{isAm ? 'ወርሃዊ የVIP አባልነት ደረጃዎች (VIP Memberships)' : 'Monthly VIP Membership Tiers'}</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {isAm
                ? 'ያልተገደበ የቀጥታ ትርጉም፣ የግል የቪዲዮ አዳራሾች እና በቤት 9 (ገበያ) የማስተዋወቅ መብት ያግኙ'
                : 'Unlock unlimited 9-language translation, private HD rooms, Room 9 promotion, and verified badges'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {VIP_PLANS.map((plan) => {
              const isCurrent = vipTier === plan.id;
              const isVipPlan = plan.id === 'vip';
              const isPlusPlan = plan.id === 'plus';
              return (
                <div
                  key={plan.id}
                  className={`p-6 rounded-2xl border flex flex-col justify-between space-y-5 relative ${
                    isVipPlan
                      ? 'bg-gradient-to-b from-amber-950/35 via-[#151a2e] to-[#101626] border-amber-400 shadow-2xl shadow-amber-500/10'
                      : isPlusPlan
                      ? 'bg-gradient-to-b from-sky-950/25 to-[#101626] border-sky-500/40 shadow-xl'
                      : 'bg-[#101626] border-slate-800 shadow-lg'
                  }`}
                >
                  {isCurrent && (
                    <span className="absolute -top-3 right-4 px-3 py-1 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-black uppercase shadow">
                      {isAm ? '✓ የአሁኑ ደረጃዎ' : '✓ Current Plan'}
                    </span>
                  )}

                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                            isVipPlan
                              ? 'bg-amber-500 text-slate-950'
                              : isPlusPlan
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {isVipPlan ? <Crown className="w-5 h-5" /> : isPlusPlan ? <Star className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
                        </div>
                        <div>
                          <h4 className="text-sm font-black text-white">{isAm ? plan.nameAm : plan.nameEn}</h4>
                          <span className="text-[10px] text-slate-400">
                            {isAm ? plan.periodLabelAm : plan.periodLabelEn}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="py-2 border-y border-slate-800/80">
                      {plan.priceETB === 0 ? (
                        <div className="text-2xl font-black text-emerald-400">
                          {isAm ? 'ነጻ (Free)' : 'Free'}
                        </div>
                      ) : (
                        <div className="flex items-baseline gap-2">
                          <span className="text-2xl font-black text-white tabular-nums">
                            {displayCurrency === 'USD'
                              ? `$${plan.priceUSD.toFixed(2)}`
                              : `${plan.priceETB.toLocaleString()} ETB`}
                          </span>
                          <span className="text-xs text-slate-400 font-semibold">
                            / {isAm ? 'በወር' : 'mo'} ({displayCurrency === 'USD' ? `${plan.priceETB} ETB` : `$${plan.priceUSD}`})
                          </span>
                        </div>
                      )}
                    </div>

                    <ul className="space-y-2.5">
                      {(isAm ? plan.featuresAm : plan.featuresEn).map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-xs text-slate-200 leading-relaxed">
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              isVipPlan ? 'text-amber-400' : isPlusPlan ? 'text-sky-400' : 'text-emerald-400'
                            }`}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {plan.id === 'free' ? (
                    <div className="w-full py-2.5 px-4 rounded-xl bg-slate-900 border border-slate-800 text-center text-xs font-bold text-slate-400">
                      {isCurrent ? (isAm ? 'ነጻ አባልነት ንቁ ነው' : 'Active Base Plan') : isAm ? 'መሰረታዊ ደረጃ' : 'Included Base Tier'}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() => setCheckoutItem({ kind: 'vip', plan })}
                      className={`w-full py-3 px-4 rounded-xl text-xs font-black transition cursor-pointer disabled:opacity-60 disabled:cursor-default flex items-center justify-center gap-2 ${
                        isVipPlan
                          ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 text-slate-950 shadow-lg shadow-amber-500/20'
                          : 'bg-sky-500 hover:bg-sky-400 text-slate-950 shadow-lg'
                      }`}
                    >
                      <Crown className="w-4 h-4" />
                      <span>
                        {isCurrent
                          ? isAm
                            ? 'አባልነትዎ ንቁ ነው (Active)'
                            : 'Already Active'
                          : isAm
                          ? `ወደ ${plan.nameEn} አሳድግ`
                          : `Subscribe to ${plan.nameEn}`}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 3: CREATOR PAYOUT & GIFT REVENUE SPLIT (WITHDRAW) */}
      {activeTab === 'withdraw' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Performance Bonus Tier + Revenue Split + Weekly Auto-Payout */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[#101626] border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
              <div className="space-y-1">
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <Award className="w-5 h-5 text-emerald-400" />
                  <span>{isAm ? 'የፈጣሪ ገቢ ማውጫ (Creator Payout)' : 'Creator Gift Payout & Revenue Split'}</span>
                </h3>
                <p className="text-xs text-slate-400">
                  {isAm
                    ? `የአሁኑ የፈጣሪ ደረጃዎ፡ ${effectiveTier.creatorPercent}% ለእርስዎ / ${effectiveTier.platformPercent}% ለመድረክ (መነሻ 70/30 · Plus 75% · VIP 80%)`
                    : `Active tier: ${effectiveTier.creatorPercent}% Creator / ${effectiveTier.platformPercent}% Platform (Base 70/30 · Plus 75% · VIP 80%)`}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/35 space-y-2">
                <div className="text-[11px] font-bold text-slate-400 uppercase">
                  {isAm ? 'ለማውጣት ዝግጁ የሆኑ የስጦታ ሳንቲሞች' : 'Available Earned Gift Coins'}
                </div>
                <div className="text-3xl font-black text-emerald-400 tabular-nums">
                  {earnedGiftOWC.toLocaleString()} <span className="text-sm text-amber-400">OWC</span>
                </div>
                <div className="text-xs text-slate-300 font-semibold">
                  {isAm ? 'ጠቅላላ ዋጋ፡' : 'Gross Value:'} {formatConverted(earnedGiftOWC)}
                </div>
              </div>

              {/* Performance Bonus Tiers Card (70% -> 75% -> 80%) */}
              <div className="p-4 rounded-2xl bg-slate-950/90 border border-amber-500/35 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-black text-amber-300 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4" />
                    <span>{isAm ? effectiveTier.labelAm : effectiveTier.labelEn}</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-500/40 font-black">
                    {effectiveTier.creatorPercent}% / {effectiveTier.platformPercent}%
                  </span>
                </div>

                {effectiveTier.nextTierTargetOWC ? (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-400 font-bold">
                      <span>{isAm ? `ቀጣይ ደረጃ፡ ${effectiveTier.nextTierLabelAm}` : `Next: ${effectiveTier.nextTierLabelEn}`}</span>
                      <span>
                        {earnedGiftOWC.toLocaleString()} / {effectiveTier.nextTierTargetOWC.toLocaleString()} OWC
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-400 to-emerald-400"
                        style={{
                          width: `${Math.min(100, Math.round((earnedGiftOWC / effectiveTier.nextTierTargetOWC) * 100))}%`
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] font-bold text-amber-300">
                    👑 {isAm ? 'ከፍተኛው VIP Gold 80/20 ደረጃ ላይ ነዎት!' : 'Maximum VIP Gold 80/20 Tier Unlocked!'}
                  </div>
                )}

                {/* Dynamic 2-way or 3-way split bar */}
                <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden flex pt-0.5">
                  <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400" style={{ width: `${activeHostPct}%` }} />
                  {coHostEnabled && activeCoHostPct > 0 && (
                    <div className="h-full bg-sky-400" style={{ width: `${activeCoHostPct}%` }} />
                  )}
                  <div className="h-full bg-amber-500" style={{ width: `${effectiveTier.platformPercent}%` }} />
                </div>
                <div className="flex flex-wrap justify-between text-[10px] font-bold text-slate-400 gap-1">
                  <span className="text-emerald-400">{activeHostPct}% Host</span>
                  {coHostEnabled && activeCoHostPct > 0 && (
                    <span className="text-sky-300">{activeCoHostPct}% Co-Host</span>
                  )}
                  <span className="text-amber-400">{effectiveTier.platformPercent}% Platform</span>
                </div>
              </div>
            </div>

            {/* 24/7 Anytime Instant Payout Card */}
            <form
              onSubmit={handleSaveAutoPayout}
              className="bg-[#101626] border border-emerald-500/35 rounded-2xl p-5 space-y-3 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-white">
                  <Zap className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {isAm
                      ? '24/7 በፈለጉት ሰዓት ማውጣት ይቻላል'
                      : '24/7 Anytime Instant Payout'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoEnabled((v) => !v)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer transition ${
                    autoEnabled ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 border border-slate-700'
                  }`}
                >
                  {autoEnabled ? '24/7 SAVED' : 'DEFAULT'}
                </button>
              </div>
              <div className="px-3 py-2 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-[11px] font-bold text-emerald-300">
                {isAm
                  ? '24/7 ጥያቄ ያቅርቡ · በ24 ሰዓት ውስጥ ተረጋግጦ ይከፈላል (Min 10,000 OWC · Max 1x/24h · Max 500,000 OWC/24h)'
                  : '24/7 Request Anytime · Verified & Paid within 24h (Min 10,000 OWC · Max 1x/24h · Max 500,000 OWC/24h)'}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {isAm
                  ? '10,000 OWC የሞሉ ፈጣሪዎች በሳምንቱ ውስጥ በማንኛውም ሰዓት ጥያቄ ማቅረብ ይችላሉ፤ ክፍያው ለደህንነት ሲባል በ24 ሰዓት ውስጥ ተረጋግጦ ይከፈላል። (በ24 ሰዓት 1 ጊዜ · ከፍተኛ 500,000 OWC)'
                  : 'Creators reaching 10,000 OWC may submit payout requests anytime 24/7. Requests are verified and paid within 24 hours (max 1x / 24h, up to 500,000 OWC/day).'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={autoMethod}
                  onChange={(e) => setAutoMethod(e.target.value as CreatorPayoutMethod)}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-emerald-400"
                >
                  <option value="telebirr">Telebirr (ቴሌብር)</option>
                  <option value="ethiopian_bank">Ethiopian Bank</option>
                  <option value="payoneer">Payoneer</option>
                </select>
                <input
                  type="text"
                  value={autoAccount}
                  onChange={(e) => setAutoAccount(e.target.value)}
                  placeholder={autoMethod === 'telebirr' ? '+2519...' : 'Account / Email'}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <button
                type="submit"
                disabled={isSavingAutoPayout}
                className="w-full py-2 rounded-xl bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 text-emerald-300 border border-emerald-500/30 font-black text-xs transition cursor-pointer"
              >
                {isSavingAutoPayout
                  ? '...'
                  : isAm
                  ? 'ነባሪ የ24/7 ፈጣን ክፍያ አካውንት አስቀምጥ'
                  : 'Save Default 24/7 Payout Account'}
              </button>
            </form>
          </div>

          {/* Right Column: Payout Request Form with Co-Host Split */}
          <form
            onSubmit={handleWithdrawSubmit}
            className="lg:col-span-7 bg-[#101626] border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl h-fit"
          >
            <h4 className="text-sm font-black text-white">
              {isAm ? 'የወጪ መቀበያ መንገድ ይምረጡ (Select Payout Method)' : 'Request Creator Withdrawal'}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setPayoutMethod('telebirr')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                  payoutMethod === 'telebirr'
                    ? 'bg-emerald-950/60 border-emerald-400 text-white'
                    : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2 font-black text-xs">
                  <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Telebirr (ቴሌብር)</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">Instant ETB mobile payout</span>
              </button>

              <button
                type="button"
                onClick={() => setPayoutMethod('ethiopian_bank')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                  payoutMethod === 'ethiopian_bank'
                    ? 'bg-emerald-950/60 border-emerald-400 text-white'
                    : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2 font-black text-xs">
                  <Building2 className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Ethiopian Bank</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">CBE · Awash · Abyssinia</span>
              </button>

              <button
                type="button"
                onClick={() => setPayoutMethod('payoneer')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                  payoutMethod === 'payoneer'
                    ? 'bg-emerald-950/60 border-emerald-400 text-white'
                    : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2 font-black text-xs">
                  <Globe className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Payoneer (Global)</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">Global USD bank payout</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  {isAm
                    ? 'የሚወጣ OWC መጠን (ቢያንስ 10,000 · ከፍተኛ 500,000 OWC / 24h)'
                    : 'Amount to Withdraw (Min 10,000 · Max 500,000 OWC / 24h)'}
                </label>
                <input
                  type="number"
                  min={10000}
                  max={500000}
                  step={500}
                  value={withdrawCoinsInput}
                  onChange={(e) => setWithdrawCoinsInput(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  {payoutMethod === 'telebirr'
                    ? isAm
                      ? 'የቴሌብር ስልክ ቁጥር'
                      : 'Telebirr Phone Number'
                    : payoutMethod === 'ethiopian_bank'
                    ? isAm
                      ? 'የባንክ ስምና የሂሳብ ቁጥር'
                      : 'Bank Name & Account Number'
                    : isAm
                    ? 'የPayoneer ኢሜይል'
                    : 'Payoneer Account Email'}
                </label>
                <input
                  type="text"
                  required
                  value={payoutAccount}
                  onChange={(e) => setPayoutAccount(e.target.value)}
                  placeholder={
                    payoutMethod === 'telebirr'
                      ? '+2519XXXXXXXX'
                      : payoutMethod === 'ethiopian_bank'
                      ? 'CBE 1000...'
                      : 'creator@email.com'
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Co-Host / Moderator Revenue Split Option */}
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-sky-300">
                  <Users className="w-4 h-4 shrink-0" />
                  <span>{isAm ? 'የረዳት አወያይ / ተርጓሚ ድርሻ ክፍፍል (Co-Host Split)' : 'Share with Co-Host / Translator (Optional)'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCoHostEnabled((v) => !v)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer transition ${
                    coHostEnabled ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {coHostEnabled ? 'Enabled' : 'Add Co-Host'}
                </button>
              </div>

              {coHostEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      {isAm ? 'የCo-Host ስልክ ቁጥር ወይም Referral ኮድ' : 'Co-Host Phone or Referral Code'}
                    </label>
                    <input
                      type="text"
                      value={coHostAccount}
                      onChange={(e) => setCoHostAccount(e.target.value)}
                      placeholder="09... / OW-XXXXXX"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      {isAm ? 'የCo-Host ድርሻ (%)' : 'Co-Host Split Share (%)'}
                    </label>
                    <div className="flex gap-1.5">
                      {[10, 15, 20, 25].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setCoHostPercent(pct)}
                          className={`flex-1 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                            coHostPercent === pct
                              ? 'bg-sky-400 text-slate-950'
                              : 'bg-slate-900 text-slate-300 border border-slate-700'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Live Payout Split Calculation */}
            <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between items-center text-emerald-400 font-black">
                <span>
                  {isAm
                    ? `የእርስዎ የተጣራ ድርሻ (${activeHostPct}% Host Share):`
                    : `Net Host Payout (${activeHostPct}%):`}
                </span>
                <span className="tabular-nums">
                  {hostSharePreviewCoins.toLocaleString()} OWC ({formatConverted(hostSharePreviewCoins)})
                </span>
              </div>
              {coHostEnabled && activeCoHostPct > 0 && (
                <div className="flex justify-between items-center text-sky-300 font-black">
                  <span>
                    {isAm
                      ? `የረዳት አወያይ ድርሻ (${activeCoHostPct}% Co-Host Share):`
                      : `Co-Host / Translator Share (${activeCoHostPct}%):`}
                  </span>
                  <span className="tabular-nums">
                    {coHostSharePreviewCoins.toLocaleString()} OWC ({formatConverted(coHostSharePreviewCoins)})
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center text-slate-400 font-semibold">
                <span>
                  {isAm
                    ? `የመድረክ አገልግሎት ክፍያ (${effectiveTier.platformPercent}% Platform Fee):`
                    : `Platform Fee (${effectiveTier.platformPercent}%):`}
                </span>
                <span className="tabular-nums">
                  {platformFeePreviewCoins.toLocaleString()} OWC ({formatConverted(platformFeePreviewCoins)})
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-400">
                {earnedGiftOWC < 10000
                  ? isAm
                    ? `10,000 OWC ለመድረስ ${(10000 - earnedGiftOWC).toLocaleString()} OWC ይቀራል`
                    : `${(10000 - earnedGiftOWC).toLocaleString()} more OWC needed for minimum payout`
                  : isAm
                  ? '✓ ለ24/7 ፈጣን ክፍያ ዝግጁ ነው (በ24 ሰዓት 1 ጊዜ · እስከ 500,000 OWC)'
                  : '✓ Eligible for 24/7 instant payout (Max 1x / 24h · ≤ 500,000 OWC)'}
              </span>

              <button
                type="submit"
                disabled={isProcessingWithdraw || earnedGiftOWC < 10000}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-black text-xs shadow-lg cursor-pointer transition flex items-center gap-2"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>{isProcessingWithdraw ? 'Processing...' : isAm ? 'ገቢ አውጣ (Request Payout)' : 'Request Payout'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 4: TRANSACTION HISTORY */}
      {activeTab === 'history' && (
        <section className="bg-[#101626] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-black text-white">
                {isAm ? 'የግብይት መዝገብ (OWC & VIP Ledger)' : 'Global Wallet Transaction Ledger'}
              </h3>
            </div>
            <span className="text-[11px] text-slate-400">{transactions.length} records</span>
          </div>

          {transactions.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Coins className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-xs font-bold text-slate-400">
                {isAm
                  ? 'እስካሁን የሳንቲም ወይም የVIP ግብይት የለም። በ"ሳንቲም ግዛ" ወይም "VIP" በመጀመር ይፈትሹ!'
                  : 'No transactions yet. Try topping up OWC coins or subscribing to VIP!'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {transactions.map((tx) => (
                <div
                  key={tx.id}
                  className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[9px] font-black px-2 py-0.5 rounded ${
                          tx.amount > 0 ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'
                        }`}
                      >
                        {tx.type}
                      </span>
                      <span className="font-bold text-white">{tx.descriptionAm}</span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-1">
                      ID: {tx.id} · {tx.date} · {tx.status}
                    </div>
                  </div>
                  <div className="text-right font-black text-amber-300 tabular-nums">
                    {tx.amount > 0 ? `+${tx.amount.toLocaleString()}` : tx.amount.toLocaleString()} OWC
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* MULTI-REGION PAYMENT CHECKOUT MODAL */}
      {checkoutItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#111728] border border-amber-500/40 rounded-2xl w-full max-w-xl p-6 shadow-2xl relative max-h-[92vh] overflow-y-auto space-y-5">
            <button
              type="button"
              onClick={() => setCheckoutItem(null)}
              aria-label="Close"
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1.5 rounded-lg bg-slate-800/80 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1 pr-8">
              <div className="flex items-center gap-2 text-amber-400 text-xs font-black uppercase">
                <Lock className="w-3.5 h-3.5" />
                <span>Multi-Region Secure Checkout</span>
              </div>
              <h3 className="text-lg font-black text-white">
                {checkoutItem.kind === 'coins'
                  ? `${checkoutItem.pkg.nameEn} — ${checkoutItem.pkg.totalCoins.toLocaleString()} OWC`
                  : `${checkoutItem.plan.nameEn} (${checkoutItem.plan.periodLabelEn})`}
              </h3>
              <p className="text-xs text-slate-400">
                {isAm ? 'የክፍያ መጠን፦' : 'Total Due:'}{' '}
                <strong className="text-amber-300 font-black">
                  {checkoutItem.kind === 'coins'
                    ? `${checkoutItem.pkg.priceETB.toLocaleString()} ETB / $${checkoutItem.pkg.priceUSD.toFixed(2)} USD`
                    : `${checkoutItem.plan.priceETB.toLocaleString()} ETB / $${checkoutItem.plan.priceUSD.toFixed(2)} USD`}
                </strong>
              </p>
            </div>

            {/* Region Switcher & Geo-Filtered Payment Gateways */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-slate-300">
                  {isAm ? 'በአካባቢዎ የተፈቀዱ የክፍያ አማራጮች (Region Payment):' : 'Available Payment Gateways for Your Region:'}
                </div>
                <div className="inline-flex p-1 rounded-xl bg-slate-950 border border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => {
                      setUserRegion('ET');
                      setDisplayCurrency('ETB');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition ${
                      userRegion === 'ET'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    🇪🇹 Ethiopia (ETB)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserRegion('INTL');
                      setDisplayCurrency('USD');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition ${
                      userRegion === 'INTL'
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    🌍 Outside Ethiopia (USD)
                  </button>
                </div>
              </div>

              {userRegion === 'ET' ? (
                <>
                  {/* Ethiopia Region: Chapa (ETB) + Direct P2P (Personal Telebirr / CBE Account) */}
                  <div
                    onClick={() => setSelectedGateway('chapa')}
                    className={`p-4 rounded-2xl border cursor-pointer transition space-y-2.5 ${
                      selectedGateway === 'chapa'
                        ? 'bg-emerald-950/35 border-emerald-400 shadow-md'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg">🇪🇹</span>
                        <div>
                          <div className="text-xs font-black text-white">Ethiopia (Chapa Gateway)</div>
                          <div className="text-[10px] text-slate-400">
                            Telebirr, CBE Birr, Awash Bank, Bank of Abyssinia & Amole
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/70 px-2 py-0.5 rounded">
                        ETB Only
                      </span>
                    </div>

                    {selectedGateway === 'chapa' && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {(
                          [
                            { id: 'telebirr', label: 'Telebirr' },
                            { id: 'cbe_birr', label: 'CBE Birr' },
                            { id: 'awash', label: 'Awash Bank' },
                            { id: 'abyssinia', label: 'Bank of Abyssinia' },
                            { id: 'amole', label: 'Amole' }
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setChapaChannel(m.id);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                              chapaChannel === m.id
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Direct P2P (Personal CBE / Telebirr — Admin Audited) */}
                  <div
                    onClick={() => setSelectedGateway('direct_p2p')}
                    className={`p-4 rounded-2xl border cursor-pointer transition space-y-2.5 ${
                      selectedGateway === 'direct_p2p'
                        ? 'bg-amber-950/35 border-amber-400 shadow-md'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg">🏦</span>
                        <div>
                          <div className="text-xs font-black text-white">
                            {isAm ? 'ቀጥተኛ የባንክ / ቴሌብር ዝውውር (Direct P2P)' : 'Direct P2P (Telebirr / CBE Transfer)'}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {p2pInfo?.configured
                              ? `${p2pInfo.cbeAccount ? `CBE: ${p2pInfo.cbeAccount} (${p2pInfo.cbeName})` : ''}${p2pInfo.cbeAccount && p2pInfo.telebirrPhone ? ' · ' : ''}${p2pInfo.telebirrPhone ? `Telebirr: ${p2pInfo.telebirrPhone}` : ''}`
                              : isAm
                              ? `የባንክ/ቴሌብር መረጃ ከድጋፍ (${p2pInfo?.supportEmail || ENV_CONFIG.SUPPORT_EMAIL}) ያግኙ`
                              : `Contact support (${p2pInfo?.supportEmail || ENV_CONFIG.SUPPORT_EMAIL}) for active P2P details`}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-amber-300 bg-amber-950/70 px-2 py-0.5 rounded">
                        Admin Audited
                      </span>
                    </div>

                    {selectedGateway === 'direct_p2p' && (
                      <div className="space-y-2 pt-1" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              { id: 'telebirr_p2p', label: p2pInfo?.telebirrPhone ? `Telebirr (${p2pInfo.telebirrPhone})` : 'Telebirr P2P' },
                              { id: 'cbe_p2p', label: p2pInfo?.cbeAccount ? `CBE (${p2pInfo.cbeAccount})` : 'CBE Transfer' },
                              { id: 'bank_p2p', label: 'Other Bank' }
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setDirectP2pChannel(m.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                directP2pChannel === m.id
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={directReceiptRef}
                          onChange={(e) => setDirectReceiptRef(e.target.value)}
                          placeholder={isAm ? 'የደረሰኝ / FT Reference ቁጥር (ምሳሌ: FT2412...)' : 'Enter SMS / FT Receipt Reference'}
                          className="w-full bg-slate-950 border border-amber-500/40 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                        />
                        <p className="text-[10px] text-amber-200/80">
                          {isAm
                            ? '⏳ የደረሰኝ ቁጥሩን ካስገቡ በኋላ አስተዳዳሪው እንዳረጋገጠው OWC/VIP ወዲያውኑ ወደ መለያዎ ይገባል።'
                            : '⏳ Admin verifies your receipt reference before OWC/VIP is credited.'}
                        </p>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* International Region: Show Lemon Squeezy / Stripe (USD) + Global Crypto (NOWPayments) */}
                  <div
                    onClick={() => setSelectedGateway('lemonsqueezy')}
                    className={`p-4 rounded-2xl border cursor-pointer transition space-y-2.5 ${
                      selectedGateway === 'lemonsqueezy'
                        ? 'bg-sky-950/35 border-sky-400 shadow-md'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg">🌍</span>
                        <div>
                          <div className="text-xs font-black text-white flex items-center gap-1.5">
                            <CreditCard className="w-3.5 h-3.5 text-sky-400" />
                            <span>International (Lemon Squeezy / Stripe)</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Visa, Mastercard, Apple Pay, Google Pay & PayPal
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-sky-300 bg-sky-950/70 px-2 py-0.5 rounded">USD</span>
                    </div>

                    {selectedGateway === 'lemonsqueezy' && (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              { id: 'visa', label: 'Visa' },
                              { id: 'mastercard', label: 'Mastercard' },
                              { id: 'apple_pay', label: 'Apple Pay' },
                              { id: 'google_pay', label: 'Google Pay' },
                              { id: 'paypal', label: 'PayPal' }
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setIntlChannel(m.id);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                intlChannel === m.id
                                  ? 'bg-sky-400 text-slate-950'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        {hasValidLemonSqueezyUrl && (
                          <a
                            href={ENV_CONFIG.LEMONSQUEEZY_STORE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300 hover:text-sky-200 underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open Live Lemon Squeezy Store</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Global Crypto (NOWPayments) — International Region Only */}
                  <div
                    onClick={() => setSelectedGateway('nowpayments')}
                    className={`p-4 rounded-2xl border cursor-pointer transition space-y-2.5 ${
                      selectedGateway === 'nowpayments'
                        ? 'bg-amber-950/35 border-amber-400 shadow-md'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg">🪙</span>
                        <div>
                          <div className="text-xs font-black text-white flex items-center gap-1.5">
                            <Bitcoin className="w-3.5 h-3.5 text-amber-400" />
                            <span>Global Crypto (NOWPayments)</span>
                          </div>
                          <div className="text-[10px] text-slate-400">Supports USDT (TRC20) and Bitcoin (BTC)</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-amber-300 bg-amber-950/70 px-2 py-0.5 rounded">
                        USDT / BTC
                      </span>
                    </div>

                    {selectedGateway === 'nowpayments' && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {(
                          [
                            { id: 'usdt_trc20', label: 'USDT (TRC20)' },
                            { id: 'btc', label: 'Bitcoin (BTC)' }
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCryptoChannel(m.id);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                              cryptoChannel === m.id
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* External Gateway Link / PayPal Capture Controls */}
            {externalCheckoutLink && (
              <div className="p-3.5 rounded-xl bg-sky-950/40 border border-sky-500/40 space-y-2 text-xs">
                <div className="font-bold text-sky-200">
                  {isAm
                    ? `የክፍያ ገጽ (${externalCheckoutLink.label}) ዝግጁ ነው፡`
                    : `Secure ${externalCheckoutLink.label} checkout ready:`}
                </div>
                <a
                  href={externalCheckoutLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-black"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{isAm ? 'የክፍያ ገጹን ክፈት (Open Payment Page)' : 'Open Secure Payment Page'}</span>
                </a>
              </div>
            )}

            {pendingPaypalOrder && (
              <div className="p-3.5 rounded-xl bg-sky-950/40 border border-sky-500/40 space-y-2 text-xs">
                <div className="font-bold text-sky-200">
                  PayPal Order ID: <span className="font-mono">{pendingPaypalOrder.orderId}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {pendingPaypalOrder.approveUrl && (
                    <a
                      href={pendingPaypalOrder.approveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-black"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{isAm ? '1. በPayPal ፍቀድ' : '1. Approve in PayPal'}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={isProcessingCheckout}
                    onClick={handleCapturePaypalOrder}
                    className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black cursor-pointer"
                  >
                    {isAm ? '2. ክፍያውን አረጋግጥ (Verify & Capture)' : '2. Verify & Capture PayPal'}
                  </button>
                </div>
              </div>
            )}

            {/* Simulated Test-Checkout Mode Toggle */}
            {selectedGateway !== 'direct_p2p' && (
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-700/80 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-black text-amber-300">
                    {isAm ? '🧪 ፈጣን የሙከራ ክፍያ (Simulated Test-Checkout)' : '🧪 Simulated Test-Checkout Mode'}
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {isAm
                      ? 'ያለ እውነተኛ ካርድ ወይም ባንክ ወዲያው ሳንቲም ለመግዛትና ለመሞከር ይህን ይጠቀሙ'
                      : 'Test buying coins & VIP upgrades instantly without live card charges'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsTestMode((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer shrink-0 ${
                    isTestMode
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 border border-slate-600'
                  }`}
                >
                  {isTestMode ? 'ON (Test)' : 'OFF (Live)'}
                </button>
              </div>
            )}

            {/* Confirm Checkout Action */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCheckoutItem(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                {isAm ? 'ተመለስ' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isProcessingCheckout}
                onClick={handleConfirmCheckout}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 disabled:opacity-50 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 cursor-pointer flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isProcessingCheckout
                    ? isAm
                      ? 'በማረጋገጥ ላይ...'
                      : 'Processing...'
                    : selectedGateway === 'direct_p2p'
                    ? isAm
                      ? 'ደረሰኝ ላክ (Submit P2P Receipt)'
                      : 'Submit P2P Receipt'
                    : isTestMode
                    ? isAm
                      ? 'የሙከራ ክፍያ ፈጽም (Instant Credit)'
                      : 'Complete Test Checkout'
                    : isAm
                    ? 'ክፍያውን ቀጥል (Pay Now)'
                    : 'Proceed to Pay'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
