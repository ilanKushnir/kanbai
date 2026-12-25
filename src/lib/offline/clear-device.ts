import { clearOfflineData } from "./sync-store";

/** Signing out: nothing of this account stays on the device, neither the saved Today data nor the offline page cache (it holds rendered pages). */
export async function clearDevice() {
  clearOfflineData();
  try {
    // `caches` is missing on plain http.
    const keys = (await window.caches?.keys()) ?? [];
    await Promise.all(keys.filter((k) => k.startsWith("kanbai-")).map((k) => caches.delete(k)));
  } catch {}
}
