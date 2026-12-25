import React, { useState } from 'react';
import { Compass, Search, Phone, Plus, MapPin, CheckCircle2, ShieldCheck, AlertTriangle, Flag } from 'lucide-react';
import confetti from 'canvas-confetti';
import { getApiUrl } from '../../config/env';

interface BrokerListing {
  id: string;
  category: 'መኖሪያ ቤት / ሪልእስቴት' | 'ተሽከርካሪ (መኪና)' | 'ስራና የሰው ሀይል' | 'ንግድና ማሽነሪ';
  title: string;
  location: string;
  price: string;
  brokerOrOwner: string;
  contactPhone: string;
  isDirectDeal: boolean; // Direct owner vs broker
  description: string;
}

interface HouseBrokerageMatchingProps {
  onShowToast?: (msg: string) => void;
}

export const HouseBrokerageMatching: React.FC<HouseBrokerageMatchingProps> = ({ onShowToast }) => {
  const [selectedContact, setSelectedContact] = useState<BrokerListing | null>(null);
  const [listings, setListings] = useState<BrokerListing[]>([
    {
      id: 'br-1',
      category: 'መኖሪያ ቤት / ሪልእስቴት',
      title: 'ዘመናዊ ባለ 3 መኝታ ቪላ ቤት (አዲስ አበባ ቦሌ)',
      location: 'ቦሌ ሚካኤል፣ አዲስ አበባ',
      price: '18,500,000 ብር',
      brokerOrOwner: 'ናሙና ማስታወቂያ (Demo Listing)',
      contactPhone: 'በአካል ያረጋግጡ (Demo)',
      isDirectDeal: true,
      description: 'ካርታ ያለው፣ የውሃ ቦቴና የሶላር ኃይል የተገጠመለት ናሙና ቪላ ቤት ማስታወቂያ።'
    },
    {
      id: 'br-2',
      category: 'ተሽከርካሪ (መኪና)',
      title: 'ቶዮታ ራቭ 4 ሞዴል 2024 (ናሙና ማስታወቂያ)',
      location: 'ሳርቤት፣ አዲስ አበባ',
      price: '8,200,000 ብር',
      brokerOrOwner: 'ናሙና ማስታወቂያ (Demo Listing)',
      contactPhone: 'በአካል ያረጋግጡ (Demo)',
      isDirectDeal: false,
      description: 'የናሙና የተሽከርካሪ ማስታወቂያ — ከክፍያ በፊት ሰነድና ንብረት በአካል ያረጋግጡ።'
    }
  ]);

  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [isPostListingOpen, setIsPostListingOpen] = useState(false);

  // New listing
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<any>('መኖሪያ ቤት / ሪልእስቴት');
  const [newLocation, setNewLocation] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [isDirect, setIsDirect] = useState(true);

  const handlePostListing = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const newL: BrokerListing = {
      id: `br-${Date.now()}`,
      category: newCategory,
      title: newTitle.trim(),
      location: newLocation.trim() || 'አዲስ አበባ',
      price: newPrice.trim() || 'በስምምነት',
      brokerOrOwner: isDirect ? 'እርስዎ (ቀጥታ ባለቤት)' : 'እርስዎ (ደላላ)',
      contactPhone: newPhone.trim() || 'በመድረክ ውስጥ ያነጋግሩ',
      isDirectDeal: isDirect,
      description: 'በድለላና ፈላጊ/ተፈላጊ ቤት የተለጠፈ ማስታወቂያ'
    };

    setListings([newL, ...listings]);
    setIsPostListingOpen(false);
    confetti({ particleCount: 50, spread: 60, origin: { y: 0.7 } });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-6 animate-fadeIn">
      {/* Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-amber-950/40 via-yellow-950/30 to-slate-900 border border-slate-800 p-6 rounded-3xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 font-bold text-lg">
            13
          </div>
          <div>
            <h2 className="text-lg font-black text-white flex items-center gap-2">
              የድለላና የፈላጊ/ተፈላጊ ቤት (Brokerage & Matching Exchange)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              ደላሎችና ተገልጋዮች እንዲሁም በቀጥታ ፈላጊና ተፈላጊ ተገናኝተው ሪልእስቴት፣ መኪና፣ ስራና ንግድ የሚፈፅሙበት ክፍት ገበያ
            </p>
          </div>
        </div>

        <button
          onClick={() => setIsPostListingOpen(true)}
          className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 text-slate-950 font-black rounded-xl text-xs shadow-md shadow-amber-950 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>ማስታወቂያ ለጥፍ (Post Deal)</span>
        </button>
      </div>

      {/* Anti-Scam Physical Verification Banner */}
      <div className="p-4 rounded-2xl bg-amber-950/35 border border-amber-500/40 flex items-start gap-3 text-xs text-amber-100">
        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-amber-300">የደህንነት ማሳሰቢያ፡</strong> ማንኛውንም ቅድመ-ክፍያ ከመፈጸምዎ በፊት ንብረቱንና ህጋዊ ሰነዶችን (ካርታ/ሊብሬ) በአካል ያረጋግጡ። አጠራጣሪ ማስታወቂያ ካጋጠመዎት «ሪፖርት አድርግ» የሚለውን ይጫኑ።
        </p>
      </div>

      {/* Inline Direct Contact Banner */}
      {selectedContact && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-emerald-950/50 border border-emerald-500/40 rounded-2xl px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-emerald-200">
            <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              ከ<strong>{selectedContact.brokerOrOwner}</strong> ጋር ለመገናኘት ስልክ፡{' '}
              <a
                href={`tel:${selectedContact.contactPhone}`}
                className="font-mono font-black text-amber-300 underline ml-1"
              >
                {selectedContact.contactPhone}
              </a>{' '}
              ይደውሉ!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedContact(null)}
            className="text-slate-300 hover:text-white px-2.5 py-1 rounded-lg bg-slate-900/70 text-[11px] font-bold cursor-pointer"
          >
            ዝጋ
          </button>
        </div>
      )}

      {/* Listings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {listings.map((l) => (
          <div
            key={l.id}
            className="bg-[#101524] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4 flex flex-col justify-between"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-amber-400 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/40">
                  {l.category}
                </span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                  l.isDirectDeal ? 'bg-emerald-950 text-emerald-400' : 'bg-indigo-950 text-indigo-400'
                }`}>
                  {l.isDirectDeal ? 'ቀጥታ ከባለቤቱ (Direct)' : 'በደላላ (Via Broker)'}
                </span>
              </div>

              <h3 className="text-sm font-extrabold text-white leading-snug">
                {l.title}
              </h3>

              <div className="flex items-center gap-1 text-xs text-slate-400">
                <MapPin className="w-3.5 h-3.5 text-slate-500" />
                <span>{l.location}</span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed bg-slate-900/60 p-3 rounded-2xl border border-slate-800">
                {l.description}
              </p>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[10px] text-slate-500 block">የሚጠየቀው ዋጋ፡</span>
                <strong className="text-sm font-black text-emerald-400">{l.price}</strong>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await fetch(getApiUrl('/api/safety/report'), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          targetId: l.id,
                          targetName: l.title,
                          reason: 'scam_fraud',
                          context: 'HouseBrokerageMatching'
                        })
                      });
                    } catch {}
                    onShowToast?.('🚩 ማስታወቂያው ለአስተዳደር ግምገማ ሪፖርት ተደርጓል።');
                  }}
                  className="px-3 py-2 bg-rose-950/60 hover:bg-rose-900/60 text-rose-300 border border-rose-500/30 font-bold rounded-xl text-[11px] flex items-center gap-1 cursor-pointer"
                  title="ሪፖርት አድርግ"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>ሪፖርት</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedContact(l);
                    onShowToast?.(`ከ${l.brokerOrOwner} ጋር ለመገናኘት፡ ${l.contactPhone}`);
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer border border-slate-700"
                >
                  <Phone className="w-3.5 h-3.5 text-emerald-400" />
                  <span>ቀጥታ ተገናኝ</span>
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add Listing Modal */}
      {isPostListingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
          <div className="bg-[#101524] border border-slate-700 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">አዲስ የድለላ ወይም የሽያጭ ማስታወቂያ</h3>
            <form onSubmit={handlePostListing} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">የንብረቱ/የጉዳዩ ርዕስ *</label>
                <input
                  type="text"
                  required
                  placeholder="ለምሳሌ፡ ቪላ ቤት፣ መኪና፣ የንግድ ሱቅ..."
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">የስምምነት አይነት</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setIsDirect(true)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      isDirect ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-slate-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    ቀጥታ ባለቤት ነኝ
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDirect(false)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      !isDirect ? 'bg-amber-600 text-white border-amber-500' : 'bg-slate-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    ደላላ / ወኪል ነኝ
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">ዋጋ</label>
                <input
                  type="text"
                  placeholder="ለምሳሌ፡ 5,000,000 ብር..."
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">የስልክ ቁጥር</label>
                <input
                  type="text"
                  placeholder="09XXXXXXXX"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPostListingOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                >
                  ተመለስ
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs"
                >
                  ለጥፍ (Post Deal)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
