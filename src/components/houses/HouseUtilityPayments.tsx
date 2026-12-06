import React, { useState } from 'react';
import {
  Zap,
  Droplets,
  Smartphone,
  Building2,
  ExternalLink,
  Info,
  CheckCircle2,
  BookOpen,
  ShieldCheck
} from 'lucide-react';

interface UtilityProviderGuide {
  id: string;
  nameAm: string;
  nameEn: string;
  provider: string;
  icon: any;
  ussdCode: string;
  officialUrl: string;
  officialUrlLabel: string;
  stepsAm: string[];
  accentClass: string;
}

interface HouseUtilityPaymentsProps {
  userBalanceETB?: number;
  onPayBill?: (amount: number, billName: string) => boolean;
}

const UTILITY_GUIDES: UtilityProviderGuide[] = [
  {
    id: 'telebirr',
    nameAm: 'ቴሌብር እና ኢትዮ ቴሌኮም (Telebirr & Ethio Telecom)',
    nameEn: 'Mobile Airtime, Data & All Utility Bills',
    provider: 'Ethio Telecom Official Portal',
    icon: Smartphone,
    ussdCode: '*127#',
    officialUrl: 'https://www.ethiotelecom.et/telebirr/',
    officialUrlLabel: 'ethiotelecom.et/telebirr',
    stepsAm: [
      'በስልክዎ የTelebirr SuperApp ይክፈቱ ወይም *127# ይደውሉ።',
      '"Pay Merchant / Utility Payment" የሚለውን ይምረጡ።',
      'የመብራት (EEU)፣ የውሃ (AAWSA) ወይም የቴሌኮም የደንበኛ ቁጥር ያስገቡ።',
      'መጠኑን አረጋግጠው በፒን ቁጥርዎ ክፍያውን በቀጥታ ያጠናቅቁ።'
    ],
    accentClass: 'border-emerald-500/40 bg-emerald-950/25 text-emerald-300'
  },
  {
    id: 'cbe',
    nameAm: 'የኢትዮጵያ ንግድ ባንክ (Commercial Bank of Ethiopia - CBE)',
    nameEn: 'CBE Mobile Banking & USSD Utility Guide',
    provider: 'Commercial Bank of Ethiopia',
    icon: Building2,
    ussdCode: '*889#',
    officialUrl: 'https://www.combanketh.et/',
    officialUrlLabel: 'combanketh.et',
    stepsAm: [
      'የCBE Mobile Banking መተግበሪያን ይክፈቱ ወይም *889# ይደውሉ።',
      '"Utilities / Pay Bills" ክፍል ውስጥ ይግቡ።',
      'የመብራት፣ የውሃ፣ የትራንስፖርት ወይም የታክስ አገልግሎት ይምረጡ።',
      'የክፍያ መለያ ቁጥሩን (Bill Reference) አረጋግጠው በCBE ቀጥታ ይክፈሉ።'
    ],
    accentClass: 'border-purple-500/40 bg-purple-950/25 text-purple-300'
  },
  {
    id: 'eeu',
    nameAm: 'የኢትዮጵያ ኤሌክትሪክ አገልግሎት (EEU)',
    nameEn: 'Electricity Bill Information & Inquiry Portal',
    provider: 'Ethiopian Electric Utility (EEU)',
    icon: Zap,
    ussdCode: '905 (የደንበኞች አገልግሎት)',
    officialUrl: 'https://www.eeu.gov.et/',
    officialUrlLabel: 'eeu.gov.et',
    stepsAm: [
      'የቆጣሪዎን ወይም የደንበኛ መለያ ቁጥርዎን (Contract/BP Number) ያዘጋጁ።',
      'የወርሃዊ ፍጆታዎን መጠን በTelebirr ወይም በCBE "EEU Bill" ላይ ያረጋግጡ።',
      'ለቴክኒክ ወይም የቢል ጥያቄ 905 በመደወል ወይም በeeu.gov.et መረጃ ያግኙ።'
    ],
    accentClass: 'border-amber-500/40 bg-amber-950/25 text-amber-300'
  },
  {
    id: 'aawsa',
    nameAm: 'የአዲስ አበባ ውሃና ፍሳሽ ባለስልጣን (AAWSA)',
    nameEn: 'Water & Sewerage Bill Information Portal',
    provider: 'Addis Ababa Water & Sewerage Authority',
    icon: Droplets,
    ussdCode: 'በTelebirr / CBE ውሃ ክፍያ',
    officialUrl: 'https://www.aawsa.gov.et/',
    officialUrlLabel: 'aawsa.gov.et',
    stepsAm: [
      'የደንበኛ መለያ ቁጥርዎን (Customer Code) ከቀድሞው የውሃ ደረሰኝ ይመልከቱ።',
      'በTelebirr SuperApp ወይም በCBE Birr "Water Bill (AAWSA)" ክፍል ይግቡ።',
      'ስምዎን እና የቢል መጠኑን ካረጋገጡ በኋላ በባንክ/ቴሌብር በቀጥታ ይክፈሉ።'
    ],
    accentClass: 'border-sky-500/40 bg-sky-950/25 text-sky-300'
  }
];

export const HouseUtilityPayments: React.FC<HouseUtilityPaymentsProps> = () => {
  const [selectedGuide, setSelectedGuide] = useState<UtilityProviderGuide>(UTILITY_GUIDES[0]);

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-6 animate-fadeIn">
      {/* Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-emerald-950/40 via-teal-950/30 to-slate-900 border border-slate-800 p-6 rounded-3xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-lg shrink-0">
            15
          </div>
          <div>
            <h2 className="text-lg font-black text-white">
              የክፍያ አገልግሎቶች መመሪያ ቤት (Utility Payment Guide & Official Portals)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              የመብራት፣ የውሃ፣ የቴሌኮም እና የባንክ አገልግሎት ክፍያዎችን እንዴት በይፋዊ ድረ-ገጾችና ባንኮች መፈጸም እንደሚችሉ የሚያሳይ የመረጃ ማዕከል
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-emerald-950/60 border border-emerald-600/40 px-3.5 py-1.5 rounded-xl text-xs text-emerald-300 font-bold shrink-0">
          <BookOpen className="w-4 h-4 text-emerald-400" />
          <span>ይፋዊ መመሪያ እና አገናኝ ፖርታል</span>
        </div>
      </div>

      {/* Explicit Policy / Non-Collection Advisory Notice */}
      <div className="p-4 rounded-2xl bg-amber-950/30 border border-amber-500/40 flex items-start gap-3">
        <Info className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-100/90 leading-relaxed space-y-1">
          <p className="font-black text-amber-300">
            ጠቃሚ ማሳሰቢያ (Important Advisory):
          </p>
          <p>
            Oneworld በመተግበሪያው ውስጥ የመብራት፣ የውሃ፣ የታክስ ወይም የቴሌኮም የአገልግሎት ሂሳቦችን አይሰበስብም። ከዚህ በታች ያሉት ይፋዊ መመሪያዎች፣ የUSSD ኮዶች እና ቀጥተኛ የአገልግሎት ሰጪ ተቋማት ድረ-ገጾች በራስዎ የባንክ ወይም የቴሌብር መተግበሪያ በደህንነት እንዲከፍሉ ለመርዳት የተዘጋጁ ናቸው።
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Official Provider List */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold text-white uppercase tracking-wider">
            ይፋዊ አገልግሎት ሰጪ ተቋማት (Official Providers)
          </h3>

          <div className="space-y-2.5">
            {UTILITY_GUIDES.map((guide) => {
              const Icon = guide.icon;
              const isSelected = selectedGuide.id === guide.id;

              return (
                <button
                  key={guide.id}
                  type="button"
                  onClick={() => setSelectedGuide(guide)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-emerald-950/45 border-emerald-400 shadow-md ring-1 ring-emerald-500/40'
                      : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-emerald-400 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-white truncate">{guide.nameAm}</h4>
                      <span className="text-[10px] text-slate-400 block truncate">{guide.provider}</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-amber-300 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800 shrink-0">
                    {guide.ussdCode.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Provider Step-by-Step Guide & External Portal Card */}
        <div className="lg:col-span-2 bg-[#101524] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-800">
            <div className="space-y-1">
              <h3 className="text-base font-black text-white">{selectedGuide.nameAm}</h3>
              <p className="text-xs text-slate-400">{selectedGuide.nameEn} · {selectedGuide.provider}</p>
            </div>
            <div className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-black ${selectedGuide.accentClass}`}>
              USSD / Helpline: {selectedGuide.ussdCode}
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-black text-amber-400 uppercase tracking-wider">
              የደረጃ በደረጃ የአከፋፈል መመሪያ (Step-by-Step Guide)
            </h4>
            <ol className="space-y-2.5">
              {selectedGuide.stepsAm.map((step, index) => (
                <li
                  key={index}
                  className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-start gap-3 text-xs text-slate-200 leading-relaxed"
                >
                  <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center justify-center font-black text-[11px] shrink-0">
                    {index + 1}
                  </span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                ሁልጊዜ ይፋዊውን ድረ-ገጽ ወይም የስልክ መተግበሪያ መጠቀምዎን ያረጋግጡ።
              </span>
            </div>

            <a
              href={selectedGuide.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg transition shrink-0"
            >
              <span>{selectedGuide.officialUrlLabel} ክፈት</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400 pt-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              ይህ መድረክ ለህዝባዊ ግንዛቤ እና ወደ ትክክለኛው ይፋዊ ተቋም መምሪያ ብቻ የተዘጋጀ ነው።
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
