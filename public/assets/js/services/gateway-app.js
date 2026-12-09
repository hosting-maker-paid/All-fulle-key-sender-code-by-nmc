import {
  auth,
  googleProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  syncGoogleKeyWithServer,
  loadUserProfile,
} from "../config/firebase-config.js";

const keyInput = document.getElementById("key-input");
const confirmBtn = document.getElementById("confirm-key-btn");
const confirmText = document.getElementById("confirm-btn-text");
const confirmSpinner = document.getElementById("confirm-btn-spinner");
const getKeyBtn = document.getElementById("get-key-btn");
const msgBox = document.getElementById("message-box");
const loadingBox = document.getElementById("loading");
const loadingText = document.getElementById("loading-text");
const mainContent = document.getElementById("main-content");

const statusBanner = document.getElementById("server-status-banner");
const statusDot = document.getElementById("server-status-dot");
const statusText = document.getElementById("server-status-text");
const statusBadge = document.getElementById("server-status-badge");

const providerModal = document.getElementById("provider-modal");
const closeProviderModalBtn = document.getElementById("close-provider-modal");
const providerGrid = document.getElementById("provider-grid");
const providerProgress = document.getElementById("provider-progress-panel");
const providerProgressTitle = document.getElementById("provider-progress-title");
const providerProgressDesc = document.getElementById("provider-progress-desc");
const providerProgressBar = document.getElementById("provider-progress-bar");
const checkpointPanel = document.getElementById("provider-checkpoint-panel");
const checkpointTitle = document.getElementById("checkpoint-title");
const checkpointDesc = document.getElementById("checkpoint-desc");
const openLinkBtn = document.getElementById("provider-open-link-btn");
const openLinkText = document.getElementById("provider-open-link-text");
const claimReadyBtn = document.getElementById("provider-claim-ready-btn");
const claimReadyText = document.getElementById("provider-claim-ready-text");
const checkpointBackBtn = document.getElementById("provider-checkpoint-back-btn");

const userBar = document.getElementById("gateway-user-bar");
const userAvatarEl = document.getElementById("gateway-user-avatar");
const userNameEl = document.getElementById("gateway-user-name");
const userEmailEl = document.getElementById("gateway-user-email");
const signOutBtn = document.getElementById("gateway-signout-btn");
const googleBtn = document.getElementById("gateway-google-btn");
const googleBtnText = document.getElementById("gateway-google-btn-text");
const googleDivider = document.getElementById("gateway-google-divider");

let providerConfig = null;
let gatewayConfig = null;
let activeCheckpointProvider = null;
let checkpointTimerId = null;
let lastSyncedUid = "";

const DEFAULT_AVATAR_SVG =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23007DF5'><circle cx='12' cy='8' r='4'/><path d='M12 14c-6.1 0-8 4-8 4v2h16v-2s-1.9-4-8-4z'/></svg>";

function sanitizeExternalUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {}
  return "";
}

function getOrCreateUid() {
  let uid = localStorage.getItem("site_access_uid");
  if (!uid) {
    uid = "uid_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem("site_access_uid", uid);
  }
  return uid;
}

function getOrCreateSessionId() {
  let sid = localStorage.getItem("site_access_session_id");
  if (!sid) {
    sid = "sess_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem("site_access_session_id", sid);
  }
  return sid;
}

function showMessage(text, isError) {
  if (!msgBox) return;
  msgBox.textContent = text;
  msgBox.classList.remove(
    "hidden",
    "bg-red-50",
    "border-red-200",
    "text-red-700",
    "bg-emerald-50",
    "border-emerald-200",
    "text-emerald-700",
    "bg-amber-50",
    "border-amber-200",
    "text-amber-700"
  );
  if (isError) {
    msgBox.classList.add("bg-red-50", "border-red-200", "text-red-700");
  } else {
    msgBox.classList.add("bg-emerald-50", "border-emerald-200", "text-emerald-700");
  }
}

function clearMessage() {
  if (msgBox) msgBox.classList.add("hidden");
}

function setLoading(active, text) {
  if (loadingBox && mainContent) {
    loadingBox.classList.toggle("hidden", !active);
    mainContent.classList.toggle("hidden", active);
    if (loadingText && text) loadingText.textContent = text;
  }
}

function formatDurationBadge(hours) {
  const h = parseInt(hours, 10);
  if (isNaN(h) || h <= 0) return "?";
  if (h >= 24 && h % 24 === 0) return h / 24 + "d";
  if (h > 24) return Math.floor(h / 24) + "d" + (h % 24) + "h";
  return h + "h";
}

function applyProviderConfig(cfg) {
  providerConfig = cfg;
  if (!cfg || !cfg.providers) return;

  const map = {
    linkvertise: {
      badge: "dur-badge-linkvertise",
      tag: "status-tag-linkvertise",
      sub: "card-sub-linkvertise",
      card: "choose-linkvertise",
      overlay: "lock-overlay-linkvertise",
    },
    lootlabs: {
      badge: "dur-badge-lootlabs",
      tag: "status-tag-lootlabs",
      sub: "card-sub-lootlabs",
      card: "choose-lootlabs",
      overlay: "lock-overlay-lootlabs",
    },
    mtc_ads: {
      badge: "dur-badge-mtc-ads",
      tag: "status-tag-mtc-ads",
      sub: "card-sub-mtc-ads",
      card: "choose-mtc-ads",
      overlay: "lock-overlay-mtc-ads",
    },
  };

  Object.keys(map).forEach((pid) => {
    const p = cfg.providers[pid];
    if (!p) return;
    const ids = map[pid];
    const badge = document.getElementById(ids.badge);
    const tag = document.getElementById(ids.tag);
    const sub = document.getElementById(ids.sub);
    const overlay = document.getElementById(ids.overlay);
    const card = document.getElementById(ids.card);

    if (badge) badge.textContent = formatDurationBadge(p.duration || 6);
    if (sub && p.subtitle) sub.textContent = p.subtitle;

    if (tag) {
      const tagVal = String(p.tag || "").trim();
      if (tagVal) {
        tag.textContent = tagVal;
        tag.className =
          "text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-tight bg-amber-100 text-amber-800 border border-amber-200";
        tag.classList.remove("hidden");
      } else {
        tag.classList.add("hidden");
      }
    }

    const isLocked = Boolean(p.locked || !p.enabled);
    if (overlay) overlay.classList.toggle("hidden", !isLocked);
    if (card) {
      card.disabled = isLocked;
      card.classList.toggle("opacity-75", isLocked);
    }
  });
}

function renderSyncedUser(userOverride) {
  const fbUser = userOverride !== undefined ? userOverride : auth.currentUser;
  const email = fbUser?.email || localStorage.getItem("site_access_google_email") || "";
  const name =
    fbUser?.displayName ||
    localStorage.getItem("site_access_google_name") ||
    (email ? email.split("@")[0] : "");
  const photo = fbUser?.photoURL || localStorage.getItem("site_access_google_photo") || "";

  if (email && userBar) {
    userBar.classList.remove("hidden");
    userBar.classList.add("flex");
    if (userNameEl) userNameEl.textContent = name || "Google Account";
    if (userEmailEl) userEmailEl.textContent = email;
    if (userAvatarEl) {
      userAvatarEl.onerror = () => {
        userAvatarEl.onerror = null;
        userAvatarEl.src = DEFAULT_AVATAR_SVG;
      };
      userAvatarEl.src = photo || DEFAULT_AVATAR_SVG;
    }
    if (googleBtn) googleBtn.classList.add("hidden");
    if (googleDivider) googleDivider.classList.add("hidden");
  } else if (userBar) {
    userBar.classList.add("hidden");
    userBar.classList.remove("flex");
    const allowGoogle = !gatewayConfig || gatewayConfig.googleSignInEnabled !== false;
    if (googleBtn) googleBtn.classList.toggle("hidden", !allowGoogle);
    if (googleDivider) googleDivider.classList.toggle("hidden", !allowGoogle);
  }
}

async function syncUserAccount(user, announce) {
  if (!user || user.isAnonymous || !user.email) return;
  try {
    const data = await syncGoogleKeyWithServer(user);
    let syncedKey = data?.hasActiveKey && data?.key ? String(data.key).trim().toUpperCase() : "";

    if (!syncedKey) {
      try {
        const profile = await loadUserProfile(user);
        if (profile?.activeKey) {
          syncedKey = String(profile.activeKey).trim().toUpperCase();
        }
      } catch {}
    }

    if (syncedKey && keyInput && !keyInput.value.trim()) {
      keyInput.value = syncedKey;
      localStorage.setItem("site_access_key", syncedKey);
    }

    if (announce) {
      if (syncedKey) {
        showMessage(`Signed in as ${user.email}. Synced key ${syncedKey} loaded!`, false);
      } else {
        showMessage(`Signed in with Google as ${user.email}!`, false);
      }
    }
  } catch (err) {
    if (announce) {
      showMessage(err instanceof Error ? err.message : "Could not sync Google session.", true);
    }
  }
}

async function handleGoogleSignIn() {
  if (gatewayConfig && gatewayConfig.googleSignInEnabled === false) {
    showMessage("Google Sign-In is currently disabled by an administrator.", true);
    return;
  }

  clearMessage();
  if (googleBtn) googleBtn.disabled = true;
  if (googleBtnText) googleBtnText.textContent = "Signing in with Google...";

  try {
    const credential = await signInWithPopup(auth, googleProvider);
    const user = credential.user;
    if (user && user.email) {
      lastSyncedUid = user.uid;
      renderSyncedUser(user);
      await syncUserAccount(user, true);
    }
  } catch (err) {
    const code = err?.code || "";
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      showMessage("Google Sign-In was cancelled. Please try again.", true);
    } else if (code === "auth/popup-blocked") {
      showMessage("Sign-In popup was blocked by your browser. Please allow popups and retry.", true);
    } else if (code === "auth/unauthorized-domain") {
      showMessage(
        `Domain (${window.location.origin}) is not authorized in Firebase Console → Authentication → Settings → Authorized Domains.`,
        true
      );
    } else {
      showMessage(`Google Sign-In failed: ${err?.message || "Please try again."}`, true);
    }
  } finally {
    if (googleBtn) googleBtn.disabled = false;
    if (googleBtnText) googleBtnText.textContent = "Sign in with Google";
  }
}

async function handleGoogleSignOut() {
  try {
    await signOut(auth);
  } catch {}
  lastSyncedUid = "";
  localStorage.removeItem("site_access_google_email");
  localStorage.removeItem("site_access_google_name");
  localStorage.removeItem("site_access_google_photo");
  renderSyncedUser(null);
  showMessage("Signed out from Google.", false);
}

async function loadGatewayState() {
  try {
    const [statusRes, provRes, annRes] = await Promise.all([
      fetch("/api/gateway-status", { cache: "no-store" }),
      fetch("/api/provider-config", { cache: "no-store" }),
      fetch("/api/announcements/active?target=gateway", { cache: "no-store" }),
    ]);
    const st = await statusRes.json().catch(() => null);
    const pv = await provRes.json().catch(() => null);
    const an = await annRes.json().catch(() => null);

    if (st) {
      gatewayConfig = st;
      const tEl = document.getElementById("gateway-title");
      const sEl = document.getElementById("gateway-subtitle");
      const buyEl = document.getElementById("buy-key-card");
      const safeBuyUrl = sanitizeExternalUrl(st.buyKeyUrl);
      if (tEl && st.title) tEl.textContent = st.title;
      if (sEl && st.subtitle) sEl.textContent = st.subtitle;
      if (buyEl && safeBuyUrl) buyEl.href = safeBuyUrl;

      if (statusBanner && statusDot && statusText && statusBadge) {
        if (st.maintenanceMode) {
          statusBanner.className =
            "w-full mb-4 px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-xs font-semibold bg-amber-50 border-amber-200 text-amber-800 transition-all duration-300";
          statusDot.className = "w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse";
          statusText.textContent = "Maintenance Mode";
          statusBadge.textContent = "PAUSED";
          showMessage(st.maintenanceMessage || "Gateway is undergoing maintenance.", true);
        } else {
          statusBanner.className =
            "w-full mb-4 px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-xs font-semibold bg-emerald-50/70 border-emerald-200 text-emerald-800 transition-all duration-300";
          statusDot.className = "w-2.5 h-2.5 rounded-full bg-emerald-500";
          statusText.textContent = st.serverStatusText || "Server Online";
          statusBadge.textContent = "ONLINE";
        }
      }
    }

    if (pv) applyProviderConfig(pv);

    if (an && Array.isArray(an.announcements) && an.announcements.length > 0) {
      const slot = document.getElementById("gateway-announcement-slot");
      if (slot) {
        const first = an.announcements[0];
        const colors = {
          info: "bg-blue-50 border-blue-200 text-blue-900",
          success: "bg-emerald-50 border-emerald-200 text-emerald-900",
          warning: "bg-amber-50 border-amber-200 text-amber-900",
          urgent: "bg-red-50 border-red-200 text-red-900",
        };
        const cls = colors[first.type] || colors.info;
        slot.innerHTML = "";
        const box = document.createElement("div");
        box.className = `px-4 py-3 rounded-2xl border text-xs shadow-sm ${cls}`;
        const titleEl = document.createElement("div");
        titleEl.className = "font-bold mb-0.5";
        titleEl.textContent = first.title;
        const msgEl = document.createElement("div");
        msgEl.textContent = first.message;
        box.appendChild(titleEl);
        box.appendChild(msgEl);
        slot.appendChild(box);
        slot.classList.remove("hidden");
      }
    }
  } catch {
    if (statusText) statusText.textContent = "Server Ready";
  }
  renderSyncedUser();
}

function redirectToStore(key, expiresAt, tier) {
  const params = new URLSearchParams(window.location.search);
  const origin = params.get("origin") || params.get("redirect_to") || "/";
  let targetPath = "/";
  if (origin && origin.startsWith("/") && !origin.startsWith("//") && !origin.startsWith("/gateway")) {
    targetPath = origin;
  }
  const uid = getOrCreateUid();
  const sid = getOrCreateSessionId();
  const hash = `#access_key=${encodeURIComponent(key)}&expires=${encodeURIComponent(
    String(expiresAt ?? 0)
  )}&uid=${encodeURIComponent(uid)}&session_id=${encodeURIComponent(sid)}${
    tier ? `&tier=${encodeURIComponent(tier)}` : ""
  }`;
  window.location.href = targetPath + hash;
}

async function verifyAndEnter(rawKey) {
  const key = String(rawKey || "").trim().toUpperCase();
  if (!key) {
    showMessage("Please enter an access key.", true);
    return;
  }
  clearMessage();
  if (confirmBtn) confirmBtn.disabled = true;
  if (confirmSpinner) confirmSpinner.classList.remove("hidden");
  if (confirmText) confirmText.textContent = "Verifying...";

  try {
    const res = await fetch("/api/verify-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key,
        userId: getOrCreateUid(),
        sessionId: getOrCreateSessionId(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.valid) {
      const exp = Number(data.expiresAt ?? 0);
      const tier = String(data.tier || "basic").toLowerCase();
      localStorage.setItem("site_access_key", key);
      localStorage.setItem("site_access_key_expires", String(exp));
      localStorage.setItem("site_access_verified_at", String(Date.now()));
      localStorage.setItem("rbx_key_tier", tier);
      localStorage.setItem("rbx_user_role", tier);
      if (data.permissions) {
        localStorage.setItem("rbx_tier_permissions", JSON.stringify(data.permissions));
      }
      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        await syncGoogleKeyWithServer(auth.currentUser, key).catch(() => {});
      }
      showMessage("Key verified! Redirecting to RBX Store...", false);
      setLoading(true, "Entering RBX Store...");
      setTimeout(() => redirectToStore(key, exp, tier), 450);
    } else {
      showMessage(data.error || data.reason || "Invalid or expired key.", true);
    }
  } catch {
    showMessage("Could not connect to verification server.", true);
  } finally {
    if (confirmBtn) confirmBtn.disabled = false;
    if (confirmSpinner) confirmSpinner.classList.add("hidden");
    if (confirmText) confirmText.textContent = "Confirm Key";
  }
}

function clearCheckpointTimer() {
  if (checkpointTimerId) {
    clearInterval(checkpointTimerId);
    checkpointTimerId = null;
  }
}

function resetModalPanels() {
  clearCheckpointTimer();
  activeCheckpointProvider = null;
  if (providerGrid) providerGrid.classList.remove("hidden");
  if (providerProgress) {
    providerProgress.classList.add("hidden");
    providerProgress.classList.remove("flex");
  }
  if (checkpointPanel) {
    checkpointPanel.classList.add("hidden");
    checkpointPanel.classList.remove("flex");
  }
}

function openProviderModal() {
  if (!providerModal) return;
  resetModalPanels();
  providerModal.classList.remove("hidden");
  providerModal.classList.add("flex");
  document.body.style.overflow = "hidden";
}

function closeProviderModal() {
  if (!providerModal) return;
  resetModalPanels();
  providerModal.classList.add("hidden");
  providerModal.classList.remove("flex");
  document.body.style.overflow = "";
}

async function issueClaimRequest(providerId) {
  if (checkpointPanel) {
    checkpointPanel.classList.add("hidden");
    checkpointPanel.classList.remove("flex");
  }
  if (providerGrid) providerGrid.classList.add("hidden");
  if (providerProgress) {
    providerProgress.classList.remove("hidden");
    providerProgress.classList.add("flex");
  }
  const labelMap = { linkvertise: "Linkvertise", lootlabs: "LootLabs", mtc_ads: "MTC Ads" };
  if (providerProgressTitle) {
    providerProgressTitle.textContent = `Connecting to ${labelMap[providerId] || providerId}...`;
  }
  if (providerProgressDesc) providerProgressDesc.textContent = "Verifying checkpoint 1 of 2...";
  if (providerProgressBar) providerProgressBar.style.width = "35%";

  await new Promise((r) => setTimeout(r, 750));
  if (providerProgressDesc) providerProgressDesc.textContent = "Generating your unique access key...";
  if (providerProgressBar) providerProgressBar.style.width = "80%";
  await new Promise((r) => setTimeout(r, 550));

  try {
    const res = await fetch("/api/claim-provider-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: providerId,
        userId: getOrCreateUid(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success && data.key) {
      if (providerProgressBar) providerProgressBar.style.width = "100%";
      if (keyInput) keyInput.value = data.key;
      localStorage.setItem("site_access_key", data.key);
      localStorage.setItem("site_access_key_expires", String(data.expiresAt ?? 0));
      localStorage.setItem("rbx_key_tier", String(data.tier || "basic").toLowerCase());
      localStorage.setItem("rbx_user_role", String(data.tier || "basic").toLowerCase());
      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        void syncGoogleKeyWithServer(auth.currentUser, data.key).catch(() => {});
      }
      closeProviderModal();
      showMessage(
        `Key generated (${data.durationHours}h ${String(data.tier).toUpperCase()}): ${data.key}. Click Confirm Key to enter!`,
        false
      );
    } else {
      closeProviderModal();
      showMessage(data.error || "Could not generate key.", true);
    }
  } catch {
    closeProviderModal();
    showMessage("Network error while claiming key.", true);
  }
}

async function startProviderClaim(providerId) {
  const p = providerConfig?.providers?.[providerId];
  if (p && (p.locked || !p.enabled)) {
    showMessage("This provider is currently locked by the admin.", true);
    return;
  }

  const safeTarget = p ? sanitizeExternalUrl(p.targetUrl) : "";
  if (!safeTarget) {
    await issueClaimRequest(providerId);
    return;
  }

  clearCheckpointTimer();
  activeCheckpointProvider = providerId;
  const labelMap = { linkvertise: "Linkvertise", lootlabs: "LootLabs", mtc_ads: "MTC Ads" };
  const waitSec = Math.max(0, Number(p?.waitSeconds ?? 5));

  if (providerGrid) providerGrid.classList.add("hidden");
  if (providerProgress) {
    providerProgress.classList.add("hidden");
    providerProgress.classList.remove("flex");
  }
  if (checkpointPanel) {
    checkpointPanel.classList.remove("hidden");
    checkpointPanel.classList.add("flex");
  }
  if (checkpointTitle) checkpointTitle.textContent = `${labelMap[providerId] || providerId} Verification`;
  if (checkpointDesc) {
    checkpointDesc.textContent = `Open the ${labelMap[providerId] || providerId} link below and wait ${waitSec}s to unlock your free key.`;
  }
  if (openLinkBtn) openLinkBtn.href = safeTarget;
  if (openLinkText) openLinkText.textContent = `Continue to ${labelMap[providerId] || providerId}`;
  if (claimReadyBtn) claimReadyBtn.disabled = waitSec > 0;
  if (claimReadyText) {
    claimReadyText.textContent = waitSec > 0 ? "Open link above first" : "Verify & Generate Key";
  }
}

if (openLinkBtn) {
  openLinkBtn.addEventListener("click", () => {
    if (!activeCheckpointProvider) return;
    const p = providerConfig?.providers?.[activeCheckpointProvider];
    let remaining = Math.max(0, Number(p?.waitSeconds ?? 5));
    clearCheckpointTimer();

    if (remaining === 0) {
      if (claimReadyBtn) claimReadyBtn.disabled = false;
      if (claimReadyText) claimReadyText.textContent = "Verify & Generate Key";
      return;
    }

    if (claimReadyBtn) claimReadyBtn.disabled = true;
    if (claimReadyText) claimReadyText.textContent = `Verifying (${remaining}s)...`;
    checkpointTimerId = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearCheckpointTimer();
        if (claimReadyBtn) claimReadyBtn.disabled = false;
        if (claimReadyText) claimReadyText.textContent = "Verify & Generate Key";
      } else if (claimReadyText) {
        claimReadyText.textContent = `Verifying (${remaining}s)...`;
      }
    }, 1000);
  });
}

if (claimReadyBtn) {
  claimReadyBtn.addEventListener("click", () => {
    if (!activeCheckpointProvider || claimReadyBtn.disabled) return;
    issueClaimRequest(activeCheckpointProvider);
  });
}

if (checkpointBackBtn) {
  checkpointBackBtn.addEventListener("click", resetModalPanels);
}

if (confirmBtn) {
  confirmBtn.addEventListener("click", () => verifyAndEnter(keyInput ? keyInput.value : ""));
}
if (keyInput) {
  keyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      verifyAndEnter(keyInput.value);
    }
  });
}
if (getKeyBtn) getKeyBtn.addEventListener("click", openProviderModal);
if (closeProviderModalBtn) closeProviderModalBtn.addEventListener("click", closeProviderModal);
if (providerModal) {
  providerModal.addEventListener("click", (e) => {
    if (e.target === providerModal) closeProviderModal();
  });
}

document.getElementById("choose-linkvertise")?.addEventListener("click", () => startProviderClaim("linkvertise"));
document.getElementById("choose-lootlabs")?.addEventListener("click", () => startProviderClaim("lootlabs"));
document.getElementById("choose-mtc-ads")?.addEventListener("click", () => startProviderClaim("mtc_ads"));

if (googleBtn) {
  googleBtn.addEventListener("click", handleGoogleSignIn);
}
if (signOutBtn) {
  signOutBtn.addEventListener("click", handleGoogleSignOut);
}

onAuthStateChanged(auth, async (user) => {
  renderSyncedUser(user);
  if (user && !user.isAnonymous && user.uid !== lastSyncedUid) {
    lastSyncedUid = user.uid;
    await syncUserAccount(user, false);
  } else if (!user) {
    lastSyncedUid = "";
  }
});

// Check URL query parameters for block/expiry/ban reason
try {
  const params = new URLSearchParams(window.location.search);
  const reason = params.get("reason");
  const prefillKey = params.get("key");
  if (reason) showMessage(reason, true);
  if (prefillKey && keyInput) keyInput.value = prefillKey.toUpperCase();
  const savedKey = localStorage.getItem("site_access_key");
  if (!prefillKey && savedKey && keyInput) keyInput.value = savedKey;
} catch {}

loadGatewayState();
