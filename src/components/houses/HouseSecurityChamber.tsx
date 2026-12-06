import React, { useState } from 'react';
import {
  ShieldCheck,
  BookOpen,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Send,
  FileText,
  X,
  HelpCircle
} from 'lucide-react';

interface AwarenessGuide {
  id: string;
  category: 'SCAM_PREVENTION' | 'CYBER_PRIVACY' | 'DIGITAL_RIGHTS' | 'COMMUNITY_SAFETY';
  titleAm: string;
  titleEn: string;
  audience: string;
  summary: string;
  keyTakeaways: string[];
  recommendedAction: string;
}

export const HouseSecurityChamber: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'guides' | 'checklist' | 'qa'>('guides');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [selectedGuide, setSelectedGuide] = useState<AwarenessGuide | null>(null);

  // Interactive Digital Safety Checklist
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({
    otp: false,
    password: false,
    verify: false,
    privacy: false
  });
  const [checklistNote, setChecklistNote] = useState<string | null>(null);

  // Community Q&A Discussion Topic Submission
  const [topicCategory, setTopicCategory] = useState('የዲጂታል ማጭበርበር መከላከያ');
  const [topicTitle, setTopicTitle] = useState('');
  const [topicDetails, setTopicDetails] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const guides: AwarenessGuide[] = [
    {
      id: 'GUIDE-01',
      category: 'SCAM_PREVENTION',
      titleAm: 'የፋይናንስና የኦንላይን ማጭበርበርን (Phishing & OTP Scam) አስቀድሞ መለየት',
      titleEn: 'Recognizing Financial & OTP Phishing Scams',
      audience: 'ሁሉም የማህበረሰብ አባላት',
      summary:
        'ማንኛውም ሰው ወይም ድርጅት የባንክ ሚስጥር ቁጥርዎን፣ OTP ኮድዎን ወይም የፓስወርድ መረጃዎን በስልክ ወይም በመልዕክት ሲጠይቅ የማጭበርበር ምልክት ነው። ትክክለኛ የፋይናንስ ተቋማት በፍጹም OTP አይጠይቁም።',
      keyTakeaways: [
        'የአንድ ጊዜ የማረጋገጫ ኮድ (OTP) ለማንም ሰው አያጋሩ።',
        'ከማያውቁት ቁጥር የሚላኩ አጠራጣሪ ሊንኮችን አይክፈቱ።',
        'ማንኛውንም የግብይት ጥያቄ ከዋናው ኦፊሴላዊ መተግበሪያ ወይም ድህረ-ገጽ ያረጋግጡ።'
      ],
      recommendedAction: 'አጠራጣሪ ተጠቃሚ ካጋጠመዎት በOneworld ውስጥ ያለውን «ሪፖርት አድርግ (Report)» እና «አግድ (Block)» ቁልፍ ይጠቀሙ።'
    },
    {
      id: 'GUIDE-02',
      category: 'CYBER_PRIVACY',
      titleAm: 'የግል መረጃ፣ ፎቶና ማንነት ደህንነት በማህበራዊ መድረኮች',
      titleEn: 'Protecting Personal Data & Identity Online',
      audience: 'ተማሪዎች፣ ቤተሰቦች እና ፈጣሪዎች',
      summary:
        'በኢንተርኔት ላይ መታወቂያ ካርድ፣ ፓስፖርት፣ የባንክ አካውንት ዝርዝር ወይም የቤት አድራሻ በይፋ መለጠፍ ለማንነት ስርቆት ሊያጋልጥ ይችላል። የግል መረጃዎን ምስጢራዊነት ይጠብቁ።',
      keyTakeaways: [
        'ለእያንዳንዱ መተግበሪያ ጠንካራ እና የተለየ የይለፍ ቃል (Password) ይጠቀሙ።',
        'በይፋዊ ውይይቶች ውስጥ የግል ስልክ ቁጥር እና የመታወቂያ ፎቶ አያጋሩ።',
        'በስልክዎ ላይ የስክሪን መቆለፊያ (PIN / Biometric) ያብሩ።'
      ],
      recommendedAction: 'በየጊዜው የይለፍ ቃልዎን ያድሱ እና አስፈላጊ የግላዊነት ቅንብሮችን ይፈትሹ።'
    },
    {
      id: 'GUIDE-03',
      category: 'DIGITAL_RIGHTS',
      titleAm: 'በዲጂታል ንግድና ስምምነቶች ላይ የሸማቾችና ፈጣሪዎች ግንዛቤ',
      titleEn: 'Consumer & Creator Digital Rights Literacy',
      audience: 'ነጋዴዎች፣ ገዢዎች እና የይዘት ፈጣሪዎች',
      summary:
        'ኦንላይን ግብይት ከመፈጸምዎ በፊት የሻጩን ማንነት፣ የመመለሻ ፖሊሲን እና የክፍያ ደረሰኝን በግልጽ መጠየቅና በጽሁፍ መያዝ አላስፈላጊ አለመግባባትን ይከላከላል።',
      keyTakeaways: [
        'ግብይት ከመፈጸምዎ በፊት ውሎችን እና የአገልግሎት ደንቦችን ያንብቡ።',
        'የክፍያ ማረጋገጫ ደረሰኞችን በአግባቡ ያስቀምጡ።',
        'ለኦፊሴላዊ የህግ ምክር ሁልጊዜ ፈቃድ ያለውን የህግ ባለሙያ ወይም የመንግስት ተቋም ያማክሩ።'
      ],
      recommendedAction: 'ውስብስብ የህግ ወይም የውል ጉዳዮች ሲያጋጥሙ ከህግ ባለሙያ ጋር በአካል ይመካከሩ።'
    },
    {
      id: 'GUIDE-04',
      category: 'COMMUNITY_SAFETY',
      titleAm: 'በ16ቱ ቤቶች ውስጥ ሰላማዊና አክባሪ ማህበረሰብ መገንባት',
      titleEn: 'Respectful Conduct & Harassment Prevention',
      audience: 'ሁሉም የመድረኩ አባላት',
      summary:
        'Oneworld የመከባበርና የዕውቀት መድረክ ነው። የጥላቻ ንግግር፣ ስድብ፣ ማስፈራራት እና ማጭበርበር በማህበረሰቡ ህግ የተከለከሉ ናቸው።',
      keyTakeaways: [
        'በውይይቶች ወቅት የሌሎችን ሀሳብ፣ ባህልና እምነት ያክብሩ።',
        'የማይመች ወይም የሚያውክ ተጠቃሚ ሲያጋጥም ወዲያውኑ «አግድ (Block)» ያድርጉ።',
        'አጠራጣሪ ባህሪን ለመድረኩ የደህንነት ቡድን (Report) ያሳውቁ።'
      ],
      recommendedAction: 'የማህበረሰቡን ሰላም ለመጠበቅ የራስዎን የደህንነት መቆጣጠሪያዎች ይጠቀሙ።'
    }
  ];

  const filteredGuides =
    filterType === 'ALL' ? guides : guides.filter((g) => g.category === filterType);

  const completedCount = Object.values(checkedItems).filter(Boolean).length;

  const handleEvaluateChecklist = () => {
    if (completedCount === 4) {
      setChecklistNote('✅ በጣም ጥሩ! ሁሉንም 4 የዲጂታል ደህንነት እርምጃዎች አረጋግጠዋል።');
    } else {
      setChecklistNote(
        `ℹ️ እስካሁን ${completedCount}/4 የደህንነት ነጥቦችን አረጋግጠዋል — የቀሩትን ነጥቦች በመተግበር ራስዎን ይጠብቁ።`
      );
    }
  };

  const handleTopicSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicDetails.trim()) return;
    const token = `LAW-EDU-${Math.floor(100000 + Math.random() * 900000)}`;
    setSubmittedRef(token);
    setTopicDetails('');
    setTopicTitle('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-5 animate-fadeIn">
      {/* Prominent Policy-Safe Advisory Disclaimer */}
      <div className="p-4 sm:p-5 rounded-2xl bg-amber-950/50 border-2 border-amber-500/60 flex items-start gap-3 shadow-lg">
        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs leading-relaxed">
          <div className="font-black text-amber-300 text-sm">
            ጠቃሚ ማሳሰቢያ / Important Legal Disclaimer
          </div>
          <p className="text-slate-100 font-semibold">
            ይህ «የህግ ግንዛቤና ምክክር ቤት» ለአጠቃላይ የህግ ግንዛቤ፣ ለዲጂታል ደህንነት ትምህርት እና ለማህበረሰብ ውይይት ብቻ የተዘጋጀ ነው። መደበኛ የመንግስት፣ የፍርድ ቤት ወይም የህግ አስከባሪ (ፖሊስ) አገልግሎት አይደለም።
          </p>
          <p className="text-slate-300">
            For general community discussion, digital safety literacy, and legal awareness only — NOT an official government authority, court, or law enforcement service.
          </p>
        </div>
      </div>

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-sky-950/60 via-slate-900 to-amber-950/40 border border-sky-500/40 p-6 rounded-3xl shadow-2xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-tr from-sky-600 via-indigo-600 to-amber-500 flex items-center justify-center text-white font-black text-2xl shadow-xl shrink-0">
            7
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-black text-white">
                የህግ ግንዛቤና ምክክር ቤት (Legal Awareness & Discussion)
              </h2>
              <span className="bg-sky-600/30 border border-sky-400/50 text-sky-200 text-[10px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1">
                <BookOpen className="w-3 h-3" />
                የግንዛቤ መድረክ (Awareness Only)
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-3xl leading-relaxed">
              ስለ መሰረታዊ የህግ መብቶች፣ የኦንላይን ማጭበርበር መከላከያ፣ የግል መረጃ ጥበቃ እና የማህበረሰብ ስነ-ምግባር በጋራ የምንማማርበት ክፍት የውይይት አዳራሽ።
            </p>
          </div>
        </div>

        <div className="bg-slate-900/90 border border-sky-500/40 px-4 py-2 rounded-2xl text-xs text-sky-300 font-bold flex items-center gap-2 shrink-0">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>የማህበረሰብ ትምህርትና ግንዛቤ</span>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-[#0d111d] p-1.5 rounded-2xl border border-slate-800">
        <button
          onClick={() => setActiveTab('guides')}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'guides'
              ? 'bg-amber-500 text-slate-950 shadow-lg'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>የህግና የዲጂታል ደህንነት ትምህርቶች (Guides)</span>
        </button>

        <button
          onClick={() => setActiveTab('checklist')}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'checklist'
              ? 'bg-amber-500 text-slate-950 shadow-lg'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>የራስን ደህንነት መፈተሻ (Safety Checklist)</span>
        </button>

        <button
          onClick={() => setActiveTab('qa')}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'qa'
              ? 'bg-amber-500 text-slate-950 shadow-lg'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <HelpCircle className="w-4 h-4" />
          <span>የውይይት ጥያቄ አቅርብ (Community Q&A)</span>
        </button>
      </div>

      {/* TAB 1: Awareness Guides */}
      {activeTab === 'guides' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 p-3.5 rounded-2xl border border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-400 font-bold">ርዕስ ይምረጡ፡</span>
              <button
                onClick={() => setFilterType('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  filterType === 'ALL' ? 'bg-amber-500 text-slate-950' : 'bg-slate-950 text-slate-300'
                }`}
              >
                ሁሉም (All)
              </button>
              <button
                onClick={() => setFilterType('SCAM_PREVENTION')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  filterType === 'SCAM_PREVENTION' ? 'bg-amber-500 text-slate-950' : 'bg-slate-950 text-slate-300'
                }`}
              >
                ማጭበርበር መከላከያ
              </button>
              <button
                onClick={() => setFilterType('CYBER_PRIVACY')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  filterType === 'CYBER_PRIVACY' ? 'bg-amber-500 text-slate-950' : 'bg-slate-950 text-slate-300'
                }`}
              >
                የግል መረጃ ጥበቃ
              </button>
              <button
                onClick={() => setFilterType('DIGITAL_RIGHTS')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  filterType === 'DIGITAL_RIGHTS' ? 'bg-amber-500 text-slate-950' : 'bg-slate-950 text-slate-300'
                }`}
              >
                የሸማቾች ግንዛቤ
              </button>
            </div>
            <div className="text-xs text-slate-400 font-mono">
              ትምህርታዊ መመሪያዎች፡ <strong className="text-white">{filteredGuides.length}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredGuides.map((guide) => (
              <div
                key={guide.id}
                className="bg-[#101524] border border-slate-800 hover:border-amber-500/40 rounded-3xl p-5 shadow-xl space-y-4 flex flex-col justify-between transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <span className="text-xs font-mono font-bold text-amber-400 bg-amber-950/60 px-2.5 py-1 rounded-lg border border-amber-500/30">
                      {guide.id}
                    </span>
                    <span className="text-xs text-slate-300 font-bold">{guide.audience}</span>
                  </div>

                  <div>
                    <h3 className="text-base font-black text-white">{guide.titleAm}</h3>
                    <p className="text-xs text-sky-300 font-semibold mt-0.5">{guide.titleEn}</p>
                  </div>

                  <p className="text-xs text-slate-200 leading-relaxed bg-slate-950/70 p-3 rounded-xl border border-slate-800">
                    {guide.summary}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-emerald-400 font-bold">
                    {guide.keyTakeaways.length} ቁልፍ ነጥቦች
                  </span>
                  <button
                    onClick={() => setSelectedGuide(guide)}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>ሙሉ መመሪያ አንብብ</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: Interactive Safety Checklist */}
      {activeTab === 'checklist' && (
        <div className="bg-[#101524] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                የግል ዲጂታል ደህንነት መፈተሻ (Self-Check Checklist)
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                መለያዎንና ገንዘብዎን ከማጭበርበር ለመጠበቅ እነዚህን 4 መሰረታዊ እርምጃዎች ያረጋግጡ
              </p>
            </div>

            <button
              onClick={handleEvaluateChecklist}
              className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>ውጤቴን አረጋግጥ ({completedCount}/4)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              {
                key: 'otp',
                title: 'የባንክ ወይም የOTP ኮድ ለማንም አለመስጠት',
                desc: 'ማንኛውም ሰው «የሽልማት» ወይም «የባንክ ማስተካከያ» ብሎ ኮድ ቢጠይቅ አልሰጥም።'
              },
              {
                key: 'password',
                title: 'ጠንካራ የይለፍ ቃል (Strong Password)',
                desc: 'ከሌሎች መተግበሪያዎች የተለየና ለመገመት አስቸጋሪ የሆነ የይለፍ ቃል እጠቀማለሁ።'
              },
              {
                key: 'verify',
                title: 'ሊንኮችን ከመክፈት በፊት ማረጋገጥ',
                desc: 'ከማያውቁት ሰው የተላከ የክፍያ ወይም የመግቢያ ሊንክ ከመንካቴ በፊት ኦፊሴላዊነቱን አረጋግጣለሁ።'
              },
              {
                key: 'privacy',
                title: 'የBlock እና Report መሳሪያዎችን መጠቀም',
                desc: 'የሚያውክ ወይም አጠራጣሪ ተጠቃሚ ሲያጋጥመኝ ወዲያውኑ አግዳለሁ (Block) እና ሪፖርት አደርጋለሁ።'
              }
            ].map((item) => {
              const checked = !!checkedItems[item.key];
              return (
                <button
                  type="button"
                  key={item.key}
                  onClick={() =>
                    setCheckedItems((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                  }
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                    checked
                      ? 'bg-emerald-950/35 border-emerald-500/60'
                      : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                      checked
                        ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                        : 'border-slate-600 bg-slate-950'
                    }`}
                  >
                    {checked && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </div>
                  <div>
                    <div className="text-xs font-black text-white">{item.title}</div>
                    <p className="text-[11px] text-slate-300 mt-1">{item.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {checklistNote && (
            <div className="p-4 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-200 font-bold">
              {checklistNote}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Community Discussion Topic */}
      {activeTab === 'qa' && (
        <div className="bg-[#101524] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="border-b border-slate-800 pb-4">
            <h3 className="text-lg font-black text-white flex items-center gap-2">
              <Lock className="w-5 h-5 text-amber-400" />
              የህግ ግንዛቤና የደህንነት ውይይት ጥያቄ ማቅረቢያ
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              በማህበረሰቡ ውይይት ላይ እንዲዳሰሱ የሚፈልጉትን አጠቃላይ የህግ ግንዛቤ ወይም የሳይበር ደህንነት ጥያቄ እዚህ ያጋሩ። (ለአስቸኳይ ወንጀል ወይም አደጋ ሁልጊዜ የሀገርዎን ኦፊሴላዊ ፖሊስ ወይም ፍርድ ቤት ያነጋግሩ።)
            </p>
          </div>

          <form onSubmit={handleTopicSubmit} className="space-y-4 max-w-2xl">
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-300">የርዕስ ዘርፍ፡</label>
              <select
                value={topicCategory}
                onChange={(e) => setTopicCategory(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-amber-500"
              >
                <option value="የዲጂታል ማጭበርበር መከላከያ">የዲጂታል ማጭበርበር መከላከያ</option>
                <option value="የግል መረጃና የስም ጥበቃ">የግል መረጃና የስም ጥበቃ</option>
                <option value="የኦንላይን ግብይትና የውል ግንዛቤ">የኦንላይን ግብይትና የውል ግንዛቤ</option>
                <option value="የማህበረሰብ መብትና ግዴታ">የማህበረሰብ መብትና ግዴታ</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-300">የውይይት ርዕስ፡</label>
              <input
                type="text"
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
                placeholder="ለምሳሌ፡ የኦንላይን ስምምነት ሲደረግ ምን መጠንቀቅ አለብን?"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-300">የጥያቄው ዝርዝር (የግል ስልክ ወይም የባንክ መረጃ አይጻፉ)፡</label>
              <textarea
                rows={4}
                value={topicDetails}
                onChange={(e) => setTopicDetails(e.target.value)}
                placeholder="አጠቃላይ ትምህርታዊ ጥያቄዎን ወይም የውይይት ሀሳብዎን እዚህ ይጻፉ..."
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <button
              type="submit"
              className="px-6 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-2 cursor-pointer shadow-lg"
            >
              <Send className="w-4 h-4" />
              <span>የውይይት ርዕሱን አስገባ (Submit Topic)</span>
            </button>
          </form>

          {submittedRef && (
            <div className="p-4 rounded-2xl bg-slate-900 border border-emerald-500/50 space-y-1 animate-fadeIn">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                <CheckCircle2 className="w-4 h-4" />
                <span>የውይይት ርዕስዎ ለማህበረሰብ ምክክር ተመዝግቧል!</span>
              </div>
              <p className="text-xs text-slate-300 font-mono">
                የርዕስ መለያ፡ <strong className="text-amber-400">{submittedRef}</strong>
              </p>
            </div>
          )}
        </div>
      )}

      {/* Guide Detail Modal */}
      {selectedGuide && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0e121e] border-2 border-amber-500/50 rounded-3xl p-6 max-w-2xl w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <span className="text-xs font-mono font-bold text-amber-400">{selectedGuide.id}</span>
                <h3 className="text-base font-black text-white mt-0.5">{selectedGuide.titleAm}</h3>
              </div>
              <button
                onClick={() => setSelectedGuide(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="p-3 bg-slate-900 rounded-xl text-slate-200 leading-relaxed">
                {selectedGuide.summary}
              </p>
              <div className="p-3 bg-slate-900 rounded-xl space-y-1.5">
                <span className="text-amber-400 block font-bold">ቁልፍ ትምህርታዊ ነጥቦች፡</span>
                <ul className="list-disc list-inside space-y-1 text-slate-200">
                  {selectedGuide.keyTakeaways.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3 bg-emerald-950/30 border border-emerald-500/40 rounded-xl text-emerald-200 font-semibold">
                {selectedGuide.recommendedAction}
              </div>
            </div>

            <div className="pt-2 flex justify-end border-t border-slate-800">
              <button
                onClick={() => setSelectedGuide(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                ዝጋ (Close)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
