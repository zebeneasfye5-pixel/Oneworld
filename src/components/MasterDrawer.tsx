import React, { useState } from 'react';
import {
  X,
  Search,
  Home,
  Users,
  ShieldAlert,
  HeartHandshake,
  Sparkles,
  Flame,
  Store,
  GraduationCap,
  Briefcase,
  Brain,
  Compass,
  Scale,
  Receipt,
  Lock,
  BookOpen,
  Smartphone,
  WifiOff,
  CheckCircle2,
  Globe2,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Wallet,
  Globe,
  UserPlus,
  Gamepad2,
  Coins,
  Landmark,
  Plus,
  Radio
} from 'lucide-react';
import { AppLanguage, TRANSLATIONS, APP_LANGUAGES } from '../i18n/translations';
import { UserProfile } from './AuthModal';
import { OneWorldLogo } from './OneWorldLogo';
import { Room, VipTier } from '../types';

export type HouseId =
  | 'h1'  // የሁሉም የጋራ ቤት
  | 'h2'  // የስጋ ዘመድ ቤት
  | 'h3'  // የባለስልጣን ቤት
  | 'h4'  // የሚስጥር ቤት
  | 'h5'  // የሰርግ ቤት
  | 'h6'  // የእምነት ቤት
  | 'h7'  // የህግ ግንዛቤና ምክክር ቤት
  | 'h8'  // የታለንት ሾው ቤት
  | 'h9'  // የማስታወቂያና የገበያ ቤት
  | 'h10' // የትምህርት ቤት
  | 'h11' // ተቋማዊ ስልጠና መስጫ አዳራሽ
  | 'h12' // የሳይኮሎጂ እና የጤና አገልግሎት ቤት
  | 'h13' // የድለላና ፈላጊ/ተፈላጊ ቤት
  | 'h14' // የማህበረሰብ ሽምግልናና እርቅ ቤት
  | 'h15' // የአገልግሎት ክፍያ መረጃ ቤት
  | 'h16'; // የቱሪዝም እና የቅርስ ቤት (Global Tourism & Heritage Expo)

interface MasterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeHouse: HouseId;
  onSelectHouse: (id: HouseId) => void;
  currentLang: AppLanguage;
  onLanguageChange: (lang: AppLanguage) => void;
  user: UserProfile | null;
  balanceETB?: number;
  balanceUSD?: number;
  balanceOWC?: number;
  vipTier?: VipTier;
  royaltyPoints?: number;
  onOpenWallet?: () => void;
  onOpenAuth: () => void;
  onOpenBuilderVault: () => void;
  onOpenCharter: () => void;
  onOpenRevenueFormula?: () => void;
  onOpenAdminAudit?: () => void;
  onOpenInvite?: () => void;
  onSelectAuxTarget?: (target: 'games' | 'equb' | 'bank') => void;
  rooms?: Room[];
  currentRoomId?: string;
  onSelectRoom?: (room: Room) => void;
  onOpenCreateRoom?: () => void;
  isOnline?: boolean;
  onInstallPwa: () => void;
  isInstallable: boolean;
  onLogout?: () => void;
}

export const MasterDrawer: React.FC<MasterDrawerProps> = ({
  isOpen,
  onClose,
  activeHouse,
  onSelectHouse,
  currentLang,
  onLanguageChange,
  user,
  balanceETB = 0,
  balanceOWC,
  vipTier = 'free',
  royaltyPoints = 0,
  onOpenWallet,
  onOpenAuth,
  onOpenBuilderVault,
  onOpenCharter,
  onOpenRevenueFormula,
  onOpenAdminAudit,
  onOpenInvite,
  onSelectAuxTarget,
  rooms = [],
  currentRoomId,
  onSelectRoom,
  onOpenCreateRoom,
  isOnline = true,
  onInstallPwa,
  isInstallable,
  onLogout
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showSubRoomsInDrawer, setShowSubRoomsInDrawer] = useState(false);
  const t = TRANSLATIONS[currentLang] || TRANSLATIONS.am;

  if (!isOpen) return null;

  const housesList: { id: HouseId; num: number; icon: React.ComponentType<{ className?: string }>; title: string; desc: string }[] = [
    { id: 'h1', num: 1, icon: Home, title: t.houses.h1.title, desc: t.houses.h1.desc },
    { id: 'h2', num: 2, icon: Users, title: t.houses.h2.title, desc: t.houses.h2.desc },
    { id: 'h3', num: 3, icon: ShieldAlert, title: t.houses.h3.title, desc: t.houses.h3.desc },
    { id: 'h4', num: 4, icon: HeartHandshake, title: t.houses.h4.title, desc: t.houses.h4.desc },
    { id: 'h5', num: 5, icon: Sparkles, title: t.houses.h5.title, desc: t.houses.h5.desc },
    { id: 'h6', num: 6, icon: BookOpen, title: t.houses.h6.title, desc: t.houses.h6.desc },
    { id: 'h7', num: 7, icon: ShieldCheck, title: t.houses.h7.title, desc: t.houses.h7.desc },
    { id: 'h8', num: 8, icon: Flame, title: t.houses.h8.title, desc: t.houses.h8.desc },
    { id: 'h9', num: 9, icon: Store, title: t.houses.h9.title, desc: t.houses.h9.desc },
    { id: 'h10', num: 10, icon: GraduationCap, title: t.houses.h10.title, desc: t.houses.h10.desc },
    { id: 'h11', num: 11, icon: Briefcase, title: t.houses.h11.title, desc: t.houses.h11.desc },
    { id: 'h12', num: 12, icon: Brain, title: t.houses.h12.title, desc: t.houses.h12.desc },
    { id: 'h13', num: 13, icon: Compass, title: t.houses.h13.title, desc: t.houses.h13.desc },
    { id: 'h14', num: 14, icon: Scale, title: t.houses.h14.title, desc: t.houses.h14.desc },
    { id: 'h15', num: 15, icon: Receipt, title: t.houses.h15.title, desc: t.houses.h15.desc },
    { id: 'h16', num: 16, icon: Globe2, title: t.houses.h16.title, desc: t.houses.h16.desc }
  ];

  const filteredHouses = housesList.filter(
    (h) =>
      h.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      h.desc.toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(h.num).includes(searchQuery)
  );

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
      />

      {/* Left Dashboard Drawer Panel */}
      <aside
        aria-label={t.header.openDashboard}
        className="relative w-[92vw] max-w-md bg-[#0b0f19] border-r border-slate-800 h-full max-h-[100dvh] flex flex-col z-10 shadow-2xl overflow-hidden"
      >
        {/* Sticky Compact Drawer Header */}
        <div className="shrink-0 px-4 py-3.5 border-b border-slate-800 bg-[#0f1422] flex items-center justify-between gap-3">
          <OneWorldLogo size="sm" showText={true} showSubtitle={false} className="min-w-0" />

          <button
            type="button"
            onClick={onClose}
            aria-label="ዝጋ"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 hover:text-white cursor-pointer flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Unified Scrollable Body — zero fixed-panel squeeze, zero overlap */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-6">
          {/* 1. Account & Profile Card */}
          <section className="p-4 rounded-2xl bg-slate-900/75 border border-slate-800 space-y-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-gradient-to-br from-amber-500 to-emerald-600 flex items-center justify-center text-slate-950 font-black text-sm shadow-md shrink-0 overflow-hidden">
                {user?.avatarUrl && !user.isGuest ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{user?.fullName?.charAt(0) || '👤'}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="text-sm font-black text-white break-words leading-snug">
                    {user?.isGuest || !user ? 'እንግዳ ተጠቃሚ (Guest)' : user.fullName}
                  </div>
                  {vipTier === 'vip' && (
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[9px] font-black">
                      👑 VIP
                    </span>
                  )}
                  {vipTier === 'plus' && (
                    <span className="px-1.5 py-0.5 rounded-md bg-sky-500/25 border border-sky-400/50 text-sky-300 text-[9px] font-black">
                      ⭐ Plus
                    </span>
                  )}
                </div>
                <div className="text-xs text-amber-400 font-semibold break-words mt-0.5">
                  {user?.isGuest || !user ? 'ያልተመዘገበ' : user.roleTitle || 'የማህበረሰብ አባል'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className={`flex-1 min-h-[44px] px-3 py-2 text-xs font-black rounded-xl border cursor-pointer transition shadow-sm ${
                  user?.isGuest || !user
                    ? 'bg-amber-500 text-slate-950 border-amber-400 hover:bg-amber-400'
                    : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border-amber-500/40'
                }`}
              >
                {user?.isGuest || !user ? 'ግባ / ተመዝገብ' : 'ፕሮፋይል አስተካክል'}
              </button>

              {user && !user.isGuest && onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLogout();
                  }}
                  className="shrink-0 min-h-[44px] px-4 py-2 bg-red-950/70 hover:bg-red-900 text-red-200 border border-red-700/70 text-xs font-black rounded-xl cursor-pointer transition"
                  title="ከመለያ ውጣ"
                >
                  ውጣ
                </button>
              )}
            </div>
          </section>

          {/* 2. Wallet Balance (Oneworld Coins - OWC) & Language Selection */}
          <section className="space-y-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onOpenWallet) onOpenWallet();
              }}
              className="w-full p-4 bg-gradient-to-br from-amber-950/35 via-slate-900 to-slate-950 border border-amber-500/45 hover:border-amber-400 rounded-2xl flex items-center justify-between gap-3 text-left cursor-pointer transition shadow-md group"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shadow-md shrink-0">
                  <Coins className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-300 leading-tight">
                    Oneworld Coins ({t.balance})
                  </div>
                  <div className="text-base font-black text-amber-300 group-hover:text-amber-200 transition-colors tabular-nums mt-0.5">
                    {(typeof balanceOWC === 'number' ? balanceOWC : Math.round(balanceETB / 0.12)).toLocaleString()} OWC
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 px-3 py-1.5 rounded-xl text-xs text-amber-300 font-black shrink-0 tabular-nums">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>+{royaltyPoints}</span>
              </div>
            </button>

            <div className="p-3.5 bg-slate-900/75 border border-slate-800 rounded-2xl space-y-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-amber-400 shrink-0" />
                <label htmlFor="drawer-lang-select" className="text-xs font-bold text-slate-200">
                  {t.header.selectLanguage}
                </label>
              </div>
              <select
                id="drawer-lang-select"
                aria-label={t.header.selectLanguage}
                value={currentLang}
                onChange={(e) => onLanguageChange(e.target.value as AppLanguage)}
                className="w-full min-h-[44px] bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-2 text-sm font-bold focus:outline-none focus:border-amber-400 cursor-pointer"
              >
                {APP_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-slate-900 text-white font-bold">
                    {lang.flag} {lang.nativeName}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* 3. Platform Modules & Invite */}
          <section className="pt-2 border-t border-slate-800/80 space-y-3">
            <div className="text-xs font-black text-amber-400 px-1">
              ዋና አገልግሎቶችና ግብዣ
            </div>

            {onSelectAuxTarget && (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSelectAuxTarget('games');
                    onClose();
                  }}
                  className="min-h-[76px] p-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/40 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer transition"
                >
                  <Gamepad2 className="w-5 h-5 text-amber-400 shrink-0" />
                  <span className="text-xs font-black text-slate-100 leading-tight">ውድድሮች</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectAuxTarget('equb');
                    onClose();
                  }}
                  className="min-h-[76px] p-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/40 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer transition"
                >
                  <Coins className="w-5 h-5 text-amber-400 shrink-0" />
                  <span className="text-xs font-black text-slate-100 leading-tight">የማህበረሰብ ሽልማት</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectAuxTarget('bank');
                    onClose();
                  }}
                  className="min-h-[76px] p-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/40 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer transition"
                >
                  <Wallet className="w-5 h-5 text-amber-400 shrink-0" />
                  <span className="text-xs font-black text-slate-100 leading-tight">
                    {currentLang === 'am' ? 'ቦርሳ እና ክፍያ' : 'ቦርሳ እና ክፍያ (Wallet)'}
                  </span>
                </button>
              </div>
            )}

            {onOpenInvite && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenInvite();
                }}
                className="w-full min-h-[48px] flex items-center justify-between gap-2 px-4 py-3 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-500/50 rounded-2xl text-xs font-black text-emerald-200 cursor-pointer transition shadow-sm"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserPlus className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-left leading-snug">ሰዎችን ጋብዝ እና ሊንኩን አጋራ</span>
                </div>
                <ChevronRight className="w-4 h-4 text-emerald-300 shrink-0" />
              </button>
            )}
          </section>

          {/* 4. Sub-Halls & Personal Room Creation */}
          {rooms.length > 0 && onSelectRoom && (
            <section className="pt-2 border-t border-slate-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowSubRoomsInDrawer((prev) => !prev)}
                  className="min-h-[40px] px-1 text-xs font-black text-amber-400 hover:text-amber-300 flex items-center gap-2 cursor-pointer"
                >
                  <Radio className="w-4 h-4 shrink-0" />
                  <span>ተጓዳኝ ንዑስ አዳራሾች ({rooms.length})</span>
                  {showSubRoomsInDrawer ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                {onOpenCreateRoom && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCreateRoom();
                    }}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer shrink-0 transition"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>የግል አዳራሽ ክፈት</span>
                  </button>
                )}
              </div>

              {showSubRoomsInDrawer && (
                <div className="space-y-2">
                  {rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => {
                        onSelectRoom(room);
                        onSelectHouse('h1');
                        onClose();
                      }}
                      className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl border text-left transition flex items-center justify-between gap-3 cursor-pointer ${
                        room.id === currentRoomId
                          ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                          : 'bg-slate-900/60 border-slate-800 text-slate-100 hover:bg-slate-800/75'
                      }`}
                    >
                      <span className="text-xs font-bold leading-snug break-words flex-1 min-w-0">
                        {currentLang === 'am' ? room.titleAm : room.titleEn || room.titleAm}
                      </span>
                      <span className="text-xs font-mono font-black text-amber-400 shrink-0 tabular-nums">
                        {room.totalAudience.toLocaleString()}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 5. All 16 Houses Directory */}
          <section className="pt-2 border-t border-slate-800/80 space-y-3">
            <div className="text-xs font-black text-amber-400 px-1">
              {t.drawer.housesHeading}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder={t.drawer.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full min-h-[44px] bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-3 py-2 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="space-y-2">
              {filteredHouses.map((house) => {
                const isSelected = activeHouse === house.id;
                return (
                  <button
                    key={house.id}
                    type="button"
                    onClick={() => {
                      onSelectHouse(house.id);
                      onClose();
                    }}
                    className={`w-full p-3.5 rounded-2xl border text-left transition-all flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-500/60 shadow-md ring-1 ring-amber-500/30'
                        : 'bg-slate-900/50 border-slate-800/90 hover:bg-slate-800/75 hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 mt-0.5 tabular-nums ${
                        isSelected ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {house.num}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-black text-white leading-snug break-words">
                        {house.title}
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed line-clamp-2 break-words m-0">
                        {house.desc}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* 6. Governance, Revenue, Vault, Audit & System */}
          <section className="pt-3 border-t border-slate-800/80 space-y-2.5 pb-4">
            <div className="text-xs font-black text-amber-400 px-1">
              ህግ፣ ኦዲት እና ስርዓት
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {onOpenRevenueFormula && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenRevenueFormula();
                  }}
                  className="min-h-[46px] flex items-center gap-2 px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-2xl text-xs font-extrabold text-amber-300 cursor-pointer transition text-left"
                >
                  <Scale className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="leading-snug">{currentLang === 'am' ? 'የገቢ ቀመር (70/30)' : 'Revenue Formula (70/30)'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCharter();
                }}
                className="min-h-[46px] flex items-center gap-2 px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-2xl text-xs font-extrabold text-slate-100 cursor-pointer transition text-left"
              >
                <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="leading-snug">{t.announcements.charterBtn}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBuilderVault();
              }}
              className="w-full min-h-[48px] flex items-center justify-between gap-2 px-4 py-3 bg-amber-950/40 hover:bg-amber-950/60 border border-amber-600/50 rounded-2xl text-xs font-black text-amber-300 cursor-pointer transition shadow-sm"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="break-words text-left leading-snug">{t.announcements.vaultBtn}</span>
              </div>
              <span className="text-xs font-bold text-amber-200 shrink-0">ቀጥታ →</span>
            </button>

            {onOpenAdminAudit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdminAudit();
                }}
                className="w-full min-h-[48px] flex items-center justify-between gap-2 px-4 py-3 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-2xl text-xs font-extrabold text-slate-100 cursor-pointer transition"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="break-words text-left leading-snug">የኦዲትና አስተዳደር ማዕከል (Audit)</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            )}

            {isInstallable && (
              <button
                type="button"
                onClick={onInstallPwa}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 py-3 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 text-white font-black rounded-2xl text-xs shadow-md cursor-pointer transition"
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>{t.installApp}</span>
              </button>
            )}

            {/* Clean Footer Status */}
            <div className="pt-3 mt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-300">
              <span className={`flex items-center gap-1.5 ${isOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
                {isOnline ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <WifiOff className="w-4 h-4 shrink-0" />
                )}
                <span>{isOnline ? t.announcements.offlineReadyNotice : 'ከመስመር ውጭ (Offline Mode)'}</span>
              </span>
              <span className="text-amber-400">ዘበነ አስፍዬ (Zebene Asfye)</span>
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
};
