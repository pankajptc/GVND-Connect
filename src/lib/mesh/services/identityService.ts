export function deriveDeterministicUid(handle: string, secret: string, salt = ""): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  const seed = handle + "::gvnd::" + secret + (salt ? "::" + salt : "");
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return ((h1 ^ h2) >>> 0).toString(16).padStart(8, "0").slice(0, 8);
}

export function buildGlobalId(handle: string, hub: string, uid: string): string {
  return `@${handle}@${hub || "mrt"}#${uid}`;
}
