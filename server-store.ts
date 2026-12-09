import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type KeyTier = "basic" | "plus" | "vip" | "admin";
export type KeyStatus = "active" | "paused" | "revoked" | "banned";
export type ProviderId = "linkvertise" | "lootlabs" | "mtc_ads";

export interface KeySession {
  sessionId: string;
  userId: string;
  lastSeen: number;
  userAgent: string;
}

export interface AccessKeyRecord {
  key: string;
  tier: KeyTier;
  provider: ProviderId | "admin" | "manual";
  status: KeyStatus;
  createdAt: number;
  expiresAt: number; // 0 = lifetime
  durationHours: number;
  maxDevices: number; // 0 = unlimited
  sessions: KeySession[];
  boundEmail: string;
  note: string;
  banReason: string;
  uses: number;
  lastUsedAt: number | null;
}

export interface BanRecord {
  id: string;
  targetType: "key" | "userId" | "session";
  targetValue: string;
  reason: string;
  createdAt: number;
  banUntil: number; // 0 = permanent
}

export interface ProviderSetting {
  enabled: boolean;
  locked: boolean;
  duration: number;
  tier: KeyTier;
  status: string;
  tag: string;
  subtitle: string;
  cooldownMinutes: number;
  targetUrl: string;
  waitSeconds: number;
}

export interface TierPermission {
  autoGift: boolean;
  watermarkExempt: boolean;
  classicTheme: boolean;
  maxSendAmount: number;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  message: string;
  type: "info" | "warning" | "success" | "urgent";
  target: "all" | "store" | "gateway";
  active: boolean;
  dismissible: boolean;
  createdAt: number;
}

export interface SupportTicket {
  id: string;
  type?: "bug" | "suggestion";
  message: string;
  email: string;
  key: string;
  createdAt: number;
  status: "open" | "resolved";
  reply: string;
  repliedAt: number | null;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actor: string;
  details: string;
  timestamp: number;
}

export interface AdminAccount {
  email: string;
  passwordHash: string;
}

export interface StoreDatabase {
  admin: AdminAccount;
  admins: AdminAccount[];
  gateway: {
    title: string;
    subtitle: string;
    serverStatusText: string;
    buyKeyUrl: string;
    googleSignInEnabled: boolean;
    maintenanceMode: boolean;
    maintenanceMessage: string;
    requireKeyForStore: boolean;
    defaultRobuxBalance: number;
    providers: Record<ProviderId, ProviderSetting>;
  };
  tierPermissions: Record<KeyTier, TierPermission>;
  keys: AccessKeyRecord[];
  bans: BanRecord[];
  announcements: AnnouncementRecord[];
  supportTickets: SupportTicket[];
  auditLogs: AuditLogEntry[];
  storeConfig: Record<string, unknown>;
  stats: {
    totalClaims: number;
    totalVerifications: number;
    claimsByProvider: Record<string, number>;
  };
  claimCooldowns: Record<string, number>;
}

const DEFAULT_ADMIN_EMAIL = "namoc766@gmail.com";
// Salted scrypt hashes for initial admin bootstrap (never stores plaintext in code)
const DEFAULT_ADMIN_HASH =
  "2405b75161f784943e254d100539a719:93c125e6ba6fd59dfac1f137b0e3eb3673a17bd18f57f33aae34e4ca90bc9963a080ba0fea2b917903fcd764d34892c7387a1a23d645c2907926928b38924674";

const DEFAULT_ADMINS: AdminAccount[] = [
  {
    email: DEFAULT_ADMIN_EMAIL,
    passwordHash: DEFAULT_ADMIN_HASH,
  },
  {
    email: "manjirosano44122@mtc.hub",
    passwordHash:
      "b9a7da5a2b785eb15ae829dcb2bc4e85:b74bcd20bb5ed5476666726362dbd4457d265bc539ff3cbec100e8c061453b53a3fb23ef7a0dfcb4031b201a9d997160a16f986cc14a142a54ef992110302ce6",
  },
];

const ROOT_DIR = fs.existsSync(path.resolve(process.cwd(), "package.json"))
  ? process.cwd()
  : __dirname;
const DATA_DIR = path.resolve(ROOT_DIR, "data");
const DB_PATH = path.join(DATA_DIR, "store-db.json");
const DB_BACKUP_PATH = path.join(DATA_DIR, "store-db.json.bak");
const DB_TMP_PATH = path.join(DATA_DIR, "store-db.json.tmp");

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const activeAdminTokens = new Map<string, { email: string; expiresAt: number }>();

function loadInitialStoreConfig(): Record<string, unknown> {
  const prodPath = path.resolve(__dirname, "dist/assets/store-config.json");
  const devPath = path.resolve(__dirname, "public/assets/store-config.json");
  const cfgPath = fs.existsSync(prodPath) ? prodPath : devPath;
  if (fs.existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
      return parsed.config || parsed;
    } catch {
      // ignore
    }
  }
  return {};
}

function createDefaultDb(): StoreDatabase {
  const now = Date.now();
  return {
    admin: { ...DEFAULT_ADMINS[0] },
    admins: DEFAULT_ADMINS.map((a) => ({ ...a })),
    gateway: {
      title: "Access Gateway",
      subtitle: "Enter your access key below or complete verification to receive a key.",
      serverStatusText: "Server Online",
      buyKeyUrl: "https://discord.gg/6zEkP9jdM",
      googleSignInEnabled: true,
      maintenanceMode: false,
      maintenanceMessage: "The store and gateway are temporarily undergoing maintenance. Please check back shortly.",
      requireKeyForStore: true,
      defaultRobuxBalance: 0,
      providers: {
        linkvertise: {
          enabled: true,
          locked: false,
          duration: 6,
          tier: "basic",
          status: "working",
          tag: "FAST",
          subtitle: "Fast Key",
          cooldownMinutes: 0,
          targetUrl: "",
          waitSeconds: 5,
        },
        lootlabs: {
          enabled: true,
          locked: false,
          duration: 2,
          tier: "basic",
          status: "working",
          tag: "",
          subtitle: "Quick Tasks",
          cooldownMinutes: 0,
          targetUrl: "",
          waitSeconds: 5,
        },
        mtc_ads: {
          enabled: true,
          locked: false,
          duration: 12,
          tier: "plus",
          status: "working",
          tag: "POPULAR",
          subtitle: "Made by MTC",
          cooldownMinutes: 0,
          targetUrl: "",
          waitSeconds: 5,
        },
      },
    },
    tierPermissions: {
      basic: { autoGift: true, watermarkExempt: false, classicTheme: false, maxSendAmount: 50000 },
      plus: { autoGift: true, watermarkExempt: true, classicTheme: true, maxSendAmount: 250000 },
      vip: { autoGift: true, watermarkExempt: true, classicTheme: true, maxSendAmount: 10000000 },
      admin: { autoGift: true, watermarkExempt: true, classicTheme: true, maxSendAmount: 999999999 },
    },
    keys: [
      {
        key: "MTC-VIP-2026-MASTER",
        tier: "vip",
        provider: "admin",
        status: "active",
        createdAt: now,
        expiresAt: 0,
        durationHours: 0,
        maxDevices: 0,
        sessions: [],
        boundEmail: "",
        note: "Default VIP Lifetime Key",
        banReason: "",
        uses: 0,
        lastUsedAt: null,
      },
    ],
    bans: [],
    announcements: [],
    supportTickets: [],
    auditLogs: [
      {
        id: "log_" + now,
        action: "SYSTEM_INIT",
        actor: "system",
        details: "Gateway & Admin Control Panel initialized",
        timestamp: now,
      },
    ],
    storeConfig: loadInitialStoreConfig(),
    stats: {
      totalClaims: 0,
      totalVerifications: 0,
      claimsByProvider: { linkvertise: 0, lootlabs: 0, mtc_ads: 0 },
    },
    claimCooldowns: {},
  };
}

let db: StoreDatabase;
db = loadDb();

function mergeParsedDb(parsed: Partial<StoreDatabase>): StoreDatabase {
  const def = createDefaultDb();
  const parsedProviders = (parsed.gateway && parsed.gateway.providers) || ({} as Partial<Record<ProviderId, ProviderSetting>>);
  const primaryAdmin: AdminAccount = { ...def.admin, ...(parsed.admin || {}) };
  const mergedAdmins: AdminAccount[] = [];
  const seenEmails = new Set<string>();
  const pushAdmin = (acc?: Partial<AdminAccount>) => {
    const email = String(acc?.email || "").trim().toLowerCase();
    const passwordHash = String(acc?.passwordHash || "").trim();
    if (!email || !passwordHash || seenEmails.has(email)) return;
    seenEmails.add(email);
    mergedAdmins.push({ email, passwordHash });
  };
  if (Array.isArray(parsed.admins)) {
    for (const a of parsed.admins) pushAdmin(a);
  }
  pushAdmin(primaryAdmin);
  for (const a of DEFAULT_ADMINS) pushAdmin(a);

  return {
    ...def,
    ...parsed,
    admin: primaryAdmin,
    admins: mergedAdmins,
    gateway: {
      ...def.gateway,
      ...(parsed.gateway || {}),
      providers: {
        linkvertise: { ...def.gateway.providers.linkvertise, ...(parsedProviders.linkvertise || {}) },
        lootlabs: { ...def.gateway.providers.lootlabs, ...(parsedProviders.lootlabs || {}) },
        mtc_ads: { ...def.gateway.providers.mtc_ads, ...(parsedProviders.mtc_ads || {}) },
      },
    },
    tierPermissions: { ...def.tierPermissions, ...(parsed.tierPermissions || {}) },
    keys: Array.isArray(parsed.keys) ? parsed.keys : def.keys,
    bans: Array.isArray(parsed.bans) ? parsed.bans : [],
    announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
    supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [],
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : def.auditLogs,
    storeConfig:
      parsed.storeConfig && Object.keys(parsed.storeConfig).length > 0
        ? parsed.storeConfig
        : def.storeConfig,
    stats: { ...def.stats, ...(parsed.stats || {}) },
    claimCooldowns: parsed.claimCooldowns || {},
  };
}

function tryReadJsonFile(filePath: string): Partial<StoreDatabase> | null {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, "utf-8");
  if (!raw || !raw.trim()) return null;
  const parsed = JSON.parse(raw) as Partial<StoreDatabase>;
  if (!parsed || typeof parsed !== "object") return null;
  return parsed;
}

function loadDb(): StoreDatabase {
  try {
    const primary = tryReadJsonFile(DB_PATH);
    if (primary) {
      const merged = mergeParsedDb(primary);
      if (!Array.isArray(primary.admins) || primary.admins.length !== merged.admins.length) {
        saveDb(merged);
      }
      return merged;
    }
  } catch (err) {
    console.warn("[store-db] Primary DB read failed, checking backup:", (err as Error).message);
  }

  try {
    const backup = tryReadJsonFile(DB_BACKUP_PATH);
    if (backup) {
      console.warn("[store-db] Recovered store database from backup file.");
      const recovered = mergeParsedDb(backup);
      saveDb(recovered);
      return recovered;
    }
  } catch (err) {
    console.warn("[store-db] Backup DB read failed:", (err as Error).message);
  }

  const initial = createDefaultDb();
  saveDb(initial);
  return initial;
}

export function saveDb(next: StoreDatabase = db): void {
  db = next;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const serialized = JSON.stringify(db, null, 2);
    // Validate serialized JSON before touching disk
    if (!serialized || serialized.length < 20) return;

    // Keep last known good copy in .bak before replacing primary
    if (fs.existsSync(DB_PATH)) {
      try {
        const current = fs.readFileSync(DB_PATH, "utf-8");
        if (current && current.trim().startsWith("{")) {
          fs.writeFileSync(DB_BACKUP_PATH, current);
        }
      } catch {
        // ignore backup error
      }
    }

    fs.writeFileSync(DB_TMP_PATH, serialized);
    fs.renameSync(DB_TMP_PATH, DB_PATH);
  } catch (err) {
    console.error("[store-db] Failed to persist DB:", (err as Error).message);
  }
}

export function getDb(): StoreDatabase {
  return db;
}

export function addAuditLog(action: string, actor: string, details: string): void {
  db.auditLogs.unshift({
    id: "log_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex"),
    action,
    actor,
    details,
    timestamp: Date.now(),
  });
  if (db.auditLogs.length > 200) {
    db.auditLogs.length = 200;
  }
  saveDb();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  if (!salt || !hex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyAdminCredentials(email: string, password: string): boolean {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !password) return false;

  const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const envPass = process.env.ADMIN_PASSWORD || "";
  if (envEmail && envPass && cleanEmail === envEmail) {
    const a = Buffer.from(password);
    const b = Buffer.from(envPass);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  const list = Array.isArray(db.admins) && db.admins.length > 0 ? db.admins : [db.admin];
  const matched = list.find((item) => item.email.trim().toLowerCase() === cleanEmail);
  if (matched) {
    return verifyPassword(password, matched.passwordHash);
  }
  if (db.admin.email.trim().toLowerCase() === cleanEmail) {
    return verifyPassword(password, db.admin.passwordHash);
  }
  return false;
}

export function updateAdminPassword(email: string, currentPassword: string, newPassword: string): boolean {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) return false;
  if (!Array.isArray(db.admins)) {
    db.admins = [{ ...db.admin }];
  }
  const target = db.admins.find((item) => item.email.trim().toLowerCase() === cleanEmail);
  const currentHash = target ? target.passwordHash : db.admin.email.trim().toLowerCase() === cleanEmail ? db.admin.passwordHash : "";
  if (!currentHash || !verifyPassword(currentPassword, currentHash)) {
    return false;
  }
  const nextHash = hashPassword(newPassword);
  if (target) {
    target.passwordHash = nextHash;
  } else {
    db.admins.push({ email: cleanEmail, passwordHash: nextHash });
  }
  if (db.admin.email.trim().toLowerCase() === cleanEmail) {
    db.admin.passwordHash = nextHash;
  }
  saveDb();
  return true;
}

export function issueAdminToken(email: string): string {
  const payload = `${email}|${Date.now()}|${crypto.randomBytes(16).toString("hex")}`;
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
  const token = Buffer.from(`${payload}|${sig}`).toString("base64url");
  activeAdminTokens.set(token, {
    email,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  });
  return token;
}

export function verifyAdminToken(token: string): { valid: boolean; email?: string } {
  const clean = String(token || "").trim();
  if (!clean) return { valid: false };
  const record = activeAdminTokens.get(clean);
  if (!record) return { valid: false };
  if (Date.now() > record.expiresAt) {
    activeAdminTokens.delete(clean);
    return { valid: false };
  }
  return { valid: true, email: record.email };
}

export function revokeAdminToken(token: string): void {
  activeAdminTokens.delete(String(token || "").trim());
}

export function generateKeyCode(prefix = "MTC"): string {
  const seg = () => crypto.randomBytes(2).toString("hex").toUpperCase();
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6) || "MTC";
  return `${cleanPrefix}-${seg()}-${seg()}-${seg()}`;
}

export function checkTargetBan(params: { key?: string; userId?: string; sessionId?: string }): BanRecord | null {
  const now = Date.now();
  // prune expired bans
  db.bans = db.bans.filter((b) => b.banUntil === 0 || b.banUntil > now);
  for (const ban of db.bans) {
    if (ban.targetType === "key" && params.key && ban.targetValue.toUpperCase() === params.key.toUpperCase()) {
      return ban;
    }
    if (ban.targetType === "userId" && params.userId && ban.targetValue === params.userId) {
      return ban;
    }
    if (ban.targetType === "session" && params.sessionId && ban.targetValue === params.sessionId) {
      return ban;
    }
  }
  return null;
}

export function verifyStoreKey(params: {
  key: string;
  userId?: string;
  sessionId?: string;
  userAgent?: string;
}): {
  ok: boolean;
  status: number;
  valid: boolean;
  code?: string;
  error?: string;
  banned?: boolean;
  banUntil?: number;
  reason?: string;
  tier?: KeyTier;
  expiresAt?: number;
  permissions?: TierPermission;
} {
  const cleanKey = String(params.key || "").trim().toUpperCase();
  if (!cleanKey) {
    return { ok: false, status: 400, valid: false, code: "KEY_REQUIRED", error: "Access key is required." };
  }

  const ban = checkTargetBan({ key: cleanKey, userId: params.userId, sessionId: params.sessionId });
  if (ban) {
    return {
      ok: false,
      status: 403,
      valid: false,
      code: "KEY_BANNED",
      banned: true,
      banUntil: ban.banUntil,
      reason: ban.reason || "Your access has been restricted by an administrator.",
      error: ban.reason || "Access banned.",
    };
  }

  const record = db.keys.find((k) => k.key.toUpperCase() === cleanKey);
  if (!record) {
    return { ok: false, status: 401, valid: false, code: "KEY_NOT_FOUND", error: "Invalid key. Please check your key or generate a new one." };
  }
  if (record.status === "banned") {
    return {
      ok: false,
      status: 403,
      valid: false,
      code: "KEY_BANNED",
      banned: true,
      banUntil: 0,
      reason: record.banReason || "Key banned by admin.",
      error: record.banReason || "Key banned by admin.",
    };
  }
  if (record.status === "revoked") {
    return { ok: false, status: 401, valid: false, code: "KEY_REVOKED", error: "This key has been revoked by an administrator." };
  }
  if (record.status === "paused") {
    return { ok: false, status: 403, valid: false, code: "KEY_PAUSED", error: "This key is currently paused by an administrator." };
  }
  if (record.expiresAt > 0 && Date.now() >= record.expiresAt) {
    return { ok: false, status: 401, valid: false, code: "KEY_EXPIRED", error: "Your access key has expired. Please obtain a fresh key." };
  }

  const sid = String(params.sessionId || "").trim() || "sess_" + crypto.randomBytes(4).toString("hex");
  const uid = String(params.userId || "").trim() || "guest";
  const now = Date.now();
  // prune stale sessions older than 24h
  record.sessions = record.sessions.filter((s) => now - s.lastSeen < 24 * 60 * 60 * 1000);
  const existingSess = record.sessions.find((s) => s.sessionId === sid);
  if (existingSess) {
    existingSess.lastSeen = now;
    existingSess.userId = uid;
  } else {
    if (record.maxDevices > 0 && record.sessions.length >= record.maxDevices) {
      return {
        ok: false,
        status: 403,
        valid: false,
        code: "DEVICE_LIMIT",
        error: `Device limit reached (${record.maxDevices} max devices). Reset devices or get a new key.`,
      };
    }
    record.sessions.push({
      sessionId: sid,
      userId: uid,
      lastSeen: now,
      userAgent: String(params.userAgent || "").slice(0, 140),
    });
  }

  record.uses += 1;
  record.lastUsedAt = now;
  db.stats.totalVerifications += 1;
  saveDb();

  const perms = db.tierPermissions[record.tier] || db.tierPermissions.basic;
  return {
    ok: true,
    status: 200,
    valid: true,
    tier: record.tier,
    expiresAt: record.expiresAt,
    permissions: perms,
  };
}

export function claimProviderKey(providerId: ProviderId, userId: string): {
  ok: boolean;
  status: number;
  error?: string;
  key?: AccessKeyRecord;
  retryAfterSeconds?: number;
} {
  const provider = db.gateway.providers[providerId];
  if (!provider) {
    return { ok: false, status: 400, error: "Unknown provider." };
  }
  if (db.gateway.maintenanceMode) {
    return { ok: false, status: 503, error: db.gateway.maintenanceMessage || "Gateway is under maintenance." };
  }
  if (!provider.enabled || provider.locked) {
    return { ok: false, status: 403, error: "This provider is currently locked by the administrator." };
  }

  const cdKey = `${providerId}:${userId || "anon"}`;
  const lastClaim = db.claimCooldowns[cdKey] || 0;
  const cdMs = Math.max(0, Number(provider.cooldownMinutes || 0)) * 60 * 1000;
  if (cdMs > 0 && Date.now() - lastClaim < cdMs) {
    const waitSec = Math.ceil((cdMs - (Date.now() - lastClaim)) / 1000);
    return {
      ok: false,
      status: 429,
      error: `Please wait ${waitSec}s before claiming another key from ${providerId}.`,
      retryAfterSeconds: waitSec,
    };
  }

  const now = Date.now();
  const durationHours = Math.max(1, Number(provider.duration || 6));
  const expiresAt = now + durationHours * 60 * 60 * 1000;
  const newKey: AccessKeyRecord = {
    key: generateKeyCode("MTC"),
    tier: provider.tier || "basic",
    provider: providerId,
    status: "active",
    createdAt: now,
    expiresAt,
    durationHours,
    maxDevices: 2,
    sessions: [],
    boundEmail: "",
    note: `Claimed via ${providerId} (${durationHours}h)`,
    banReason: "",
    uses: 0,
    lastUsedAt: null,
  };

  db.keys.unshift(newKey);
  db.claimCooldowns[cdKey] = now;
  db.stats.totalClaims += 1;
  db.stats.claimsByProvider[providerId] = (db.stats.claimsByProvider[providerId] || 0) + 1;
  addAuditLog("KEY_CLAIMED", userId || "guest", `${newKey.key} (${newKey.tier}, ${durationHours}h via ${providerId})`);
  saveDb();

  return { ok: true, status: 200, key: newKey };
}

export function resetDatabaseToDefaults(): StoreDatabase {
  const fresh = createDefaultDb();
  saveDb(fresh);
  return fresh;
}
