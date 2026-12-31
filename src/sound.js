let ctx = null;
let muted = false;

/** ブラウザの制限により、クリックなどの操作の中で呼ぶ必要がある */
export function unlockSound() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx ??= new AC();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

export function setMuted(value) { muted = value; }

function tone(freq, length, { type = 'triangle', gain = 0.16, to = freq, delay = 0 } = {}) {
  if (!ctx || muted || ctx.state !== 'running') return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  vol.gain.setValueAtTime(gain, t);
  vol.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(vol).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length);
}

const melody = (notes, gap) => notes.forEach((f, i) => tone(f, 0.22, { delay: i * gap }));

export function playSound(e) {
  switch (e.type) {
    case 'wall': return tone(190, 0.06, { gain: 0.07 });
    case 'paddle': return tone(260, 0.12, { to: 420, gain: 0.22 });
    case 'crack': return tone(900, 0.07, { type: 'square', gain: 0.05 });
    // 連続で壊すほど音が高くなる
    case 'break': return tone(440 * 2 ** (Math.min(e.combo - 1, 14) / 12), 0.16, { gain: 0.2 });
    case 'item': return melody([660, 880, 1100], 0.06);
    case 'miss': return tone(300, 0.45, { to: 80, gain: 0.22 });
    case 'clear': return melody([523, 659, 784, 1047], 0.1);
    case 'over': return melody([392, 330, 262, 196], 0.16);
  }
}
