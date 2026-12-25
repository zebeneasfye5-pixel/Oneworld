import React from 'react';
import { Scale, ShieldCheck, X, Coins, Crown, Share2, Layers, Zap } from 'lucide-react';
import { AppLanguage } from '../i18n/translations';

interface RevenueFormulaModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentLang?: AppLanguage;
}

export const RevenueFormulaModal: React.FC<RevenueFormulaModalProps> = ({
  isOpen,
  onClose,
  currentLang = 'am'
}) => {
  if (!isOpen) return null;

  const isAm = currentLang === 'am';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fadeIn">
      <div className="bg-[#0f1422] border-2 border-amber-500/50 rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-7 shadow-2xl relative space-y-4">
        <button
          onClick={onClose}
          aria-label="Close"
          className="sticky top-0 float-right text-slate-300 hover:text-white p-1.5 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3.5 pb-4 border-b border-slate-800 pr-8">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/50 flex items-center justify-center text-amber-400 flex-shrink-0 shadow-lg shadow-amber-500/10">
            <Scale className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg sm:text-xl font-black text-amber-400">
              {isAm ? 'የOneworld 70/30 የገቢ ክፍፍል ቀመር' : 'Oneworld 70/30 Revenue & Creator Split'}
            </h3>
            <p className="text-xs sm:text-sm text-white font-bold mt-1">
              {isAm
                ? '70% ለፈጣሪ / ለአባሉ · 30% ለመድረክ፣ ለጌትዌይ እና ለAI ሰርቨሮች (VIP እስከ 80% ያድጋል)'
                : '70% Creator Share · 30% Platform, Gateways, AI & Operations (Scales to 80% for VIP)'}
            </p>
          </div>
        </div>

        {/* Visual 70 / 30 Progress Bar */}
        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-black">
            <span className="text-emerald-400">
              {isAm ? '70% ለፈጣሪ / ለአባሉ (Creator Share)' : '70% Creator Share'}
            </span>
            <span className="text-amber-400">
              {isAm ? '30% ለመድረክ (Platform Fee)' : '30% Platform Fee'}
            </span>
          </div>
          <div className="w-full h-3.5 rounded-full bg-slate-800 overflow-hidden flex">
            <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400" style={{ width: '70%' }} />
            <div className="h-full bg-gradient-to-r from-amber-500 to-amber-400" style={{ width: '30%' }} />
          </div>
        </div>

        {/* 1. Performance Bonus Tiers (70% -> 75% -> 80%) */}
        <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-500/40 space-y-3">
          <h4 className="font-black text-emerald-400 text-sm flex items-center gap-2">
            <Crown className="w-4 h-4 text-amber-400" />
            <span>{isAm ? '1. የደረጃ ጉርሻ (Performance Bonus Tiers)' : '1. Creator Performance Bonus Tiers'}</span>
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
              <div className="font-black text-white">Standard · 70/30</div>
              <div className="text-[11px] text-slate-400">
                {isAm ? 'መደበኛ አባል (< 50,000 OWC)' : 'Free tier (< 50,000 OWC)'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-sky-950/30 border border-sky-500/40 space-y-1">
              <div className="font-black text-sky-300">Silver / Plus · 75/25</div>
              <div className="text-[11px] text-slate-300">
                {isAm ? 'Plus አባል ወይም ≥ 50,000 OWC' : 'Plus Member or ≥ 50,000 OWC'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-400/50 space-y-1">
              <div className="font-black text-amber-300">VIP Gold · 80/20</div>
              <div className="text-[11px] text-slate-200">
                {isAm ? 'VIP አባል ወይም ≥ 200,000 OWC' : 'VIP Member or ≥ 200,000 OWC'}
              </div>
            </div>
          </div>
        </div>

        {/* 2. 30% Platform Internal Allocation (4-way transparency) */}
        <div className="p-4 rounded-2xl bg-slate-950 border border-amber-500/40 space-y-3">
          <h4 className="font-black text-amber-400 text-sm flex items-center gap-2">
            <Layers className="w-4 h-4 text-amber-400" />
            <span>{isAm ? '2. የመድረኩ 30% ግልጽ የውስጥ ክፍፍል (Internal Allocation)' : '2. Transparent 30% Platform Allocation'}</span>
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-base font-black text-sky-400">5%</div>
              <div className="text-[11px] font-bold text-white mt-0.5">
                {isAm ? 'የክፍያ ጌትዌይ' : 'Payment Gateways'}
              </div>
              <div className="text-[10px] text-slate-400">Chapa / P2P / Cards</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-base font-black text-emerald-400">10%</div>
              <div className="text-[11px] font-bold text-white mt-0.5">
                {isAm ? 'ቪዲዮ እና AI ሰርቨር' : 'Video & AI Cloud'}
              </div>
              <div className="text-[10px] text-slate-400">LiveKit HD & 9-Lang AI</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-base font-black text-purple-300">5%</div>
              <div className="text-[11px] font-bold text-white mt-0.5">
                {isAm ? 'ግብርና ህጋዊ መጠባበቂያ' : 'Tax & Legal Reserve'}
              </div>
              <div className="text-[10px] text-slate-400">Compliance Buffer</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-base font-black text-amber-400">10%</div>
              <div className="text-[11px] font-bold text-white mt-0.5">
                {isAm ? 'መስራችና ኦፕሬሽን' : 'Architect & Net Ops'}
              </div>
              <div className="text-[10px] text-slate-400">Zebene Asfye</div>
            </div>
          </div>
        </div>

        {/* 3. Referral 5% & Weekly Auto-Payout & Co-Host Split */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
            <h5 className="font-black text-emerald-400 flex items-center gap-1.5">
              <Share2 className="w-4 h-4 shrink-0" />
              <span>{isAm ? '3. የ5% የግብዣ ኮሚሽን (90 ቀናት)' : '3. 5% Referral Commission (90 Days)'}</span>
            </h5>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {isAm
                ? 'አዲስ ተጠቃሚ በጋባዥ ሊንክ ሲገባ ከመድረኩ 30% ድርሻ ላይ 5% ለ90 ቀናት ለጋባዡ ይከፈላል (የፈጣሪውን 70% ሳይነካ)።'
                : 'Referrers earn 5% OWC on referred user coin/VIP purchases for 90 days—funded strictly from Platform 30% share.'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
            <h5 className="font-black text-amber-300 flex items-center gap-1.5">
              <Zap className="w-4 h-4 shrink-0" />
              <span>{isAm ? '4. 24/7 ጥያቄ (በ24 ሰዓት የሚከፈል) እና Co-Host Split' : '4. 24/7 Request · Paid Within 24h & Co-Host Split'}</span>
            </h5>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {isAm
                ? '10,000 OWC የሞሉ ፈጣሪዎች በፈለጉት ሰዓት ጥያቄ ያቀርባሉ (በ24 ሰዓት 1 ጊዜ · እስከ 500,000 OWC)፤ ክፍያው በ24 ሰዓት ተረጋግጦ ይከፈላል። የቦነስ ሳንቲሞች ለስጦታ ያገለግላሉ፣ ነገር ግን ወደ ገንዘብ አይቀየሩም።'
                : 'Creators with ≥ 10,000 OWC may request payout 24/7 (max 1x / 24h, up to 500,000 OWC/day). Requests are verified and paid within 24 hours. Bonus coins are giftable but non-withdrawable.'}
            </p>
          </div>
        </div>

        {/* Rate Reference */}
        <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-center gap-2 text-[11px] font-bold text-amber-300 text-center">
          <Coins className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            1,000 OWC = $1.00 USD ·{' '}
            {isAm
              ? 'ያልተገደበ የ9-ቋንቋ ትርጉም · በ24 ሰዓት የተረጋገጠ ክፍያ (10,000–500,000 OWC)'
              : 'Unlimited 9-Language Translation · 24h Verified Payout (10,000–500,000 OWC)'}
          </span>
        </div>

        {/* Footer info */}
        <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-white font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            {isAm ? 'የተጣራ 70/30+ ቀመር · 100% ግልጽ ኦዲት' : 'Transparent 70/30+ Split · Live Audited'}
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 text-slate-950 font-black rounded-xl cursor-pointer"
          >
            {isAm ? 'ተረድቻለሁ' : 'Got It'}
          </button>
        </div>
      </div>
    </div>
  );
};

