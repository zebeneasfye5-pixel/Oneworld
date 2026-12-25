import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Activity,
  Server,
  DollarSign,
  Radio,
  CheckCircle2,
  BarChart3,
  RefreshCw,
  Lock,
  Unlock,
  KeyRound,
  Loader2
} from 'lucide-react';
import { ENV_CONFIG, getApiUrl } from '../config/env';

interface AuditTransaction {
  id: string;
  timestamp: string;
  source: string;
  gateway: string;
  grossETB: number;
  memberShareETB: number;
  bankReserveETB: number;
  developerShareETB: number;
  status: 'SETTLED' | 'PROCESSING' | 'REJECTED';
}

interface PendingP2pOrder {
  txId: string;
  userKey: string;
  itemType: 'coins' | 'vip';
  packageId?: string;
  vipTier?: 'plus' | 'vip';
  coinsOWC: number;
  grossETB: number;
  gateway: string;
  receiptRef: string;
  status: 'PROCESSING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  decidedAt?: string;
  note?: string;
}

interface PendingPayout {
  txId: string;
  userKey: string;
  coinsOWC: number;
  grossETB: number;
  creatorShareETB: number;
  creatorPercent: number;
  method: string;
  accountDetail: string;
  currency: string;
  status: 'PROCESSING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  decidedAt?: string;
  payoutRef?: string;
  note?: string;
}

interface SafetyReport {
  id: string;
  targetId: string;
  targetName: string;
  reason: string;
  details?: string;
  context?: string;
  roomId?: string;
  reporterId?: string;
  createdAt: string;
}

interface SupportTicket {
  id: string;
  category: string;
  contact: string;
  userName?: string;
  message: string;
  createdAt: string;
}

const HOUSE_NAMES = [
  'የሁሉም የጋራ ቤት',
  'የስጋ ዘመድ ቤት',
  'የባለስልጣን ቤት',
  'የሚስጥር ቤት',
  'የሰርግ ቤት',
  'የእምነት ቤት (4 ሉዓላዊ አዳራሾች)',
  'የህግ ግንዛቤና ምክክር ቤት',
  'የታለንት ሾው ቤት',
  'የማስታወቂያና የገበያ ቤት',
  'የትምህርት ቤት',
  'ተቋማዊ ስልጠና መስጫ አዳራሽ',
  'የሳይኮሎጂ እና የጤና አገልግሎት ቤት',
  'የድለላና ፈላጊ/ተፈላጊ ቤት',
  'የማህበረሰብ ሽምግልናና እርቅ ቤት',
  'የአገልግሎት ክፍያ መረጃ ቤት',
  'የቱሪዝም እና የቅርስ ቤት'
];

export const AdminAuditDashboard: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);

  const [activeTab, setActiveTab] = useState<'transactions' | 'payouts' | 'reports' | 'support' | 'houses' | 'servers'>('transactions');
  const [loading, setLoading] = useState(false);
  const [decidingTxId, setDecidingTxId] = useState<string | null>(null);
  const [payoutRefMap, setPayoutRefMap] = useState<Record<string, string>>({});
  const [decisionNotice, setDecisionNotice] = useState<string | null>(null);
  const [summary, setSummary] = useState<{
    connectedUsers: number;
    activeRooms: number;
    registeredAccounts: number;
    houseBreakdown: Record<string, { activeUsers: number; streamsActive: number }>;
    transactions: AuditTransaction[];
    pendingP2pOrders?: PendingP2pOrder[];
    pendingPayouts?: PendingPayout[];
    safetyReports?: SafetyReport[];
    supportTickets?: SupportTicket[];
    turnConfigured: boolean;
    sfuConfigured?: boolean;
    aiConfigured: boolean;
  }>({
    connectedUsers: 0,
    activeRooms: 0,
    registeredAccounts: 0,
    houseBreakdown: {},
    transactions: [],
    pendingP2pOrders: [],
    pendingPayouts: [],
    safetyReports: [],
    supportTickets: [],
    turnConfigured: false,
    sfuConfigured: false,
    aiConfigured: false
  });

  const loadSummary = useCallback(async (tokenToUse: string | null) => {
    if (!tokenToUse) return;
    setLoading(true);
    try {
      const res = await fetch(getApiUrl('/api/audit/summary'), {
        headers: {
          Authorization: `Bearer ${tokenToUse}`
        }
      });
      if (res.status === 401) {
        setVaultToken(null);
        setPinError('ክፍለ-ጊዜው አልቋል። እባክዎ የይለፍ ቁጥሩን እንደገና ያስገቡ።');
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setSummary(data);
      }
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isOpen && vaultToken) {
      loadSummary(vaultToken);
    }
  }, [isOpen, vaultToken, loadSummary]);

  if (!isOpen) return null;

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim() || verifyingPin) return;
    setVerifyingPin(true);
    setPinError(null);
    try {
      const res = await fetch(getApiUrl('/api/vault/verify-pin'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.verified && data?.token) {
        setVaultToken(data.token);
        setPinInput('');
      } else {
        setPinError(data?.error || 'የተሳሳተ የይለፍ ቁጥር (Invalid PIN).');
      }
    } catch {
      setPinError('ከሰርቨር ጋር መገናኘት አልተቻለም። እባክዎ እንደገና ይሞክሩ።');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleP2pDecision = async (txId: string, decision: 'approve' | 'reject') => {
    if (!vaultToken || decidingTxId) return;
    setDecidingTxId(txId);
    setDecisionNotice(null);
    try {
      const res = await fetch(getApiUrl(`/api/audit/p2p/${encodeURIComponent(txId)}/decision`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${vaultToken}`
        },
        body: JSON.stringify({ decision })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.status === 'ok') {
        setDecisionNotice(
          decision === 'approve'
            ? `✅ የደረሰኝ ${txId} ጸድቋል — OWC / VIP ለተጠቃሚው ገብቷል።`
            : `🚫 የደረሰኝ ${txId} ውድቅ ተደርጓል (Rejected)።`
        );
        await loadSummary(vaultToken);
      } else {
        setDecisionNotice(`⚠️ ${data?.error || 'Could not process P2P decision.'}`);
      }
    } catch {
      setDecisionNotice('⚠️ ከሰርቨር ጋር መገናኘት አልተቻለም።');
    } finally {
      setDecidingTxId(null);
    }
  };

  const handlePayoutDecision = async (txId: string, decision: 'approve' | 'reject') => {
    if (!vaultToken || decidingTxId) return;
    setDecidingTxId(txId);
    setDecisionNotice(null);
    try {
      const res = await fetch(getApiUrl(`/api/audit/payouts/${encodeURIComponent(txId)}/decision`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${vaultToken}`
        },
        body: JSON.stringify({ decision, payoutRef: payoutRefMap[txId] || undefined })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.status === 'ok') {
        setDecisionNotice(
          decision === 'approve'
            ? `✅ የፈጣሪ ክፍያ ${txId} ተላልፏል ተብሎ ጸድቋል።`
            : `↩️ የክፍያ ጥያቄ ${txId} ውድቅ ተደርጎ OWC ወደ ፈጣሪው ተመልሷል።`
        );
        await loadSummary(vaultToken);
      } else {
        setDecisionNotice(`⚠️ ${data?.error || 'Could not process payout decision.'}`);
      }
    } catch {
      setDecisionNotice('⚠️ ከሰርቨር ጋር መገናኘት አልተቻለም።');
    } finally {
      setDecidingTxId(null);
    }
  };

  const handleClose = () => {
    setVaultToken(null);
    setPinInput('');
    setPinError(null);
    setDecisionNotice(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fadeIn">
      <div className="bg-[#0b0e17] border-2 border-amber-500/50 rounded-3xl max-w-5xl w-full h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="p-5 bg-gradient-to-r from-slate-900 via-[#101524] to-amber-950/40 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 font-bold">
              {vaultToken ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                የኦዲትና የስርአት አስተዳደር ማዕከል (Oneworld Live Audit)
              </h2>
              <p className="text-xs text-amber-400 font-medium">
                መስራች፡ <strong>ዘበነ አስፍዬ (Zebene Asfye)</strong>{ENV_CONFIG.CBE_ACCOUNT_NUMBER ? ` · CBE ${ENV_CONFIG.CBE_ACCOUNT_NUMBER}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {vaultToken && (
              <button
                onClick={() => loadSummary(vaultToken)}
                disabled={loading}
                className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-xl border border-slate-700 cursor-pointer"
                title="አድስ (Refresh)"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              onClick={handleClose}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-black rounded-xl border border-slate-700 cursor-pointer transition-colors"
            >
              ዝጋ
            </button>
          </div>
        </div>

        {!vaultToken ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <form onSubmit={handleVerifyPin} className="w-full max-w-md space-y-4">
              <div className="p-6 bg-slate-950/90 border border-slate-800 rounded-3xl space-y-4 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-base font-black text-white">
                  የኦዲት ማዕከሉን ለመክፈት PIN ያስገቡ (Admin PIN Required)
                </h3>
                <p className="text-xs text-slate-400">
                  የግብይት መዝገቦችንና የሰርቨር ቴሌሜትሪን ለመመልከት የተፈቀደለት የአስተዳዳሪ ይለፍ ቁጥር ያስፈልጋል።
                </p>

                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  maxLength={16}
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value);
                    if (pinError) setPinError(null);
                  }}
                  placeholder="••••"
                  className="w-full max-w-[240px] mx-auto block text-center tracking-[0.5em] bg-slate-900 border-2 border-slate-700 focus:border-amber-500 rounded-xl px-4 py-3 text-lg font-mono font-black text-white focus:outline-none"
                />

                {pinError && (
                  <p className="text-xs font-bold text-rose-400 bg-rose-950/60 border border-rose-500/40 rounded-xl py-2 px-3">
                    {pinError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!pinInput.trim() || verifyingPin}
                  className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 disabled:opacity-50 text-slate-950 font-black rounded-xl text-xs transition-all shadow-lg shadow-amber-950/40 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {verifyingPin ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
                  <span>ኦዲት ክፈት (Unlock Audit Dashboard)</span>
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            <div className="bg-amber-950/40 border-b border-amber-500/30 px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-amber-300 font-bold">
                <Activity className="w-4 h-4 text-emerald-400" />
                <span>ህጋዊ የገቢ ክፍፍል ድንጋጌ፡</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-slate-300 font-mono">
                <span className="bg-emerald-950/80 px-3 py-1 rounded-lg border border-emerald-500/40 text-emerald-300 font-bold">
                  70% ለፈጣሪ/ለአባሉ (Creator Share)
                </span>
                <span className="bg-amber-950/80 px-3 py-1 rounded-lg border border-amber-500/40 text-amber-300 font-bold">
                  30% ለመድረክ (Platform, Gateways & Founder)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 px-6 pt-4 border-b border-slate-800 bg-slate-950/40 overflow-x-auto">
              <button
                onClick={() => setActiveTab('transactions')}
                className={`px-3.5 py-2.5 text-xs font-black whitespace-nowrap rounded-t-xl border-t border-x cursor-pointer transition-all ${
                  activeTab === 'transactions'
                    ? 'bg-[#0b0e17] border-slate-700 text-amber-400 border-b-2 border-b-[#0b0e17]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                ግብይቶች ({summary.transactions.length})
              </button>
              <button
                onClick={() => setActiveTab('payouts')}
                className={`px-3.5 py-2.5 text-xs font-black whitespace-nowrap rounded-t-xl border-t border-x cursor-pointer transition-all ${
                  activeTab === 'payouts'
                    ? 'bg-[#0b0e17] border-slate-700 text-amber-400 border-b-2 border-b-[#0b0e17]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                ክፍያ ማውጣት ({(summary.pendingPayouts || []).filter((p) => p.status === 'PROCESSING').length})
              </button>
              <button
                onClick={() => setActiveTab('reports')}
                className={`px-3.5 py-2.5 text-xs font-black whitespace-nowrap rounded-t-xl border-t border-x cursor-pointer transition-all ${
                  activeTab === 'reports'
                    ? 'bg-[#0b0e17] border-slate-700 text-amber-400 border-b-2 border-b-[#0b0e17]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                ሪፖርቶች ({(summary.safetyReports || []).length})
              </button>
              <button
                onClick={() => setActiveTab('support')}
                className={`px-3.5 py-2.5 text-xs font-black whitespace-nowrap rounded-t-xl border-t border-x cursor-pointer transition-all ${
                  activeTab === 'support'
                    ? 'bg-[#0b0e17] border-slate-700 text-amber-400 border-b-2 border-b-[#0b0e17]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                ድጋፍ ({(summary.supportTickets || []).length})
              </button>
              <button
                onClick={() => setActiveTab('houses')}
                className={`px-3.5 py-2.5 text-xs font-black whitespace-nowrap rounded-t-xl border-t border-x cursor-pointer transition-all ${
                  activeTab === 'houses'
                    ? 'bg-[#0b0e17] border-slate-700 text-amber-400 border-b-2 border-b-[#0b0e17]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                16ቱ ቤቶች
              </button>
              <button
                onClick={() => setActiveTab('servers')}
                className={`px-3.5 py-2.5 text-xs font-black whitespace-nowrap rounded-t-xl border-t border-x cursor-pointer transition-all ${
                  activeTab === 'servers'
                    ? 'bg-[#0b0e17] border-slate-700 text-amber-400 border-b-2 border-b-[#0b0e17]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                ሰርቨርና AI
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {activeTab === 'transactions' && (() => {
                const totalGrossETB = summary.transactions.reduce((acc, tx) => acc + (tx.grossETB || 0), 0);
                const totalPlatformETB = summary.transactions.reduce(
                  (acc, tx) => acc + (tx.bankReserveETB || 0) + (tx.developerShareETB || 0),
                  0
                );
                const gatewayBucketETB = Math.round(totalPlatformETB * (5 / 30));
                const serverAiBucketETB = Math.round(totalPlatformETB * (10 / 30));
                const taxReserveBucketETB = Math.round(totalPlatformETB * (5 / 30));
                const architectNetETB = Math.max(0, totalPlatformETB - gatewayBucketETB - serverAiBucketETB - taxReserveBucketETB);

                return (
                <div className="space-y-4">
                  {/* Transparent 30% Platform Internal Allocation */}
                  <div className="p-4 rounded-2xl bg-slate-950/90 border border-amber-500/30 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-black text-amber-300">
                        የ30% መድረክ ድርሻ ግልጽ የውስጥ ክፍፍል (Internal Allocation Breakdown)
                      </span>
                      <span className="font-mono text-slate-300">
                        Gross: <strong className="text-white">{totalGrossETB.toLocaleString()} ETB</strong> · 30% Fee: <strong className="text-amber-400">{totalPlatformETB.toLocaleString()} ETB</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                        <div className="text-[11px] font-bold text-sky-400">5% የክፍያ ጌትዌይ</div>
                        <div className="text-base font-black text-white font-mono mt-1">{gatewayBucketETB.toLocaleString()} ETB</div>
                        <div className="text-[10px] text-slate-400">Chapa / P2P / Cards</div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                        <div className="text-[11px] font-bold text-emerald-400">10% ቪዲዮና AI ሰርቨር</div>
                        <div className="text-base font-black text-white font-mono mt-1">{serverAiBucketETB.toLocaleString()} ETB</div>
                        <div className="text-[10px] text-slate-400">LiveKit HD & 9-Lang AI</div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                        <div className="text-[11px] font-bold text-purple-300">5% ግብርና ህጋዊ መጠባበቂያ</div>
                        <div className="text-base font-black text-white font-mono mt-1">{taxReserveBucketETB.toLocaleString()} ETB</div>
                        <div className="text-[10px] text-slate-400">Tax & Legal Reserve</div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                        <div className="text-[11px] font-bold text-amber-400">10% መስራችና ኦፕሬሽን</div>
                        <div className="text-base font-black text-white font-mono mt-1">{architectNetETB.toLocaleString()} ETB</div>
                        <div className="text-[10px] text-slate-400">Zebene Asfye (Net)</div>
                      </div>
                    </div>
                  </div>

                  {(() => {
                    const pendingP2p = (summary.pendingP2pOrders || []).filter((o) => o.status === 'PROCESSING');
                    return (
                      <>
                        {decisionNotice && (
                          <div className="p-3 rounded-xl bg-slate-900 border border-amber-500/40 text-xs font-bold text-amber-200">
                            {decisionNotice}
                          </div>
                        )}
                        {pendingP2p.length > 0 && (
                          <div className="p-4 rounded-2xl bg-amber-950/25 border border-amber-500/40 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-black text-amber-300">
                                ⏳ ማረጋገጫ የሚጠብቁ Direct P2P ደረሰኞች ({pendingP2p.length} Pending Receipts)
                              </span>
                              <span className="text-[11px] text-slate-400">
                                ከማጽደቅዎ በፊት የባንክ / ቴሌብር Reference ያረጋግጡ
                              </span>
                            </div>
                            <div className="space-y-2">
                              {pendingP2p.map((order) => (
                                <div
                                  key={order.txId}
                                  className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                                >
                                  <div className="space-y-0.5">
                                    <div className="font-bold text-white flex flex-wrap items-center gap-2">
                                      <span className="font-mono text-amber-300">{order.txId}</span>
                                      <span>·</span>
                                      <span>{order.userKey}</span>
                                      <span className="px-2 py-0.5 rounded bg-slate-800 text-emerald-300 font-mono">
                                        Ref: {order.receiptRef}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {order.gateway} · {order.grossETB.toLocaleString()} ETB ·{' '}
                                      {order.itemType === 'vip'
                                        ? `VIP (${order.vipTier?.toUpperCase()})`
                                        : `+${order.coinsOWC.toLocaleString()} OWC`}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={decidingTxId === order.txId}
                                      onClick={() => handleP2pDecision(order.txId, 'approve')}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-[11px] cursor-pointer"
                                    >
                                      {decidingTxId === order.txId ? '...' : '✓ አጽድቅ (Approve & Credit)'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={decidingTxId === order.txId}
                                      onClick={() => handleP2pDecision(order.txId, 'reject')}
                                      className="px-3 py-1.5 rounded-lg bg-rose-950 hover:bg-rose-900 disabled:opacity-50 text-rose-200 border border-rose-500/40 font-black text-[11px] cursor-pointer"
                                    >
                                      ✕ ውድቅ (Reject)
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <DollarSign className="w-4 h-4 text-emerald-400" />
                      እውነተኛ የተመዘገቡ ግብይቶች
                    </h3>
                  </div>

                  {summary.transactions.length === 0 ? (
                    <div className="p-8 rounded-2xl border border-slate-800 bg-slate-950/60 text-center text-xs text-slate-400">
                      እስካሁን የተመዘገበ የክፍያ ግብይት የለም። ክፍያ ሲፈጸም በቀጥታ እዚህ ይመዘገባል።
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/60">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-900/90 text-slate-400 font-bold border-b border-slate-800">
                          <tr>
                            <th className="p-3">መለያ</th>
                            <th className="p-3">ሰዓት</th>
                            <th className="p-3">አገልግሎት</th>
                            <th className="p-3">መንገድ</th>
                            <th className="p-3">ሁኔታ</th>
                            <th className="p-3 text-right">ጠቅላላ</th>
                            <th className="p-3 text-right text-emerald-400">70% ፈጣሪ/አባል</th>
                            <th className="p-3 text-right text-blue-400">15% ጌትዌይ/መጠባበቂያ (ከ30%)</th>
                            <th className="p-3 text-right text-amber-400">15% መድረክ/ዘበነ (ከ30%)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 font-mono">
                          {summary.transactions.map((tx) => (
                            <tr key={tx.id} className="hover:bg-slate-900/40">
                              <td className="p-3 text-white font-bold">{tx.id}</td>
                              <td className="p-3 text-slate-400">{tx.timestamp}</td>
                              <td className="p-3 text-slate-200 font-sans">{tx.source}</td>
                              <td className="p-3">
                                <span className="bg-slate-800 px-2 py-0.5 rounded text-[11px] text-amber-300 font-sans font-bold">
                                  {tx.gateway}
                                </span>
                              </td>
                              <td className="p-3">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                    tx.status === 'SETTLED'
                                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                                      : tx.status === 'PROCESSING'
                                      ? 'bg-amber-950 text-amber-300 border border-amber-500/40'
                                      : 'bg-rose-950 text-rose-300 border border-rose-500/40'
                                  }`}
                                >
                                  {tx.status}
                                </span>
                              </td>
                              <td className="p-3 text-right text-white font-bold">{tx.grossETB.toLocaleString()} ETB</td>
                              <td className="p-3 text-right text-emerald-400 font-bold">{tx.memberShareETB.toLocaleString()} ETB</td>
                              <td className="p-3 text-right text-blue-400 font-bold">{tx.bankReserveETB.toLocaleString()} ETB</td>
                              <td className="p-3 text-right text-amber-400 font-bold">{tx.developerShareETB.toLocaleString()} ETB</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                );
              })()}

              {activeTab === 'payouts' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">
                      የፈጣሪዎች ክፍያ ማውጣት ጥያቄዎች (24h Verified Payout Queue)
                    </h3>
                  </div>
                  {decisionNotice && (
                    <div className="p-3 rounded-xl bg-slate-900 border border-amber-500/40 text-xs font-bold text-amber-200">
                      {decisionNotice}
                    </div>
                  )}
                  {(summary.pendingPayouts || []).length === 0 ? (
                    <div className="p-8 rounded-2xl border border-slate-800 bg-slate-950/60 text-center text-xs text-slate-400">
                      እስካሁን የቀረበ የክፍያ ማውጣት ጥያቄ የለም።
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {(summary.pendingPayouts || []).map((p) => (
                        <div key={p.txId} className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                          <div className="space-y-1">
                            <div className="font-bold text-white flex flex-wrap items-center gap-2">
                              <span className="font-mono text-amber-300">{p.txId}</span>
                              <span>·</span>
                              <span>{p.userKey}</span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                p.status === 'APPROVED'
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                                  : p.status === 'REJECTED'
                                  ? 'bg-rose-950 text-rose-300 border border-rose-500/40'
                                  : 'bg-amber-950 text-amber-300 border border-amber-500/40'
                              }`}>
                                {p.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-300">
                              {p.coinsOWC.toLocaleString()} OWC · {p.creatorPercent}% ድርሻ = <strong className="text-emerald-400">{p.creatorShareETB.toLocaleString()} ETB</strong> · {p.method} ({p.accountDetail})
                            </div>
                            {p.payoutRef && (
                              <div className="text-[10px] text-emerald-400 font-mono">Transfer Ref: {p.payoutRef}</div>
                            )}
                          </div>
                          {p.status === 'PROCESSING' && (
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <input
                                type="text"
                                placeholder="Bank/Telebirr Ref (optional)"
                                value={payoutRefMap[p.txId] || ''}
                                onChange={(e) => setPayoutRefMap((prev) => ({ ...prev, [p.txId]: e.target.value }))}
                                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white font-mono w-44"
                              />
                              <button
                                type="button"
                                disabled={decidingTxId === p.txId}
                                onClick={() => handlePayoutDecision(p.txId, 'approve')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-[11px] cursor-pointer"
                              >
                                ✓ ተከፍሏል (Mark Paid)
                              </button>
                              <button
                                type="button"
                                disabled={decidingTxId === p.txId}
                                onClick={() => handlePayoutDecision(p.txId, 'reject')}
                                className="px-3 py-1.5 rounded-lg bg-rose-950 hover:bg-rose-900 disabled:opacity-50 text-rose-200 border border-rose-500/40 font-black text-[11px] cursor-pointer"
                              >
                                ↩ ውድቅና መልስ (Refund)
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'reports' && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-white">የደህንነትና ማጭበርበር ሪፖርቶች (Safety Reports)</h3>
                  {(summary.safetyReports || []).length === 0 ? (
                    <div className="p-8 rounded-2xl border border-slate-800 bg-slate-950/60 text-center text-xs text-slate-400">
                      ምንም የደህንነት ሪፖርት አልቀረበም።
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {(summary.safetyReports || []).map((r) => (
                        <div key={r.id} className="p-4 rounded-2xl bg-slate-950/80 border border-rose-500/25 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-white">{r.targetName} <span className="font-mono text-slate-400">({r.targetId})</span></span>
                            <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/30 font-mono text-[10px]">{r.reason}</span>
                          </div>
                          {r.details && <p className="text-slate-300">{r.details}</p>}
                          <p className="text-[10px] text-slate-500 font-mono">{r.id} · {r.createdAt} {r.roomId ? `· Room: ${r.roomId}` : ''}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'support' && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-white">የተጠቃሚ ድጋፍ ጥያቄዎች (Support Tickets)</h3>
                  {(summary.supportTickets || []).length === 0 ? (
                    <div className="p-8 rounded-2xl border border-slate-800 bg-slate-950/60 text-center text-xs text-slate-400">
                      ምንም የድጋፍ ጥያቄ የለም።
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {(summary.supportTickets || []).map((t) => (
                        <div key={t.id} className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-amber-300">{t.contact} {t.userName ? `(${t.userName})` : ''}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px] uppercase">{t.category}</span>
                          </div>
                          <p className="text-slate-200">{t.message}</p>
                          <p className="text-[10px] text-slate-500 font-mono">{t.id} · {t.createdAt}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'houses' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-amber-400" />
                      የ16ቱ ቤቶች የቀጥታ ተጠቃሚዎች
                    </h3>
                    <span className="text-xs text-emerald-400 font-bold">
                      ጠቅላላ መስመር ላይ፡ {summary.connectedUsers}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {HOUSE_NAMES.map((nameAm, idx) => {
                      const hNum = idx + 1;
                      const metric = summary.houseBreakdown[`h${hNum}`] || { activeUsers: 0, streamsActive: 0 };
                      return (
                        <div key={hNum} className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-2xl space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-400 font-black text-xs flex items-center justify-center">
                              {hNum}
                            </span>
                            <span className="text-[10px] bg-emerald-950 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30 font-mono">
                              ISOLATED
                            </span>
                          </div>

                          <h4 className="text-xs font-bold text-white leading-tight">
                            {nameAm}
                          </h4>

                          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-800/80 text-slate-400">
                            <span>ቀጥታ ተጠቃሚ፡ <strong className="text-white font-mono">{metric.activeUsers}</strong></span>
                            <span className="text-emerald-400 font-bold">{metric.streamsActive} ስርጭት</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'servers' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between text-slate-400 text-xs">
                      <span>WebSocket Signaling</span>
                      <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
                    </div>
                    <div className="text-xl font-black text-white">{summary.connectedUsers} ተጠቃሚዎች</div>
                    <p className="text-[11px] text-slate-400">ንቁ ክፍሎች፡ {summary.activeRooms} · የተመዘገቡ አካውንቶች፡ {summary.registeredAccounts}</p>
                  </div>

                  <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between text-slate-400 text-xs">
                      <span>LiveKit SFU, TURN & AI</span>
                      <CheckCircle2 className={`w-4 h-4 ${summary.sfuConfigured && summary.aiConfigured ? 'text-emerald-400' : 'text-amber-400'}`} />
                    </div>
                    <div className="text-sm font-black text-white">
                      LiveKit SFU: {summary.sfuConfigured ? 'ACTIVE (Primary)' : 'WebRTC / WS Fallback'}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      TURN: {summary.turnConfigured ? 'ACTIVE' : 'STUN'} · Gemini AI: {summary.aiConfigured ? 'ACTIVE' : 'Set GEMINI_API_KEY'}
                    </p>
                  </div>

                  <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between text-slate-400 text-xs">
                      <span>Founder Sovereign Reserve</span>
                      <Server className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="text-base font-black text-white">
                      {ENV_CONFIG.CBE_ACCOUNT_NUMBER ? `CBE ${ENV_CONFIG.CBE_ACCOUNT_NUMBER}` : 'Configured via P2P_CBE_ACCOUNT'}
                    </div>
                    <p className="text-[11px] text-slate-400">ባለቤት፡ ዘበነ አስፍዬ (Zebene Asfye)</p>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
