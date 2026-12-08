// Local membership shim (all store features unlocked)
export function membershipAllowed() {
  try {
    const perms = window.__RBX_TIER_PERMISSIONS__ || JSON.parse(localStorage.getItem("rbx_tier_permissions") || "null");
    if (perms && typeof perms.autoGift === "boolean") return perms.autoGift;
  } catch {}
  return true;
}

export function membershipAccountEmail() {
  return localStorage.getItem("site_access_google_email") || "player@roblox.local";
}

export function clearMembership() {}

export async function refreshMembership() {
  document.documentElement.classList.remove("ads-pending");
  document.documentElement.classList.add("ads-disabled");
  window.__ADS_ALLOWED__ = false;
  window.dispatchEvent(new CustomEvent("membership-unlocked"));
  return { allowed: true };
}

document.documentElement.classList.remove("ads-pending");
document.documentElement.classList.add("ads-disabled");
window.__ADS_ALLOWED__ = false;
