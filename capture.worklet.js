/* Runs on the audio thread, so a busy page cannot drop or damage the recording.
   Sends blocks of 1024 samples per channel, each stamped with its exact sample position. */
registerProcessor('capture', class extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.at = 0; this.make(); }
  make() { this.a = new Float32Array(1024); this.b = new Float32Array(1024); }
  process(inputs) {
    const i = inputs[0], l = i[0], r = i[1] || i[0]; if (!this.n) this.at = currentFrame;
    if (l) { this.a.set(l, this.n); this.b.set(r, this.n); } this.n += 128;
    if (this.n >= 1024) { this.port.postMessage([this.at, this.a, this.b], [this.a.buffer, this.b.buffer]); this.make(); this.n = 0; }
    return true;
  }
});
