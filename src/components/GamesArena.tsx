import React, { useState } from 'react';
import { GebetaGame } from './GebetaGame';
import { DamaTacticsGame } from './games/DamaTacticsGame';
import { SpeedMathChallenge } from './games/SpeedMathChallenge';
import { MysteryChestsGame } from './games/MysteryChestsGame';
import { GlobalUniversalTrivia } from './GlobalUniversalTrivia';
import { SenterejChessGame } from './games/SenterejChessGame';
import { QirshCoinGame } from './games/QirshCoinGame';
import { LuckyCoinFlipGame } from './games/LuckyCoinFlipGame';
import { LuckyNumberLotteryGame } from './games/LuckyNumberLotteryGame';
import confetti from 'canvas-confetti';
import { Gamepad2, Disc, ShieldCheck } from 'lucide-react';
import { AppLanguage } from '../i18n/translations';

interface GamesArenaProps {
  onEarnPrize: (amount: number, gameTitle: string) => void;
  currentLang?: AppLanguage;
}

export type GameTabType = 'trivia' | 'qirsh' | 'coinflip' | 'lottery' | 'senterej' | 'gebeta' | 'dama' | 'speedmath' | 'chests' | 'wheel';

export const GamesArena: React.FC<GamesArenaProps> = ({ onEarnPrize, currentLang = 'am' }) => {
  const [activeGameTab, setActiveGameTab] = useState<GameTabType>('trivia');

  // Wheel state (100% free entertainment XP points)
  const [isSpinning, setIsSpinning] = useState(false);
  const [wheelRotation, setWheelRotation] = useState(0);
  const [wheelPrizeWon, setWheelPrizeWon] = useState<string | null>(null);

  const wheelSegments = [
    { label: '50 XP', amount: 50, color: 'from-amber-600 to-amber-800' },
    { label: '20 XP', amount: 20, color: 'from-amber-500 to-amber-700' },
    { label: '100 XP', amount: 100, color: 'from-amber-700 to-yellow-900' },
    { label: 'ነፃ ዙር', amount: 0, color: 'from-slate-800 to-slate-900' },
    { label: '250 XP', amount: 250, color: 'from-amber-600 to-yellow-700' },
    { label: '500 XP', amount: 500, color: 'from-amber-400 to-amber-600' }
  ];

  const handleSpinWheel = () => {
    if (isSpinning) return;
    setIsSpinning(true);
    setWheelPrizeWon(null);

    const chosenIndex = Math.floor(Math.random() * wheelSegments.length);
    const segmentAngle = 360 / wheelSegments.length;
    const extraTurns = (5 + Math.floor(Math.random() * 3)) * 360;
    const targetAngle = extraTurns + chosenIndex * segmentAngle + segmentAngle / 2;

    setWheelRotation(targetAngle);

    setTimeout(() => {
      setIsSpinning(false);
      const won = wheelSegments[chosenIndex];
      setWheelPrizeWon(won.label);
      if (won.amount > 0) {
        try {
          confetti({ particleCount: 90, spread: 80, origin: { y: 0.6 } });
        } catch {}
        onEarnPrize(won.amount, `የመዝናኛ መንኰራኵር ነጥብ (${won.label})`);
      }
    }, 3500);
  };

  const tabs: { id: GameTabType; label: string; icon: string; badge?: string }[] = [
    { id: 'trivia', label: 'ገደብ የለሽ እውቀት (Q&A)', icon: '🧠', badge: 'XP' },
    { id: 'qirsh', label: 'ባህላዊ ቅርሽ (Qirsh)', icon: '🪙', badge: 'ነፃ' },
    { id: 'coinflip', label: 'የሳንቲም ጨዋታ (Coin Flip)', icon: '🦁', badge: 'ነፃ' },
    { id: 'lottery', label: 'የቁጥር ግምት (Number Pick)', icon: '🎲', badge: 'ነፃ' },
    { id: 'senterej', label: 'ሰንጠረዥና ቼስ (Senterej)', icon: '♟️', badge: 'ታክቲክ' },
    { id: 'gebeta', label: 'ባህላዊ ገበጣ (Gebeta)', icon: '🏺', badge: 'ባህላዊ' },
    { id: 'dama', label: 'የታክቲክ ዳማ (Dama)', icon: '🎯' },
    { id: 'speedmath', label: 'ፈጣን ሂሳብ (Speed Math)', icon: '⚡', badge: 'ፈታኝ' },
    { id: 'chests', label: 'የወርቅ ሳጥኖች (Chests)', icon: '👑', badge: 'XP' },
    { id: 'wheel', label: 'የዕድል መንኰራኵር (Wheel)', icon: '🎡' }
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-6">
      {/* Top Banner — Free Entertainment Policy */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-[#0f1422] border-2 border-amber-500/30 p-5 rounded-3xl shadow-xl">
        <div>
          <div className="flex items-center gap-2">
            <Gamepad2 className="w-5 h-5 text-amber-400" />
            <h2 className="text-base md:text-lg font-black text-white">
              ነፃ ባህላዊና የአእምሮ ጨዋታዎች ማዕከል (Free XP Games)
            </h2>
          </div>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl">
            እውቀት ተኮር ጥያቄዎች፣ ሰንጠረዥ፣ ገበጣ፣ ዳማ እና ባህላዊ መዝናኛዎች — ሁሉም 100% ነፃ የመዝናኛ ነጥቦች (XP) ብቻ ናቸው።
          </p>
        </div>

        <div className="flex items-center gap-2 px-4 py-2.5 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-xs font-bold text-emerald-300 shrink-0">
          <ShieldCheck className="w-4 h-4" />
          <span>ነፃ XP ብቻ · ምንም ቁማር / እውነተኛ ገንዘብ የለም</span>
        </div>
      </div>

      {/* Game Tabs Navigation Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
        {tabs.map((tab) => {
          const isActive = activeGameTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveGameTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shadow-md ${
                isActive
                  ? 'bg-amber-500 text-slate-950 shadow-amber-500/20 scale-105 ring-2 ring-amber-400 font-black'
                  : 'bg-slate-900/90 border border-slate-800 text-slate-300 hover:text-white hover:border-amber-500/40'
              }`}
            >
              <span className="text-sm">{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded-md font-mono font-bold ${
                    isActive ? 'bg-slate-950 text-amber-300' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeGameTab === 'trivia' && <GlobalUniversalTrivia onEarnPrize={onEarnPrize} userLang={currentLang} />}
      {activeGameTab === 'qirsh' && <QirshCoinGame onEarnPrize={onEarnPrize} />}
      {activeGameTab === 'coinflip' && <LuckyCoinFlipGame onEarnPrize={onEarnPrize} />}
      {activeGameTab === 'lottery' && <LuckyNumberLotteryGame onEarnPrize={onEarnPrize} />}
      {activeGameTab === 'senterej' && <SenterejChessGame onEarnPrize={onEarnPrize} />}
      {activeGameTab === 'gebeta' && <GebetaGame onGameWin={(prize) => onEarnPrize(prize, 'የገበጣ ጨዋታ XP')} />}
      {activeGameTab === 'dama' && <DamaTacticsGame onEarnPrize={onEarnPrize} />}
      {activeGameTab === 'speedmath' && <SpeedMathChallenge onEarnPrize={onEarnPrize} />}
      {activeGameTab === 'chests' && <MysteryChestsGame onEarnPrize={onEarnPrize} userBalanceETB={1000} />}

      {activeGameTab === 'wheel' && (
        <div className="bg-[#0f1422] border-2 border-amber-500/30 rounded-3xl p-6 shadow-2xl space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <Disc className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-extrabold text-white">
                  የአንድነት መዝናኛ መንኰራኵር (Free XP Wheel)
                </h3>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                በነፃ በማሽከርከር እስከ 500 XP የመዝናኛ ነጥቦችን ያግኙ (እውነተኛ ገንዘብ አይደለም)!
              </p>
            </div>
            {wheelPrizeWon && (
              <span className="text-xs font-bold text-amber-400 animate-pulse">
                ያገኙት፡ {wheelPrizeWon}
              </span>
            )}
          </div>

          <div className="flex flex-col items-center justify-center py-8 relative">
            <div className="w-0 h-0 border-l-[12px] border-l-transparent border-r-[12px] border-r-transparent border-t-[24px] border-t-amber-400 z-20 -mb-3 filter drop-shadow"></div>

            <div
              className="w-72 h-72 rounded-full border-4 border-amber-400 shadow-2xl relative overflow-hidden transition-transform ease-out"
              style={{
                transform: `rotate(${wheelRotation}deg)`,
                transitionDuration: isSpinning ? '3.5s' : '0s'
              }}
            >
              {wheelSegments.map((seg, i) => {
                const angle = 360 / wheelSegments.length;
                const rotateDeg = i * angle;
                return (
                  <div
                    key={i}
                    className={`absolute inset-0 bg-gradient-to-br ${seg.color} flex items-center justify-center text-center`}
                    style={{
                      clipPath: 'polygon(50% 50%, 0 0, 100% 0)',
                      transform: `rotate(${rotateDeg}deg)`,
                      transformOrigin: '50% 50%'
                    }}
                  >
                    <span className="text-xs font-black text-white -mt-20 transform -rotate-90">
                      {seg.label}
                    </span>
                  </div>
                );
              })}

              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-slate-950 border-2 border-amber-400 flex items-center justify-center text-lg z-10 shadow-lg">
                👑
              </div>
            </div>

            <button
              onClick={handleSpinWheel}
              disabled={isSpinning}
              className="mt-8 px-8 py-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 text-slate-950 font-black rounded-2xl text-sm shadow-xl shadow-amber-950/40 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
            >
              {isSpinning ? 'መንኰራኵሩ እየተሽከረከረ ነው...' : 'በነፃ አሽከርክር (Spin Free XP)'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
