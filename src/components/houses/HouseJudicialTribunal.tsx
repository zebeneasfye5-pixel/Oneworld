import React, { useState } from 'react';
import { Scale, FileText, Video, AlertTriangle, Download, HeartHandshake } from 'lucide-react';
import confetti from 'canvas-confetti';

interface MediationTopic {
  id: string;
  referenceCode: string;
  initiator: string;
  counterparty: string;
  category: 'የንግድ መግባባት' | 'የማህበረሰብ እርቅ' | 'የቤተሰብ ምክክር' | 'የአገልግሎት ቅሬታ';
  mediatorName: string;
  status: 'በውይይት ላይ (In Dialogue)' | 'በሰላም የተፈታ (Resolved Voluntarily)' | 'ቀጠሮ ተይዟል (Scheduled)';
  sessionDate: string;
  topicSummary: string;
  mutualNote?: string;
}

export const HouseJudicialTribunal: React.FC = () => {
  const [topics, setTopics] = useState<MediationTopic[]>([
    {
      id: 'med-1',
      referenceCode: 'MED-ETH-2026-9041',
      initiator: 'አቶ ዘውዱ ታደሰ (ተሳታፊ)',
      counterparty: 'የአገልግሎት አቅራቢ ወገን',
      category: 'የንግድ መግባባት',
      mediatorName: 'ሽማግሌ ክብረት ሀይሉ (የማህበረሰብ አወያይ)',
      status: 'በሰላም የተፈታ (Resolved Voluntarily)',
      sessionDate: 'ዛሬ 09:30',
      topicSummary: 'በስራ አሰጣጥ የጊዜ ሰሌዳ ላይ የተፈጠረውን አለመግባባት በውይይትና በሰላማዊ ሽምግልና ለመፍታት የቀረበ ሀሳብ።',
      mutualNote: 'ሁለቱም ወገኖች በፈቃደኝነት በተደረገ ውይይት አዲስ የስራ መርሃ ግብር ላይ ተስማምተው እርቅ አድርገዋል። (ይህ የማህበረሰብ መግባቢያ ማስታወሻ እንጂ መደበኛ የፍርድ ቤት ትዕዛዝ አይደለም።)'
    }
  ]);

  const [selectedTopic, setSelectedTopic] = useState<MediationTopic>(topics[0]);
  const [isFilingModalOpen, setIsFilingModalOpen] = useState(false);

  const [initiator, setInitiator] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [category, setCategory] = useState<MediationTopic['category']>('የማህበረሰብ እርቅ');
  const [summary, setSummary] = useState('');

  const handleRequestMediation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!initiator.trim() || !summary.trim()) return;

    const newTopic: MediationTopic = {
      id: `med-${Date.now()}`,
      referenceCode: `MED-ETH-2026-${Math.floor(1000 + Math.random() * 9000)}`,
      initiator: initiator.trim(),
      counterparty: counterparty.trim() || 'ሌላኛው ወገን',
      category,
      mediatorName: 'የማህበረሰብ የሽምግልናና እርቅ ቡድን',
      status: 'በውይይት ላይ (In Dialogue)',
      sessionDate: 'ቀጠሮ ተይዟል',
      topicSummary: summary.trim(),
      mutualNote: 'የማህበረሰብ አወያዮች ሁለቱም ወገኖች በፈቃደኝነት እንዲነጋገሩ የጋራ መድረክ በማመቻቸት ላይ ናቸው።'
    };

    setTopics([newTopic, ...topics]);
    setSelectedTopic(newTopic);
    setInitiator('');
    setCounterparty('');
    setSummary('');
    setIsFilingModalOpen(false);
    confetti({ particleCount: 50, spread: 60, origin: { y: 0.7 } });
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
            ይህ «የማህበረሰብ ሽምግልናና እርቅ ቤት» በፈቃደኝነት ላይ ለተመሰረተ የማህበረሰብ ውይይትና ሰላማዊ እርቅ ብቻ የተዘጋጀ ነው — መደበኛ ፍርድ ቤት፣ አስገዳጅ የዳኝነት አካል ወይም የመንግስት አገልግሎት አይደለም።
          </p>
          <p className="text-slate-300">
            For general community discussion and voluntary peer mediation only — NOT an official court, judicial tribunal, or government authority.
          </p>
        </div>
      </div>

      {/* Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-slate-800 p-6 rounded-3xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 font-bold text-lg shrink-0">
            14
          </div>
          <div>
            <h2 className="text-lg font-black text-white flex items-center gap-2">
              የማህበረሰብ ሽምግልናና እርቅ ቤት (Community Mediation)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              የማህበረሰብ አባላትና ሽማግሌዎች በፈቃደኝነትና በሰላማዊ ውይይት አለመግባባቶችን በእርቅና በመግባባት የሚፈቱበት የውይይት መድረክ
            </p>
          </div>
        </div>

        <button
          onClick={() => setIsFilingModalOpen(true)}
          className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 text-white font-bold rounded-xl text-xs shadow-md shadow-indigo-950 cursor-pointer shrink-0"
        >
          <HeartHandshake className="w-4 h-4" />
          <span>የሽምግልና ውይይት ጠይቅ (Request Mediation)</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Topics List */}
        <div className="space-y-4">
          <div className="bg-[#101524] border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-3">
            <h3 className="text-xs font-extrabold text-white uppercase tracking-wider pb-2 border-b border-slate-800">
              የሽምግልና ውይይቶች (Mediation Topics)
            </h3>

            <div className="space-y-2.5">
              {topics.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setSelectedTopic(c)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    selectedTopic.id === c.id
                      ? 'bg-indigo-950/40 border-indigo-500/60 shadow-md ring-1 ring-indigo-500/40'
                      : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono mb-1 gap-2">
                    <span>{c.referenceCode}</span>
                    <span className="text-emerald-400 font-bold truncate">{c.status}</span>
                  </div>
                  <h4 className="text-xs font-bold text-white truncate">{c.initiator}</h4>
                  <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">{c.topicSummary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Selected Mediation Dialogue Record */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-[#101524] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <span className="text-[10px] font-mono font-bold text-amber-400 uppercase">
                  {selectedTopic.referenceCode}
                </span>
                <h3 className="text-base font-extrabold text-white">
                  የማህበረሰብ ውይይትና እርቅ ማስታወሻ (Dialogue Summary)
                </h3>
              </div>

              <div className="flex items-center gap-1.5 bg-indigo-950/60 border border-indigo-800/40 px-3 py-1 rounded-xl text-xs text-indigo-300 font-semibold">
                <Video className="w-3.5 h-3.5 text-indigo-400" />
                <span>የፈቃደኝነት ውይይት</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-900 rounded-xl border border-slate-800">
                <span className="text-slate-500 text-[10px] block">ውይይት ጠያቂ (Initiator)፡</span>
                <strong className="text-white text-xs">{selectedTopic.initiator}</strong>
              </div>
              <div className="p-3 bg-slate-900 rounded-xl border border-slate-800">
                <span className="text-slate-500 text-[10px] block">ተጋባዥ ወገን (Other Party)፡</span>
                <strong className="text-white text-xs">{selectedTopic.counterparty}</strong>
              </div>
            </div>

            <div className="p-4 bg-slate-900/80 rounded-2xl border border-slate-800 space-y-2 text-xs">
              <span className="font-bold text-indigo-300 block">የውይይቱ ፍሬ ነገር፡</span>
              <p className="text-slate-200 leading-relaxed">{selectedTopic.topicSummary}</p>
            </div>

            {selectedTopic.mutualNote && (
              <div className="p-5 bg-gradient-to-br from-indigo-950/30 to-slate-950 rounded-2xl border border-indigo-500/40 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                    <Scale className="w-4 h-4 text-amber-400" />
                    የጋራ መግባቢያ ማስታወሻ (Voluntary Mutual Note)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">መደበኛ ፍርድ ቤት አይደለም</span>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed font-medium">
                  "{selectedTopic.mutualNote}"
                </p>
                <div className="pt-2 flex justify-end">
                  <button
                    onClick={() => window.print()}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-lg border border-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ማስታወሻውን አትም (Print Summary)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mediation Request Modal */}
      {isFilingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
          <div className="bg-[#101524] border border-slate-700 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">አዲስ የማህበረሰብ ሽምግልና መጠየቂያ</h3>
            <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/40 rounded-xl p-2.5">
              ማሳሰቢያ፡ ይህ በፈቃደኝነት ላይ የተመሰረተ የማህበረሰብ ውይይት ብቻ ነው (መደበኛ የህግ ክርክር ወይም ፍርድ ቤት አይደለም)።
            </p>
            <form onSubmit={handleRequestMediation} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">ሙሉ ስምዎ *</label>
                <input
                  type="text"
                  required
                  placeholder="ሙሉ ስምዎ..."
                  value={initiator}
                  onChange={(e) => setInitiator(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">ተጋባዥ ግለሰብ / ወገን</label>
                <input
                  type="text"
                  placeholder="ስም ወይም የቡድን መጠሪያ..."
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">የውይይቱ ርዕስ ዘርፍ</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as MediationTopic['category'])}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="የማህበረሰብ እርቅ">የማህበረሰብ እርቅ</option>
                  <option value="የንግድ መግባባት">የንግድ መግባባት</option>
                  <option value="የቤተሰብ ምክክር">የቤተሰብ ምክክር</option>
                  <option value="የአገልግሎት ቅሬታ">የአገልግሎት ቅሬታ</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">የውይይቱ ዝርዝር *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="በሰላማዊ ሽምግልና እንዲፈታ የሚፈልጉትን ጉዳይ በአጭሩ ይግለጹ..."
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFilingModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  ተመለስ
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  ጥያቄ አስገባ (Submit)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
