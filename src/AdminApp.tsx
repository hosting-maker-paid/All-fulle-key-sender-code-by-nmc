import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  Globe,
  HardDrive,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Unlock,
  Users,
  Zap,
} from 'lucide-react';

type KeyTier = 'basic' | 'plus' | 'vip' | 'admin';
type KeyStatus = 'active' | 'paused' | 'revoked' | 'banned';
type ProviderId = 'linkvertise' | 'lootlabs' | 'mtc_ads';
type AdminTab =
  | 'overview'
  | 'keys'
  | 'gateway'
  | 'links'
  | 'bans'
  | 'catalog'
  | 'communications'
  | 'system';

interface KeySession {
  sessionId: string;
  userId: string;
  lastSeen: number;
  userAgent: string;
}

interface AccessKeyRecord {
  key: string;
  tier: KeyTier;
  provider: ProviderId | 'admin' | 'manual';
  status: KeyStatus;
  createdAt: number;
  expiresAt: number;
  durationHours: number;
  maxDevices: number;
  sessions: KeySession[];
  boundEmail: string;
  note: string;
  banReason: string;
  uses: number;
  lastUsedAt: number | null;
}

interface ProviderSetting {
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

function getSafeExternalUrl(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return '';
}

interface GatewayConfig {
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
}

interface TierPermission {
  autoGift: boolean;
  watermarkExempt: boolean;
  classicTheme: boolean;
  maxSendAmount: number;
}

interface BanRecord {
  id: string;
  targetType: 'key' | 'userId' | 'session';
  targetValue: string;
  reason: string;
  createdAt: number;
  banUntil: number;
}

interface AnnouncementRecord {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'success' | 'urgent';
  target: 'all' | 'store' | 'gateway';
  active: boolean;
  dismissible: boolean;
  createdAt: number;
}

interface SupportTicket {
  id: string;
  type?: 'bug' | 'suggestion';
  message: string;
  email: string;
  key: string;
  createdAt: number;
  status: 'open' | 'resolved';
  reply: string;
  repliedAt: number | null;
}

interface AuditLogEntry {
  id: string;
  action: string;
  actor: string;
  details: string;
  timestamp: number;
}

interface DashboardStats {
  totalKeys: number;
  activeKeys: number;
  expiredKeys: number;
  bannedKeys: number;
  activeBans: number;
  activeSessions: number;
  openTickets: number;
  activeAnnouncements: number;
  totalClaims: number;
  totalVerifications: number;
  claimsByProvider: Record<string, number>;
}

interface DashboardData {
  stats: DashboardStats;
  gateway: GatewayConfig;
  tierPermissions: Record<KeyTier, TierPermission>;
  keys: AccessKeyRecord[];
  bans: BanRecord[];
  announcements: AnnouncementRecord[];
  supportTickets: SupportTicket[];
  auditLogs: AuditLogEntry[];
  storeConfig: Record<string, unknown>;
}

function fmtDate(ts: number | null | undefined): string {
  if (!ts) return 'Never';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

function fmtRemaining(expiresAt: number): string {
  if (!expiresAt) return 'Lifetime';
  const diff = expiresAt - Date.now();
  if (diff <= 0) return 'Expired';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h`;
  }
  return `${h}h ${m}m`;
}

function tierBadgeClass(tier: KeyTier): string {
  switch (tier) {
    case 'admin':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    case 'vip':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'plus':
      return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
    default:
      return 'bg-slate-700/60 text-slate-300 border-slate-600';
  }
}

function statusBadgeClass(rec: AccessKeyRecord): { label: string; cls: string } {
  const expired = rec.expiresAt > 0 && rec.expiresAt <= Date.now();
  if (rec.status === 'banned') return { label: 'BANNED', cls: 'bg-red-500/15 text-red-300 border-red-500/30' };
  if (rec.status === 'revoked') return { label: 'REVOKED', cls: 'bg-slate-700/80 text-slate-400 border-slate-600' };
  if (rec.status === 'paused') return { label: 'PAUSED', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
  if (expired) return { label: 'EXPIRED', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30' };
  return { label: 'ACTIVE', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
}

export default function AdminApp() {
  // Token kept strictly in React state (memory only)
  const [token, setToken] = useState<string>('');
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [showPass, setShowPass] = useState(false);
  const [loginError, setLoginError] = useState<string>('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const [copiedId, setCopiedId] = useState<string>('');

  // Key Creation State
  const [newKeyCount, setNewKeyCount] = useState(1);
  const [newKeyPrefix, setNewKeyPrefix] = useState('MTC');
  const [newKeyCustom, setNewKeyCustom] = useState('');
  const [newKeyTier, setNewKeyTier] = useState<KeyTier>('vip');
  const [newKeyDuration, setNewKeyDuration] = useState(24);
  const [newKeyMaxDevices, setNewKeyMaxDevices] = useState(2);
  const [newKeyEmail, setNewKeyEmail] = useState('');
  const [newKeyNote, setNewKeyNote] = useState('');
  const [recentlyCreated, setRecentlyCreated] = useState<AccessKeyRecord[]>([]);

  // Key Filter State
  const [keySearch, setKeySearch] = useState('');
  const [keyStatusFilter, setKeyStatusFilter] = useState<string>('all');
  const [keyTierFilter, setKeyTierFilter] = useState<string>('all');
  const [banPromptKey, setBanPromptKey] = useState<string | null>(null);
  const [banPromptReason, setBanPromptReason] = useState('Violation of access policy');

  // Gateway & Permissions Draft State
  const [gatewayDraft, setGatewayDraft] = useState<GatewayConfig | null>(null);
  const [permsDraft, setPermsDraft] = useState<Record<KeyTier, TierPermission> | null>(null);

  // Store Catalog Draft State
  const [storeConfigDraft, setStoreConfigDraft] = useState<Record<string, unknown>>({});
  const [rawJsonMode, setRawJsonMode] = useState(false);
  const [rawJsonText, setRawJsonText] = useState('');

  // Ban Form State
  const [banType, setBanType] = useState<'key' | 'userId' | 'session'>('key');
  const [banValue, setBanValue] = useState('');
  const [banReason, setBanReason] = useState('Banned by administrator');
  const [banHours, setBanHours] = useState(0);

  // Announcement Form State
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annType, setAnnType] = useState<'info' | 'warning' | 'success' | 'urgent'>('info');
  const [annTarget, setAnnTarget] = useState<'all' | 'store' | 'gateway'>('all');
  const [annDismissible, setAnnDismissible] = useState(true);

  // Support Replies Draft State
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Security & Password State
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confPw, setConfPw] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const notify = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const copyText = useCallback((value: string, id: string) => {
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((p) => (p === id ? '' : p)), 1600);
    });
  }, []);

  const apiFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...init, headers, cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401 && token) {
        setToken('');
        setData(null);
        setLoginError('Your admin session expired. Please sign in again.');
      }
      return { res, json };
    },
    [token]
  );

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const { res, json } = await apiFetch('/api/admin/dashboard');
      if (res.ok && json.success) {
        setData(json as DashboardData);
        setGatewayDraft(structuredClone(json.gateway));
        setPermsDraft(structuredClone(json.tierPermissions));
        setStoreConfigDraft(structuredClone(json.storeConfig || {}));
        setRawJsonText(JSON.stringify(json.storeConfig || {}, null, 2));
      } else {
        notify(json.error || 'Failed to load dashboard.', 'err');
      }
    } catch {
      notify('Network error loading dashboard.', 'err');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify, token]);

  useEffect(() => {
    if (token) {
      loadDashboard();
    }
  }, [token, loadDashboard]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.token) {
        setToken(json.token);
        setAdminEmail(json.email || loginEmail.trim());
        setLoginPassword('');
      } else {
        setLoginError(json.error || 'Invalid credentials.');
      }
    } catch {
      setLoginError('Cannot connect to server.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setToken('');
    setData(null);
    setAdminEmail('');
  };

  // --- Key Management Actions ---
  const createKeys = async (overrides?: Partial<{ count: number; tier: KeyTier; durationHours: number; note: string }>) => {
    const payload = {
      count: overrides?.count ?? newKeyCount,
      prefix: newKeyPrefix,
      customKey: overrides ? '' : newKeyCustom.trim(),
      tier: overrides?.tier ?? newKeyTier,
      durationHours: overrides?.durationHours ?? newKeyDuration,
      maxDevices: newKeyMaxDevices,
      boundEmail: newKeyEmail.trim(),
      note: overrides?.note ?? newKeyNote.trim(),
    };
    const { res, json } = await apiFetch('/api/admin/keys/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok && json.success) {
      setRecentlyCreated(json.created || []);
      setNewKeyCustom('');
      if (json.created?.[0]?.key) {
        copyText(json.created[0].key, 'quick_' + json.created[0].key);
      }
      notify(`Created ${json.created?.length || 1} key(s) & copied to clipboard.`);
      await loadDashboard();
    } else {
      notify(json.error || 'Failed to create key.', 'err');
    }
  };

  const patchKey = async (keyCode: string, body: Record<string, unknown>, msg = 'Key updated') => {
    const { res, json } = await apiFetch(`/api/admin/keys/${encodeURIComponent(keyCode)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    if (res.ok && json.success) {
      notify(msg);
      await loadDashboard();
    } else {
      notify(json.error || 'Could not update key.', 'err');
    }
  };

  const deleteKey = async (keyCode: string) => {
    const { res, json } = await apiFetch(`/api/admin/keys/${encodeURIComponent(keyCode)}`, {
      method: 'DELETE',
    });
    if (res.ok && json.success) {
      notify(`Deleted ${keyCode}`);
      await loadDashboard();
    } else {
      notify(json.error || 'Delete failed.', 'err');
    }
  };

  const purgeExpired = async () => {
    const { res, json } = await apiFetch('/api/admin/keys/purge-expired', { method: 'POST' });
    if (res.ok && json.success) {
      notify(`Purged ${json.removed} expired key(s).`);
      await loadDashboard();
    } else {
      notify(json.error || 'Purge failed.', 'err');
    }
  };

  const exportKeysCsv = () => {
    if (!data) return;
    const rows = [
      ['Key', 'Tier', 'Status', 'Provider', 'DurationHours', 'ExpiresAt', 'Uses', 'Devices', 'Note'].join(','),
      ...data.keys.map((k) =>
        [
          k.key,
          k.tier,
          statusBadgeClass(k).label,
          k.provider,
          k.durationHours,
          k.expiresAt === 0 ? 'Lifetime' : new Date(k.expiresAt).toISOString(),
          k.uses,
          k.sessions.length,
          `"${String(k.note || '').replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mtc-keys-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- Gateway & Permissions Actions ---
  const saveGatewayAndPerms = async (customGateway?: GatewayConfig) => {
    const gw = customGateway || gatewayDraft;
    if (!gw || !permsDraft) return;
    const { res, json } = await apiFetch('/api/admin/gateway', {
      method: 'PUT',
      body: JSON.stringify({ gateway: gw, tierPermissions: permsDraft }),
    });
    if (res.ok && json.success) {
      notify('Gateway, providers & tier permissions saved.');
      await loadDashboard();
    } else {
      notify(json.error || 'Save failed.', 'err');
    }
  };

  // --- Bans & Sessions ---
  const createBan = async (e?: React.FormEvent, override?: { targetType: 'key' | 'userId' | 'session'; targetValue: string; reason: string }) => {
    e?.preventDefault();
    const payload = override
      ? { ...override, durationHours: 0 }
      : { targetType: banType, targetValue: banValue.trim(), reason: banReason.trim(), durationHours: banHours };
    if (!payload.targetValue) {
      notify('Enter a key, userId, or sessionId to ban.', 'err');
      return;
    }
    const { res, json } = await apiFetch('/api/admin/bans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok && json.success) {
      setBanValue('');
      notify(`Banned ${payload.targetType}: ${payload.targetValue}`);
      await loadDashboard();
    } else {
      notify(json.error || 'Could not add ban.', 'err');
    }
  };

  const removeBan = async (banId: string) => {
    const { res, json } = await apiFetch(`/api/admin/bans/${encodeURIComponent(banId)}`, {
      method: 'DELETE',
    });
    if (res.ok && json.success) {
      notify('Restriction lifted.');
      await loadDashboard();
    } else {
      notify(json.error || 'Failed to remove ban.', 'err');
    }
  };

  // --- Store Catalog ---
  const saveStoreConfig = async () => {
    let payloadConfig = storeConfigDraft;
    if (rawJsonMode) {
      try {
        payloadConfig = JSON.parse(rawJsonText);
      } catch {
        notify('Invalid JSON in Store Config editor.', 'err');
        return;
      }
    }
    const { res, json } = await apiFetch('/api/admin/store-config', {
      method: 'PUT',
      body: JSON.stringify({ storeConfig: payloadConfig }),
    });
    if (res.ok && json.success) {
      notify('Live RBX Store catalog & banner settings published.');
      await loadDashboard();
    } else {
      notify(json.error || 'Failed to publish store config.', 'err');
    }
  };

  // --- Announcements & Support ---
  const createAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annMessage.trim()) {
      notify('Announcement title and message are required.', 'err');
      return;
    }
    const { res, json } = await apiFetch('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify({
        title: annTitle.trim(),
        message: annMessage.trim(),
        type: annType,
        target: annTarget,
        dismissible: annDismissible,
      }),
    });
    if (res.ok && json.success) {
      setAnnTitle('');
      setAnnMessage('');
      notify('Announcement broadcasted live!');
      await loadDashboard();
    } else {
      notify(json.error || 'Could not create announcement.', 'err');
    }
  };

  const toggleAnnouncement = async (ann: AnnouncementRecord) => {
    await apiFetch(`/api/admin/announcements/${encodeURIComponent(ann.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !ann.active }),
    });
    await loadDashboard();
  };

  const deleteAnnouncement = async (id: string) => {
    await apiFetch(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
    notify('Announcement deleted.');
    await loadDashboard();
  };

  const replyTicket = async (id: string) => {
    const reply = (replyDrafts[id] || '').trim();
    if (!reply) {
      notify('Enter a reply message first.', 'err');
      return;
    }
    const { res, json } = await apiFetch(`/api/admin/support/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ reply, status: 'resolved' }),
    });
    if (res.ok && json.success) {
      notify('Support reply sent & ticket marked resolved.');
      await loadDashboard();
    } else {
      notify(json.error || 'Reply failed.', 'err');
    }
  };

  const deleteTicket = async (id: string) => {
    await apiFetch(`/api/admin/support/${encodeURIComponent(id)}`, { method: 'DELETE' });
    notify('Ticket removed.');
    await loadDashboard();
  };

  // --- Security & System ---
  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw.length < 6) {
      notify('New password must be at least 6 characters.', 'err');
      return;
    }
    if (newPw !== confPw) {
      notify('New passwords do not match.', 'err');
      return;
    }
    const { res, json } = await apiFetch('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
    });
    if (res.ok && json.success) {
      setCurPw('');
      setNewPw('');
      setConfPw('');
      notify('Admin password updated successfully.');
    } else {
      notify(json.error || 'Password update failed.', 'err');
    }
  };

  const resetDb = async () => {
    const { res, json } = await apiFetch('/api/admin/reset-db', { method: 'POST' });
    setConfirmResetOpen(false);
    if (res.ok && json.success) {
      notify('Database reset to factory defaults.');
      await loadDashboard();
    } else {
      notify(json.error || 'Reset failed.', 'err');
    }
  };

  const downloadDbJson = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `store-db-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Filtered Keys
  const filteredKeys = useMemo(() => {
    if (!data) return [];
    const q = keySearch.trim().toLowerCase();
    return data.keys.filter((k) => {
      const st = statusBadgeClass(k).label.toLowerCase();
      if (keyStatusFilter !== 'all' && st !== keyStatusFilter) return false;
      if (keyTierFilter !== 'all' && k.tier !== keyTierFilter) return false;
      if (!q) return true;
      return (
        k.key.toLowerCase().includes(q) ||
        k.note.toLowerCase().includes(q) ||
        k.boundEmail.toLowerCase().includes(q) ||
        k.provider.toLowerCase().includes(q)
      );
    });
  }, [data, keySearch, keyStatusFilter, keyTierFilter]);

  // All live device sessions
  const liveSessions = useMemo(() => {
    if (!data) return [];
    const rows: Array<{ key: string; tier: KeyTier; session: KeySession }> = [];
    for (const k of data.keys) {
      for (const s of k.sessions || []) {
        rows.push({ key: k.key, tier: k.tier, session: s });
      }
    }
    return rows.sort((a, b) => b.session.lastSeen - a.session.lastSeen);
  }, [data]);

  // --- LOGIN VIEW ---
  if (!token) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[380px] bg-blue-600/15 blur-3xl rounded-full pointer-events-none" />
        <div className="w-full max-w-md bg-slate-900/90 backdrop-blur-xl border border-slate-800 rounded-3xl p-7 shadow-2xl relative z-10">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-600/25">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">Admin Control Panel</h1>
              <p className="text-xs text-slate-400">Access Gateway &amp; RBX Store Operations</p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Admin Email
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="Enter admin email"
                className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-white placeholder-slate-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-60 text-white font-semibold py-2.5 px-4 rounded-xl shadow-lg shadow-blue-600/20 transition-all cursor-pointer flex items-center justify-center gap-2 text-sm"
            >
              <Lock className="w-4 h-4" />
              <span>{loggingIn ? 'Authenticating...' : 'Sign In to Admin Panel'}</span>
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <a href="/gateway" className="hover:text-blue-400 flex items-center gap-1.5 transition-colors">
              <KeyRound className="w-3.5 h-3.5" />
              <span>Access Gateway</span>
            </a>
            <a href="/" className="hover:text-blue-400 flex items-center gap-1.5 transition-colors">
              <Store className="w-3.5 h-3.5" />
              <span>RBX Store</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'keys', label: 'Keys Manager', icon: <KeyRound className="w-4 h-4" />, badge: data?.stats.activeKeys },
    { id: 'links', label: 'Provider Links', icon: <Link2 className="w-4 h-4" /> },
    { id: 'gateway', label: 'Gateway & Providers', icon: <Globe className="w-4 h-4" /> },
    { id: 'bans', label: 'Bans & Sessions', icon: <Ban className="w-4 h-4" />, badge: data?.stats.activeBans },
    { id: 'catalog', label: 'Store & Banners', icon: <Store className="w-4 h-4" /> },
    {
      id: 'communications',
      label: 'Announcements & Support',
      icon: <Megaphone className="w-4 h-4" />,
      badge: data?.stats.openTickets,
    },
    { id: 'system', label: 'Security & Logs', icon: <Settings className="w-4 h-4" /> },
  ];

  // Store catalog helpers
  const avatarItems = (Array.isArray(storeConfigDraft.avatarItems) ? storeConfigDraft.avatarItems : []) as Array<
    Record<string, unknown>
  >;
  const sectionTitles = (storeConfigDraft.sectionTitles || {}) as Record<string, string>;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl border shadow-2xl text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'err'
              ? 'bg-red-950/95 border-red-700 text-red-200'
              : 'bg-emerald-950/95 border-emerald-700 text-emerald-200'
          }`}
        >
          {toast.type === 'err' ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-slate-900/90 backdrop-blur-md border-b border-slate-800 px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center">
            <Shield className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">MTC Command Center</div>
            <div className="text-[11px] text-slate-400 leading-tight">{adminEmail}</div>
          </div>
          {data?.gateway.maintenanceMode && (
            <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold uppercase tracking-wider">
              Maintenance Active
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/gateway"
            target="_blank"
            rel="noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5 text-blue-400" />
            <span>Gateway</span>
            <ExternalLink className="w-3 h-3 opacity-60" />
          </a>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            <Store className="w-3.5 h-3.5 text-emerald-400" />
            <span>RBX Store</span>
            <ExternalLink className="w-3 h-3 opacity-60" />
          </a>
          <button
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">Refresh</span>
          </button>
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-semibold text-red-300 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row max-w-[1600px] w-full mx-auto">
        {/* Sidebar Navigation */}
        <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`shrink-0 flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* Main Panel Content */}
        <main className="flex-1 p-4 lg:p-6 overflow-x-hidden">
          {!data ? (
            <div className="h-64 flex items-center justify-center text-slate-400 text-sm">
              Loading control panel data...
            </div>
          ) : (
            <>
              {/* 1. OVERVIEW TAB */}
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
                    {[
                      {
                        label: 'Active Keys',
                        val: data.stats.activeKeys,
                        sub: `${data.stats.totalKeys} total`,
                        icon: <KeyRound className="w-4 h-4 text-emerald-400" />,
                      },
                      {
                        label: 'Live Sessions (15m)',
                        val: data.stats.activeSessions,
                        sub: `${liveSessions.length} tracked devices`,
                        icon: <Activity className="w-4 h-4 text-blue-400" />,
                      },
                      {
                        label: 'Total Verifications',
                        val: data.stats.totalVerifications,
                        sub: `${data.stats.totalClaims} gateway claims`,
                        icon: <ShieldCheck className="w-4 h-4 text-indigo-400" />,
                      },
                      {
                        label: 'Open Support Tickets',
                        val: data.stats.openTickets,
                        sub: `${data.stats.activeBans} active bans`,
                        icon: <MessageSquare className="w-4 h-4 text-amber-400" />,
                      },
                    ].map((card) => (
                      <div
                        key={card.label}
                        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                          <span>{card.label}</span>
                          {card.icon}
                        </div>
                        <div className="text-2xl font-bold text-white tabular-nums">{card.val}</div>
                        <div className="text-[11px] text-slate-500 mt-1">{card.sub}</div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Quick Actions */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-bold text-white flex items-center gap-2">
                          <Zap className="w-4 h-4 text-amber-400" />
                          <span>Quick Controls</span>
                        </h2>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          onClick={() => createKeys({ count: 1, tier: 'vip', durationHours: 24, note: 'Quick VIP 24h' })}
                          className="px-3.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Quick Generate VIP Key (24h)</span>
                        </button>
                        <button
                          onClick={() => createKeys({ count: 1, tier: 'admin', durationHours: 0, note: 'Quick Admin Lifetime' })}
                          className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>Generate Lifetime Key</span>
                        </button>
                        <button
                          onClick={() => {
                            if (!gatewayDraft) return;
                            const next = { ...gatewayDraft, maintenanceMode: !gatewayDraft.maintenanceMode };
                            setGatewayDraft(next);
                            saveGatewayAndPerms(next);
                          }}
                          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                            data.gateway.maintenanceMode
                              ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                          }`}
                        >
                          <ShieldAlert className="w-4 h-4" />
                          <span>{data.gateway.maintenanceMode ? 'Disable Maintenance' : 'Enable Maintenance'}</span>
                        </button>
                        <button
                          onClick={purgeExpired}
                          className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-4 h-4 text-orange-400" />
                          <span>Purge Expired Keys ({data.stats.expiredKeys})</span>
                        </button>
                        <button
                          onClick={() => {
                            if (!gatewayDraft) return;
                            const next = { ...gatewayDraft, requireKeyForStore: !gatewayDraft.requireKeyForStore };
                            setGatewayDraft(next);
                            saveGatewayAndPerms(next);
                          }}
                          className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                        >
                          {data.gateway.requireKeyForStore ? (
                            <Lock className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Unlock className="w-4 h-4 text-amber-400" />
                          )}
                          <span>
                            Store Gate: {data.gateway.requireKeyForStore ? 'Key Required' : 'Open Access'}
                          </span>
                        </button>
                        <button
                          onClick={() =>
                            copyText(`${window.location.origin}/#access_key=MTC-VIP-2026-MASTER`, 'master_url')
                          }
                          className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                        >
                          {copiedId === 'master_url' ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Copy className="w-4 h-4 text-blue-400" />
                          )}
                          <span>Copy Master VIP Direct Link</span>
                        </button>
                      </div>
                    </div>

                    {/* Provider Claims Analytics */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Layers className="w-4 h-4 text-blue-400" />
                        <span>Claims by Provider</span>
                      </h2>
                      <div className="space-y-3">
                        {(['linkvertise', 'lootlabs', 'mtc_ads'] as ProviderId[]).map((pid) => {
                          const count = data.stats.claimsByProvider[pid] || 0;
                          const total = Math.max(1, data.stats.totalClaims);
                          const pct = Math.round((count / total) * 100);
                          const pInfo = data.gateway.providers[pid];
                          return (
                            <div key={pid} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-200 uppercase">
                                  {pid.replace('_', ' ')}{' '}
                                  <span className="text-slate-500 font-normal">
                                    ({pInfo.duration}h {pInfo.tier.toUpperCase()})
                                  </span>
                                </span>
                                <span className="tabular-nums text-slate-400">
                                  {count} claims ({pct}%)
                                </span>
                              </div>
                              <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-blue-500 to-indigo-500 rounded-full"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Recent Audit Logs */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <History className="w-4 h-4 text-indigo-400" />
                        <span>Recent Activity</span>
                      </h2>
                      <button
                        onClick={() => setTab('system')}
                        className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer"
                      >
                        View all logs
                      </button>
                    </div>
                    <div className="divide-y divide-slate-800/80">
                      {data.auditLogs.slice(0, 8).map((log) => (
                        <div key={log.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px] shrink-0">
                              {log.action}
                            </span>
                            <span className="text-slate-200 truncate">{log.details}</span>
                          </div>
                          <span className="text-slate-500 shrink-0 tabular-nums">{fmtDate(log.timestamp)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* 2. KEYS MANAGER TAB */}
              {tab === 'keys' && (
                <div className="space-y-5">
                  {/* Generator Card */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Plus className="w-4 h-4 text-blue-400" />
                        <span>Generate Access Keys</span>
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Count (1-50)</label>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={newKeyCount}
                          onChange={(e) => setNewKeyCount(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Prefix</label>
                        <input
                          type="text"
                          value={newKeyPrefix}
                          onChange={(e) => setNewKeyPrefix(e.target.value.toUpperCase())}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white font-mono uppercase"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[11px] text-slate-400 mb-1">Custom Code (Optional)</label>
                        <input
                          type="text"
                          value={newKeyCustom}
                          onChange={(e) => setNewKeyCustom(e.target.value.toUpperCase())}
                          placeholder="Leave blank for random"
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white font-mono uppercase"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Tier</label>
                        <select
                          value={newKeyTier}
                          onChange={(e) => setNewKeyTier(e.target.value as KeyTier)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white"
                        >
                          <option value="basic">Basic</option>
                          <option value="plus">Plus</option>
                          <option value="vip">VIP</option>
                          <option value="admin">Admin</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Duration</label>
                        <select
                          value={newKeyDuration}
                          onChange={(e) => setNewKeyDuration(Number(e.target.value))}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white"
                        >
                          <option value={1}>1 Hour</option>
                          <option value={2}>2 Hours</option>
                          <option value={6}>6 Hours</option>
                          <option value={12}>12 Hours</option>
                          <option value={24}>24 Hours (1d)</option>
                          <option value={72}>72 Hours (3d)</option>
                          <option value={168}>7 Days</option>
                          <option value={720}>30 Days</option>
                          <option value={0}>Lifetime</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Max Devices</label>
                        <input
                          type="number"
                          min={0}
                          value={newKeyMaxDevices}
                          onChange={(e) => setNewKeyMaxDevices(Math.max(0, Number(e.target.value) || 0))}
                          title="0 = Unlimited"
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Note</label>
                        <input
                          type="text"
                          value={newKeyNote}
                          onChange={(e) => setNewKeyNote(e.target.value)}
                          placeholder="Customer / Discord"
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="email"
                        value={newKeyEmail}
                        onChange={(e) => setNewKeyEmail(e.target.value)}
                        placeholder="Optional bound email (e.g. buyer@gmail.com)"
                        className="w-full sm:w-72 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                      />
                      <button
                        onClick={() => createKeys()}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Generate Key(s)</span>
                      </button>
                    </div>

                    {recentlyCreated.length > 0 && (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                        <div className="flex items-center justify-between text-xs font-semibold text-emerald-300">
                          <span>Newly Generated Keys ({recentlyCreated.length})</span>
                          <button
                            onClick={() =>
                              copyText(recentlyCreated.map((k) => k.key).join('\n'), 'all_created')
                            }
                            className="text-[11px] underline cursor-pointer"
                          >
                            {copiedId === 'all_created' ? 'Copied All!' : 'Copy All'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {recentlyCreated.map((k) => (
                            <button
                              key={k.key}
                              onClick={() => copyText(k.key, 'new_' + k.key)}
                              className="px-2.5 py-1 rounded-lg bg-slate-950 border border-emerald-500/40 font-mono text-xs text-emerald-200 flex items-center gap-1.5 cursor-pointer"
                            >
                              <span>{k.key}</span>
                              {copiedId === 'new_' + k.key ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3 opacity-70" />
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Filter Bar & Table */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5 flex-1">
                        <div className="relative flex-1 min-w-[200px] max-w-sm">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={keySearch}
                            onChange={(e) => setKeySearch(e.target.value)}
                            placeholder="Search keys, notes, emails..."
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white"
                          />
                        </div>
                        <select
                          value={keyStatusFilter}
                          onChange={(e) => setKeyStatusFilter(e.target.value)}
                          className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        >
                          <option value="all">All Statuses</option>
                          <option value="active">Active</option>
                          <option value="paused">Paused</option>
                          <option value="expired">Expired</option>
                          <option value="banned">Banned</option>
                          <option value="revoked">Revoked</option>
                        </select>
                        <select
                          value={keyTierFilter}
                          onChange={(e) => setKeyTierFilter(e.target.value)}
                          className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        >
                          <option value="all">All Tiers</option>
                          <option value="basic">Basic</option>
                          <option value="plus">Plus</option>
                          <option value="vip">VIP</option>
                          <option value="admin">Admin</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={exportKeysCsv}
                          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export CSV</span>
                        </button>
                        <button
                          onClick={purgeExpired}
                          className="px-3 py-2 rounded-xl bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30 text-xs font-semibold text-orange-300 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Purge Expired</span>
                        </button>
                      </div>
                    </div>

                    {banPromptKey && (
                      <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-red-200">Ban Key {banPromptKey}:</span>
                        <input
                          type="text"
                          value={banPromptReason}
                          onChange={(e) => setBanPromptReason(e.target.value)}
                          className="flex-1 min-w-[200px] bg-slate-950 border border-red-500/30 rounded-lg px-2.5 py-1.5 text-xs text-white"
                          placeholder="Reason for ban"
                        />
                        <button
                          onClick={async () => {
                            const k = banPromptKey;
                            setBanPromptKey(null);
                            await patchKey(k, { status: 'banned', banReason: banPromptReason }, `Banned ${k}`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white cursor-pointer"
                        >
                          Confirm Ban
                        </button>
                        <button
                          onClick={() => setBanPromptKey(null)}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px]">
                            <th className="py-2.5 px-2">Key Code</th>
                            <th className="py-2.5 px-2">Tier</th>
                            <th className="py-2.5 px-2">Status</th>
                            <th className="py-2.5 px-2">Expiry</th>
                            <th className="py-2.5 px-2">Devices / Uses</th>
                            <th className="py-2.5 px-2">Note / Provider</th>
                            <th className="py-2.5 px-2 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {filteredKeys.map((k) => {
                            const st = statusBadgeClass(k);
                            return (
                              <tr key={k.key} className="hover:bg-slate-800/30">
                                <td className="py-2.5 px-2 font-mono font-semibold text-slate-100 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span>{k.key}</span>
                                    <button
                                      onClick={() => copyText(k.key, 'row_' + k.key)}
                                      className="text-slate-400 hover:text-blue-400 cursor-pointer"
                                      title="Copy Key"
                                    >
                                      {copiedId === 'row_' + k.key ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      onClick={() =>
                                        copyText(
                                          `${window.location.origin}/#access_key=${encodeURIComponent(k.key)}`,
                                          'url_' + k.key
                                        )
                                      }
                                      className="text-slate-400 hover:text-indigo-400 cursor-pointer"
                                      title="Copy Direct Login Link"
                                    >
                                      {copiedId === 'url_' + k.key ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      ) : (
                                        <ExternalLink className="w-3 h-3" />
                                      )}
                                    </button>
                                  </div>
                                </td>
                                <td className="py-2.5 px-2">
                                  <select
                                    value={k.tier}
                                    onChange={(e) => patchKey(k.key, { tier: e.target.value }, `Tier set to ${e.target.value}`)}
                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${tierBadgeClass(
                                      k.tier
                                    )}`}
                                  >
                                    <option value="basic">BASIC</option>
                                    <option value="plus">PLUS</option>
                                    <option value="vip">VIP</option>
                                    <option value="admin">ADMIN</option>
                                  </select>
                                </td>
                                <td className="py-2.5 px-2">
                                  <span
                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${st.cls}`}
                                  >
                                    {st.label}
                                  </span>
                                </td>
                                <td className="py-2.5 px-2 tabular-nums text-slate-300 whitespace-nowrap">
                                  {fmtRemaining(k.expiresAt)}
                                </td>
                                <td className="py-2.5 px-2 tabular-nums text-slate-300">
                                  {k.sessions.length}/{k.maxDevices || '∞'} dev · {k.uses} uses
                                </td>
                                <td className="py-2.5 px-2 max-w-[180px] truncate text-slate-400" title={k.note}>
                                  <span className="text-slate-300">{k.note || '—'}</span>
                                  <span className="text-[10px] text-slate-500 ml-1">({k.provider})</span>
                                </td>
                                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      onClick={() => patchKey(k.key, { extendHours: 6 }, `Extended ${k.key} +6h`)}
                                      className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-slate-200 cursor-pointer"
                                      title="Add 6 Hours"
                                    >
                                      +6h
                                    </button>
                                    <button
                                      onClick={() => patchKey(k.key, { extendHours: 24 }, `Extended ${k.key} +24h`)}
                                      className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-slate-200 cursor-pointer"
                                      title="Add 24 Hours"
                                    >
                                      +24h
                                    </button>
                                    <button
                                      onClick={() => patchKey(k.key, { setLifetime: true }, `Set ${k.key} Lifetime`)}
                                      className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-amber-300 cursor-pointer"
                                      title="Make Lifetime"
                                    >
                                      ∞
                                    </button>
                                    <button
                                      onClick={() =>
                                        patchKey(
                                          k.key,
                                          { status: k.status === 'paused' ? 'active' : 'paused' },
                                          k.status === 'paused' ? 'Key resumed' : 'Key paused'
                                        )
                                      }
                                      className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                                      title={k.status === 'paused' ? 'Resume Key' : 'Pause Key'}
                                    >
                                      {k.status === 'paused' ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5 text-amber-400" />}
                                    </button>
                                    <button
                                      onClick={() => patchKey(k.key, { resetSessions: true }, 'Cleared device sessions')}
                                      className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                                      title="Reset Devices"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 text-blue-400" />
                                    </button>
                                    {k.status === 'banned' ? (
                                      <button
                                        onClick={() => patchKey(k.key, { status: 'active', banReason: '' }, `Unbanned ${k.key}`)}
                                        className="p-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 cursor-pointer"
                                        title="Unban Key"
                                      >
                                        <Unlock className="w-3.5 h-3.5" />
                                      </button>
                                    ) : (
                                      <button
                                        onClick={() => setBanPromptKey(k.key)}
                                        className="p-1 rounded bg-slate-800 hover:bg-red-500/20 text-red-400 cursor-pointer"
                                        title="Ban Key"
                                      >
                                        <Ban className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      onClick={() => deleteKey(k.key)}
                                      className="p-1 rounded bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-400 cursor-pointer"
                                      title="Delete Key"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {filteredKeys.length === 0 && (
                            <tr>
                              <td colSpan={7} className="py-8 text-center text-slate-500">
                                No keys match the current filter.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. GATEWAY, PROVIDERS & TIER PERMISSIONS TAB */}
              {tab === 'gateway' && gatewayDraft && permsDraft && (
                <div className="space-y-6">
                  {/* Gateway Settings */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Globe className="w-4 h-4 text-blue-400" />
                      <span>Access Gateway &amp; Store Gate Controls</span>
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Gateway Title</label>
                        <input
                          type="text"
                          value={gatewayDraft.title}
                          onChange={(e) => setGatewayDraft({ ...gatewayDraft, title: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Server Status Text</label>
                        <input
                          type="text"
                          value={gatewayDraft.serverStatusText}
                          onChange={(e) =>
                            setGatewayDraft({ ...gatewayDraft, serverStatusText: e.target.value })
                          }
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-slate-400 mb-1">Gateway Subtitle</label>
                        <input
                          type="text"
                          value={gatewayDraft.subtitle}
                          onChange={(e) => setGatewayDraft({ ...gatewayDraft, subtitle: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Buy Key / Discord URL</label>
                        <input
                          type="url"
                          value={gatewayDraft.buyKeyUrl}
                          onChange={(e) => setGatewayDraft({ ...gatewayDraft, buyKeyUrl: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Default Starting Robux Balance
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={gatewayDraft.defaultRobuxBalance}
                          onChange={(e) =>
                            setGatewayDraft({
                              ...gatewayDraft,
                              defaultRobuxBalance: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-slate-400 mb-1">Maintenance Message</label>
                        <input
                          type="text"
                          value={gatewayDraft.maintenanceMessage}
                          onChange={(e) =>
                            setGatewayDraft({ ...gatewayDraft, maintenanceMessage: e.target.value })
                          }
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                      {[
                        {
                          key: 'requireKeyForStore' as const,
                          label: 'Require Key to Enter Store',
                          desc: 'Redirect visitors to /gateway unless verified',
                        },
                        {
                          key: 'maintenanceMode' as const,
                          label: 'Maintenance Mode',
                          desc: 'Pause key claims & store entry for non-admins',
                        },
                        {
                          key: 'googleSignInEnabled' as const,
                          label: 'Sync Across Devices Button',
                          desc: 'Show Google/Email sync bar on Gateway',
                        },
                      ].map((t) => (
                        <label
                          key={t.key}
                          className="flex items-start gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(gatewayDraft[t.key])}
                            onChange={(e) =>
                              setGatewayDraft({ ...gatewayDraft, [t.key]: e.target.checked })
                            }
                            className="mt-0.5 rounded border-slate-700 text-blue-600"
                          />
                          <div>
                            <div className="text-xs font-semibold text-white">{t.label}</div>
                            <div className="text-[11px] text-slate-400">{t.desc}</div>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Key Providers */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-indigo-400" />
                      <span>Free Key Providers (Linkvertise / LootLabs / MTC Ads)</span>
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {(['linkvertise', 'lootlabs', 'mtc_ads'] as ProviderId[]).map((pid) => {
                        const p = gatewayDraft.providers[pid];
                        const setProv = (patch: Partial<ProviderSetting>) =>
                          setGatewayDraft({
                            ...gatewayDraft,
                            providers: {
                              ...gatewayDraft.providers,
                              [pid]: { ...p, ...patch },
                            },
                          });
                        return (
                          <div key={pid} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold uppercase tracking-wider text-white">
                                {pid.replace('_', ' ')}
                              </span>
                              <div className="flex items-center gap-2 text-[11px]">
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={p.enabled}
                                    onChange={(e) => setProv({ enabled: e.target.checked })}
                                  />
                                  <span className="text-slate-300">Enabled</span>
                                </label>
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={p.locked}
                                    onChange={(e) => setProv({ locked: e.target.checked })}
                                  />
                                  <span className="text-amber-300">Locked</span>
                                </label>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Duration (Hours)</label>
                                <input
                                  type="number"
                                  min={1}
                                  value={p.duration}
                                  onChange={(e) => setProv({ duration: Math.max(1, Number(e.target.value) || 1) })}
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Tier Granted</label>
                                <select
                                  value={p.tier}
                                  onChange={(e) => setProv({ tier: e.target.value as KeyTier })}
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                >
                                  <option value="basic">Basic</option>
                                  <option value="plus">Plus</option>
                                  <option value="vip">VIP</option>
                                  <option value="admin">Admin</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Badge Tag</label>
                                <input
                                  type="text"
                                  value={p.tag}
                                  onChange={(e) => setProv({ tag: e.target.value })}
                                  placeholder="FAST / POPULAR"
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Cooldown (Min)</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={p.cooldownMinutes}
                                  onChange={(e) =>
                                    setProv({ cooldownMinutes: Math.max(0, Number(e.target.value) || 0) })
                                  }
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                />
                              </div>
                              <div className="col-span-2">
                                <label className="block text-[10px] text-slate-400 mb-1">Subtitle</label>
                                <input
                                  type="text"
                                  value={p.subtitle}
                                  onChange={(e) => setProv({ subtitle: e.target.value })}
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                />
                              </div>
                              <div className="col-span-2">
                                <label className="block text-[10px] text-slate-400 mb-1">
                                  External Checkpoint Link (Optional)
                                </label>
                                <input
                                  type="url"
                                  value={p.targetUrl || ''}
                                  onChange={(e) => setProv({ targetUrl: e.target.value })}
                                  placeholder="https://..."
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tier Permissions Matrix */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      <span>Tier Permissions Matrix</span>
                    </h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px]">
                            <th className="py-2 px-2">Tier</th>
                            <th className="py-2 px-2">Auto-Gifter Unlocked</th>
                            <th className="py-2 px-2">No Demo Watermark</th>
                            <th className="py-2 px-2">Classic Theme Unlocked</th>
                            <th className="py-2 px-2">Max Robux Send</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {(['basic', 'plus', 'vip', 'admin'] as KeyTier[]).map((tier) => {
                            const perm = permsDraft[tier];
                            const setPerm = (patch: Partial<TierPermission>) =>
                              setPermsDraft({ ...permsDraft, [tier]: { ...perm, ...patch } });
                            return (
                              <tr key={tier}>
                                <td className="py-2.5 px-2">
                                  <span
                                    className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${tierBadgeClass(
                                      tier
                                    )}`}
                                  >
                                    {tier}
                                  </span>
                                </td>
                                <td className="py-2.5 px-2">
                                  <input
                                    type="checkbox"
                                    checked={perm.autoGift}
                                    onChange={(e) => setPerm({ autoGift: e.target.checked })}
                                  />
                                </td>
                                <td className="py-2.5 px-2">
                                  <input
                                    type="checkbox"
                                    checked={perm.watermarkExempt}
                                    onChange={(e) => setPerm({ watermarkExempt: e.target.checked })}
                                  />
                                </td>
                                <td className="py-2.5 px-2">
                                  <input
                                    type="checkbox"
                                    checked={perm.classicTheme}
                                    onChange={(e) => setPerm({ classicTheme: e.target.checked })}
                                  />
                                </td>
                                <td className="py-2.5 px-2">
                                  <input
                                    type="number"
                                    min={1}
                                    value={perm.maxSendAmount}
                                    onChange={(e) =>
                                      setPerm({ maxSendAmount: Math.max(1, Number(e.target.value) || 1) })
                                    }
                                    className="w-36 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white tabular-nums"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        onClick={() => saveGatewayAndPerms()}
                        className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer transition-colors"
                      >
                        Save Gateway, Providers &amp; Permissions
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 3B. PROVIDER LINKS CATEGORY TAB */}
              {tab === 'links' && gatewayDraft && (
                <div className="space-y-6">
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-white flex items-center gap-2">
                          <Link2 className="w-4 h-4 text-blue-400" />
                          <span>Provider Links (Linkvertise, LootLabs &amp; MTC Ads)</span>
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Set destination links for Free Key verification. Leave blank to issue keys with instant built-in verification.
                        </p>
                      </div>
                      <button
                        onClick={() => saveGatewayAndPerms()}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer transition-colors"
                      >
                        Save Provider Links
                      </button>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {(
                        [
                          {
                            id: 'linkvertise' as ProviderId,
                            title: 'Linkvertise Link',
                            placeholder: 'https://linkvertise.com/...',
                            accent: 'border-blue-500/30 bg-blue-500/5',
                            pill: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
                          },
                          {
                            id: 'lootlabs' as ProviderId,
                            title: 'LootLabs Link',
                            placeholder: 'https://loot-link.com/s?...',
                            accent: 'border-violet-500/30 bg-violet-500/5',
                            pill: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
                          },
                          {
                            id: 'mtc_ads' as ProviderId,
                            title: 'MTC Ads Link',
                            placeholder: 'https://...',
                            accent: 'border-emerald-500/30 bg-emerald-500/5',
                            pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
                          },
                        ] as const
                      ).map((meta) => {
                        const prov = gatewayDraft.providers[meta.id];
                        const safeHref = getSafeExternalUrl(prov.targetUrl || '');
                        const setProv = (patch: Partial<ProviderSetting>) =>
                          setGatewayDraft({
                            ...gatewayDraft,
                            providers: {
                              ...gatewayDraft.providers,
                              [meta.id]: { ...prov, ...patch },
                            },
                          });

                        return (
                          <div
                            key={meta.id}
                            className={`rounded-2xl border p-4 space-y-3.5 bg-slate-950 ${meta.accent}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${meta.pill}`}>
                                  {meta.id.replace('_', ' ')}
                                </span>
                                <h3 className="text-sm font-bold text-white">{meta.title}</h3>
                              </div>
                              <span className="text-[11px] text-slate-400">
                                {prov.duration}h {prov.tier.toUpperCase()}
                              </span>
                            </div>

                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Destination URL (http:// or https://)
                              </label>
                              <div className="flex gap-2">
                                <input
                                  type="url"
                                  value={prov.targetUrl || ''}
                                  onChange={(e) => setProv({ targetUrl: e.target.value })}
                                  placeholder={meta.placeholder}
                                  className="flex-1 bg-slate-900 border border-slate-800 focus:border-blue-500 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none"
                                />
                                {prov.targetUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setProv({ targetUrl: '' })}
                                    className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                                    title="Clear URL"
                                  >
                                    Clear
                                  </button>
                                )}
                                {safeHref && (
                                  <a
                                    href={safeHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-blue-300 flex items-center gap-1"
                                  >
                                    <span>Test</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                              <div>
                                <label className="flex items-center gap-1 text-[11px] text-slate-400 mb-1">
                                  <Clock className="w-3 h-3" />
                                  <span>Wait Timer (sec)</span>
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={300}
                                  value={prov.waitSeconds ?? 5}
                                  onChange={(e) =>
                                    setProv({
                                      waitSeconds: Math.min(300, Math.max(0, Number(e.target.value) || 0)),
                                    })
                                  }
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                />
                              </div>

                              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={prov.enabled}
                                  onChange={(e) => setProv({ enabled: e.target.checked })}
                                />
                                <span>Enabled</span>
                              </label>

                              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-amber-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={prov.locked}
                                  onChange={(e) => setProv({ locked: e.target.checked })}
                                />
                                <span>Locked</span>
                              </label>
                            </div>
                          </div>
                        );
                      })}

                      {/* Buy Key / VIP Store Link */}
                      <div className="rounded-2xl border border-indigo-500/30 bg-slate-950 p-4 space-y-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase bg-indigo-500/15 text-indigo-300 border-indigo-500/30">
                              BUY KEY
                            </span>
                            <h3 className="text-sm font-bold text-white">Buy Key / Discord VIP Link</h3>
                          </div>
                          <span className="text-[11px] text-slate-400">Gateway Card</span>
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">
                            Storefront / Discord Invite URL
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="url"
                              value={gatewayDraft.buyKeyUrl || ''}
                              onChange={(e) =>
                                setGatewayDraft({ ...gatewayDraft, buyKeyUrl: e.target.value })
                              }
                              placeholder="https://discord.gg/..."
                              className="flex-1 bg-slate-900 border border-slate-800 focus:border-blue-500 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none"
                            />
                            {getSafeExternalUrl(gatewayDraft.buyKeyUrl || '') && (
                              <a
                                href={getSafeExternalUrl(gatewayDraft.buyKeyUrl || '')}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-indigo-300 flex items-center gap-1"
                              >
                                <span>Test</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Opens when visitors click &ldquo;Buy Key · Instant VIP&rdquo; inside the Access Gateway modal.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 4. BANS & LIVE SESSIONS TAB */}
              {tab === 'bans' && (
                <div className="space-y-6">
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Ban className="w-4 h-4 text-red-400" />
                      <span>Restrict Key / User / Session</span>
                    </h2>
                    <form onSubmit={createBan} className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                      <select
                        value={banType}
                        onChange={(e) => setBanType(e.target.value as 'key' | 'userId' | 'session')}
                        className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="key">Key Code</option>
                        <option value="userId">User ID</option>
                        <option value="session">Session ID</option>
                      </select>
                      <input
                        type="text"
                        value={banValue}
                        onChange={(e) => setBanValue(e.target.value)}
                        placeholder="Target key / uid / sess"
                        className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-mono"
                      />
                      <input
                        type="text"
                        value={banReason}
                        onChange={(e) => setBanReason(e.target.value)}
                        placeholder="Ban reason"
                        className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      />
                      <select
                        value={banHours}
                        onChange={(e) => setBanHours(Number(e.target.value))}
                        className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value={0}>Permanent</option>
                        <option value={1}>1 Hour</option>
                        <option value={24}>24 Hours</option>
                        <option value={168}>7 Days</option>
                      </select>
                      <button
                        type="submit"
                        className="bg-red-600 hover:bg-red-500 text-white font-semibold rounded-xl px-4 py-2 text-xs cursor-pointer"
                      >
                        Apply Ban
                      </button>
                    </form>

                    <div className="overflow-x-auto pt-2">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px]">
                            <th className="py-2 px-2">Type</th>
                            <th className="py-2 px-2">Target</th>
                            <th className="py-2 px-2">Reason</th>
                            <th className="py-2 px-2">Expires</th>
                            <th className="py-2 px-2 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {data.bans.map((b) => (
                            <tr key={b.id}>
                              <td className="py-2.5 px-2 uppercase text-[10px] font-bold text-slate-300">
                                {b.targetType}
                              </td>
                              <td className="py-2.5 px-2 font-mono text-red-300">{b.targetValue}</td>
                              <td className="py-2.5 px-2 text-slate-300">{b.reason}</td>
                              <td className="py-2.5 px-2 text-slate-400">
                                {b.banUntil === 0 ? 'Permanent' : fmtDate(b.banUntil)}
                              </td>
                              <td className="py-2.5 px-2 text-right">
                                <button
                                  onClick={() => removeBan(b.id)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-semibold cursor-pointer"
                                >
                                  Unban
                                </button>
                              </td>
                            </tr>
                          ))}
                          {data.bans.length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-6 text-center text-slate-500">
                                No active bans.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Live Device Sessions */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Users className="w-4 h-4 text-blue-400" />
                      <span>Active Device Sessions ({liveSessions.length})</span>
                    </h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px]">
                            <th className="py-2 px-2">Key</th>
                            <th className="py-2 px-2">User ID</th>
                            <th className="py-2 px-2">Session ID</th>
                            <th className="py-2 px-2">Last Seen</th>
                            <th className="py-2 px-2 text-right">Quick Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {liveSessions.map(({ key, tier, session }) => (
                            <tr key={`${key}_${session.sessionId}`}>
                              <td className="py-2.5 px-2 font-mono text-white">
                                {key}{' '}
                                <span className={`ml-1 px-1.5 py-0.5 rounded text-[9px] uppercase ${tierBadgeClass(tier)}`}>
                                  {tier}
                                </span>
                              </td>
                              <td className="py-2.5 px-2 font-mono text-slate-300">{session.userId}</td>
                              <td className="py-2.5 px-2 font-mono text-slate-400">{session.sessionId}</td>
                              <td className="py-2.5 px-2 text-slate-400">{fmtDate(session.lastSeen)}</td>
                              <td className="py-2.5 px-2 text-right space-x-1.5">
                                <button
                                  onClick={() => patchKey(key, { resetSessions: true }, `Kicked devices on ${key}`)}
                                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                                >
                                  Kick
                                </button>
                                <button
                                  onClick={() =>
                                    createBan(undefined, {
                                      targetType: 'userId',
                                      targetValue: session.userId,
                                      reason: 'Banned from live session monitor',
                                    })
                                  }
                                  className="px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/25 text-[11px] text-red-300 cursor-pointer"
                                >
                                  Ban User
                                </button>
                              </td>
                            </tr>
                          ))}
                          {liveSessions.length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-6 text-center text-slate-500">
                                No active device sessions recorded yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* 5. STORE CATALOG & BANNERS TAB */}
              {tab === 'catalog' && (
                <div className="space-y-5">
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-white flex items-center gap-2">
                          <Store className="w-4 h-4 text-emerald-400" />
                          <span>Live RBX Store Catalog &amp; Banner Manager</span>
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Changes sync directly to /api/store-config and update the RBX Store UI.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            if (!rawJsonMode) {
                              setRawJsonText(JSON.stringify(storeConfigDraft, null, 2));
                            } else {
                              try {
                                setStoreConfigDraft(JSON.parse(rawJsonText));
                              } catch {
                                notify('Invalid JSON cannot be parsed.', 'err');
                                return;
                              }
                            }
                            setRawJsonMode((v) => !v);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileCode2 className="w-3.5 h-3.5" />
                          <span>{rawJsonMode ? 'Visual Editor' : 'Raw JSON Editor'}</span>
                        </button>
                        <button
                          onClick={saveStoreConfig}
                          className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                        >
                          Publish to Store
                        </button>
                      </div>
                    </div>

                    {rawJsonMode ? (
                      <textarea
                        value={rawJsonText}
                        onChange={(e) => setRawJsonText(e.target.value)}
                        rows={22}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-xs text-emerald-200 focus:outline-none focus:border-blue-500"
                      />
                    ) : (
                      <div className="space-y-5">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[11px] text-slate-400 mb-1">
                              Store Section Title (Featured Items)
                            </label>
                            <input
                              type="text"
                              value={sectionTitles.avatarItems || ''}
                              onChange={(e) =>
                                setStoreConfigDraft({
                                  ...storeConfigDraft,
                                  sectionTitles: { ...sectionTitles, avatarItems: e.target.value },
                                })
                              }
                              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-400 mb-1">
                              Robux Packages Heading
                            </label>
                            <input
                              type="text"
                              value={sectionTitles.robuxPackages || ''}
                              onChange={(e) =>
                                setStoreConfigDraft({
                                  ...storeConfigDraft,
                                  sectionTitles: { ...sectionTitles, robuxPackages: e.target.value },
                                })
                              }
                              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-[11px] text-slate-400 mb-1">
                              QuickPay Bonus Tag Image URL
                            </label>
                            <input
                              type="text"
                              value={String(storeConfigDraft.quickPayBonusImageUrl || '')}
                              onChange={(e) =>
                                setStoreConfigDraft({
                                  ...storeConfigDraft,
                                  quickPayBonusImageUrl: e.target.value,
                                })
                              }
                              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                            />
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                              Store Items &amp; Banners ({avatarItems.length})
                            </h3>
                            <button
                              onClick={() =>
                                setStoreConfigDraft({
                                  ...storeConfigDraft,
                                  avatarItems: [
                                    {
                                      id: 'banner_' + Date.now(),
                                      title: 'New Store Banner',
                                      price: '2,000',
                                      imageUrl: '/assets/images/mtc-ads.png',
                                      linkUrl: '#',
                                    },
                                    ...avatarItems,
                                  ],
                                })
                              }
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Banner / Item</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {avatarItems.map((item, idx) => (
                              <div
                                key={String(item.id || idx)}
                                className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex gap-3 items-start"
                              >
                                <img
                                  src={String(item.imageUrl || item.image || '')}
                                  alt={String(item.title || 'Item')}
                                  className="w-14 h-14 rounded-lg object-cover bg-slate-900 shrink-0 border border-slate-800"
                                />
                                <div className="flex-1 min-w-0 space-y-2">
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={String(item.title || item.name || '')}
                                      onChange={(e) => {
                                        const next = [...avatarItems];
                                        next[idx] = { ...item, title: e.target.value };
                                        setStoreConfigDraft({ ...storeConfigDraft, avatarItems: next });
                                      }}
                                      placeholder="Title"
                                      className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-xs text-white"
                                    />
                                    <button
                                      onClick={() => {
                                        const next = avatarItems.filter((_, i) => i !== idx);
                                        setStoreConfigDraft({ ...storeConfigDraft, avatarItems: next });
                                      }}
                                      className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  <input
                                    type="text"
                                    value={String(item.imageUrl || item.image || '')}
                                    onChange={(e) => {
                                      const next = [...avatarItems];
                                      next[idx] = { ...item, imageUrl: e.target.value };
                                      setStoreConfigDraft({ ...storeConfigDraft, avatarItems: next });
                                    }}
                                    placeholder="Image URL"
                                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[11px] text-slate-300 font-mono"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 6. ANNOUNCEMENTS & SUPPORT TAB */}
              {tab === 'communications' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Announcements */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Megaphone className="w-4 h-4 text-blue-400" />
                      <span>Broadcast Live Announcement</span>
                    </h2>
                    <form onSubmit={createAnnouncement} className="space-y-3">
                      <input
                        type="text"
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                        placeholder="Announcement Heading"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      />
                      <textarea
                        value={annMessage}
                        onChange={(e) => setAnnMessage(e.target.value)}
                        rows={3}
                        placeholder="Announcement message shown on Gateway and/or Store bell notifications..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      />
                      <div className="flex flex-wrap items-center gap-2.5">
                        <select
                          value={annType}
                          onChange={(e) => setAnnType(e.target.value as typeof annType)}
                          className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        >
                          <option value="info">Info</option>
                          <option value="success">Success</option>
                          <option value="warning">Warning</option>
                          <option value="urgent">Urgent</option>
                        </select>
                        <select
                          value={annTarget}
                          onChange={(e) => setAnnTarget(e.target.value as typeof annTarget)}
                          className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        >
                          <option value="all">Gateway + Store</option>
                          <option value="gateway">Gateway Only</option>
                          <option value="store">Store Only</option>
                        </select>
                        <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={annDismissible}
                            onChange={(e) => setAnnDismissible(e.target.checked)}
                          />
                          <span>Dismissible</span>
                        </label>
                        <button
                          type="submit"
                          className="ml-auto px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Publish</span>
                        </button>
                      </div>
                    </form>

                    <div className="space-y-2.5 pt-2 border-t border-slate-800">
                      {data.announcements.map((a) => (
                        <div key={a.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white">{a.title}</span>
                            <div className="flex items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] uppercase text-slate-300">
                                {a.target}
                              </span>
                              <button
                                onClick={() => toggleAnnouncement(a)}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                  a.active
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {a.active ? 'LIVE' : 'HIDDEN'}
                              </button>
                              <button
                                onClick={() => deleteAnnouncement(a.id)}
                                className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-slate-400">{a.message}</p>
                        </div>
                      ))}
                      {data.announcements.length === 0 && (
                        <p className="text-xs text-slate-500 text-center py-4">No announcements yet.</p>
                      )}
                    </div>
                  </div>

                  {/* Support & Feedback Inbox */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-emerald-400" />
                      <span>Support &amp; Feedback Inbox ({data.supportTickets.length})</span>
                    </h2>
                    <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                      {data.supportTickets.map((t) => (
                        <div key={t.id} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-[11px]">
                              <span
                                className={`px-2 py-0.5 rounded font-bold uppercase ${
                                  t.status === 'open'
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-300'
                                }`}
                              >
                                {t.status}
                              </span>
                              <span className="text-slate-300 font-mono">{t.key || 'No Key'}</span>
                              {t.email && <span className="text-slate-500">· {t.email}</span>}
                            </div>
                            <button
                              onClick={() => deleteTicket(t.id)}
                              className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <p className="text-xs text-slate-200">{t.message}</p>
                          {t.reply && (
                            <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-[11px] text-blue-200">
                              <strong>Replied:</strong> {t.reply}
                            </div>
                          )}
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={replyDrafts[t.id] ?? ''}
                              onChange={(e) => setReplyDrafts({ ...replyDrafts, [t.id]: e.target.value })}
                              placeholder="Write reply to notify user in Store bell..."
                              className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                            />
                            <button
                              onClick={() => replyTicket(t.id)}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer"
                            >
                              Reply
                            </button>
                          </div>
                        </div>
                      ))}
                      {data.supportTickets.length === 0 && (
                        <p className="text-xs text-slate-500 text-center py-8">
                          No user feedback or support tickets submitted yet.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 7. SECURITY & SYSTEM TAB */}
              {tab === 'system' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Change Admin Password */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Lock className="w-4 h-4 text-blue-400" />
                        <span>Change Admin Password</span>
                      </h2>
                      <form onSubmit={changePassword} className="space-y-3">
                        <input
                          type="password"
                          required
                          value={curPw}
                          onChange={(e) => setCurPw(e.target.value)}
                          placeholder="Current Password"
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                        <input
                          type="password"
                          required
                          value={newPw}
                          onChange={(e) => setNewPw(e.target.value)}
                          placeholder="New Password (min 6 chars)"
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                        <input
                          type="password"
                          required
                          value={confPw}
                          onChange={(e) => setConfPw(e.target.value)}
                          placeholder="Confirm New Password"
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer"
                        >
                          Update Admin Password
                        </button>
                      </form>
                    </div>

                    {/* Backups & Maintenance */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <HardDrive className="w-4 h-4 text-emerald-400" />
                        <span>Backups, Archive &amp; System Reset</span>
                      </h2>
                      <div className="space-y-2.5">
                        <button
                          onClick={downloadDbJson}
                          className="w-full px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white flex items-center justify-between cursor-pointer"
                        >
                          <span>Download Full Database Backup (JSON)</span>
                          <Download className="w-4 h-4 text-blue-400" />
                        </button>
                        <a
                          href="/roblox-store-app.zip"
                          download
                          className="w-full px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white flex items-center justify-between"
                        >
                          <span>Download Complete App Source Archive (.zip)</span>
                          <Download className="w-4 h-4 text-emerald-400" />
                        </a>

                        {!confirmResetOpen ? (
                          <button
                            onClick={() => setConfirmResetOpen(true)}
                            className="w-full px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-semibold text-red-300 flex items-center justify-between cursor-pointer"
                          >
                            <span>Reset Database to Factory Defaults</span>
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        ) : (
                          <div className="p-3 rounded-xl bg-red-950/60 border border-red-700 space-y-2">
                            <p className="text-xs text-red-200 font-semibold">
                              Confirm factory reset? All keys, bans, announcements &amp; tickets will be reset.
                            </p>
                            <div className="flex gap-2">
                              <button
                                onClick={resetDb}
                                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-bold text-white cursor-pointer"
                              >
                                Yes, Reset Database
                              </button>
                              <button
                                onClick={() => setConfirmResetOpen(false)}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Full Audit Log Table */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <History className="w-4 h-4 text-indigo-400" />
                      <span>System Audit Logs ({data.auditLogs.length})</span>
                    </h2>
                    <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px]">
                            <th className="py-2 px-2">Time</th>
                            <th className="py-2 px-2">Action</th>
                            <th className="py-2 px-2">Actor</th>
                            <th className="py-2 px-2">Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {data.auditLogs.map((log) => (
                            <tr key={log.id}>
                              <td className="py-2 px-2 text-slate-400 whitespace-nowrap tabular-nums">
                                {fmtDate(log.timestamp)}
                              </td>
                              <td className="py-2 px-2 font-mono text-[10px] text-blue-300">{log.action}</td>
                              <td className="py-2 px-2 text-slate-300">{log.actor}</td>
                              <td className="py-2 px-2 text-slate-300">{log.details}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
