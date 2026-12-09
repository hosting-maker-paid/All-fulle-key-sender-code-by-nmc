(function () {
  "use strict";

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

  function redirectToGateway(reason, preservedKey) {
    const origin = window.location.pathname + window.location.search;
    const qs = new URLSearchParams();
    if (origin && origin !== "/gateway") qs.set("origin", origin);
    if (reason) qs.set("reason", reason);
    if (preservedKey) qs.set("key", preservedKey);
    window.location.replace("/gateway" + (qs.toString() ? "?" + qs.toString() : ""));
  }

  function clearSavedKey() {
    localStorage.removeItem("site_access_key");
    localStorage.removeItem("site_access_key_expires");
    localStorage.removeItem("site_access_verified_at");
    localStorage.removeItem("rbx_key_tier");
    localStorage.removeItem("rbx_user_role");
    localStorage.removeItem("rbx_tier_permissions");
  }

  function isPermanentInvalidCode(code) {
    return code === "KEY_REVOKED" || code === "KEY_NOT_FOUND";
  }

  async function logoutUserKey() {
    const key = localStorage.getItem("site_access_key") || "";
    const sid = localStorage.getItem("site_access_session_id") || "";
    clearSavedKey();
    try {
      await fetch("/api/logout-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, sessionId: sid }),
      });
    } catch {}
    redirectToGateway("You have logged out of your access session.");
  }

  window.logoutUserKey = logoutUserKey;
  window.authGuardLogout = logoutUserKey;

  async function runGateVerification() {
    // 1. Parse incoming hash/query key from Gateway redirect
    let incomingKey = "";
    try {
      const combined = `${window.location.hash || ""}&${window.location.search || ""}`;
      const mKey = combined.match(/access_key=([^&]+)/i);
      const mExp = combined.match(/expires=([^&]+)/i);
      const mTier = combined.match(/tier=([^&]+)/i);
      const mUid = combined.match(/uid=([^&]+)/i);
      const mSid = combined.match(/session_id=([^&]+)/i);
      if (mKey) {
        incomingKey = decodeURIComponent(mKey[1]).trim().toUpperCase();
        localStorage.setItem("site_access_key", incomingKey);
        if (mExp) localStorage.setItem("site_access_key_expires", decodeURIComponent(mExp[1]));
        if (mTier) {
          const t = decodeURIComponent(mTier[1]).trim().toLowerCase();
          localStorage.setItem("rbx_key_tier", t);
          localStorage.setItem("rbx_user_role", t);
        }
        if (mUid) localStorage.setItem("site_access_uid", decodeURIComponent(mUid[1]).trim());
        if (mSid) localStorage.setItem("site_access_session_id", decodeURIComponent(mSid[1]).trim());
        // Clean hash from URL bar cleanly
        if (window.location.hash && window.location.hash.includes("access_key=")) {
          window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        }
      }
    } catch {}

    // 2. Check gateway status & whether key gate is enabled
    try {
      const stRes = await fetch("/api/gateway-status", { cache: "no-store" });
      const st = await stRes.json().catch(() => null);
      if (st && st.requireKeyForStore === false && !st.maintenanceMode) {
        document.documentElement.classList.add("access-granted");
        return;
      }
      if (st && typeof st.defaultRobuxBalance === "number" && localStorage.getItem("rbx_shop_balance") === null) {
        localStorage.setItem("rbx_shop_balance", String(st.defaultRobuxBalance));
      }
    } catch {}

    const activeKey = (incomingKey || localStorage.getItem("site_access_key") || "").trim().toUpperCase();
    if (!activeKey) {
      redirectToGateway();
      return;
    }

    // 3. Verify key against backend
    try {
      const res = await fetch("/api/verify-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: activeKey,
          userId: getOrCreateUid(),
          sessionId: getOrCreateSessionId(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.valid) {
        const tier = String(data.tier || "basic").toLowerCase();
        const exp = Number(data.expiresAt ?? 0);
        localStorage.setItem("site_access_key", activeKey);
        localStorage.setItem("site_access_key_expires", String(exp));
        localStorage.setItem("site_access_verified_at", String(Date.now()));
        localStorage.setItem("rbx_key_tier", tier);
        localStorage.setItem("rbx_user_role", tier);
        if (data.permissions) {
          localStorage.setItem("rbx_tier_permissions", JSON.stringify(data.permissions));
          window.__RBX_TIER_PERMISSIONS__ = data.permissions;
          window.__TRANSECTION_DEMO_EXEMPT__ = Boolean(data.permissions.watermarkExempt);
          localStorage.setItem("rbx_transection_demo_exempt", data.permissions.watermarkExempt ? "true" : "false");
        }
        document.documentElement.classList.add("access-granted");
        window.dispatchEvent(new CustomEvent("site:access-granted"));
        window.dispatchEvent(new CustomEvent("transection-demo-changed", { detail: { role: tier, exempt: Boolean(data.permissions?.watermarkExempt) } }));
      } else if (res.status >= 500 && res.status !== 503) {
        // Transient server error/restart: keep key and allow cached session if still unexpired
        const expRaw = localStorage.getItem("site_access_key_expires");
        const exp = expRaw !== null ? Number(expRaw) : 0;
        if (expRaw !== null && (exp === 0 || exp > Date.now())) {
          document.documentElement.classList.add("access-granted");
        } else {
          redirectToGateway("Server is reconnecting. Please confirm your key again.", activeKey);
        }
      } else {
        if (isPermanentInvalidCode(data.code)) {
          clearSavedKey();
        }
        redirectToGateway(data.error || data.reason || "Access key expired or invalid.", isPermanentInvalidCode(data.code) ? "" : activeKey);
      }
    } catch {
      // Allow offline resilience only if key already cached and unexpired (never delete key on network blip)
      const expRaw = localStorage.getItem("site_access_key_expires");
      const exp = expRaw !== null ? Number(expRaw) : 0;
      if (expRaw !== null && (exp === 0 || exp > Date.now())) {
        document.documentElement.classList.add("access-granted");
      } else {
        redirectToGateway("Could not verify access key.", activeKey);
      }
    }
  }

  // Periodic heartbeat to enforce live bans/revocations & update active sessions
  setInterval(async () => {
    const key = (localStorage.getItem("site_access_key") || "").trim().toUpperCase();
    if (!key) return;
    try {
      const res = await fetch("/api/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key,
          userId: getOrCreateUid(),
          sessionId: getOrCreateSessionId(),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        const data = await res.json().catch(() => ({}));
        const permanent = isPermanentInvalidCode(data.code);
        if (permanent) {
          clearSavedKey();
        }
        redirectToGateway(data.reason || "Your access key session has ended.", permanent ? "" : key);
      }
    } catch {}
  }, 25000);

  runGateVerification();
})();
