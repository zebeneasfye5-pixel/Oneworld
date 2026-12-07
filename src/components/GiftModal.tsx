import React, { useState } from 'react';
import { RoomOccupant, VirtualGift, LanguageCode } from '../types';
import { VIRTUAL_GIFTS } from '../data/initialData';
import { X, Gift, Coins } from 'lucide-react';
import { AppLanguage, TRANSLATIONS } from '../i18n/translations';

interface GiftModalProps {
  recipient: RoomOccupant | null;
  userBalanceETB: number;
  isOpen: boolean;
  onClose: () => void;
  onSendGift: (gift: VirtualGift, recipient: RoomOccupant) => void;
  userLang?: LanguageCode;
}

type GiftFilterTier = 'all' | VirtualGift['rarity'];

const TIER_TABS: {
  id: GiftFilterTier;
  labelAm: string;
  labelEn: string;
  rangeLabel: string;
}[] = [
  { id: 'all', labelAm: 'ሁሉም', labelEn: 'All', rangeLabel: '14' },
  { id: 'common', labelAm: 'መነሻ', labelEn: 'Starter', rangeLabel: '10–150' },
  { id: 'rare', labelAm: 'ተወዳጅ', labelEn: 'Popular', rangeLabel: '250–750' },
  { id: 'epic', labelAm: 'ልዩ', labelEn: 'Epic', rangeLabel: '1K–2.5K' },
  { id: 'legendary', labelAm: 'ከፍተኛ', labelEn: 'Legendary', rangeLabel: '5K–10K' },
  { id: 'royal', labelAm: 'ሮያል', labelEn: 'Royal', rangeLabel: '25K' }
];

const RARITY_STYLES: Record<
  VirtualGift['rarity'],
  { badgeAm: string; badgeEn: string; badgeClass: string; borderHover: string }
> = {
  common: {
    badgeAm: 'መነሻ',
    badgeEn: 'Starter',
    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
    borderHover: 'hover:border-slate-500 hover:bg-slate-800/70'
  },
  rare: {
    badgeAm: 'ተወዳጅ',
    badgeEn: 'Popular',
    badgeClass: 'bg-sky-950/70 text-sky-300 border-sky-500/40',
    borderHover: 'hover:border-sky-400/60 hover:bg-sky-950/25'
  },
  epic: {
    badgeAm: 'ልዩ',
    badgeEn: 'Epic',
    badgeClass: 'bg-purple-950/70 text-purple-300 border-purple-500/40',
    borderHover: 'hover:border-purple-400/60 hover:bg-purple-950/25'
  },
  legendary: {
    badgeAm: 'ከፍተኛ',
    badgeEn: 'Legendary',
    badgeClass: 'bg-amber-950/70 text-amber-300 border-amber-500/50',
    borderHover: 'hover:border-amber-400/70 hover:bg-amber-950/30'
  },
  royal: {
    badgeAm: 'ሮያል VIP',
    badgeEn: 'Royal VIP',
    badgeClass: 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 border-amber-300',
    borderHover: 'hover:border-amber-300 hover:bg-amber-950/40'
  }
};

export const GiftModal: React.FC<GiftModalProps> = ({
  recipient,
  userBalanceETB,
  isOpen,
  onClose,
  onSendGift,
  userLang = 'am'
}) => {
  const [selectedTier, setSelectedTier] = useState<GiftFilterTier>('all');

  if (!isOpen || !recipient) return null;

  const isAm = userLang === 'am';
  const t = TRANSLATIONS[userLang as AppLanguage] || TRANSLATIONS.am;

  const filteredGifts =
    selectedTier === 'all'
      ? VIRTUAL_GIFTS
      : VIRTUAL_GIFTS.filter((g) => g.rarity === selectedTier);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div className="bg-[#121829] border border-slate-700/80 rounded-2xl w-full max-w-xl max-h-[88vh] flex flex-col p-5 sm:p-6 shadow-2xl relative">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 text-slate-400 hover:text-white p-1.5 rounded-lg bg-slate-800/70 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-4 pr-8 shrink-0">
          <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 flex-shrink-0">
            <Gift className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-1.5">
              {t.roomStage.sendGift}
            </h3>
            <p className="text-xs text-slate-400">
              <span className="text-amber-300 font-semibold">{recipient.name}</span> ({t.chairs.seatPrefix}
              {recipient.seatNumber})
            </p>
          </div>
        </div>

        {/* Balance Strip */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 mb-3 flex items-center justify-between text-xs shrink-0">
          <span className="text-slate-400 flex items-center gap-1.5">
            <Coins className="w-4 h-4 text-amber-400" />
            <span>{t.balance}:</span>
          </span>
          <div className="flex items-center gap-2">
            <span className="font-black text-amber-300 tabular-nums">
              {userBalanceETB.toLocaleString()} OWC
            </span>
            <span className="text-[11px] text-slate-400 tabular-nums">
              (${(userBalanceETB / 1000).toFixed(2)})
            </span>
          </div>
        </div>

        {/* Tier Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-3 shrink-0">
          {TIER_TABS.map((tab) => {
            const active = selectedTier === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedTier(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black whitespace-nowrap border transition cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 border-amber-300 shadow'
                    : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                <span>{isAm ? tab.labelAm : tab.labelEn}</span>
                <span
                  className={`text-[10px] font-bold ${
                    active ? 'text-slate-900/80' : 'text-slate-500'
                  }`}
                >
                  {tab.rangeLabel}
                </span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Gift Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 overflow-y-auto pr-1 pb-2">
          {filteredGifts.map((gift) => {
            const canAfford = userBalanceETB >= gift.priceETB;
            const style = RARITY_STYLES[gift.rarity];
            const usdApprox = (gift.priceETB / 1000).toFixed(gift.priceETB < 100 ? 2 : 2);
            return (
              <button
                key={gift.id}
                type="button"
                disabled={!canAfford}
                onClick={() => onSendGift(gift, recipient)}
                className={`relative flex flex-col items-center text-center p-3 rounded-xl border transition-all ${
                  canAfford
                    ? `bg-slate-800/50 border-slate-700/80 cursor-pointer hover:scale-[1.02] ${style.borderHover}`
                    : 'bg-slate-900/30 border-slate-800 opacity-50 cursor-not-allowed'
                }`}
              >
                <span
                  className={`self-end text-[9px] font-black px-1.5 py-0.5 rounded border mb-1 ${style.badgeClass}`}
                >
                  {isAm ? style.badgeAm : style.badgeEn}
                </span>
                <span className="text-3xl mb-1.5">{gift.icon}</span>
                <span className="text-xs font-bold text-slate-100 leading-tight line-clamp-1">
                  {isAm ? gift.nameAm : gift.nameEn}
                </span>
                <div className="mt-2 text-xs font-black text-amber-400 flex items-center gap-1 tabular-nums">
                  <Coins className="w-3.5 h-3.5 shrink-0" />
                  <span>{gift.priceETB.toLocaleString()} OWC</span>
                </div>
                <span className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                  ≈ ${usdApprox}
                </span>
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-400 text-center pt-3 mt-2 border-t border-slate-800/80 shrink-0">
          * 70% Creator Gift Share / 30% Platform Fee · 1,000 OWC = $1.00 USD / 120 ETB
        </p>
      </div>
    </div>
  );
};
