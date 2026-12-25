import React from 'react';
import { ShieldCheck, FileText, Lock, Receipt, Mail, Globe } from 'lucide-react';
import type { AppLanguage } from '../i18n/translations';

export type LegalDocType = 'terms' | 'privacy' | 'refund' | 'contact';

interface LegalTrustFooterProps {
  currentLang: AppLanguage;
  onOpenDoc: (doc: LegalDocType) => void;
}

export const LegalTrustFooter: React.FC<LegalTrustFooterProps> = ({
  currentLang,
  onOpenDoc
}) => {
  const isAm = currentLang === 'am';

  return (
    <footer className="mt-auto border-t border-amber-500/20 bg-[#090c14]/95 backdrop-blur-md text-slate-300">
      <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-5">
        {/* Top Row: Brand Identity + Interactive Legal Links */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          {/* Left: Platform Trust Summary */}
          <div className="space-y-1.5 max-w-xl">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shadow-md shadow-amber-500/15 shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-black tracking-tight text-white">
                    Oneworld
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300">
                    {isAm ? 'ህጋዊ እና የእምነት ማዕከል' : 'Legal & Trust Center'}
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-slate-400">
                  {isAm
                    ? 'የአለም ህዝቦች የጋራ 16ቱ ቤቶች፣ የቀጥታ ትርጉም እና የOneworld Coins (OWC) ማህበራዊ መድረክ'
                    : 'Global 16-House Communication, Real-Time Translation & Oneworld Coins (OWC) Platform'}
                </p>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 font-medium leading-relaxed pt-0.5">
              {isAm
                ? '18+ · ያልተገደበ የ9-ቋንቋ ቀጥታ AI ትርጉም · ጨዋታዎች በነጻ XP ብቻ። Oneworld Coins (OWC) የመድረኩ ምናባዊ ክሬዲቶች እንጂ የባንክ ተቀማጭ ወይም ሕጋዊ ገንዘብ አይደሉም።'
                : '18+ · Unlimited live 9-language AI translation · Games use free XP only. Oneworld Coins (OWC) are virtual platform credits—not a bank deposit or legal tender currency.'}
            </p>
          </div>

          {/* Right: Interactive Footer Navigation Links */}
          <nav
            aria-label="Legal and Support Links"
            className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 lg:justify-end"
          >
            <button
              type="button"
              onClick={() => onOpenDoc('terms')}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#101626] hover:bg-[#171f35] border border-slate-800 hover:border-amber-500/45 text-xs font-bold text-slate-200 hover:text-amber-300 transition cursor-pointer text-left"
            >
              <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{isAm ? 'የአጠቃቀም ደንብ (Terms)' : 'Terms of Service'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDoc('privacy')}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#101626] hover:bg-[#171f35] border border-slate-800 hover:border-amber-500/45 text-xs font-bold text-slate-200 hover:text-amber-300 transition cursor-pointer text-left"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{isAm ? 'የግላዊነት ፖሊሲ (Privacy)' : 'Privacy Policy'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDoc('refund')}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#101626] hover:bg-[#171f35] border border-slate-800 hover:border-amber-500/45 text-xs font-bold text-slate-200 hover:text-amber-300 transition cursor-pointer text-left"
            >
              <Receipt className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{isAm ? 'የክፍያና ተመላሽ ሕግ (Refund)' : 'Payment & Refund Policy'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDoc('contact')}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/35 text-xs font-bold text-amber-300 hover:text-amber-200 transition cursor-pointer text-left"
            >
              <Mail className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{isAm ? 'ድጋፍ ያግኙ (Contact Support)' : 'Contact Support'}</span>
            </button>
          </nav>
        </div>

        {/* Bottom Trust Strip */}
        <div className="pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-[11px] font-semibold text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              © {new Date().getFullYear()} Oneworld Platform ·{' '}
              {isAm ? 'ሁሉም መብቶች የተጠበቁ ናቸው' : 'All Rights Reserved'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
            <span>🇪🇹 Chapa (ETB)</span>
            <span>🌍 Lemon Squeezy / Crypto (USD)</span>
            <span className="text-amber-300/90">
              {isAm
                ? '70% ለፈጣሪ / 30% ለመድረክ · በ24 ሰዓት የተረጋገጠ ክፍያ · ዝቅተኛው 10,000 OWC'
                : '70% Creator / 30% Platform · 24h Verified Payouts · 10,000 OWC Min'}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
};
