import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const OperationType = Object.freeze({
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
});

async function loadFirebaseAppletConfig() {
  if (typeof window !== "undefined" && window.__FIREBASE_CONFIG__) {
    return window.__FIREBASE_CONFIG__;
  }
  const response = await fetch("/firebase-applet-config.json", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to load Firebase config (${response.status})`);
  }
  return await response.json();
}

const firebaseConfig = await loadFirebaseAppletConfig();
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

// Real-time DB shims kept for legacy store/announcement modules (backend uses Express + Firestore)
export const rtdb = null;
export function ref() {
  return {};
}
export async function set() {
  return true;
}
export function onValue() {
  return () => {};
}
export async function getApiKeyBackendUrl() {
  return "";
}

export function handleFirestoreError(error, operationType, path) {
  const user = auth.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo: (user?.providerData || []).map((provider) => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL,
      })),
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

if (typeof window !== "undefined" && !window.__MTC_FB_CONNECTION_TESTED__) {
  window.__MTC_FB_CONNECTION_TESTED__ = true;
  void testConnection();
}

export async function loadUserProfile(user) {
  if (!user || !user.uid || user.isAnonymous) return null;
  const path = `users/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function syncUserProfile(user, activeKeyOverride) {
  if (!user || !user.uid || user.isAnonymous || !user.email) return null;
  const path = `users/${user.uid}`;
  const userRef = doc(db, "users", user.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }

  const existingData = existingSnap.exists() ? existingSnap.data() : null;
  const rawKey =
    typeof activeKeyOverride === "string"
      ? activeKeyOverride
      : localStorage.getItem("site_access_key") || existingData?.activeKey || "";
  const activeKey = String(rawKey || "").trim().toUpperCase().slice(0, 64);

  const email = String(user.email || "").trim().slice(0, 200);
  const displayName = String(user.displayName || email.split("@")[0] || "Google User").trim().slice(0, 120);
  const photoURL = String(user.photoURL || "").trim().slice(0, 500);

  if (!existingSnap.exists()) {
    const payload = {
      uid: String(user.uid).slice(0, 128),
      email,
      displayName,
      photoURL,
      activeKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(userRef, payload);
      return payload;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
      return null;
    }
  } else {
    const patch = {
      email,
      displayName,
      photoURL,
      activeKey,
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(userRef, patch);
      return { ...existingData, ...patch };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
      return null;
    }
  }
}

export async function syncGoogleKeyWithServer(user, extraKey) {
  if (!user || user.isAnonymous) return null;
  const idToken = await user.getIdToken();
  const keyToSync = String(extraKey || localStorage.getItem("site_access_key") || "")
    .trim()
    .toUpperCase();

  const res = await fetch("/api/sync-google-key", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      key: keyToSync || undefined,
      sessionId: localStorage.getItem("site_access_session_id") || "",
      displayName: user.displayName || "",
      photoURL: user.photoURL || "",
      idToken,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Could not sync Google account with server.");
  }

  if (data.hasActiveKey && data.key) {
    localStorage.setItem("site_access_key", data.key);
    localStorage.setItem("site_access_key_expires", String(data.expiresAt ?? 0));
    if (data.tier) {
      const t = String(data.tier).toLowerCase();
      localStorage.setItem("rbx_key_tier", t);
      localStorage.setItem("rbx_user_role", t);
    }
    if (data.permissions) {
      localStorage.setItem("rbx_tier_permissions", JSON.stringify(data.permissions));
    }
  }

  try {
    await syncUserProfile(user, data.hasActiveKey && data.key ? data.key : keyToSync);
  } catch {
    // Firestore error already logged by handleFirestoreError
  }

  return data;
}

if (typeof window !== "undefined") {
  window.__RBLX_AUTH = auth;
  window.__MTC_FIREBASE = {
    auth,
    db,
    googleProvider,
    signInWithPopup,
    signOut,
    onAuthStateChanged,
    syncUserProfile,
    loadUserProfile,
    syncGoogleKeyWithServer,
  };

  if (!window.__MTC_AUTH_BRIDGE_REGISTERED__) {
    window.__MTC_AUTH_BRIDGE_REGISTERED__ = true;
    onAuthStateChanged(auth, (user) => {
      if (user && !user.isAnonymous && user.email) {
        const email = user.email;
        const name = user.displayName || email.split("@")[0] || "Google User";
        const photo = user.photoURL || "";
        localStorage.setItem("site_access_google_email", email);
        localStorage.setItem("site_access_google_name", name);
        if (photo) {
          localStorage.setItem("site_access_google_photo", photo);
        } else {
          localStorage.removeItem("site_access_google_photo");
        }
      } else {
        localStorage.removeItem("site_access_google_email");
        localStorage.removeItem("site_access_google_name");
        localStorage.removeItem("site_access_google_photo");
      }
      window.dispatchEvent(new CustomEvent("mtc-auth-changed", { detail: { user: user || null } }));
    });
  }
}

export { signInWithPopup, signOut, onAuthStateChanged };
