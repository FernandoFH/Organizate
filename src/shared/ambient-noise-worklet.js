/**
 * AudioWorkletProcessor for continuous, infinite, zero-loop procedural noise.
 * Generates decorrelated multi-channel white, pink (Paul Kellet), and brown noise
 * sample-by-sample on the audio rendering thread so soundscapes never repeat or cut.
 */

class AmbientNoiseProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.noiseType = opts.type || "pink";
    this.baseSeed = (opts.seed >>> 0) || 0x13579bdf;
    this.alive = true;
    this.channels = [];

    this._ensureChannels(2);

    this.port.onmessage = (event) => {
      if (event.data === "stop") {
        this.alive = false;
      }
    };
  }

  _ensureChannels(count) {
    while (this.channels.length < count) {
      const idx = this.channels.length;
      // Distinct non-zero 32-bit xorshift seed per channel
      let seed = (this.baseSeed ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0;
      if (seed === 0) seed = (0x6d2b79f5 + idx * 17) >>> 0;

      const state = {
        seed,
        b0: 0,
        b1: 0,
        b2: 0,
        b3: 0,
        b4: 0,
        b5: 0,
        b6: 0,
        last: 0,
      };

      // Warm up IIR filter state so sample 0 is already in steady state
      if (this.noiseType !== "white") {
        for (let i = 0; i < 4096; i++) {
          this._nextSample(state);
        }
      }

      this.channels.push(state);
    }
  }

  _nextWhite(state) {
    let x = state.seed | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state.seed = x >>> 0;
    return (x >>> 0) / 2147483648 - 1;
  }

  _nextSample(state) {
    const white = this._nextWhite(state);

    if (this.noiseType === "white") {
      return white;
    }

    if (this.noiseType === "pink") {
      // Paul Kellet's refined pink noise filter
      state.b0 = 0.99886 * state.b0 + white * 0.0555179;
      state.b1 = 0.99332 * state.b1 + white * 0.0750759;
      state.b2 = 0.96900 * state.b2 + white * 0.1538520;
      state.b3 = 0.86650 * state.b3 + white * 0.3104856;
      state.b4 = 0.55000 * state.b4 + white * 0.5329522;
      state.b5 = -0.7616 * state.b5 - white * 0.0168980;
      const out =
        (state.b0 +
          state.b1 +
          state.b2 +
          state.b3 +
          state.b4 +
          state.b5 +
          state.b6 +
          white * 0.5362) *
        0.06;
      state.b6 = white * 0.115926;
      return out;
    }

    // Brown noise (leaky integrator)
    state.last = (state.last + 0.022 * white) / 1.022;
    const out = state.last * 3.1;
    if (out > 1) return 1;
    if (out < -1) return -1;
    return out;
  }

  process(_inputs, outputs) {
    if (!this.alive) return false;
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    if (this.channels.length < output.length) {
      this._ensureChannels(output.length);
    }

    const type = this.noiseType;
    for (let ch = 0; ch < output.length; ch++) {
      const buf = output[ch];
      const state = this.channels[ch];
      const len = buf.length;

      if (type === "white") {
        let x = state.seed | 0;
        for (let i = 0; i < len; i++) {
          x ^= x << 13;
          x ^= x >>> 17;
          x ^= x << 5;
          buf[i] = (x >>> 0) / 2147483648 - 1;
        }
        state.seed = x >>> 0;
      } else if (type === "pink") {
        let x = state.seed | 0;
        let { b0, b1, b2, b3, b4, b5, b6 } = state;
        for (let i = 0; i < len; i++) {
          x ^= x << 13;
          x ^= x >>> 17;
          x ^= x << 5;
          const white = (x >>> 0) / 2147483648 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          buf[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
          b6 = white * 0.115926;
        }
        state.seed = x >>> 0;
        state.b0 = b0;
        state.b1 = b1;
        state.b2 = b2;
        state.b3 = b3;
        state.b4 = b4;
        state.b5 = b5;
        state.b6 = b6;
      } else {
        let x = state.seed | 0;
        let last = state.last;
        for (let i = 0; i < len; i++) {
          x ^= x << 13;
          x ^= x >>> 17;
          x ^= x << 5;
          const white = (x >>> 0) / 2147483648 - 1;
          last = (last + 0.022 * white) / 1.022;
          const sample = last * 3.1;
          buf[i] = sample > 1 ? 1 : sample < -1 ? -1 : sample;
        }
        state.seed = x >>> 0;
        state.last = last;
      }
    }

    return true;
  }
}

registerProcessor("ambient-noise-processor", AmbientNoiseProcessor);
