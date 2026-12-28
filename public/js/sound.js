// The passbook printer and the rubber stamp, made in the browser.
let context;
let muted = localStorage.getItem("muted") === "yes";

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  localStorage.setItem("muted", value ? "yes" : "no");
}

// Phones allow sound only after a tap, so this runs on the first one.
export function wake() {
  context ??= new (window.AudioContext ?? window.webkitAudioContext)();
  if (context.state === "suspended") context.resume();
}

function noise(seconds) {
  const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return new AudioBufferSourceNode(context, { buffer });
}

function envelope(at, points) {
  const gain = new GainNode(context, { gain: 0 });
  for (const [offset, level] of points) gain.gain.linearRampToValueAtTime(level, at + offset);
  gain.connect(context.destination);
  return gain;
}

export function printing(ms = 420) {
  if (muted || !context) return;
  const now = context.currentTime;
  for (let i = 0; i < ms / 38; i++) {
    const at = now + (i * 38) / 1000;
    const source = noise(0.012);
    source
      .connect(new BiquadFilterNode(context, { type: "bandpass", frequency: 2600, Q: 1.4 }))
      .connect(envelope(at, [[0, 0], [0.002, 0.05], [0.011, 0]]));
    source.start(at);
  }
}

export function thud() {
  if (muted || !context) return;
  const now = context.currentTime;
  const body = new OscillatorNode(context, { type: "sine", frequency: 150 });
  body.frequency.exponentialRampToValueAtTime(46, now + 0.14);
  body.connect(envelope(now, [[0, 0], [0.004, 0.75], [0.17, 0]]));
  body.start(now);
  body.stop(now + 0.2);
  const slap = noise(0.05);
  slap
    .connect(new BiquadFilterNode(context, { type: "lowpass", frequency: 900 }))
    .connect(envelope(now, [[0, 0], [0.002, 0.35], [0.045, 0]]));
  slap.start(now);
}
