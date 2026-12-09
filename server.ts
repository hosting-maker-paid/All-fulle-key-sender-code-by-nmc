import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  addAuditLog,
  checkTargetBan,
  claimProviderKey,
  generateKeyCode,
  getDb,
  issueAdminToken,
  resetDatabaseToDefaults,
  revokeAdminToken,
  saveDb,
  updateAdminPassword,
  verifyAdminCredentials,
  verifyAdminToken,
  verifyStoreKey,
  type KeyStatus,
  type KeyTier,
  type ProviderId,
  type ProviderSetting,
} from "./server-store.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebasePublicConfig {
  projectId: string;
  appId?: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
}

function loadFirebasePublicConfig(): FirebasePublicConfig | null {
  try {
    const cfgPath = path.resolve(__dirname, "firebase-applet-config.json");
    if (!fs.existsSync(cfgPath)) return null;
    const raw = fs.readFileSync(cfgPath, "utf-8");
    const parsed = JSON.parse(raw) as FirebasePublicConfig;
    if (!parsed || !parsed.apiKey || !parsed.projectId) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ valid: boolean; uid?: string; email?: string; emailVerified?: boolean; error?: string }> {
  const token = String(idToken || "").trim();
  if (!token) {
    return { valid: false, error: "Firebase ID token is required." };
  }
  const cfg = loadFirebasePublicConfig();
  if (!cfg || !cfg.apiKey) {
    return { valid: false, error: "Firebase configuration unavailable on server." };
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(5000),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>;
      error?: { message?: string };
    };
    if (!res.ok || !Array.isArray(json.users) || json.users.length === 0) {
      return { valid: false, error: json.error?.message || "Invalid or expired Google session token." };
    }
    const user = json.users[0];
    if (user.disabled) {
      return { valid: false, error: "This Google account is disabled." };
    }
    if (!user.email) {
      return { valid: false, error: "Google account email not found." };
    }
    return {
      valid: true,
      uid: user.localId || "",
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
    };
  } catch {
    return { valid: false, error: "Could not verify Google token with Firebase Auth." };
  }
}

const DEFAULT_AVATAR =
  "https://tr.rbxcdn.com/30DAY-AvatarHeadshot-310966282D3529E36976BF6B07B1DC90-Png/150/150/AvatarHeadshot/Png/noFilter";

function sanitizeHttpUrl(raw: unknown): string {
  const val = String(raw ?? "").trim();
  if (!val) return "";
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return "";
}

function isValidHttpUrlOrEmpty(raw: unknown): boolean {
  const val = String(raw ?? "").trim();
  if (!val) return true;
  return sanitizeHttpUrl(val) !== "";
}

interface RobloxUserItem {
  userId: number;
  username: string;
  displayName: string;
  avatar: string;
  created: string | null;
  isVerified: boolean;
}

const FALLBACK_PLAYERS: RobloxUserItem[] = [
  { userId: 1, username: "Roblox", displayName: "Roblox", avatar: DEFAULT_AVATAR, created: "2006-02-27T21:06:40.3Z", isVerified: true },
  { userId: 156, username: "builderman", displayName: "builderman", avatar: DEFAULT_AVATAR, created: "2006-04-28T00:00:00Z", isVerified: true },
  { userId: 261, username: "Shedletsky", displayName: "Shedletsky", avatar: DEFAULT_AVATAR, created: "2006-05-01T00:00:00Z", isVerified: true },
  { userId: 13268404, username: "Stickmasterluke", displayName: "Stickmasterluke", avatar: DEFAULT_AVATAR, created: "2010-12-01T00:00:00Z", isVerified: true },
  { userId: 44890524, username: "asimo3089", displayName: "asimo3089", avatar: DEFAULT_AVATAR, created: "2013-07-10T00:00:00Z", isVerified: true },
  { userId: 39205363, username: "badcc", displayName: "badcc", avatar: DEFAULT_AVATAR, created: "2013-02-15T00:00:00Z", isVerified: true },
  { userId: 5844618, username: "Merely", displayName: "Merely", avatar: DEFAULT_AVATAR, created: "2009-12-10T00:00:00Z", isVerified: true },
  { userId: 6416640, username: "Seranok", displayName: "Seranok", avatar: DEFAULT_AVATAR, created: "2010-01-12T00:00:00Z", isVerified: true },
  { userId: 2457249, username: "CloneTrooper1019", displayName: "CloneTrooper1019", avatar: DEFAULT_AVATAR, created: "2009-03-04T00:00:00Z", isVerified: true },
  { userId: 91761144, username: "KreekCraft", displayName: "KreekCraft", avatar: DEFAULT_AVATAR, created: "2015-08-12T00:00:00Z", isVerified: true },
  { userId: 80254, username: "Quenty", displayName: "Quenty", avatar: DEFAULT_AVATAR, created: "2008-03-11T00:00:00Z", isVerified: true },
  { userId: 339310190, username: "Flamingo", displayName: "mrflimflam", avatar: DEFAULT_AVATAR, created: "2017-07-02T00:00:00Z", isVerified: true },
  { userId: 28238867, username: "Linkmon99", displayName: "Linkmon99", avatar: DEFAULT_AVATAR, created: "2012-06-14T00:00:00Z", isVerified: true },
  { userId: 50654562, username: "berezaa", displayName: "berezaa", avatar: DEFAULT_AVATAR, created: "2013-11-05T00:00:00Z", isVerified: true },
  { userId: 65913837, username: "Crazyman32", displayName: "sleitnick", avatar: DEFAULT_AVATAR, created: "2014-08-22T00:00:00Z", isVerified: true },
];

async function fetchAvatarsMap(userIds: number[]): Promise<Record<string, string>> {
  const cleanIds = userIds.filter((id) => Number.isFinite(id) && id > 0).slice(0, 50);
  if (!cleanIds.length) return {};
  const map: Record<string, string> = {};
  try {
    const url = `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${cleanIds.join(",")}&size=150x150&format=Png&isCircular=false`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const json = (await res.json()) as { data?: Array<{ targetId: number; imageUrl?: string; state?: string }> };
      if (Array.isArray(json.data)) {
        for (const row of json.data) {
          if (row && row.targetId && row.imageUrl && row.state === "Completed") {
            map[String(row.targetId)] = row.imageUrl;
          }
        }
      }
    }
  } catch {
    // ignore upstream timeout
  }
  return map;
}

async function searchRobloxPlayers(query: string): Promise<RobloxUserItem[]> {
  const q = query.trim();
  if (!q) return [];
  const results: RobloxUserItem[] = [];
  const seen = new Set<number>();

  // 1. Try exact username lookup first
  try {
    const exactRes = await fetch("https://users.roblox.com/v1/usernames/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usernames: [q], excludeBannedUsers: false }),
      signal: AbortSignal.timeout(4500),
    });
    if (exactRes.ok) {
      const exactJson = (await exactRes.json()) as {
        data?: Array<{ id: number; name: string; displayName?: string; hasVerifiedBadge?: boolean }>;
      };
      if (Array.isArray(exactJson.data)) {
        for (const u of exactJson.data) {
          if (u && u.id && !seen.has(u.id)) {
            seen.add(u.id);
            results.push({
              userId: u.id,
              username: u.name,
              displayName: u.displayName || u.name,
              avatar: "",
              created: null,
              isVerified: Boolean(u.hasVerifiedBadge),
            });
          }
        }
      }
    }
  } catch {
    // ignore
  }

  // 2. Try keyword search
  try {
    const searchRes = await fetch(
      `https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(q)}&limit=10`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (searchRes.ok) {
      const searchJson = (await searchRes.json()) as {
        data?: Array<{ id: number; name: string; displayName?: string; hasVerifiedBadge?: boolean }>;
      };
      if (Array.isArray(searchJson.data)) {
        for (const u of searchJson.data) {
          if (u && u.id && !seen.has(u.id)) {
            seen.add(u.id);
            results.push({
              userId: u.id,
              username: u.name,
              displayName: u.displayName || u.name,
              avatar: "",
              created: null,
              isVerified: Boolean(u.hasVerifiedBadge),
            });
          }
        }
      }
    }
  } catch {
    // ignore
  }

  if (results.length > 0) {
    const avatars = await fetchAvatarsMap(results.map((r) => r.userId));
    for (const r of results) {
      r.avatar = avatars[String(r.userId)] || DEFAULT_AVATAR;
    }
    return results.slice(0, 12);
  }

  // 3. Fallback to upstream search backend if Roblox rate-limited
  try {
    const fallbackRes = await fetch(
      `https://roblox-backend-1jck.onrender.com/api/search-player?username=${encodeURIComponent(q)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (fallbackRes.ok) {
      const fbJson = (await fallbackRes.json()) as { success?: boolean; users?: RobloxUserItem[] };
      if (fbJson && fbJson.success && Array.isArray(fbJson.users) && fbJson.users.length > 0) {
        return fbJson.users;
      }
    }
  } catch {
    // ignore
  }

  // 4. Local curated fallback match
  const lower = q.toLowerCase();
  const localMatches = FALLBACK_PLAYERS.filter(
    (p) => p.username.toLowerCase().includes(lower) || p.displayName.toLowerCase().includes(lower)
  );
  if (localMatches.length > 0) {
    const avatars = await fetchAvatarsMap(localMatches.map((r) => r.userId));
    return localMatches.map((r) => ({ ...r, avatar: avatars[String(r.userId)] || r.avatar }));
  }

  return [];
}

const supportFeedbacks: Array<{ id: string; message: string; email: string; createdAt: number; status: string }> = [];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  const handleSearchPlayer = async (req: express.Request, res: express.Response) => {
    const username = String(req.query.username || "").trim();
    if (!username || username.length < 1) {
      return res.status(400).json({ success: false, code: "INVALID_USERNAME", message: "Enter a valid Roblox username." });
    }
    const users = await searchRobloxPlayers(username);
    if (!users.length) {
      return res.status(404).json({ success: false, code: "PLAYER_NOT_FOUND", message: "No players found." });
    }
    return res.json({ success: true, count: users.length, users });
  };

  app.get("/api/search-player", handleSearchPlayer);
  app.get("/api/rbx/search-player", handleSearchPlayer);

  const handlePlayerAvatars = async (req: express.Request, res: express.Response) => {
    const raw = String(req.query.userIds || "");
    const ids = raw
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    const avatars = await fetchAvatarsMap(ids);
    res.json({ success: true, avatars });
  };

  app.get("/api/player-avatars", handlePlayerAvatars);
  app.get("/api/rbx/player-avatars", handlePlayerAvatars);

  const handlePlayerPresence = async (req: express.Request, res: express.Response) => {
    const raw = String(req.query.userIds || "");
    const ids = raw
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (!ids.length) return res.json({ userPresences: [] });
    try {
      const pRes = await fetch("https://presence.roblox.com/v1/presence/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: ids }),
        signal: AbortSignal.timeout(4000),
      });
      if (pRes.ok) {
        const json = await pRes.json();
        return res.json(json);
      }
    } catch {
      // ignore
    }
    return res.json({ userPresences: ids.map((userId) => ({ userId, userPresenceType: 0 })) });
  };

  app.get("/api/player-presence", handlePlayerPresence);
  app.get("/api/rbx/player-presence", handlePlayerPresence);

  const handleFriendsBootstrap = async (_req: express.Request, res: express.Response) => {
    const avatars = await fetchAvatarsMap(FALLBACK_PLAYERS.map((u) => u.userId));
    const users = FALLBACK_PLAYERS.map((u) => ({
      ...u,
      avatar: avatars[String(u.userId)] || u.avatar,
    }));
    res.json({ success: true, users });
  };

  app.all("/api/friends-bootstrap", handleFriendsBootstrap);
  app.all("/api/rbx/friends-bootstrap", handleFriendsBootstrap);

  app.get("/api/roblox-avatar", async (req: express.Request, res: express.Response) => {
    const username = String(req.query.username || "").trim();
    if (!username) return res.json({ success: false });
    const users = await searchRobloxPlayers(username);
    const first = users[0];
    if (!first) return res.json({ success: false });
    res.json({ success: true, avatar: first.avatar, userId: first.userId, username: first.username });
  });

  const serveStoreConfig = (_req: express.Request, res: express.Response) => {
    const db = getDb();
    res.json({
      success: true,
      config: {
        ...(db.storeConfig || {}),
        requireKeyForStore: db.gateway.requireKeyForStore,
        maintenanceMode: db.gateway.maintenanceMode,
        maintenanceMessage: db.gateway.maintenanceMessage,
        defaultRobuxBalance: db.gateway.defaultRobuxBalance,
        tierPermissions: db.tierPermissions,
        transectionDemoRoles: {
          basic: db.tierPermissions.basic.watermarkExempt,
          plus: db.tierPermissions.plus.watermarkExempt,
          vip: db.tierPermissions.vip.watermarkExempt,
          admin: db.tierPermissions.admin.watermarkExempt,
        },
      },
    });
  };
  app.get("/api/store-config", serveStoreConfig);
  app.get("/api/rbx/store-config", serveStoreConfig);
  app.get("/api/server-config", (_req, res) => {
    const db = getDb();
    res.json({
      success: true,
      config: {
        activeStoreUrl: "",
        maintenanceMode: db.gateway.maintenanceMode,
        requireKeyForStore: db.gateway.requireKeyForStore,
      },
    });
  });

  // --- Gateway & Key Verification Endpoints ---
  app.get("/api/gateway-status", (_req, res) => {
    const db = getDb();
    res.json({
      success: true,
      online: !db.gateway.maintenanceMode,
      maintenanceMode: db.gateway.maintenanceMode,
      maintenanceMessage: db.gateway.maintenanceMessage,
      title: db.gateway.title,
      subtitle: db.gateway.subtitle,
      serverStatusText: db.gateway.serverStatusText,
      buyKeyUrl: db.gateway.buyKeyUrl,
      googleSignInEnabled: db.gateway.googleSignInEnabled,
      requireKeyForStore: db.gateway.requireKeyForStore,
      defaultRobuxBalance: db.gateway.defaultRobuxBalance,
    });
  });

  app.get("/api/provider-config", (_req, res) => {
    const db = getDb();
    const p = db.gateway.providers;
    res.json({
      success: true,
      maintenanceMode: db.gateway.maintenanceMode,
      maintenanceMessage: db.gateway.maintenanceMessage,
      buyKeyUrl: sanitizeHttpUrl(db.gateway.buyKeyUrl),
      durations: {
        linkvertise: p.linkvertise.duration,
        lootlabs: p.lootlabs.duration,
        mtc_ads: p.mtc_ads.duration,
      },
      providers: {
        linkvertise: {
          enabled: p.linkvertise.enabled,
          locked: p.linkvertise.locked || !p.linkvertise.enabled,
          duration: p.linkvertise.duration,
          tier: p.linkvertise.tier,
          status: p.linkvertise.status,
          tag: p.linkvertise.tag,
          subtitle: p.linkvertise.subtitle,
          targetUrl: sanitizeHttpUrl(p.linkvertise.targetUrl),
          waitSeconds: Math.max(0, Number(p.linkvertise.waitSeconds ?? 5)),
        },
        lootlabs: {
          enabled: p.lootlabs.enabled,
          locked: p.lootlabs.locked || !p.lootlabs.enabled,
          duration: p.lootlabs.duration,
          tier: p.lootlabs.tier,
          status: p.lootlabs.status,
          tag: p.lootlabs.tag,
          subtitle: p.lootlabs.subtitle,
          targetUrl: sanitizeHttpUrl(p.lootlabs.targetUrl),
          waitSeconds: Math.max(0, Number(p.lootlabs.waitSeconds ?? 5)),
        },
        mtc_ads: {
          enabled: p.mtc_ads.enabled,
          locked: p.mtc_ads.locked || !p.mtc_ads.enabled,
          duration: p.mtc_ads.duration,
          tier: p.mtc_ads.tier,
          status: p.mtc_ads.status,
          tag: p.mtc_ads.tag,
          subtitle: p.mtc_ads.subtitle,
          targetUrl: sanitizeHttpUrl(p.mtc_ads.targetUrl),
          waitSeconds: Math.max(0, Number(p.mtc_ads.waitSeconds ?? 5)),
        },
      },
    });
  });

  app.get("/api/check-ban", (req, res) => {
    const key = String(req.query.key || "").trim();
    const userId = String(req.query.userId || "").trim();
    const sessionId = String(req.query.sessionId || "").trim();
    const ban = checkTargetBan({ key, userId, sessionId });
    if (ban) {
      return res.json({ banned: true, banUntil: ban.banUntil, reason: ban.reason });
    }
    res.json({ banned: false });
  });

  app.post("/api/verify-key", (req, res) => {
    const body = req.body || {};
    const db = getDb();
    if (db.gateway.maintenanceMode && String(body.tier || "") !== "admin") {
      // Allow admin keys during maintenance, block others
      const rec = db.keys.find((k) => k.key.toUpperCase() === String(body.key || "").trim().toUpperCase());
      if (!rec || rec.tier !== "admin") {
        return res.status(503).json({
          valid: false,
          code: "MAINTENANCE",
          maintenance: true,
          error: db.gateway.maintenanceMessage || "Store is undergoing maintenance.",
        });
      }
    }
    const result = verifyStoreKey({
      key: String(body.key || ""),
      userId: String(body.userId || ""),
      sessionId: String(body.sessionId || ""),
      userAgent: String(req.headers["user-agent"] || ""),
    });
    return res.status(result.status).json(result);
  });

  app.post("/api/claim-provider-key", (req, res) => {
    const body = req.body || {};
    const provider = String(body.provider || "").trim() as ProviderId;
    const userId = String(body.userId || "guest").trim();
    const result = claimProviderKey(provider, userId);
    if (!result.ok || !result.key) {
      return res.status(result.status).json({
        success: false,
        error: result.error || "Could not claim key.",
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    return res.json({
      success: true,
      key: result.key.key,
      tier: result.key.tier,
      expiresAt: result.key.expiresAt,
      durationHours: result.key.durationHours,
      provider,
    });
  });

  app.post("/api/logout-key", (req, res) => {
    const body = req.body || {};
    const key = String(body.key || "").trim().toUpperCase();
    const sessionId = String(body.sessionId || "").trim();
    const db = getDb();
    const record = db.keys.find((k) => k.key.toUpperCase() === key);
    if (record && sessionId) {
      record.sessions = record.sessions.filter((s) => s.sessionId !== sessionId);
      saveDb();
    }
    res.json({ success: true });
  });

  app.get("/api/key-cooldowns", (req, res) => {
    const key = String(req.query.key || "").trim().toUpperCase();
    const db = getDb();
    const record = db.keys.find((k) => k.key.toUpperCase() === key);
    res.json({
      success: true,
      tier: record ? record.tier : "basic",
      expiresAt: record ? record.expiresAt : 0,
      permissions: record ? db.tierPermissions[record.tier] : db.tierPermissions.basic,
      cooldowns: {},
    });
  });

  app.get("/api/announcements/active", (req, res) => {
    const db = getDb();
    const target = String(req.query.target || "all");
    const list = db.announcements
      .filter((a) => a.active && (a.target === "all" || a.target === target))
      .map((a) => ({
        ...a,
        heading: a.title,
        content: a.message,
        username: "MTC Admin",
        activeUpdatedAt: a.createdAt,
        startAt: new Date(a.createdAt).toISOString(),
        endAt: new Date(a.createdAt + 365 * 24 * 60 * 60 * 1000).toISOString(),
      }));
    res.json({ success: true, announcements: list });
  });

  app.get("/api/support/mine", (req, res) => {
    const db = getDb();
    const key = String(req.query.key || req.headers["x-access-key"] || "").trim().toUpperCase();
    const items = key
      ? db.supportTickets.filter((t) => t.key === key)
      : db.supportTickets.slice(0, 25);
    res.json({ success: true, items, requests: items });
  });

  app.get("/api/support/my-replies", (req, res) => {
    const db = getDb();
    const key = String(req.query.key || req.headers["x-access-key"] || "").trim().toUpperCase();
    const replies = db.supportTickets
      .filter((t) => t.reply && (!key || t.key === key))
      .map((t) => ({
        id: t.id,
        ticketId: t.id,
        type: t.type || "bug",
        title: "Admin Support Reply",
        username: "MTC Admin",
        message: t.reply,
        createdAt: t.repliedAt || t.createdAt,
        repliedAt: t.repliedAt || t.createdAt,
        replyVersion: t.repliedAt || t.createdAt,
      }));
    res.json({ success: true, replies });
  });

  app.post("/api/support/submit", (req, res) => {
    const body = req.body || {};
    const msg = String(body.message || "").trim().slice(0, 1000);
    if (!msg) {
      return res.status(400).json({ success: false, error: "Message is required." });
    }
    const db = getDb();
    const entry = {
      id: "fb_" + Date.now(),
      type: (body.type === "suggestion" ? "suggestion" : "bug") as "bug" | "suggestion",
      message: msg,
      email: String(body.email || "").trim().slice(0, 200),
      key: String(body.key || body.accessKey || "").trim().toUpperCase().slice(0, 64),
      createdAt: Date.now(),
      status: "open" as const,
      reply: "",
      repliedAt: null,
    };
    db.supportTickets.unshift(entry);
    addAuditLog("SUPPORT_SUBMITTED", entry.email || entry.key || "user", msg.slice(0, 80));
    saveDb();
    res.json({ success: true, id: entry.id, item: entry, message: "Submitted! Support will review it soon." });
  });

  app.post("/api/heartbeat", (req, res) => {
    const body = req.body || {};
    const key = String(body.key || "").trim().toUpperCase();
    const sessionId = String(body.sessionId || "").trim();
    const userId = String(body.userId || "").trim();
    const db = getDb();
    const ban = checkTargetBan({ key, userId, sessionId });
    if (ban) {
      return res.status(403).json({
        success: false,
        code: "KEY_BANNED",
        banned: true,
        reason: ban.reason,
        banUntil: ban.banUntil,
      });
    }
    if (key) {
      const record = db.keys.find((k) => k.key.toUpperCase() === key);
      if (!record) {
        return res.status(401).json({
          success: false,
          invalid: true,
          code: "KEY_NOT_FOUND",
          reason: "Access key no longer exists.",
        });
      }
      if (record.status === "banned") {
        return res.status(403).json({
          success: false,
          banned: true,
          code: "KEY_BANNED",
          reason: record.banReason || "Key banned by admin.",
        });
      }
      if (record.status === "revoked") {
        return res.status(401).json({
          success: false,
          invalid: true,
          code: "KEY_REVOKED",
          reason: "This key has been revoked by an administrator.",
        });
      }
      if (record.status === "paused") {
        return res.status(403).json({
          success: false,
          code: "KEY_PAUSED",
          reason: "This key is currently paused by an administrator.",
        });
      }
      if (record.expiresAt > 0 && Date.now() >= record.expiresAt) {
        return res.status(401).json({
          success: false,
          invalid: true,
          code: "KEY_EXPIRED",
          reason: "Your access key has expired. Please obtain a fresh key.",
        });
      }
      if (sessionId) {
        const sess = record.sessions.find((s) => s.sessionId === sessionId);
        if (sess) {
          const now = Date.now();
          const shouldPersist = now - sess.lastSeen >= 30_000;
          sess.lastSeen = now;
          if (shouldPersist) {
            saveDb();
          }
        }
      }
    }
    res.json({ success: true });
  });

  app.post("/api/key-player-profile", (_req, res) => {
    res.json({ success: true });
  });
  app.post("/api/player-profile", (_req, res) => {
    res.json({ success: true });
  });
  app.get("/firebase-applet-config.json", (_req, res) => {
    const cfg = loadFirebasePublicConfig();
    if (!cfg) {
      return res.status(404).json({ error: "Firebase config not found." });
    }
    res.setHeader("Cache-Control", "no-store");
    return res.json(cfg);
  });

  app.post("/api/sync-google-key", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const authHeader = String(req.headers.authorization || "");
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const idToken = bearerToken || String(body.idToken || "").trim();

    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified.valid || !verified.email) {
      return res.status(401).json({
        success: false,
        allowed: false,
        error: verified.error || "Unauthorized Google sign-in token.",
      });
    }

    const email = verified.email.trim();
    const emailLower = email.toLowerCase();
    const db = getDb();
    const now = Date.now();
    const requestedKey = String(body.key || "").trim().toUpperCase();

    const isKeyUsable = (rec: (typeof db.keys)[number]) =>
      rec.status === "active" && (rec.expiresAt === 0 || rec.expiresAt > now);

    if (requestedKey) {
      const targetRec = db.keys.find((k) => k.key.toUpperCase() === requestedKey);
      if (
        targetRec &&
        isKeyUsable(targetRec) &&
        (!targetRec.boundEmail || targetRec.boundEmail.trim().toLowerCase() === emailLower)
      ) {
        if (targetRec.boundEmail.trim().toLowerCase() !== emailLower) {
          targetRec.boundEmail = email;
          addAuditLog("GOOGLE_SYNC", email, `Synced key ${targetRec.key} with Google account`);
          saveDb();
        }
      }
    }

    const activeForEmail =
      (requestedKey
        ? db.keys.find(
            (k) =>
              k.key.toUpperCase() === requestedKey &&
              isKeyUsable(k) &&
              k.boundEmail.trim().toLowerCase() === emailLower
          )
        : undefined) ||
      db.keys.find(
        (k) => isKeyUsable(k) && k.boundEmail.trim().toLowerCase() === emailLower
      );

    return res.json({
      success: true,
      allowed: true,
      email,
      uid: verified.uid || "",
      hasActiveKey: Boolean(activeForEmail),
      key: activeForEmail ? activeForEmail.key : "",
      tier: activeForEmail ? activeForEmail.tier : "basic",
      expiresAt: activeForEmail ? activeForEmail.expiresAt : 0,
      permissions: activeForEmail ? db.tierPermissions[activeForEmail.tier] : undefined,
    });
  });
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  // --- Admin Panel APIs ---
  const requireAdmin = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const authHeader = String(req.headers.authorization || "");
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const check = verifyAdminToken(token);
    if (!check.valid) {
      return res.status(401).json({ success: false, error: "Unauthorized admin session." });
    }
    (req as express.Request & { adminEmail?: string }).adminEmail = check.email;
    next();
  };

  app.post("/api/admin/login", (req, res) => {
    const body = req.body || {};
    const email = String(body.email || "").trim();
    const password = String(body.password || "");
    if (!email || !password) {
      return res.status(400).json({ success: false, error: "Email and password are required." });
    }
    if (!verifyAdminCredentials(email, password)) {
      return res.status(401).json({ success: false, error: "Invalid admin email or password." });
    }
    const token = issueAdminToken(email.toLowerCase());
    addAuditLog("ADMIN_LOGIN", email.toLowerCase(), "Admin signed in to control panel");
    return res.json({ success: true, token, email: email.toLowerCase() });
  });

  app.post("/api/admin/logout", requireAdmin, (req, res) => {
    const authHeader = String(req.headers.authorization || "");
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    revokeAdminToken(token);
    res.json({ success: true });
  });

  app.get("/api/admin/me", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail;
    res.json({ success: true, email: adminEmail });
  });

  app.get("/api/admin/dashboard", requireAdmin, (_req, res) => {
    const db = getDb();
    const now = Date.now();
    const activeKeys = db.keys.filter(
      (k) => k.status === "active" && (k.expiresAt === 0 || k.expiresAt > now)
    );
    const activeSessionsCount = db.keys.reduce(
      (acc, k) => acc + k.sessions.filter((s) => now - s.lastSeen < 15 * 60 * 1000).length,
      0
    );
    res.json({
      success: true,
      stats: {
        totalKeys: db.keys.length,
        activeKeys: activeKeys.length,
        expiredKeys: db.keys.filter((k) => k.expiresAt > 0 && k.expiresAt <= now).length,
        bannedKeys: db.keys.filter((k) => k.status === "banned").length,
        activeBans: db.bans.length,
        activeSessions: activeSessionsCount,
        openTickets: db.supportTickets.filter((t) => t.status === "open").length,
        activeAnnouncements: db.announcements.filter((a) => a.active).length,
        totalClaims: db.stats.totalClaims,
        totalVerifications: db.stats.totalVerifications,
        claimsByProvider: db.stats.claimsByProvider,
      },
      gateway: db.gateway,
      tierPermissions: db.tierPermissions,
      keys: db.keys,
      bans: db.bans,
      announcements: db.announcements,
      supportTickets: db.supportTickets,
      auditLogs: db.auditLogs,
      storeConfig: db.storeConfig,
    });
  });

  app.post("/api/admin/keys/create", requireAdmin, (req, res) => {
    const body = req.body || {};
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const count = Math.min(50, Math.max(1, Number(body.count || 1)));
    const customKey = String(body.customKey || "").trim().toUpperCase();
    const prefix = String(body.prefix || "MTC").trim().toUpperCase();
    const tier = (["basic", "plus", "vip", "admin"].includes(String(body.tier))
      ? String(body.tier)
      : "basic") as KeyTier;
    const durationHours = Math.max(0, Number(body.durationHours ?? 24));
    const maxDevices = Math.max(0, Number(body.maxDevices ?? 2));
    const boundEmail = String(body.boundEmail || "").trim();
    const note = String(body.note || "").trim();
    const db = getDb();
    const now = Date.now();
    const expiresAt = durationHours === 0 ? 0 : now + durationHours * 60 * 60 * 1000;

    if (customKey && db.keys.some((k) => k.key.toUpperCase() === customKey)) {
      return res.status(409).json({ success: false, error: "A key with this code already exists." });
    }

    const created = [];
    for (let i = 0; i < count; i++) {
      let code = i === 0 && customKey ? customKey : generateKeyCode(prefix);
      while (db.keys.some((k) => k.key.toUpperCase() === code)) {
        code = generateKeyCode(prefix);
      }
      const rec = {
        key: code,
        tier,
        provider: "admin" as const,
        status: "active" as const,
        createdAt: now,
        expiresAt,
        durationHours,
        maxDevices,
        sessions: [],
        boundEmail,
        note: note || (durationHours === 0 ? "Admin Lifetime Key" : `Admin ${durationHours}h Key`),
        banReason: "",
        uses: 0,
        lastUsedAt: null,
      };
      db.keys.unshift(rec);
      created.push(rec);
    }

    addAuditLog(
      "KEY_CREATED",
      adminEmail,
      `Created ${created.length} ${tier.toUpperCase()} key(s) (${durationHours === 0 ? "Lifetime" : durationHours + "h"})`
    );
    saveDb();
    res.json({ success: true, created });
  });

  app.patch("/api/admin/keys/:keyCode", requireAdmin, (req, res) => {
    const keyCode = decodeURIComponent(String(req.params.keyCode || "")).toUpperCase();
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const body = req.body || {};
    const db = getDb();
    const record = db.keys.find((k) => k.key.toUpperCase() === keyCode);
    if (!record) {
      return res.status(404).json({ success: false, error: "Key not found." });
    }

    if (body.tier && ["basic", "plus", "vip", "admin"].includes(String(body.tier))) {
      record.tier = body.tier as KeyTier;
    }
    if (body.status && ["active", "paused", "revoked", "banned"].includes(String(body.status))) {
      record.status = body.status as KeyStatus;
    }
    if (typeof body.banReason === "string") {
      record.banReason = body.banReason.trim();
    }
    if (typeof body.note === "string") {
      record.note = body.note.trim();
    }
    if (typeof body.maxDevices === "number" && body.maxDevices >= 0) {
      record.maxDevices = body.maxDevices;
    }
    if (body.setLifetime === true) {
      record.expiresAt = 0;
      record.durationHours = 0;
    } else if (typeof body.extendHours === "number" && body.extendHours > 0) {
      const base = record.expiresAt > Date.now() ? record.expiresAt : Date.now();
      record.expiresAt = base + body.extendHours * 60 * 60 * 1000;
      record.durationHours = (record.durationHours || 0) + body.extendHours;
    }
    if (body.resetSessions === true) {
      record.sessions = [];
    }

    addAuditLog("KEY_UPDATED", adminEmail, `Updated key ${record.key} (status=${record.status}, tier=${record.tier})`);
    saveDb();
    res.json({ success: true, key: record });
  });

  app.delete("/api/admin/keys/:keyCode", requireAdmin, (req, res) => {
    const keyCode = decodeURIComponent(String(req.params.keyCode || "")).toUpperCase();
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const db = getDb();
    const before = db.keys.length;
    db.keys = db.keys.filter((k) => k.key.toUpperCase() !== keyCode);
    if (db.keys.length === before) {
      return res.status(404).json({ success: false, error: "Key not found." });
    }
    addAuditLog("KEY_DELETED", adminEmail, `Deleted key ${keyCode}`);
    saveDb();
    res.json({ success: true });
  });

  app.post("/api/admin/keys/purge-expired", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const db = getDb();
    const now = Date.now();
    const before = db.keys.length;
    db.keys = db.keys.filter((k) => k.expiresAt === 0 || k.expiresAt > now);
    const removed = before - db.keys.length;
    addAuditLog("KEYS_PURGED", adminEmail, `Purged ${removed} expired key(s)`);
    saveDb();
    res.json({ success: true, removed });
  });

  app.put("/api/admin/gateway", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const body = req.body || {};
    const db = getDb();
    if (body.gateway && typeof body.gateway === "object") {
      if (body.gateway.buyKeyUrl !== undefined && !isValidHttpUrlOrEmpty(body.gateway.buyKeyUrl)) {
        return res.status(400).json({
          success: false,
          error: "Buy Key URL must be empty or start with http:// or https://",
        });
      }
      const incomingProviders = (body.gateway.providers || {}) as Partial<
        Record<ProviderId, Partial<ProviderSetting>>
      >;
      for (const pid of ["linkvertise", "lootlabs", "mtc_ads"] as ProviderId[]) {
        const inc = incomingProviders[pid];
        if (inc && inc.targetUrl !== undefined && !isValidHttpUrlOrEmpty(inc.targetUrl)) {
          return res.status(400).json({
            success: false,
            error: `${pid} link must be empty or start with http:// or https://`,
          });
        }
      }

      const mergeProv = (pid: ProviderId) => {
        const cur = db.gateway.providers[pid];
        const inc = incomingProviders[pid] || {};
        return {
          ...cur,
          ...inc,
          targetUrl: inc.targetUrl !== undefined ? sanitizeHttpUrl(inc.targetUrl) : cur.targetUrl,
          waitSeconds:
            inc.waitSeconds !== undefined
              ? Math.min(300, Math.max(0, Number(inc.waitSeconds) || 0))
              : cur.waitSeconds,
        };
      };

      db.gateway = {
        ...db.gateway,
        ...body.gateway,
        buyKeyUrl:
          body.gateway.buyKeyUrl !== undefined
            ? sanitizeHttpUrl(body.gateway.buyKeyUrl)
            : db.gateway.buyKeyUrl,
        providers: {
          linkvertise: mergeProv("linkvertise"),
          lootlabs: mergeProv("lootlabs"),
          mtc_ads: mergeProv("mtc_ads"),
        },
      };
    }
    if (body.tierPermissions && typeof body.tierPermissions === "object") {
      db.tierPermissions = {
        ...db.tierPermissions,
        ...body.tierPermissions,
      };
    }
    addAuditLog("GATEWAY_UPDATED", adminEmail, "Updated gateway, provider links, or tier permissions config");
    saveDb();
    res.json({ success: true, gateway: db.gateway, tierPermissions: db.tierPermissions });
  });

  app.put("/api/admin/store-config", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const body = req.body || {};
    const db = getDb();
    if (body.storeConfig && typeof body.storeConfig === "object") {
      db.storeConfig = {
        ...db.storeConfig,
        ...body.storeConfig,
        _version: Date.now(),
      };
    }
    addAuditLog("STORE_CONFIG_UPDATED", adminEmail, "Updated live RBX Store banner & catalog configuration");
    saveDb();
    res.json({ success: true, storeConfig: db.storeConfig });
  });

  app.post("/api/admin/bans", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const body = req.body || {};
    const targetType = (["key", "userId", "session"].includes(String(body.targetType))
      ? String(body.targetType)
      : "key") as "key" | "userId" | "session";
    const targetValue = String(body.targetValue || "").trim();
    const reason = String(body.reason || "Banned by administrator").trim();
    const durationHours = Number(body.durationHours || 0);
    if (!targetValue) {
      return res.status(400).json({ success: false, error: "Target value is required." });
    }
    const db = getDb();
    const banUntil = durationHours > 0 ? Date.now() + durationHours * 60 * 60 * 1000 : 0;
    const record = {
      id: "ban_" + Date.now(),
      targetType,
      targetValue: targetType === "key" ? targetValue.toUpperCase() : targetValue,
      reason,
      createdAt: Date.now(),
      banUntil,
    };
    db.bans.unshift(record);
    if (targetType === "key") {
      const k = db.keys.find((item) => item.key.toUpperCase() === targetValue.toUpperCase());
      if (k) {
        k.status = "banned";
        k.banReason = reason;
      }
    }
    addAuditLog("BAN_ADDED", adminEmail, `Banned ${targetType}:${record.targetValue} (${reason})`);
    saveDb();
    res.json({ success: true, ban: record });
  });

  app.delete("/api/admin/bans/:banId", requireAdmin, (req, res) => {
    const banId = String(req.params.banId || "");
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const db = getDb();
    const ban = db.bans.find((b) => b.id === banId);
    if (!ban) return res.status(404).json({ success: false, error: "Ban not found." });
    db.bans = db.bans.filter((b) => b.id !== banId);
    if (ban.targetType === "key") {
      const k = db.keys.find((item) => item.key.toUpperCase() === ban.targetValue.toUpperCase());
      if (k && k.status === "banned") {
        k.status = "active";
        k.banReason = "";
      }
    }
    addAuditLog("BAN_REMOVED", adminEmail, `Unbanned ${ban.targetType}:${ban.targetValue}`);
    saveDb();
    res.json({ success: true });
  });

  app.post("/api/admin/announcements", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const body = req.body || {};
    const title = String(body.title || "").trim();
    const message = String(body.message || "").trim();
    if (!title || !message) {
      return res.status(400).json({ success: false, error: "Title and message are required." });
    }
    const db = getDb();
    const ann = {
      id: "ann_" + Date.now(),
      title,
      message,
      type: (["info", "warning", "success", "urgent"].includes(String(body.type))
        ? String(body.type)
        : "info") as "info" | "warning" | "success" | "urgent",
      target: (["all", "store", "gateway"].includes(String(body.target))
        ? String(body.target)
        : "all") as "all" | "store" | "gateway",
      active: body.active !== false,
      dismissible: body.dismissible !== false,
      createdAt: Date.now(),
    };
    db.announcements.unshift(ann);
    addAuditLog("ANNOUNCEMENT_CREATED", adminEmail, `Broadcasted "${title}" to ${ann.target}`);
    saveDb();
    res.json({ success: true, announcement: ann });
  });

  app.patch("/api/admin/announcements/:id", requireAdmin, (req, res) => {
    const id = String(req.params.id || "");
    const db = getDb();
    const ann = db.announcements.find((a) => a.id === id);
    if (!ann) return res.status(404).json({ success: false, error: "Announcement not found." });
    if (typeof req.body?.active === "boolean") ann.active = req.body.active;
    saveDb();
    res.json({ success: true, announcement: ann });
  });

  app.delete("/api/admin/announcements/:id", requireAdmin, (req, res) => {
    const id = String(req.params.id || "");
    const db = getDb();
    db.announcements = db.announcements.filter((a) => a.id !== id);
    saveDb();
    res.json({ success: true });
  });

  app.post("/api/admin/support/:id/reply", requireAdmin, (req, res) => {
    const id = String(req.params.id || "");
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const reply = String(req.body?.reply || "").trim();
    const db = getDb();
    const ticket = db.supportTickets.find((t) => t.id === id);
    if (!ticket) return res.status(404).json({ success: false, error: "Ticket not found." });
    ticket.reply = reply;
    ticket.repliedAt = Date.now();
    ticket.status = req.body?.status === "open" ? "open" : "resolved";
    addAuditLog("SUPPORT_REPLIED", adminEmail, `Replied to ticket ${id}`);
    saveDb();
    res.json({ success: true, ticket });
  });

  app.delete("/api/admin/support/:id", requireAdmin, (req, res) => {
    const id = String(req.params.id || "");
    const db = getDb();
    db.supportTickets = db.supportTickets.filter((t) => t.id !== id);
    saveDb();
    res.json({ success: true });
  });

  app.post("/api/admin/change-password", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "";
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: "New password must be at least 6 characters." });
    }
    if (!updateAdminPassword(adminEmail, currentPassword, newPassword)) {
      return res.status(401).json({ success: false, error: "Current password is incorrect." });
    }
    addAuditLog("ADMIN_PASSWORD_CHANGED", adminEmail || "admin", "Updated admin panel password");
    res.json({ success: true });
  });

  app.post("/api/admin/reset-db", requireAdmin, (req, res) => {
    const adminEmail = (req as express.Request & { adminEmail?: string }).adminEmail || "admin";
    const fresh = resetDatabaseToDefaults();
    addAuditLog("SYSTEM_RESET", adminEmail, "Reset database to defaults");
    res.json({ success: true, keysCount: fresh.keys.length });
  });

  app.get(["/download", "/roblox-store-app.zip"], (_req, res) => {
    const prodZip = path.resolve(__dirname, "dist/roblox-store-app.zip");
    const devZip = path.resolve(__dirname, "public/roblox-store-app.zip");
    const zipPath = fs.existsSync(prodZip) ? prodZip : devZip;
    if (!fs.existsSync(zipPath)) {
      return res.status(404).json({ error: "Archive not found" });
    }
    return res.download(zipPath, "roblox-store-app.zip");
  });

  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "custom",
    });

    app.use(vite.middlewares);

    const serveDevHtml = async (req: express.Request, res: express.Response, filePath: string) => {
      try {
        const raw = fs.readFileSync(filePath, "utf-8");
        const html = await vite.transformIndexHtml(req.originalUrl, raw);
        res.status(200).set({ "Content-Type": "text/html" }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        res.status(500).end((err as Error).message);
      }
    };

    app.get(["/", "/index.html"], (req, res) => {
      serveDevHtml(req, res, path.resolve(__dirname, "index.html"));
    });
    app.get(["/marketplace", "/marketplace.html"], (req, res) => {
      serveDevHtml(req, res, path.resolve(__dirname, "public/marketplace.html"));
    });
    app.get(["/transactions", "/transactions.html"], (req, res) => {
      serveDevHtml(req, res, path.resolve(__dirname, "public/transactions.html"));
    });
    app.get(["/gateway", "/gateway.html", "/pass", "/mtc-pass"], (req, res) => {
      serveDevHtml(req, res, path.resolve(__dirname, "public/gateway.html"));
    });
    app.get(["/admin", "/admin.html"], (req, res) => {
      serveDevHtml(req, res, path.resolve(__dirname, "admin.html"));
    });
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get(["/", "/index.html"], (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
    app.get(["/marketplace", "/marketplace.html"], (_req, res) => {
      res.sendFile(path.join(distDir, "marketplace.html"));
    });
    app.get(["/transactions", "/transactions.html"], (_req, res) => {
      res.sendFile(path.join(distDir, "transactions.html"));
    });
    app.get(["/gateway", "/gateway.html", "/pass", "/mtc-pass"], (_req, res) => {
      res.sendFile(path.join(distDir, "gateway.html"));
    });
    app.get(["/admin", "/admin.html"], (_req, res) => {
      res.sendFile(path.join(distDir, "admin.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
