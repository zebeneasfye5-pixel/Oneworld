import React, { useState, useEffect } from 'react';
import {
  X,
  FileText,
  Lock,
  Receipt,
  Mail,
  ShieldCheck,
  Coins,
  Video,
  CheckCircle2,
  Send,
  Copy,
  Check,
  Loader2,
  ExternalLink
} from 'lucide-react';
import type { AppLanguage } from '../i18n/translations';
import type { LegalDocType } from './LegalTrustFooter';
import { ENV_CONFIG, getApiUrl } from '../config/env';

interface LegalPolicyModalProps {
  isOpen: boolean;
  activeDoc: LegalDocType;
  currentLang: AppLanguage;
  userEmailOrPhone?: string;
  userName?: string;
  onSelectDoc: (doc: LegalDocType) => void;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

type ReadingLangMode = 'bilingual' | 'am' | 'en';

export const LegalPolicyModal: React.FC<LegalPolicyModalProps> = ({
  isOpen,
  activeDoc,
  currentLang,
  userEmailOrPhone,
  userName,
  onSelectDoc,
  onClose,
  onShowToast
}) => {
  const [readingMode, setReadingMode] = useState<ReadingLangMode>('bilingual');
  const [supportCategory, setSupportCategory] = useState('wallet');
  const [supportContact, setSupportContact] = useState(userEmailOrPhone || '');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSent, setSupportSent] = useState(false);
  const [ticketRef, setTicketRef] = useState<string | null>(null);
  const [isSubmittingSupport, setIsSubmittingSupport] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSupportSent(false);
      setTicketRef(null);
      if (userEmailOrPhone) {
        setSupportContact((prev) => prev || userEmailOrPhone);
      }
    }
  }, [isOpen, userEmailOrPhone]);

  if (!isOpen) return null;

  const isAppAm = currentLang === 'am';
  const showAm = readingMode === 'bilingual' || readingMode === 'am';
  const showEn = readingMode === 'bilingual' || readingMode === 'en';

  const handleCopySupportEmail = () => {
    const email = ENV_CONFIG.SUPPORT_EMAIL;
    navigator.clipboard?.writeText(email).catch(() => {});
    setCopiedEmail(true);
    onShowToast?.(isAppAm ? `📧 ${email} ተቀድቷል!` : `📧 ${email} copied!`);
    setTimeout(() => setCopiedEmail(false), 2500);
  };

  const handleSubmitSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (supportContact.trim().length < 3 || supportMessage.trim().length < 5) {
      onShowToast?.(
        isAppAm
          ? '⚠️ እባክዎ ትክክለኛ የመገኛ አድራሻ እና መልዕክትዎን (ቢያንስ 5 ፊደላት) ያስገቡ።'
          : '⚠️ Please enter a valid contact (phone/email) and support message (at least 5 characters).'
      );
      return;
    }

    setIsSubmittingSupport(true);
    try {
      const res = await fetch(getApiUrl('/api/support'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: supportCategory,
          contact: supportContact.trim(),
          userName,
          message: supportMessage.trim()
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        onShowToast?.(`⚠️ ${data?.error || `Could not submit inquiry. Please use ${ENV_CONFIG.SUPPORT_EMAIL}.`}`);
        return;
      }
      setTicketRef(data?.ticketId || `SUP-${Date.now().toString(36).toUpperCase()}`);
      setSupportSent(true);
      setSupportMessage('');
      onShowToast?.(
        isAppAm
          ? `✅ የድጋፍ ጥያቄዎ (${data?.ticketId || 'Ticket'}) ተመዝግቧል! በ24–48 ሰዓታት ውስጥ ምላሽ ያገኛሉ።`
          : `✅ Support ticket (${data?.ticketId || 'Received'}) created! Our team responds within 24–48 hours.`
      );
    } catch {
      onShowToast?.(
        isAppAm
          ? `⚠️ ኔትወርክ የለም — በኢሜይል ${ENV_CONFIG.SUPPORT_EMAIL} ይላኩልን።`
          : `⚠️ Network unavailable — please email us directly at ${ENV_CONFIG.SUPPORT_EMAIL}.`
      );
    } finally {
      setIsSubmittingSupport(false);
    }
  };

  const tabs: { id: LegalDocType; labelEn: string; labelAm: string; icon: React.ReactNode }[] = [
    {
      id: 'terms',
      labelEn: 'Terms of Service',
      labelAm: 'የአጠቃቀም ደንብ',
      icon: <FileText className="w-3.5 h-3.5" />
    },
    {
      id: 'privacy',
      labelEn: 'Privacy Policy',
      labelAm: 'የግላዊነት ፖሊሲ',
      icon: <Lock className="w-3.5 h-3.5" />
    },
    {
      id: 'refund',
      labelEn: 'Refund & Payout',
      labelAm: 'የክፍያና ተመላሽ ሕግ',
      icon: <Receipt className="w-3.5 h-3.5" />
    },
    {
      id: 'contact',
      labelEn: 'Contact Support',
      labelAm: 'ድጋፍ ያግኙ',
      icon: <Mail className="w-3.5 h-3.5" />
    }
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Oneworld Legal and Trust Policies"
    >
      <div className="bg-[#0f1422] border border-amber-500/40 rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 sm:px-7 py-4 sm:py-5 border-b border-slate-800 bg-gradient-to-r from-[#141b2d] via-[#1b1711] to-[#101626] flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white leading-tight">
                {activeDoc === 'terms' && 'Terms of Service · የአጠቃቀም ደንብ'}
                {activeDoc === 'privacy' && 'Privacy Policy · የግላዊነት ፖሊሲ'}
                {activeDoc === 'refund' && 'Payment, Refund & Payout Policy · የክፍያና ተመላሽ ሕግ'}
                {activeDoc === 'contact' && 'Contact Support · የደንበኞች ድጋፍ'}
              </h2>
              <p className="text-[11px] font-semibold text-amber-300/90 mt-0.5">
                Oneworld Global Platform · Last Updated: December 2026
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal modal"
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs + Language View Switcher */}
        <div className="px-5 sm:px-7 py-3 border-b border-slate-800/90 bg-[#0b0f19] flex flex-col md:flex-row md:items-center md:justify-between gap-3 shrink-0">
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((tab) => {
              const isActive = activeDoc === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectDoc(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-black transition cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow'
                      : 'bg-slate-900/90 hover:bg-slate-800 text-slate-300 border border-slate-800'
                  }`}
                >
                  {tab.icon}
                  <span>{isAppAm ? tab.labelAm : tab.labelEn}</span>
                </button>
              );
            })}
          </div>

          {/* Reading Language Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800 self-start md:self-auto">
            {(
              [
                { id: 'bilingual', label: 'አማ + EN' },
                { id: 'am', label: '🇪🇹 አማርኛ' },
                { id: 'en', label: '🌍 English' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setReadingMode(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition cursor-pointer ${
                  readingMode === opt.id
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-4 text-xs text-slate-300 leading-relaxed">
          {/* =========================================================
              1. TERMS OF SERVICE (የአጠቃቀም ደንብ)
             ========================================================= */}
          {activeDoc === 'terms' && (
            <div className="space-y-4">
              {/* Section 1.1: Platform Purpose */}
              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>1. Platform Nature & Purpose · የመድረኩ ምንነትና ዓላማ</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    Oneworld is a global real-time communication, multi-language translation, and social networking platform organized across 16 thematic community rooms (Houses 1–16). By accessing or registering an account on Oneworld, you agree to comply with these Terms of Service and all applicable local and international laws.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    Oneworld የአለም ህዝቦች በ16ቱ ቤቶች (Houses 1–16) አማካኝነት በቀጥታ የድምፅ፣ የቪዲዮ እና የጽሑፍ የቋንቋ ትርጉም የሚገናኙበት ማህበራዊ መድረክ ነው። መድረኩን ሲጠቀሙ ወይም መለያ ሲከፍቱ እነዚህን የአጠቃቀም ደንቦችና የሚመለከታቸውን ሕጎች ለማክበር ተስማምተዋል።
                  </p>
                )}
              </section>

              {/* Section 1.2: Community Conduct in Rooms 1-16 */}
              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-emerald-300 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>2. Community Conduct in Rooms (1–16) · በ16ቱ ቤቶች የሥነ-ምግባር ደንብ</span>
                </h3>
                {showEn && (
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-200 font-medium">
                    <li>Members must treat all participants in Public Agora and specialized rooms (Houses 1–16) with dignity and mutual respect.</li>
                    <li>Hate speech, harassment, threats, discrimination, impersonation, financial fraud, unauthorized solicitation, or any illegal activity is strictly prohibited.</li>
                    <li>Oneworld reserves the right to mute, remove from stage, suspend, or permanently terminate accounts that violate community safety standards.</li>
                  </ul>
                )}
                {showAm && (
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    <li>በሁሉም 16ቱ የህዝብና ልዩ ቤቶች ውስጥ የሚሳተፉ አባላት እርስ በርስ በመከባበርና በሰላማዊ መንገድ መወያየት አለባቸው።</li>
                    <li>የጥላቻ ንግግር፣ ማስፈራራት፣ ማንቋሸሽ፣ ማጭበርበር (Fraud)፣ የሐሰት ማንነት መጠቀም ወይም ማንኛውም ሕገ-ወጥ ተግባር በጥብቅ የተከለከለ ነው።</li>
                    <li>የማህበረሰቡን ደህንነት የሚጥሱ ተጠቃሚዎችን ከመድረክ የማውጣት ወይም መለያቸውን የመዝጋት መብት የመድረኩ የተጠበቀ ነው።</li>
                  </ul>
                )}
              </section>

              {/* Section 1.3: Virtual Currency Disclaimer */}
              <section className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#19150e] to-[#121726] border border-amber-500/35 space-y-2.5">
                <h3 className="text-sm font-black text-amber-400 flex items-center gap-2">
                  <Coins className="w-4 h-4 shrink-0" />
                  <span>3. Virtual Credits Status (Oneworld Coins / OWC) · የOWC ሳንቲም ሕጋዊ ማብራሪያ</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    <strong>Oneworld Coins (OWC)</strong> are closed-loop virtual platform credits used solely within Oneworld for sending digital gifts, unlocking room features, and paying for platform memberships. OWC is <strong>not</strong> a bank deposit, electronic money account, investment vehicle, or legal tender currency, and carries no independent cash value outside the Oneworld creator payout rules.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-amber-500/20 pt-2">
                    <strong>Oneworld Coins (OWC)</strong> በOneworld መድረክ ውስጥ ለዲጂታል ስጦታዎች፣ ለክፍል አገልግሎቶችና ለአባልነት (VIP) ብቻ የሚያገለግሉ ምናባዊ የመድረክ ክሬዲቶች ናቸው። OWC <strong>የባንክ ተቀማጭ ገንዘብ፣ የኢንቨስትመንት ሰነድ ወይም ሕጋዊ የመገበያያ ገንዘብ (Legal Tender) አይደለም።</strong>
                  </p>
                )}
              </section>

              {/* Section 1.4: 18+ Eligibility, Free XP Games & AI Translation */}
              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-sky-300 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>4. 18+ Eligibility, Unlimited AI Translation & Free-XP Games</span>
                </h3>
                {showEn && (
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-200 font-medium">
                    <li><strong>18+ Accounts:</strong> Registration requires users to be at least 18 years old and agree to these Terms and our Privacy Policy.</li>
                    <li><strong>Unlimited 9-Language AI Translation:</strong> Real-time translation across all 9 supported languages is provided free and unlimited for all users. Because translations are AI-generated, automated text/voice output may contain occasional inaccuracies and is not certified legal, medical, or financial interpretation.</li>
                    <li><strong>Entertainment & Community Games:</strong> All games, lucky spins, and community circles use 100% free entertainment XP points only—no real-money gambling, wagering, or cash jackpots.</li>
                  </ul>
                )}
                {showAm && (
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    <li><strong>ዕድሜ 18+:</strong> መለያ ለመክፈት ቢያንስ 18 ዓመት መሙላትና እነዚህን ደንቦች መቀበል ግዴታ ነው።</li>
                    <li><strong>ያልተገደበ የ9-ቋንቋ AI ትርጉም:</strong> የቀጥታ ትርጉም ለሁሉም ተጠቃሚዎች ያለገደብና በነጻ ይሰራል። ትርጉሙ በAI ስለሚሰራ በህግ፣ በህክምና ወይም በፋይናንስ ጉዳዮች እንደ ኦፊሴላዊ የተረጋገጠ ትርጉም አይቆጠርም።</li>
                    <li><strong>ነጻ የXP መዝናኛ ጨዋታዎች:</strong> ሁሉም ጨዋታዎችና የማህበረሰብ ክበቦች በ100% ነጻ XP ነጥብ ብቻ የሚሰሩ ናቸው — የገንዘብ ቁማር ወይም ሎተሪ አይደሉም።</li>
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* =========================================================
              2. PRIVACY POLICY (የግላዊነት ፖሊሲ)
             ========================================================= */}
          {activeDoc === 'privacy' && (
            <div className="space-y-4">
              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-emerald-300 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>1. Data We Collect & Zero-Sale Commitment · የምንሰበስባቸው መረጃዎችና ጥበቃ</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    We collect only the information needed to operate your account safely, including your phone number/email, display profile name, selected language, and OWC wallet balance/transaction history. Your personal data is stored using encrypted database controls and is <strong>never sold, rented, or traded to third-party advertisers or data brokers</strong>.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    መለያዎን ደህንነቱ በተጠበቀ ሁኔታ ለማስተዳደር ስልክ ቁጥር/ኢሜይል፣ የፕሮፋይል ስም፣ የመረጡት ቋንቋ እና የOWC ቦርሳ ቀሪ ሂሳብ መረጃ ብቻ በምስጠራ (Encrypted Storage) ይያዛሉ። የእርስዎ የግል መረጃ <strong>ለሶስተኛ ወገኖች ወይም ለማስታወቂያ ድርጅቶች በፍጹም አይሸጥም ወይም አይተላለፍም።</strong>
                  </p>
                )}
              </section>

              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-sky-300 flex items-center gap-2">
                  <Video className="w-4 h-4 shrink-0" />
                  <span>2. Real-Time Voice & Video Processing · የቀጥታ ድምፅና ቪዲዮ አያያዝ</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    Live voice and video streams inside Oneworld rooms are transmitted peer-to-peer or relayed in real time solely to enable live conversation and instant multi-language voice/text translation. Audio and video streams are <strong>not permanently recorded or archived</strong> on Oneworld servers without explicit user action and consent.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    በOneworld ቤቶች ውስጥ የሚደረጉ የቀጥታ የድምፅና የቪዲዮ ስርጭቶች ለቀጥታ ግንኙነት እና ለ9-ቋንቋ ቅጽበታዊ ትርጉም ብቻ በቀጥታ (Real-Time) ይሰራሉ። ያለ ተጠቃሚው ግልጽ ፈቃድ ድምፅዎ ወይም ምስልዎ <strong>በሰርቨር ላይ በቋሚነት አይቀረጽም ወይም አይከማችም።</strong>
                  </p>
                )}
              </section>

              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>3. Payment Security & User Rights · የክፍያ ደህንነትና የተጠቃሚ መብቶች</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    Card, mobile-money, and crypto credentials are processed directly by licensed payment gateways (Chapa, Lemon Squeezy / Stripe, NOWPayments)—Oneworld never stores raw card numbers or bank PINs. You may update your profile or permanently delete your account anytime directly in <strong>Profile → Edit Profile → Delete Account</strong>, or contact us via {ENV_CONFIG.SUPPORT_EMAIL}.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    የባንክ ካርድ፣ የቴሌብር ወይም የክሪፕቶ ክፍያ መረጃዎች በቀጥታ በተፈቀደላቸው የክፍያ አጋሮች (Chapa፣ Lemon Squeezy / Stripe፣ NOWPayments) በኩል ብቻ ይከናወናሉ፤ Oneworld የካርድ ቁጥር ወይም የባንክ ሚስጥር ቁጥር አያከማችም። መረጃዎን በማንኛውም ጊዜ ማስተካከል ወይም በ<strong>ፕሮፋይል → መለያ ሰርዝ (Delete Account)</strong> በቋሚነት መሰረዝ ይችላሉ።
                  </p>
                )}
              </section>
            </div>
          )}

          {/* =========================================================
              3. PAYMENT, REFUND & CREATOR PAYOUT POLICY
             ========================================================= */}
          {activeDoc === 'refund' && (
            <div className="space-y-4">
              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
                  <Receipt className="w-4 h-4 shrink-0" />
                  <span>1. Digital Goods & Refund Terms · የዲጂታል ግዢና የተመላሽ ሕግ</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    Coin top-up packages (1,000 OWC – 65,000 OWC) and monthly VIP memberships purchased via <strong>Chapa (ETB)</strong>, <strong>Lemon Squeezy / Stripe (USD)</strong>, or <strong>NOWPayments Crypto</strong> are instant digital goods. Once credited and used in whole or in part, purchases are <strong>non-refundable</strong>. Verified duplicate charges or technical delivery failures where coins were not credited are eligible for resolution through Contact Support.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    በ<strong>Chapa (ETB)</strong>፣ በ<strong>Lemon Squeezy / Stripe (USD)</strong> ወይም በ<strong>NOWPayments Crypto</strong> የሚገዙ የOWC ሳንቲም ፓኬጆችና ወርሃዊ VIP አባልነቶች ዲጂታል አገልግሎቶች ናቸው። አንዴ ወደ መለያዎ ገብተው ጥቅም ላይ ከዋሉ በኋላ <strong>ተመላሽ አይደረጉም (Non-refundable)</strong>። በስህተት ድርብ ክፍያ ከተፈጸመ ወይም ሳንቲሙ ሳይገባ ከቀረ በድጋፍ ክፍላችን በኩል ይስተካከላል።
                  </p>
                )}
              </section>

              <section className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#0f1f1a] to-[#101626] border border-emerald-500/35 space-y-2.5">
                <h3 className="text-sm font-black text-emerald-300 flex items-center gap-2">
                  <Coins className="w-4 h-4 shrink-0" />
                  <span>2. 70/30 Creator Gift Revenue Split · 70% ለፈጣሪ / 30% ለመድረክ ክፍፍል</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    When members send digital gifts during live room sessions, <strong>70% of the gift OWC value</strong> is allocated to the receiving creator&apos;s withdrawable earnings pool, and <strong>30%</strong> supports platform infrastructure, real-time voice/translation AI, and payment processing fees.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-emerald-500/20 pt-2">
                    ተጠቃሚዎች በቀጥታ ስርጭት ወቅት የዲጂታል ስጦታዎችን ሲልኩ፣ የስጦታው ዋጋ <strong>70% በቀጥታ ለፈጣሪው (ተቀባዩ)</strong> የሚመዘገብ ሲሆን፣ <strong>30% ለመድረኩ</strong> የቀጥታ ትርጉም፣ የቪዲዮ ሰርቨርና የክፍያ ሥርዓት ወጪ ይውላል።
                  </p>
                )}
              </section>

              <section className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>3. Minimum Withdrawal Threshold · ዝቅተኛው የገቢ ማውጫ መጠን</span>
                </h3>
                {showEn && (
                  <p className="text-slate-200 font-medium">
                    Creators may submit a payout request 24/7 once their earned gift balance reaches a minimum threshold of <strong>10,000 OWC ($10.00 USD / {Math.round(ENV_CONFIG.ETB_PER_USD * 10).toLocaleString()} ETB)</strong> (max 1 request and 500,000 OWC per 24h). All requests are <strong>verified and paid within 24 hours</strong> via <strong>Telebirr</strong>, <strong>Ethiopian Bank Transfer</strong>, or <strong>Payoneer</strong>. Promotional <strong>bonus coins</strong> included in coin packs may be gifted inside Oneworld, but do not convert into withdrawable creator cash.
                  </p>
                )}
                {showAm && (
                  <p className="text-slate-300 font-medium border-t border-slate-800/80 pt-2">
                    ፈጣሪዎች ያጠራቀሙት የስጦታ ሳንቲም ቢያንስ <strong>10,000 OWC ($10.00 USD / {Math.round(ENV_CONFIG.ETB_PER_USD * 10).toLocaleString()} ETB)</strong> ሲደርስ 24/7 ጥያቄ ማቅረብ ይችላሉ (በ24 ሰዓት 1 ጊዜ · ከፍተኛ 500,000 OWC)። ክፍያዎች <strong>በ24 ሰዓት ውስጥ ተረጋግጠው</strong> በ<strong>Telebirr</strong>፣ በ<strong>ኢትዮጵያ ባንክ</strong> ወይም በ<strong>Payoneer</strong> ይከፈላሉ። በፓኬጆች ውስጥ የሚሰጡ <strong>የቦነስ ሳንቲሞች</strong> ለስጦታ ያገለግላሉ፣ ነገር ግን ወደ ገንዘብ አይቀየሩም።
                  </p>
                )}
              </section>
            </div>
          )}

          {/* =========================================================
              4. CONTACT SUPPORT (ድጋፍ ያግኙ)
             ========================================================= */}
          {activeDoc === 'contact' && (
            <div className="space-y-4">
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#141b2d] to-[#1c1811] border border-amber-500/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-black text-white">
                    {isAppAm ? 'የOneworld ኦፊሴላዊ የድጋፍ ማዕከል' : 'Oneworld Official Support Desk'}
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {isAppAm
                      ? 'ለክፍያ (Chapa / Lemon Squeezy)፣ ለፈጣሪ ገቢ ማውጫ፣ ለግላዊነት ወይም ለክፍል ደህንነት ጥያቄዎች ያግኙን።'
                      : 'Reach us for payment verification (Chapa / Lemon Squeezy), creator payouts, privacy requests, or room safety.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={`mailto:${ENV_CONFIG.SUPPORT_EMAIL}?subject=Oneworld%20Support%20Request`}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition shadow"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>{ENV_CONFIG.SUPPORT_EMAIL}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={handleCopySupportEmail}
                    title="Copy email address"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-900 border border-amber-500/40 text-amber-300 text-xs font-black cursor-pointer"
                  >
                    {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedEmail ? (isAppAm ? 'ተቀድቷል' : 'Copied') : (isAppAm ? 'ቅዳ' : 'Copy')}</span>
                  </button>
                </div>
              </div>

              {supportSent ? (
                <div className="p-5 rounded-2xl bg-emerald-950/60 border border-emerald-500/50 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                  <h4 className="text-sm font-black text-white">
                    {isAppAm ? 'መልዕክትዎ ተልኳል!' : 'Support Inquiry Received!'}
                  </h4>
                  {ticketRef && (
                    <div className="inline-block px-3 py-1 rounded-lg bg-slate-950 border border-emerald-500/40 font-mono text-xs font-black text-emerald-300">
                      Ticket: {ticketRef}
                    </div>
                  )}
                  <p className="text-xs text-emerald-200 font-medium">
                    {isAppAm
                      ? 'የድጋፍ ቡድናችን ጥያቄዎን በ24–48 ሰዓታት ውስጥ መርምሮ ምላሽ ይሰጥዎታል።'
                      : 'Our compliance & support team will review your request and respond within 24–48 hours.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSupportSent(false)}
                    className="mt-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer"
                  >
                    {isAppAm ? 'ሌላ መልዕክት ላክ' : 'Send Another Message'}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmitSupport} className="p-4 sm:p-5 rounded-2xl bg-[#141a2b] border border-slate-800 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        {isAppAm ? 'የጉዳዩ ዓይነት (Topic)' : 'Inquiry Topic'}
                      </label>
                      <select
                        value={supportCategory}
                        onChange={(e) => setSupportCategory(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white outline-none focus:border-amber-400"
                      >
                        <option value="wallet">{isAppAm ? 'ክፍያ እና OWC ሳንቲም (Chapa / USD)' : 'Payments & OWC Coins (Chapa / USD)'}</option>
                        <option value="payout">{isAppAm ? 'የፈጣሪ ገቢ ማውጫ (70/30 Payout)' : 'Creator Payouts (70/30 Withdraw)'}</option>
                        <option value="safety">{isAppAm ? 'የክፍል ደህንነትና ሪፖርት (Rooms 1–16)' : 'Room Safety & Moderation (Rooms 1–16)'}</option>
                        <option value="privacy">{isAppAm ? 'የግላዊነትና መለያ ጥያቄ' : 'Privacy & Account Data Request'}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        {isAppAm ? 'ስልክ ቁጥር ወይም ኢሜይል (Contact)' : 'Phone Number or Email'}
                      </label>
                      <input
                        type="text"
                        required
                        value={supportContact}
                        onChange={(e) => setSupportContact(e.target.value)}
                        placeholder={userName ? `${userName} (+251... / email)` : '+2519... or email@example.com'}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white placeholder-slate-500 outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      {isAppAm ? 'ዝርዝር መልዕክት (Message)' : 'Message Details'}
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={supportMessage}
                      onChange={(e) => setSupportMessage(e.target.value)}
                      placeholder={
                        isAppAm
                          ? 'እባክዎ ጥያቄዎን ወይም የክፍያ ማጣቀሻ ቁጥርዎን እዚህ ይጻፉ...'
                          : 'Describe your question, payment reference, or support request...'
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-medium text-white placeholder-slate-500 outline-none focus:border-amber-400 resize-none"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-slate-400">
                      {isAppAm ? 'ምላሽ ሰዓት፡ 24–48 ሰዓታት' : 'Response SLA: 24–48 hours'}
                    </span>
                    <button
                      type="submit"
                      disabled={isSubmittingSupport}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 disabled:opacity-60 text-slate-950 text-xs font-black cursor-pointer shadow-lg shadow-amber-500/15"
                    >
                      {isSubmittingSupport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{isAppAm ? 'ጥያቄ ላክ' : 'Submit Inquiry'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer Action */}
        <div className="px-5 sm:px-7 py-3.5 border-t border-slate-800 bg-[#0b0f19] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] font-semibold text-slate-400">
            Oneworld · Legal & Trust Compliance
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition cursor-pointer"
          >
            {isAppAm ? 'ተረድቻለሁ / ዝጋ' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
