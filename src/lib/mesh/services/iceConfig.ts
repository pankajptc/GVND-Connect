export function getUnifiedIceServers(): RTCIceServer[] {
  const base: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ];
  try {
    const customTurn = JSON.parse(localStorage.getItem("gvnd_turn_config") || "null");
    if (customTurn?.urls) base.push(customTurn);
  } catch {}
  return base;
}
