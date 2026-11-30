import { isGroupId, sameUid } from "../model";

export function canonicalThreadKey(chats: Record<string, unknown>, tag: string): string {
  if (chats[tag] || isGroupId(tag)) return tag;
  return Object.keys(chats).find((k) => !isGroupId(k) && sameUid(k, tag)) || tag;
}

export function statusRank(st?: string): number {
  if (st === "read") return 3;
  if (st === "delivered") return 2;
  if (st === "sent") return 1;
  return 0;
}
