/*
 * 反应之间 RE:ACT — 声景引擎
 * 所有声音均由 Web Audio API 实时合成，不依赖任何音频文件，离线也能发声。
 * 第一次点击/触摸后才创建 AudioContext（遵守浏览器自动播放策略）。
 */
(function () {
  'use strict';

  class ReactAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.compressor = null;
      this.muted = false;
      this.noiseBuffer = null;
      this.current = null;
      this.cleanupTimer = null;
      this.supported = !!(window.AudioContext || window.webkitAudioContext);
    }

    _ensure() {
      if (!this.supported) return false;
      if (this.ctx) return true;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 1.2;
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -22;
        this.compressor.knee.value = 16;
        this.compressor.ratio.value = 4.5;
        this.compressor.attack.value = 0.006;
        this.compressor.release.value = 0.24;
        this.master.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 2.2);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuffer = buf;
        return true;
      } catch (err) {
        this.supported = false;
        return false;
      }
    }

    unlock() {
      if (!this._ensure()) return;
      if (this.ctx.state === 'suspended') {
        try { this.ctx.resume().catch(function () {}); } catch (err) { /* ignore */ }
      }
    }

    setMuted(on) {
      this.muted = !!on;
      if (this.ctx && this.master) {
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(this.muted ? 0 : 1.2, now, 0.025);
      }
    }

    _newVoice(id) {
      this.stopReaction();
      const gain = this.ctx.createGain();
      gain.gain.value = 1;
      gain.connect(this.master);
      const voice = { id: id, gain: gain, sources: [], stopped: false };
      this.current = voice;
      return voice;
    }

    _voiceForBonus() {
      if (this.current && !this.current.stopped) return this.current;
      if (!this.ctx) return null;
      return this._newVoice('bonus');
    }

    stopReaction() {
      if (this.cleanupTimer) { clearTimeout(this.cleanupTimer); this.cleanupTimer = null; }
      const cur = this.current;
      if (!cur) return;
      cur.stopped = true;
      cur.sources.forEach(function (src) {
        try { if (src.stop) src.stop(); } catch (err) { /* already stopped */ }
        try { src.disconnect(); } catch (err) { /* ignore */ }
      });
      cur.sources = [];
      try { cur.gain.disconnect(); } catch (err) { /* ignore */ }
      if (this.current === cur) this.current = null;
    }

    /* ---------- 基础发声单元 ---------- */

    _tone(voice, opts) {
      if (!voice || voice.stopped) return;
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const at = opts.at;
      const dur = Math.max(0.03, opts.dur || 0.3);
      const gain = opts.gain === undefined ? 0.05 : opts.gain;
      const attack = Math.min(opts.attack === undefined ? 0.008 : opts.attack, dur * 0.5);
      const release = opts.release === undefined ? Math.min(dur * 0.5, 0.12) : Math.min(opts.release, dur * 0.9);
      osc.type = opts.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, opts.freq), at);
      if (opts.freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), at + dur);
      }
      if (opts.detune) osc.detune.setValueAtTime(opts.detune, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(gain, at + Math.max(0.003, attack));
      g.gain.setValueAtTime(gain, Math.max(at + attack, at + dur - release));
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(g);
      g.connect(opts.dest || voice.gain);
      osc.start(at);
      osc.stop(at + dur + 0.04);
      voice.sources.push(osc);
    }

    _noise(voice, opts) {
      if (!voice || voice.stopped || !this.noiseBuffer) return;
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = opts.type || 'bandpass';
      filter.frequency.setValueAtTime(opts.freq || 1600, opts.at);
      if (opts.freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), opts.at + opts.dur);
      filter.Q.value = opts.q === undefined ? 0.8 : opts.q;
      const g = ctx.createGain();
      const at = opts.at, dur = opts.dur || 0.4;
      const gain = opts.gain === undefined ? 0.04 : opts.gain;
      const attack = Math.min(opts.attack === undefined ? 0.02 : opts.attack, dur * 0.5);
      const release = Math.min(opts.release === undefined ? 0.12 : opts.release, dur * 0.85);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(gain, at + Math.max(0.004, attack));
      g.gain.setValueAtTime(gain, Math.max(at + attack, at + dur - release));
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(opts.dest || voice.gain);
      src.start(at, Math.random() * 1.4);
      src.stop(at + dur + 0.05);
      voice.sources.push(src);
      voice.sources.push(filter);
    }

    _bubble(voice, at, opts) {
      opts = opts || {};
      const freq = opts.freq || 520;
      const dur = opts.dur || 0.1;
      const gain = opts.gain || 0.04;
      this._tone(voice, {
        at: at, freq: freq, freqEnd: freq * (opts.rise || 1.7), dur: dur,
        gain: gain, type: 'sine', attack: 0.006, release: dur * 0.65
      });
    }

    _bell(voice, at, freq, gain, dur, type) {
      this._tone(voice, { at: at + 0.004, freq: freq * 2.01, dur: dur * 0.62, gain: gain * 0.24, type: 'sine', attack: 0.004 });
      this._tone(voice, { at: at, freq: freq, dur: dur, gain: gain, type: type || 'sine', attack: 0.004, release: dur * 0.72 });
      this._tone(voice, { at: at, freq: freq * 3, dur: dur * 0.35, gain: gain * 0.12, type: 'sine', attack: 0.002 });
    }

    _chime(voice, at, notes, spacing, gain, dur, type) {
      const sp = spacing || 0.085, gn = gain || 0.045, dn = dur || 0.55, tp = type || 'sine';
      notes.forEach(function (f, i) {
        this._tone(voice, {
          at: at + i * sp, freq: f, dur: dn, gain: gn,
          type: tp, attack: 0.005, release: dn * 0.72
        });
        this._tone(voice, {
          at: at + i * sp, freq: f * 2, dur: dn * 0.5, gain: gn * 0.2,
          type: 'sine', attack: 0.003
        });
      }, this);
    }

    _scheduleBubbles(voice, from, to, count, fmin, fmax, gainMin, gainMax, durMin, durMax) {
      for (let i = 0; i < count; i++) {
        const t = from + Math.random() * (to - from);
        const f = fmin + Math.random() * (fmax - fmin);
        this._bubble(voice, t, {
          freq: f, dur: durMin + Math.random() * (durMax - durMin),
          gain: gainMin + Math.random() * (gainMax - gainMin)
        });
      }
    }

    _scheduleCrackles(voice, from, to, count, freq, gainMax, durMax) {
      for (let i = 0; i < count; i++) {
        const t = from + Math.random() * (to - from);
        const dur = 0.012 + Math.random() * (durMax || 0.035);
        this._noise(voice, {
          at: t, dur: dur, gain: 0.01 + Math.random() * gainMax,
          type: 'highpass', freq: freq * (0.7 + Math.random() * 0.7), q: 0.7,
          attack: 0.002, release: dur * 0.7
        });
      }
    }

    _electricHum(voice, at, dur) {
      if (!voice || voice.stopped) return;
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth'; osc.frequency.value = 55;
      osc2.type = 'triangle'; osc2.frequency.value = 110.6;
      lfo.type = 'sine'; lfo.frequency.value = 7.2;
      lfoGain.gain.value = 0.012;
      filter.type = 'lowpass'; filter.frequency.value = 280; filter.Q.value = 1.2;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(0.034, at + Math.min(0.3, dur * 0.25));
      g.gain.setValueAtTime(0.034, Math.max(at + 0.3, at + dur - 0.35));
      g.gain.linearRampToValueAtTime(0.0001, at + dur);
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      osc.connect(filter); osc2.connect(filter);
      filter.connect(g); g.connect(voice.gain);
      osc.start(at); osc2.start(at); lfo.start(at);
      osc.stop(at + dur + 0.05); osc2.stop(at + dur + 0.05); lfo.stop(at + dur + 0.05);
      voice.sources.push(osc, osc2, lfo, filter);
    }

    /* ---------- 六种反应的声景 ---------- */

    startReaction(id, durationSec) {
      if (!this._ensure()) return;
      this.unlock();
      if (!this.ctx) return;
      const ctx = this.ctx;
      const voice = this._newVoice(id);
      const now = ctx.currentTime + 0.035;
      const dur = Math.max(1.2, durationSec || 5.2);
      const P = function (p) { return now + dur * p; };

      if (id === 'baking') {
        /* C 大调：温暖的厨房、气泡与木琴般的轻响 */
        this._noise(voice, { at: P(0.05), dur: dur * 0.84, gain: 0.036, type: 'bandpass', freq: 1450, freqEnd: 3200, q: 0.75, attack: dur * 0.12, release: dur * 0.3 });
        this._noise(voice, { at: P(0.04), dur: dur * 0.78, gain: 0.022, type: 'lowpass', freq: 460, q: 0.6, attack: dur * 0.15, release: dur * 0.25 });
        this._scheduleBubbles(voice, P(0.08), P(0.9), 38, 310, 920, 0.026, 0.062, 0.055, 0.13);
        [261.63, 329.63, 392.0].forEach((f) => {
          this._tone(voice, { at: P(0.04), freq: f, dur: dur * 0.86, gain: 0.014, type: 'sine', attack: dur * 0.16, release: dur * 0.28 });
        });
        this._chime(voice, P(0.06), [523.25, 659.25, 783.99], 0.075, 0.032, 0.38, 'sine');
        this._bell(voice, P(0.32), 1046.5, 0.026, 0.55);
        this._bell(voice, P(0.62), 1318.51, 0.022, 0.55);
        this._chime(voice, P(0.915), [523.25, 659.25, 783.99, 1046.5], 0.085, 0.045, 0.62, 'sine');
      } else if (id === 'peroxide') {
        /* E 大调：玻璃般清亮的气泡 */
        this._noise(voice, { at: P(0.04), dur: dur * 0.86, gain: 0.032, type: 'bandpass', freq: 2300, freqEnd: 3900, q: 0.85, attack: dur * 0.1, release: dur * 0.3 });
        this._noise(voice, { at: P(0.08), dur: dur * 0.76, gain: 0.015, type: 'highpass', freq: 4200, q: 0.5, attack: dur * 0.12, release: dur * 0.3 });
        this._scheduleBubbles(voice, P(0.06), P(0.92), 42, 680, 1520, 0.02, 0.045, 0.04, 0.09);
        [329.63, 493.88, 659.25].forEach((f) => {
          this._tone(voice, { at: P(0.05), freq: f, dur: dur * 0.84, gain: 0.013, type: 'sine', attack: dur * 0.16, release: dur * 0.3 });
        });
        this._tone(voice, { at: P(0.28), freq: 440, freqEnd: 990, dur: dur * 0.48, gain: 0.016, type: 'sine', attack: dur * 0.12, release: dur * 0.24 });
        this._chime(voice, P(0.07), [659.25, 987.77, 1318.51], 0.08, 0.027, 0.46, 'sine');
        this._bell(voice, P(0.4), 987.77, 0.022, 0.6);
        this._bell(voice, P(0.65), 1318.51, 0.021, 0.6);
        this._chime(voice, P(0.91), [659.25, 830.61, 987.77, 1318.51], 0.085, 0.04, 0.68, 'sine');
      } else if (id === 'magnesium') {
        /* 点燃：先“嗤”地一声，再是耀眼的高频泛音与低沉轰鸣 */
        this._noise(voice, { at: P(0.035), dur: 0.38, gain: 0.065, type: 'bandpass', freq: 800, freqEnd: 4200, q: 0.8, attack: 0.025, release: 0.25 });
        this._noise(voice, { at: P(0.1), dur: dur * 0.78, gain: 0.042, type: 'highpass', freq: 2800, q: 0.55, attack: 0.16, release: dur * 0.3 });
        this._scheduleCrackles(voice, P(0.12), P(0.86), 54, 2400, 0.034, 0.045);
        this._tone(voice, { at: P(0.46), freq: 112, freqEnd: 40, dur: 0.62, gain: 0.12, type: 'sine', attack: 0.015, release: 0.42 });
        this._tone(voice, { at: P(0.46), freq: 72, freqEnd: 34, dur: 0.66, gain: 0.07, type: 'triangle', attack: 0.02, release: 0.45 });
        [1567.98, 1975.53, 2637.02, 3135.96].forEach(function (f, i) {
          this._tone(voice, { at: P(0.465) + i * 0.018, freq: f, dur: 0.95, gain: 0.018, type: 'sine', attack: 0.008, release: 0.7 });
        }, this);
        this._chime(voice, P(0.905), [783.99, 1174.66, 1567.98], 0.095, 0.04, 0.7, 'triangle');
      } else if (id === 'copper') {
        /* A 小调：液体的饱满水声与金属细响 */
        this._noise(voice, { at: P(0.04), dur: dur * 0.85, gain: 0.025, type: 'lowpass', freq: 720, freqEnd: 1100, q: 0.7, attack: dur * 0.12, release: dur * 0.3 });
        this._scheduleBubbles(voice, P(0.08), P(0.89), 28, 230, 620, 0.03, 0.06, 0.07, 0.15);
        [220.0, 329.63, 440.0].forEach((f) => {
          this._tone(voice, { at: P(0.04), freq: f, dur: dur * 0.86, gain: 0.016, type: 'triangle', attack: dur * 0.16, release: dur * 0.3 });
          this._tone(voice, { at: P(0.04), freq: f * 2, dur: dur * 0.8, gain: 0.006, type: 'sine', attack: dur * 0.2, release: dur * 0.3 });
        });
        this._bell(voice, P(0.34), 1760, 0.025, 0.5);
        this._bell(voice, P(0.57), 2349.32, 0.022, 0.5);
        this._bell(voice, P(0.74), 1318.51, 0.022, 0.5);
        this._chime(voice, P(0.9), [440, 523.25, 659.25, 880], 0.09, 0.041, 0.65, 'sine');
      } else if (id === 'methane') {
        /* C 大调暖垫、燃气“呼”的一声与细碎火星 */
        this._noise(voice, { at: P(0.03), dur: 0.3, gain: 0.066, type: 'bandpass', freq: 280, freqEnd: 1500, q: 0.65, attack: 0.035, release: 0.2 });
        this._tone(voice, { at: P(0.035), freq: 88, freqEnd: 56, dur: 0.52, gain: 0.08, type: 'sine', attack: 0.03, release: 0.36 });
        this._noise(voice, { at: P(0.11), dur: dur * 0.8, gain: 0.038, type: 'bandpass', freq: 420, freqEnd: 860, q: 0.45, attack: 0.25, release: dur * 0.3 });
        [130.81, 196.0, 329.63, 392.0].forEach((f, i) => {
          this._tone(voice, { at: P(0.06), freq: f, dur: dur * 0.85, gain: 0.014 - i * 0.002, type: i < 2 ? 'triangle' : 'sine', attack: dur * 0.18, release: dur * 0.3 });
        });
        this._scheduleCrackles(voice, P(0.18), P(0.86), 20, 2600, 0.024, 0.03);
        this._chime(voice, P(0.065), [261.63, 329.63, 392.0], 0.09, 0.03, 0.5, 'triangle');
        this._chime(voice, P(0.9), [392.0, 523.25, 659.25, 783.99], 0.1, 0.038, 0.7, 'triangle');
      } else if (id === 'electrolysis') {
        /* D 大调清亮琶音 + 低频电流嗡鸣 + 电极气泡 */
        this._electricHum(voice, P(0.03), dur * 0.91);
        this._noise(voice, { at: P(0.04), dur: dur * 0.84, gain: 0.023, type: 'bandpass', freq: 2600, freqEnd: 3800, q: 0.7, attack: dur * 0.12, release: dur * 0.3 });
        this._scheduleBubbles(voice, P(0.08), P(0.9), 34, 520, 1180, 0.02, 0.043, 0.045, 0.1);
        for (let i = 0; i < 10; i++) {
          const zt = P(0.15 + i * 0.075) + Math.random() * 0.08;
          this._noise(voice, { at: zt, dur: 0.055, gain: 0.024, type: 'bandpass', freq: 2400 + Math.random() * 2400, q: 1.8, attack: 0.003, release: 0.04 });
        }
        [293.66, 440.0, 587.33].forEach((f, i) => {
          this._tone(voice, { at: P(0.05), freq: f, dur: dur * 0.83, gain: 0.015 - i * 0.002, type: 'sine', attack: dur * 0.14, release: dur * 0.28 });
        });
        this._chime(voice, P(0.08), [587.33, 739.99, 880.0], 0.075, 0.026, 0.42, 'sine');
        this._bell(voice, P(0.38), 1174.66, 0.022, 0.55);
        this._bell(voice, P(0.63), 1479.98, 0.021, 0.55);
        this._chime(voice, P(0.91), [587.33, 739.99, 880.0, 1174.66], 0.09, 0.039, 0.68, 'sine');
      }

      this.cleanupTimer = setTimeout(() => {
        if (this.current === voice && !voice.stopped) {
          voice.sources.forEach(function (src) { try { src.disconnect(); } catch (err) { /* ignore */ } });
          voice.sources = [];
          try { voice.gain.disconnect(); } catch (err) { /* ignore */ }
          this.current = null;
        }
      }, (dur + 2.4) * 1000);
    }

    /* ---------- 额外验证实验和界面音的短音效 ---------- */

    bonus(mode, toggle, active) {
      if (!this._ensure()) return;
      this.unlock();
      if (!this.ctx) return;
      const voice = this._voiceForBonus();
      if (!voice) return;
      const now = this.ctx.currentTime + 0.03;

      if (mode === 'splint') {
        this._noise(voice, { at: now, dur: 0.35, gain: 0.05, type: 'bandpass', freq: 3000, freqEnd: 1700, q: 0.9, attack: 0.01, release: 0.22 });
        this._scheduleCrackles(voice, now + 0.05, now + 1.3, 22, 2600, 0.032, 0.04);
        this._bell(voice, now + 0.06, 1760, 0.023, 0.5);
        this._bell(voice, now + 0.19, 2637.02, 0.015, 0.42);
      } else if (mode === 'lime') {
        this._noise(voice, { at: now, dur: 1.1, gain: 0.03, type: 'lowpass', freq: 800, freqEnd: 1500, q: 0.6, attack: 0.08, release: 0.5 });
        this._scheduleBubbles(voice, now + 0.05, now + 1.25, 16, 390, 820, 0.024, 0.045, 0.08, 0.15);
        this._bell(voice, now + 0.12, 783.99, 0.02, 0.55);
      } else if (mode === 'co2') {
        this._noise(voice, { at: now, dur: 0.55, gain: 0.06, type: 'bandpass', freq: 2500, freqEnd: 520, q: 0.6, attack: 0.015, release: 0.35 });
        this._tone(voice, { at: now, freq: 104, freqEnd: 48, dur: 0.55, gain: 0.095, type: 'sine', attack: 0.012, release: 0.42 });
        this._scheduleCrackles(voice, now + 0.14, now + 1.1, 14, 2300, 0.028, 0.036);
        this._tone(voice, { at: now + 0.16, freq: 392, freqEnd: 261.63, dur: 0.55, gain: 0.025, type: 'triangle', attack: 0.01, release: 0.36 });
      } else if (mode === 'ignite') {
        this._tone(voice, { at: now, freq: 720, freqEnd: 170, dur: 0.105, gain: 0.07, type: 'sine', attack: 0.004, release: 0.07 });
        this._noise(voice, { at: now, dur: 0.09, gain: 0.06, type: 'bandpass', freq: 1300, freqEnd: 500, q: 0.7, attack: 0.002, release: 0.06 });
        this._bell(voice, now + 0.15, 1174.66, 0.018, 0.48);
        this._bell(voice, now + 0.27, 1567.98, 0.016, 0.45);
      } else if (mode === 'spectator') {
        if (toggle && active) {
          this._chime(voice, now, [523.25, 783.99], 0.14, 0.035, 0.5, 'sine');
          this._noise(voice, { at: now, dur: 0.3, gain: 0.015, type: 'bandpass', freq: 2300, q: 1.4, attack: 0.04, release: 0.2 });
        } else {
          this._tone(voice, { at: now, freq: 392, dur: 0.22, gain: 0.026, type: 'sine', attack: 0.006, release: 0.16 });
        }
      } else if (mode === 'lean') {
        if (toggle && active) {
          this._noise(voice, { at: now, dur: 0.55, gain: 0.04, type: 'lowpass', freq: 620, freqEnd: 300, q: 0.6, attack: 0.03, release: 0.3 });
          this._tone(voice, { at: now, freq: 207.65, dur: 0.3, gain: 0.04, type: 'triangle', attack: 0.015, release: 0.12 });
          this._tone(voice, { at: now + 0.26, freq: 174.61, dur: 0.36, gain: 0.038, type: 'triangle', attack: 0.015, release: 0.2 });
          this._tone(voice, { at: now, freq: 82, freqEnd: 52, dur: 0.6, gain: 0.05, type: 'sine', attack: 0.04, release: 0.35 });
        } else {
          this._chime(voice, now, [329.63, 493.88], 0.13, 0.033, 0.45, 'sine');
        }
      }
    }

    ui(kind) {
      if (!this._ensure()) return;
      if (this.ctx.state === 'suspended') {
        try { this.ctx.resume().catch(function () {}); } catch (err) { /* ignore */ }
      }
      if (this.muted) return;
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.01;
      const blip = function (freq, at, dur, gain, type) {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, at);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.linearRampToValueAtTime(gain, at + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        osc.connect(g); g.connect(this.master);
        osc.start(at); osc.stop(at + dur + 0.03);
      }.bind(this);
      if (kind === 'select') {
        blip(523.25, now, 0.075, 0.028, 'sine');
        blip(783.99, now + 0.055, 0.1, 0.024, 'sine');
      } else if (kind === 'toggle') {
        blip(659.25, now, 0.075, 0.026, 'sine');
      } else if (kind === 'success') {
        blip(659.25, now, 0.12, 0.026, 'sine');
        blip(987.77, now + 0.08, 0.17, 0.022, 'sine');
      } else {
        blip(392.0, now, 0.055, 0.022, 'sine');
      }
    }
  }

  window.ReactAudio = ReactAudio;
})();
