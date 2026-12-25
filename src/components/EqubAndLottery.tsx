import React, { useState } from 'react';
import { EqubPool } from '../types';
import { INITIAL_EQUB_POOLS } from '../data/initialData';
import confetti from 'canvas-confetti';
import {
  Sparkles,
  Trophy,
  Users,
  ShieldCheck,
  Award
} from 'lucide-react';

interface EqubAndLotteryProps {
  userBalanceETB?: number;
  onDeductBalance?: (amount: number, reason: string) => boolean;
  onCreditBalance?: (amount: number, reason: string) => void;
}

/**
 * Community Unity Points & Friendly Recognition Board.
 * 100% Free entertainment XP points — NO real money deposits, NO fees, NO cash jackpots.
 */
export const EqubAndLottery: React.FC<EqubAndLotteryProps> = () => {
  const [pools, setPools] = useState<EqubPool[]>(INITIAL_EQUB_POOLS);
  const [selectedPoolId, setSelectedPoolId] = useState<string>(INITIAL_EQUB_POOLS[0].id);
  const [communityXP, setCommunityXP] = useState<number>(250);
  const [isDrawing, setIsDrawing] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [winnerNotice, setWinnerNotice] = useState<{ name: string; xp: number } | null>(null);

  const activePool = pools.find((p) => p.id === selectedPoolId) || pools[0];

  const handleJoinCircle = () => {
    setStatusNotice(null);
    const isAlreadyMember = activePool.members.some((m) => m.id === 'user-self');
    if (isAlreadyMember) {
      setStatusNotice('ℹ️ አስቀድመው በዚህ ነፃ የማህበረሰብ ቡድን ውስጥ ተመዝግበዋል።');
      return;
    }

    setPools((prev) =>
      prev.map((pool) =>
        pool.id === activePool.id
          ? {
              ...pool,
              members: [
                ...pool.members,
                {
                  id: 'user-self',
                  name: 'እርስዎ (You)',
                  avatar: '',
                  country: 'ኢትዮጵያ',
                  joinedAt: 'ዛሬ',
                  hasWon: false
                }
              ]
            }
          : pool
      )
    );
    setCommunityXP((xp) => xp + 50);
    try {
      confetti({ particleCount: 40, spread: 55, origin: { y: 0.7 } });
    } catch {}
    setStatusNotice('✅ በነፃ የማህበረሰብ አንድነት ቡድን ተመዝግበዋል (+50 ነፃ XP ነጥብ)!');
  };

  const handleFriendlyDraw = () => {
    if (isDrawing) return;
    if (activePool.members.length === 0) {
      setStatusNotice('⚠️ እባክዎ ቢያንስ 1 አባል ይመዝገብ።');
      return;
    }
    setStatusNotice(null);
    setWinnerNotice(null);
    setIsDrawing(true);

    const eligible = activePool.members.filter((m) => !m.hasWon);
    const chosen =
      eligible.length > 0
        ? eligible[Math.floor(Math.random() * eligible.length)]
        : activePool.members[0];

    setTimeout(() => {
      setIsDrawing(false);
      const rewardXP = 100 * activePool.members.length;
      setWinnerNotice({ name: chosen.name, xp: rewardXP });
      if (chosen.id === 'user-self') {
        setCommunityXP((xp) => xp + rewardXP);
      }
      try {
        confetti({ particleCount: 90, spread: 80, origin: { y: 0.55 } });
      } catch {}

      setPools((prev) =>
        prev.map((p) =>
          p.id === activePool.id
            ? {
                ...p,
                currentRound: Math.min(p.currentRound + 1, p.totalRounds),
                members: p.members.map((m) =>
                  m.id === chosen.id ? { ...m, hasWon: true, wonCycleRound: p.currentRound } : m
                ),
                pastWinners: [
                  {
                    round: p.currentRound,
                    winnerName: chosen.name,
                    amount: rewardXP,
                    date: 'ዛሬ'
                  },
                  ...p.pastWinners
                ]
              }
            : p
        )
      );
    }, 1500);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-emerald-950/40 via-slate-900 to-amber-950/30 border border-slate-800 p-5 rounded-2xl">
        <div>
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-black text-white">
              ነፃ የማህበረሰብ አንድነትና የእውቅና ነጥቦች (Free Community XP)
            </h2>
          </div>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl">
            ይህ ክፍል 100% ነፃ የማህበረሰብ መዝናኛና የእውቅና ነጥብ (XP) መድረክ ነው — ምንም እውነተኛ ገንዘብ፣ የባንክ መዋጮ፣ ወይም የገንዘብ ሎተሪ የለውም።
          </p>
        </div>

        <div className="p-3 bg-emerald-950/40 border border-emerald-500/40 rounded-xl text-xs text-emerald-200 shrink-0">
          <div className="flex items-center gap-1.5 font-black text-emerald-300">
            <ShieldCheck className="w-4 h-4" />
            <span>የእርስዎ ነፃ XP፡ {communityXP.toLocaleString()} XP</span>
          </div>
          <p className="text-[10px] text-slate-400 mt-0.5">
            ለመዝናኛና ለደረጃ ብቻ (No real-money value)
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {pools.map((pool) => (
          <button
            key={pool.id}
            onClick={() => setSelectedPoolId(pool.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedPoolId === pool.id
                ? 'bg-emerald-500 text-slate-950 shadow-md'
                : 'bg-slate-900/60 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            {pool.titleAm}
          </button>
        ))}
      </div>

      <div className="bg-[#101626] border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div>
            <span className="text-[10px] uppercase font-bold text-emerald-400">
              FREE COMMUNITY CIRCLE · NO CASH
            </span>
            <h3 className="text-base font-extrabold text-white">{activePool.titleAm}</h3>
            <p className="text-xs text-slate-400">
              የተሳታፊ እውቅና ነጥብ፡ <strong className="text-amber-300">+50 XP ነፃ</strong>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleJoinCircle}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              በነፃ ተቀላቀል (Join Free)
            </button>
            <button
              disabled={isDrawing}
              onClick={handleFriendlyDraw}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded-xl text-xs font-black cursor-pointer"
            >
              {isDrawing ? 'እየተመረጠ ነው...' : 'የሳምንቱ ኮከብ ምረጥ (Pick Star)'}
            </button>
          </div>
        </div>

        {statusNotice && (
          <div className="p-3 bg-slate-900 border border-emerald-500/40 rounded-xl text-emerald-200 text-xs font-bold">
            {statusNotice}
          </div>
        )}

        {winnerNotice && (
          <div className="p-4 bg-emerald-950/40 border border-emerald-500/50 rounded-xl text-emerald-200 text-xs flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-400" />
            <span>
              የዙሩ የማህበረሰብ ኮከብ፡ <strong>{winnerNotice.name}</strong> (+{winnerNotice.xp.toLocaleString()} ነፃ XP ነጥብ)!
            </span>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-2 text-xs">
            <span className="font-bold text-white flex items-center gap-1.5">
              <Users className="w-4 h-4 text-slate-400" />
              የቡድኑ አባላት ({activePool.members.length})
            </span>
            <span className="text-[11px] text-slate-400">
              ዙር፡ <strong>{activePool.currentRound}</strong> / {activePool.totalRounds}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {activePool.members.map((member) => (
              <div
                key={member.id}
                className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 font-black text-[11px]">
                    {member.name.slice(0, 1)}
                  </div>
                  <div>
                    <div className="font-bold text-white text-[11px] truncate max-w-[95px]">
                      {member.name}
                    </div>
                    <span className="text-[9px] text-slate-500">{member.country}</span>
                  </div>
                </div>
                {member.hasWon ? (
                  <span className="text-[9px] font-bold text-amber-400 bg-amber-950/60 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                    <Sparkles className="w-2.5 h-2.5" /> ኮከብ
                  </span>
                ) : (
                  <span className="text-[9px] text-emerald-400 bg-emerald-950/40 px-1.5 py-0.5 rounded">
                    ንቁ
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
