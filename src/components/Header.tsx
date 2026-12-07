import React from 'react';
import { AppLanguage, TRANSLATIONS } from '../i18n/translations';
import { Users, Menu, Coins, Crown, Star } from 'lucide-react';
import { UserProfile } from './AuthModal';
import { OneWorldLogo } from './OneWorldLogo';
import { VipTier } from '../types';

interface HeaderProps {
  currentLang: AppLanguage;
  onLanguageChange?: (lang: AppLanguage) => void;
  balanceETB?: number;
  balanceUSD?: number;
  balanceOWC?: number;
  vipTier?: VipTier;
  royaltyPoints?: number;
  onlineCount?: number;
  onOpenWallet?: () => void;
  onOpenDrawer: () => void;
  onOpenBuilderVault?: () => void;
  onOpenAuth?: () => void;
  onOpenInvite?: () => void;
  user?: UserProfile | null;
  onInstallPwa?: () => void;
  isInstallable?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  currentLang,
  balanceETB = 0,
  balanceOWC,
  vipTier = 'free',
  onlineCount = 1,
  onOpenWallet,
  onOpenDrawer
}) => {
  const t = TRANSLATIONS[currentLang] || TRANSLATIONS.am;
  const displayOWC = typeof balanceOWC === 'number' ? balanceOWC : Math.round(balanceETB / 0.12);

  return (
    <header className="sticky top-0 z-40 bg-[#0c0f17]/95 backdrop-blur-md border-b border-slate-800/80 px-2.5 sm:px-4 lg:px-8 py-2 sm:py-2.5">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
        {/* Dashboard Drawer Trigger + Primary Oneworld Title */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          <button
            onClick={onOpenDrawer}
            aria-label={t.header.openDashboard}
            className="min-w-[40px] min-h-[40px] p-2 rounded-xl bg-slate-900 border border-slate-700/80 hover:bg-slate-800 text-amber-400 hover:text-white transition-all shadow-md cursor-pointer flex items-center justify-center group shrink-0"
          >
            <Menu className="w-5 h-5 group-hover:scale-110 transition-transform" />
          </button>

          <OneWorldLogo size="md" showText={true} showSubtitle={false} className="min-w-0 flex-1" />
        </div>

        {/* Right Controls: Golden OWC Coin Balance + VIP Badge + Live Presence */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {vipTier === 'vip' && (
            <span
              title="Oneworld VIP Member"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 text-[10px] font-black shadow shrink-0"
            >
              <Crown className="w-3 h-3" />
              <span>VIP</span>
            </span>
          )}
          {vipTier === 'plus' && (
            <span
              title="Oneworld Plus Member"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-300 text-[10px] font-black shrink-0"
            >
              <Star className="w-3 h-3" />
              <span>Plus</span>
            </span>
          )}

          {onOpenWallet && (
            <button
              type="button"
              onClick={onOpenWallet}
              title="Oneworld Global Wallet & Coins (OWC)"
              className="min-h-[38px] flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 bg-amber-950/50 hover:bg-amber-900/60 border border-amber-500/50 rounded-xl text-[11px] sm:text-xs text-amber-300 font-black cursor-pointer transition shadow-sm whitespace-nowrap shrink-0"
            >
              <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="tabular-nums">{displayOWC.toLocaleString()} OWC</span>
            </button>
          )}

          <div className="min-h-[38px] flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 bg-slate-900/90 border border-slate-800 rounded-xl text-[11px] sm:text-xs text-slate-300 whitespace-nowrap shrink-0">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <Users className="w-3.5 h-3.5 text-slate-300 hidden sm:inline shrink-0" />
            <span className="font-extrabold text-white tabular-nums">{Math.max(1, onlineCount).toLocaleString()}</span>
            <span className="text-[10px] sm:text-[11px] text-emerald-400 font-black hidden sm:inline">{t.header.live}</span>
            <span className="text-[10px] text-emerald-400 font-black sm:hidden">Live</span>
          </div>
        </div>
      </div>
    </header>
  );
};

