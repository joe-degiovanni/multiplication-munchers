// Tiny synthesized sound effects (Web Audio, no audio files). Safe to call
// anywhere: if audio is unavailable or blocked, everything silently does nothing.
let ctx = null;

function audio() {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  } catch {
    return null;
  }
  return ctx;
}

function blip(ac, { type = 'sine', from, to, start = 0, length = 0.12, volume = 0.18 }) {
  const t = ac.currentTime + start;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

function play(fn) {
  const ac = audio();
  if (!ac) return;
  try {
    if (ac.state === 'suspended') ac.resume();
    fn(ac);
  } catch {
    // never let sound break the game
  }
}

// Happy "nom nom" chomps followed by a little rising chirp.
export function playMunch() {
  play((ac) => {
    blip(ac, { type: 'square', from: 320, to: 120, start: 0, length: 0.09, volume: 0.12 });
    blip(ac, { type: 'square', from: 320, to: 120, start: 0.11, length: 0.09, volume: 0.12 });
    blip(ac, { type: 'triangle', from: 520, to: 880, start: 0.22, length: 0.14, volume: 0.16 });
  });
}

// Gentle, not scary: a soft low "boop" that slides down.
export function playOops() {
  play((ac) => {
    blip(ac, { type: 'square', from: 320, to: 120, start: 0, length: 0.09, volume: 0.1 });
    blip(ac, { type: 'triangle', from: 300, to: 140, start: 0.1, length: 0.25, volume: 0.16 });
  });
}
