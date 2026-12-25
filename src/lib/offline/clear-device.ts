import { clearOfflineData } from "./sync-store";

/** Signing out: nothing of this account stays on the device, neither the saved Today data nor the offline page cache (it holds rendered pages). */
export async function leaveDevice() {
  clearOfflineData();
  try {
    // `caches` is missing on plain http.
    const keys = (await window.caches?.keys()) ?? [];
    await Promise.all(keys.filter((k) => k.startsWith("kanbai-")).map((k) => caches.delete(k)));
  } catch {}
  // A full load, so nothing stays in memory either (an unsent comment, say).
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/login");
}
