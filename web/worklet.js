// Plays what the emulation worker sends, at 48 kHz stereo, and reports how full it is.
const CAP = 24000; // frames, half a second
class Feed extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = new Float32Array(CAP * 2);
    this.read = 0; this.fill = 0; this.received = 0; this.frac = 0;
    this.playing = false; this.underruns = 0; this.calls = 0; this.link = null;
    this.port.onmessage = e => {
      if (this.link) this.link.close();
      this.link = e.data.link || null;
      this.clear(); this.received = 0; this.underruns = 0;
      if (this.link) this.link.onmessage = m => this.take(m.data);
    };
  }
  clear() { this.read = 0; this.fill = 0; this.playing = false; this.frac = 0; }
  take(d) {
    if (d.clear) { this.clear(); return; }
    const s = d.samples, n = s.length >> 1;
    this.received += n;
    for (let i = 0; i < n; i++) {
      if (this.fill === CAP) { this.read = (this.read + 1) % CAP; this.fill--; }
      const at = (this.read + this.fill) % CAP;
      this.ring[at * 2] = s[i * 2]; this.ring[at * 2 + 1] = s[i * 2 + 1];
      this.fill++;
    }
  }
  process(_, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0];
    const step = 48000 / sampleRate;
    if (!this.playing && this.fill >= 2000) this.playing = true;
    if (this.playing) {
      for (let i = 0; i < L.length; i++) {
        if (this.fill < 2) { this.playing = false; this.underruns++; break; }
        const a = this.read, b = (a + 1) % CAP, t = this.frac;
        L[i] = this.ring[a * 2] * (1 - t) + this.ring[b * 2] * t;
        R[i] = this.ring[a * 2 + 1] * (1 - t) + this.ring[b * 2 + 1] * t;
        this.frac += step;
        while (this.frac >= 1 && this.fill > 0) { this.frac -= 1; this.read = (this.read + 1) % CAP; this.fill--; }
      }
    }
    if (this.link && ++this.calls % 4 === 0) {
      this.link.postMessage({ fill: this.fill, received: this.received, underruns: this.underruns });
    }
    return true;
  }
}
registerProcessor("feed", Feed);
