import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import crypto from 'crypto';
import zlib from 'zlib';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { AccessToken } from 'livekit-server-sdk';
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import rateLimit from 'express-rate-limit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const INSTANCE_ID = (process.env.INSTANCE_ID || '').trim() || `ow-${crypto.randomUUID()}`;
const REDIS_CHANNEL_ROOM = 'oneworld:broadcast-room';
const REDIS_CHANNEL_ALL = 'oneworld:broadcast-all';
const REDIS_CHANNEL_SIGNAL = 'oneworld:signal-peer';
const REDIS_TRANSLATION_TTL_SEC = 24 * 60 * 60;
const REDIS_TTS_TTL_SEC = 12 * 60 * 60;
const REDIS_ROOM_PEERS_TTL_SEC = 2 * 60 * 60;

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// Server-side Gemini AI Client (never exposed to browser)
const geminiClient = process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes('MY_GEMINI_API_KEY')
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// In-memory LRU caches for sub-millisecond repeated translations and synthesized TTS audio
const translationCache = new Map<string, string>();
const MAX_TRANSLATION_CACHE = 5000;
const ttsCache = new Map<string, string>();
const MAX_TTS_CACHE = 400;

// ---------------------------------------------------------------------------
// Horizontal Multi-Server Redis Pub/Sub & Distributed Cache Layer (ioredis)
// ---------------------------------------------------------------------------
const rawRedisUrl = (process.env.REDIS_URL || '').trim();
let redisPub: Redis | null = null;
let redisSub: Redis | null = null;
let redisPubReady = false;
let redisSubReady = false;
let redisReady = false;

function updateRedisReady() {
  redisReady = redisPubReady && redisSubReady;
}

function createRedisClient(role: 'pub' | 'sub'): Redis | null {
  if (!rawRedisUrl || rawRedisUrl.includes('MY_')) return null;
  const useTls = rawRedisUrl.toLowerCase().startsWith('rediss://');
  const client = new Redis(rawRedisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    connectTimeout: 6000,
    ...(useTls ? { tls: { rejectUnauthorized: false } } : {}),
    retryStrategy: (times: number) => {
      if (times > 8) return 15000;
      return Math.min(times * 500, 3000);
    }
  });
  client.on('ready', () => {
    if (role === 'pub') redisPubReady = true;
    else redisSubReady = true;
    updateRedisReady();
  });
  client.on('close', () => {
    if (role === 'pub') redisPubReady = false;
    else redisSubReady = false;
    updateRedisReady();
  });
  client.on('end', () => {
    if (role === 'pub') redisPubReady = false;
    else redisSubReady = false;
    updateRedisReady();
  });
  client.on('error', (err: any) => {
    if (role === 'pub') redisPubReady = false;
    else redisSubReady = false;
    updateRedisReady();
    console.warn(`[Redis ${role} Notice]`, err?.message || err);
  });
  return client;
}

async function initRedis(): Promise<void> {
  if (!rawRedisUrl || rawRedisUrl.includes('MY_')) {
    console.log('[Redis] REDIS_URL not set; running in single-instance mode.');
    return;
  }

  redisPub = createRedisClient('pub');
  redisSub = createRedisClient('sub');
  if (!redisPub || !redisSub) return;

  try {
    redisSub.on('message', (channel: string, rawPayload: string) => {
      try {
        const parsed = JSON.parse(rawPayload);
        if (!parsed || parsed.originInstanceId === INSTANCE_ID) {
          return;
        }
        if (channel === REDIS_CHANNEL_ROOM && parsed.roomId && parsed.message) {
          localBroadcastToRoom(String(parsed.roomId), parsed.message);
        } else if (channel === REDIS_CHANNEL_ALL && parsed.message) {
          localBroadcastAll(parsed.message);
        } else if (channel === REDIS_CHANNEL_SIGNAL && parsed.targetPeerId && parsed.message) {
          const targetWs = findSocketByUserId(
            String(parsed.targetPeerId),
            parsed.roomId ? String(parsed.roomId) : undefined
          );
          if (targetWs && targetWs.readyState === WebSocket.OPEN) {
            try {
              targetWs.send(JSON.stringify(parsed.message));
            } catch {}
          }
        }
      } catch (err: any) {
        console.warn('[Redis Sub Message Error]', err?.message || err);
      }
    });

    await Promise.all([redisPub.connect(), redisSub.connect()]);
    await redisSub.subscribe(REDIS_CHANNEL_ROOM, REDIS_CHANNEL_ALL, REDIS_CHANNEL_SIGNAL);
    redisPubReady = redisPub.status === 'ready';
    redisSubReady = redisSub.status === 'ready';
    updateRedisReady();
    console.log(
      `[Redis] Connected (TLS=${rawRedisUrl.toLowerCase().startsWith('rediss://')}) & subscribed on instance ${INSTANCE_ID}.`
    );
  } catch (err: any) {
    console.warn('[Redis Init Notice] Falling back gracefully to single-instance mode:', err?.message || err);
    redisPubReady = false;
    redisSubReady = false;
    updateRedisReady();
    try { redisPub.disconnect(); } catch {}
    try { redisSub.disconnect(); } catch {}
    redisPub = null;
    redisSub = null;
  }
}

app.use(
  express.json({
    limit: '5mb',
    verify: (req: any, _res, buf) => {
      if (req.originalUrl && String(req.originalUrl).startsWith('/api/payments/')) {
        req.rawBody = buf;
      }
    }
  })
);

// Lightweight Gzip compression for weak networks & mobile WebViews
app.use((req: Request, res: Response, next: NextFunction) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip') || req.path === '/ws') {
    return next();
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: any) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (Buffer.byteLength(jsonStr) > 1024) {
        const compressed = zlib.gzipSync(jsonStr);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.send(compressed);
      }
    } catch {
      // Fallback to uncompressed json
    }
    return originalJson(body);
  }) as any;

  next();
});

// Configurable FX rate (defaults to 120 ETB per 1 USD -> 0.12 ETB per 1 OWC)
function getEtbPerUsd(): number {
  const n = Number(process.env.EXCHANGE_RATE_ETB_PER_USD);
  return Number.isFinite(n) && n >= 10 && n <= 1000 ? n : 120;
}
function getEtbPerOwc(): number {
  return getEtbPerUsd() / 1000;
}
function getSupportEmail(): string {
  return String(process.env.SUPPORT_EMAIL || process.env.VITE_SUPPORT_EMAIL || 'support@oneworld.org').trim();
}

// Enable CORS with credentials support for Vercel frontend, Render backend, Telegram/IMO WebViews, and mobile apps
const configuredAllowedOrigins = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function isOriginAllowed(origin: string): boolean {
  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  if (configuredAllowedOrigins.includes('*') || configuredAllowedOrigins.includes(origin)) return true;
  if (configuredAllowedOrigins.length === 0) return !isProd;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    if (!isProd) {
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.endsWith('.vercel.app') ||
        host.endsWith('.onrender.com') ||
        host.endsWith('.run.app')
      ) {
        return true;
      }
    } else if (host === 'localhost' || host === '127.0.0.1') {
      return false;
    }
  } catch {}
  return false;
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Vary', 'Origin');
  } else if (!origin) {
    res.header('Access-Control-Allow-Origin', '*');
  }
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  res.header('Access-Control-Expose-Headers', 'Content-Length, Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Rate Limiting for Auth, Payments, Wallet, AI, and Translation burst protection
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication requests. Please try again later.' }
});

const paymentsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many payment requests. Please wait a moment and try again.' }
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'AI rate limit reached. Please slow down.' }
});

// Live 9-language translation remains 100% UNLIMITED (no login gate, no daily minute cap).
// Generous burst limiter only protects against automated scraping floods.
const translateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many rapid translation requests. Please pause briefly and try again.' }
});

app.use('/api/auth', authLimiter);
app.use('/api/payments', paymentsLimiter);
app.use('/api/wallet', paymentsLimiter);
app.use('/api/ai', aiLimiter);
app.use('/api/translate', translateLimiter);
app.use('/api/translate-batch', translateLimiter);
app.use('/api/tts', translateLimiter);
app.use('/api/transcribe', translateLimiter);

// ---------------------------------------------------------------------------
// PostgreSQL Persistence (Primary when DATABASE_URL is set) with JSON Fallback
// ---------------------------------------------------------------------------
const rawDatabaseUrl = (process.env.DATABASE_URL || '').trim();
let dbPool: Pool | null =
  rawDatabaseUrl && !rawDatabaseUrl.includes('MY_')
    ? new Pool({
        connectionString: rawDatabaseUrl,
        ssl: { rejectUnauthorized: false },
        max: 15,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 8000
      })
    : null;
let dbReady = false;

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

interface StoredUser {
  phoneNumber: string;
  passwordSalt: string;
  passwordHash: string;
  profile: {
    phoneNumber: string;
    fullName: string;
    gender: string;
    age: number;
    nationality: string;
    address: string;
    idNumber: string;
    roleTitle: string;
    avatarUrl: string;
    verifiedAt: string;
    isGuest?: boolean;
  };
  balanceETB?: number;
  balanceUSD?: number;
  balanceOWC?: number;
  bonusOWC?: number;
  earnedGiftOWC?: number;
  vipTier?: 'free' | 'plus' | 'vip';
  vipExpiresAt?: string | null;
  royaltyPoints?: number;
  referralCode?: string;
  referredBy?: string | null;
  referralBoundAt?: string | null;
  referralEarningsOWC?: number;
  referredUsersCount?: number;
  autoPayoutEnabled?: boolean;
  autoPayoutMethod?: 'telebirr' | 'ethiopian_bank' | 'payoneer';
  autoPayoutAccount?: string;
  creatorWithdrawals?: Array<{ id: string; coinsOWC: number; createdAt: string }>;
  createdAt: string;
}

interface StoredAuditTx {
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

interface StoredPendingP2pOrder {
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

interface StoredPendingGatewayOrder {
  orderId: string;
  provider: 'chapa' | 'stripe' | 'paypal' | 'lemonsqueezy' | 'nowpayments';
  userKey: string;
  itemType: 'coins' | 'vip' | 'deposit';
  packageId?: string;
  vipTier?: 'plus' | 'vip';
  coinsOWC: number;
  grossETB: number;
  grossUSD: number;
  status: 'PENDING' | 'SETTLED' | 'FAILED';
  createdAt: string;
}

interface StoredSession {
  token: string;
  userKey: string;
  profile: StoredUser['profile'];
  createdAt: string;
}

interface StoredSupportTicket {
  id: string;
  category: string;
  contact: string;
  userName?: string;
  message: string;
  createdAt: string;
}

interface StoredPendingPayout {
  txId: string;
  userKey: string;
  coinsOWC: number;
  grossETB: number;
  creatorShareETB: number;
  creatorPercent: number;
  method: 'telebirr' | 'ethiopian_bank' | 'payoneer';
  accountDetail: string;
  currency: string;
  status: 'PROCESSING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  decidedAt?: string;
  payoutRef?: string;
  note?: string;
}

interface StoredSafetyReport {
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

interface PersistentStore {
  users: Record<string, StoredUser>;
  sessions: Record<string, StoredSession>;
  houseMemberships: Record<string, Record<string, any>>;
  messagesByRoom: Record<string, any[]>;
  customRooms: any[];
  auditTransactions: StoredAuditTx[];
  pendingP2pOrders: Record<string, StoredPendingP2pOrder>;
  pendingGatewayOrders: Record<string, StoredPendingGatewayOrder>;
  pendingPayouts: Record<string, StoredPendingPayout>;
  userBlocks: Record<string, string[]>;
  builderReserveETB: number;
  pendingPaymentRefs: Record<string, string>;
  supportTickets: StoredSupportTicket[];
  safetyReports: StoredSafetyReport[];
}

function loadStore(): PersistentStore {
  const empty: PersistentStore = {
    users: {},
    sessions: {},
    houseMemberships: {},
    messagesByRoom: {},
    customRooms: [],
    auditTransactions: [],
    pendingP2pOrders: {},
    pendingGatewayOrders: {},
    pendingPayouts: {},
    userBlocks: {},
    builderReserveETB: 0,
    pendingPaymentRefs: {},
    supportTickets: [],
    safetyReports: []
  };
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        users: parsed.users || {},
        sessions: parsed.sessions || {},
        houseMemberships: parsed.houseMemberships || {},
        messagesByRoom: parsed.messagesByRoom || {},
        customRooms: Array.isArray(parsed.customRooms) ? parsed.customRooms : [],
        auditTransactions: Array.isArray(parsed.auditTransactions) ? parsed.auditTransactions : [],
        pendingP2pOrders: parsed.pendingP2pOrders || {},
        pendingGatewayOrders: parsed.pendingGatewayOrders || {},
        pendingPayouts: parsed.pendingPayouts || {},
        userBlocks: parsed.userBlocks || {},
        builderReserveETB: Number(parsed.builderReserveETB) || 0,
        pendingPaymentRefs: parsed.pendingPaymentRefs || {},
        supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [],
        safetyReports: Array.isArray(parsed.safetyReports) ? parsed.safetyReports : []
      };
    }
  } catch (err) {
    console.warn('[Store Load Notice] Initializing fresh store:', err);
  }
  return empty;
}

const store: PersistentStore = loadStore();
let persistTimer: NodeJS.Timeout | null = null;

function schedulePersist() {
  if (dbReady && dbPool) return;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[Store Save Notice]', err);
    }
  }, 400);
}

async function initDatabase(): Promise<void> {
  if (!dbPool) {
    console.log('[Storage] DATABASE_URL not set; using local JSON file store fallback.');
    return;
  }
  try {
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS users (
        phone_number TEXT PRIMARY KEY,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        profile_json JSONB NOT NULL,
        balance_etb DOUBLE PRECISION NOT NULL DEFAULT 0,
        balance_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
        balance_owc INTEGER NOT NULL DEFAULT 0,
        earned_gift_owc INTEGER NOT NULL DEFAULT 0,
        vip_tier TEXT NOT NULL DEFAULT 'free',
        vip_expires_at TIMESTAMPTZ,
        royalty_points INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS balance_owc INTEGER NOT NULL DEFAULT 0;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS bonus_owc INTEGER NOT NULL DEFAULT 0;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS earned_gift_owc INTEGER NOT NULL DEFAULT 0;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS vip_tier TEXT NOT NULL DEFAULT 'free';`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS vip_expires_at TIMESTAMPTZ;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by TEXT;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_bound_at TIMESTAMPTZ;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_earnings_owc INTEGER NOT NULL DEFAULT 0;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_users_count INTEGER NOT NULL DEFAULT 0;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_payout_enabled BOOLEAN NOT NULL DEFAULT FALSE;`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_payout_method TEXT NOT NULL DEFAULT 'telebirr';`);
    await dbPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_payout_account TEXT NOT NULL DEFAULT '';`);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_key TEXT NOT NULL,
        profile_json JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS house_memberships (
        house_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        record_json JSONB NOT NULL,
        PRIMARY KEY (house_id, member_id)
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS room_messages (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        message_json JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE INDEX IF NOT EXISTS idx_room_messages_room_created
      ON room_messages (room_id, created_at DESC);
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS custom_rooms (
        id TEXT PRIMARY KEY,
        room_json JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS audit_transactions (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        source TEXT NOT NULL,
        gateway TEXT NOT NULL,
        gross_etb DOUBLE PRECISION NOT NULL,
        member_share_etb DOUBLE PRECISION NOT NULL,
        bank_reserve_etb DOUBLE PRECISION NOT NULL,
        developer_share_etb DOUBLE PRECISION NOT NULL,
        status TEXT NOT NULL
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS platform_treasury (
        id TEXT PRIMARY KEY,
        builder_reserve_etb DOUBLE PRECISION NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      INSERT INTO platform_treasury (id, builder_reserve_etb)
      VALUES ('sovereign', 0)
      ON CONFLICT (id) DO NOTHING;
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS otp_verifications (
        phone_key TEXT PRIMARY KEY,
        otp_salt TEXT NOT NULL,
        otp_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        request_timestamps JSONB NOT NULL DEFAULT '[]'::jsonb,
        expires_at TIMESTAMPTZ NOT NULL,
        verified_token_hash TEXT,
        verified_expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        contact TEXT NOT NULL,
        user_name TEXT,
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS safety_reports (
        id TEXT PRIMARY KEY,
        target_id TEXT NOT NULL,
        target_name TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT,
        context TEXT,
        room_id TEXT,
        reporter_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS creator_withdrawals (
        id TEXT PRIMARY KEY,
        user_key TEXT NOT NULL,
        coins_owc INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE INDEX IF NOT EXISTS idx_creator_withdrawals_user_created
      ON creator_withdrawals (user_key, created_at DESC);
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS pending_p2p_orders (
        tx_id TEXT PRIMARY KEY,
        user_key TEXT NOT NULL,
        item_type TEXT NOT NULL,
        package_id TEXT,
        vip_tier TEXT,
        coins_owc INTEGER NOT NULL DEFAULT 0,
        gross_etb DOUBLE PRECISION NOT NULL,
        gateway TEXT NOT NULL,
        receipt_ref TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PROCESSING',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        decided_at TIMESTAMPTZ,
        note TEXT
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS pending_gateway_orders (
        order_id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        user_key TEXT NOT NULL,
        item_type TEXT NOT NULL,
        package_id TEXT,
        vip_tier TEXT,
        coins_owc INTEGER NOT NULL DEFAULT 0,
        gross_etb DOUBLE PRECISION NOT NULL,
        gross_usd DOUBLE PRECISION NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS pending_payouts (
        tx_id TEXT PRIMARY KEY,
        user_key TEXT NOT NULL,
        coins_owc INTEGER NOT NULL,
        gross_etb DOUBLE PRECISION NOT NULL,
        creator_share_etb DOUBLE PRECISION NOT NULL,
        creator_percent INTEGER NOT NULL DEFAULT 70,
        method TEXT NOT NULL,
        account_detail TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'ETB',
        status TEXT NOT NULL DEFAULT 'PROCESSING',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        decided_at TIMESTAMPTZ,
        payout_ref TEXT,
        note TEXT
      );
    `);
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS user_blocks (
        blocker_key TEXT NOT NULL,
        blocked_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (blocker_key, blocked_id)
      );
    `);
    dbReady = true;
    console.log('[PostgreSQL] Connected with SSL and ensured all application tables exist.');
  } catch (err: any) {
    console.error('[PostgreSQL Init Error] Falling back to JSON store:', err?.message || err);
    dbReady = false;
    dbPool = null;
  }
}

interface CreatorTierInfo {
  id: 'standard' | 'plus_silver' | 'vip_gold';
  labelEn: string;
  labelAm: string;
  creatorPercent: number;
  platformPercent: number;
  nextTierLabelEn?: string;
  nextTierLabelAm?: string;
  nextTierTargetOWC?: number;
}

interface WalletState {
  balanceETB: number;
  balanceUSD: number;
  balanceOWC: number;
  bonusOWC: number;
  earnedGiftOWC: number;
  vipTier: 'free' | 'plus' | 'vip';
  vipExpiresAt: string | null;
  royaltyPoints: number;
  builderReserveETB: number;
  creatorTier: CreatorTierInfo;
  referral: {
    referralCode: string;
    referredBy: string | null;
    referralBoundAt: string | null;
    referralEarningsOWC: number;
    referredUsersCount: number;
  };
  autoPayout: {
    enabled: boolean;
    method: 'telebirr' | 'ethiopian_bank' | 'payoneer';
    accountDetail: string;
    nextFridayISO: string;
  };
}

function makeReferralCode(userKey: string, idNumber?: string): string {
  const seed = String(idNumber || userKey || 'ow').trim();
  const digest = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 6).toUpperCase();
  return `OW-${digest}`;
}

function getCreatorTierInfo(vipTier: 'free' | 'plus' | 'vip', earnedGiftOWC: number): CreatorTierInfo {
  if (vipTier === 'vip' || earnedGiftOWC >= 200000) {
    return {
      id: 'vip_gold',
      labelEn: 'VIP Gold Creator (80/20)',
      labelAm: 'የወርቅ VIP ፈጣሪ (80/20)',
      creatorPercent: 80,
      platformPercent: 20
    };
  }
  if (vipTier === 'plus' || earnedGiftOWC >= 50000) {
    return {
      id: 'plus_silver',
      labelEn: 'Silver / Plus Creator (75/25)',
      labelAm: 'የብር / Plus ፈጣሪ (75/25)',
      creatorPercent: 75,
      platformPercent: 25,
      nextTierLabelEn: 'VIP Gold (80%)',
      nextTierLabelAm: 'ወርቅ VIP (80%)',
      nextTierTargetOWC: 200000
    };
  }
  return {
    id: 'standard',
    labelEn: 'Standard Creator (70/30)',
    labelAm: 'መደበኛ ፈጣሪ (70/30)',
    creatorPercent: 70,
    platformPercent: 30,
    nextTierLabelEn: 'Silver / Plus (75%)',
    nextTierLabelAm: 'ብር / Plus (75%)',
    nextTierTargetOWC: 50000
  };
}

function getNextFridayISO(): string {
  const d = new Date();
  const day = d.getUTCDay();
  const diff = (5 - day + 7) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().split('T')[0];
}

async function repoGetUser(accountKey: string, rawLowerKey?: string): Promise<{ key: string; user: StoredUser } | null> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT phone_number, password_salt, password_hash, profile_json, balance_etb, balance_usd, balance_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, referral_code, referred_by, referral_bound_at, referral_earnings_owc, referred_users_count, auto_payout_enabled, auto_payout_method, auto_payout_account, created_at
       FROM users
       WHERE phone_number = $1 OR ($2::text IS NOT NULL AND phone_number = $2)
       LIMIT 1`,
      [accountKey, rawLowerKey || null]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      key: row.phone_number,
      user: {
        phoneNumber: row.profile_json?.phoneNumber || row.phone_number,
        passwordSalt: row.password_salt,
        passwordHash: row.password_hash,
        profile: row.profile_json,
        balanceETB: Number(row.balance_etb) || 0,
        balanceUSD: Number(row.balance_usd) || 0,
        balanceOWC: Number(row.balance_owc) || 0,
        earnedGiftOWC: Number(row.earned_gift_owc) || 0,
        vipTier: (row.vip_tier as 'free' | 'plus' | 'vip') || 'free',
        vipExpiresAt: row.vip_expires_at ? new Date(row.vip_expires_at).toISOString() : null,
        royaltyPoints: Number(row.royalty_points) || 0,
        referralCode: row.referral_code || makeReferralCode(row.phone_number, row.profile_json?.idNumber),
        referredBy: row.referred_by || null,
        referralBoundAt: row.referral_bound_at ? new Date(row.referral_bound_at).toISOString() : null,
        referralEarningsOWC: Number(row.referral_earnings_owc) || 0,
        referredUsersCount: Number(row.referred_users_count) || 0,
        autoPayoutEnabled: Boolean(row.auto_payout_enabled),
        autoPayoutMethod: (row.auto_payout_method as any) || 'telebirr',
        autoPayoutAccount: row.auto_payout_account || '',
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at)
      }
    };
  }
  const direct = store.users[accountKey] || (rawLowerKey ? store.users[rawLowerKey] : undefined);
  if (!direct) return null;
  const resolvedKey = store.users[accountKey] ? accountKey : (rawLowerKey as string);
  if (!direct.referralCode) {
    direct.referralCode = makeReferralCode(resolvedKey, direct.profile?.idNumber);
  }
  return { key: resolvedKey, user: direct };
}

async function repoResolveUserIdentifier(identifier: string): Promise<{ key: string; user: StoredUser } | null> {
  const clean = String(identifier || '').trim();
  if (!clean) return null;
  const upper = clean.toUpperCase();
  const normalizedPhone = clean.replace(/[\s\-()]/g, '').toLowerCase();

  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT phone_number, password_salt, password_hash, profile_json, balance_etb, balance_usd, balance_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, referral_code, referred_by, referral_bound_at, referral_earnings_owc, referred_users_count, auto_payout_enabled, auto_payout_method, auto_payout_account, created_at
       FROM users
       WHERE UPPER(COALESCE(referral_code, '')) = $1
          OR UPPER(COALESCE(profile_json->>'idNumber', '')) = $1
          OR phone_number = $2
       LIMIT 1`,
      [upper, normalizedPhone]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      key: row.phone_number,
      user: {
        phoneNumber: row.profile_json?.phoneNumber || row.phone_number,
        passwordSalt: row.password_salt,
        passwordHash: row.password_hash,
        profile: row.profile_json,
        balanceETB: Number(row.balance_etb) || 0,
        balanceUSD: Number(row.balance_usd) || 0,
        balanceOWC: Number(row.balance_owc) || 0,
        earnedGiftOWC: Number(row.earned_gift_owc) || 0,
        vipTier: (row.vip_tier as 'free' | 'plus' | 'vip') || 'free',
        vipExpiresAt: row.vip_expires_at ? new Date(row.vip_expires_at).toISOString() : null,
        royaltyPoints: Number(row.royalty_points) || 0,
        referralCode: row.referral_code || makeReferralCode(row.phone_number, row.profile_json?.idNumber),
        referredBy: row.referred_by || null,
        referralBoundAt: row.referral_bound_at ? new Date(row.referral_bound_at).toISOString() : null,
        referralEarningsOWC: Number(row.referral_earnings_owc) || 0,
        referredUsersCount: Number(row.referred_users_count) || 0,
        autoPayoutEnabled: Boolean(row.auto_payout_enabled),
        autoPayoutMethod: (row.auto_payout_method as any) || 'telebirr',
        autoPayoutAccount: row.auto_payout_account || '',
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at)
      }
    };
  }

  for (const [k, u] of Object.entries(store.users)) {
    const code = (u.referralCode || makeReferralCode(k, u.profile?.idNumber)).toUpperCase();
    const idNum = String(u.profile?.idNumber || '').toUpperCase();
    if (code === upper || idNum === upper || k.toLowerCase() === normalizedPhone) {
      if (!u.referralCode) u.referralCode = code;
      return { key: k, user: u };
    }
  }
  return null;
}

async function repoFindUserByIdNumber(idNumber: string): Promise<{ key: string; user: StoredUser } | null> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT phone_number, password_salt, password_hash, profile_json, balance_etb, balance_usd, balance_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, created_at
       FROM users
       WHERE profile_json->>'idNumber' = $1
       LIMIT 1`,
      [idNumber]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      key: row.phone_number,
      user: {
        phoneNumber: row.profile_json?.phoneNumber || row.phone_number,
        passwordSalt: row.password_salt,
        passwordHash: row.password_hash,
        profile: row.profile_json,
        balanceETB: Number(row.balance_etb) || 0,
        balanceUSD: Number(row.balance_usd) || 0,
        balanceOWC: Number(row.balance_owc) || 0,
        earnedGiftOWC: Number(row.earned_gift_owc) || 0,
        vipTier: (row.vip_tier as 'free' | 'plus' | 'vip') || 'free',
        vipExpiresAt: row.vip_expires_at ? new Date(row.vip_expires_at).toISOString() : null,
        royaltyPoints: Number(row.royalty_points) || 0,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at)
      }
    };
  }
  for (const [k, u] of Object.entries(store.users)) {
    if (u?.profile?.idNumber === idNumber) {
      return { key: k, user: u };
    }
  }
  return null;
}

async function repoCreateUser(accountKey: string, user: StoredUser): Promise<void> {
  const refCode = user.referralCode || makeReferralCode(accountKey, user.profile?.idNumber);
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO users (phone_number, password_salt, password_hash, profile_json, balance_etb, balance_usd, balance_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, referral_code, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (phone_number) DO UPDATE SET
         password_salt = EXCLUDED.password_salt,
         password_hash = EXCLUDED.password_hash,
         profile_json = EXCLUDED.profile_json`,
      [
        accountKey,
        user.passwordSalt,
        user.passwordHash,
        JSON.stringify(user.profile),
        Number(user.balanceETB) || 0,
        Number(user.balanceUSD) || 0,
        Math.round(Number(user.balanceOWC) || 0),
        Math.round(Number(user.earnedGiftOWC) || 0),
        user.vipTier || 'free',
        user.vipExpiresAt || null,
        Math.round(Number(user.royaltyPoints) || 0),
        refCode,
        user.createdAt
      ]
    );
    return;
  }
  store.users[accountKey] = {
    ...user,
    balanceETB: Number(user.balanceETB) || 0,
    balanceUSD: Number(user.balanceUSD) || 0,
    balanceOWC: Math.round(Number(user.balanceOWC) || 0),
    earnedGiftOWC: Math.round(Number(user.earnedGiftOWC) || 0),
    vipTier: user.vipTier || 'free',
    vipExpiresAt: user.vipExpiresAt || null,
    royaltyPoints: Math.round(Number(user.royaltyPoints) || 0),
    referralCode: refCode,
    referredBy: user.referredBy || null,
    referralBoundAt: user.referralBoundAt || null,
    referralEarningsOWC: Number(user.referralEarningsOWC) || 0,
    referredUsersCount: Number(user.referredUsersCount) || 0,
    autoPayoutEnabled: Boolean(user.autoPayoutEnabled),
    autoPayoutMethod: user.autoPayoutMethod || 'telebirr',
    autoPayoutAccount: user.autoPayoutAccount || ''
  };
  schedulePersist();
}

async function repoUpdateUserProfile(oldKey: string | null, newKey: string, updated: StoredUser): Promise<void> {
  if (dbReady && dbPool) {
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      let balanceETB = Number(updated.balanceETB) || 0;
      let balanceUSD = Number(updated.balanceUSD) || 0;
      let balanceOWC = Math.round(Number(updated.balanceOWC) || 0);
      let earnedGiftOWC = Math.round(Number(updated.earnedGiftOWC) || 0);
      let vipTier = updated.vipTier || 'free';
      let vipExpiresAt = updated.vipExpiresAt || null;
      let royaltyPoints = Math.round(Number(updated.royaltyPoints) || 0);
      let referralCode = updated.referralCode || makeReferralCode(newKey, updated.profile?.idNumber);
      let referredBy = updated.referredBy || null;
      let referralBoundAt = updated.referralBoundAt || null;
      let referralEarningsOWC = Math.round(Number(updated.referralEarningsOWC) || 0);
      let referredUsersCount = Math.round(Number(updated.referredUsersCount) || 0);
      let autoPayoutEnabled = Boolean(updated.autoPayoutEnabled);
      let autoPayoutMethod = updated.autoPayoutMethod || 'telebirr';
      let autoPayoutAccount = updated.autoPayoutAccount || '';
      if (oldKey && oldKey !== newKey) {
        const prevRes = await client.query(
          `SELECT balance_etb, balance_usd, balance_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, referral_code, referred_by, referral_bound_at, referral_earnings_owc, referred_users_count, auto_payout_enabled, auto_payout_method, auto_payout_account FROM users WHERE phone_number = $1 FOR UPDATE`,
          [oldKey]
        );
        if (prevRes.rows.length > 0) {
          balanceETB = Number(prevRes.rows[0].balance_etb) || 0;
          balanceUSD = Number(prevRes.rows[0].balance_usd) || 0;
          balanceOWC = Number(prevRes.rows[0].balance_owc) || 0;
          earnedGiftOWC = Number(prevRes.rows[0].earned_gift_owc) || 0;
          vipTier = (prevRes.rows[0].vip_tier as any) || 'free';
          vipExpiresAt = prevRes.rows[0].vip_expires_at ? new Date(prevRes.rows[0].vip_expires_at).toISOString() : null;
          royaltyPoints = Number(prevRes.rows[0].royalty_points) || 0;
          referralCode = prevRes.rows[0].referral_code || referralCode;
          referredBy = prevRes.rows[0].referred_by || null;
          referralBoundAt = prevRes.rows[0].referral_bound_at ? new Date(prevRes.rows[0].referral_bound_at).toISOString() : null;
          referralEarningsOWC = Number(prevRes.rows[0].referral_earnings_owc) || 0;
          referredUsersCount = Number(prevRes.rows[0].referred_users_count) || 0;
          autoPayoutEnabled = Boolean(prevRes.rows[0].auto_payout_enabled);
          autoPayoutMethod = (prevRes.rows[0].auto_payout_method as any) || 'telebirr';
          autoPayoutAccount = prevRes.rows[0].auto_payout_account || '';
        }
        await client.query(`DELETE FROM users WHERE phone_number = $1`, [oldKey]);
        await client.query(
          `UPDATE sessions SET user_key = $1, profile_json = $2::jsonb WHERE user_key = $3`,
          [newKey, JSON.stringify(updated.profile), oldKey]
        );
      }
      await client.query(
        `INSERT INTO users (phone_number, password_salt, password_hash, profile_json, balance_etb, balance_usd, balance_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, referral_code, referred_by, referral_bound_at, referral_earnings_owc, referred_users_count, auto_payout_enabled, auto_payout_method, auto_payout_account, created_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
         ON CONFLICT (phone_number) DO UPDATE SET
           password_salt = EXCLUDED.password_salt,
           password_hash = EXCLUDED.password_hash,
           profile_json = EXCLUDED.profile_json`,
        [
          newKey,
          updated.passwordSalt,
          updated.passwordHash,
          JSON.stringify(updated.profile),
          balanceETB,
          balanceUSD,
          balanceOWC,
          earnedGiftOWC,
          vipTier,
          vipExpiresAt,
          royaltyPoints,
          referralCode,
          referredBy,
          referralBoundAt,
          referralEarningsOWC,
          referredUsersCount,
          autoPayoutEnabled,
          autoPayoutMethod,
          autoPayoutAccount,
          updated.createdAt
        ]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    return;
  }

  let balanceETB = Number(updated.balanceETB) || 0;
  let balanceUSD = Number(updated.balanceUSD) || 0;
  let balanceOWC = Math.round(Number(updated.balanceOWC) || 0);
  let earnedGiftOWC = Math.round(Number(updated.earnedGiftOWC) || 0);
  let vipTier = updated.vipTier || 'free';
  let vipExpiresAt = updated.vipExpiresAt || null;
  let royaltyPoints = Math.round(Number(updated.royaltyPoints) || 0);
  let referralCode = updated.referralCode || makeReferralCode(newKey, updated.profile?.idNumber);
  let referredBy = updated.referredBy || null;
  let referralBoundAt = updated.referralBoundAt || null;
  let referralEarningsOWC = Math.round(Number(updated.referralEarningsOWC) || 0);
  let referredUsersCount = Math.round(Number(updated.referredUsersCount) || 0);
  let autoPayoutEnabled = Boolean(updated.autoPayoutEnabled);
  let autoPayoutMethod = updated.autoPayoutMethod || 'telebirr';
  let autoPayoutAccount = updated.autoPayoutAccount || '';
  if (oldKey && store.users[oldKey]) {
    balanceETB = Number(store.users[oldKey].balanceETB) || balanceETB;
    balanceUSD = Number(store.users[oldKey].balanceUSD) || balanceUSD;
    balanceOWC = Number(store.users[oldKey].balanceOWC) || balanceOWC;
    earnedGiftOWC = Number(store.users[oldKey].earnedGiftOWC) || earnedGiftOWC;
    vipTier = store.users[oldKey].vipTier || vipTier;
    vipExpiresAt = store.users[oldKey].vipExpiresAt || vipExpiresAt;
    royaltyPoints = Number(store.users[oldKey].royaltyPoints) || royaltyPoints;
    referralCode = store.users[oldKey].referralCode || referralCode;
    referredBy = store.users[oldKey].referredBy ?? referredBy;
    referralBoundAt = store.users[oldKey].referralBoundAt ?? referralBoundAt;
    referralEarningsOWC = Number(store.users[oldKey].referralEarningsOWC) || referralEarningsOWC;
    referredUsersCount = Number(store.users[oldKey].referredUsersCount) || referredUsersCount;
    autoPayoutEnabled = Boolean(store.users[oldKey].autoPayoutEnabled);
    autoPayoutMethod = store.users[oldKey].autoPayoutMethod || autoPayoutMethod;
    autoPayoutAccount = store.users[oldKey].autoPayoutAccount || autoPayoutAccount;
    if (oldKey !== newKey) {
      delete store.users[oldKey];
      for (const s of Object.values(store.sessions)) {
        if (s.userKey === oldKey) {
          s.userKey = newKey;
          s.profile = updated.profile;
        }
      }
    }
  }
  store.users[newKey] = {
    ...updated,
    balanceETB,
    balanceUSD,
    balanceOWC,
    earnedGiftOWC,
    vipTier,
    vipExpiresAt,
    royaltyPoints,
    referralCode,
    referredBy,
    referralBoundAt,
    referralEarningsOWC,
    referredUsersCount,
    autoPayoutEnabled,
    autoPayoutMethod,
    autoPayoutAccount
  };
  schedulePersist();
}

async function repoCountUsers(): Promise<number> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(`SELECT COUNT(*)::int AS cnt FROM users`);
    return Number(res.rows[0]?.cnt) || 0;
  }
  return Object.keys(store.users).length;
}

async function repoGetSession(token: string): Promise<{ token: string; userKey: string; profile: StoredUser['profile'] } | null> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT s.token, s.user_key, s.profile_json, u.profile_json AS latest_profile
       FROM sessions s
       LEFT JOIN users u ON u.phone_number = s.user_key
       WHERE s.token = $1
       LIMIT 1`,
      [token]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      token: row.token,
      userKey: row.user_key,
      profile: row.latest_profile || row.profile_json
    };
  }
  const sess = store.sessions[token];
  if (!sess) return null;
  const latestUser = store.users[sess.userKey]?.profile || sess.profile;
  return { token: sess.token, userKey: sess.userKey, profile: latestUser };
}

async function repoDeleteSession(token: string): Promise<void> {
  if (dbReady && dbPool) {
    await dbPool.query(`DELETE FROM sessions WHERE token = $1`, [token]);
    return;
  }
  if (store.sessions[token]) {
    delete store.sessions[token];
    schedulePersist();
  }
}

async function repoGetRooms(): Promise<any[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(`SELECT room_json FROM custom_rooms ORDER BY created_at DESC LIMIT 100`);
    return res.rows.map((r) => r.room_json);
  }
  return store.customRooms;
}

async function repoUpsertRoom(room: any): Promise<void> {
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO custom_rooms (id, room_json) VALUES ($1, $2::jsonb)
       ON CONFLICT (id) DO UPDATE SET room_json = EXCLUDED.room_json`,
      [String(room.id), JSON.stringify(room)]
    );
    return;
  }
  store.customRooms = [room, ...store.customRooms.filter((r) => r.id !== room.id)];
  schedulePersist();
}

async function repoGetRoomMessages(roomId: string, limit = 100): Promise<any[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT message_json FROM (
         SELECT message_json, created_at FROM room_messages WHERE room_id = $1 ORDER BY created_at DESC LIMIT $2
       ) sub ORDER BY created_at ASC`,
      [roomId, limit]
    );
    return res.rows.map((r) => r.message_json);
  }
  return (store.messagesByRoom[roomId] || []).slice(-limit);
}

async function repoSaveRoomMessage(roomId: string, message: any): Promise<void> {
  if (!store.messagesByRoom[roomId]) {
    store.messagesByRoom[roomId] = [];
  }
  if (!store.messagesByRoom[roomId].some((m) => m.id === message.id)) {
    store.messagesByRoom[roomId].push(message);
    if (store.messagesByRoom[roomId].length > 200) {
      store.messagesByRoom[roomId] = store.messagesByRoom[roomId].slice(-200);
    }
  }
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO room_messages (id, room_id, message_json) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [String(message.id), roomId, JSON.stringify(message)]
    );
    return;
  }
  schedulePersist();
}

async function repoUpdateMessageTranslations(roomId: string, messageId: string, translations: Record<string, string>): Promise<void> {
  const list = store.messagesByRoom[roomId];
  if (list) {
    const target = list.find((m) => m.id === messageId);
    if (target) {
      target.translations = { ...(target.translations || {}), ...translations };
    }
  }
  if (dbReady && dbPool) {
    await dbPool.query(
      `UPDATE room_messages
       SET message_json = jsonb_set(message_json, '{translations}', COALESCE(message_json->'translations', '{}'::jsonb) || $1::jsonb, true)
       WHERE id = $2 AND room_id = $3`,
      [JSON.stringify(translations), messageId, roomId]
    );
    return;
  }
  schedulePersist();
}

async function repoGetHouseMembers(houseId: string): Promise<any[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(`SELECT record_json FROM house_memberships WHERE house_id = $1`, [houseId]);
    return res.rows.map((r) => r.record_json);
  }
  return Object.values(store.houseMemberships[houseId] || {});
}

async function repoUpsertHouseMember(houseId: string, memberId: string, record: any): Promise<void> {
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO house_memberships (house_id, member_id, record_json)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (house_id, member_id) DO UPDATE SET record_json = EXCLUDED.record_json`,
      [houseId, memberId, JSON.stringify(record)]
    );
    return;
  }
  if (!store.houseMemberships[houseId]) store.houseMemberships[houseId] = {};
  store.houseMemberships[houseId][memberId] = record;
  schedulePersist();
}

async function repoGetAuditTransactions(limit = 100): Promise<StoredAuditTx[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT id, timestamp, source, gateway,
              gross_etb AS "grossETB",
              member_share_etb AS "memberShareETB",
              bank_reserve_etb AS "bankReserveETB",
              developer_share_etb AS "developerShareETB",
              status
       FROM audit_transactions
       ORDER BY timestamp DESC
       LIMIT $1`,
      [limit]
    );
    return res.rows as StoredAuditTx[];
  }
  return store.auditTransactions.slice(0, limit);
}

async function repoInsertAuditTransaction(tx: StoredAuditTx): Promise<boolean> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `INSERT INTO audit_transactions (id, timestamp, source, gateway, gross_etb, member_share_etb, bank_reserve_etb, developer_share_etb, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [
        tx.id,
        tx.timestamp,
        tx.source,
        tx.gateway,
        tx.grossETB,
        tx.memberShareETB,
        tx.bankReserveETB,
        tx.developerShareETB,
        tx.status
      ]
    );
    return res.rows.length > 0;
  }
  if (store.auditTransactions.some((existing) => existing.id === tx.id)) {
    return false;
  }
  store.auditTransactions = [tx, ...store.auditTransactions].slice(0, 200);
  schedulePersist();
  return true;
}

async function repoSavePendingP2pOrder(order: StoredPendingP2pOrder): Promise<void> {
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO pending_p2p_orders (tx_id, user_key, item_type, package_id, vip_tier, coins_owc, gross_etb, gateway, receipt_ref, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (tx_id) DO NOTHING`,
      [
        order.txId,
        order.userKey,
        order.itemType,
        order.packageId || null,
        order.vipTier || null,
        order.coinsOWC,
        order.grossETB,
        order.gateway,
        order.receiptRef,
        order.status,
        order.createdAt
      ]
    );
    return;
  }
  store.pendingP2pOrders[order.txId] = order;
  schedulePersist();
}

async function repoGetPendingP2pOrders(): Promise<StoredPendingP2pOrder[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT tx_id AS "txId", user_key AS "userKey", item_type AS "itemType",
              package_id AS "packageId", vip_tier AS "vipTier", coins_owc AS "coinsOWC",
              gross_etb AS "grossETB", gateway, receipt_ref AS "receiptRef",
              status, created_at AS "createdAt", decided_at AS "decidedAt", note
       FROM pending_p2p_orders
       ORDER BY created_at DESC
       LIMIT 100`
    );
    return res.rows.map((r) => ({
      ...r,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
      decidedAt: r.decidedAt ? new Date(r.decidedAt).toISOString() : undefined
    })) as StoredPendingP2pOrder[];
  }
  return Object.values(store.pendingP2pOrders)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 100);
}

async function repoSavePendingPayout(payout: StoredPendingPayout): Promise<void> {
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO pending_payouts (tx_id, user_key, coins_owc, gross_etb, creator_share_etb, creator_percent, method, account_detail, currency, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (tx_id) DO NOTHING`,
      [
        payout.txId,
        payout.userKey,
        payout.coinsOWC,
        payout.grossETB,
        payout.creatorShareETB,
        payout.creatorPercent,
        payout.method,
        payout.accountDetail,
        payout.currency,
        payout.status,
        payout.createdAt
      ]
    );
    return;
  }
  store.pendingPayouts[payout.txId] = payout;
  schedulePersist();
}

async function repoGetPendingPayouts(): Promise<StoredPendingPayout[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT tx_id AS "txId", user_key AS "userKey", coins_owc AS "coinsOWC",
              gross_etb AS "grossETB", creator_share_etb AS "creatorShareETB",
              creator_percent AS "creatorPercent", method, account_detail AS "accountDetail",
              currency, status, created_at AS "createdAt", decided_at AS "decidedAt",
              payout_ref AS "payoutRef", note
       FROM pending_payouts
       ORDER BY created_at DESC
       LIMIT 100`
    );
    return res.rows.map((r) => ({
      ...r,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
      decidedAt: r.decidedAt ? new Date(r.decidedAt).toISOString() : undefined
    })) as StoredPendingPayout[];
  }
  return Object.values(store.pendingPayouts)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 100);
}

async function repoProcessPayoutDecision(
  txId: string,
  decision: 'approve' | 'reject',
  payoutRef?: string,
  note?: string
): Promise<{ ok: true; payout: StoredPendingPayout } | { ok: false; status: number; error: string }> {
  const cleanRef = payoutRef ? String(payoutRef).trim().slice(0, 80) : undefined;
  const cleanNote = note ? String(note).trim().slice(0, 200) : undefined;
  const decidedAt = new Date().toISOString();

  if (dbReady && dbPool) {
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      const pRes = await client.query(
        `SELECT tx_id AS "txId", user_key AS "userKey", coins_owc AS "coinsOWC",
                gross_etb AS "grossETB", creator_share_etb AS "creatorShareETB",
                creator_percent AS "creatorPercent", method, account_detail AS "accountDetail",
                currency, status, created_at AS "createdAt"
         FROM pending_payouts WHERE tx_id = $1 FOR UPDATE`,
        [txId]
      );
      if (pRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return { ok: false, status: 404, error: 'Payout request not found.' };
      }
      const p = pRes.rows[0] as StoredPendingPayout;
      if (p.status !== 'PROCESSING') {
        await client.query('ROLLBACK');
        return { ok: false, status: 409, error: 'Payout request has already been processed.' };
      }
      const nextStatus = decision === 'approve' ? 'APPROVED' : 'REJECTED';
      await client.query(
        `UPDATE pending_payouts SET status = $1, decided_at = $2, payout_ref = $3, note = $4 WHERE tx_id = $5`,
        [nextStatus, decidedAt, cleanRef || null, cleanNote || null, txId]
      );
      await client.query(
        `UPDATE audit_transactions SET status = $1 WHERE id = $2`,
        [decision === 'approve' ? 'SETTLED' : 'REJECTED', txId]
      );
      if (decision === 'reject') {
        await client.query(
          `UPDATE users SET earned_gift_owc = earned_gift_owc + $1 WHERE phone_number = $2`,
          [p.coinsOWC, p.userKey]
        );
        await client.query(`DELETE FROM creator_withdrawals WHERE id = $1`, [txId]);
      }
      await client.query('COMMIT');
      return {
        ok: true,
        payout: { ...p, status: nextStatus, decidedAt, payoutRef: cleanRef, note: cleanNote }
      };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const p = store.pendingPayouts[txId];
  if (!p) return { ok: false, status: 404, error: 'Payout request not found.' };
  if (p.status !== 'PROCESSING') {
    return { ok: false, status: 409, error: 'Payout request has already been processed.' };
  }
  p.status = decision === 'approve' ? 'APPROVED' : 'REJECTED';
  p.decidedAt = decidedAt;
  if (cleanRef) p.payoutRef = cleanRef;
  if (cleanNote) p.note = cleanNote;
  const tx = store.auditTransactions.find((t) => t.id === txId);
  if (tx) tx.status = decision === 'approve' ? 'SETTLED' : 'REJECTED';
  if (decision === 'reject') {
    const u = store.users[p.userKey];
    if (u) {
      u.earnedGiftOWC = (Number(u.earnedGiftOWC) || 0) + p.coinsOWC;
      u.creatorWithdrawals = (u.creatorWithdrawals || []).filter((w) => w.id !== txId);
    }
  }
  schedulePersist();
  return { ok: true, payout: p };
}

async function repoGetSafetyReports(limit = 100): Promise<StoredSafetyReport[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT id, target_id AS "targetId", target_name AS "targetName", reason, details, context, room_id AS "roomId", reporter_id AS "reporterId", created_at AS "createdAt"
       FROM safety_reports ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((r) => ({
      ...r,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()
    })) as StoredSafetyReport[];
  }
  return store.safetyReports.slice(0, limit);
}

async function repoGetSupportTickets(limit = 100): Promise<StoredSupportTicket[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT id, category, contact, user_name AS "userName", message, created_at AS "createdAt"
       FROM support_tickets ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((r) => ({
      ...r,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()
    })) as StoredSupportTicket[];
  }
  return store.supportTickets.slice(0, limit);
}

async function repoGetUserBlocks(userKey: string): Promise<string[]> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(`SELECT blocked_id FROM user_blocks WHERE blocker_key = $1 ORDER BY created_at DESC`, [userKey]);
    return res.rows.map((r) => String(r.blocked_id));
  }
  return store.userBlocks[userKey] ? [...store.userBlocks[userKey]] : [];
}

async function repoAddUserBlock(userKey: string, blockedId: string): Promise<string[]> {
  const clean = String(blockedId || '').trim().slice(0, 120);
  if (!clean) return repoGetUserBlocks(userKey);
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO user_blocks (blocker_key, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [userKey, clean]
    );
    return repoGetUserBlocks(userKey);
  }
  const cur = new Set(store.userBlocks[userKey] || []);
  cur.add(clean);
  store.userBlocks[userKey] = Array.from(cur).slice(0, 200);
  schedulePersist();
  return [...store.userBlocks[userKey]];
}

async function repoRemoveUserBlock(userKey: string, blockedId: string): Promise<string[]> {
  const clean = String(blockedId || '').trim().slice(0, 120);
  if (dbReady && dbPool) {
    await dbPool.query(`DELETE FROM user_blocks WHERE blocker_key = $1 AND blocked_id = $2`, [userKey, clean]);
    return repoGetUserBlocks(userKey);
  }
  store.userBlocks[userKey] = (store.userBlocks[userKey] || []).filter((id) => id !== clean);
  schedulePersist();
  return [...store.userBlocks[userKey]];
}

async function repoDeleteUserAccount(userKey: string): Promise<boolean> {
  if (dbReady && dbPool) {
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`DELETE FROM sessions WHERE user_key = $1`, [userKey]);
      await client.query(`DELETE FROM user_blocks WHERE blocker_key = $1`, [userKey]);
      const del = await client.query(`DELETE FROM users WHERE phone_number = $1`, [userKey]);
      await client.query('COMMIT');
      return (del.rowCount || 0) > 0;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  const existed = Boolean(store.users[userKey]);
  delete store.users[userKey];
  delete store.userBlocks[userKey];
  for (const [tok, sess] of Object.entries(store.sessions)) {
    if (sess.userKey === userKey) delete store.sessions[tok];
  }
  schedulePersist();
  return existed;
}

async function repoSavePendingGatewayOrder(order: StoredPendingGatewayOrder): Promise<void> {
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO pending_gateway_orders (order_id, provider, user_key, item_type, package_id, vip_tier, coins_owc, gross_etb, gross_usd, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (order_id) DO NOTHING`,
      [
        order.orderId,
        order.provider,
        order.userKey,
        order.itemType,
        order.packageId || null,
        order.vipTier || null,
        order.coinsOWC,
        order.grossETB,
        order.grossUSD,
        order.status,
        order.createdAt
      ]
    );
    return;
  }
  store.pendingGatewayOrders[order.orderId] = order;
  schedulePersist();
}

async function repoGetPendingGatewayOrder(orderId: string): Promise<StoredPendingGatewayOrder | null> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT order_id AS "orderId", provider, user_key AS "userKey", item_type AS "itemType",
              package_id AS "packageId", vip_tier AS "vipTier", coins_owc AS "coinsOWC",
              gross_etb AS "grossETB", gross_usd AS "grossUSD", status, created_at AS "createdAt"
       FROM pending_gateway_orders WHERE order_id = $1 LIMIT 1`,
      [orderId]
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      ...r,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()
    } as StoredPendingGatewayOrder;
  }
  return store.pendingGatewayOrders[orderId] || null;
}

async function repoMarkGatewayOrderSettled(orderId: string): Promise<boolean> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `UPDATE pending_gateway_orders SET status = 'SETTLED' WHERE order_id = $1 AND status = 'PENDING' RETURNING order_id`,
      [orderId]
    );
    return res.rows.length > 0;
  }
  const existing = store.pendingGatewayOrders[orderId];
  if (!existing || existing.status !== 'PENDING') return false;
  existing.status = 'SETTLED';
  schedulePersist();
  return true;
}

async function repoGetWallet(userKey: string): Promise<WalletState> {
  const etbPerOwc = getEtbPerOwc();
  if (dbReady && dbPool) {
    const [uRes, tRes] = await Promise.all([
      dbPool.query(
        `SELECT profile_json, balance_etb, balance_usd, balance_owc, bonus_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, referral_code, referred_by, referral_bound_at, referral_earnings_owc, referred_users_count, auto_payout_enabled, auto_payout_method, auto_payout_account FROM users WHERE phone_number = $1 LIMIT 1`,
        [userKey]
      ),
      dbPool.query(`SELECT builder_reserve_etb FROM platform_treasury WHERE id = 'sovereign' LIMIT 1`)
    ]);
    const uRow = uRes.rows[0] || {};
    const tRow = tRes.rows[0] || {};
    const balanceETB = Number(uRow.balance_etb) || 0;
    const balanceOWC =
      typeof uRow.balance_owc === 'number' && (uRow.balance_owc > 0 || balanceETB === 0)
        ? uRow.balance_owc
        : Math.round(balanceETB / etbPerOwc);
    const bonusOWC = Math.max(0, Math.min(balanceOWC, Number(uRow.bonus_owc) || 0));
    const earnedGiftOWC = Number(uRow.earned_gift_owc) || 0;
    const vipTier = (uRow.vip_tier as 'free' | 'plus' | 'vip') || 'free';
    return {
      balanceETB,
      balanceUSD: Number(uRow.balance_usd) || Number((balanceOWC / 1000).toFixed(2)),
      balanceOWC,
      bonusOWC,
      earnedGiftOWC,
      vipTier,
      vipExpiresAt: uRow.vip_expires_at ? new Date(uRow.vip_expires_at).toISOString() : null,
      royaltyPoints: Number(uRow.royalty_points) || 0,
      builderReserveETB: Number(tRow.builder_reserve_etb) || 0,
      creatorTier: getCreatorTierInfo(vipTier, earnedGiftOWC),
      referral: {
        referralCode: uRow.referral_code || makeReferralCode(userKey, uRow.profile_json?.idNumber),
        referredBy: uRow.referred_by || null,
        referralBoundAt: uRow.referral_bound_at ? new Date(uRow.referral_bound_at).toISOString() : null,
        referralEarningsOWC: Number(uRow.referral_earnings_owc) || 0,
        referredUsersCount: Number(uRow.referred_users_count) || 0
      },
      autoPayout: {
        enabled: Boolean(uRow.auto_payout_enabled),
        method: (uRow.auto_payout_method as any) || 'telebirr',
        accountDetail: uRow.auto_payout_account || '',
        nextFridayISO: getNextFridayISO()
      }
    };
  }
  const u = store.users[userKey];
  const balanceETB = Number(u?.balanceETB) || 0;
  const balanceOWC =
    typeof u?.balanceOWC === 'number'
      ? u.balanceOWC
      : Math.round(balanceETB / etbPerOwc);
  const bonusOWC = Math.max(0, Math.min(balanceOWC, Number(u?.bonusOWC) || 0));
  const earnedGiftOWC = Number(u?.earnedGiftOWC) || 0;
  const vipTier = u?.vipTier || 'free';
  return {
    balanceETB,
    balanceUSD: Number(u?.balanceUSD) || Number((balanceOWC / 1000).toFixed(2)),
    balanceOWC,
    bonusOWC,
    earnedGiftOWC,
    vipTier,
    vipExpiresAt: u?.vipExpiresAt || null,
    royaltyPoints: Number(u?.royaltyPoints) || 0,
    builderReserveETB: Number(store.builderReserveETB) || 0,
    creatorTier: getCreatorTierInfo(vipTier, earnedGiftOWC),
    referral: {
      referralCode: u?.referralCode || makeReferralCode(userKey, u?.profile?.idNumber),
      referredBy: u?.referredBy || null,
      referralBoundAt: u?.referralBoundAt || null,
      referralEarningsOWC: Number(u?.referralEarningsOWC) || 0,
      referredUsersCount: Number(u?.referredUsersCount) || 0
    },
    autoPayout: {
      enabled: Boolean(u?.autoPayoutEnabled),
      method: u?.autoPayoutMethod || 'telebirr',
      accountDetail: u?.autoPayoutAccount || '',
      nextFridayISO: getNextFridayISO()
    }
  };
}

type WalletTxType =
  | 'deposit'
  | 'withdraw'
  | 'deduct'
  | 'gift'
  | 'earn_gift'
  | 'buy_coins'
  | 'subscribe_vip'
  | 'creator_withdraw'
  | 'credit_split'
  | 'add_royalty'
  | 'convert_royalties';

// Bonus coins are tracked separately and are strictly non-withdrawable when gifted (eliminates cashout arbitrage).
const AUTHORITATIVE_COIN_PACKAGES: Record<string, { baseCoins: number; bonusCoins: number; totalCoins: number; priceETB: number; priceUSD: number; label: string }> = {
  starter: { baseCoins: 1000, bonusCoins: 0, totalCoins: 1000, priceETB: 120, priceUSD: 1.0, label: 'Starter (1,000 OWC)' },
  popular: { baseCoins: 5000, bonusCoins: 500, totalCoins: 5500, priceETB: 600, priceUSD: 5.0, label: 'Popular (5,000 OWC +500 Bonus)' },
  pro: { baseCoins: 10000, bonusCoins: 2000, totalCoins: 12000, priceETB: 1200, priceUSD: 10.0, label: 'Pro (10,000 OWC +2,000 Bonus)' },
  royal: { baseCoins: 50000, bonusCoins: 15000, totalCoins: 65000, priceETB: 6000, priceUSD: 50.0, label: 'Royal (50,000 OWC +15,000 Bonus)' }
};

const AUTHORITATIVE_VIP_PLANS: Record<'plus' | 'vip', { vipTier: 'plus' | 'vip'; priceETB: number; priceUSD: number; label: string }> = {
  plus: { vipTier: 'plus', priceETB: 350, priceUSD: 2.99, label: 'Oneworld Plus (Monthly)' },
  vip: { vipTier: 'vip', priceETB: 1100, priceUSD: 9.99, label: 'Oneworld VIP (Monthly)' }
};

async function repoApplyWalletTransaction(params: {
  userKey: string;
  type: WalletTxType;
  amount: number;
  points?: number;
  coinsOWC?: number;
  packageId?: string;
  vipTier?: 'plus' | 'vip';
  coHostAccount?: string;
  coHostPercent?: number;
  source: string;
  gateway: string;
  txId?: string;
  allowSettleProcessing?: boolean;
}): Promise<
  | {
      ok: true;
      wallet: WalletState;
      transaction?: StoredAuditTx;
      meta?: {
        creatorPercent?: number;
        platformPercent?: number;
        coHostCreditedOWC?: number;
        referralCreditedOWC?: number;
      };
    }
  | { ok: false; status: number; error: string }
> {
  const { userKey, type, source, gateway } = params;
  const gross = Math.round(Number(params.amount) || 0);
  const pts = Math.round(Number(params.points) || 0);
  const coinsReq = Math.round(Number(params.coinsOWC) || 0);
  const txId = params.txId || `TX-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

  if (dbReady && dbPool) {
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      const uRes = await client.query(
        `SELECT profile_json, balance_etb, balance_usd, balance_owc, bonus_owc, earned_gift_owc, vip_tier, vip_expires_at, royalty_points, referral_code, referred_by, referral_bound_at, referral_earnings_owc, referred_users_count, auto_payout_enabled, auto_payout_method, auto_payout_account FROM users WHERE phone_number = $1 FOR UPDATE`,
        [userKey]
      );
      if (uRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return { ok: false, status: 404, error: 'Account not found.' };
      }

      if (params.txId) {
        const dupRes = await client.query(`SELECT id, status FROM audit_transactions WHERE id = $1 LIMIT 1 FOR UPDATE`, [params.txId]);
        if (dupRes.rows.length > 0) {
          const existingStatus = String(dupRes.rows[0].status || '');
          if (existingStatus === 'REJECTED') {
            await client.query('ROLLBACK');
            return { ok: false, status: 409, error: 'Transaction was rejected.' };
          }
          if (!params.allowSettleProcessing || existingStatus === 'SETTLED') {
            await client.query('ROLLBACK');
            const currentWallet = await repoGetWallet(userKey);
            return { ok: true, wallet: currentWallet };
          }
        }
      }

      const row = uRes.rows[0];
      const etbPerOwc = getEtbPerOwc();
      let balanceETB = Number(row.balance_etb) || 0;
      let balanceOWC =
        typeof row.balance_owc === 'number' && (row.balance_owc > 0 || balanceETB === 0)
          ? Number(row.balance_owc)
          : Math.round(balanceETB / etbPerOwc);
      let bonusOWC = Math.max(0, Math.min(balanceOWC, Number(row.bonus_owc) || 0));
      let balanceUSD = Number((balanceOWC / 1000).toFixed(2));
      let earnedGiftOWC = Number(row.earned_gift_owc) || 0;
      let vipTier: 'free' | 'plus' | 'vip' = (row.vip_tier as any) || 'free';
      let vipExpiresAt: string | null = row.vip_expires_at ? new Date(row.vip_expires_at).toISOString() : null;
      let royaltyPoints = Number(row.royalty_points) || 0;
      const referralCode = row.referral_code || makeReferralCode(userKey, row.profile_json?.idNumber);
      const referredBy: string | null = row.referred_by || null;
      const referralBoundAt: string | null = row.referral_bound_at ? new Date(row.referral_bound_at).toISOString() : null;
      const referralEarningsOWC = Number(row.referral_earnings_owc) || 0;
      const referredUsersCount = Number(row.referred_users_count) || 0;
      const autoPayoutEnabled = Boolean(row.auto_payout_enabled);
      const autoPayoutMethod = (row.auto_payout_method as any) || 'telebirr';
      const autoPayoutAccount = row.auto_payout_account || '';

      let auditGross = gross;
      let memberShareETB = Math.round(gross * 0.70);
      let bankReserveETB = Math.round(gross * 0.15);
      let developerShareETB = Math.round(gross * 0.15);
      let createAudit = true;
      let usedCreatorPercent: number | undefined;
      let usedPlatformPercent: number | undefined;
      let coHostCreditedOWC = 0;
      let referralCreditedOWC = 0;

      const applyReferralCommission = async (paidETB: number) => {
        if (!referredBy || referredBy === userKey || !referralBoundAt || paidETB <= 0) return;
        const elapsed = Date.now() - new Date(referralBoundAt).getTime();
        if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > NINETY_DAYS_MS) return;
        const refBonusETB = Math.round(paidETB * 0.05);
        const refBonusOWC = Math.max(1, Math.round(refBonusETB / 0.12));
        const refRes = await client.query(
          `SELECT balance_owc, referral_earnings_owc FROM users WHERE phone_number = $1 FOR UPDATE`,
          [referredBy]
        );
        if (refRes.rows.length > 0) {
          const nextRefOWC = (Number(refRes.rows[0].balance_owc) || 0) + refBonusOWC;
          const nextRefETB = Math.round(nextRefOWC * 0.12);
          const nextRefUSD = Number((nextRefOWC / 1000).toFixed(2));
          const nextRefEarned = (Number(refRes.rows[0].referral_earnings_owc) || 0) + refBonusOWC;
          await client.query(
            `UPDATE users SET balance_owc = $1, balance_etb = $2, balance_usd = $3, referral_earnings_owc = $4 WHERE phone_number = $5`,
            [nextRefOWC, nextRefETB, nextRefUSD, nextRefEarned, referredBy]
          );
          // Deduct 5% referral bonus strictly from Platform's 30% fee (never creator's 70%)
          if (developerShareETB >= refBonusETB) {
            developerShareETB -= refBonusETB;
          } else {
            const overflow = refBonusETB - developerShareETB;
            developerShareETB = 0;
            bankReserveETB = Math.max(0, bankReserveETB - overflow);
          }
          referralCreditedOWC = refBonusOWC;
        }
      };

      switch (type) {
        case 'deposit': {
          if (gross <= 0) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Deposit amount must be positive.' };
          }
          const addedOWC = coinsReq > 0 ? coinsReq : Math.round(gross / 0.12);
          balanceOWC += addedOWC;
          balanceETB = Math.round(balanceOWC * 0.12);
          balanceUSD = Number((balanceOWC / 1000).toFixed(2));
          break;
        }
        case 'buy_coins': {
          const pkg = params.packageId ? AUTHORITATIVE_COIN_PACKAGES[params.packageId] : undefined;
          const addedCoins = pkg ? pkg.totalCoins : coinsReq;
          const addedBonus = pkg ? pkg.bonusCoins : 0;
          const paidETB = pkg ? pkg.priceETB : Math.round(addedCoins * etbPerOwc);
          if (addedCoins <= 0 || addedCoins > 10_000_000) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Invalid coin package.' };
          }
          balanceOWC += addedCoins;
          bonusOWC += addedBonus;
          balanceETB = Math.round(balanceOWC * etbPerOwc);
          balanceUSD = Number((balanceOWC / 1000).toFixed(2));
          auditGross = paidETB;
          memberShareETB = Math.round(paidETB * 0.70);
          bankReserveETB = Math.round(paidETB * 0.15);
          developerShareETB = Math.round(paidETB * 0.15);
          await applyReferralCommission(paidETB);
          break;
        }
        case 'subscribe_vip': {
          const plan = params.vipTier ? AUTHORITATIVE_VIP_PLANS[params.vipTier] : undefined;
          if (!plan) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Invalid VIP plan.' };
          }
          vipTier = plan.vipTier;
          vipExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
          auditGross = plan.priceETB;
          memberShareETB = Math.round(plan.priceETB * 0.70);
          bankReserveETB = Math.round(plan.priceETB * 0.15);
          developerShareETB = Math.round(plan.priceETB * 0.15);
          await applyReferralCommission(plan.priceETB);
          break;
        }
        case 'earn_gift': {
          const earned = coinsReq > 0 ? coinsReq : Math.round(gross);
          if (earned <= 0 || earned > 10_000_000) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Invalid gift coins amount.' };
          }
          earnedGiftOWC += earned;
          createAudit = false;
          developerShareETB = 0;
          break;
        }
        case 'creator_withdraw': {
          const withdrawCoins = coinsReq > 0 ? coinsReq : gross;
          if (withdrawCoins < 10000) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'ዝቅተኛው የገቢ ማውጫ መጠን 10,000 OWC ($10 / 1,200 ብር) ነው።' };
          }
          if (withdrawCoins > 500000) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Maximum daily creator withdrawal limit is 500,000 OWC ($500) per 24 hours.' };
          }
          const recentRes = await client.query(
            `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(coins_owc), 0)::int AS total_owc
             FROM creator_withdrawals
             WHERE user_key = $1 AND created_at > NOW() - INTERVAL '24 hours'`,
            [userKey]
          );
          const recentCount = Number(recentRes.rows[0]?.cnt) || 0;
          const recentTotalOWC = Number(recentRes.rows[0]?.total_owc) || 0;
          if (recentCount >= 1) {
            await client.query('ROLLBACK');
            return {
              ok: false,
              status: 429,
              error: 'Only 1 creator withdrawal is allowed every 24 hours. Please try again later.'
            };
          }
          if (recentTotalOWC + withdrawCoins > 500000) {
            await client.query('ROLLBACK');
            return {
              ok: false,
              status: 400,
              error: 'Maximum daily creator withdrawal limit is 500,000 OWC ($500) per 24 hours.'
            };
          }
          if (earnedGiftOWC < withdrawCoins) {
            await client.query('ROLLBACK');
            return { ok: false, status: 409, error: 'በቂ የተከማቸ የስጦታ OWC የለዎትም (Insufficient earned gift coins).' };
          }
          const tierBefore = getCreatorTierInfo(vipTier, earnedGiftOWC);
          usedCreatorPercent = tierBefore.creatorPercent;
          usedPlatformPercent = tierBefore.platformPercent;
          earnedGiftOWC -= withdrawCoins;
          await client.query(
            `INSERT INTO creator_withdrawals (id, user_key, coins_owc) VALUES ($1, $2, $3)`,
            [txId, userKey, withdrawCoins]
          );

          const grossETB = Math.round(withdrawCoins * 0.12);
          auditGross = grossETB;
          memberShareETB = Math.round(grossETB * (tierBefore.creatorPercent / 100));
          const platformTotalETB = Math.max(0, grossETB - memberShareETB);
          bankReserveETB = Math.round(platformTotalETB * 0.50);
          developerShareETB = platformTotalETB - bankReserveETB;

          const coHostClean = String(params.coHostAccount || '').trim();
          const rawCoPct = Math.round(Number(params.coHostPercent) || 0);
          if (coHostClean && rawCoPct > 0) {
            const coPct = Math.min(25, Math.min(tierBefore.creatorPercent - 10, rawCoPct));
            const coHostCoins = Math.round(withdrawCoins * (coPct / 100));
            if (coHostCoins > 0) {
              coHostCreditedOWC = coHostCoins;
              const coTarget = await client.query(
                `SELECT phone_number FROM users
                 WHERE UPPER(COALESCE(referral_code, '')) = $1
                    OR UPPER(COALESCE(profile_json->>'idNumber', '')) = $1
                    OR phone_number = $2
                 LIMIT 1`,
                [coHostClean.toUpperCase(), coHostClean.replace(/[\s\-()]/g, '').toLowerCase()]
              );
              if (coTarget.rows.length > 0 && coTarget.rows[0].phone_number !== userKey) {
                await client.query(
                  `UPDATE users SET earned_gift_owc = earned_gift_owc + $1 WHERE phone_number = $2`,
                  [coHostCoins, coTarget.rows[0].phone_number]
                );
              }
            }
          }
          break;
        }
        case 'withdraw':
        case 'deduct':
        case 'gift': {
          const owcCost = coinsReq > 0 ? coinsReq : Math.ceil(gross / 0.12);
          if (owcCost <= 0) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Amount must be positive.' };
          }
          if (balanceOWC < owcCost && balanceETB < gross) {
            await client.query('ROLLBACK');
            return { ok: false, status: 409, error: 'በቂ OWC ሳንቲም የለዎትም (Insufficient OWC balance).' };
          }
          const bonusSpent = Math.min(bonusOWC, owcCost);
          bonusOWC -= bonusSpent;
          balanceOWC = Math.max(0, balanceOWC - owcCost);
          balanceETB = Math.round(balanceOWC * etbPerOwc);
          balanceUSD = Number((balanceOWC / 1000).toFixed(2));
          if (type === 'gift') {
            auditGross = Math.max(1, Math.round(owcCost * 0.12));
            memberShareETB = Math.round(auditGross * 0.70);
            bankReserveETB = Math.round(auditGross * 0.15);
            developerShareETB = Math.round(auditGross * 0.15);
          }
          break;
        }
        case 'credit_split': {
          if (gross <= 0) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Credit amount must be positive.' };
          }
          const addedCoins = Math.round(memberShareETB / 0.12);
          balanceOWC += addedCoins;
          balanceETB = Math.round(balanceOWC * 0.12);
          balanceUSD = Number((balanceOWC / 1000).toFixed(2));
          break;
        }
        case 'add_royalty': {
          if (pts <= 0 || pts > 10000) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Invalid royalty points amount.' };
          }
          const bonusOWC = Math.round(pts * 0.70);
          royaltyPoints += pts;
          balanceOWC += bonusOWC;
          balanceETB = Math.round(balanceOWC * 0.12);
          balanceUSD = Number((balanceOWC / 1000).toFixed(2));
          auditGross = pts;
          memberShareETB = bonusOWC;
          bankReserveETB = Math.round(pts * 0.15);
          developerShareETB = Math.round(pts * 0.15);
          createAudit = bonusOWC > 0;
          break;
        }
        case 'convert_royalties': {
          if (pts <= 0) {
            await client.query('ROLLBACK');
            return { ok: false, status: 400, error: 'Points must be positive.' };
          }
          if (royaltyPoints < pts) {
            await client.query('ROLLBACK');
            return { ok: false, status: 409, error: 'በቂ የሮያሊቲ ነጥብ የለዎትም።' };
          }
          royaltyPoints -= pts;
          balanceOWC += pts;
          balanceETB = Math.round(balanceOWC * 0.12);
          balanceUSD = Number((balanceOWC / 1000).toFixed(2));
          auditGross = pts;
          memberShareETB = pts;
          bankReserveETB = 0;
          developerShareETB = 0;
          createAudit = false;
          break;
        }
        default: {
          await client.query('ROLLBACK');
          return { ok: false, status: 400, error: 'Unsupported transaction type.' };
        }
      }

      await client.query(
        `UPDATE users SET balance_etb = $1, balance_usd = $2, balance_owc = $3, bonus_owc = $4, earned_gift_owc = $5, vip_tier = $6, vip_expires_at = $7, royalty_points = $8 WHERE phone_number = $9`,
        [balanceETB, balanceUSD, balanceOWC, bonusOWC, earnedGiftOWC, vipTier, vipExpiresAt, royaltyPoints, userKey]
      );

      let builderReserveETB = 0;
      if (developerShareETB > 0) {
        const tUp = await client.query(
          `INSERT INTO platform_treasury (id, builder_reserve_etb, updated_at)
           VALUES ('sovereign', $1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             builder_reserve_etb = platform_treasury.builder_reserve_etb + EXCLUDED.builder_reserve_etb,
             updated_at = NOW()
           RETURNING builder_reserve_etb`,
          [developerShareETB]
        );
        builderReserveETB = Number(tUp.rows[0]?.builder_reserve_etb) || 0;
      } else {
        const tSel = await client.query(`SELECT builder_reserve_etb FROM platform_treasury WHERE id = 'sovereign' LIMIT 1`);
        builderReserveETB = Number(tSel.rows[0]?.builder_reserve_etb) || 0;
      }

      let transaction: StoredAuditTx | undefined;
      if (createAudit && auditGross > 0) {
        transaction = {
          id: txId,
          timestamp,
          source: String(source || type),
          gateway: String(gateway || 'Oneworld Wallet'),
          grossETB: auditGross,
          memberShareETB,
          bankReserveETB,
          developerShareETB,
          status: type === 'creator_withdraw' ? 'PROCESSING' : 'SETTLED'
        };
        if (params.allowSettleProcessing) {
          await client.query(
            `INSERT INTO audit_transactions (id, timestamp, source, gateway, gross_etb, member_share_etb, bank_reserve_etb, developer_share_etb, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (id) DO UPDATE SET
               timestamp = EXCLUDED.timestamp,
               source = EXCLUDED.source,
               gateway = EXCLUDED.gateway,
               gross_etb = EXCLUDED.gross_etb,
               member_share_etb = EXCLUDED.member_share_etb,
               bank_reserve_etb = EXCLUDED.bank_reserve_etb,
               developer_share_etb = EXCLUDED.developer_share_etb,
               status = 'SETTLED'`,
            [
              transaction.id,
              transaction.timestamp,
              transaction.source,
              transaction.gateway,
              transaction.grossETB,
              transaction.memberShareETB,
              transaction.bankReserveETB,
              transaction.developerShareETB,
              transaction.status
            ]
          );
        } else {
          await client.query(
            `INSERT INTO audit_transactions (id, timestamp, source, gateway, gross_etb, member_share_etb, bank_reserve_etb, developer_share_etb, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              transaction.id,
              transaction.timestamp,
              transaction.source,
              transaction.gateway,
              transaction.grossETB,
              transaction.memberShareETB,
              transaction.bankReserveETB,
              transaction.developerShareETB,
              transaction.status
            ]
          );
        }
      }

      await client.query('COMMIT');
      return {
        ok: true,
        wallet: {
          balanceETB,
          balanceUSD,
          balanceOWC,
          bonusOWC,
          earnedGiftOWC,
          vipTier,
          vipExpiresAt,
          royaltyPoints,
          builderReserveETB,
          creatorTier: getCreatorTierInfo(vipTier, earnedGiftOWC),
          referral: {
            referralCode,
            referredBy,
            referralBoundAt,
            referralEarningsOWC,
            referredUsersCount
          },
          autoPayout: {
            enabled: autoPayoutEnabled,
            method: autoPayoutMethod,
            accountDetail: autoPayoutAccount,
            nextFridayISO: getNextFridayISO()
          }
        },
        transaction,
        meta: {
          creatorPercent: usedCreatorPercent,
          platformPercent: usedPlatformPercent,
          coHostCreditedOWC,
          referralCreditedOWC
        }
      };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // JSON Store fallback mode
  const u = store.users[userKey];
  if (!u) {
    return { ok: false, status: 404, error: 'Account not found.' };
  }
  const existingJsonTx = params.txId ? store.auditTransactions.find((t) => t.id === params.txId) : undefined;
  if (existingJsonTx) {
    if (existingJsonTx.status === 'REJECTED') {
      return { ok: false, status: 409, error: 'Transaction was rejected.' };
    }
    if (!params.allowSettleProcessing || existingJsonTx.status === 'SETTLED') {
      return { ok: true, wallet: await repoGetWallet(userKey) };
    }
  }

  const etbPerOwc = getEtbPerOwc();
  let balanceETB = Number(u.balanceETB) || 0;
  let balanceOWC =
    typeof u.balanceOWC === 'number'
      ? Number(u.balanceOWC)
      : Math.round(balanceETB / etbPerOwc);
  let bonusOWC = Math.max(0, Math.min(balanceOWC, Number(u.bonusOWC) || 0));
  let balanceUSD = Number((balanceOWC / 1000).toFixed(2));
  let earnedGiftOWC = Number(u.earnedGiftOWC) || 0;
  let vipTier: 'free' | 'plus' | 'vip' = u.vipTier || 'free';
  let vipExpiresAt: string | null = u.vipExpiresAt || null;
  let royaltyPoints = Number(u.royaltyPoints) || 0;
  const referralCode = u.referralCode || makeReferralCode(userKey, u.profile?.idNumber);
  u.referralCode = referralCode;

  let auditGross = gross;
  let memberShareETB = Math.round(gross * 0.70);
  let bankReserveETB = Math.round(gross * 0.15);
  let developerShareETB = Math.round(gross * 0.15);
  let createAudit = true;
  let usedCreatorPercent: number | undefined;
  let usedPlatformPercent: number | undefined;
  let coHostCreditedOWC = 0;
  let referralCreditedOWC = 0;

  const applyReferralCommissionJson = (paidETB: number) => {
    const refKey = u.referredBy;
    const boundAt = u.referralBoundAt;
    if (!refKey || refKey === userKey || !boundAt || paidETB <= 0) return;
    const elapsed = Date.now() - new Date(boundAt).getTime();
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > NINETY_DAYS_MS) return;
    const refUser = store.users[refKey];
    if (!refUser) return;
    const refBonusETB = Math.round(paidETB * 0.05);
    const refBonusOWC = Math.max(1, Math.round(refBonusETB / etbPerOwc));
    const nextRefOWC = (Number(refUser.balanceOWC) || 0) + refBonusOWC;
    refUser.balanceOWC = nextRefOWC;
    refUser.balanceETB = Math.round(nextRefOWC * etbPerOwc);
    refUser.balanceUSD = Number((nextRefOWC / 1000).toFixed(2));
    refUser.referralEarningsOWC = (Number(refUser.referralEarningsOWC) || 0) + refBonusOWC;
    if (developerShareETB >= refBonusETB) {
      developerShareETB -= refBonusETB;
    } else {
      const overflow = refBonusETB - developerShareETB;
      developerShareETB = 0;
      bankReserveETB = Math.max(0, bankReserveETB - overflow);
    }
    referralCreditedOWC = refBonusOWC;
  };

  switch (type) {
    case 'deposit': {
      if (gross <= 0) return { ok: false, status: 400, error: 'Deposit amount must be positive.' };
      const addedOWC = coinsReq > 0 ? coinsReq : Math.round(gross / etbPerOwc);
      balanceOWC += addedOWC;
      balanceETB = Math.round(balanceOWC * etbPerOwc);
      balanceUSD = Number((balanceOWC / 1000).toFixed(2));
      break;
    }
    case 'buy_coins': {
      const pkg = params.packageId ? AUTHORITATIVE_COIN_PACKAGES[params.packageId] : undefined;
      const addedCoins = pkg ? pkg.totalCoins : coinsReq;
      const addedBonus = pkg ? pkg.bonusCoins : 0;
      const paidETB = pkg ? pkg.priceETB : Math.round(addedCoins * etbPerOwc);
      if (addedCoins <= 0 || addedCoins > 10_000_000) {
        return { ok: false, status: 400, error: 'Invalid coin package.' };
      }
      balanceOWC += addedCoins;
      bonusOWC += addedBonus;
      balanceETB = Math.round(balanceOWC * etbPerOwc);
      balanceUSD = Number((balanceOWC / 1000).toFixed(2));
      auditGross = paidETB;
      memberShareETB = Math.round(paidETB * 0.70);
      bankReserveETB = Math.round(paidETB * 0.15);
      developerShareETB = Math.round(paidETB * 0.15);
      applyReferralCommissionJson(paidETB);
      break;
    }
    case 'subscribe_vip': {
      const plan = params.vipTier ? AUTHORITATIVE_VIP_PLANS[params.vipTier] : undefined;
      if (!plan) return { ok: false, status: 400, error: 'Invalid VIP plan.' };
      vipTier = plan.vipTier;
      vipExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      auditGross = plan.priceETB;
      memberShareETB = Math.round(plan.priceETB * 0.70);
      bankReserveETB = Math.round(plan.priceETB * 0.15);
      developerShareETB = Math.round(plan.priceETB * 0.15);
      applyReferralCommissionJson(plan.priceETB);
      break;
    }
    case 'earn_gift': {
      const earned = coinsReq > 0 ? coinsReq : Math.round(gross);
      if (earned <= 0 || earned > 10_000_000) return { ok: false, status: 400, error: 'Invalid gift coins amount.' };
      earnedGiftOWC += earned;
      createAudit = false;
      developerShareETB = 0;
      break;
    }
    case 'creator_withdraw': {
      const withdrawCoins = coinsReq > 0 ? coinsReq : gross;
      if (withdrawCoins < 10000) {
        return { ok: false, status: 400, error: 'ዝቅተኛው የገቢ ማውጫ መጠን 10,000 OWC ($10 / 1,200 ብር) ነው።' };
      }
      if (withdrawCoins > 500000) {
        return { ok: false, status: 400, error: 'Maximum daily creator withdrawal limit is 500,000 OWC ($500) per 24 hours.' };
      }
      const DAY_MS = 24 * 60 * 60 * 1000;
      const nowMs = Date.now();
      const recent24h = (u.creatorWithdrawals || []).filter((w) => {
        const ts = new Date(w.createdAt).getTime();
        return Number.isFinite(ts) && nowMs - ts < DAY_MS;
      });
      if (recent24h.length >= 1) {
        return {
          ok: false,
          status: 429,
          error: 'Only 1 creator withdrawal is allowed every 24 hours. Please try again later.'
        };
      }
      const recentTotalOWC = recent24h.reduce((sum, w) => sum + (Number(w.coinsOWC) || 0), 0);
      if (recentTotalOWC + withdrawCoins > 500000) {
        return {
          ok: false,
          status: 400,
          error: 'Maximum daily creator withdrawal limit is 500,000 OWC ($500) per 24 hours.'
        };
      }
      if (earnedGiftOWC < withdrawCoins) {
        return { ok: false, status: 409, error: 'በቂ የተከማቸ የስጦታ OWC የለዎትም (Insufficient earned gift coins).' };
      }
      const tierBefore = getCreatorTierInfo(vipTier, earnedGiftOWC);
      usedCreatorPercent = tierBefore.creatorPercent;
      usedPlatformPercent = tierBefore.platformPercent;
      earnedGiftOWC -= withdrawCoins;
      u.creatorWithdrawals = [
        { id: txId, coinsOWC: withdrawCoins, createdAt: new Date(nowMs).toISOString() },
        ...recent24h
      ].slice(0, 50);

      const grossETB = Math.round(withdrawCoins * 0.12);
      auditGross = grossETB;
      memberShareETB = Math.round(grossETB * (tierBefore.creatorPercent / 100));
      const platformTotalETB = Math.max(0, grossETB - memberShareETB);
      bankReserveETB = Math.round(platformTotalETB * 0.50);
      developerShareETB = platformTotalETB - bankReserveETB;

      const coHostClean = String(params.coHostAccount || '').trim();
      const rawCoPct = Math.round(Number(params.coHostPercent) || 0);
      if (coHostClean && rawCoPct > 0) {
        const coPct = Math.min(25, Math.min(tierBefore.creatorPercent - 10, rawCoPct));
        const coHostCoins = Math.round(withdrawCoins * (coPct / 100));
        if (coHostCoins > 0) {
          coHostCreditedOWC = coHostCoins;
          const upper = coHostClean.toUpperCase();
          const normPhone = coHostClean.replace(/[\s\-()]/g, '').toLowerCase();
          for (const [k, cand] of Object.entries(store.users)) {
            if (k === userKey) continue;
            const candCode = (cand.referralCode || makeReferralCode(k, cand.profile?.idNumber)).toUpperCase();
            const candId = String(cand.profile?.idNumber || '').toUpperCase();
            if (candCode === upper || candId === upper || k.toLowerCase() === normPhone) {
              cand.earnedGiftOWC = (Number(cand.earnedGiftOWC) || 0) + coHostCoins;
              break;
            }
          }
        }
      }
      break;
    }
    case 'withdraw':
    case 'deduct':
    case 'gift': {
      const owcCost = coinsReq > 0 ? coinsReq : Math.ceil(gross / 0.12);
      if (owcCost <= 0) return { ok: false, status: 400, error: 'Amount must be positive.' };
      if (balanceOWC < owcCost && balanceETB < gross) {
        return { ok: false, status: 409, error: 'በቂ OWC ሳንቲም የለዎትም (Insufficient OWC balance).' };
      }
      const bonusSpentJson = Math.min(bonusOWC, owcCost);
      bonusOWC -= bonusSpentJson;
      balanceOWC = Math.max(0, balanceOWC - owcCost);
      balanceETB = Math.round(balanceOWC * etbPerOwc);
      balanceUSD = Number((balanceOWC / 1000).toFixed(2));
      if (type === 'gift') {
        auditGross = Math.max(1, Math.round(owcCost * etbPerOwc));
        memberShareETB = Math.round(auditGross * 0.70);
        bankReserveETB = Math.round(auditGross * 0.15);
        developerShareETB = Math.round(auditGross * 0.15);
      }
      break;
    }
    case 'credit_split': {
      if (gross <= 0) return { ok: false, status: 400, error: 'Credit amount must be positive.' };
      const addedCoins = Math.round(memberShareETB / etbPerOwc);
      balanceOWC += addedCoins;
      balanceETB = Math.round(balanceOWC * etbPerOwc);
      balanceUSD = Number((balanceOWC / 1000).toFixed(2));
      break;
    }
    case 'add_royalty': {
      if (pts <= 0 || pts > 10000) return { ok: false, status: 400, error: 'Invalid royalty points amount.' };
      const bonusOWCAdd = Math.round(pts * 0.70);
      royaltyPoints += pts;
      balanceOWC += bonusOWCAdd;
      bonusOWC += bonusOWCAdd;
      balanceETB = Math.round(balanceOWC * etbPerOwc);
      balanceUSD = Number((balanceOWC / 1000).toFixed(2));
      auditGross = pts;
      memberShareETB = bonusOWCAdd;
      bankReserveETB = Math.round(pts * 0.15);
      developerShareETB = Math.round(pts * 0.15);
      createAudit = bonusOWCAdd > 0;
      break;
    }
    case 'convert_royalties':
      if (pts <= 0) return { ok: false, status: 400, error: 'Points must be positive.' };
      if (royaltyPoints < pts) return { ok: false, status: 409, error: 'በቂ የሮያሊቲ ነጥብ የለዎትም።' };
      royaltyPoints -= pts;
      balanceOWC += pts;
      bonusOWC += pts;
      balanceETB = Math.round(balanceOWC * etbPerOwc);
      balanceUSD = Number((balanceOWC / 1000).toFixed(2));
      createAudit = false;
      developerShareETB = 0;
      break;
    default:
      return { ok: false, status: 400, error: 'Unsupported transaction type.' };
  }

  u.balanceETB = balanceETB;
  u.balanceUSD = balanceUSD;
  u.balanceOWC = balanceOWC;
  u.bonusOWC = bonusOWC;
  u.earnedGiftOWC = earnedGiftOWC;
  u.vipTier = vipTier;
  u.vipExpiresAt = vipExpiresAt;
  u.royaltyPoints = royaltyPoints;
  if (developerShareETB > 0) {
    store.builderReserveETB = (Number(store.builderReserveETB) || 0) + developerShareETB;
  }

  let transaction: StoredAuditTx | undefined;
  if (createAudit && auditGross > 0) {
    transaction = {
      id: txId,
      timestamp,
      source: String(source || type),
      gateway: String(gateway || 'Oneworld Wallet'),
      grossETB: auditGross,
      memberShareETB,
      bankReserveETB,
      developerShareETB,
      status: type === 'creator_withdraw' ? 'PROCESSING' : 'SETTLED'
    };
    if (existingJsonTx && params.allowSettleProcessing) {
      Object.assign(existingJsonTx, transaction);
    } else {
      store.auditTransactions = [transaction, ...store.auditTransactions].slice(0, 200);
    }
  }
  schedulePersist();
  return {
    ok: true,
    wallet: {
      balanceETB,
      balanceUSD,
      balanceOWC,
      bonusOWC,
      earnedGiftOWC,
      vipTier,
      vipExpiresAt,
      royaltyPoints,
      builderReserveETB: Number(store.builderReserveETB) || 0,
      creatorTier: getCreatorTierInfo(vipTier, earnedGiftOWC),
      referral: {
        referralCode,
        referredBy: u.referredBy || null,
        referralBoundAt: u.referralBoundAt || null,
        referralEarningsOWC: Number(u.referralEarningsOWC) || 0,
        referredUsersCount: Number(u.referredUsersCount) || 0
      },
      autoPayout: {
        enabled: Boolean(u.autoPayoutEnabled),
        method: u.autoPayoutMethod || 'telebirr',
        accountDetail: u.autoPayoutAccount || '',
        nextFridayISO: getNextFridayISO()
      }
    },
    transaction,
    meta: {
      creatorPercent: usedCreatorPercent,
      platformPercent: usedPlatformPercent,
      coHostCreditedOWC,
      referralCreditedOWC
    }
  };
}

async function repoProcessP2pDecision(
  txId: string,
  decision: 'approve' | 'reject',
  note?: string
): Promise<
  | { ok: true; order: StoredPendingP2pOrder; transaction?: StoredAuditTx; wallet?: WalletState }
  | { ok: false; status: number; error: string }
> {
  const cleanNote = note ? String(note).trim().slice(0, 200) : undefined;
  const decidedAt = new Date().toISOString();

  if (dbReady && dbPool) {
    const oRes = await dbPool.query(
      `SELECT tx_id AS "txId", user_key AS "userKey", item_type AS "itemType",
              package_id AS "packageId", vip_tier AS "vipTier", coins_owc AS "coinsOWC",
              gross_etb AS "grossETB", gateway, receipt_ref AS "receiptRef",
              status, created_at AS "createdAt"
       FROM pending_p2p_orders WHERE tx_id = $1 LIMIT 1`,
      [txId]
    );
    if (oRes.rows.length === 0) {
      return { ok: false, status: 404, error: 'Pending Direct P2P order not found.' };
    }
    const order = oRes.rows[0] as StoredPendingP2pOrder;
    if (order.status !== 'PROCESSING') {
      return { ok: false, status: 409, error: `Direct P2P order is already ${order.status}.` };
    }

    if (decision === 'reject') {
      const upd = await dbPool.query(
        `UPDATE pending_p2p_orders SET status = 'REJECTED', decided_at = NOW(), note = $1 WHERE tx_id = $2 AND status = 'PROCESSING' RETURNING tx_id`,
        [cleanNote || 'Rejected by admin', txId]
      );
      if (upd.rows.length === 0) {
        return { ok: false, status: 409, error: 'Order already decided.' };
      }
      await dbPool.query(
        `UPDATE audit_transactions SET status = 'REJECTED', member_share_etb = 0, bank_reserve_etb = 0, developer_share_etb = 0 WHERE id = $1`,
        [txId]
      );
      return { ok: true, order: { ...order, status: 'REJECTED', decidedAt, note: cleanNote } };
    }

    const lockUpd = await dbPool.query(
      `UPDATE pending_p2p_orders SET status = 'APPROVED', decided_at = NOW(), note = $1 WHERE tx_id = $2 AND status = 'PROCESSING' RETURNING tx_id`,
      [cleanNote || 'Approved by admin', txId]
    );
    if (lockUpd.rows.length === 0) {
      return { ok: false, status: 409, error: 'Order already decided.' };
    }

    const pkg = order.packageId ? AUTHORITATIVE_COIN_PACKAGES[order.packageId] : undefined;
    const plan = order.vipTier ? AUTHORITATIVE_VIP_PLANS[order.vipTier] : undefined;
    const creditRes = await repoApplyWalletTransaction({
      userKey: order.userKey,
      type: order.itemType === 'vip' ? 'subscribe_vip' : 'buy_coins',
      amount: order.grossETB,
      coinsOWC: pkg ? pkg.totalCoins : order.coinsOWC,
      packageId: order.packageId,
      vipTier: order.vipTier,
      source: `Verified Direct P2P (${order.receiptRef}): ${pkg ? pkg.label : plan?.label || 'OWC Top-Up'}`,
      gateway: order.gateway,
      txId,
      allowSettleProcessing: true
    });
    if (!creditRes.ok) {
      await dbPool.query(
        `UPDATE pending_p2p_orders SET status = 'PROCESSING', decided_at = NULL WHERE tx_id = $1`,
        [txId]
      );
      return creditRes;
    }
    return {
      ok: true,
      order: { ...order, status: 'APPROVED', decidedAt, note: cleanNote },
      transaction: creditRes.transaction,
      wallet: creditRes.wallet
    };
  }

  const order = store.pendingP2pOrders[txId];
  if (!order) {
    return { ok: false, status: 404, error: 'Pending Direct P2P order not found.' };
  }
  if (order.status !== 'PROCESSING') {
    return { ok: false, status: 409, error: `Direct P2P order is already ${order.status}.` };
  }

  if (decision === 'reject') {
    order.status = 'REJECTED';
    order.decidedAt = decidedAt;
    order.note = cleanNote || 'Rejected by admin';
    const auditTx = store.auditTransactions.find((t) => t.id === txId);
    if (auditTx) {
      auditTx.status = 'REJECTED';
      auditTx.memberShareETB = 0;
      auditTx.bankReserveETB = 0;
      auditTx.developerShareETB = 0;
    }
    schedulePersist();
    return { ok: true, order, transaction: auditTx };
  }

  const pkg = order.packageId ? AUTHORITATIVE_COIN_PACKAGES[order.packageId] : undefined;
  const plan = order.vipTier ? AUTHORITATIVE_VIP_PLANS[order.vipTier] : undefined;
  const creditRes = await repoApplyWalletTransaction({
    userKey: order.userKey,
    type: order.itemType === 'vip' ? 'subscribe_vip' : 'buy_coins',
    amount: order.grossETB,
    coinsOWC: pkg ? pkg.totalCoins : order.coinsOWC,
    packageId: order.packageId,
    vipTier: order.vipTier,
    source: `Verified Direct P2P (${order.receiptRef}): ${pkg ? pkg.label : plan?.label || 'OWC Top-Up'}`,
    gateway: order.gateway,
    txId,
    allowSettleProcessing: true
  });
  if (!creditRes.ok) {
    return creditRes;
  }
  order.status = 'APPROVED';
  order.decidedAt = decidedAt;
  order.note = cleanNote || 'Approved by admin';
  schedulePersist();
  return { ok: true, order, transaction: creditRes.transaction, wallet: creditRes.wallet };
}

async function repoSettleGatewayOrder(params: {
  orderId: string;
  providerLabel: string;
  fallbackUserKey?: string;
  fallbackAmountETB?: number;
}): Promise<{ settled: boolean; wallet?: WalletState; transaction?: StoredAuditTx }> {
  const { orderId, providerLabel, fallbackUserKey, fallbackAmountETB } = params;
  const pending = await repoGetPendingGatewayOrder(orderId);
  if (pending) {
    if (pending.status !== 'PENDING') {
      return { settled: false };
    }
    const locked = await repoMarkGatewayOrderSettled(orderId);
    if (!locked) {
      return { settled: false };
    }
    const pkg = pending.packageId ? AUTHORITATIVE_COIN_PACKAGES[pending.packageId] : undefined;
    const plan = pending.vipTier ? AUTHORITATIVE_VIP_PLANS[pending.vipTier] : undefined;
    const txType: WalletTxType =
      pending.itemType === 'vip' ? 'subscribe_vip' : pending.itemType === 'coins' ? 'buy_coins' : 'deposit';
    const creditRes = await repoApplyWalletTransaction({
      userKey: pending.userKey,
      type: txType,
      amount: pending.grossETB,
      coinsOWC: pkg ? pkg.totalCoins : pending.coinsOWC,
      packageId: pending.packageId,
      vipTier: pending.vipTier,
      source: `${providerLabel}: ${pkg ? pkg.label : plan?.label || 'Wallet Top-Up'}`,
      gateway: providerLabel,
      txId: orderId
    });
    if (creditRes.ok) {
      return { settled: true, wallet: creditRes.wallet, transaction: creditRes.transaction };
    }
    return { settled: false };
  }

  if (fallbackUserKey && fallbackAmountETB && fallbackAmountETB > 0) {
    const creditRes = await repoApplyWalletTransaction({
      userKey: fallbackUserKey,
      type: 'deposit',
      amount: fallbackAmountETB,
      source: `${providerLabel} Verified Payment`,
      gateway: providerLabel,
      txId: orderId
    });
    if (creditRes.ok) {
      return { settled: true, wallet: creditRes.wallet, transaction: creditRes.transaction };
    }
  }
  return { settled: false };
}

function hashPassword(password: string, salt?: string) {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { salt: usedSalt, hash };
}

function verifyPassword(password: string, salt: string, expectedHash: string) {
  const { hash } = hashPassword(password, salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
}

function extractSessionToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = String(req.headers.cookie || '');
  const match = cookieHeader.match(/(?:^|;\s*)ow_sid=([^;]+)/);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return null;
}

function isHttpsRequest(req?: Request): boolean {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') return true;
  if (!req) return false;
  if (req.secure) return true;
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (fwdProto.includes('https')) return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  return origin.startsWith('https://');
}

async function issueSession(res: Response, userKey: string, profile: StoredUser['profile'], req?: Request): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const normalizedProfile = { ...profile, isGuest: false };
  const createdAt = new Date().toISOString();

  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO sessions (token, user_key, profile_json, created_at)
       VALUES ($1, $2, $3::jsonb, $4)`,
      [token, userKey, JSON.stringify(normalizedProfile), createdAt]
    );
  } else {
    store.sessions[token] = {
      token,
      userKey,
      profile: normalizedProfile,
      createdAt
    };
    schedulePersist();
  }

  const isSecure = isHttpsRequest(req);
  const cookieParts = [
    `ow_sid=${encodeURIComponent(token)}`,
    'Path=/',
    'Max-Age=31536000',
    'HttpOnly',
    isSecure ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax'
  ];
  res.setHeader('Set-Cookie', cookieParts.join('; '));
  return token;
}

async function requireUserAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = extractSessionToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const sess = await repoGetSession(token);
    if (!sess) {
      return res.status(401).json({ error: 'Session expired or invalid.' });
    }
    (req as any).authSession = sess;
    return next();
  } catch {
    return res.status(401).json({ error: 'Authentication check failed.' });
  }
}

// ---------------------------------------------------------------------------
// Real-Time WebSocket & WebRTC Signaling Mesh with Heartbeat
// ---------------------------------------------------------------------------
interface PeerUser {
  id: string;
  name: string;
  avatar: string;
  country?: string;
  countryFlag?: string;
  preferredLang?: string;
  role?: string;
  seatNumber?: number | null;
  isMuted: boolean;
  isVideoOn: boolean;
  isSpeaking: boolean;
  joinedAt: number;
}

interface SocketClient {
  ws: WebSocket;
  userId: string;
  roomId: string;
  userMeta: PeerUser;
  isAlive: boolean;
}

const clients = new Map<WebSocket, SocketClient>();
const rooms = new Map<string, Set<WebSocket>>();

const wss = new WebSocketServer({
  noServer: true,
  perMessageDeflate: false,
  maxPayload: 2 * 1024 * 1024
});

server.on('upgrade', (request, socket, head) => {
  const host = request.headers.host || 'localhost:3000';
  const url = new URL(request.url || '', `http://${host}`);
  if (url.pathname === '/ws') {
    try {
      if (typeof (socket as any).setNoDelay === 'function') {
        (socket as any).setNoDelay(true);
      }
      if (typeof (socket as any).setKeepAlive === 'function') {
        (socket as any).setKeepAlive(true, 10000);
      }
    } catch {}
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

// Keep mobile / Telegram / IMO WebView & H+ sockets alive & prune dropped peers every 35s (70s grace)
const heartbeatInterval = setInterval(() => {
  let pruned = false;
  for (const [ws, client] of clients.entries()) {
    if (!client.isAlive) {
      cleanupSocket(ws);
      try {
        ws.terminate();
      } catch {}
      pruned = true;
      continue;
    }
    client.isAlive = false;
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    } catch {}
  }
  if (pruned) {
    broadcastOnlineCount();
  }
}, 35000);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

function broadcastOnlineCount() {
  broadcastAll({
    type: 'online-count',
    connectedUsers: clients.size,
    activeRooms: rooms.size
  });
}

function getBaseUserId(id?: string | null): string {
  return String(id || '').split('__')[0].trim();
}

function isSameAccountUser(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const baseA = getBaseUserId(a);
  const baseB = getBaseUserId(b);
  if (!baseA || !baseB) return false;
  if (baseA.startsWith('guest') || baseB.startsWith('guest')) return false;
  if (baseA === 'pending-auth' || baseB === 'pending-auth') return false;
  return baseA === baseB;
}

function roomPeersRedisKey(roomId: string): string {
  return `ow:room-peers:${roomId}`;
}

async function redisUpsertRoomPeer(roomId: string, userMeta: PeerUser): Promise<void> {
  if (!redisPub || !redisPubReady || !roomId || !userMeta?.id) return;
  const key = roomPeersRedisKey(roomId);
  try {
    await redisPub.hset(
      key,
      userMeta.id,
      JSON.stringify({ ...userMeta, instanceId: INSTANCE_ID, updatedAt: Date.now() })
    );
    await redisPub.expire(key, REDIS_ROOM_PEERS_TTL_SEC);
  } catch {}
}

async function redisRemoveRoomPeer(roomId: string, userId: string): Promise<void> {
  if (!redisPub || !redisPubReady || !roomId || !userId) return;
  try {
    await redisPub.hdel(roomPeersRedisKey(roomId), userId);
  } catch {}
}

async function redisGetRoomPeers(roomId: string): Promise<Array<PeerUser & { instanceId?: string; updatedAt?: number }>> {
  if (!redisPub || !redisPubReady || !roomId) return [];
  try {
    const raw = await redisPub.hgetall(roomPeersRedisKey(roomId));
    const list: Array<PeerUser & { instanceId?: string; updatedAt?: number }> = [];
    const now = Date.now();
    for (const [peerId, val] of Object.entries(raw || {})) {
      try {
        const parsed = JSON.parse(val);
        if (parsed && parsed.id) {
          if (parsed.updatedAt && now - Number(parsed.updatedAt) > REDIS_ROOM_PEERS_TTL_SEC * 1000) {
            void redisRemoveRoomPeer(roomId, peerId);
            continue;
          }
          list.push(parsed);
        }
      } catch {}
    }
    return list;
  } catch {
    return [];
  }
}

function sendToPeer(roomId: string | undefined, targetPeerId: string, message: any): void {
  if (!targetPeerId) return;
  const targetWs = findSocketByUserId(targetPeerId, roomId);
  if (targetWs && targetWs.readyState === WebSocket.OPEN) {
    try {
      targetWs.send(JSON.stringify(message));
    } catch {}
    return;
  }
  if (redisPub && redisPubReady) {
    try {
      void redisPub
        .publish(
          REDIS_CHANNEL_SIGNAL,
          JSON.stringify({
            originInstanceId: INSTANCE_ID,
            roomId: roomId || '',
            targetPeerId,
            message
          })
        )
        .catch(() => {});
    } catch {}
  }
}

function cleanupSocket(ws: WebSocket) {
  const client = clients.get(ws);
  if (client) {
    const { roomId, userId } = client;
    if (roomId && userId) {
      void redisRemoveRoomPeer(roomId, userId);
    }
    const room = rooms.get(roomId);
    if (room) {
      room.delete(ws);
      if (room.size === 0) {
        rooms.delete(roomId);
      }
    }
    if (roomId && userId) {
      broadcastToRoom(roomId, {
        type: 'user-left',
        peerId: userId
      }, ws);
    }
    clients.delete(ws);
  }
}

wss.on('connection', (ws: WebSocket) => {
  const clientPlaceholder: SocketClient = {
    ws,
    userId: '',
    roomId: '',
    isAlive: true,
    userMeta: {
      id: '',
      name: '',
      avatar: '',
      isMuted: true,
      isVideoOn: false,
      isSpeaking: false,
      joinedAt: Date.now()
    }
  };
  clients.set(ws, clientPlaceholder);
  broadcastOnlineCount();

  ws.on('pong', () => {
    const client = clients.get(ws);
    if (client) client.isAlive = true;
  });

  ws.on('message', async (data: string) => {
    const existingClient = clients.get(ws);
    if (existingClient) existingClient.isAlive = true;

    try {
      const payload = JSON.parse(data.toString());
      const { type } = payload;

      switch (type) {
        case 'ping': {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'pong',
              ts: Date.now(),
              connectedUsers: clients.size,
              activeRooms: rooms.size
            }));
          }
          break;
        }

        case 'join-room': {
          const { roomId, user } = payload;
          if (!roomId || !user?.id) return;

          // Preserve previous seat if this exact device/tabId is reconnecting to the same room
          let inheritedSeat: number | null = null;

          // Only prune previous/stale sockets for the EXACT same device/tab peerId (`userId__tabId`)
          // so multiple devices (phone + PC) sharing the same account can connect simultaneously across all 16 houses!
          for (const [otherWs, otherClient] of Array.from(clients.entries())) {
            if (otherWs !== ws && otherClient.userId === user.id) {
              if (
                otherClient.roomId === roomId &&
                inheritedSeat === null &&
                typeof otherClient.userMeta?.seatNumber === 'number'
              ) {
                inheritedSeat = otherClient.userMeta.seatNumber;
              }
              cleanupSocket(otherWs);
              try {
                otherWs.close();
              } catch {}
            }
          }

          // Remove client from any previous room
          const existing = clients.get(ws);
          if (existing && existing.roomId) {
            if (existing.userId) {
              void redisRemoveRoomPeer(existing.roomId, existing.userId);
            }
            const oldRoom = rooms.get(existing.roomId);
            if (oldRoom) {
              oldRoom.delete(ws);
              if (oldRoom.size === 0) {
                rooms.delete(existing.roomId);
              }
            }
            broadcastToRoom(existing.roomId, {
              type: 'user-left',
              peerId: existing.userId
            }, ws);
          }

          // Collect local + cross-instance peers from Redis (for multi-server horizontal scaling)
          const remoteInstancePeers = await redisGetRoomPeers(roomId);
          const localPeerIds = new Set<string>();
          const existingRoom = rooms.get(roomId);
          if (existingRoom) {
            for (const memberWs of existingRoom) {
              const cid = clients.get(memberWs)?.userId;
              if (cid) localPeerIds.add(cid);
            }
          }

          // Prune stale same-instance entries only for this exact peerId
          const cleanRemotePeers: PeerUser[] = [];
          for (const rp of remoteInstancePeers) {
            if (rp.id === user.id) {
              if (inheritedSeat === null && typeof rp.seatNumber === 'number') {
                inheritedSeat = rp.seatNumber;
              }
              continue;
            }
            if (rp.instanceId === INSTANCE_ID && !localPeerIds.has(rp.id)) {
              void redisRemoveRoomPeer(roomId, rp.id);
              continue;
            }
            if (!localPeerIds.has(rp.id)) {
              cleanRemotePeers.push(rp);
            }
          }

          // Collect seats currently held by other distinct device connections in this room
          const maxSeatsInRoom = roomId === 'h4' ? 2 : 24;
          const occupiedSeats = new Set<number>();
          if (existingRoom) {
            for (const memberWs of existingRoom) {
              if (memberWs !== ws) {
                const s = clients.get(memberWs)?.userMeta?.seatNumber;
                if (typeof s === 'number' && s >= 1) {
                  occupiedSeats.add(s);
                }
              }
            }
          }
          for (const rp of cleanRemotePeers) {
            if (typeof rp.seatNumber === 'number' && rp.seatNumber >= 1) {
              occupiedSeats.add(rp.seatNumber);
            }
          }

          const preferredSeat =
            typeof user.seatNumber === 'number' && user.seatNumber >= 1 && user.seatNumber <= maxSeatsInRoom
              ? user.seatNumber
              : inheritedSeat !== null && inheritedSeat >= 1 && inheritedSeat <= maxSeatsInRoom
              ? inheritedSeat
              : null;

          let assignedSeat: number | null = preferredSeat;

          if (assignedSeat === null || occupiedSeats.has(assignedSeat)) {
            assignedSeat = null;
            for (let s = 1; s <= maxSeatsInRoom; s++) {
              if (!occupiedSeats.has(s)) {
                assignedSeat = s;
                break;
              }
            }
          }

          // Register in new room
          const clientData: SocketClient = {
            ws,
            userId: user.id,
            roomId,
            isAlive: true,
            userMeta: {
              id: user.id,
              name: user.name || 'ተጠቃሚ',
              avatar: user.avatar || '',
              country: user.country || 'ኢትዮጵያ',
              countryFlag: user.countryFlag || '🇪🇹',
              preferredLang: user.preferredLang || 'am',
              role: user.role || 'ተሳታፊ',
              seatNumber: assignedSeat,
              isMuted: !!user.isMuted,
              isVideoOn: user.isVideoOn !== false,
              isSpeaking: !!user.isSpeaking,
              joinedAt: Date.now()
            }
          };

          clients.set(ws, clientData);
          if (!rooms.has(roomId)) {
            rooms.set(roomId, new Set());
          }
          rooms.get(roomId)!.add(ws);
          void redisUpsertRoomPeer(roomId, clientData.userMeta);

          // Collect all distinct connected device peers in this room (local + Redis remote instances) except this socket's own peerId
          const peersInRoom: PeerUser[] = [];
          const seenPeerIds = new Set<string>();
          const seenPeerSeats = new Set<number>();
          const considerPeer = (meta?: PeerUser) => {
            if (!meta || !meta.id || meta.id === user.id) return;
            if (seenPeerIds.has(meta.id)) return;
            seenPeerIds.add(meta.id);
            const normalizedMeta =
              typeof meta.seatNumber === 'number' && seenPeerSeats.has(meta.seatNumber)
                ? { ...meta, seatNumber: null }
                : meta;
            if (typeof normalizedMeta.seatNumber === 'number') {
              seenPeerSeats.add(normalizedMeta.seatNumber);
            }
            peersInRoom.push(normalizedMeta);
          };

          for (const memberWs of rooms.get(roomId)!) {
            if (memberWs !== ws) {
              considerPeer(clients.get(memberWs)?.userMeta);
            }
          }
          for (const rp of cleanRemotePeers) {
            considerPeer(rp);
          }

          const historyMsgs = await repoGetRoomMessages(roomId, 100).catch(
            () => (store.messagesByRoom[roomId] || []).slice(-100)
          );

          // Send room-state including assigned seat number & recent room message history
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'room-state',
              roomId,
              yourSeatNumber: assignedSeat,
              peers: peersInRoom,
              messages: historyMsgs,
              connectedUsers: clients.size
            }));
          }

          // Broadcast to everyone else in this room that new user joined
          broadcastToRoom(roomId, {
            type: 'user-joined',
            peer: clientData.userMeta
          }, ws);

          broadcastOnlineCount();
          break;
        }

        case 'webrtc-offer': {
          const { targetPeerId, sdp, caller } = payload;
          const sender = clients.get(ws);
          if (!targetPeerId) break;
          sendToPeer(sender?.roomId, String(targetPeerId), {
            type: 'webrtc-offer',
            sdp,
            callerId: caller?.id || sender?.userId,
            caller: caller || sender?.userMeta
          });
          break;
        }

        case 'webrtc-answer': {
          const { targetPeerId, sdp, responderId } = payload;
          const sender = clients.get(ws);
          if (!targetPeerId) break;
          sendToPeer(sender?.roomId, String(targetPeerId), {
            type: 'webrtc-answer',
            sdp,
            responderId: responderId || sender?.userId
          });
          break;
        }

        case 'ice-candidate': {
          const { targetPeerId, candidate } = payload;
          const sender = clients.get(ws);
          if (!targetPeerId) break;
          sendToPeer(sender?.roomId, String(targetPeerId), {
            type: 'ice-candidate',
            candidate,
            senderId: sender?.userId
          });
          break;
        }

        case 'chat-message': {
          const { roomId, message } = payload;
          if (roomId && message) {
            void repoSaveRoomMessage(roomId, message).catch(() => {});

            broadcastToRoom(roomId, {
              type: 'chat-message',
              message
            }, ws);

            // Active Server-Side Auto-Translation: translate immediately for every connected listener's language in this room
            const originalText = typeof message.originalText === 'string' ? message.originalText.trim() : '';
            const srcLang = typeof message.sourceLang === 'string' ? message.sourceLang : 'am';
            const existingTranslations: Record<string, string> = message.translations || {};
            const targetLangSet = new Set<string>();
            const roomSockets = rooms.get(roomId);
            if (roomSockets) {
              for (const memberWs of roomSockets) {
                const peerLang = clients.get(memberWs)?.userMeta?.preferredLang;
                if (peerLang && peerLang !== srcLang && LANG_NAMES[peerLang] && !existingTranslations[peerLang]) {
                  targetLangSet.add(peerLang);
                }
              }
            }

            if (originalText && targetLangSet.size > 0 && geminiClient) {
              const targetList = Array.from(targetLangSet);
              void translateBatchCore(originalText, srcLang, targetList)
                .then((translatedMap) => {
                  const freshKeys = Object.keys(translatedMap).filter((k) => k !== srcLang && translatedMap[k]);
                  if (freshKeys.length === 0) return;
                  void repoUpdateMessageTranslations(roomId, message.id, translatedMap).catch(() => {});
                  broadcastToRoom(roomId, {
                    type: 'chat-translation-update',
                    messageId: message.id,
                    translations: translatedMap
                  });
                })
                .catch(() => {});
            }
          }
          break;
        }

        case 'chat-translation-update': {
          const { roomId, messageId, translations } = payload;
          if (roomId && messageId && translations) {
            void repoUpdateMessageTranslations(roomId, messageId, translations).catch(() => {});
            broadcastToRoom(roomId, {
              type: 'chat-translation-update',
              messageId,
              translations
            });
          }
          break;
        }

        case 'media-toggle': {
          const client = clients.get(ws);
          if (client && client.roomId) {
            if (payload.isMuted !== undefined) client.userMeta.isMuted = payload.isMuted;
            if (payload.isVideoOn !== undefined) client.userMeta.isVideoOn = payload.isVideoOn;
            if (payload.isSpeaking !== undefined) client.userMeta.isSpeaking = payload.isSpeaking;

            if (payload.seatNumber !== undefined) {
              if (payload.seatNumber === null) {
                client.userMeta.seatNumber = null;
              } else {
                const requestedSeat = Number(payload.seatNumber);
                const maxSeatsInRoom = client.roomId === 'h4' ? 2 : 24;
                const roomSockets = rooms.get(client.roomId);
                let holderName: string | null = null;
                if (roomSockets) {
                  for (const memberWs of roomSockets) {
                    if (memberWs !== ws) {
                      const otherMeta = clients.get(memberWs)?.userMeta;
                      if (otherMeta && otherMeta.seatNumber === requestedSeat) {
                        holderName = otherMeta.name || 'ሌላ ተሳታፊ';
                        break;
                      }
                    }
                  }
                }
                if (holderName || requestedSeat < 1 || requestedSeat > maxSeatsInRoom) {
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({
                      type: 'seat-denied',
                      seatNumber: requestedSeat,
                      occupiedBy: holderName || 'የተከለከለ ወንበር',
                      currentSeat: client.userMeta.seatNumber
                    }));
                  }
                  break;
                }
                client.userMeta.seatNumber = requestedSeat;
              }
            }

            void redisUpsertRoomPeer(client.roomId, client.userMeta);
            broadcastToRoom(client.roomId, {
              type: 'peer-media-updated',
              peer: client.userMeta
            });
          }
          break;
        }

        case 'profile-update': {
          const client = clients.get(ws);
          if (client) {
            if (payload.name) client.userMeta.name = String(payload.name);
            if (payload.avatar) client.userMeta.avatar = String(payload.avatar);
            if (payload.role) client.userMeta.role = String(payload.role);
            if (payload.preferredLang) client.userMeta.preferredLang = String(payload.preferredLang);
            if (client.roomId) {
              void redisUpsertRoomPeer(client.roomId, client.userMeta);
              broadcastToRoom(client.roomId, {
                type: 'peer-media-updated',
                peer: client.userMeta
              });
            }
          }
          break;
        }

        case 'language-change': {
          const client = clients.get(ws);
          if (client && payload.preferredLang) {
            client.userMeta.preferredLang = String(payload.preferredLang);
            if (client.roomId) {
              void redisUpsertRoomPeer(client.roomId, client.userMeta);
              broadcastToRoom(client.roomId, {
                type: 'peer-media-updated',
                peer: client.userMeta
              });
            }
          }
          break;
        }

        case 'send-gift': {
          const { roomId, gift, recipientId, senderName } = payload;
          if (roomId) {
            broadcastToRoom(roomId, {
              type: 'gift-received',
              gift,
              recipientId,
              senderName
            });
          }
          break;
        }

        case 'request-relay': {
          const sender = clients.get(ws);
          const { targetPeerId } = payload;
          if (!sender?.userId || !targetPeerId) break;
          sendToPeer(sender.roomId, String(targetPeerId), {
            type: 'relay-requested',
            fromPeerId: sender.userId
          });
          break;
        }

        case 'stop-relay': {
          const sender = clients.get(ws);
          const { targetPeerId } = payload;
          if (!sender?.userId || !targetPeerId) break;
          sendToPeer(sender.roomId, String(targetPeerId), {
            type: 'relay-stopped',
            fromPeerId: sender.userId
          });
          break;
        }

        case 'relay-media-audio': {
          const sender = clients.get(ws);
          if (!sender?.roomId || !sender.userId || !payload.pcm16) break;
          const msgObj = {
            type: 'relay-media-audio',
            peerId: sender.userId,
            pcm16: payload.pcm16,
            sampleRate: Number(payload.sampleRate) || 16000
          };
          const targets: string[] | undefined = Array.isArray(payload.targetPeerIds) ? payload.targetPeerIds : undefined;
          if (targets && targets.length > 0) {
            for (const tid of targets) {
              const targetId = String(tid);
              if (targetId && targetId !== sender.userId) {
                sendToPeer(sender.roomId, targetId, msgObj);
              }
            }
          } else {
            broadcastToRoom(sender.roomId, msgObj, ws);
          }
          break;
        }

        case 'relay-media-video': {
          const sender = clients.get(ws);
          if (!sender?.roomId || !sender.userId || !payload.frame) break;
          const msgObj = {
            type: 'relay-media-video',
            peerId: sender.userId,
            frame: payload.frame
          };
          const targets: string[] | undefined = Array.isArray(payload.targetPeerIds) ? payload.targetPeerIds : undefined;
          if (targets && targets.length > 0) {
            for (const tid of targets) {
              const targetId = String(tid);
              if (targetId && targetId !== sender.userId) {
                sendToPeer(sender.roomId, targetId, msgObj);
              }
            }
          } else {
            broadcastToRoom(sender.roomId, msgObj, ws);
          }
          break;
        }

        case 'media-ready': {
          const sender = clients.get(ws);
          if (sender?.roomId) {
            if (payload.hasAudio !== undefined) sender.userMeta.isMuted = payload.isMuted ?? sender.userMeta.isMuted;
            if (payload.isVideoOn !== undefined) sender.userMeta.isVideoOn = payload.isVideoOn;
            void redisUpsertRoomPeer(sender.roomId, sender.userMeta);
            broadcastToRoom(sender.roomId, {
              type: 'peer-media-ready',
              peerId: sender.userId,
              peer: sender.userMeta,
              hasAudio: !!payload.hasAudio,
              hasVideo: !!payload.hasVideo
            }, ws);
          }
          break;
        }

        case 'house-register': {
          const { houseId, memberRecord } = payload;
          if (houseId && memberRecord?.memberId) {
            void repoUpsertHouseMember(String(houseId), String(memberRecord.memberId), memberRecord).catch(() => {});
          }
          broadcastAll({
            type: 'house-member-registered',
            houseId,
            memberRecord
          });
          break;
        }

        default:
          break;
      }
    } catch (err) {
      console.error('Error handling WebSocket message:', err);
    }
  });

  ws.on('close', () => {
    cleanupSocket(ws);
    broadcastOnlineCount();
  });

  ws.on('error', (err: Error) => {
    const client = clients.get(ws);
    console.warn(`[WebSocket Client Warning] user=${client?.userId || 'unknown'}:`, err.message || err);
  });
});

wss.on('error', (err: Error) => {
  console.error('[WebSocket Server Guard] Global error captured safely:', err.message || err);
});

function findSocketByUserId(userId: string, preferredRoomId?: string): WebSocket | null {
  if (preferredRoomId && rooms.has(preferredRoomId)) {
    for (const ws of rooms.get(preferredRoomId)!) {
      const data = clients.get(ws);
      if (data && data.userId === userId) return ws;
    }
  }
  for (const [ws, data] of clients.entries()) {
    if (data.userId === userId) {
      return ws;
    }
  }
  return null;
}

function localBroadcastToRoom(roomId: string, message: any, excludeWs?: WebSocket) {
  try {
    const room = rooms.get(roomId);
    if (!room) return;
    const data = JSON.stringify(message);
    for (const ws of room) {
      if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(data);
        } catch (sendErr) {
          console.warn('[WebSocket Send Warning]', sendErr);
        }
      }
    }
  } catch (err) {
    console.error('[Broadcast Room Error]', err);
  }
}

function broadcastToRoom(roomId: string, message: any, excludeWs?: WebSocket) {
  localBroadcastToRoom(roomId, message, excludeWs);
  if (redisPub && redisPubReady) {
    try {
      void redisPub
        .publish(
          REDIS_CHANNEL_ROOM,
          JSON.stringify({
            originInstanceId: INSTANCE_ID,
            roomId,
            message
          })
        )
        .catch((err) => {
          console.warn('[Redis Publish Room Warning]', err?.message || err);
        });
    } catch {}
  }
}

function localBroadcastAll(message: any) {
  try {
    const data = JSON.stringify(message);
    for (const [ws] of clients.entries()) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(data);
        } catch (sendErr) {
          console.warn('[WebSocket Broadcast Warning]', sendErr);
        }
      }
    }
  } catch (err) {
    console.error('[Broadcast All Error]', err);
  }
}

function broadcastAll(message: any) {
  localBroadcastAll(message);
  if (redisPub && redisPubReady) {
    try {
      void redisPub
        .publish(
          REDIS_CHANNEL_ALL,
          JSON.stringify({
            originInstanceId: INSTANCE_ID,
            message
          })
        )
        .catch((err) => {
          console.warn('[Redis Publish All Warning]', err?.message || err);
        });
    } catch {}
  }
}

// ---------------------------------------------------------------------------
// SMS OTP Verification Helpers & Endpoints (/api/auth/send-otp, /api/auth/verify-otp)
// ---------------------------------------------------------------------------
interface OtpRecord {
  phoneKey: string;
  otpSalt: string;
  otpHash: string;
  attempts: number;
  requestTimestamps: number[];
  expiresAt: number;
  verifiedTokenHash: string | null;
  verifiedExpiresAt: number | null;
}

const inMemoryOtpStore = new Map<string, OtpRecord>();
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RATE_WINDOW_MS = 10 * 60 * 1000;
const OTP_MAX_REQUESTS_PER_WINDOW = 3;
const OTP_VERIFIED_TOKEN_TTL_MS = 15 * 60 * 1000;

function normalizeOtpPhone(rawPhone: string) {
  const cleanPhone = String(rawPhone || '').trim();
  const stripped = cleanPhone.replace(/[\s\-()]/g, '');
  const digitsOnly = stripped.replace(/\D/g, '');
  const accountKey = stripped.toLowerCase();

  let e164Phone = '';
  if (/^0[79]\d{8}$/.test(digitsOnly)) {
    e164Phone = `+251${digitsOnly.slice(1)}`;
  } else if (/^251[79]\d{8}$/.test(digitsOnly)) {
    e164Phone = `+${digitsOnly}`;
  } else if (stripped.startsWith('+')) {
    e164Phone = `+${digitsOnly}`;
  } else {
    e164Phone = `+${digitsOnly}`;
  }

  const otpKey = e164Phone || accountKey;
  return { cleanPhone, digitsOnly, accountKey, otpKey, e164Phone };
}

function hashOtpSecret(secretValue: string, salt: string): string {
  return crypto.createHmac('sha256', salt).update(secretValue).digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

async function repoGetOtpRecord(phoneKey: string): Promise<OtpRecord | null> {
  if (dbReady && dbPool) {
    const res = await dbPool.query(
      `SELECT phone_key, otp_salt, otp_hash, attempts, request_timestamps, expires_at, verified_token_hash, verified_expires_at
       FROM otp_verifications
       WHERE phone_key = $1
       LIMIT 1`,
      [phoneKey]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      phoneKey: row.phone_key,
      otpSalt: row.otp_salt,
      otpHash: row.otp_hash,
      attempts: Number(row.attempts) || 0,
      requestTimestamps: Array.isArray(row.request_timestamps)
        ? row.request_timestamps.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n))
        : [],
      expiresAt: new Date(row.expires_at).getTime(),
      verifiedTokenHash: row.verified_token_hash || null,
      verifiedExpiresAt: row.verified_expires_at ? new Date(row.verified_expires_at).getTime() : null
    };
  }
  return inMemoryOtpStore.get(phoneKey) || null;
}

async function repoSaveOtpRecord(record: OtpRecord): Promise<void> {
  if (dbReady && dbPool) {
    await dbPool.query(
      `INSERT INTO otp_verifications (
         phone_key, otp_salt, otp_hash, attempts, request_timestamps, expires_at, verified_token_hash, verified_expires_at
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
       ON CONFLICT (phone_key) DO UPDATE SET
         otp_salt = EXCLUDED.otp_salt,
         otp_hash = EXCLUDED.otp_hash,
         attempts = EXCLUDED.attempts,
         request_timestamps = EXCLUDED.request_timestamps,
         expires_at = EXCLUDED.expires_at,
         verified_token_hash = EXCLUDED.verified_token_hash,
         verified_expires_at = EXCLUDED.verified_expires_at`,
      [
        record.phoneKey,
        record.otpSalt,
        record.otpHash,
        record.attempts,
        JSON.stringify(record.requestTimestamps),
        new Date(record.expiresAt).toISOString(),
        record.verifiedTokenHash,
        record.verifiedExpiresAt ? new Date(record.verifiedExpiresAt).toISOString() : null
      ]
    );
    return;
  }
  inMemoryOtpStore.set(record.phoneKey, record);
}

async function repoDeleteOtpRecord(phoneKey: string): Promise<void> {
  inMemoryOtpStore.delete(phoneKey);
  if (dbReady && dbPool) {
    await dbPool.query(`DELETE FROM otp_verifications WHERE phone_key = $1`, [phoneKey]);
  }
}

async function dispatchOtpSms(
  e164Phone: string,
  code: string
): Promise<{ sent: boolean; configured: boolean; provider?: string; error?: string }> {
  const smsBody = `Your Oneworld verification code is: ${code}. Valid for 5 minutes.`;
  const afroKey = (process.env.AFROMESSAGE_API_KEY || '').trim();
  const afroSender = (process.env.AFROMESSAGE_SENDER_ID || '').trim();
  const afroFrom = (process.env.AFROMESSAGE_IDENTIFIER_ID || '').trim();

  const twilioSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = (process.env.TWILIO_PHONE_NUMBER || '').trim();

  const afroConfigured = !!(afroKey && !afroKey.includes('MY_'));
  const twilioConfigured = !!(twilioSid && twilioToken && twilioFrom && !twilioSid.includes('MY_'));

  if (afroConfigured && e164Phone.startsWith('+251')) {
    try {
      const payload: Record<string, string> = {
        to: e164Phone,
        message: smsBody
      };
      if (afroSender) payload.sender = afroSender;
      if (afroFrom) payload.from = afroFrom;

      const resp = await fetch('https://api.afromessage.com/api/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${afroKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
      });
      if (resp.ok) {
        return { sent: true, configured: true, provider: 'afromessage' };
      }
      const errText = await resp.text().catch(() => '');
      console.warn('[AfroMessage SMS Error]', resp.status, errText.slice(0, 200));
      return { sent: false, configured: true, provider: 'afromessage', error: `AfroMessage status ${resp.status}` };
    } catch (err: any) {
      console.warn('[AfroMessage SMS Exception]', err?.message || err);
      return { sent: false, configured: true, provider: 'afromessage', error: err?.message || 'AfroMessage request failed' };
    }
  }

  if (twilioConfigured) {
    try {
      const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const form = new URLSearchParams({
        To: e164Phone,
        From: twilioFrom,
        Body: smsBody
      });
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: form.toString(),
          signal: AbortSignal.timeout(10000)
        }
      );
      if (resp.ok) {
        return { sent: true, configured: true, provider: 'twilio' };
      }
      const errText = await resp.text().catch(() => '');
      console.warn('[Twilio SMS Error]', resp.status, errText.slice(0, 200));
      return { sent: false, configured: true, provider: 'twilio', error: `Twilio status ${resp.status}` };
    } catch (err: any) {
      console.warn('[Twilio SMS Exception]', err?.message || err);
      return { sent: false, configured: true, provider: 'twilio', error: err?.message || 'Twilio request failed' };
    }
  }

  return { sent: false, configured: false };
}

// ---------------------------------------------------------------------------
// Cross-Device Authentication Endpoints (/api/auth/*)
// ---------------------------------------------------------------------------
app.post('/api/auth/send-otp', async (req: Request, res: Response) => {
  try {
    const { phoneNumber } = req.body || {};
    const { cleanPhone, digitsOnly, accountKey, otpKey, e164Phone } = normalizeOtpPhone(String(phoneNumber || ''));

    if (!cleanPhone || cleanPhone.includes('@') || digitsOnly.length < 7 || digitsOnly.length > 15) {
      return res.status(400).json({ error: 'እባክዎ ትክክለኛ ስልክ ቁጥር ብቻ ያስገቡ! (ምሳሌ፡ 0911... ወይም +2519...)' });
    }

    const existing =
      (await repoGetUser(accountKey, cleanPhone.toLowerCase())) ||
      (await repoGetUser(otpKey.toLowerCase()));
    if (existing) {
      return res.status(409).json({ error: 'ይህ ስልክ ቁጥር ቀድሞ ተመዝግቧል። እባክዎ በ"መግቢያ (Sign In)" ይግቡ!' });
    }

    const now = Date.now();
    const prevRecord = await repoGetOtpRecord(otpKey);
    const recentRequests = (prevRecord?.requestTimestamps || []).filter((ts) => now - ts < OTP_RATE_WINDOW_MS);
    if (recentRequests.length >= OTP_MAX_REQUESTS_PER_WINDOW) {
      return res.status(429).json({
        error: 'ከ10 ደቂቃ ውስጥ ከ3 ጊዜ በላይ የማረጋገጫ ኮድ መጠየቅ አይቻልም። እባክዎ ትንሽ ቆይተው ይሞክሩ።'
      });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtpSecret(code, otpSalt);

    await repoSaveOtpRecord({
      phoneKey: otpKey,
      otpSalt,
      otpHash,
      attempts: 0,
      requestTimestamps: [...recentRequests, now],
      expiresAt: now + OTP_TTL_MS,
      verifiedTokenHash: null,
      verifiedExpiresAt: null
    });

    const smsResult = await dispatchOtpSms(e164Phone, code);
    if (smsResult.sent) {
      return res.json({
        ok: true,
        provider: smsResult.provider,
        expiresInSeconds: Math.round(OTP_TTL_MS / 1000)
      });
    }

    const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
    if (!isProd && !smsResult.configured) {
      return res.json({
        ok: true,
        devOtp: code,
        provider: 'dev',
        expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
        notice: 'Development test OTP active.'
      });
    }
    if (isProd && !smsResult.configured) {
      return res.status(503).json({
        error: 'የSMS ማረጋገጫ አገልግሎት ገና አልተዋቀረም። እባክዎ አስተዳዳሪውን ያነጋግሩ።'
      });
    }

    return res.status(502).json({
      error: 'የSMS ማረጋገጫ ኮድ መላክ አልተቻለም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።'
    });
  } catch (err: any) {
    console.error('[Auth Send OTP Error]', err?.message || err);
    return res.status(500).json({ error: 'የማረጋገጫ ኮድ በመላክ ላይ ችግር ተፈጥሯል' });
  }
});

app.post('/api/auth/verify-otp', async (req: Request, res: Response) => {
  try {
    const { phoneNumber, code } = req.body || {};
    const { cleanPhone, digitsOnly, otpKey } = normalizeOtpPhone(String(phoneNumber || ''));
    const cleanCode = String(code || '').trim();

    if (!cleanPhone || cleanPhone.includes('@') || digitsOnly.length < 7 || digitsOnly.length > 15) {
      return res.status(400).json({ error: 'እባክዎ ትክክለኛ ስልክ ቁጥር ያስገቡ!' });
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'እባክዎ ትክክለኛ ባለ 6 አሀዝ ኮድ ያስገቡ!' });
    }

    const record = await repoGetOtpRecord(otpKey);
    const now = Date.now();
    if (!record || !record.otpHash || now > record.expiresAt) {
      return res.status(400).json({
        error: 'የማረጋገጫ ኮዱ ጊዜው አልፎበታል ወይም አልተገኘም። እባክዎ አዲስ ኮድ ይጠይቁ።'
      });
    }
    if (record.attempts >= 5) {
      return res.status(429).json({
        error: 'ብዙ የተሳሳቱ ሙከራዎች ተደርገዋል። እባክዎ አዲስ የማረጋገጫ ኮድ ይጠይቁ።'
      });
    }

    const candidateHash = hashOtpSecret(cleanCode, record.otpSalt);
    if (!safeHexEqual(candidateHash, record.otpHash)) {
      await repoSaveOtpRecord({
        ...record,
        attempts: record.attempts + 1
      });
      return res.status(401).json({
        error: 'ያስገቡት ባለ 6 አሀዝ ኮድ ትክክል አይደለም። እባክዎ እንደገና ያረጋግጡ።'
      });
    }

    const otpToken = crypto.randomBytes(32).toString('hex');
    const verifiedTokenHash = hashOtpSecret(otpToken, record.otpSalt);
    await repoSaveOtpRecord({
      ...record,
      otpHash: '',
      attempts: 0,
      verifiedTokenHash,
      verifiedExpiresAt: now + OTP_VERIFIED_TOKEN_TTL_MS
    });

    return res.json({
      ok: true,
      verified: true,
      otpToken
    });
  } catch (err: any) {
    console.error('[Auth Verify OTP Error]', err?.message || err);
    return res.status(500).json({ error: 'ኮዱን በማረጋገጥ ላይ ችግር ተፈጥሯል' });
  }
});

app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const {
      phoneNumber,
      password,
      fullName,
      gender,
      age,
      nationality,
      address,
      roleTitle,
      avatarUrl,
      otpToken,
      preferredLang,
      acceptedTerms
    } = req.body || {};

    const { cleanPhone, digitsOnly, accountKey, otpKey } = normalizeOtpPhone(String(phoneNumber || ''));

    if (!cleanPhone || cleanPhone.includes('@') || digitsOnly.length < 7 || digitsOnly.length > 15) {
      return res.status(400).json({ error: 'እባክዎ ትክክለኛ ስልክ ቁጥር ብቻ ያስገቡ! (ምሳሌ፡ 0911... ወይም +2519...)' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'የይለፍ ቃል ቢያንስ ከ6 አሀዝ ያላነሰ መሆን አለበት!' });
    }
    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ error: 'እባክዎ ሙሉ ስምዎን ያስገቡ!' });
    }
    const parsedAge = Number(age);
    if (!Number.isFinite(parsedAge) || parsedAge < 18 || parsedAge > 120) {
      return res.status(400).json({ error: 'ይህን መድረክ ለመቀላቀል ቢያንስ 18 ዓመት መሙላት አለበት (18+ required).' });
    }
    if (acceptedTerms !== true) {
      return res.status(400).json({ error: 'እባክዎ የአጠቃቀም ደንብ እና የግላዊነት ፖሊሲን ይቀበሉ (Please accept Terms & Privacy Policy).' });
    }

    const cleanOtpToken = typeof otpToken === 'string' ? otpToken.trim() : '';
    const otpRecord = await repoGetOtpRecord(otpKey);
    const now = Date.now();
    const hasValidOtpToken =
      !!cleanOtpToken &&
      !!otpRecord?.verifiedTokenHash &&
      !!otpRecord?.verifiedExpiresAt &&
      now <= otpRecord.verifiedExpiresAt &&
      safeHexEqual(hashOtpSecret(cleanOtpToken, otpRecord.otpSalt), otpRecord.verifiedTokenHash);

    if (!hasValidOtpToken) {
      return res.status(403).json({
        error: 'እባክዎ መጀመሪያ ስልክ ቁጥርዎን በ6-አሀዝ SMS ኮድ ያረጋግጡ! (Phone verification required.)'
      });
    }

    const existing =
      (await repoGetUser(accountKey, cleanPhone.toLowerCase())) ||
      (await repoGetUser(otpKey.toLowerCase()));
    if (existing) {
      return res.status(409).json({ error: 'ይህ ስልክ ቁጥር ቀድሞ ተመዝግቧል። እባክዎ በ"መግቢያ (Sign In)" ይግቡ!' });
    }

    const { salt, hash } = hashPassword(String(password));
    const uniqueUserId = `USER-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const profile = {
      phoneNumber: cleanPhone,
      fullName: String(fullName).trim(),
      gender: gender || 'ወንድ (Male)',
      age: Number(age) || 26,
      nationality: nationality || 'ኢትዮጵያዊ (Ethiopian)',
      address: String(address || 'ኢትዮጵያ').trim(),
      idNumber: uniqueUserId,
      roleTitle: String(roleTitle || 'የማህበረሰብ አባል').trim(),
      avatarUrl: avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=300&q=80',
      verifiedAt: new Date().toISOString().split('T')[0],
      ...(typeof preferredLang === 'string' && preferredLang ? { preferredLang } : {}),
      isGuest: false
    };

    await repoCreateUser(accountKey, {
      phoneNumber: cleanPhone,
      passwordSalt: salt,
      passwordHash: hash,
      profile,
      balanceETB: 0,
      balanceUSD: 0,
      royaltyPoints: 0,
      createdAt: new Date().toISOString()
    });
    await repoDeleteOtpRecord(otpKey).catch(() => {});
    const sessionToken = await issueSession(res, accountKey, profile, req);

    return res.status(201).json({ status: 'ok', profile, sessionToken });
  } catch (err: any) {
    console.error('[Auth Register Error]', err);
    return res.status(500).json({ error: 'ምዝገባው ላይ ችግር ተፈጥሯል' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const { phoneNumber, password } = req.body || {};
    const cleanPhone = String(phoneNumber || '').trim();
    const normalizedKey = cleanPhone.replace(/[\s\-()]/g, '').toLowerCase();

    const found = await repoGetUser(normalizedKey, cleanPhone.toLowerCase());
    if (!found) {
      return res.status(404).json({ error: 'ይህ ስልክ ቁጥር አልተመዘገበም! እባክዎ መጀመሪያ ይመዝገቡ።' });
    }

    if (!password || !verifyPassword(String(password), found.user.passwordSalt, found.user.passwordHash)) {
      return res.status(401).json({ error: 'የተሳሳተ የይለፍ ቃል ነው! እባክዎ ትክክለኛ የይለፍ ቃል ያስገቡ።' });
    }

    const sessionToken = await issueSession(res, found.key, found.user.profile, req);
    return res.json({ status: 'ok', profile: { ...found.user.profile, isGuest: false }, sessionToken });
  } catch (err: any) {
    console.error('[Auth Login Error]', err);
    return res.status(500).json({ error: 'መግቢያው ላይ ችግር ተፈጥሯል' });
  }
});

app.get('/api/auth/session', async (req: Request, res: Response) => {
  try {
    const token = extractSessionToken(req);
    if (!token) {
      return res.status(200).json({ status: 'unauthenticated', authenticated: false });
    }
    const sess = await repoGetSession(token);
    if (!sess) {
      return res.status(200).json({ status: 'unauthenticated', authenticated: false });
    }
    return res.json({
      status: 'ok',
      authenticated: true,
      profile: { ...sess.profile, isGuest: false },
      sessionToken: token
    });
  } catch {
    return res.status(200).json({ status: 'unauthenticated', authenticated: false });
  }
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  try {
    const token = extractSessionToken(req);
    if (token) {
      await repoDeleteSession(token);
    }
    const isSecure = isHttpsRequest(req);
    res.setHeader(
      'Set-Cookie',
      `ow_sid=; Path=/; Max-Age=0; HttpOnly; ${isSecure ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax'}`
    );
    return res.json({ status: 'ok' });
  } catch {
    return res.json({ status: 'ok' });
  }
});

app.put('/api/auth/profile', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const authSess = (req as any).authSession;
    const {
      currentPhoneNumber,
      idNumber,
      phoneNumber,
      fullName,
      gender,
      age,
      nationality,
      address,
      roleTitle,
      avatarUrl,
      newPassword
    } = req.body || {};

    const cleanNewPhone = String(phoneNumber || '').trim();
    const digitsOnly = cleanNewPhone.replace(/\D/g, '');
    const newAccountKey = cleanNewPhone.replace(/[\s\-()]/g, '').toLowerCase();

    if (!cleanNewPhone || cleanNewPhone.includes('@') || digitsOnly.length < 7 || digitsOnly.length > 15) {
      return res.status(400).json({ error: 'እባክዎ ትክክለኛ ስልክ ቁጥር ብቻ ያስገቡ! (ምሳሌ፡ 0911... ወይም +2519...)' });
    }
    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ error: 'እባክዎ ሙሉ ስምዎን ያስገቡ!' });
    }
    if (newPassword && String(newPassword).length < 6) {
      return res.status(400).json({ error: 'አዲሱ የይለፍ ቃል ቢያንስ ከ6 አሀዝ ያላነሰ መሆን አለበት!' });
    }

    const oldPhoneClean = String(currentPhoneNumber || cleanNewPhone).trim();
    const oldAccountKey = oldPhoneClean.replace(/[\s\-()]/g, '').toLowerCase();

    let found = await repoGetUser(authSess.userKey);
    if (!found) {
      found = await repoGetUser(oldAccountKey, oldPhoneClean.toLowerCase());
    }
    if (!found && idNumber) {
      found = await repoFindUserByIdNumber(String(idNumber));
    }

    if (found && found.key !== authSess.userKey && found.user.profile?.idNumber !== authSess.profile?.idNumber) {
      return res.status(403).json({ error: 'Forbidden: cannot modify another user profile.' });
    }

    const foundKey = found?.key || authSess.userKey;
    const existingRecord = found?.user || null;

    if (newAccountKey !== foundKey) {
      const collision = await repoGetUser(newAccountKey);
      if (collision && collision.user.profile?.idNumber !== (existingRecord?.profile?.idNumber || idNumber)) {
        return res.status(409).json({ error: 'ይህ አዲስ ስልክ ቁጥር በሌላ ተጠቃሚ ቀድሞ ተይዟል!' });
      }
    }

    const resolvedId = existingRecord?.profile?.idNumber || idNumber || `USER-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const updatedProfile = {
      phoneNumber: cleanNewPhone,
      fullName: String(fullName).trim(),
      gender: gender || existingRecord?.profile?.gender || 'ወንድ (Male)',
      age: Number(age) || existingRecord?.profile?.age || 26,
      nationality: nationality || existingRecord?.profile?.nationality || 'ኢትዮጵያዊ (Ethiopian)',
      address: String(address || existingRecord?.profile?.address || 'ኢትዮጵያ').trim(),
      idNumber: resolvedId,
      roleTitle: String(roleTitle || existingRecord?.profile?.roleTitle || 'የማህበረሰብ አባል').trim(),
      avatarUrl: avatarUrl || existingRecord?.profile?.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=300&q=80',
      verifiedAt: existingRecord?.profile?.verifiedAt || new Date().toISOString().split('T')[0],
      isGuest: false
    };

    let passwordSalt = existingRecord?.passwordSalt || '';
    let passwordHash = existingRecord?.passwordHash || '';
    if (newPassword && String(newPassword).length >= 6) {
      const hashed = hashPassword(String(newPassword));
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
    } else if (!passwordSalt || !passwordHash) {
      const hashed = hashPassword(crypto.randomBytes(12).toString('hex'));
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
    }

    await repoUpdateUserProfile(foundKey, newAccountKey, {
      phoneNumber: cleanNewPhone,
      passwordSalt,
      passwordHash,
      profile: updatedProfile,
      balanceETB: existingRecord?.balanceETB || 0,
      balanceUSD: existingRecord?.balanceUSD || 0,
      royaltyPoints: existingRecord?.royaltyPoints || 0,
      createdAt: existingRecord?.createdAt || new Date().toISOString()
    });

    // Update live WebSocket metadata across all connected devices for this user
    for (const [, client] of clients.entries()) {
      if (isSameAccountUser(client.userId, updatedProfile.idNumber)) {
        client.userMeta.name = updatedProfile.fullName;
        client.userMeta.avatar = updatedProfile.avatarUrl;
        client.userMeta.role = updatedProfile.roleTitle;
        if (client.roomId) {
          broadcastToRoom(client.roomId, {
            type: 'peer-media-updated',
            peer: client.userMeta
          }, client.ws);
        }
      }
    }

    const sessionToken = await issueSession(res, newAccountKey, updatedProfile, req);
    return res.json({ status: 'ok', profile: updatedProfile, sessionToken });
  } catch (err: any) {
    console.error('[Auth Profile Update Error]', err);
    return res.status(500).json({ error: 'ፕሮፋይሉን በማስተካከል ላይ ችግር ተፈጥሯል' });
  }
});

// ---------------------------------------------------------------------------
// Server-Verified Financial Wallet Endpoints (/api/wallet*)
// Enforces 70% Creator/Member Share / 30% Platform, Gateway & Architect Reserve (configured via P2P_CBE_ACCOUNT)
// ---------------------------------------------------------------------------
app.get('/api/wallet', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    const wallet = await repoGetWallet(sess.userKey);
    return res.json({ status: 'ok', wallet });
  } catch (err: any) {
    console.error('[Wallet Get Error]', err?.message || err);
    return res.status(500).json({ error: 'Failed to load authoritative wallet state.' });
  }
});

// Self-Serve Account Deletion (GDPR / Play Store / App Store Compliance)
app.delete('/api/auth/account', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    await repoDeleteUserAccount(sess.userKey);
    res.clearCookie('ow_session', { path: '/' });
    return res.json({ status: 'deleted' });
  } catch (err: any) {
    console.error('[Account Delete Error]', err?.message || err);
    return res.status(500).json({ error: 'Failed to delete account.' });
  }
});

// Public Non-Sensitive Config (dynamic FX rate, support email, unlimited translation confirmation)
app.get('/api/config/public', (_req: Request, res: Response) => {
  return res.json({
    etbPerUsd: getEtbPerUsd(),
    owcPerUsd: 1000,
    etbPerOwc: getEtbPerOwc(),
    supportEmail: getSupportEmail(),
    unlimitedTranslation: true
  });
});

// Authenticated Direct P2P Payment Instructions (prevents hardcoding personal banking info in client JS)
app.get('/api/wallet/p2p-instructions', requireUserAuth, (_req: Request, res: Response) => {
  const cbeAccount = String(process.env.P2P_CBE_ACCOUNT || '').trim();
  const cbeName = String(process.env.P2P_CBE_NAME || 'Oneworld Platform').trim();
  const telebirrPhone = String(process.env.P2P_TELEBIRR_PHONE || '').trim();
  const telebirrName = String(process.env.P2P_TELEBIRR_NAME || 'Oneworld Platform').trim();
  return res.json({
    configured: Boolean(cbeAccount || telebirrPhone),
    cbeAccount,
    cbeName,
    telebirrPhone,
    telebirrName,
    supportEmail: getSupportEmail()
  });
});

// Atomic Gift Transfer (bonus coins consumed first & never convert into withdrawable creator cash!)
app.post('/api/gifts/send', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    const { recipientId, coinsOWC, giftName = 'Gift' } = req.body || {};
    const cost = Math.round(Number(coinsOWC) || 0);
    if (!Number.isFinite(cost) || cost < 1 || cost > 1_000_000) {
      return res.status(400).json({ error: 'Invalid gift amount.' });
    }
    const cleanRecipient = String(recipientId || '').trim();
    const etbPerOwc = getEtbPerOwc();

    if (dbReady && dbPool) {
      const client = await dbPool.connect();
      try {
        await client.query('BEGIN');
        const senderRes = await client.query(
          `SELECT balance_owc, bonus_owc, balance_etb FROM users WHERE phone_number = $1 FOR UPDATE`,
          [sess.userKey]
        );
        if (senderRes.rows.length === 0) {
          await client.query('ROLLBACK');
          return res.status(404).json({ error: 'Sender account not found.' });
        }
        const curBal = Number(senderRes.rows[0].balance_owc) || 0;
        const curBonus = Math.max(0, Math.min(curBal, Number(senderRes.rows[0].bonus_owc) || 0));
        if (curBal < cost) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'በቂ OWC ሳንቲም የለዎትም (Insufficient OWC balance).' });
        }
        const bonusUsed = Math.min(curBonus, cost);
        const paidUsed = cost - bonusUsed;
        const nextBal = curBal - cost;
        const nextBonus = curBonus - bonusUsed;
        await client.query(
          `UPDATE users SET balance_owc = $1, bonus_owc = $2, balance_etb = $3, balance_usd = $4 WHERE phone_number = $5`,
          [nextBal, nextBonus, Math.round(nextBal * etbPerOwc), Number((nextBal / 1000).toFixed(2)), sess.userKey]
        );
        if (cleanRecipient && paidUsed > 0) {
          const recRes = await client.query(
            `SELECT phone_number FROM users
             WHERE phone_number = $1 OR UPPER(COALESCE(profile_json->>'idNumber', '')) = $2 OR UPPER(COALESCE(referral_code, '')) = $2
             LIMIT 1 FOR UPDATE`,
            [cleanRecipient.replace(/[\s\-()]/g, '').toLowerCase(), cleanRecipient.toUpperCase()]
          );
          if (recRes.rows.length > 0 && recRes.rows[0].phone_number !== sess.userKey) {
            await client.query(
              `UPDATE users SET earned_gift_owc = earned_gift_owc + $1 WHERE phone_number = $2`,
              [paidUsed, recRes.rows[0].phone_number]
            );
          }
        }
        const auditGross = Math.max(1, Math.round(paidUsed * etbPerOwc));
        if (paidUsed > 0) {
          const txId = `GFT-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          await client.query(
            `INSERT INTO audit_transactions (id, timestamp, source, gateway, gross_etb, member_share_etb, bank_reserve_etb, developer_share_etb, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'SETTLED')`,
            [
              txId,
              new Date().toISOString().replace('T', ' ').slice(0, 19),
              `Gift: ${String(giftName).slice(0, 60)}`,
              'Oneworld Gift Engine',
              auditGross,
              Math.round(auditGross * 0.70),
              Math.round(auditGross * 0.15),
              Math.round(auditGross * 0.15)
            ]
          );
        }
        await client.query('COMMIT');
        const wallet = await repoGetWallet(sess.userKey);
        return res.json({ status: 'ok', wallet, paidCoinsSent: paidUsed, bonusCoinsSent: bonusUsed });
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    const sender = store.users[sess.userKey];
    if (!sender) return res.status(404).json({ error: 'Sender account not found.' });
    const curBal = Number(sender.balanceOWC) || 0;
    const curBonus = Math.max(0, Math.min(curBal, Number(sender.bonusOWC) || 0));
    if (curBal < cost) {
      return res.status(409).json({ error: 'በቂ OWC ሳንቲም የለዎትም (Insufficient OWC balance).' });
    }
    const bonusUsed = Math.min(curBonus, cost);
    const paidUsed = cost - bonusUsed;
    sender.balanceOWC = curBal - cost;
    sender.bonusOWC = curBonus - bonusUsed;
    sender.balanceETB = Math.round(sender.balanceOWC * etbPerOwc);
    sender.balanceUSD = Number((sender.balanceOWC / 1000).toFixed(2));
    if (cleanRecipient && paidUsed > 0) {
      const upper = cleanRecipient.toUpperCase();
      const normPhone = cleanRecipient.replace(/[\s\-()]/g, '').toLowerCase();
      for (const [k, cand] of Object.entries(store.users)) {
        if (k === sess.userKey) continue;
        const candId = String(cand.profile?.idNumber || '').toUpperCase();
        const candRef = String(cand.referralCode || '').toUpperCase();
        if (k.toLowerCase() === normPhone || candId === upper || candRef === upper) {
          cand.earnedGiftOWC = (Number(cand.earnedGiftOWC) || 0) + paidUsed;
          break;
        }
      }
    }
    if (paidUsed > 0) {
      const auditGross = Math.max(1, Math.round(paidUsed * etbPerOwc));
      store.auditTransactions = [
        {
          id: `GFT-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          source: `Gift: ${String(giftName).slice(0, 60)}`,
          gateway: 'Oneworld Gift Engine',
          grossETB: auditGross,
          memberShareETB: Math.round(auditGross * 0.70),
          bankReserveETB: Math.round(auditGross * 0.15),
          developerShareETB: Math.round(auditGross * 0.15),
          status: 'SETTLED' as const
        },
        ...store.auditTransactions
      ].slice(0, 200);
    }
    schedulePersist();
    const wallet = await repoGetWallet(sess.userKey);
    return res.json({ status: 'ok', wallet, paidCoinsSent: paidUsed, bonusCoinsSent: bonusUsed });
  } catch (err: any) {
    console.error('[Gift Send Error]', err?.message || err);
    return res.status(500).json({ error: 'Gift transfer failed.' });
  }
});

// Server-Side Safety Blocklist Sync
app.get('/api/safety/blocks', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const blockedIds = await repoGetUserBlocks(sess.userKey);
  return res.json({ status: 'ok', blockedIds });
});

app.post('/api/safety/blocks', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const targetId = String(req.body?.targetId || '').trim();
  if (!targetId) return res.status(400).json({ error: 'targetId is required.' });
  const blockedIds = await repoAddUserBlock(sess.userKey, targetId);
  return res.json({ status: 'ok', blockedIds });
});

app.delete('/api/safety/blocks/:targetId', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const blockedIds = await repoRemoveUserBlock(sess.userKey, String(req.params.targetId || ''));
  return res.json({ status: 'ok', blockedIds });
});

app.post('/api/wallet/transaction', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    const {
      type,
      amount = 0,
      points = 0,
      coinsOWC = 0,
      packageId,
      vipTier,
      source = 'Oneworld Wallet',
      gateway = 'Oneworld Ledger'
    } = req.body || {};

    if (typeof type !== 'string') {
      return res.status(400).json({ error: 'Transaction type is required.' });
    }
    // Strictly prohibit clients from minting coins, VIP, gifts, royalties, or splits directly.
    const privilegedTypes = new Set([
      'deposit',
      'buy_coins',
      'subscribe_vip',
      'earn_gift',
      'add_royalty',
      'credit_split',
      'creator_withdraw'
    ]);
    if (privilegedTypes.has(type)) {
      return res.status(403).json({
        error: 'Direct client credits are disabled. Use verified checkout, /api/gifts/send, or /api/wallet/creator-withdraw.'
      });
    }
    const numAmount = Number(amount);
    const numPoints = Number(points);
    const numCoins = Number(coinsOWC);
    if (!Number.isFinite(numAmount) || numAmount < 0 || numAmount > 10_000_000) {
      return res.status(400).json({ error: 'Invalid transaction amount.' });
    }
    if (!Number.isFinite(numPoints) || numPoints < 0 || numPoints > 1_000_000) {
      return res.status(400).json({ error: 'Invalid points amount.' });
    }
    if (!Number.isFinite(numCoins) || numCoins < 0 || numCoins > 10_000_000) {
      return res.status(400).json({ error: 'Invalid OWC coins amount.' });
    }

    const result = await repoApplyWalletTransaction({
      userKey: sess.userKey,
      type: type as WalletTxType,
      amount: numAmount,
      points: numPoints,
      coinsOWC: numCoins,
      packageId: typeof packageId === 'string' ? packageId : undefined,
      vipTier: vipTier === 'plus' || vipTier === 'vip' ? vipTier : undefined,
      source: String(source).slice(0, 120),
      gateway: String(gateway).slice(0, 80)
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ status: 'ok', wallet: result.wallet, transaction: result.transaction });
  } catch (err: any) {
    console.error('[Wallet Transaction Error]', err?.message || err);
    return res.status(500).json({ error: 'Wallet transaction failed.' });
  }
});

// Multi-Region Checkout Endpoint (Chapa / Lemon Squeezy / Stripe / PayPal / NOWPayments / Direct P2P)
app.post('/api/wallet/checkout', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    const {
      itemType,
      packageId,
      vipTier,
      gateway = 'chapa',
      subMethod = 'telebirr',
      receiptRef = '',
      simulatedTest = false
    } = req.body || {};

    if (itemType !== 'coins' && itemType !== 'vip') {
      return res.status(400).json({ error: 'Invalid checkout itemType.' });
    }
    if (
      gateway !== 'chapa' &&
      gateway !== 'lemonsqueezy' &&
      gateway !== 'nowpayments' &&
      gateway !== 'direct_p2p'
    ) {
      return res.status(400).json({ error: 'Unsupported payment gateway.' });
    }

    const normalizedVipTier: 'plus' | 'vip' | undefined =
      vipTier === 'plus' ? 'plus' : vipTier === 'vip' ? 'vip' : undefined;
    const pkg =
      itemType === 'coins' &&
      typeof packageId === 'string' &&
      Object.prototype.hasOwnProperty.call(AUTHORITATIVE_COIN_PACKAGES, packageId)
        ? AUTHORITATIVE_COIN_PACKAGES[packageId]
        : undefined;
    const plan = itemType === 'vip' && normalizedVipTier ? AUTHORITATIVE_VIP_PLANS[normalizedVipTier] : undefined;
    if (!pkg && !plan) {
      return res.status(400).json({ error: 'Invalid package or subscription tier.' });
    }

    const cleanReceiptRef = String(receiptRef || '').trim().slice(0, 64);
    const gatewayLabel =
      gateway === 'chapa'
        ? `Chapa (${String(subMethod).slice(0, 24)})`
        : gateway === 'lemonsqueezy'
        ? `International (${String(subMethod).slice(0, 24)})`
        : gateway === 'nowpayments'
        ? `NOWPayments Crypto (${String(subMethod).slice(0, 24)})`
        : `Direct P2P (${String(subMethod).slice(0, 24)}${cleanReceiptRef ? ` · Ref: ${cleanReceiptRef}` : ''})`;

    if (simulatedTest && process.env.NODE_ENV === 'production') {
      return res.status(403).json({
        error: 'Simulated test checkout is disabled in production.'
      });
    }

    if (gateway === 'direct_p2p') {
      if (cleanReceiptRef.length < 3) {
        return res.status(400).json({
          error: 'Direct P2P payment requires a valid transaction receipt reference (receiptRef).'
        });
      }
      const grossETB = pkg ? pkg.priceETB : plan!.priceETB;
      const txId = `P2P-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const pendingTx: StoredAuditTx = {
        id: txId,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        source: `Direct P2P Pending Audit (${sess.userKey}): ${pkg ? pkg.label : plan!.label}`,
        gateway: gatewayLabel,
        grossETB,
        memberShareETB: Math.round(grossETB * 0.70),
        bankReserveETB: Math.round(grossETB * 0.15),
        developerShareETB: Math.round(grossETB * 0.15),
        status: 'PROCESSING'
      };
      const pendingOrder: StoredPendingP2pOrder = {
        txId,
        userKey: sess.userKey,
        itemType,
        packageId: pkg ? packageId : undefined,
        vipTier: plan ? plan.vipTier : undefined,
        coinsOWC: pkg ? pkg.totalCoins : 0,
        grossETB,
        gateway: gatewayLabel,
        receiptRef: cleanReceiptRef,
        status: 'PROCESSING',
        createdAt: new Date().toISOString()
      };
      await Promise.all([
        repoInsertAuditTransaction(pendingTx),
        repoSavePendingP2pOrder(pendingOrder)
      ]);
      const wallet = await repoGetWallet(sess.userKey);
      return res.status(202).json({
        status: 'pending_verification',
        message: 'Direct P2P payment receipt recorded as PROCESSING and is awaiting admin verification before OWC/VIP is credited.',
        transaction: pendingTx,
        wallet
      });
    }

    if (simulatedTest) {
      const result = await repoApplyWalletTransaction({
        userKey: sess.userKey,
        type: pkg ? 'buy_coins' : 'subscribe_vip',
        amount: pkg ? pkg.priceETB : plan!.priceETB,
        coinsOWC: pkg ? pkg.totalCoins : 0,
        packageId: pkg ? packageId : undefined,
        vipTier: plan ? plan.vipTier : undefined,
        source: pkg ? `Coin Top-Up: ${pkg.label}` : `VIP Subscription: ${plan!.label}`,
        gateway: `Test Checkout · ${gatewayLabel}`
      });

      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({
        status: 'completed',
        wallet: result.wallet,
        transaction: result.transaction,
        meta: result.meta
      });
    }

    // Live payment initialization (never credits OWC/VIP until webhook/capture verification)
    const appUrl = process.env.APP_URL || `http://localhost:${PORT}`;
    const priceETB = pkg ? pkg.priceETB : plan!.priceETB;
    const priceUSD = pkg ? pkg.priceUSD : plan!.priceUSD;
    const coinsOWC = pkg ? pkg.totalCoins : 0;

    if (gateway === 'chapa') {
      const chapaSecretKey = (process.env.CHAPA_SECRET_KEY || '').trim();
      const isChapaConfigured = Boolean(
        chapaSecretKey && !chapaSecretKey.includes('MY_') && !chapaSecretKey.includes('TEST_XXXX')
      );
      if (!isChapaConfigured) {
        return res.status(503).json({
          error: 'Chapa live gateway is not configured on the server. Use Direct P2P or Test Mode in sandbox.'
        });
      }
      const reference = `ow-chapa-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const response = await fetch('https://api.chapa.co/v1/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${chapaSecretKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: String(priceETB),
          currency: 'ETB',
          email: 'member@oneworld.org',
          first_name: (sess.profile?.fullName || 'Oneworld').split(' ')[0],
          last_name: (sess.profile?.fullName || 'Member').split(' ').slice(1).join(' ') || 'Member',
          tx_ref: reference,
          callback_url: `${appUrl}/api/payments/chapa/webhook`,
          return_url: `${appUrl}/?status=success&tx_ref=${reference}`,
          customization: {
            title: 'Oneworld Coins & VIP',
            description: pkg ? pkg.label : plan!.label
          }
        })
      });
      const chapaData = await response.json().catch(() => ({}));
      if (response.ok && chapaData?.data?.checkout_url) {
        store.pendingPaymentRefs[reference] = sess.userKey;
        await repoSavePendingGatewayOrder({
          orderId: reference,
          provider: 'chapa',
          userKey: sess.userKey,
          itemType,
          packageId: pkg ? packageId : undefined,
          vipTier: plan ? plan.vipTier : undefined,
          coinsOWC,
          grossETB: priceETB,
          grossUSD: priceUSD,
          status: 'PENDING',
          createdAt: new Date().toISOString()
        });
        return res.json({ status: 'redirect', checkoutUrl: chapaData.data.checkout_url, reference });
      }
      return res.status(502).json({ error: 'Chapa checkout initialization failed. Please try again.' });
    }

    if (gateway === 'lemonsqueezy') {
      if (subMethod === 'paypal') {
        const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
        const clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();
        if (!clientId || !clientSecret) {
          return res.status(503).json({
            error: 'PayPal credentials are not configured on the server.'
          });
        }
        const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
        const base = process.env.NODE_ENV === 'production' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
        const tokenRes = await fetch(`${base}/v1/oauth2/token`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: 'grant_type=client_credentials'
        });
        const tokenData: any = await tokenRes.json().catch(() => ({}));
        if (!tokenData.access_token) {
          return res.status(502).json({ error: 'PayPal authentication failed.' });
        }
        const orderRes = await fetch(`${base}/v2/checkout/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            intent: 'CAPTURE',
            purchase_units: [
              {
                description: pkg ? pkg.label : plan!.label,
                amount: { currency_code: 'USD', value: priceUSD.toFixed(2) }
              }
            ],
            application_context: {
              return_url: `${appUrl}/?paypal=approved`,
              cancel_url: `${appUrl}/?paypal=cancelled`
            }
          })
        });
        const orderData: any = await orderRes.json().catch(() => ({}));
        if (!orderRes.ok || !orderData?.id) {
          return res.status(502).json({ error: 'PayPal order initialization failed.' });
        }
        const approveLink = Array.isArray(orderData.links)
          ? orderData.links.find((l: any) => l?.rel === 'approve')?.href
          : undefined;
        await repoSavePendingGatewayOrder({
          orderId: String(orderData.id),
          provider: 'paypal',
          userKey: sess.userKey,
          itemType,
          packageId: pkg ? packageId : undefined,
          vipTier: plan ? plan.vipTier : undefined,
          coinsOWC,
          grossETB: priceETB,
          grossUSD: priceUSD,
          status: 'PENDING',
          createdAt: new Date().toISOString()
        });
        return res.json({
          status: 'paypal_order',
          orderId: String(orderData.id),
          approveUrl: approveLink || null,
          reference: String(orderData.id)
        });
      }

      const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
      if (stripeKey && !stripeKey.includes('MY_')) {
        const reference = `ow-stripe-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const params = new URLSearchParams({
          mode: 'payment',
          success_url: `${appUrl}/?status=success&tx_ref=${reference}`,
          cancel_url: `${appUrl}/?status=cancelled&tx_ref=${reference}`,
          'line_items[0][quantity]': '1',
          'line_items[0][price_data][currency]': 'usd',
          'line_items[0][price_data][unit_amount]': String(Math.round(priceUSD * 100)),
          'line_items[0][price_data][product_data][name]': pkg ? pkg.label : plan!.label,
          'metadata[order_ref]': reference,
          'metadata[user_key]': sess.userKey,
          'metadata[item_type]': itemType,
          ...(pkg ? { 'metadata[package_id]': packageId } : {}),
          ...(plan ? { 'metadata[vip_tier]': plan.vipTier } : {})
        });
        const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeKey}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: params.toString()
        });
        const stripeData: any = await stripeRes.json().catch(() => ({}));
        if (stripeRes.ok && stripeData?.url) {
          await repoSavePendingGatewayOrder({
            orderId: reference,
            provider: 'stripe',
            userKey: sess.userKey,
            itemType,
            packageId: pkg ? packageId : undefined,
            vipTier: plan ? plan.vipTier : undefined,
            coinsOWC,
            grossETB: priceETB,
            grossUSD: priceUSD,
            status: 'PENDING',
            createdAt: new Date().toISOString()
          });
          return res.json({ status: 'redirect', checkoutUrl: stripeData.url, reference });
        }
        return res.status(502).json({ error: 'Stripe checkout initialization failed.' });
      }

      const lemonStoreUrl = (process.env.VITE_LEMONSQUEEZY_STORE_URL || '').trim();
      const lemonWebhookSecret = (process.env.LEMONSQUEEZY_WEBHOOK_SECRET || '').trim();
      if (lemonWebhookSecret && !lemonWebhookSecret.includes('MY_') && /^https:\/\/[a-z0-9.-]+/i.test(lemonStoreUrl)) {
        const reference = `ow-ls-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        await repoSavePendingGatewayOrder({
          orderId: reference,
          provider: 'lemonsqueezy',
          userKey: sess.userKey,
          itemType,
          packageId: pkg ? packageId : undefined,
          vipTier: plan ? plan.vipTier : undefined,
          coinsOWC,
          grossETB: priceETB,
          grossUSD: priceUSD,
          status: 'PENDING',
          createdAt: new Date().toISOString()
        });
        const sep = lemonStoreUrl.includes('?') ? '&' : '?';
        const checkoutUrl = `${lemonStoreUrl}${sep}checkout[custom][order_ref]=${encodeURIComponent(reference)}`;
        return res.json({ status: 'redirect', checkoutUrl, reference });
      }

      return res.status(503).json({
        error: 'International gateway keys (Stripe, PayPal, or Lemon Squeezy) are not configured on the server.'
      });
    }

    if (gateway === 'nowpayments') {
      const npApiKey = (process.env.NOWPAYMENTS_API_KEY || '').trim();
      if (!npApiKey || npApiKey.includes('MY_')) {
        return res.status(503).json({
          error: 'NOWPayments API key is not configured on the server.'
        });
      }
      const reference = `ow-np-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const npRes = await fetch('https://api.nowpayments.io/v1/invoice', {
        method: 'POST',
        headers: {
          'x-api-key': npApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          price_amount: priceUSD,
          price_currency: 'usd',
          pay_currency: subMethod === 'btc' ? 'btc' : 'usdttrc20',
          order_id: reference,
          order_description: pkg ? pkg.label : plan!.label,
          ipn_callback_url: `${appUrl}/api/payments/nowpayments/webhook`,
          success_url: `${appUrl}/?status=success&tx_ref=${reference}`,
          cancel_url: `${appUrl}/?status=cancelled&tx_ref=${reference}`
        })
      });
      const npData: any = await npRes.json().catch(() => ({}));
      if (npRes.ok && npData?.invoice_url) {
        await repoSavePendingGatewayOrder({
          orderId: reference,
          provider: 'nowpayments',
          userKey: sess.userKey,
          itemType,
          packageId: pkg ? packageId : undefined,
          vipTier: plan ? plan.vipTier : undefined,
          coinsOWC,
          grossETB: priceETB,
          grossUSD: priceUSD,
          status: 'PENDING',
          createdAt: new Date().toISOString()
        });
        return res.json({ status: 'redirect', checkoutUrl: npData.invoice_url, reference });
      }
      return res.status(502).json({ error: 'NOWPayments invoice creation failed.' });
    }

    return res.status(400).json({ error: 'Unable to initiate checkout.' });
  } catch (err: any) {
    console.error('[Wallet Checkout Error]', err?.message || err);
    return res.status(500).json({ error: 'Checkout processing failed.' });
  }
});

// 24/7 Anytime Creator Payout Endpoint (Dynamic Performance Tiers 70/75/80 + Optional Co-Host Split, Min 10,000 OWC, Max 1x/24h, Max 500,000 OWC/24h)
app.post('/api/wallet/creator-withdraw', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    const {
      coinsOWC,
      method,
      accountDetail,
      currency = 'ETB',
      coHostAccount = '',
      coHostPercent = 0
    } = req.body || {};
    const numCoins = Math.round(Number(coinsOWC) || 0);
    if (!Number.isFinite(numCoins) || numCoins < 10000) {
      return res.status(400).json({ error: 'Minimum withdrawal is 10,000 OWC ($10 USD / 1,200 ETB).' });
    }
    if (numCoins > 500000) {
      return res.status(400).json({ error: 'Maximum daily creator withdrawal limit is 500,000 OWC ($500) per 24 hours.' });
    }
    if (method !== 'telebirr' && method !== 'ethiopian_bank' && method !== 'payoneer') {
      return res.status(400).json({ error: 'Invalid payout method.' });
    }
    const cleanAccount = String(accountDetail || '').trim();
    if (cleanAccount.length < 4 || cleanAccount.length > 100) {
      return res.status(400).json({ error: 'Please provide a valid payout account or phone number.' });
    }

    const cleanCoHost = String(coHostAccount || '').trim().slice(0, 80);
    const numCoHostPct = Math.max(0, Math.min(25, Math.round(Number(coHostPercent) || 0)));
    const sourceSuffix =
      cleanCoHost && numCoHostPct > 0
        ? ` + Co-Host ${numCoHostPct}% -> ${cleanCoHost}`
        : '';

    const result = await repoApplyWalletTransaction({
      userKey: sess.userKey,
      type: 'creator_withdraw',
      amount: Math.round(numCoins * getEtbPerOwc()),
      coinsOWC: numCoins,
      coHostAccount: cleanCoHost || undefined,
      coHostPercent: numCoHostPct || undefined,
      source: `Creator Payout (${cleanAccount}${sourceSuffix})`,
      gateway: `${String(method)} (${String(currency)})`
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    if (result.transaction) {
      await repoSavePendingPayout({
        txId: result.transaction.id,
        userKey: sess.userKey,
        coinsOWC: numCoins,
        grossETB: result.transaction.grossETB,
        creatorShareETB: result.transaction.memberShareETB,
        creatorPercent: result.meta?.creatorPercent || 70,
        method,
        accountDetail: cleanAccount,
        currency: String(currency).slice(0, 12),
        status: 'PROCESSING',
        createdAt: new Date().toISOString()
      });
    }
    return res.json({
      status: 'pending_review',
      message: 'Withdrawal request queued for admin verification and payout within 24 hours.',
      wallet: result.wallet,
      transaction: result.transaction,
      meta: result.meta
    });
  } catch (err: any) {
    console.error('[Creator Withdraw Error]', err?.message || err);
    return res.status(500).json({ error: 'Creator withdrawal request failed.' });
  }
});

// Referral Commission Binding (5% from Platform 30% Share for 90 Days)
app.post('/api/wallet/referral/bind', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    const rawCode = String(req.body?.code || '').trim();
    if (!rawCode || rawCode.length < 3 || rawCode.length > 80) {
      return res.status(400).json({ error: 'እባክዎ ትክክለኛ የግብዣ ኮድ (Referral Code) ያስገቡ።' });
    }

    const current = await repoGetUser(sess.userKey);
    if (!current) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    if (current.user.referredBy) {
      const wallet = await repoGetWallet(sess.userKey);
      return res.json({ status: 'already_bound', wallet });
    }

    const referrer = await repoResolveUserIdentifier(rawCode);
    if (!referrer) {
      return res.status(404).json({ error: 'ይህ የግብዣ ኮድ አልተገኘም (Referral code not found).' });
    }
    if (referrer.key === sess.userKey) {
      return res.status(400).json({ error: 'የራስዎን የግብዣ ኮድ መጠቀም አይቻልም (Cannot self-refer).' });
    }

    const boundAt = new Date().toISOString();
    if (dbReady && dbPool) {
      const client = await dbPool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `UPDATE users SET referred_by = $1, referral_bound_at = $2 WHERE phone_number = $3 AND referred_by IS NULL`,
          [referrer.key, boundAt, sess.userKey]
        );
        await client.query(
          `UPDATE users SET referred_users_count = COALESCE(referred_users_count, 0) + 1 WHERE phone_number = $1`,
          [referrer.key]
        );
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    } else {
      current.user.referredBy = referrer.key;
      current.user.referralBoundAt = boundAt;
      referrer.user.referredUsersCount = (Number(referrer.user.referredUsersCount) || 0) + 1;
      schedulePersist();
    }

    const wallet = await repoGetWallet(sess.userKey);
    return res.json({
      status: 'ok',
      wallet,
      referrerCode: referrer.user.referralCode || makeReferralCode(referrer.key, referrer.user.profile?.idNumber)
    });
  } catch (err: any) {
    console.error('[Referral Bind Error]', err?.message || err);
    return res.status(500).json({ error: 'Failed to bind referral code.' });
  }
});

// 24/7 Default Instant Payout Account Preferences (>= 10,000 OWC)
app.post('/api/wallet/auto-payout', requireUserAuth, async (req: Request, res: Response) => {
  try {
    const sess = (req as any).authSession;
    const enabled = Boolean(req.body?.enabled);
    const method = req.body?.method;
    const accountDetail = String(req.body?.accountDetail || '').trim().slice(0, 100);

    if (method !== 'telebirr' && method !== 'ethiopian_bank' && method !== 'payoneer') {
      return res.status(400).json({ error: 'Invalid payout method.' });
    }
    if (enabled && accountDetail.length < 4) {
      return res.status(400).json({ error: 'ነባሪ የ24/7 ክፍያ አካውንት ለማስቀመጥ ትክክለኛ የቴሌብር/ባንክ/Payoneer አካውንት ያስገቡ።' });
    }

    if (dbReady && dbPool) {
      await dbPool.query(
        `UPDATE users SET auto_payout_enabled = $1, auto_payout_method = $2, auto_payout_account = $3 WHERE phone_number = $4`,
        [enabled, method, accountDetail, sess.userKey]
      );
    } else {
      const u = store.users[sess.userKey];
      if (!u) return res.status(404).json({ error: 'Account not found.' });
      u.autoPayoutEnabled = enabled;
      u.autoPayoutMethod = method;
      u.autoPayoutAccount = accountDetail;
      schedulePersist();
    }

    const wallet = await repoGetWallet(sess.userKey);
    return res.json({ status: 'ok', wallet });
  } catch (err: any) {
    console.error('[24/7 Payout Settings Error]', err?.message || err);
    return res.status(500).json({ error: 'Failed to update 24/7 payout preferences.' });
  }
});

// ---------------------------------------------------------------------------
// Rooms, Messages & House Registration Endpoints
// ---------------------------------------------------------------------------
app.post('/api/support', authLimiter, async (req: Request, res: Response) => {
  try {
    const { category = 'general', contact, message, userName } = req.body || {};
    const cleanContact = String(contact || '').trim().slice(0, 120);
    const cleanMessage = String(message || '').trim().slice(0, 2000);
    const allowedCategories = new Set(['wallet', 'payout', 'safety', 'privacy', 'general']);
    const cleanCategory = allowedCategories.has(String(category)) ? String(category) : 'general';
    const cleanUserName = typeof userName === 'string' ? userName.trim().slice(0, 100) : '';

    if (cleanContact.length < 3) {
      return res.status(400).json({ error: 'Please provide a valid phone number or email address.' });
    }
    if (cleanMessage.length < 5) {
      return res.status(400).json({ error: 'Please enter a brief description of your inquiry.' });
    }

    const ticket: StoredSupportTicket = {
      id: `SUP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      category: cleanCategory,
      contact: cleanContact,
      ...(cleanUserName ? { userName: cleanUserName } : {}),
      message: cleanMessage,
      createdAt: new Date().toISOString()
    };

    if (dbReady && dbPool) {
      await dbPool.query(
        `INSERT INTO support_tickets (id, category, contact, user_name, message, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ticket.id, ticket.category, ticket.contact, cleanUserName || null, ticket.message, ticket.createdAt]
      );
    } else {
      store.supportTickets.unshift(ticket);
      if (store.supportTickets.length > 500) {
        store.supportTickets = store.supportTickets.slice(0, 500);
      }
      schedulePersist();
    }

    return res.status(201).json({ status: 'ok', ticketId: ticket.id });
  } catch (err: any) {
    console.error('[Support Ticket Error]', err?.message || err);
    return res.status(500).json({ error: 'Unable to submit support inquiry right now.' });
  }
});

app.post('/api/safety/report', authLimiter, async (req: Request, res: Response) => {
  try {
    const { targetId, targetUserId, targetName, reason, details, context, roomId, reporterId } = req.body || {};
    const cleanTargetId = String(targetId || targetUserId || '').trim().slice(0, 120);
    const cleanTargetName = String(targetName || '').trim().slice(0, 120);
    const allowedReasons = new Set(['harassment', 'hate_speech', 'scam_fraud', 'spam_impersonation', 'inappropriate_content', 'other']);
    const rawReason = String(reason || '').trim().toLowerCase();
    const cleanReason = allowedReasons.has(rawReason)
      ? rawReason
      : rawReason.includes('harassment')
      ? 'harassment'
      : rawReason.includes('hate')
      ? 'hate_speech'
      : rawReason.includes('scam') || rawReason.includes('fraud')
      ? 'scam_fraud'
      : rawReason.includes('spam') || rawReason.includes('impersonation')
      ? 'spam_impersonation'
      : rawReason.includes('inappropriate')
      ? 'inappropriate_content'
      : 'other';
    const cleanDetails = typeof details === 'string' ? details.trim().slice(0, 1500) : '';
    const cleanContext = typeof context === 'string' ? context.trim().slice(0, 500) : '';
    const cleanRoomId = typeof roomId === 'string' ? roomId.trim().slice(0, 120) : '';
    const cleanReporterId = typeof reporterId === 'string' ? reporterId.trim().slice(0, 120) : '';

    if (!cleanTargetId || !cleanTargetName) {
      return res.status(400).json({ error: 'Valid target user information is required.' });
    }

    const report: StoredSafetyReport = {
      id: `RPT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      targetId: cleanTargetId,
      targetName: cleanTargetName,
      reason: cleanReason,
      ...(cleanDetails ? { details: cleanDetails } : {}),
      ...(cleanContext ? { context: cleanContext } : {}),
      ...(cleanRoomId ? { roomId: cleanRoomId } : {}),
      ...(cleanReporterId ? { reporterId: cleanReporterId } : {}),
      createdAt: new Date().toISOString()
    };

    if (dbReady && dbPool) {
      await dbPool.query(
        `INSERT INTO safety_reports (id, target_id, target_name, reason, details, context, room_id, reporter_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          report.id,
          report.targetId,
          report.targetName,
          report.reason,
          cleanDetails || null,
          cleanContext || null,
          cleanRoomId || null,
          cleanReporterId || null,
          report.createdAt
        ]
      );
    } else {
      store.safetyReports.unshift(report);
      if (store.safetyReports.length > 500) {
        store.safetyReports = store.safetyReports.slice(0, 500);
      }
      schedulePersist();
    }

    return res.status(201).json({ status: 'ok', reportId: report.id });
  } catch (err: any) {
    console.error('[Safety Report Error]', err?.message || err);
    return res.status(500).json({ error: 'Unable to submit safety report right now.' });
  }
});

app.get('/api/rooms', async (_req: Request, res: Response) => {
  try {
    const customRooms = await repoGetRooms();
    return res.json({ rooms: customRooms });
  } catch {
    return res.json({ rooms: store.customRooms });
  }
});

app.post('/api/rooms', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const raw = req.body || {};
  const roomId = typeof raw.id === 'string' ? raw.id.trim().slice(0, 64) : '';
  const titleAm = typeof raw.titleAm === 'string' ? raw.titleAm.trim().slice(0, 120) : '';
  if (!roomId || !titleAm) {
    return res.status(400).json({ error: 'Invalid room payload' });
  }
  const room = { ...raw, id: roomId, titleAm, creatorUserKey: sess.userKey };
  await repoUpsertRoom(room).catch(() => {});
  broadcastAll({ type: 'room-created', room });
  return res.status(201).json({ status: 'ok', room });
});

app.get('/api/messages/:roomId', async (req: Request, res: Response) => {
  const roomId = String(req.params.roomId || 'h1');
  try {
    const msgs = await repoGetRoomMessages(roomId, 100);
    return res.json({ messages: msgs });
  } catch {
    return res.json({ messages: (store.messagesByRoom[roomId] || []).slice(-100) });
  }
});

app.get('/api/houses/:houseId/members', async (req: Request, res: Response) => {
  const houseId = String(req.params.houseId || '');
  try {
    const members = await repoGetHouseMembers(houseId);
    return res.json({ members });
  } catch {
    const membersMap = store.houseMemberships[houseId] || {};
    return res.json({ members: Object.values(membersMap) });
  }
});

app.post('/api/houses/:houseId/register', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const houseId = String(req.params.houseId || '').trim().slice(0, 32);
  const raw = req.body || {};
  const memberId = typeof raw.memberId === 'string' ? raw.memberId.trim().slice(0, 100) : '';
  if (!houseId || !memberId) {
    return res.status(400).json({ error: 'Invalid house registration payload' });
  }
  const record = { ...raw, houseId, memberId, ownerUserKey: sess.userKey };
  await repoUpsertHouseMember(houseId, memberId, record).catch(() => {});
  broadcastAll({ type: 'house-member-registered', houseId, memberRecord: record });
  return res.status(201).json({ status: 'ok', memberRecord: record });
});

// ---------------------------------------------------------------------------
// Real WebRTC STUN + TURN Relay Configuration + Built-in WS Media Relay
// ---------------------------------------------------------------------------
let cachedDynamicTurn: { iceServers: any[]; expiresAt: number } | null = null;

app.get('/api/rtc-config', async (_req: Request, res: Response) => {
  const iceServers: any[] = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' }
  ];

  let turnConfigured = false;
  const turnUrl = process.env.TURN_URL;
  const turnUsername = process.env.TURN_USERNAME;
  const turnCredential = process.env.TURN_CREDENTIAL;

  if (turnUrl && !turnUrl.includes('turn.example.com') && turnUsername && turnCredential) {
    iceServers.push({
      urls: turnUrl.split(',').map((u) => u.trim()),
      username: turnUsername,
      credential: turnCredential
    });
    turnConfigured = true;
  }

  // Optional dynamic Cloudflare Calls TURN provisioning when configured
  const cfTurnId = process.env.CLOUDFLARE_TURN_TOKEN_ID;
  const cfTurnSecret = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (!turnConfigured && cfTurnId && cfTurnSecret) {
    if (cachedDynamicTurn && Date.now() < cachedDynamicTurn.expiresAt) {
      iceServers.push(...cachedDynamicTurn.iceServers);
      turnConfigured = true;
    } else {
      try {
        const cfRes = await fetch(
          `https://rtc.live.cloudflare.com/v1/turn/keys/${cfTurnId}/credentials/generate-ice-servers`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${cfTurnSecret}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ ttl: 14400 })
          }
        );
        if (cfRes.ok) {
          const cfJson: any = await cfRes.json();
          if (Array.isArray(cfJson?.iceServers)) {
            cachedDynamicTurn = {
              iceServers: cfJson.iceServers,
              expiresAt: Date.now() + 1000 * 3600 * 3
            };
            iceServers.push(...cfJson.iceServers);
            turnConfigured = true;
          }
        }
      } catch {
        // fallback cleanly to built-in WebSocket Media Relay
      }
    }
  }

  return res.json({
    iceServers,
    turnConfigured,
    wsMediaRelay: true,
    sfuConfigured: !!(
      process.env.LIVEKIT_URL &&
      !process.env.LIVEKIT_URL.includes('your-livekit-cluster') &&
      process.env.LIVEKIT_API_KEY &&
      process.env.LIVEKIT_API_SECRET
    )
  });
});

// ---------------------------------------------------------------------------
// LiveKit SFU Token Issuance (Reads LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
// ---------------------------------------------------------------------------
app.post('/api/livekit/token', async (req: Request, res: Response) => {
  const { roomId, participantId, participantName } = req.body || {};

  if (
    typeof roomId !== 'string' ||
    !roomId.trim() ||
    typeof participantId !== 'string' ||
    !participantId.trim()
  ) {
    return res.status(400).json({ error: 'Valid roomId and participantId are required.' });
  }

  const livekitUrl = (process.env.LIVEKIT_URL || '').trim();
  const apiKey = (process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET || '').trim();

  if (
    !livekitUrl ||
    livekitUrl.includes('your-livekit-cluster') ||
    !apiKey ||
    !apiSecret
  ) {
    return res.status(200).json({
      configured: false,
      token: null,
      url: null
    });
  }

  try {
    const safeRoom = roomId.trim().slice(0, 128);
    const safeIdentity = participantId.trim().slice(0, 128);
    const safeName =
      typeof participantName === 'string' && participantName.trim()
        ? participantName.trim().slice(0, 128)
        : 'Oneworld Member';

    const at = new AccessToken(apiKey, apiSecret, {
      identity: safeIdentity,
      name: safeName,
      ttl: '6h'
    });
    at.addGrant({
      roomJoin: true,
      room: safeRoom,
      canPublish: true,
      canSubscribe: true
    });

    const token = await at.toJwt();
    return res.json({
      configured: true,
      token,
      url: livekitUrl
    });
  } catch (err: any) {
    console.error('[LiveKit Token Error]', err?.message || err);
    return res.status(500).json({ error: 'Failed to generate LiveKit room token.' });
  }
});

// ---------------------------------------------------------------------------
// Server-Side Gemini Translation & Education AI Endpoints
// ---------------------------------------------------------------------------
const LANG_NAMES: Record<string, string> = {
  am: 'Amharic (አማርኛ)',
  en: 'English',
  om: 'Afaan Oromoo',
  ti: 'Tigrinya (ትግርኛ)',
  ar: 'Arabic (العربية)',
  fr: 'French (Français)',
  es: 'Spanish (Español)',
  zh: 'Mandarin Chinese (中文)',
  de: 'German (Deutsch)'
};

function extractCleanJson(rawText?: string | null): any {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return {};
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {}
    }
    return {};
  }
}

function setBoundedCache(map: Map<string, string>, maxSize: number, key: string, value: string) {
  if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(key, value);
}

function makeRedisCacheKey(prefix: string, rawKey: string): string {
  const digest = crypto.createHash('sha256').update(rawKey).digest('hex');
  return `${prefix}:${digest}`;
}

async function getDistributedTranslation(cacheKey: string): Promise<string | null> {
  const local = translationCache.get(cacheKey);
  if (local) return local;
  if (redisPub && redisPubReady) {
    try {
      const remote = await redisPub.get(makeRedisCacheKey('ow:tr', cacheKey));
      if (remote) {
        setBoundedCache(translationCache, MAX_TRANSLATION_CACHE, cacheKey, remote);
        return remote;
      }
    } catch {}
  }
  return null;
}

async function setDistributedTranslation(cacheKey: string, value: string): Promise<void> {
  setBoundedCache(translationCache, MAX_TRANSLATION_CACHE, cacheKey, value);
  if (redisPub && redisPubReady) {
    try {
      await redisPub.set(
        makeRedisCacheKey('ow:tr', cacheKey),
        value,
        'EX',
        REDIS_TRANSLATION_TTL_SEC
      );
    } catch {}
  }
}

async function getDistributedTts(cacheKey: string): Promise<string | null> {
  const local = ttsCache.get(cacheKey);
  if (local) return local;
  if (redisPub && redisPubReady) {
    try {
      const remote = await redisPub.get(makeRedisCacheKey('ow:tts', cacheKey));
      if (remote) {
        setBoundedCache(ttsCache, MAX_TTS_CACHE, cacheKey, remote);
        return remote;
      }
    } catch {}
  }
  return null;
}

async function setDistributedTts(cacheKey: string, base64Audio: string): Promise<void> {
  setBoundedCache(ttsCache, MAX_TTS_CACHE, cacheKey, base64Audio);
  if (redisPub && redisPubReady) {
    try {
      await redisPub.set(
        makeRedisCacheKey('ow:tts', cacheKey),
        base64Audio,
        'EX',
        REDIS_TTS_TTL_SEC
      );
    } catch {}
  }
}

async function generateLowLatencyTranslation(contents: string, config: any = {}) {
  if (!geminiClient) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  try {
    return await geminiClient.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents,
      config: {
        ...config,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
      }
    });
  } catch (primaryErr: any) {
    const msg = String(primaryErr?.message || primaryErr);
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('404') || msg.includes('NOT_FOUND')) {
      return await geminiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          ...config,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }
        }
      });
    }
    throw primaryErr;
  }
}

app.post('/api/translate', async (req: Request, res: Response) => {
  const { text, sourceLang, targetLang } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required' });
  }
  if (!targetLang || sourceLang === targetLang) {
    return res.json({ translatedText: text, cached: true });
  }

  const cleanText = text.trim();
  const cacheKey = `${sourceLang || 'auto'}=>${targetLang}:${cleanText}`;
  const cached = await getDistributedTranslation(cacheKey);
  if (cached) {
    return res.json({ translatedText: cached, cached: true });
  }

  if (!geminiClient) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server for live AI translation.',
      translatedText: null
    });
  }

  try {
    const srcName = LANG_NAMES[sourceLang] || sourceLang || 'the spoken source language';
    const tgtName = LANG_NAMES[targetLang] || targetLang;
    const response = await generateLowLatencyTranslation(
      `Translate accurately and naturally from ${srcName} into ${tgtName}.\nOutput ONLY the natural ${tgtName} translation in its proper native script (for Amharic/Tigrinya use Ethiopic script; for Chinese use Simplified Chinese; for Arabic use Arabic script). Do not include quotes or explanations.\n\nText:\n${cleanText}`,
      {
        systemInstruction: 'You are an expert simultaneous live speech interpreter. Always output clear, idiomatic, accurate translations immediately.'
      }
    );

    const translated = response.text?.trim();
    if (!translated) {
      return res.status(502).json({ error: 'Empty translation from Gemini API' });
    }

    void setDistributedTranslation(cacheKey, translated);
    return res.json({ translatedText: translated, cached: false });
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    const status = errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
    console.error('[Gemini Translate Error]', errMsg);
    return res.status(status).json({ error: errMsg });
  }
});

async function translateBatchCore(
  cleanText: string,
  sourceLang: string | undefined,
  requestedLangs: string[]
): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {};
  if (sourceLang) resolved[sourceLang] = cleanText;

  const requested = requestedLangs.filter((l) => typeof l === 'string' && l !== sourceLang && LANG_NAMES[l]);
  if (requested.length === 0) return resolved;

  const missingFromLocal: string[] = [];
  for (const tgt of requested) {
    const cacheKey = `${sourceLang || 'auto'}=>${tgt}:${cleanText}`;
    const cached = translationCache.get(cacheKey);
    if (cached) {
      resolved[tgt] = cached;
    } else {
      missingFromLocal.push(tgt);
    }
  }

  let missing: string[] = missingFromLocal;
  if (missingFromLocal.length > 0 && redisPub && redisPubReady) {
    try {
      const redisKeys = missingFromLocal.map((tgt) =>
        makeRedisCacheKey('ow:tr', `${sourceLang || 'auto'}=>${tgt}:${cleanText}`)
      );
      const redisValues = await redisPub.mget(...redisKeys);
      missing = [];
      missingFromLocal.forEach((tgt, idx) => {
        const val = redisValues[idx];
        if (val) {
          resolved[tgt] = val;
          setBoundedCache(
            translationCache,
            MAX_TRANSLATION_CACHE,
            `${sourceLang || 'auto'}=>${tgt}:${cleanText}`,
            val
          );
        } else {
          missing.push(tgt);
        }
      });
    } catch {
      missing = missingFromLocal;
    }
  }

  if (missing.length === 0 || !geminiClient) {
    return resolved;
  }

  const srcName = LANG_NAMES[sourceLang || ''] || sourceLang || 'the spoken language';
  const targetList = missing.map((code) => `"${code}": ${LANG_NAMES[code]}`).join(', ');
  const schemaProperties: Record<string, any> = {};
  for (const code of missing) {
    schemaProperties[code] = { type: Type.STRING, description: `Accurate natural translation in ${LANG_NAMES[code]}` };
  }

  const response = await generateLowLatencyTranslation(
    `Translate the following spoken/chat utterance accurately from ${srcName} into each of these target languages (${targetList}).\nReturn a JSON object mapping each language code key cleanly to its natural translation in its native script.\n\nText:\n${cleanText}`,
    {
      systemInstruction: 'You are an expert simultaneous live interpreter across 9 global languages. Produce clear, natural, accurate translations for every requested language key.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: schemaProperties,
        required: missing
      }
    }
  );

  const parsed = extractCleanJson(response.text);
  const unresolvedAfterBatch: string[] = [];
  for (const code of missing) {
    const val = typeof parsed[code] === 'string' ? parsed[code].trim() : '';
    if (val) {
      resolved[code] = val;
      void setDistributedTranslation(`${sourceLang || 'auto'}=>${code}:${cleanText}`, val);
    } else {
      unresolvedAfterBatch.push(code);
    }
  }

  // Fallback fill for any language omitted by the batch model so ALL 9 languages always resolve
  if (unresolvedAfterBatch.length > 0 && geminiClient) {
    await Promise.all(
      unresolvedAfterBatch.map(async (code) => {
        try {
          const tgtName = LANG_NAMES[code] || code;
          const singleRes = await generateLowLatencyTranslation(
            `Translate accurately and naturally from ${srcName} into ${tgtName}. Output ONLY the natural ${tgtName} translation in its proper native script.\n\nText:\n${cleanText}`,
            {
              systemInstruction: 'You are an expert simultaneous live speech interpreter. Output only the accurate translation.'
            }
          );
          const singleVal = singleRes.text?.trim();
          if (singleVal) {
            resolved[code] = singleVal;
            void setDistributedTranslation(`${sourceLang || 'auto'}=>${code}:${cleanText}`, singleVal);
          }
        } catch {}
      })
    );
  }

  return resolved;
}

// Batch multi-language translation: translates into ALL active target languages in ONE Gemini call
app.post('/api/translate-batch', async (req: Request, res: Response) => {
  const { text, sourceLang, targetLangs } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required' });
  }
  const cleanText = text.trim();
  const requested: string[] = Array.isArray(targetLangs)
    ? targetLangs.filter((l: any) => typeof l === 'string' && l !== sourceLang && LANG_NAMES[l])
    : [];

  if (requested.length === 0) {
    return res.json({ translations: { ...(sourceLang ? { [sourceLang]: cleanText } : {}) }, cached: true });
  }

  if (!geminiClient) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    const resolved = await translateBatchCore(cleanText, sourceLang, requested);
    return res.json({ translations: resolved, cached: false });
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    const status = errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
    console.error('[Gemini Batch Translate Error]', errMsg);
    return res.status(status).json({ error: errMsg });
  }
});

function wrapPcm16ToWav(pcmBuffer: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function ensureWavBase64(base64Data: string, mimeType = ''): string {
  const buf = Buffer.from(base64Data, 'base64');
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return base64Data;
  }
  const rateMatch = /rate=(\d+)/i.exec(mimeType || '');
  const parsedRate = rateMatch ? Math.max(8000, Math.min(96000, parseInt(rateMatch[1], 10))) : 24000;
  const channelsMatch = /channels=(\d+)/i.exec(mimeType || '');
  const numChannels = channelsMatch ? Math.max(1, Math.min(2, parseInt(channelsMatch[1], 10))) : 1;
  return wrapPcm16ToWav(buf, parsedRate, numChannels, 16).toString('base64');
}

// Server-side Gemini TTS (gemini-3.8-flash-lite-tts) for clear instant voice playback in ALL languages (including Amharic, Oromo, Tigrinya, Chinese)
app.post('/api/tts', async (req: Request, res: Response) => {
  const { text, lang = 'am' } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required for TTS' });
  }
  const cleanText = text.trim().slice(0, 600);
  const cacheKey = `${lang}:${cleanText}`;
  const cachedAudio = await getDistributedTts(cacheKey);
  if (cachedAudio) {
    const validCachedWav = ensureWavBase64(cachedAudio);
    return res.json({ audioBase64: validCachedWav, mimeType: 'audio/wav', cached: true });
  }

  if (!geminiClient) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server for TTS.' });
  }

  try {
    const langLabel = LANG_NAMES[lang] || lang;
    const callTtsModel = async (modelName: string) =>
      await geminiClient.models.generateContent({
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: `Speak clearly, naturally, and fluently in ${langLabel} as a live real-time translator.`
                }
              }
            ]
          }
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' }
            }
          }
        }
      });

    let response;
    try {
      response = await callTtsModel('gemini-3.8-flash-lite-tts');
    } catch (primaryTtsErr: any) {
      const msg = String(primaryTtsErr?.message || primaryTtsErr);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('404')) {
        response = await callTtsModel('gemini-3.8-flash-tts');
      } else {
        throw primaryTtsErr;
      }
    }

    const parts = response.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p: any) => typeof p?.inlineData?.data === 'string' && p.inlineData.data.length > 0);
    const base64Audio = audioPart?.inlineData?.data;
    if (!base64Audio) {
      return res.status(502).json({ error: 'No audio returned from TTS model' });
    }

    const rawMime = String(audioPart?.inlineData?.mimeType || '');
    const wavBase64 = ensureWavBase64(base64Audio, rawMime);

    void setDistributedTts(cacheKey, wavBase64);
    return res.json({ audioBase64: wavBase64, mimeType: 'audio/wav', cached: false });
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    const status = errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
    console.error('[Gemini TTS Error]', errMsg);
    return res.status(status).json({ error: errMsg });
  }
});

// Server-side Single-Roundtrip Speech Transcription + Simultaneous Translation (/api/transcribe) via gemini-3.1-flash-lite
app.post('/api/transcribe', async (req: Request, res: Response) => {
  const { audioBase64, mimeType = 'audio/wav', sourceLang = 'am', targetLangs } = req.body || {};
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    return res.status(400).json({ error: 'audioBase64 is required' });
  }

  if (!geminiClient) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    const srcName = LANG_NAMES[sourceLang] || sourceLang;
    const requestedTargets: string[] = Array.isArray(targetLangs)
      ? targetLangs.filter((l: any) => typeof l === 'string' && l !== sourceLang && LANG_NAMES[l])
      : [];

    const audioPart = {
      inlineData: {
        mimeType,
        data: audioBase64
      }
    };

    const callTranscribeAndTranslate = async (modelName: string, useMinimalThinking: boolean) => {
      if (requestedTargets.length > 0) {
        const targetList = requestedTargets.map((code) => `"${code}": ${LANG_NAMES[code]}`).join(', ');
        const translationProps: Record<string, any> = {};
        for (const code of requestedTargets) {
          translationProps[code] = {
            type: Type.STRING,
            description: `Natural accurate translation in ${LANG_NAMES[code]} native script (or empty string "" if speech is silence/noise)`
          };
        }

        return await geminiClient.models.generateContent({
          model: modelName,
          contents: {
            parts: [
              audioPart,
              {
                text: `Listen carefully to the spoken ${srcName} audio. 1) Transcribe the exact spoken speech in ${srcName} using its native script (or return empty string "" if there is only silence, breathing, or background noise). 2) If speech is present, simultaneously translate it naturally and accurately into each target language (${targetList}) using each language's proper native script.`
              }
            ]
          },
          config: {
            systemInstruction:
              'You are an ultra-fast simultaneous speech transcriber and live interpreter. Return valid JSON matching the schema with both the exact transcript and natural idiomatic translations.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                transcript: {
                  type: Type.STRING,
                  description: `Exact spoken words in ${srcName} native script, or "" if silence/noise.`
                },
                translations: {
                  type: Type.OBJECT,
                  properties: translationProps,
                  required: requestedTargets
                }
              },
              required: ['transcript', 'translations']
            },
            thinkingConfig: {
              thinkingLevel: useMinimalThinking ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW
            }
          }
        });
      }

      return await geminiClient.models.generateContent({
        model: modelName,
        contents: {
          parts: [
            audioPart,
            {
              text: `Transcribe the spoken speech accurately in ${srcName} using its native script. Return "" if there is only silence, breathing, or background noise.`
            }
          ]
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcript: {
                type: Type.STRING,
                description: `Exact spoken words in ${srcName}, or "" if silence/noise.`
              }
            },
            required: ['transcript']
          },
          thinkingConfig: {
            thinkingLevel: useMinimalThinking ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW
          }
        }
      });
    };

    let response;
    try {
      response = await callTranscribeAndTranslate('gemini-3.1-flash-lite', true);
    } catch (primaryErr: any) {
      const msg = String(primaryErr?.message || primaryErr);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('404') || msg.includes('NOT_FOUND')) {
        response = await callTranscribeAndTranslate('gemini-4-hydrogen', false);
      } else {
        throw primaryErr;
      }
    }

    const parsed = extractCleanJson(response.text);
    let transcript = typeof parsed?.transcript === 'string' ? parsed.transcript.trim() : '';
    if (/^(\[?(silence|noise|inaudible|no speech|music|applause)\]?|""|''|\.+)$/i.test(transcript)) {
      transcript = '';
    }

    if (!transcript) {
      return res.json({ transcript: '' });
    }

    let translations: Record<string, string> | undefined;
    if (requestedTargets.length > 0) {
      const resolved: Record<string, string> = { [sourceLang]: transcript };
      const rawMap = parsed?.translations && typeof parsed.translations === 'object' ? parsed.translations : {};
      const missingTargets: string[] = [];
      for (const code of requestedTargets) {
        const val = typeof rawMap[code] === 'string' ? rawMap[code].trim() : '';
        if (val) {
          resolved[code] = val;
          void setDistributedTranslation(`${sourceLang || 'auto'}=>${code}:${transcript}`, val);
        } else {
          missingTargets.push(code);
        }
      }
      if (missingTargets.length > 0) {
        const filled = await translateBatchCore(transcript, sourceLang, missingTargets).catch(() => ({} as Record<string, string>));
        for (const [k, v] of Object.entries(filled)) {
          if (v && !resolved[k]) resolved[k] = v;
        }
      }
      translations = resolved;
    }

    return res.json({ transcript, ...(translations ? { translations } : {}) });
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    const status = errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
    console.error('[Gemini Transcribe Error]', errMsg);
    return res.status(status).json({ error: errMsg });
  }
});

app.post('/api/ai/course', async (req: Request, res: Response) => {
  const { topicPrompt, userLang = 'am' } = req.body || {};
  if (!topicPrompt || typeof topicPrompt !== 'string' || !topicPrompt.trim()) {
    return res.status(400).json({ error: 'topicPrompt is required' });
  }

  if (!geminiClient) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    const response = await geminiClient.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Generate a structured educational curriculum module on "${topicPrompt}" in ${LANG_NAMES[userLang] || 'Amharic'}.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            coreConcepts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  explanation: { type: Type.STRING }
                }
              }
            },
            practicalApplication: { type: Type.STRING },
            quizQuestion: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctIndex: { type: Type.INTEGER },
                explanation: { type: Type.STRING }
              }
            }
          }
        }
      }
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return res.json(parsed);
  } catch (err: any) {
    console.error('[Gemini Course Error]', err?.message || err);
    return res.status(502).json({ error: err?.message || 'AI Course generation failed' });
  }
});

app.post('/api/ai/ask', async (req: Request, res: Response) => {
  const { question, subject = 'ሳይንስና ቴክኖሎጂ', level = 'ሁለተኛ ደረጃ / ኮሌጅ', userLang = 'am' } = req.body || {};
  if (!question || typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ error: 'Question is required' });
  }

  if (!geminiClient) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    const response = await geminiClient.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are a universal academic tutor. Answer accurately in ${LANG_NAMES[userLang] || 'Amharic'}.\nSubject: ${subject}\nEducation Level: ${level}\nQuestion: ${question}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questionTitle: { type: Type.STRING },
            directAnswer: { type: Type.STRING },
            keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            realWorldExample: { type: Type.STRING },
            followUpSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } }
          }
        }
      }
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return res.json(parsed);
  } catch (err: any) {
    console.error('[Gemini Ask Error]', err?.message || err);
    return res.status(502).json({ error: err?.message || 'AI Question engine failed' });
  }
});

// ---------------------------------------------------------------------------
// Builder Vault & Admin Audit PIN Security Gate (Server-Side Verification)
// ---------------------------------------------------------------------------
const vaultSessions = new Map<string, number>();
const VAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function verifyVaultPinConstantTime(submittedPin: string): boolean {
  const expectedPin = (process.env.VAULT_PIN || '').trim();
  if (!expectedPin) {
    return false;
  }
  const submittedDigest = crypto.createHash('sha256').update(submittedPin).digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedPin).digest();
  return crypto.timingSafeEqual(submittedDigest, expectedDigest);
}

function requireVaultAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'PIN verification required to access Vault or Audit records.' });
  }
  const expiresAt = vaultSessions.get(token);
  if (!expiresAt || Date.now() > expiresAt) {
    if (expiresAt) vaultSessions.delete(token);
    return res.status(401).json({ error: 'Vault session expired. Please verify your PIN again.' });
  }
  return next();
}

app.post('/api/vault/verify-pin', (req: Request, res: Response) => {
  const configuredPin = (process.env.VAULT_PIN || '').trim();
  if (!configuredPin) {
    return res.status(503).json({
      verified: false,
      error: 'VAULT_PIN must be configured in server environment variables.'
    });
  }

  const { pin } = req.body || {};
  if (typeof pin !== 'string' || !pin.trim() || pin.length > 32) {
    return res.status(400).json({ verified: false, error: 'Please enter a valid PIN.' });
  }

  if (!verifyVaultPinConstantTime(pin.trim())) {
    return res.status(401).json({ verified: false, error: 'የተሳሳተ የይለፍ ቁጥር (Invalid PIN).' });
  }

  const now = Date.now();
  for (const [k, exp] of vaultSessions.entries()) {
    if (now > exp) vaultSessions.delete(k);
  }

  const token = crypto.randomBytes(32).toString('hex');
  vaultSessions.set(token, now + VAULT_SESSION_TTL_MS);
  return res.json({ verified: true, token });
});

// ---------------------------------------------------------------------------
// Live Audit & Telemetry Endpoint (Zero Fake Numbers, PIN-Protected)
// ---------------------------------------------------------------------------
app.get('/api/audit/summary', requireVaultAuth, async (_req: Request, res: Response) => {
  const houseBreakdown: Record<string, { activeUsers: number; streamsActive: number }> = {};
  for (let i = 1; i <= 16; i++) {
    const hKey = `h${i}`;
    const roomSockets = rooms.get(hKey);
    let streams = 0;
    if (roomSockets) {
      for (const s of roomSockets) {
        const meta = clients.get(s)?.userMeta;
        if (meta && (meta.isVideoOn || !meta.isMuted)) streams++;
      }
    }
    houseBreakdown[hKey] = {
      activeUsers: roomSockets ? roomSockets.size : 0,
      streamsActive: streams
    };
  }

  const [registeredAccounts, transactions, pendingP2pOrders, pendingPayouts, safetyReports, supportTickets] = await Promise.all([
    repoCountUsers().catch(() => Object.keys(store.users).length),
    repoGetAuditTransactions(100).catch(() => store.auditTransactions.slice(0, 100)),
    repoGetPendingP2pOrders().catch(() => Object.values(store.pendingP2pOrders)),
    repoGetPendingPayouts().catch(() => Object.values(store.pendingPayouts)),
    repoGetSafetyReports(100).catch(() => store.safetyReports.slice(0, 100)),
    repoGetSupportTickets(100).catch(() => store.supportTickets.slice(0, 100))
  ]);

  return res.json({
    connectedUsers: clients.size,
    activeRooms: rooms.size,
    registeredAccounts,
    databaseConnected: dbReady,
    redisConnected: redisReady,
    houseBreakdown,
    transactions,
    pendingP2pOrders,
    pendingPayouts,
    safetyReports,
    supportTickets,
    turnConfigured: !!(process.env.TURN_URL && !process.env.TURN_URL.includes('turn.example.com')),
    sfuConfigured: !!(
      process.env.LIVEKIT_URL &&
      !process.env.LIVEKIT_URL.includes('your-livekit-cluster') &&
      process.env.LIVEKIT_API_KEY &&
      process.env.LIVEKIT_API_SECRET
    ),
    aiConfigured: !!geminiClient
  });
});

app.post('/api/audit/payouts/:txId/decision', requireVaultAuth, async (req: Request, res: Response) => {
  try {
    const txId = String(req.params.txId || '').trim();
    const { decision, payoutRef, note } = req.body || {};
    if (!txId || (decision !== 'approve' && decision !== 'reject')) {
      return res.status(400).json({ error: 'Valid txId and decision (approve | reject) are required.' });
    }
    const result = await repoProcessPayoutDecision(txId, decision, payoutRef, note);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ status: 'ok', decision, payout: result.payout });
  } catch (err: any) {
    console.error('[Payout Decision Error]', err?.message || err);
    return res.status(500).json({ error: 'Failed to process payout decision.' });
  }
});

app.post('/api/audit/p2p/:txId/decision', requireVaultAuth, async (req: Request, res: Response) => {
  try {
    const txId = String(req.params.txId || '').trim();
    const { decision, note } = req.body || {};
    if (!txId || (decision !== 'approve' && decision !== 'reject')) {
      return res.status(400).json({ error: 'Valid txId and decision (approve | reject) are required.' });
    }
    const result = await repoProcessP2pDecision(txId, decision, note);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      status: 'ok',
      decision,
      order: result.order,
      transaction: result.transaction,
      wallet: result.wallet
    });
  } catch (err: any) {
    console.error('[P2P Decision Error]', err?.message || err);
    return res.status(500).json({ error: 'Failed to process Direct P2P decision.' });
  }
});

app.post('/api/wallet/disburse', requireVaultAuth, async (_req: Request, res: Response) => {
  try {
    let disbursedAmount = 0;
    const txId = `CBE-${Date.now().toString().slice(-6)}`;
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);

    if (dbReady && dbPool) {
      const client = await dbPool.connect();
      try {
        await client.query('BEGIN');
        const tRes = await client.query(
          `SELECT builder_reserve_etb FROM platform_treasury WHERE id = 'sovereign' FOR UPDATE`
        );
        disbursedAmount = Math.round(Number(tRes.rows[0]?.builder_reserve_etb) || 0);
        await client.query(
          `UPDATE platform_treasury SET builder_reserve_etb = 0, updated_at = NOW() WHERE id = 'sovereign'`
        );
        if (disbursedAmount > 0) {
          await client.query(
            `INSERT INTO audit_transactions (id, timestamp, source, gateway, gross_etb, member_share_etb, bank_reserve_etb, developer_share_etb, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [txId, timestamp, `Founder Disbursement (${process.env.P2P_CBE_ACCOUNT ? `CBE ${process.env.P2P_CBE_ACCOUNT}` : 'Configured Vault'})`, 'CBE Sovereign Vault', disbursedAmount, 0, 0, disbursedAmount, 'SETTLED']
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } else {
      disbursedAmount = Math.round(Number(store.builderReserveETB) || 0);
      store.builderReserveETB = 0;
      if (disbursedAmount > 0) {
        store.auditTransactions = [
          {
            id: txId,
            timestamp,
            source: `Founder Disbursement (${process.env.P2P_CBE_ACCOUNT ? `CBE ${process.env.P2P_CBE_ACCOUNT}` : 'Configured Vault'})`,
            gateway: 'CBE Sovereign Vault',
            grossETB: disbursedAmount,
            memberShareETB: 0,
            bankReserveETB: 0,
            developerShareETB: disbursedAmount,
            status: 'SETTLED' as const
          },
          ...store.auditTransactions
        ].slice(0, 200);
      }
      schedulePersist();
    }

    return res.json({ status: 'ok', disbursedAmount });
  } catch (err: any) {
    console.error('[Vault Disburse Error]', err?.message || err);
    return res.status(500).json({ error: 'Disbursement failed.' });
  }
});

app.post('/api/audit/transaction', requireVaultAuth, async (req: Request, res: Response) => {
  const { source, gateway = 'Oneworld Ledger', grossETB } = req.body || {};
  const amount = Number(grossETB);
  if (!source || !amount || amount <= 0) {
    return res.status(400).json({ error: 'Invalid transaction record' });
  }
  const tx: StoredAuditTx = {
    id: `TX-${Date.now().toString().slice(-6)}`,
    timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
    source: String(source),
    gateway: String(gateway),
    grossETB: amount,
    memberShareETB: Math.round(amount * 0.70),
    bankReserveETB: Math.round(amount * 0.15),
    developerShareETB: Math.round(amount * 0.15),
    status: 'SETTLED'
  };
  await repoInsertAuditTransaction(tx);
  return res.status(201).json({ status: 'ok', transaction: tx });
});

// ---------------------------------------------------------------------------
// Production Payment Gateways (Member-Authenticated Initiation & Signature-Verified Settlement)
// ---------------------------------------------------------------------------
function safeCompareStrings(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function sortObjectKeys(val: any): any {
  if (Array.isArray(val)) return val.map(sortObjectKeys);
  if (val && typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.keys(val).sort()) {
      out[key] = sortObjectKeys(val[key]);
    }
    return out;
  }
  return val;
}

app.post('/api/payments/chapa/initialize', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const { amount, packageId, vipTier, currency = 'ETB', email = 'member@oneworld.org', firstName, lastName, txRef } = req.body || {};
  const pkg = typeof packageId === 'string' && Object.prototype.hasOwnProperty.call(AUTHORITATIVE_COIN_PACKAGES, packageId)
    ? AUTHORITATIVE_COIN_PACKAGES[packageId]
    : undefined;
  const plan = vipTier === 'plus'
    ? AUTHORITATIVE_VIP_PLANS.plus
    : vipTier === 'vip'
      ? AUTHORITATIVE_VIP_PLANS.vip
      : undefined;
  const authoritativeETB = pkg ? pkg.priceETB : plan ? plan.priceETB : Math.round(Number(amount) || 0);
  if (!authoritativeETB || authoritativeETB <= 0 || authoritativeETB > 1_000_000) {
    return res.status(400).json({ error: 'Valid positive amount or packageId/vipTier is required.' });
  }

  const reference = typeof txRef === 'string' && txRef.trim() ? txRef.trim().slice(0, 64) : `chapa-ow-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const chapaSecretKey = (process.env.CHAPA_SECRET_KEY || '').trim();
  const appUrl = process.env.APP_URL || `http://localhost:${PORT}`;

  if (!chapaSecretKey || chapaSecretKey.includes('MY_') || chapaSecretKey.includes('TEST_XXXX')) {
    return res.status(503).json({
      status: 'unconfigured',
      message: 'CHAPA_SECRET_KEY is not configured in server environment variables.'
    });
  }

  store.pendingPaymentRefs[reference] = sess.userKey;
  await repoSavePendingGatewayOrder({
    orderId: reference,
    provider: 'chapa',
    userKey: sess.userKey,
    itemType: plan ? 'vip' : pkg ? 'coins' : 'deposit',
    packageId: pkg ? packageId : undefined,
    vipTier: plan ? plan.vipTier : undefined,
    coinsOWC: pkg ? pkg.totalCoins : Math.round(authoritativeETB / 0.12),
    grossETB: authoritativeETB,
    grossUSD: pkg ? pkg.priceUSD : plan ? plan.priceUSD : Number((authoritativeETB / 120).toFixed(2)),
    status: 'PENDING',
    createdAt: new Date().toISOString()
  });

  try {
    const resolvedFirst = String(firstName || (sess.profile?.fullName || 'Oneworld').split(' ')[0] || 'Oneworld');
    const resolvedLast = String(lastName || (sess.profile?.fullName || 'Member').split(' ').slice(1).join(' ') || 'Member');
    const response = await fetch('https://api.chapa.co/v1/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${chapaSecretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: String(authoritativeETB),
        currency,
        email,
        first_name: resolvedFirst,
        last_name: resolvedLast,
        tx_ref: reference,
        callback_url: `${appUrl}/api/payments/chapa/webhook`,
        return_url: `${appUrl}/?status=success&tx_ref=${reference}`,
        customization: {
          title: 'Oneworld (Zebene Asfye)',
          description: pkg ? pkg.label : plan ? plan.label : 'Oneworld Global Wallet & 70/30 Creator Platform'
        }
      })
    });

    const data = await response.json();
    return res.status(response.ok ? 200 : 502).json(data);
  } catch (apiError: any) {
    return res.status(502).json({ status: 'error', message: apiError?.message || 'Chapa API error' });
  }
});

app.post('/api/payments/chapa/webhook', async (req: Request, res: Response) => {
  try {
    const webhookSecret = (process.env.CHAPA_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret || webhookSecret.includes('XXXXXXXX')) {
      return res.status(503).json({ error: 'CHAPA_WEBHOOK_SECRET is not configured on the server.' });
    }

    const sigHeader = String(
      req.headers['x-chapa-signature'] || req.headers['chapa-signature'] || ''
    ).trim().toLowerCase();
    if (!sigHeader) {
      return res.status(401).json({ error: 'Missing Chapa webhook signature header.' });
    }

    const rawPayload = (req as any).rawBody instanceof Buffer
      ? (req as any).rawBody
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const expectedRawHmac = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawPayload)
      .digest('hex')
      .toLowerCase();
    const expectedJsonHmac = crypto
      .createHmac('sha256', webhookSecret)
      .update(JSON.stringify(req.body || {}))
      .digest('hex')
      .toLowerCase();

    if (!safeCompareStrings(sigHeader, expectedRawHmac) && !safeCompareStrings(sigHeader, expectedJsonHmac)) {
      return res.status(401).json({ error: 'Invalid Chapa webhook signature.' });
    }

    const payload = req.body || {};
    const statusStr = String(payload?.status || 'success').toLowerCase();
    if (payload?.tx_ref && payload?.amount && statusStr === 'success') {
      const txRef = String(payload.tx_ref);
      const amount = Number(payload.amount) || 0;
      const targetUserKey =
        (typeof payload?.meta?.userKey === 'string' && payload.meta.userKey.trim()) ||
        (typeof payload?.mobile === 'string' && payload.mobile.replace(/[\s\-()]/g, '').toLowerCase()) ||
        store.pendingPaymentRefs[txRef];

      const settledOrder = await repoSettleGatewayOrder({
        orderId: txRef,
        providerLabel: 'Chapa',
        fallbackUserKey: targetUserKey,
        fallbackAmountETB: amount
      });

      if (!settledOrder.settled && amount > 0) {
        await repoInsertAuditTransaction({
          id: txRef,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          source: 'Chapa Live Payment Webhook',
          gateway: 'Chapa',
          grossETB: amount,
          memberShareETB: Math.round(amount * 0.70),
          bankReserveETB: Math.round(amount * 0.15),
          developerShareETB: Math.round(amount * 0.15),
          status: 'SETTLED'
        });
      }
      delete store.pendingPaymentRefs[txRef];
    }

    broadcastAll({
      type: 'payment-verified',
      txRef: payload?.tx_ref,
      amount: payload?.amount,
      status: payload?.status || 'success'
    });

    return res.status(200).json({ status: 'ok', received: true });
  } catch (err: any) {
    console.error('[Chapa Webhook Error]', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

app.post('/api/payments/stripe/create-intent', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const { amount, packageId, vipTier, currency = 'usd' } = req.body || {};
  const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!stripeKey || stripeKey.includes('MY_')) {
    return res.status(503).json({ status: 'unconfigured', message: 'STRIPE_SECRET_KEY is not configured.' });
  }

  const pkg = typeof packageId === 'string' && Object.prototype.hasOwnProperty.call(AUTHORITATIVE_COIN_PACKAGES, packageId)
    ? AUTHORITATIVE_COIN_PACKAGES[packageId]
    : undefined;
  const plan = vipTier === 'plus'
    ? AUTHORITATIVE_VIP_PLANS.plus
    : vipTier === 'vip'
      ? AUTHORITATIVE_VIP_PLANS.vip
      : undefined;
  const authoritativeUSD = pkg ? pkg.priceUSD : plan ? plan.priceUSD : Number(amount) || 0;
  if (!authoritativeUSD || authoritativeUSD < 0.5 || authoritativeUSD > 10000) {
    return res.status(400).json({ error: 'Valid packageId, vipTier, or bounded amount (>= 0.50 USD) is required.' });
  }

  const reference = `ow-stripe-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  try {
    const params = new URLSearchParams({
      amount: String(Math.round(authoritativeUSD * 100)),
      currency: String(currency).toLowerCase(),
      'metadata[order_ref]': reference,
      'metadata[user_key]': sess.userKey,
      'metadata[item_type]': plan ? 'vip' : pkg ? 'coins' : 'deposit',
      ...(pkg ? { 'metadata[package_id]': packageId } : {}),
      ...(plan ? { 'metadata[vip_tier]': plan.vipTier } : {})
    });
    const response = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });
    const data: any = await response.json();
    if (!response.ok) {
      return res.status(502).json(data);
    }
    await repoSavePendingGatewayOrder({
      orderId: reference,
      provider: 'stripe',
      userKey: sess.userKey,
      itemType: plan ? 'vip' : pkg ? 'coins' : 'deposit',
      packageId: pkg ? packageId : undefined,
      vipTier: plan ? plan.vipTier : undefined,
      coinsOWC: pkg ? pkg.totalCoins : Math.round(authoritativeUSD * 1000),
      grossETB: pkg ? pkg.priceETB : plan ? plan.priceETB : Math.round(authoritativeUSD * 120),
      grossUSD: authoritativeUSD,
      status: 'PENDING',
      createdAt: new Date().toISOString()
    });
    return res.status(200).json({ ...data, reference });
  } catch (err: any) {
    return res.status(502).json({ status: 'error', message: err?.message || 'Stripe API error' });
  }
});

app.post('/api/payments/stripe/webhook', async (req: Request, res: Response) => {
  try {
    const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret || webhookSecret.includes('MY_')) {
      return res.status(503).json({ error: 'STRIPE_WEBHOOK_SECRET is not configured on the server.' });
    }
    const sigHeader = String(req.headers['stripe-signature'] || '').trim();
    if (!sigHeader) {
      return res.status(401).json({ error: 'Missing Stripe-Signature header.' });
    }

    const parts = sigHeader.split(',');
    let timestampStr = '';
    const v1Sigs: string[] = [];
    for (const part of parts) {
      const [k, v] = part.split('=');
      if (k === 't' && v) timestampStr = v.trim();
      if (k === 'v1' && v) v1Sigs.push(v.trim().toLowerCase());
    }
    const tsSec = Number(timestampStr);
    if (!timestampStr || !Number.isFinite(tsSec) || Math.abs(Math.floor(Date.now() / 1000) - tsSec) > 300 || v1Sigs.length === 0) {
      return res.status(401).json({ error: 'Invalid or expired Stripe signature timestamp.' });
    }

    const rawStr = (req as any).rawBody instanceof Buffer
      ? (req as any).rawBody.toString('utf8')
      : JSON.stringify(req.body || {});
    const expectedHmac = crypto
      .createHmac('sha256', webhookSecret)
      .update(`${timestampStr}.${rawStr}`)
      .digest('hex')
      .toLowerCase();

    if (!v1Sigs.some((sig) => safeCompareStrings(sig, expectedHmac))) {
      return res.status(401).json({ error: 'Invalid Stripe webhook signature.' });
    }

    const event = req.body || {};
    const eventType = String(event?.type || '');
    const obj = event?.data?.object || {};
    const isPaid =
      eventType === 'payment_intent.succeeded' ||
      (eventType === 'checkout.session.completed' && String(obj?.payment_status || '').toLowerCase() === 'paid');

    if (isPaid) {
      const orderRef = String(obj?.metadata?.order_ref || obj?.id || '').trim();
      const userKey = String(obj?.metadata?.user_key || '').trim();
      const cents = Number(obj?.amount_received || obj?.amount_total || obj?.amount || 0);
      const fallbackETB = Math.round((cents / 100) * 120);
      if (orderRef) {
        const pending = await repoGetPendingGatewayOrder(orderRef);
        if (pending && cents < Math.round(pending.grossUSD * 100)) {
          return res.status(400).json({ error: 'Stripe paid amount is below expected order total.' });
        }
        await repoSettleGatewayOrder({
          orderId: orderRef,
          providerLabel: 'Stripe',
          fallbackUserKey: userKey || undefined,
          fallbackAmountETB: fallbackETB
        });
      }
    }
    return res.status(200).json({ received: true });
  } catch (err: any) {
    console.error('[Stripe Webhook Error]', err?.message || err);
    return res.status(500).json({ error: 'Stripe webhook processing failed.' });
  }
});

app.post('/api/payments/paypal/create-order', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const { amount, packageId, vipTier, currency = 'USD' } = req.body || {};
  const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
  const clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return res.status(503).json({ status: 'unconfigured', message: 'PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET not configured.' });
  }

  const pkg = typeof packageId === 'string' && Object.prototype.hasOwnProperty.call(AUTHORITATIVE_COIN_PACKAGES, packageId)
    ? AUTHORITATIVE_COIN_PACKAGES[packageId]
    : undefined;
  const plan = vipTier === 'plus'
    ? AUTHORITATIVE_VIP_PLANS.plus
    : vipTier === 'vip'
      ? AUTHORITATIVE_VIP_PLANS.vip
      : undefined;
  const authoritativeUSD = pkg ? pkg.priceUSD : plan ? plan.priceUSD : Number(amount) || 0;
  if (!authoritativeUSD || authoritativeUSD < 0.5 || authoritativeUSD > 10000) {
    return res.status(400).json({ error: 'Valid packageId, vipTier, or bounded amount (>= 0.50 USD) is required.' });
  }

  try {
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const base = process.env.NODE_ENV === 'production' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
    const tokenRes = await fetch(`${base}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    });
    const tokenData: any = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(502).json({ status: 'error', message: 'PayPal auth failed' });
    }
    const orderRes = await fetch(`${base}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [{ amount: { currency_code: currency, value: authoritativeUSD.toFixed(2) } }]
      })
    });
    const orderData: any = await orderRes.json();
    if (!orderRes.ok || !orderData?.id) {
      return res.status(502).json(orderData);
    }
    await repoSavePendingGatewayOrder({
      orderId: String(orderData.id),
      provider: 'paypal',
      userKey: sess.userKey,
      itemType: plan ? 'vip' : pkg ? 'coins' : 'deposit',
      packageId: pkg ? packageId : undefined,
      vipTier: plan ? plan.vipTier : undefined,
      coinsOWC: pkg ? pkg.totalCoins : Math.round(authoritativeUSD * 1000),
      grossETB: pkg ? pkg.priceETB : plan ? plan.priceETB : Math.round(authoritativeUSD * 120),
      grossUSD: authoritativeUSD,
      status: 'PENDING',
      createdAt: new Date().toISOString()
    });
    const approveUrl = Array.isArray(orderData.links)
      ? orderData.links.find((l: any) => l?.rel === 'approve')?.href
      : undefined;
    return res.status(200).json({ ...orderData, approveUrl });
  } catch (err: any) {
    return res.status(502).json({ status: 'error', message: err?.message || 'PayPal API error' });
  }
});

app.post('/api/payments/paypal/capture-order', requireUserAuth, async (req: Request, res: Response) => {
  const sess = (req as any).authSession;
  const orderId = String(req.body?.orderId || '').trim();
  if (!orderId) {
    return res.status(400).json({ error: 'PayPal orderId is required.' });
  }
  const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
  const clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return res.status(503).json({ status: 'unconfigured', message: 'PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET not configured.' });
  }

  const pending = await repoGetPendingGatewayOrder(orderId);
  if (!pending || pending.provider !== 'paypal' || pending.userKey !== sess.userKey) {
    return res.status(404).json({ error: 'PayPal order not found for your account.' });
  }
  if (pending.status === 'SETTLED') {
    const wallet = await repoGetWallet(sess.userKey);
    return res.json({ status: 'completed', wallet });
  }

  try {
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const base = process.env.NODE_ENV === 'production' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
    const tokenRes = await fetch(`${base}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    });
    const tokenData: any = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(502).json({ error: 'PayPal auth failed.' });
    }
    const capRes = await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'Content-Type': 'application/json'
      }
    });
    const capData: any = await capRes.json().catch(() => ({}));
    if (!capRes.ok || String(capData?.status || '').toUpperCase() !== 'COMPLETED') {
      return res.status(400).json({
        error: capData?.message || 'PayPal payment has not been approved/completed yet.'
      });
    }
    const capturedAmount = Number(
      capData?.purchase_units?.[0]?.payments?.captures?.[0]?.amount?.value || pending.grossUSD
    );
    if (capturedAmount + 0.01 < pending.grossUSD) {
      return res.status(400).json({ error: 'Captured PayPal amount is less than expected order total.' });
    }
    const settled = await repoSettleGatewayOrder({
      orderId,
      providerLabel: 'PayPal'
    });
    if (!settled.settled) {
      const wallet = await repoGetWallet(sess.userKey);
      return res.json({ status: 'completed', wallet });
    }
    return res.json({
      status: 'completed',
      wallet: settled.wallet,
      transaction: settled.transaction
    });
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'PayPal capture failed.' });
  }
});

app.post('/api/payments/lemonsqueezy/webhook', async (req: Request, res: Response) => {
  try {
    const secret = (process.env.LEMONSQUEEZY_WEBHOOK_SECRET || '').trim();
    if (!secret || secret.includes('MY_')) {
      return res.status(503).json({ error: 'LEMONSQUEEZY_WEBHOOK_SECRET is not configured.' });
    }
    const sigHeader = String(req.headers['x-signature'] || '').trim().toLowerCase();
    if (!sigHeader) {
      return res.status(401).json({ error: 'Missing X-Signature header.' });
    }
    const rawBuf = (req as any).rawBody instanceof Buffer
      ? (req as any).rawBody
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const expected = crypto.createHmac('sha256', secret).update(rawBuf).digest('hex').toLowerCase();
    if (!safeCompareStrings(sigHeader, expected)) {
      return res.status(401).json({ error: 'Invalid Lemon Squeezy signature.' });
    }
    const payload = req.body || {};
    const eventName = String(payload?.meta?.event_name || '');
    const orderStatus = String(payload?.data?.attributes?.status || '').toLowerCase();
    const orderRef = String(payload?.meta?.custom_data?.order_ref || payload?.data?.id || '').trim();
    if ((eventName === 'order_created' || eventName === 'subscription_payment_success') && orderStatus === 'paid' && orderRef) {
      await repoSettleGatewayOrder({
        orderId: orderRef,
        providerLabel: 'Lemon Squeezy'
      });
    }
    return res.status(200).json({ received: true });
  } catch (err: any) {
    console.error('[Lemon Squeezy Webhook Error]', err?.message || err);
    return res.status(500).json({ error: 'Lemon Squeezy webhook failed.' });
  }
});

app.post('/api/payments/nowpayments/webhook', async (req: Request, res: Response) => {
  try {
    const ipnSecret = (process.env.NOWPAYMENTS_IPN_SECRET || '').trim();
    if (!ipnSecret || ipnSecret.includes('MY_')) {
      return res.status(503).json({ error: 'NOWPAYMENTS_IPN_SECRET is not configured.' });
    }
    const sigHeader = String(req.headers['x-nowpayments-sig'] || '').trim().toLowerCase();
    if (!sigHeader) {
      return res.status(401).json({ error: 'Missing x-nowpayments-sig header.' });
    }
    const canonicalJson = JSON.stringify(sortObjectKeys(req.body || {}));
    const expected = crypto.createHmac('sha512', ipnSecret).update(canonicalJson).digest('hex').toLowerCase();
    if (!safeCompareStrings(sigHeader, expected)) {
      return res.status(401).json({ error: 'Invalid NOWPayments IPN signature.' });
    }
    const payload = req.body || {};
    const statusStr = String(payload?.payment_status || '').toLowerCase();
    const orderId = String(payload?.order_id || '').trim();
    if ((statusStr === 'finished' || statusStr === 'confirmed') && orderId) {
      await repoSettleGatewayOrder({
        orderId,
        providerLabel: 'NOWPayments Crypto'
      });
    }
    return res.status(200).json({ received: true });
  } catch (err: any) {
    console.error('[NOWPayments Webhook Error]', err?.message || err);
    return res.status(500).json({ error: 'NOWPayments webhook failed.' });
  }
});

app.get('/api/health', async (_req: Request, res: Response) => {
  const registeredUsers = await repoCountUsers().catch(() => Object.keys(store.users).length);
  res.json({
    status: 'healthy',
    activeRooms: rooms.size,
    connectedUsers: clients.size,
    registeredUsers,
    databaseConnected: dbReady,
    redisConnected: redisReady,
    aiReady: !!geminiClient,
    wsMediaRelay: true,
    sfuConfigured: !!(
      process.env.LIVEKIT_URL &&
      !process.env.LIVEKIT_URL.includes('your-livekit-cluster') &&
      process.env.LIVEKIT_API_KEY &&
      process.env.LIVEKIT_API_SECRET
    ),
    turnConfigured: !!(
      (process.env.TURN_URL && !process.env.TURN_URL.includes('turn.example.com')) ||
      (process.env.CLOUDFLARE_TURN_TOKEN_ID && process.env.CLOUDFLARE_TURN_API_TOKEN)
    ),
    timestamp: new Date().toISOString()
  });
});

app.get(['/Word.docx', '/word.docx'], (_req: Request, res: Response) => {
  const wordPath = path.resolve(process.cwd(), 'Word.docx');
  if (!fs.existsSync(wordPath)) {
    return res.status(404).type('text/plain').send('Word.docx not found');
  }
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="Word.docx"');
  return res.sendFile(wordPath);
});

// Pre-compressed static gzip cache so weak mobile & Telegram/IMO networks load 5x faster
const staticGzipCache = new Map<string, { mtimeMs: number; gz: Buffer; contentType: string }>();

function sendCompressedFile(
  req: Request,
  res: Response,
  filePath: string,
  contentType: string,
  cacheControl: string
): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;

    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Vary', 'Accept-Encoding');

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (acceptEncoding.includes('gzip') && stat.size > 512) {
      let cached = staticGzipCache.get(filePath);
      if (!cached || cached.mtimeMs !== stat.mtimeMs) {
        const raw = fs.readFileSync(filePath);
        cached = {
          mtimeMs: stat.mtimeMs,
          gz: zlib.gzipSync(raw, { level: 6 }),
          contentType
        };
        staticGzipCache.set(filePath, cached);
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', cached.gz.length);
      res.send(cached.gz);
      return true;
    }

    res.sendFile(filePath);
    return true;
  } catch {
    return false;
  }
}

// Setup Vite middleware in dev or static serving with long-lived edge caching in production
async function startServer() {
  await Promise.all([initDatabase(), initRedis()]);
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(__dirname, 'dist');
  const hasDist = fs.existsSync(distPath) && fs.existsSync(path.resolve(distPath, 'index.html'));

  if (!isProd && !hasDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    // 1. Gzipped Immutable Hashed Assets (strict 404 if missing — NEVER serve HTML for JS/CSS)
    app.get('/assets/*', (req: Request, res: Response) => {
      const rel = req.path.replace(/^\/assets\//, '');
      const fullPath = path.resolve(distPath, 'assets', rel);
      if (!fullPath.startsWith(path.resolve(distPath, 'assets'))) {
        return res.status(403).end();
      }
      const ext = path.extname(fullPath).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.json': 'application/json; charset=utf-8',
        '.woff2': 'font/woff2',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.webp': 'image/webp'
      };
      const contentType = mimeMap[ext];
      if (contentType && (ext === '.js' || ext === '.mjs' || ext === '.css' || ext === '.svg' || ext === '.json')) {
        if (sendCompressedFile(req, res, fullPath, contentType, 'public, max-age=31536000, immutable')) {
          return;
        }
        return res.status(404).type('text/plain').send('Asset not found');
      }
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return res.sendFile(fullPath);
      }
      return res.status(404).type('text/plain').send('Asset not found');
    });

    // 2. Service Worker must ALWAYS revalidate so updates take effect immediately
    app.get('/sw.js', (req: Request, res: Response) => {
      const swPath = path.resolve(distPath, 'sw.js');
      if (!sendCompressedFile(req, res, swPath, 'application/javascript; charset=utf-8', 'no-store, no-cache, must-revalidate')) {
        res.status(404).end();
      }
    });

    // 3. Static public files (manifest, icons, screenshots) WITHOUT index.html caching
    app.use(express.static(distPath, { index: false, maxAge: '10m' }));

    // 4. Never fall through missing static asset extensions to index.html
    app.get('*', (req: Request, res: Response) => {
      if (/\.(js|mjs|css|map|json|svg|png|jpg|jpeg|webp|ico|woff2?)$/i.test(req.path)) {
        return res.status(404).type('text/plain').send('Not found');
      }
      const indexPath = path.resolve(distPath, 'index.html');
      if (!sendCompressedFile(
        req,
        res,
        indexPath,
        'text/html; charset=utf-8',
        'no-store, no-cache, must-revalidate, proxy-revalidate'
      )) {
        res.status(500).send('App bundle unavailable');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Oneworld Server] Running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Oneworld Server] Startup error:', err);
});
