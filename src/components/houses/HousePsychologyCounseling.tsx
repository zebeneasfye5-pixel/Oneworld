import React, { useState } from 'react';
import {
  HeartPulse,
  Brain,
  ShieldCheck,
  AlertTriangle,
  BookOpen,
  Users,
  PhoneCall,
  CheckCircle2,
  X
} from 'lucide-react';

interface WellnessTopic {
  id: string;
  titleAm: string;
  titleEn: string;
  category: 'stress' | 'family' | 'habits';
  icon: string;
  summaryAm: string;
  tipsAm: string[];
}

export const HousePsychologyCounseling: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'stress' | 'family' | 'habits'>('all');
  const [selectedTopic, setSelectedTopic] = useState<WellnessTopic | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const topics: WellnessTopic[] = [
    {
      id: 'wt-1',
      titleAm: 'የጭንቀት እና የድካም አያያዝ (Stress & Burnout)',
      titleEn: 'Stress Management Guide',
      category: 'stress',
      icon: '🌿',
      summaryAm: 'የዕለት ተዕለት የስራና የህይወት ጭንቀትን በተረጋጋ ሁኔታ ለመቆጣጠር የሚረዱ ቀላል የአእምሮ ጤና ልምዶች።',
      tipsAm: [
        'በቀን ቢያንስ 10 ደቂቃ ጥልቅ የትንፋሽ እረፍት ያድርጉ።',
        'በቂ እንቅልፍ (7–8 ሰዓት) እና መደበኛ የአካል እንቅስቃሴ ይኑርዎት።',
        'ጭንቀትዎ ከበረታ ከተፈቀደለት የጤና ባለሙያ ጋር በአካል ይመካከሩ።'
      ]
    },
    {
      id: 'wt-2',
      titleAm: 'የቤተሰብና የግንኙነት ግልጽ ውይይት',
      titleEn: 'Family & Healthy Communication',
      category: 'family',
      icon: '🤝',
      summaryAm: 'በትዳርና በቤተሰብ ውስጥ መከባበርን፣ መደማመጥንና ሰላማዊ መግባባትን የሚያጠናክሩ ነጥቦች።',
      tipsAm: [
        'ሌሎች ሲናገሩ ሳያቋርጡ በትኩረት ያዳምጡ።',
        'አለመግባባትን በቁጣ ሳይሆን በተረጋጋ ንግግር ለመፍታት ይሞክሩ።',
        'ለቤተሰብ የጋራ የጥራት ጊዜ ይመድቡ።'
      ]
    },
    {
      id: 'wt-3',
      titleAm: 'ጤናማ የአኗኗር ዘይቤና የአእምሮ እረፍት',
      titleEn: 'Daily Wellness Habits',
      category: 'habits',
      icon: '☀️',
      summaryAm: 'በራስ መተማመንንና አዎንታዊ አስተሳሰብን ለማጎልበት የሚረዱ የማህበረሰብ የእውቀት መረጃዎች።',
      tipsAm: [
        'የማህበራዊ ሚዲያና የስልክ ሰዓትዎን በሚገባ ይገድቡ።',
        'በየቀኑ 3 የሚያመሰግኗቸውን ነገሮች ያስታውሱ።',
        'ከታማኝ ጓደኞችና ቤተሰብ ጋር መደበኛ ግንኙነት ይኑርዎት።'
      ]
    }
  ];

  const filtered = selectedCategory === 'all' ? topics : topics.filter((t) => t.category === selectedCategory);

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-6 animate-fadeIn">
      {/* Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-teal-950/60 via-emerald-950/40 to-slate-900 border border-teal-500/30 p-6 rounded-3xl shadow-xl">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-teal-500 to-emerald-400 flex items-center justify-center text-slate-950 font-black text-2xl shadow-lg">
            12
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-black text-white">
                የአእምሮ ጤና መረጃ እና ደህንነት ቤት
              </h2>
              <span className="hidden sm:inline-block bg-teal-500/20 text-teal-300 border border-teal-500/40 text-[10px] font-black px-2.5 py-0.5 rounded-full">
                Wellness & Mental Health Information House
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              አጠቃላይ የአእምሮ ጤና ግንዛቤ፣ የጭንቀት መቆጣጠሪያ መረጃዎችና የማህበረሰብ ድጋፍ ውይይት መድረክ።
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-teal-950/80 border border-teal-600/40 px-3.5 py-2 rounded-xl text-xs text-teal-300 font-bold">
          <ShieldCheck className="w-4 h-4 text-teal-400" />
          <span>ለግንዛቤና ትምህርት ብቻ</span>
        </div>
      </div>

      {/* Prominent Medical & Emergency Disclaimer */}
      <div className="p-4 rounded-2xl bg-amber-950/40 border border-amber-500/50 flex items-start gap-3 text-xs text-amber-100">
        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-black text-amber-300">
            አስፈላጊ የጤና ማስታወቂያ (Medical & Emergency Disclaimer)
          </p>
          <p className="text-slate-200 leading-relaxed">
            ይህ ቤት የሕክምና ምርመራ፣ የመድኃኒት ማዘዣ ወይም ፈቃድ ያለው ክሊኒካዊ አገልግሎት <strong>አይሰጥም</strong>።
            እዚህ የሚቀርቡት መረጃዎች ለአጠቃላይ ግንዛቤና የማህበረሰብ ድጋፍ ብቻ ናቸው።
            አስቸኳይ የጤና ወይም የአእምሮ ቀውስ ካጋጠመዎት እባክዎ በአቅራቢያዎ የሚገኝ ሆስፒታል፣ የአገርዎን የአስቸኳይ እርዳታ ስልክ ወይም ፈቃድ ያለው ሐኪም ወዲያውኑ ያግኙ።
          </p>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'all', label: 'ሁሉም ርዕሶች', icon: BookOpen },
          { id: 'stress', label: 'የጭንቀት አያያዝ', icon: Brain },
          { id: 'family', label: 'ቤተሰብና ግንኙነት', icon: Users },
          { id: 'habits', label: 'ጤናማ ልምዶች', icon: HeartPulse }
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setSelectedCategory(tab.id as any)}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === tab.id
                  ? 'bg-teal-500 text-slate-950 shadow-md'
                  : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="p-3.5 rounded-2xl bg-emerald-950/70 border border-emerald-500/40 flex items-center justify-between text-xs text-emerald-200 font-bold">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>{notice}</span>
          </div>
          <button onClick={() => setNotice(null)} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Educational Guides Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {filtered.map((t) => (
          <div
            key={t.id}
            className="bg-[#101524] border border-slate-800 hover:border-teal-500/40 rounded-3xl p-5 shadow-xl flex flex-col justify-between space-y-4"
          >
            <div className="space-y-2.5">
              <div className="text-3xl">{t.icon}</div>
              <h3 className="text-sm sm:text-base font-extrabold text-white">{t.titleAm}</h3>
              <p className="text-[11px] text-teal-400 font-semibold">{t.titleEn}</p>
              <p className="text-xs text-slate-300 leading-relaxed">{t.summaryAm}</p>
            </div>
            <button
              onClick={() => setSelectedTopic(t)}
              className="w-full py-2.5 bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl text-xs cursor-pointer"
            >
              ሙሉ መመሪያውን አንብብ
            </button>
          </div>
        ))}
      </div>

      {/* Emergency Support Card */}
      <div className="p-5 rounded-3xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <PhoneCall className="w-5 h-5 text-emerald-400 shrink-0" />
          <div className="text-xs">
            <p className="font-bold text-white">አስቸኳይ የጤና ድጋፍ ይፈልጋሉ?</p>
            <p className="text-slate-400">
              በአገርዎ ያለውን የአስቸኳይ ህክምና መስመር ወይም ፈቃድ ያለው የጤና ተቋም በቀጥታ ያግኙ።
            </p>
          </div>
        </div>
        <button
          onClick={() => setNotice('መረጃ፡ በአቅራቢያዎ ያለውን ሆስፒታል ወይም ፈቃድ ያለው የጤና ባለሙያ ያነጋግሩ። Oneworld የህክምና ምርመራ አይሰጥም።')}
          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-500/30 rounded-xl text-xs font-bold cursor-pointer shrink-0"
        >
          ማስታወሻ አሳይ
        </button>
      </div>

      {/* Guide Modal */}
      {selectedTopic && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0f1422] border-2 border-teal-500/50 rounded-3xl p-6 max-w-lg w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="text-2xl">{selectedTopic.icon}</span>
                <h3 className="text-sm sm:text-base font-black text-white">{selectedTopic.titleAm}</h3>
              </div>
              <button onClick={() => setSelectedTopic(null)} className="p-1 text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{selectedTopic.summaryAm}</p>
            <ul className="space-y-2 text-xs text-slate-200 list-disc list-inside bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
              {selectedTopic.tipsAm.map((tip, i) => (
                <li key={i}>{tip}</li>
              ))}
            </ul>
            <p className="text-[11px] text-amber-300">
              ማሳሰቢያ፡ ይህ መረጃ የህክምና ምርመራን ወይም የሐኪም ምክርን አይተካም።
            </p>
            <button
              onClick={() => setSelectedTopic(null)}
              className="w-full py-2.5 bg-teal-500 hover:bg-teal-400 text-slate-950 font-black rounded-xl text-xs cursor-pointer"
            >
              ዝጋ
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
