import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  UserPlus,
  Share2,
  Copy,
  Check,
  Smartphone,
  Send,
  MessageCircle,
  Globe,
  Instagram,
  Phone,
  Upload,
  Trash2,
  ExternalLink,
  Users,
  Sparkles
} from 'lucide-react';
import { AppLanguage } from '../i18n/translations';

export type ContactPlatform = 'phone' | 'telegram' | 'whatsapp' | 'facebook' | 'instagram';

export interface SavedInviteContact {
  id: string;
  name: string;
  handleOrPhone: string;
  platform: ContactPlatform;
  invitedAt?: number;
}

interface InviteAndShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeHouseId: string;
  activeHouseTitle: string;
  activeRoomId?: string;
  activeRoomTitle?: string;
  inviterName?: string;
  inviterId?: string;
  currentLang: AppLanguage;
  onShowToast: (msg: string) => void;
}

const CONTACTS_STORAGE_KEY = 'ow_invited_contacts_v1';

function loadSavedContacts(): SavedInviteContact[] {
  try {
    const raw = localStorage.getItem(CONTACTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function normalizePhoneForWa(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.startsWith('09') && digits.length === 10) return `251${digits.slice(1)}`;
  if (digits.startsWith('07') && digits.length === 10) return `251${digits.slice(1)}`;
  return digits;
}

function cleanHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').replace(/^https?:\/\/(t\.me|instagram\.com|www\.instagram\.com|facebook\.com|www\.facebook\.com)\//i, '').split(/[/?#]/)[0];
}

export const InviteAndShareModal: React.FC<InviteAndShareModalProps> = ({
  isOpen,
  onClose,
  activeHouseId,
  activeHouseTitle,
  activeRoomId,
  activeRoomTitle,
  inviterName,
  inviterId,
  onShowToast
}) => {
  const [shareScope, setShareScope] = useState<'house' | 'app'>('house');
  const [copiedLink, setCopiedLink] = useState(false);
  const [contacts, setContacts] = useState<SavedInviteContact[]>(loadSavedContacts);
  const [activeTab, setActiveTab] = useState<'platforms' | 'contacts'>('platforms');

  // Add contact form state
  const [newName, setNewName] = useState('');
  const [newHandleOrPhone, setNewHandleOrPhone] = useState('');
  const [newPlatform, setNewPlatform] = useState<ContactPlatform>('phone');
  const [searchFilter, setSearchFilter] = useState('');
  const vcfInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(contacts));
    } catch {}
  }, [contacts]);

  if (!isOpen) return null;

  const baseOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://oneworld.app';

  const shareUrl = (() => {
    const url = new URL(baseOrigin);
    if (shareScope === 'house' && activeHouseId) {
      url.searchParams.set('house', activeHouseId);
      if (activeHouseId === 'h1' && activeRoomId && activeRoomId !== 'room-1' && activeRoomId !== 'h1') {
        url.searchParams.set('room', activeRoomId);
      }
    }
    if (inviterId && !inviterId.startsWith('guest') && inviterId !== 'pending-auth') {
      url.searchParams.set('ref', inviterId);
    }
    return url.toString();
  })();

  const targetTitle =
    shareScope === 'house'
      ? activeRoomTitle && activeHouseId === 'h1'
        ? `${activeHouseTitle} (${activeRoomTitle})`
        : activeHouseTitle
      : 'Oneworld (ዓለም አንድ)';

  const defaultInviteMessage = `🌍 ሰላም! ${inviterName ? `${inviterName} ` : ''}በOneworld «${targetTitle}» የቀጥታ የHD ቪዲዮ እና የ9-ቋንቋ ትርጉም መድረክ ላይ እንዲቀላቀሉ ጋብዞዎታል!\n\n🔗 በቀጥታ ለመግባት ይህን ሊንክ ይጫኑ፦\n${shareUrl}`;

  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedText = encodeURIComponent(defaultInviteMessage);
  const encodedWhatsapp = encodeURIComponent(defaultInviteMessage);
  const encodedTelegramText = encodeURIComponent(
    `🌍 ${inviterName ? `${inviterName} ` : ''}በOneworld «${targetTitle}» ላይ እንዲቀላቀሉ ጋብዞዎታል! በቀጥታ ይግቡ፦`
  );

  const supportsNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const supportsContactPicker =
    typeof navigator !== 'undefined' &&
    'contacts' in navigator &&
    typeof (navigator as any).contacts?.select === 'function';

  const handleCopyLink = async (customText?: string, customToast?: string) => {
    const textToCopy = customText || shareUrl;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
      onShowToast(customToast || '📋 የOneworld ቀጥታ ሊንክ ተቀድቷል!');
    } catch {
      onShowToast('⚠️ ሊንኩን በእጅዎ መርጠው ይቅዱት።');
    }
  };

  const handleNativeShare = async () => {
    if (!supportsNativeShare) {
      await handleCopyLink(defaultInviteMessage, '📋 የመጋበዣ መልእክቱና ሊንኩ ተቀድቷል!');
      return;
    }
    try {
      await navigator.share({
        title: `Oneworld · ${targetTitle}`,
        text: `🌍 በOneworld «${targetTitle}» ላይ ይቀላቀሉኝ!`,
        url: shareUrl
      });
      onShowToast('✅ ሊንኩ በተሳካ ሁኔታ ተጋርቷል!');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        await handleCopyLink(defaultInviteMessage, '📋 ሊንኩ ተቀድቷል — በቀጥታ Paste አድርገው ይላኩ!');
      }
    }
  };

  const handleInstagramShare = async () => {
    try {
      await navigator.clipboard.writeText(defaultInviteMessage);
    } catch {}
    onShowToast('📸 ሊንኩ ተቀድቷል! Instagram ሲከፈት በDM ወይም Story ላይ Paste አድርገው ይላኩ።');
    if (supportsNativeShare) {
      try {
        await navigator.share({
          title: `Oneworld · ${targetTitle}`,
          text: defaultInviteMessage,
          url: shareUrl
        });
      } catch {}
    }
  };

  const handlePickFromPhoneContacts = async () => {
    if (!supportsContactPicker) {
      onShowToast(
        '📱 የስልክ ኮንታክት ዝርዝርን በቀጥታ ለመምረጥ በAndroid Chrome ይክፈቱ ወይም ከታች በስም/ስልክ አድ ያድርጉ (ወይም .vcf ፋይል ይጫኑ)።'
      );
      return;
    }
    try {
      const picked: Array<{ name?: string[]; tel?: string[]; email?: string[] }> = await (
        navigator as any
      ).contacts.select(['name', 'tel'], { multiple: true });

      if (!picked || picked.length === 0) return;

      const added: SavedInviteContact[] = [];
      picked.forEach((c) => {
        const name = (c.name?.[0] || '').trim() || 'የስልክ ኮንታክት';
        const tel = (c.tel?.[0] || '').trim();
        if (!tel) return;
        added.push({
          id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name,
          handleOrPhone: tel,
          platform: 'phone'
        });
      });

      if (added.length > 0) {
        setContacts((prev) => {
          const existingPhones = new Set(prev.map((p) => p.handleOrPhone.replace(/\s+/g, '')));
          const unique = added.filter((a) => !existingPhones.has(a.handleOrPhone.replace(/\s+/g, '')));
          return [...unique, ...prev];
        });
        setActiveTab('contacts');
        onShowToast(`✅ ${added.length} ሰዎች ከስልክ ኮንታክትዎ ወደ Oneworld ዝርዝር ገብተዋል!`);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        onShowToast('⚠️ የስልክ ኮንታክት መምረጥ አልተቻለም። ከታች በእጅ አድ ያድርጉ።');
      }
    }
  };

  const handleImportVcfFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const cards = text.split(/END:VCARD/i);
      const parsedContacts: SavedInviteContact[] = [];
      cards.forEach((card) => {
        const nameMatch = card.match(/^FN(?:;[^:]*)?:(.+)$/im);
        const telMatch = card.match(/^TEL(?:;[^:]*)?:(.+)$/im);
        const name = nameMatch?.[1]?.trim();
        const tel = telMatch?.[1]?.trim();
        if (tel) {
          parsedContacts.push({
            id: `vcf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: name || tel,
            handleOrPhone: tel,
            platform: 'phone'
          });
        }
      });
      if (parsedContacts.length > 0) {
        setContacts((prev) => {
          const seen = new Set(prev.map((p) => p.handleOrPhone.replace(/\s+/g, '')));
          const fresh = parsedContacts.filter((c) => !seen.has(c.handleOrPhone.replace(/\s+/g, '')));
          return [...fresh, ...prev];
        });
        setActiveTab('contacts');
        onShowToast(`✅ ${parsedContacts.length} ኮንታክቶች ከፋይሉ በተሳካ ሁኔታ ተጨምረዋል!`);
      } else {
        onShowToast('⚠️ ከተመረጠው ፋይል ውስጥ የስልክ ቁጥር አልተገኘም።');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAddManualContact = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const trimmedHandle = newHandleOrPhone.trim();
    if (!trimmedName || !trimmedHandle) return;

    const item: SavedInviteContact = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      handleOrPhone: trimmedHandle,
      platform: newPlatform
    };
    setContacts((prev) => [item, ...prev]);
    setNewName('');
    setNewHandleOrPhone('');
    onShowToast(`✅ ${trimmedName} ወደ መጋበዣ ዝርዝርዎ አድ ተደርጓል!`);
  };

  const markContactInvited = (id: string) => {
    setContacts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, invitedAt: Date.now() } : c))
    );
  };

  const removeContact = (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
  };

  const filteredContacts = contacts.filter((c) => {
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.handleOrPhone.toLowerCase().includes(q) ||
      c.platform.toLowerCase().includes(q)
    );
  });

  const platformBadges: Record<ContactPlatform, { label: string; badgeClass: string }> = {
    phone: { label: '📱 ኮንታክት', badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
    whatsapp: { label: '💬 WhatsApp', badgeClass: 'bg-green-500/20 text-green-300 border-green-500/40' },
    telegram: { label: '✈️ Telegram', badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
    facebook: { label: '📘 Facebook', badgeClass: 'bg-blue-500/20 text-blue-300 border-blue-500/40' },
    instagram: { label: '📸 Instagram', badgeClass: 'bg-pink-500/20 text-pink-300 border-pink-500/40' }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
      <div className="bg-[#0f1422] border-2 border-amber-500/50 rounded-3xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-fadeIn">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-[#13192c] via-[#0f1422] to-[#13192c] border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/50 flex items-center justify-center flex-shrink-0">
              <UserPlus className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black text-white truncate">
                ሰዎችን ጋብዝ እና ሊንኩን አጋራ
              </h3>
              <p className="text-[11px] sm:text-xs text-amber-300 font-semibold truncate">
                ከስልክ ኮንታክት · Telegram · WhatsApp · Facebook · Instagram
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer flex-shrink-0"
            title="ዝጋ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* 5% Referral Commission Banner */}
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/60 via-[#11192b] to-amber-950/40 border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-xs font-black text-emerald-300">
                🎁 የ5% የግብዣ ኮሚሽን (5% Referral Share · 90 Days)
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                በሊንክዎ የገባ አዲስ አባል ሳንቲም ወይም VIP ሲገዛ ለ90 ቀናት ከመድረኩ 30% ድርሻ ላይ 5% OWC በቀጥታ ያገኛሉ!
              </p>
            </div>
            {inviterId && !inviterId.startsWith('guest') && inviterId !== 'pending-auth' && (
              <span className="px-3 py-1 rounded-xl bg-slate-950 border border-amber-500/40 text-amber-300 font-mono text-xs font-black shrink-0 w-fit">
                Code: {inviterId}
              </span>
            )}
          </div>

          {/* Share Scope Selector & Live Link Box */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-950/90 border border-amber-500/35 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>የሚጋራው ቀጥታ ሊንክ (Direct Invite Link)</span>
              </span>
              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5 text-[11px] font-black">
                <button
                  type="button"
                  onClick={() => setShareScope('house')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                    shareScope === 'house'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  የዚህ ቤት ሊንክ
                </button>
                <button
                  type="button"
                  onClick={() => setShareScope('app')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                    shareScope === 'app'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  የዋናው Oneworld
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-emerald-300 font-mono focus:outline-none focus:border-amber-500"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyLink()}
                  className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition shadow"
                >
                  {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedLink ? 'ተቀድቷል' : 'ሊንኩን ቅዳ'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition shadow"
                >
                  <Share2 className="w-4 h-4" />
                  <span>በቀጥታ አጋራ</span>
                </button>
              </div>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-2 bg-slate-950 p-1 rounded-2xl border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('platforms')}
              className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition ${
                activeTab === 'platforms'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Share2 className="w-4 h-4" />
              <span>በቀጥታ መድረኮች ላክ</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('contacts')}
              className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition ${
                activeTab === 'contacts'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>ሰዎችን አድ አድርግ ({contacts.length})</span>
            </button>
          </div>

          {activeTab === 'platforms' ? (
            <div className="space-y-4">
              {/* 5 Direct Platforms Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. Phone Contacts */}
                <button
                  type="button"
                  onClick={() => {
                    if (supportsContactPicker) {
                      void handlePickFromPhoneContacts();
                    } else {
                      setActiveTab('contacts');
                    }
                  }}
                  className="p-3.5 rounded-2xl bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-500/50 flex items-center gap-3 text-left cursor-pointer transition shadow-md group"
                >
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 flex-shrink-0 group-hover:scale-105 transition-transform">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-white">የስልክ ኮንታክት (Contacts)</div>
                    <div className="text-[11px] text-emerald-300 font-semibold">
                      ከስልክዎ ቁጥሮች መርጠው አድ ያድርጉ
                    </div>
                  </div>
                </button>

                {/* 2. Telegram */}
                <a
                  href={`https://t.me/share/url?url=${encodedUrl}&text=${encodedTelegramText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onShowToast('✈️ ቴሌግራም ተከፍቷል — ሰዎችን መርጠው ሊንኩን ይላኩ!')}
                  className="p-3.5 rounded-2xl bg-sky-950/40 hover:bg-sky-900/50 border border-sky-500/50 flex items-center gap-3 text-left transition shadow-md group"
                >
                  <div className="w-11 h-11 rounded-xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-300 flex-shrink-0 group-hover:scale-105 transition-transform">
                    <Send className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-white flex items-center gap-1">
                      <span>ቴሌግራም (Telegram)</span>
                      <ExternalLink className="w-3 h-3 text-sky-400" />
                    </div>
                    <div className="text-[11px] text-sky-300 font-semibold">
                      በቀጥታ ለጓደኞችና ግሩፖች አጋራ
                    </div>
                  </div>
                </a>

                {/* 3. WhatsApp */}
                <a
                  href={`https://wa.me/?text=${encodedWhatsapp}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onShowToast('💬 ዋትስአፕ ተከፍቷል — ሰዎችን መርጠው ይላኩ!')}
                  className="p-3.5 rounded-2xl bg-green-950/40 hover:bg-green-900/50 border border-green-500/50 flex items-center gap-3 text-left transition shadow-md group"
                >
                  <div className="w-11 h-11 rounded-xl bg-green-500/20 border border-green-500/40 flex items-center justify-center text-green-300 flex-shrink-0 group-hover:scale-105 transition-transform">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-white flex items-center gap-1">
                      <span>ዋትስአፕ (WhatsApp)</span>
                      <ExternalLink className="w-3 h-3 text-green-400" />
                    </div>
                    <div className="text-[11px] text-green-300 font-semibold">
                      በዋትስአፕ በቀጥታ ሊንኩን ላክ
                    </div>
                  </div>
                </a>

                {/* 4. Facebook */}
                <a
                  href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onShowToast('📘 ፌስቡክ ተከፍቷል — በቀጥታ ያጋሩ!')}
                  className="p-3.5 rounded-2xl bg-blue-950/40 hover:bg-blue-900/50 border border-blue-500/50 flex items-center gap-3 text-left transition shadow-md group"
                >
                  <div className="w-11 h-11 rounded-xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-300 flex-shrink-0 group-hover:scale-105 transition-transform">
                    <Globe className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-white flex items-center gap-1">
                      <span>ፌስቡክ (Facebook)</span>
                      <ExternalLink className="w-3 h-3 text-blue-400" />
                    </div>
                    <div className="text-[11px] text-blue-300 font-semibold">
                      በፌስቡክ ገጽዎ እና ለጓደኞች አጋራ
                    </div>
                  </div>
                </a>

                {/* 5. Instagram */}
                <a
                  href="https://www.instagram.com/direct/inbox/"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void handleInstagramShare();
                  }}
                  className="p-3.5 rounded-2xl bg-gradient-to-r from-pink-950/50 via-purple-950/40 to-amber-950/40 hover:opacity-95 border border-pink-500/50 flex items-center gap-3 text-left transition shadow-md group sm:col-span-2"
                >
                  <div className="w-11 h-11 rounded-xl bg-pink-500/20 border border-pink-500/40 flex items-center justify-center text-pink-300 flex-shrink-0 group-hover:scale-105 transition-transform">
                    <Instagram className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-white flex items-center gap-1">
                      <span>ኢንስታግራም (Instagram DM & Story)</span>
                      <ExternalLink className="w-3 h-3 text-pink-400" />
                    </div>
                    <div className="text-[11px] text-pink-200 font-semibold">
                      ሊንኩን በራስ-ሰር ይቀዳና ኢንስታግራምን በቀጥታ ይከፍታል (Paste አድርገው ይላኩ)
                    </div>
                  </div>
                </a>
              </div>

              {/* Quick SMS link */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-900/80 border border-slate-800 text-xs">
                <span className="text-slate-300 font-bold">
                  💬 በስልክ መደበኛ የጽሑፍ መልእክት (SMS) ለመላክ፦
                </span>
                <a
                  href={`sms:?body=${encodedText}`}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 font-black flex items-center gap-1.5 transition"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>በSMS አጋራ</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Direct Import Actions: Phone Address Book & .vcf File */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePickFromPhoneContacts}
                  className="flex-1 min-w-[200px] py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer shadow"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>📱 ከስልክ ኮንታክት በቀጥታ አስገባ</span>
                </button>
                <input
                  ref={vcfInputRef}
                  type="file"
                  accept=".vcf,text/vcard"
                  onChange={handleImportVcfFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => vcfInputRef.current?.click()}
                  className="py-2.5 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-700 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>.vcf ፋይል ጫን</span>
                </button>
              </div>

              {/* Add Person Form (Phone / Telegram / WhatsApp / Facebook / Instagram) */}
              <form
                onSubmit={handleAddManualContact}
                className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3"
              >
                <div className="text-xs font-black text-amber-400">
                  ➕ አዲስ ሰው አድ አድርግ (ከኮንታክት፣ ቴሌግራም፣ ዋትስአፕ፣ ፌስቡክ ወይም ኢንስታግራም)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="ሙሉ ስም (ምሳሌ፡ አበበ)"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <input
                    type="text"
                    required
                    placeholder="+2519... ወይም @username"
                    value={newHandleOrPhone}
                    onChange={(e) => setNewHandleOrPhone(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <select
                    value={newPlatform}
                    onChange={(e) => setNewPlatform(e.target.value as ContactPlatform)}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-amber-300 font-bold focus:outline-none focus:border-amber-500 cursor-pointer"
                  >
                    <option value="phone">📱 የስልክ ኮንታክት</option>
                    <option value="whatsapp">💬 WhatsApp</option>
                    <option value="telegram">✈️ Telegram (@)</option>
                    <option value="facebook">📘 Facebook</option>
                    <option value="instagram">📸 Instagram (@)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition shadow"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>ወደ ዝርዝር አድ አድርግ</span>
                </button>
              </form>

              {/* Added Contacts List with 1-Tap Direct Link Send */}
              <div className="space-y-2">
                {contacts.length > 0 && (
                  <input
                    type="text"
                    placeholder="🔍 በዝርዝሩ ውስጥ ይፈልጉ..."
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                )}

                {filteredContacts.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-slate-950/60 border border-dashed border-slate-800 text-center space-y-1">
                    <p className="text-xs font-bold text-slate-300">
                      ገና ማንም አልተጨመረም።
                    </p>
                    <p className="text-[11px] text-slate-500">
                      ከስልክ ኮንታክት ያስገቡ ወይም ከላይ ስምና ቁጥር/@username አድ በማድረግ ሊንኩን በቀጥታ ይላኩ።
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {filteredContacts.map((contact) => {
                      const badge = platformBadges[contact.platform];
                      const waPhone = normalizePhoneForWa(contact.handleOrPhone);
                      const cleanUser = cleanHandle(contact.handleOrPhone);
                      const hasDigits = /\d{6,}/.test(contact.handleOrPhone);

                      const directHref =
                        contact.platform === 'whatsapp' || (contact.platform === 'phone' && hasDigits)
                          ? `https://wa.me/${waPhone}?text=${encodedWhatsapp}`
                          : contact.platform === 'telegram'
                          ? cleanUser && !hasDigits
                            ? `https://t.me/${cleanUser}`
                            : `https://t.me/share/url?url=${encodedUrl}&text=${encodedTelegramText}`
                          : contact.platform === 'instagram'
                          ? cleanUser
                            ? `https://www.instagram.com/${cleanUser}/`
                            : 'https://www.instagram.com/direct/inbox/'
                          : `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`;

                      return (
                        <div
                          key={contact.id}
                          className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-black text-white truncate">
                                {contact.name}
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.badgeClass}`}>
                                {badge.label}
                              </span>
                              {contact.invitedAt && (
                                <span className="text-[10px] font-bold text-emerald-400">
                                  ✅ ተጋብዟል
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                              {contact.handleOrPhone}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            {hasDigits && (
                              <a
                                href={`sms:${contact.handleOrPhone.replace(/\s+/g, '')}?body=${encodedText}`}
                                onClick={() => markContactInvited(contact.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-[11px] font-black transition"
                                title="በSMS ላክ"
                              >
                                SMS
                              </a>
                            )}

                            <a
                              href={directHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                markContactInvited(contact.id);
                                void navigator.clipboard?.writeText(defaultInviteMessage).catch(() => {});
                                onShowToast(`🚀 ለ ${contact.name} ሊንኩን ለመላክ ተከፍቷል!`);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black flex items-center gap-1 transition shadow"
                            >
                              <Send className="w-3 h-3" />
                              <span>ሊንክ ላክ</span>
                            </a>

                            <button
                              type="button"
                              onClick={() => removeContact(contact.id)}
                              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-red-950 text-slate-400 hover:text-red-300 cursor-pointer transition"
                              title="አጥፋ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
