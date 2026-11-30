let ringTimer: number | null = null;

function playTone(freq: number, durationMs: number, type: OscillatorType = "sine", gainVal = 0.18) {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = gainVal;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      try { osc.stop(); ctx.close(); } catch {}
    }, durationMs);
  } catch {}
}

export function playMessageBell(): void {
  playTone(880, 120, "sine", 0.16);
  setTimeout(() => playTone(1174.66, 180, "sine", 0.16), 130);
  try { navigator.vibrate?.(60); } catch {}
}

export function startRingBell(): void {
  stopRingBell();
  const ringOnce = () => {
    playTone(659.25, 220, "triangle", 0.22);
    setTimeout(() => playTone(523.25, 280, "triangle", 0.22), 250);
    try { navigator.vibrate?.([250, 150, 250]); } catch {}
  };
  ringOnce();
  ringTimer = window.setInterval(ringOnce, 2200);
}

export function stopRingBell(): void {
  if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
}
