import React from 'react';
import { AppLanguage, TRANSLATIONS } from '../i18n/translations';
import { Users, Menu } from 'lucide-react';
import { UserProfile } from './AuthModal';
import { OneWorldLogo } from './OneWorldLogo';

interface HeaderProps {
  currentLang: AppLanguage;
  onLanguageChange?: (lang: AppLanguage) => void;
  balanceETB?: number;
  balanceUSD?: number;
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
  onlineCount = 1,
  onOpenDrawer
}) => {
  const t = TRANSLATIONS[currentLang] || TRANSLATIONS.am;

  return (
    <header className="sticky top-0 z-40 bg-[#0c0f17]/95 backdrop-blur-md border-b border-slate-800/80 px-3 sm:px-4 lg:px-8 py-2.5 sm:py-3">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        {/* Dashboard Drawer Trigger + Primary Oneworld Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onOpenDrawer}
            aria-label={t.header.openDashboard}
            className="p-2 rounded-xl bg-slate-900 border border-slate-700/80 hover:bg-slate-800 text-amber-400 hover:text-white transition-all shadow-md cursor-pointer flex items-center justify-center group flex-shrink-0"
          >
            <Menu className="w-5 h-5 group-hover:scale-110 transition-transform" />
          </button>

          <OneWorldLogo size="md" showText={true} showSubtitle={false} />
        </div>

        {/* Live Global Presence */}
        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-900/90 border border-slate-800 rounded-xl text-xs text-slate-300 flex-shrink-0">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <Users className="w-3.5 h-3.5 text-slate-300 hidden xs:inline" />
          <span className="font-extrabold text-white">{Math.max(1, onlineCount).toLocaleString()}</span>
          <span className="text-[11px] text-emerald-400 font-black">{t.header.live}</span>
        </div>
      </div>
    </header>
  );
};
