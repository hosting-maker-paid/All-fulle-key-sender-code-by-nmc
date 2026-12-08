// Local Firebase compatibility shim for offline/self-hosted store execution
const LOCAL_USER = {
  uid: "local-store-user",
  isAnonymous: false,
  email: "player@roblox.local",
  displayName: "Store Member",
  photoURL: "",
  providerData: [{ providerId: "google.com", email: "player@roblox.local", displayName: "Store Member", photoURL: "" }],
  async getIdToken() {
    return "local-token";
  }
};

export const auth = {
  currentUser: LOCAL_USER
};

export const rtdb = null;
export const googleProvider = {};

export function ref() {
  return {};
}

export async function set() {
  return true;
}

export function onValue(_ref, cb) {
  try {
    if (typeof cb === "function") cb({ val: () => null });
  } catch {}
  return () => {};
}

export async function signInWithPopup() {
  return { user: LOCAL_USER };
}

export async function signOut() {
  return true;
}

export function onAuthStateChanged(_auth, cb) {
  if (typeof cb === "function") {
    setTimeout(() => cb(LOCAL_USER), 0);
  }
  return () => {};
}

export async function getApiKeyBackendUrl() {
  return "";
}
