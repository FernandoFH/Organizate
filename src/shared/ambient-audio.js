/**
 * Procedural Ambient Focus Sound Engine (100% local Web Audio API, zero external assets).
 * Uses a real-time AudioWorkletProcessor for truly infinite, non-repeating stereo noise
 * (zero loops, zero cuts), with a seamless equal-power crossfaded long-buffer fallback.
 *
 * Soundscapes:
 *  - static  : Warm analog white/pink static
 *  - rain    : Layered steady rainfall with soft shower swell & micro-droplets
 *  - ocean   : Organic rolling waves with dual-LFO swell & foam shimmer
 *  - library : Cozy quiet room tone with ultra-subtle organic study ambience
 *  - brown   : Deep low-frequency brown noise for deep focus
 */

export const SOUNDSCAPES = [
  { id: "static", label: "Estática", hint: "Ruido blanco cálido", icon: "waveform" },
  { id: "rain", label: "Lluvia", hint: "Lluvia constante y suave", icon: "rain" },
  { id: "ocean", label: "Mar", hint: "Olas lentas y espuma", icon: "waves" },
  { id: "library", label: "Biblioteca", hint: "Sala cálida en silencio", icon: "book" },
  { id: "brown", label: "Marrón", hint: "Grave profundo para foco", icon: "volume" },
];

// Coprime fallback loop durations (seconds) so layered soundscapes never align in phase
const FALLBACK_LOOP_DURATIONS = {
  white: 23,
  pink: 29,
  brown: 31,
};

function smoothRampTo(param, target, timeConstant, now) {
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
  param.setTargetAtTime(target, now, timeConstant);
}

class AmbientAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.loopBuffers = {};
    this.impulseBuffers = {};
    this.channels = new Map(); // id -> { gain, stop() }
    this.isPlaying = false;
    this.volume = 0.45;
    this.activeIds = new Set(["rain"]);
    this._workletState = "idle"; // "idle" | "loading" | "ready" | "fallback"
    this._workletPromise = null;
    this._syncToken = 0;
    this._seedCounter = 1;
    this._lastMasterTarget = null;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;
      this.masterGain.connect(this.ctx.destination);
      this._lastMasterTarget = 0.0001;
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _ensureWorklet(ctx) {
    if (this._workletState === "ready") return Promise.resolve(true);
    if (this._workletState === "fallback") return Promise.resolve(false);
    if (this._workletPromise) return this._workletPromise;

    if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") {
      this._workletState = "fallback";
      return Promise.resolve(false);
    }

    this._workletState = "loading";
    let workletUrl;
    try {
      workletUrl = new URL("./ambient-noise-worklet.js", import.meta.url).href;
    } catch {
      this._workletState = "fallback";
      return Promise.resolve(false);
    }

    this._workletPromise = ctx.audioWorklet
      .addModule(workletUrl)
      .then(() => {
        this._workletState = "ready";
        return true;
      })
      .catch(() => {
        this._workletState = "fallback";
        return false;
      });

    return this._workletPromise;
  }

  _nextSeed() {
    this._seedCounter = (this._seedCounter + 1) >>> 0;
    const raw =
      ((Math.random() * 0xffffffff) >>> 0) ^
      Math.imul(this._seedCounter, 0x9e3779b1) ^
      (Date.now() & 0xffffffff);
    return (raw >>> 0) || 0x13579bdf;
  }

  /**
   * Fills a Float32Array with steady-state procedural noise (pre-warmed so index 0
   * has no filter cold-start dip or transient).
   */
  _fillNoiseArray(target, type, warmupSamples) {
    const length = target.length;
    if (type === "white") {
      for (let i = 0; i < length; i++) {
        target[i] = Math.random() * 2 - 1;
      }
      return;
    }

    if (type === "pink") {
      // Paul Kellet's refined pink noise filter
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      const total = warmupSamples + length;
      for (let i = 0; i < total; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
        b6 = white * 0.115926;
        if (i >= warmupSamples) {
          target[i - warmupSamples] = sample;
        }
      }
      return;
    }

    // Brown noise (leaky integrator)
    let last = 0;
    const total = warmupSamples + length;
    for (let i = 0; i < total; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.022 * white) / 1.022;
      if (i >= warmupSamples) {
        const sample = last * 3.1;
        target[i - warmupSamples] = sample > 1 ? 1 : sample < -1 ? -1 : sample;
      }
    }
  }

  /**
   * Seamless equal-power loopable stereo noise buffer (fallback when AudioWorklet is unavailable).
   * Generates an extra tail past `length` and blends that continuation into the head using an
   * equal-power cos/sin curve so:
   *  - out[length - 1] transitions directly into out[0] (= raw[length]), zero discontinuity
   *  - total signal energy stays constant (cos^2 + sin^2 = 1), zero volume dip
   *  - no segment is ever played twice back-to-back
   */
  _getLoopBuffer(type) {
    if (this.loopBuffers[type]) return this.loopBuffers[type];
    const ctx = this.ctx;
    const duration = FALLBACK_LOOP_DURATIONS[type] || 29;
    const length = Math.floor(ctx.sampleRate * duration);
    const fadeSamples = Math.min(Math.floor(ctx.sampleRate * 1.5), Math.floor(length / 4));
    const warmupSamples = type === "white" ? 0 : Math.floor(ctx.sampleRate * 1.0);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    const raw = new Float32Array(length + fadeSamples);

    for (let ch = 0; ch < 2; ch++) {
      this._fillNoiseArray(raw, type, warmupSamples);
      const out = buffer.getChannelData(ch);

      // Equal-power splice: continuation tail raw[length..length+fade] -> head raw[0..fade]
      for (let i = 0; i < fadeSamples; i++) {
        const angle = (i / fadeSamples) * Math.PI * 0.5;
        out[i] = raw[length + i] * Math.cos(angle) + raw[i] * Math.sin(angle);
      }
      for (let i = fadeSamples; i < length; i++) {
        out[i] = raw[i];
      }
    }

    this.loopBuffers[type] = buffer;
    return buffer;
  }

  /**
   * Lightweight non-looped stereo noise buffer for short one-shot textures
   * (raindrop micro-impulses and library page rustles).
   */
  _getImpulseBuffer(type) {
    if (this.impulseBuffers[type]) return this.impulseBuffers[type];
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * 4);
    const warmupSamples = type === "white" ? 0 : Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      this._fillNoiseArray(buffer.getChannelData(ch), type, warmupSamples);
    }

    this.impulseBuffers[type] = buffer;
    return buffer;
  }

  _createNoiseSource(noiseType) {
    if (this._workletState === "ready") {
      try {
        return new AudioWorkletNode(this.ctx, "ambient-noise-processor", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: {
            type: noiseType,
            seed: this._nextSeed(),
          },
        });
      } catch {
        this._workletState = "fallback";
      }
    }

    const src = this.ctx.createBufferSource();
    const buffer = this._getLoopBuffer(noiseType);
    src.buffer = buffer;
    src.loop = true;
    // Start at random offset so layered channels never phase-lock
    src.start(0, Math.random() * buffer.duration);
    return src;
  }

  _buildChannel(id) {
    const ctx = this.ctx;
    const channelGain = ctx.createGain();
    channelGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    channelGain.connect(this.masterGain);

    const nodes = [];
    let stopped = false;
    let activeTimer = null;

    if (id === "static") {
      // Warm analog white/pink static (no harsh ear fatigue)
      const src = this._createNoiseSource("pink");
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 90;

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 3200;

      const airSrc = this._createNoiseSource("white");
      const airBp = ctx.createBiquadFilter();
      airBp.type = "bandpass";
      airBp.frequency.value = 2200;
      airBp.Q.value = 0.7;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.045;

      src.connect(hp).connect(lp).connect(channelGain);
      airSrc.connect(airBp).connect(airGain).connect(channelGain);
      nodes.push(src, airSrc, hp, lp, airBp, airGain);
    } else if (id === "brown") {
      const src = this._createNoiseSource("brown");
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 380;
      const boost = ctx.createGain();
      boost.gain.value = 0.85;
      src.connect(lp).connect(boost).connect(channelGain);
      nodes.push(src, lp, boost);
    } else if (id === "rain") {
      // Steady rain sheet + warm distant rumble + gentle shower swell + soft droplets
      const sheet = this._createNoiseSource("pink");
      const sheetBp = ctx.createBiquadFilter();
      sheetBp.type = "bandpass";
      sheetBp.frequency.value = 1450;
      sheetBp.Q.value = 0.45;
      const sheetGain = ctx.createGain();
      sheetGain.gain.value = 0.75;

      const rumble = this._createNoiseSource("brown");
      const rumbleLp = ctx.createBiquadFilter();
      rumbleLp.type = "lowpass";
      rumbleLp.frequency.value = 260;
      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0.42;

      // Subtle slow shower modulation
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 0.085;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain).connect(sheetBp.frequency);
      lfo.start();

      sheet.connect(sheetBp).connect(sheetGain).connect(channelGain);
      rumble.connect(rumbleLp).connect(rumbleGain).connect(channelGain);
      nodes.push(sheet, sheetBp, sheetGain, rumble, rumbleLp, rumbleGain, lfo, lfoGain);

      // Gentle occasional raindrop micro-impulses
      const dropBuffer = this._getImpulseBuffer("white");
      const scheduleDrop = () => {
        if (stopped || !this.channels.has("rain") || !this.ctx) return;
        const now = this.ctx.currentTime;
        const dropSrc = this.ctx.createBufferSource();
        dropSrc.buffer = dropBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = 2400 + Math.random() * 2400;
        filter.Q.value = 4.5;

        const env = this.ctx.createGain();
        const peak = 0.03 + Math.random() * 0.04;
        const decay = 0.045 + Math.random() * 0.03;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(peak, now + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0001, now + decay);

        const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
        if (pan) {
          pan.pan.value = Math.random() * 1.4 - 0.7;
          dropSrc.connect(filter).connect(env).connect(pan).connect(channelGain);
        } else {
          dropSrc.connect(filter).connect(env).connect(channelGain);
        }
        dropSrc.onended = () => {
          try {
            dropSrc.disconnect();
            filter.disconnect();
            env.disconnect();
            if (pan) pan.disconnect();
          } catch {
            /* ignore */
          }
        };
        const clipDur = 0.09;
        const maxOffset = Math.max(0.05, dropBuffer.duration - clipDur - 0.05);
        dropSrc.start(now, Math.random() * maxOffset, clipDur);

        const nextDelay = 110 + Math.random() * 340;
        activeTimer = setTimeout(scheduleDrop, nextDelay);
      };
      activeTimer = setTimeout(scheduleDrop, 200);
    } else if (id === "ocean") {
      // Deep surf body + dual-LFO wave swell + foam crest shimmer
      const body = this._createNoiseSource("brown");
      const bodyLp = ctx.createBiquadFilter();
      bodyLp.type = "lowpass";
      bodyLp.frequency.value = 340;
      const bodyGain = ctx.createGain();
      bodyGain.gain.value = 0.55;

      const surf = this._createNoiseSource("pink");
      const surfLp = ctx.createBiquadFilter();
      surfLp.type = "lowpass";
      surfLp.frequency.value = 580;
      const surfGain = ctx.createGain();
      surfGain.gain.value = 0.45;

      // Dual detuned LFOs for natural non-repeating waves
      const lfo1 = ctx.createOscillator();
      lfo1.type = "sine";
      lfo1.frequency.value = 0.105; // ~9.5s wave
      const lfo1Filter = ctx.createGain();
      lfo1Filter.gain.value = 340;
      const lfo1Amp = ctx.createGain();
      lfo1Amp.gain.value = 0.28;
      lfo1.connect(lfo1Filter).connect(surfLp.frequency);
      lfo1.connect(lfo1Amp).connect(surfGain.gain);
      lfo1.start();

      const lfo2 = ctx.createOscillator();
      lfo2.type = "sine";
      lfo2.frequency.value = 0.067; // ~15s swell
      const lfo2Amp = ctx.createGain();
      lfo2Amp.gain.value = 0.16;
      lfo2.connect(lfo2Amp).connect(bodyGain.gain);
      lfo2.start();

      body.connect(bodyLp).connect(bodyGain).connect(channelGain);
      surf.connect(surfLp).connect(surfGain).connect(channelGain);
      nodes.push(body, bodyLp, bodyGain, surf, surfLp, surfGain, lfo1, lfo1Filter, lfo1Amp, lfo2, lfo2Amp);
    } else if (id === "library") {
      // Cozy warm library room tone + subtle quiet air + sparse soft page/room rustle
      const room = this._createNoiseSource("brown");
      const roomLp = ctx.createBiquadFilter();
      roomLp.type = "lowpass";
      roomLp.frequency.value = 240;
      const roomGain = ctx.createGain();
      roomGain.gain.value = 0.52;

      const air = this._createNoiseSource("pink");
      const airBp = ctx.createBiquadFilter();
      airBp.type = "bandpass";
      airBp.frequency.value = 780;
      airBp.Q.value = 0.8;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.14;

      room.connect(roomLp).connect(roomGain).connect(channelGain);
      air.connect(airBp).connect(airGain).connect(channelGain);
      nodes.push(room, roomLp, roomGain, air, airBp, airGain);

      // Ultra-soft occasional paper/room texture
      const rustleBuf = this._getImpulseBuffer("pink");
      const scheduleRustle = () => {
        if (stopped || !this.channels.has("library") || !this.ctx) return;
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = rustleBuf;

        const bp = this.ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 1100 + Math.random() * 900;
        bp.Q.value = 1.6;

        const env = this.ctx.createGain();
        const dur = 0.22 + Math.random() * 0.25;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.075, now + dur * 0.35);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
        if (pan) {
          pan.pan.value = Math.random() * 1.1 - 0.55;
          src.connect(bp).connect(env).connect(pan).connect(channelGain);
        } else {
          src.connect(bp).connect(env).connect(channelGain);
        }
        src.onended = () => {
          try {
            src.disconnect();
            bp.disconnect();
            env.disconnect();
            if (pan) pan.disconnect();
          } catch {
            /* ignore */
          }
        };
        const clipDur = dur + 0.05;
        const maxOffset = Math.max(0.05, rustleBuf.duration - clipDur - 0.05);
        src.start(now, Math.random() * maxOffset, clipDur);

        activeTimer = setTimeout(scheduleRustle, 3200 + Math.random() * 5200);
      };
      activeTimer = setTimeout(scheduleRustle, 2200);
    }

    // Smooth fade-in
    channelGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.18);

    return {
      gain: channelGain,
      stop: () => {
        if (stopped) return;
        stopped = true;
        if (activeTimer !== null) {
          clearTimeout(activeTimer);
          activeTimer = null;
        }
        try {
          const now = ctx.currentTime;
          smoothRampTo(channelGain.gain, 0.0001, 0.08, now);
          setTimeout(() => {
            nodes.forEach((n) => {
              try {
                if (typeof n.stop === "function") n.stop();
                if (n.port && typeof n.port.postMessage === "function") {
                  n.port.postMessage("stop");
                }
                n.disconnect();
              } catch {
                /* ignore */
              }
            });
            try {
              channelGain.disconnect();
            } catch {
              /* ignore */
            }
          }, 340);
        } catch {
          /* ignore */
        }
      },
    };
  }

  _rebalanceMaster(force = false) {
    if (!this.ctx || !this.masterGain) return;
    const count = Math.max(1, this.channels.size);
    // Gentle gain scaling when layering multiple soundscapes so it never clips
    const scaled = (this.volume / Math.sqrt(count)) * 0.7;
    const target = this.isPlaying ? Math.max(0.0001, scaled) : 0.0001;
    if (!force && this._lastMasterTarget !== null && Math.abs(target - this._lastMasterTarget) < 1e-5) {
      return;
    }
    this._lastMasterTarget = target;
    smoothRampTo(this.masterGain.gain, target, 0.12, this.ctx.currentTime);
  }

  setVolume(vol) {
    this.volume = Math.min(1, Math.max(0, Number(vol) || 0));
    this._rebalanceMaster();
  }

  setActiveSounds(ids) {
    const valid = new Set(SOUNDSCAPES.map((s) => s.id));
    const nextIds = new Set((ids || []).filter((id) => valid.has(id)));
    const changed =
      nextIds.size !== this.activeIds.size ||
      [...nextIds].some((id) => !this.activeIds.has(id));
    this.activeIds = nextIds;

    if (this.isPlaying && (changed || this.channels.size !== this.activeIds.size)) {
      this._syncRunningChannels();
    }
  }

  _applyChannelDiff() {
    if (!this.ctx || !this.isPlaying) return;

    // Stop removed channels
    for (const [id, ch] of [...this.channels.entries()]) {
      if (!this.activeIds.has(id)) {
        ch.stop();
        this.channels.delete(id);
      }
    }

    // Start added channels
    for (const id of this.activeIds) {
      if (!this.channels.has(id)) {
        this.channels.set(id, this._buildChannel(id));
      }
    }

    this._rebalanceMaster(true);
  }

  _syncRunningChannels() {
    const ctx = this._ensureContext();
    if (!ctx) return;

    if (this._workletState === "ready" || this._workletState === "fallback") {
      this._applyChannelDiff();
      return;
    }

    const token = ++this._syncToken;
    this._ensureWorklet(ctx).then(() => {
      if (token !== this._syncToken || !this.isPlaying) return;
      this._applyChannelDiff();
    });
  }

  play() {
    if (this.activeIds.size === 0) {
      this.activeIds.add("rain");
    }
    const ctx = this._ensureContext();
    if (!ctx) return false;
    this.isPlaying = true;
    this._syncRunningChannels();
    return true;
  }

  pause() {
    this.isPlaying = false;
    this._syncToken++;
    for (const [, ch] of this.channels.entries()) {
      ch.stop();
    }
    this.channels.clear();
    if (this.ctx && this.masterGain) {
      this._lastMasterTarget = 0.0001;
      smoothRampTo(this.masterGain.gain, 0.0001, 0.08, this.ctx.currentTime);
    }
  }

  toggle() {
    if (this.isPlaying) {
      this.pause();
      return false;
    }
    return this.play();
  }

  /**
   * Soft warm harmonic chime when a Pomodoro session finishes.
   */
  playCompletionChime() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99]; // Warm C major triad (C5, E5, G5)

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.linearRampToValueAtTime(0.11, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 1.45);

      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 1.55);
    });
  }
}

export const ambientAudio = new AmbientAudioEngine();
