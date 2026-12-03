import { sameUid, uidOf } from "../model";

export function isPeerFresh(lastSeen: number, ttlMs = 45000): boolean {
  return Boolean(lastSeen) && Date.now() - lastSeen <= ttlMs;
}

export function prunePeerCache(maxEntries = 200): void {
  try {
    const raw = JSON.parse(localStorage.getItem("meshnet_peer_cache") || "{}");
    const keys = Object.keys(raw);
    if (keys.length <= maxEntries) return;
    const trimmed: Record<string, unknown> = {};
    for (const k of keys.slice(-maxEntries)) trimmed[k] = raw[k];
    localStorage.setItem("meshnet_peer_cache", JSON.stringify(trimmed));
  } catch {}
}

export function findCachedPeer(tag: string): { name?: string; avatarUrl?: string; globalId?: string } | null {
  try {
    const raw = JSON.parse(localStorage.getItem("meshnet_peer_cache") || "{}");
    const hit = Object.entries(raw).find(([k, v]) => sameUid(k, tag) || sameUid((v as any)?.globalId || "", tag));
    return (hit?.[1] as any) || null;
  } catch {
    return null;
  }
}
