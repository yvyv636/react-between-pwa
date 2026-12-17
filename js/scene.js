/*
 * 反应之间 RE:ACT — 微观反应舞台
 * 纯 Canvas 2D 绘制：原子会真正“离开旧分子、沿路径重排、组成新分子”。
 * 所有轨迹和大小均为教学示意，不代表真实比例与时间尺度。
 */
(function () {
  'use strict';

  const DATA = window.ReactData;
  const ELEMENTS = DATA.ELEMENTS;
  const MOLECULES = DATA.MOLECULES;
  const TAU = Math.PI * 2;

  const clamp = function (v, a, b) {
    if (a === undefined) a = 0;
    if (b === undefined) b = 1;
    return Math.max(a, Math.min(b, v));
  };
  const smooth = function (t) { t = clamp(t); return t * t * (3 - 2 * t); };
  const easeInOut = function (t) {
    t = clamp(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const easeOut = function (t) { t = clamp(t); return 1 - Math.pow(1 - t, 3); };
  const lerp = function (a, b, t) { return a + (b - a) * t; };
  const rand = function (a, b) { return a + Math.random() * (b - a); };
  const frac = function (x) { return x - Math.floor(x); };
  const hypot = Math.hypot;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(function (c) { return c + c; }).join('') : h, 16);
    return ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255);
  }

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* 给每种分子预计算边界（含原子半径），用于自动排版。 */
  Object.keys(MOLECULES).forEach(function (key) {
    const def = MOLECULES[key];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    def.atoms.forEach(function (a) {
      const r = ELEMENTS[a.el].radius;
      minX = Math.min(minX, a.x - r); maxX = Math.max(maxX, a.x + r);
      minY = Math.min(minY, a.y - r); maxY = Math.max(maxY, a.y + r);
    });
    def._bbox = {
      minX: minX, maxX: maxX, minY: minY, maxY: maxY,
      midX: (minX + maxX) / 2, midY: (minY + maxY) / 2,
      width: maxX - minX, height: maxY - minY
    };
  });

  class ReactionScene {
    constructor(canvas, callbacks) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.callbacks = callbacks || {};
      this.reaction = null;
      this.state = 'idle';
      this.progress = 0;
      this.speed = 1;
      this.duration = 5200;
      this.time = 0;
      this.sinceEnd = 0;
      this.view = { w: 0, h: 0, dpr: 1, unit: 20, top: 74, bottom: 380, midY: 220 };
      this.pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
      this.particles = [];
      this.rings = [];
      this.acc = {};
      this.focus = null;
      this.bonus = { mode: null, active: false, toggle: false };
      this.bonusFx = null;
      this.atoms = [];
      this.pMolArrival = [];
      this.layout = null;
      this.inView = true;
      this.reducedMotion = false;
      try {
        this._mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.reducedMotion = this._mq.matches;
        this._mqHandler = function (e) { this.reducedMotion = e.matches; }.bind(this);
        if (this._mq.addEventListener) this._mq.addEventListener('change', this._mqHandler);
      } catch (err) { /* ignore */ }

      this._last = performance.now();
      this._boundLoop = this._loop.bind(this);
      this._boundResize = this.resize.bind(this);
      this._boundVisibility = this._onVisibility.bind(this);
      this._boundPointer = this._onPointer.bind(this);

      this.canvas.addEventListener('pointermove', this._boundPointer, { passive: true });
      document.addEventListener('visibilitychange', this._boundVisibility);
      if (window.ResizeObserver) {
        this._ro = new ResizeObserver(this._boundResize);
        if (this.canvas.parentElement) this._ro.observe(this.canvas.parentElement);
      } else {
        window.addEventListener('resize', this._boundResize);
      }
      if ('IntersectionObserver' in window) {
        this._io = new IntersectionObserver(function (entries) {
          this.inView = entries.some(function (entry) { return entry.isIntersecting; });
          this._last = performance.now();
        }.bind(this), { rootMargin: '100px 0px' });
        this._io.observe(this.canvas);
      }
      this.resize();
      this._raf = requestAnimationFrame(this._boundLoop);
    }

    _onVisibility() {
      this._last = performance.now();
    }

    _onPointer(e) {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.pointer.tx = clamp((e.clientX - rect.left) / rect.width);
      this.pointer.ty = clamp((e.clientY - rect.top) / rect.height);
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w < 20 || h < 20) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const changed = this.view.w !== w || this.view.h !== h || this.view.dpr !== dpr;
      this.view.w = w; this.view.h = h; this.view.dpr = dpr;
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
      if (this.canvas.width !== pw || this.canvas.height !== ph) {
        this.canvas.width = pw;
        this.canvas.height = ph;
      }
      if (changed && this.reaction) this.layoutNow();
    }

    load(reaction) {
      this.reaction = reaction;
      this.state = 'idle';
      this.progress = 0;
      this.sinceEnd = 0;
      this.duration = reaction.duration || 5200;
      this.focus = null;
      this.particles = [];
      this.rings = [];
      this.acc = {};
      this.bonus = { mode: null, active: false, toggle: false };
      this.bonusFx = null;
      this.rgb = {
        accent: hexToRgb(reaction.accent),
        accent2: hexToRgb(reaction.accent2),
        white: '255, 247, 230',
        warmBubble: '255, 228, 168',
        blueBubbleL: '135, 238, 226',
        blueBubbleR: '153, 191, 255',
        blueEmber: '126, 194, 255',
        warmEmber: '255, 184, 92'
      };
      this.buildModel();
      if (this.view.w > 20) this.layoutNow();
      if (this.callbacks.onProgress) this.callbacks.onProgress(0);
    }

    buildModel() {
      const reaction = this.reaction;
      const seed = reaction.id.split('').reduce(function (s, c) { return s + c.charCodeAt(0); }, 0) * 7919 + 17;
      const rng = mulberry32(seed);
      const pools = new Map();
      reaction.products.forEach(function (key, mi) {
        MOLECULES[key].atoms.forEach(function (a, ai) {
          if (!pools.has(a.el)) pools.set(a.el, []);
          pools.get(a.el).push({ mi: mi, ai: ai });
        });
      });
      this.atoms = [];
      this.pMolArrival = reaction.products.map(function () { return 0; });
      reaction.reactants.forEach(function (key, mi) {
        MOLECULES[key].atoms.forEach(function (a, ai) {
          const pool = pools.get(a.el);
          if (!pool || !pool.length) throw new Error('Unbalanced model for ' + reaction.id + ': ' + a.el);
          const target = pool.shift();
          const tStart = 0.305 + rng() * 0.12;
          const tEnd = Math.min(0.845, tStart + 0.37 + rng() * 0.025);
          this.atoms.push({
            el: a.el, charge: a.charge || '',
            rMol: mi, rIdx: ai, pMol: target.mi, pIdx: target.ai,
            tStart: tStart, tEnd: tEnd,
            phase: rng() * TAU, curve: rng() * 2 - 1, spin: rng() * 2 - 1
          });
          this.pMolArrival[target.mi] = Math.max(this.pMolArrival[target.mi], tEnd);
        }, this);
      }, this);
      let leftover = 0;
      pools.forEach(function (arr) { leftover += arr.length; });
      if (leftover) throw new Error('Unbalanced model for ' + reaction.id + ': product atoms left');
    }

    layoutNow() {
      if (!this.reaction) return;
      const w = this.view.w, h = this.view.h;
      const compact = w < 520;
      const unit = clamp(Math.min(w * 0.045, h * 0.054), 13.4, 28);
      this.view.unit = unit;
      const top = compact ? 68 : 74;
      const bottom = h - (compact ? 50 : 54);
      this.view.top = top;
      this.view.bottom = bottom;
      this.view.midY = (top + bottom) / 2;
      this.view.compact = compact;
      const leftCx = w * 0.255;
      const rightCx = w * 0.745;
      this.layout = {
        reactants: this.placeSide(this.reaction.reactants, leftCx, top, bottom, unit, compact, 0.6),
        products: this.placeSide(this.reaction.products, rightCx, top, bottom, unit, compact, 3.8)
      };
    }

    placeSide(keys, cx, top, bottom, unit, compact, phaseBase) {
      const n = keys.length;
      const labelH = compact ? 16 : 20;
      const metrics = keys.map(function (key, i) {
        const b = MOLECULES[key]._bbox;
        return { key: key, b: b, hgt: b.height * unit, idx: i };
      });
      const baseSum = metrics.reduce(function (s, m) { return s + m.hgt + labelH; }, 0);
      const usable = bottom - top;
      const gapMax = compact ? 13 : 18;
      let gap = 0;
      if (n > 1) gap = clamp((usable - baseSum) / (n - 1), 3, gapMax);
      let total = baseSum + gap * (n - 1);
      if (total > usable && n > 1) {
        gap = Math.max(0, (usable - baseSum) / (n - 1));
        total = baseSum + gap * (n - 1);
      }
      let y = top + Math.max(0, (usable - total) / 2);
      const compactLabel = compact ? 14 : 17;
      return metrics.map(function (m) {
        const cy = y + m.hgt / 2;
        const slot = {
          key: m.key, cx: cx, cy: cy,
          midX: m.b.midX, midY: m.b.midY,
          unit: unit, hgt: m.hgt,
          labelY: cy + m.hgt / 2 + compactLabel,
          phase: phaseBase + m.idx * 1.75
        };
        y += m.hgt + labelH + gap;
        return slot;
      });
    }

    /* ---------- 时间与状态 ---------- */

    start() {
      if (!this.reaction || this.state === 'running') return false;
      if (this.state === 'complete') this.reset(false);
      this.state = 'running';
      this.progress = 0;
      this.sinceEnd = 0;
      this.particles = [];
      this.rings = [];
      this.acc = {};
      this.bonus = { mode: null, active: false, toggle: false };
      this.bonusFx = null;
      if (this.callbacks.onProgress) this.callbacks.onProgress(0);
      return true;
    }

    reset(notify) {
      if (notify === undefined) notify = true;
      this.state = 'idle';
      this.progress = 0;
      this.sinceEnd = 0;
      this.particles = [];
      this.rings = [];
      this.acc = {};
      this.bonus = { mode: null, active: false, toggle: false };
      this.bonusFx = null;
      if (notify && this.callbacks.onProgress) this.callbacks.onProgress(0);
    }

    setSpeed(speed) {
      this.speed = clamp(speed, 0.25, 2.5);
    }

    setFocus(el) {
      this.focus = el || null;
    }

    setBonus(mode, toggle, active) {
      if (!this.reaction) return;
      const reactionBonus = this.reaction.bonus;
      if (!reactionBonus || reactionBonus.mode !== mode) return;
      if (toggle) {
        this.bonus = { mode: active ? mode : null, active: !!active, toggle: true };
        this.bonusFx = null;
        if (active) this.spawnBonusMotes(mode);
      } else {
        const durations = { splint: 3.2, lime: 3.6, co2: 3.2, ignite: 2.8 };
        this.bonus = { mode: mode, active: true, toggle: false };
        this.bonusFx = { mode: mode, age: 0, duration: durations[mode] || 3.2 };
        if (this.state !== 'complete') return;
        this.spawnBonusBurst(mode);
      }
    }

    finish() {
      this.progress = 1;
      this.state = 'complete';
      this.sinceEnd = 0;
      this.spawnCelebration();
      if (this.callbacks.onProgress) this.callbacks.onProgress(1);
      if (this.callbacks.onComplete) this.callbacks.onComplete(this.reaction.id);
    }

    bonusEnv() {
      if (!this.bonusFx) return 0;
      const fx = this.bonusFx;
      return smooth(clamp(fx.age / 0.18)) * (1 - smooth(clamp((fx.age - (fx.duration - 0.65)) / 0.65)));
    }

    _loop(now) {
      this._raf = requestAnimationFrame(this._boundLoop);
      const dt = Math.min(0.05, Math.max(0, (now - this._last) / 1000));
      this._last = now;
      if (!this.reaction) return;
      this.time += dt * 1000;

      if (this.state === 'running') {
        this.progress = Math.min(1, this.progress + dt * this.speed * 1000 / this.duration);
        if (this.progress >= 1) this.finish();
        else if (this.callbacks.onProgress) this.callbacks.onProgress(this.progress);
      }
      if (this.state === 'complete') this.sinceEnd += dt;

      if (this.bonusFx) {
        this.bonusFx.age += dt;
        if (this.bonusFx.age >= this.bonusFx.duration) {
          const endedMode = this.bonusFx.mode;
          this.bonusFx = null;
          if (this.bonus && !this.bonus.toggle) this.bonus.active = false;
          if (this.callbacks.onBonusEnd) this.callbacks.onBonusEnd(endedMode);
        }
      }

      const pk = 1 - Math.pow(0.002, dt);
      this.pointer.x += (this.pointer.tx - this.pointer.x) * pk;
      this.pointer.y += (this.pointer.ty - this.pointer.y) * pk;
      /* 舞台滚出视口时，进度和回调继续走，但把粒子和绘制留给重新进入视口之后。 */
      if (this.inView) {
        this.updateAmbient(dt);
        this.updateParticles(dt);
        this.draw();
      }
    }

    /* ---------- 原子位置 ---------- */

    floatFor(phase, amp) {
      return {
        x: Math.sin(this.time * 0.00115 + phase) * amp * 0.86,
        y: Math.cos(this.time * 0.00162 + phase * 1.37) * amp
      };
    }

    reactantPoint(mi, ai, p, time) {
      const slot = this.layout.reactants[mi];
      const def = MOLECULES[this.reaction.reactants[mi]];
      const ad = def.atoms[ai];
      const u = slot.unit;
      const f = this.floatFor(slot.phase + mi * 0.63, u * 0.15);
      const comp = 1 - 0.045 * smooth(clamp(p / 0.24));
      const energy = smooth(clamp((p - 0.08) / 0.22));
      let x = slot.cx + f.x + (ad.x - slot.midX) * u * comp;
      let y = slot.cy + f.y + (ad.y - slot.midY) * u * comp;
      if (energy > 0) {
        x += Math.sin(time * 0.041 + ad.x * 2.1 + ad.y) * u * 0.06 * energy;
        y += Math.cos(time * 0.047 + ad.y * 2.3 + ad.x) * u * 0.06 * energy;
      }
      return { x: x, y: y };
    }

    productPoint(mi, ai, p, time, forcedK) {
      const slot = this.layout.products[mi];
      const def = MOLECULES[this.reaction.products[mi]];
      const ad = def.atoms[ai];
      const u = slot.unit;
      const k = forcedK === undefined ? smooth(clamp((p - 0.79) / 0.19)) : forcedK;
      const f = this.floatFor(slot.phase + 1.3, u * 0.15 * k);
      return {
        x: slot.cx + f.x + (ad.x - slot.midX) * u,
        y: slot.cy + f.y + (ad.y - slot.midY) * u
      };
    }

    atomState(atom, time, p) {
      if (this.state === 'idle') {
        const s = this.reactantPoint(atom.rMol, atom.rIdx, 0, time);
        return { x: s.x, y: s.y, scale: 1, glow: 0, rot: 0, u: -1 };
      }
      if (this.state === 'complete') {
        const e = this.productPoint(atom.pMol, atom.pIdx, 1, time, 1);
        return { x: e.x, y: e.y, scale: 1, glow: 0, rot: 0, u: 1 };
      }
      const s = this.reactantPoint(atom.rMol, atom.rIdx, p, time);
      if (p <= atom.tStart) {
        const en = smooth(clamp((p - 0.08) / 0.22));
        return { x: s.x, y: s.y, scale: 1 + 0.025 * en, glow: 0.18 * en, rot: 0, u: 0 };
      }
      const e = this.productPoint(atom.pMol, atom.pIdx, p, time);
      if (p >= atom.tEnd) return { x: e.x, y: e.y, scale: 1, glow: 0, rot: 0, u: 1 };
      const u = clamp((p - atom.tStart) / (atom.tEnd - atom.tStart));
      const t = easeInOut(u);
      const unit = this.view.unit;
      const cxp = lerp(s.x, e.x, 0.5) + Math.sin(atom.phase) * unit * 0.28;
      const cyp = lerp(s.y, e.y, 0.5) + atom.curve * unit * 2.7;
      const q = 1 - t;
      const x = q * q * s.x + 2 * q * t * cxp + t * t * e.x;
      const y = q * q * s.y + 2 * q * t * cyp + t * t * e.y;
      return {
        x: x, y: y,
        scale: 1 + 0.16 * Math.sin(Math.PI * u),
        glow: 0.6 + 0.4 * Math.sin(Math.PI * u),
        rot: Math.sin(Math.PI * u) * atom.spin * 0.28,
        u: u
      };
    }

    /* ---------- 粒子 ---------- */

    addParticle(o) {
      if (this.particles.length > 380) return;
      if (o.age === undefined) o.age = 0;
      if (o.alpha === undefined) o.alpha = 1;
      if (o.drag === undefined) o.drag = 0;
      if (o.gravity === undefined) o.gravity = 0;
      this.particles.push(o);
    }

    addBubble(x, y, o) {
      o = o || {};
      this.addParticle({
        kind: 'bubble', x: x, y: y,
        vx: o.vx || 0, vy: o.vy === undefined ? -45 : o.vy,
        size: o.size || 4, color: o.color || '180,240,240',
        life: o.life || 1.7, drag: o.drag === undefined ? 0.18 : o.drag,
        wobble: o.wobble === undefined ? rand(6, 16) : o.wobble,
        wobbleFreq: o.wobbleFreq === undefined ? rand(2.2, 4.2) : o.wobbleFreq,
        phase: o.phase === undefined ? rand(0, TAU) : o.phase
      });
    }

    addMote(x, y, o) {
      o = o || {};
      this.addParticle({
        kind: 'mote', x: x, y: y,
        vx: o.vx || 0, vy: o.vy || 0,
        size: o.size || 2, color: o.color || this.rgb.accent,
        life: o.life || 1.1, gravity: o.gravity || 0, drag: o.drag || 0.25,
        twinkle: rand(0, TAU)
      });
    }

    addSpark(x, y, o) {
      o = o || {};
      this.addParticle({
        kind: 'spark', x: x, y: y,
        vx: o.vx || 0, vy: o.vy || 0,
        size: o.size || 1.8, color: o.color || this.rgb.white,
        life: o.life || 0.8, gravity: o.gravity || 0, drag: o.drag === undefined ? 0.8 : o.drag
      });
    }

    updateParticles(dt) {
      const ps = this.particles;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.age += dt;
        if (p.age >= p.life) { ps.splice(i, 1); continue; }
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.wobble) p.x += Math.sin(p.age * p.wobbleFreq + p.phase) * p.wobble * dt;
        if (p.vr) { p.rot = (p.rot || 0) + p.vr * dt; }
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.age += dt;
        if (r.age >= r.life) this.rings.splice(i, 1);
      }
    }

    spawnCelebration() {
      const w = this.view.w, h = this.view.h, u = this.view.unit, s = clamp(u / 21, 0.65, 1.25);
      const cx = w * 0.5, cy = this.view.midY;
      const colors = [this.rgb.accent, this.rgb.accent2, this.rgb.white, '215, 255, 82'];
      for (let i = 0; i < 38; i++) {
        const ang = rand(0, TAU);
        const speed = rand(70, 280) * s;
        const kind = i % 4 === 0 ? 'confetti' : (i % 4 === 1 ? 'sparkle' : 'spark');
        this.addParticle({
          kind: kind, x: cx + rand(-8, 8), y: cy + rand(-8, 8),
          vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed - 40 * s,
          size: (kind === 'confetti' ? rand(5, 9) : rand(1.6, 3)) * s,
          color: colors[i % colors.length],
          life: rand(0.75, 1.6), gravity: kind === 'confetti' ? 210 * s : 120 * s,
          drag: 1.25, rot: rand(0, TAU), vr: rand(-9, 9), alpha: 0.95
        });
      }
      for (let i = 0; i < 14; i++) {
        const ang = rand(-Math.PI * 0.9, -Math.PI * 0.1);
        const speed = rand(35, 150) * s;
        this.addMote(w * 0.76 + rand(-w * 0.16, w * 0.16), this.view.midY + rand(-40, 60) * s, {
          vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
          size: rand(1.5, 3.2) * s, color: colors[i % colors.length],
          life: rand(0.9, 1.8), drag: 1.1
        });
      }
      this.rings.push({ x: cx, y: cy, r0: 8, r1: Math.max(w, h) * 0.46, age: 0, life: 0.9, color: this.rgb.accent, width: 2.2 });
      this.rings.push({ x: cx, y: cy, r0: 3, r1: Math.max(w, h) * 0.31, age: -0.12, life: 0.8, color: this.rgb.white, width: 1.2 });
    }

    spawnBonusMotes(mode) {
      const w = this.view.w, h = this.view.h, u = this.view.unit, s = clamp(u / 21, 0.65, 1.25);
      if (mode === 'spectator') {
        for (let i = 0; i < 10; i++) {
          this.addMote(w * 0.25 + rand(-w * 0.08, w * 0.08), this.view.midY + rand(-30, 30) * s, {
            vx: rand(-14, 14) * s, vy: rand(-20, 14) * s, size: rand(1.3, 2.4) * s,
            color: i % 2 ? this.rgb.accent : this.rgb.accent2, life: rand(0.9, 1.6), drag: 0.4
          });
        }
      } else if (mode === 'lean') {
        for (let i = 0; i < 12; i++) {
          const x = rand(w * 0.3, w * 0.72);
          this.addParticle({
            kind: 'smoke', x: x, y: h - 42, vx: rand(-10, 10) * s, vy: -rand(20, 46) * s,
            size: rand(9, 16) * s, color: '78, 78, 82', life: rand(1.3, 2.2), drag: 0.2, alpha: 0.28
          });
        }
      }
    }

    spawnBonusBurst(mode) {
      const w = this.view.w, h = this.view.h, u = this.view.unit, s = clamp(u / 21, 0.65, 1.25);
      const mid = this.view.midY;
      if (mode === 'splint') {
        const tip = this.splintTip();
        for (let i = 0; i < 24; i++) {
          const ang = rand(0, TAU), sp = rand(40, 180) * s;
          this.addSpark(tip.x, tip.y, {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, size: rand(1.4, 2.8) * s,
            color: i % 3 === 0 ? this.rgb.accent : (i % 3 === 1 ? '255, 183, 86' : this.rgb.white),
            life: rand(0.5, 1.1), gravity: 90 * s, drag: 1
          });
        }
        this.rings.push({ x: tip.x, y: tip.y, r0: 8, r1: u * 5.2, age: 0, life: 0.6, color: '255, 206, 128', width: 2 });
      } else if (mode === 'lime') {
        for (let i = 0; i < 20; i++) {
          this.addParticle({
            kind: 'precipitate', x: rand(w * 0.28, w * 0.88), y: rand(h * 0.48, h * 0.8),
            vx: rand(-12, 12) * s, vy: rand(4, 26) * s, size: rand(1.8, 4) * s,
            color: this.rgb.white, life: rand(1.2, 2.3), drag: 0.25, twinkle: rand(0, TAU)
          });
        }
      } else if (mode === 'co2') {
        for (let i = 0; i < 28; i++) {
          const ang = rand(0, TAU), sp = rand(50, 220) * s;
          this.addSpark(w * 0.5, mid + rand(-20, 20), {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30 * s, size: rand(1.2, 2.8) * s,
            color: i % 3 === 0 ? this.rgb.accent : (i % 3 === 1 ? '255, 185, 96' : this.rgb.white),
            life: rand(0.5, 1.1), gravity: 130 * s, drag: 1.05
          });
        }
        this.rings.push({ x: w * 0.5, y: mid, r0: 8, r1: Math.max(w, h) * 0.43, age: 0, life: 0.75, color: this.rgb.accent, width: 2.2 });
      } else if (mode === 'ignite') {
        const fx = w * 0.255, fy = mid + u * 0.1;
        for (let i = 0; i < 26; i++) {
          const ang = rand(0, TAU), sp = rand(30, 140) * s;
          this.addSpark(fx, fy, {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 35 * s, size: rand(1.2, 2.5) * s,
            color: i % 3 === 0 ? this.rgb.white : (i % 3 === 1 ? '117, 210, 255' : this.rgb.accent),
            life: rand(0.45, 1.1), gravity: -10 * s, drag: 1
          });
        }
        this.rings.push({ x: fx, y: fy, r0: 6, r1: u * 4.6, age: 0, life: 0.65, color: '145, 225, 255', width: 2 });
      }
    }

    /* ---------- 环境粒子生成 ---------- */

    updateAmbient(dt) {
      if (!this.reaction || this.state === 'idle') return;
      const r = this.reaction, w = this.view.w, h = this.view.h, u = this.view.unit;
      const s = clamp(u / 21, 0.65, 1.25);
      const p = this.progress, acc = this.acc, rgb = this.rgb;
      const active = this.state === 'running';
      const ratio = active ? smooth(clamp((p - 0.04) / 0.18)) * (1 - 0.35 * smooth(clamp((p - 0.86) / 0.14))) : 0;
      const tail = this.state === 'complete' ? Math.exp(-this.sinceEnd * 1.7) : 0;
      const take = function (key, rate, fn) {
        if (rate <= 0) return;
        acc[key] = (acc[key] || 0) + rate * dt;
        let guard = 0;
        while (acc[key] >= 1 && guard < 24) { acc[key] -= 1; fn(); guard++; }
        if (acc[key] > 3) acc[key] = 0;
      };

      if (r.id === 'baking') {
        const k = active ? ratio : tail;
        take('bubble', 48 * k, () => {
          this.addBubble(rand(w * 0.31, w * 0.92), h - 12, {
            vy: -rand(42, 104) * s, size: rand(2.6, 7.8) * s, color: rgb.warmBubble,
            life: rand(1.25, 2.25), drag: 0.16, wobble: rand(7, 18) * s
          });
        });
        take('mote', 7 * k, () => {
          this.addMote(rand(w * 0.4, w * 0.82), h - 26, {
            vx: rand(-12, 12) * s, vy: -rand(22, 64) * s, size: rand(1.3, 2.4) * s,
            color: rgb.accent, life: rand(0.8, 1.5), drag: 0.3
          });
        });
      } else if (r.id === 'peroxide') {
        const k = active ? ratio : tail;
        take('bubble', 56 * k, () => {
          this.addBubble(rand(w * 0.16, w * 0.92), h - 12, {
            vy: -rand(45, 118) * s, size: rand(2.2, 7.4) * s,
            color: Math.random() < 0.35 ? rgb.white : rgb.blueBubbleL,
            life: rand(1.25, 2.25), drag: 0.15, wobble: rand(5, 15) * s
          });
        });
        take('mote', 6 * k, () => {
          this.addMote(rand(w * 0.48, w * 0.92), rand(h * 0.35, h * 0.78), {
            vx: rand(-10, 12) * s, vy: -rand(12, 42) * s, size: rand(1.4, 2.6) * s,
            color: rgb.accent, life: rand(0.8, 1.5), drag: 0.25
          });
        });
      } else if (r.id === 'magnesium') {
        const k = active ? Math.max(0.35, ratio) : tail * 0.8;
        take('spark', (active ? 62 : 12) * k, () => {
          const ang = rand(0, TAU), sp = rand(55, 245) * s;
          const col = Math.random() < 0.45 ? rgb.white : (Math.random() < 0.55 ? rgb.accent : rgb.accent2);
          this.addSpark(rand(w * 0.3, w * 0.72), rand(h * 0.32, h * 0.68), {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 28 * s, size: rand(1.2, 2.7) * s,
            color: col, life: rand(0.42, 0.95), gravity: 125 * s, drag: 0.8
          });
        });
        take('mote', 14 * k, () => {
          this.addMote(rand(w * 0.22, w * 0.8), rand(h * 0.3, h * 0.76), {
            vx: rand(-22, 22) * s, vy: -rand(8, 46) * s, size: rand(1.4, 3) * s,
            color: Math.random() < 0.5 ? rgb.white : rgb.accent, life: rand(0.7, 1.5), drag: 0.4
          });
        });
      } else if (r.id === 'copper') {
        const k = active ? ratio : tail;
        take('sparkle', 7 * k, () => {
          this.addParticle({
            kind: 'sparkle', x: rand(w * 0.55, w * 0.94), y: rand(h * 0.28, h * 0.78),
            vx: rand(-8, 8) * s, vy: -rand(5, 22) * s, size: rand(3.1, 6.2) * s,
            color: Math.random() < 0.55 ? rgb.accent2 : rgb.accent,
            life: rand(0.65, 1.25), drag: 0.25, twinkle: rand(0, TAU)
          });
        });
        take('mote', 5 * k, () => {
          this.addMote(rand(w * 0.15, w * 0.9), rand(h * 0.3, h * 0.8), {
            vx: rand(-9, 9) * s, vy: -rand(8, 24) * s, size: rand(1.2, 2.2) * s,
            color: Math.random() < 0.5 ? rgb.accent : rgb.accent2, life: rand(0.9, 1.7), drag: 0.2
          });
        });
      } else if (r.id === 'methane') {
        const k = active ? ratio : (this.state === 'complete' ? 0.52 : 0);
        const lean = this.bonus.mode === 'lean' && this.bonus.active;
        take('ember', (lean ? 17 : 13) * k, () => {
          this.addSpark(rand(w * 0.28, w * 0.74), h - 28, {
            vx: rand(-13, 13) * s, vy: -rand(26, 68) * s, size: rand(1.1, 2.2) * s,
            color: lean ? rgb.warmEmber : rgb.blueEmber, life: rand(0.7, 1.5),
            gravity: -18 * s, drag: 0.35
          });
        });
        if (lean) {
          take('leanSmoke', 15 * k, () => {
            this.addParticle({
              kind: 'smoke', x: rand(w * 0.28, w * 0.74), y: h - 38,
              vx: rand(-12, 12) * s, vy: -rand(20, 45) * s, size: rand(8, 16) * s,
              color: '78, 79, 83', life: rand(1.5, 2.5), drag: 0.15, alpha: 0.28
            });
          });
          take('leanSoot', 24 * k, () => {
            this.addParticle({
              kind: 'soot', x: rand(w * 0.28, w * 0.74), y: h - 40,
              vx: rand(-22, 22) * s, vy: -rand(26, 72) * s, size: rand(1.3, 3.1) * s,
              color: '38, 34, 31', life: rand(1.05, 1.85), gravity: -15 * s, drag: 0.3
            });
          });
        }
      } else if (r.id === 'electrolysis') {
        const k = active ? ratio : tail;
        take('bubbleL', 24 * k, () => {
          this.addBubble(w * 0.065 + rand(-2, 2), rand(h * 0.42, h * 0.86), {
            vy: -rand(28, 72) * s, size: rand(2.1, 4.8) * s, color: rgb.blueBubbleL,
            life: rand(1.2, 2.1), drag: 0.14, wobble: rand(6, 14) * s, wobbleFreq: rand(2.2, 4)
          });
        });
        take('bubbleR', 13 * k, () => {
          this.addBubble(w * 0.935 + rand(-2, 2), rand(h * 0.43, h * 0.86), {
            vy: -rand(28, 66) * s, size: rand(2.1, 4.8) * s, color: rgb.blueBubbleR,
            life: rand(1.2, 2.1), drag: 0.14, wobble: rand(6, 14) * s, wobbleFreq: rand(2.2, 4)
          });
        });
        take('mote', 8 * k, () => {
          const left = Math.random() < 0.5;
          this.addMote(left ? w * 0.065 : w * 0.935, rand(h * 0.38, h * 0.86), {
            vx: rand(-8, 8) * s, vy: -rand(16, 42) * s, size: rand(1.3, 2.3) * s,
            color: left ? rgb.accent : rgb.accent2, life: rand(0.7, 1.4), drag: 0.3
          });
        });
      }

      if (this.bonusFx) {
        const fx = this.bonusFx;
        const env = this.bonusEnv();
        if (env > 0.01) {
          if (fx.mode === 'splint') {
            const tip = this.splintTip();
            take('fxSpark', 58 * env, () => {
              const ang = rand(-Math.PI * 0.95, Math.PI * 0.25);
              const sp = rand(30, 155) * s;
              this.addSpark(tip.x, tip.y, {
                vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 18 * s, size: rand(1.2, 2.7) * s,
                color: Math.random() < 0.4 ? rgb.white : (Math.random() < 0.5 ? rgb.accent : '255, 184, 91'),
                life: rand(0.45, 1), gravity: 105 * s, drag: 0.9
              });
            });
            take('fxMote', 12 * env, () => {
              this.addMote(tip.x + rand(-10, 10) * s, tip.y + rand(-10, 10) * s, {
                vx: rand(-20, 20) * s, vy: rand(-45, -8) * s, size: rand(1.5, 2.8) * s,
                color: rgb.accent, life: rand(0.7, 1.3), drag: 0.3
              });
            });
          } else if (fx.mode === 'lime') {
            take('fxPrecip', 44 * env, () => {
              this.addParticle({
                kind: 'precipitate', x: rand(w * 0.2, w * 0.92), y: rand(h * 0.5, h * 0.84),
                vx: rand(-10, 10) * s, vy: rand(4, 24) * s, size: rand(1.6, 3.6) * s,
                color: rgb.white, life: rand(1.4, 2.5), drag: 0.25, twinkle: rand(0, TAU)
              });
            });
          } else if (fx.mode === 'co2') {
            take('fxSpark', 50 * env, () => {
              const ang = rand(0, TAU), sp = rand(55, 225) * s;
              this.addSpark(w * 0.5 + rand(-w * 0.1, w * 0.1), this.view.midY + rand(-40, 40), {
                vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 25 * s, size: rand(1.2, 2.7) * s,
                color: Math.random() < 0.45 ? rgb.white : (Math.random() < 0.5 ? rgb.accent : '255, 176, 86'),
                life: rand(0.45, 1.05), gravity: 115 * s, drag: 1
              });
            });
            take('fxSmoke', 13 * env, () => {
              this.addParticle({
                kind: 'smoke', x: w * 0.5 + rand(-w * 0.16, w * 0.16), y: this.view.midY + rand(-10, 40),
                vx: rand(-14, 14) * s, vy: -rand(18, 50) * s, size: rand(8, 17) * s,
                color: '78, 74, 72', life: rand(1.1, 2), drag: 0.2, alpha: 0.25
              });
            });
            take('fxSoot', 20 * env, () => {
              this.addParticle({
                kind: 'soot', x: w * 0.5 + rand(-w * 0.15, w * 0.15), y: this.view.midY + rand(-10, 35),
                vx: rand(-24, 24) * s, vy: -rand(20, 60) * s, size: rand(1.4, 3.2) * s,
                color: '34, 31, 29', life: rand(0.8, 1.6), gravity: 10 * s, drag: 0.3
              });
            });
          } else if (fx.mode === 'ignite') {
            const fxX = w * 0.255, fxY = this.view.midY + u * 0.1;
            take('fxSpark', 36 * env, () => {
              const ang = rand(0, TAU), sp = rand(30, 130) * s;
              this.addSpark(fxX + rand(-5, 5) * s, fxY + rand(-8, 8) * s, {
                vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30 * s, size: rand(1.1, 2.4) * s,
                color: Math.random() < 0.45 ? rgb.white : (Math.random() < 0.5 ? '109, 206, 255' : rgb.accent),
                life: rand(0.45, 1), gravity: -12 * s, drag: 0.9
              });
            });
            take('fxMote', 14 * env, () => {
              this.addMote(fxX + rand(-10, 10) * s, fxY + rand(-16, 4) * s, {
                vx: rand(-14, 14) * s, vy: -rand(22, 50) * s, size: rand(1.4, 2.6) * s,
                color: '138, 224, 255', life: rand(0.6, 1.25), drag: 0.25
              });
            });
          }
        }
      }
    }

    /* ---------- 基础绘制 ---------- */

    draw() {
      if (!this.reaction || !this.view.w) return;
      const ctx = this.ctx, view = this.view;
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      ctx.clearRect(0, 0, view.w, view.h);

      this.drawBackdrop(ctx);
      this.drawReactionProps(ctx);
      this.drawZoneFrame(ctx);
      this.drawBonds(ctx);
      this.drawAtoms(ctx);
      this.drawFormulaLabels(ctx);
      this.drawFrontFx(ctx);
      this.drawHud(ctx);
    }

    drawBackdrop(ctx) {
      const { w, h, unit } = this.view;
      const r = this.reaction;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#102a24');
      g.addColorStop(0.48, '#0b211c');
      g.addColorStop(1, '#071712');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      const active = this.state === 'running';
      const energy = active ? 0.86 + 0.14 * Math.sin(Math.PI * clamp(this.progress)) : (this.state === 'complete' ? 0.7 : 0.48);
      const px = (this.pointer.x - 0.5) * w * 0.16;
      const py = (this.pointer.y - 0.5) * h * 0.14;
      const cx = w * 0.5 + px, cy = h * 0.47 + py;
      const rad = Math.max(w, h) * 0.68;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      let gg = ctx.createRadialGradient(cx, cy, unit, cx, cy, rad);
      gg.addColorStop(0, 'rgba(' + r.glow + ', ' + (0.24 * energy).toFixed(3) + ')');
      gg.addColorStop(0.42, 'rgba(' + r.glow + ', ' + (0.075 * energy).toFixed(3) + ')');
      gg.addColorStop(1, 'rgba(' + r.glow + ', 0)');
      ctx.fillStyle = gg;
      ctx.fillRect(0, 0, w, h);

      gg = ctx.createRadialGradient(w * 0.09 + px, h * 0.28 + py, 2, w * 0.09, h * 0.28, w * 0.5);
      gg.addColorStop(0, 'rgba(' + this.rgb.accent + ', ' + (0.085 * energy).toFixed(3) + ')');
      gg.addColorStop(1, 'rgba(' + this.rgb.accent + ', 0)');
      ctx.fillStyle = gg;
      ctx.fillRect(0, 0, w, h);
      gg = ctx.createRadialGradient(w * 0.94, h * 0.78, 2, w * 0.94, h * 0.78, w * 0.46);
      gg.addColorStop(0, 'rgba(' + this.rgb.accent2 + ', ' + (0.07 * energy).toFixed(3) + ')');
      gg.addColorStop(1, 'rgba(' + this.rgb.accent2 + ', 0)');
      ctx.fillStyle = gg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      /* 点阵：实验室坐标纸的感觉 */
      ctx.save();
      ctx.fillStyle = 'rgba(246, 241, 226, 0.075)';
      const gap = w < 520 ? 27 : 31;
      for (let x = 16; x < w; x += gap) {
        for (let y = 15; y < h; y += gap) {
          ctx.beginPath();
          ctx.arc(x, y, w < 520 ? 0.85 : 1, 0, TAU);
          ctx.fill();
        }
      }
      /* 淡淡的大轨道弧线 */
      ctx.strokeStyle = 'rgba(248, 245, 235, 0.045)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.5, Math.min(w, h) * 0.47, Math.min(w, h) * 0.33, -0.24, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.5, Math.min(w, h) * 0.6, Math.min(w, h) * 0.41, 0.36, 0, TAU);
      ctx.stroke();
      ctx.restore();

      /* 缓慢漂浮的微尘 */
      ctx.save();
      for (let i = 0; i < 18; i++) {
        const bx = frac(Math.sin(i * 127.13 + 4.1) * 43758.5453) * w;
        const by = frac(Math.sin(i * 311.73 + 1.7) * 19642.349) * h;
        const yy = ((by - this.time * (0.003 + 0.004 * frac(i * 0.37))) % h + h) % h;
        const a = 0.07 + 0.05 * (0.5 + 0.5 * Math.sin(this.time * 0.001 + i * 1.8));
        ctx.fillStyle = 'rgba(248, 244, 230, ' + a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(bx, yy, 0.8 + (i % 3) * 0.35, 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      /* 底部渐暗，托住画面 */
      const vg = ctx.createLinearGradient(0, h * 0.78, 0, h);
      vg.addColorStop(0, 'rgba(4, 15, 12, 0)');
      vg.addColorStop(1, 'rgba(4, 14, 11, 0.5)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, h * 0.78, w, h * 0.22);
    }

    /* ---------- 反应器皿 / 专属布景 ---------- */

    splintTip() {
      return { x: this.view.w * 0.255, y: this.view.midY + this.view.unit * 0.15 };
    }

    drawReactionProps(ctx) {
      const { w, h, unit, midY } = this.view;
      const r = this.reaction;
      const p = this.state === 'idle' ? 0 : this.progress;
      if (r.id === 'copper') {
        this.drawBeaker(ctx, w, h, p);
      } else if (r.id === 'peroxide') {
        this.drawCatalyst(ctx, w, h);
      } else if (r.id === 'electrolysis') {
        this.drawElectrodes(ctx, w, h);
      }
      if (r.id === 'methane') {
        const strength = this.state === 'idle' ? 0 : (this.state === 'complete' ? 1 : smooth(clamp(p / 0.1)));
        const lean = !!(this.bonus.active && this.bonus.mode === 'lean');
        this.drawFlameRow(ctx, w, h, lean, strength);
      }
      if (this.bonusFx) {
        const fx = this.bonusFx, env = this.bonusEnv();
        if (fx.mode === 'splint') {
          this.drawSplintStick(ctx, env);
        } else if (fx.mode === 'ignite') {
          const igX = w * 0.255, igY = midY + unit * 0.4;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const glow = ctx.createRadialGradient(igX, igY - unit, 1, igX, igY - unit, unit * 4.4);
          glow.addColorStop(0, 'rgba(112, 200, 255, ' + (0.24 * env).toFixed(3) + ')');
          glow.addColorStop(1, 'rgba(112, 200, 255, 0)');
          ctx.fillStyle = glow;
          ctx.fillRect(igX - unit * 5, igY - unit * 6, unit * 10, unit * 10);
          this.drawFlameShape(ctx, igX, igY, unit * 0.58, unit * 2.05 * (env * 0.75 + 0.25), this.time * 0.0075, false, 0.95 * env);
          this.drawFlameShape(ctx, igX - unit * 0.55, igY, unit * 0.32, unit * 1.25, this.time * 0.0085 + 1.7, false, 0.65 * env);
          ctx.restore();
        }
      }
    }

    drawBeaker(ctx, w, h, p) {
      const x = w * 0.045, y = 68, bw = w * 0.91, bh = h - y - 12;
      const rad = Math.min(24, w * 0.04);
      const shift = smooth(clamp(p / 0.86));
      const r1 = Math.round(lerp(82, 112, shift));
      const g1 = Math.round(lerp(122, 196, shift));
      const b1 = Math.round(lerp(246, 188, shift));
      const lt = y + bh * 0.2;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x + 3, lt);
      ctx.lineTo(x + 3, y + bh - rad);
      ctx.quadraticCurveTo(x + 3, y + bh, x + 3 + rad, y + bh);
      ctx.lineTo(x + bw - rad, y + bh);
      ctx.quadraticCurveTo(x + bw, y + bh, x + bw, y + bh - rad);
      ctx.lineTo(x + bw, lt);
      ctx.closePath();
      const lg = ctx.createLinearGradient(0, lt, 0, y + bh);
      lg.addColorStop(0, 'rgba(' + r1 + ', ' + g1 + ', ' + b1 + ', 0.085)');
      lg.addColorStop(1, 'rgba(' + r1 + ', ' + g1 + ', ' + b1 + ', 0.2)');
      ctx.fillStyle = lg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(' + Math.min(r1 + 60, 255) + ', ' + Math.min(g1 + 50, 255) + ', 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 6, lt);
      ctx.lineTo(x + bw - 6, lt);
      ctx.stroke();
      /* 烧杯玻璃轮廓 */
      ctx.strokeStyle = 'rgba(225, 241, 255, 0.15)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x + 1, y + 10);
      ctx.lineTo(x + 1, y + bh - rad);
      ctx.quadraticCurveTo(x + 1, y + bh - 1, x + 1 + rad, y + bh - 1);
      ctx.lineTo(x + bw - 1 - rad, y + bh - 1);
      ctx.quadraticCurveTo(x + bw - 1, y + bh - 1, x + bw - 1, y + bh - rad);
      ctx.lineTo(x + bw - 1, y + 10);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(225, 241, 255, 0.17)';
      ctx.beginPath();
      ctx.moveTo(x - 2, y + 7);
      ctx.lineTo(x + bw + 2, y + 7);
      ctx.stroke();
      /* 高光 */
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 10, y + 34);
      ctx.lineTo(x + 10, y + bh - 36);
      ctx.stroke();
      ctx.restore();
    }

    drawCatalyst(ctx, w, h) {
      const s = clamp(w / 430, 0.78, 1.2);
      const cx = w * 0.115 - 10 * s, cy = h - 25;
      const pebbles = [
        [0, 0, 7], [13, 2, 6], [24, -2, 8], [37, 3, 5], [6, -9, 5], [19, -7, 7],
        [31, -6, 4], [46, -1, 3.5], [-10, 4, 4], [28, 5, 4], [11, 6, 3.4]
      ];
      ctx.save();
      ctx.shadowColor = 'rgba(174, 133, 237, 0.36)';
      ctx.shadowBlur = 12;
      pebbles.forEach(function (p, i) {
        const x = cx + p[0] * s, y = cy + p[1] * s, r = p[2] * s;
        ctx.fillStyle = i % 3 === 0 ? '#1c1729' : '#282037';
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.82, (i * 0.8) % 1 - 0.5, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(207, 178, 248, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(235, 216, 255, 0.24)';
        ctx.lineWidth = Math.max(1, r * 0.15);
        ctx.beginPath();
        ctx.arc(x - r * 0.18, y - r * 0.15, r * 0.5, Math.PI * 1.05, Math.PI * 1.6);
        ctx.stroke();
        ctx.shadowBlur = 12;
      });
      ctx.restore();
      ctx.save();
      ctx.fillStyle = 'rgba(228, 217, 244, 0.5)';
      ctx.font = '500 ' + (w < 520 ? 8.5 : 9.5) + 'px "DM Mono", "Noto Sans SC", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('MnO₂ · 催化剂', cx + 56 * s, cy - 1);
      ctx.restore();
    }

    drawElectrodes(ctx, w, h) {
      const lx = w * 0.065, rx = w * 0.935;
      const ew = clamp(w * 0.018, 7, 12);
      const topY = h * 0.37, bottomY = h - 24, wireY = h - 11;
      const p = this.state === 'idle' ? 0 : this.progress;
      const active = this.state === 'running';
      const pulse = active ? 0.6 + 0.4 * Math.sin(Math.PI * clamp(p)) : (this.state === 'complete' ? 0.45 : 0.25);
      ctx.save();
      ctx.strokeStyle = 'rgba(126, 231, 212, ' + (0.16 + 0.14 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx, bottomY);
      ctx.quadraticCurveTo(lx, wireY, lx + 12, wireY);
      ctx.lineTo(rx - 12, wireY);
      ctx.quadraticCurveTo(rx, wireY, rx, bottomY);
      ctx.stroke();

      /* 导线里缓缓流动的“电流” */
      if (this.state !== 'idle') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const t = frac(this.time * 0.00022 + i / 3);
          const x = lerp(lx + 16, rx - 16, t);
          const a = Math.sin(Math.PI * t) * pulse;
          ctx.fillStyle = 'rgba(143, 242, 219, ' + (0.8 * a).toFixed(3) + ')';
          ctx.shadowColor = 'rgba(127, 230, 209, 0.9)';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(x, wireY, 2, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }

      [lx, rx].forEach(function (x, idx) {
        const bg = ctx.createLinearGradient(x - ew / 2, 0, x + ew / 2, 0);
        if (idx === 0) {
          bg.addColorStop(0, '#e4f0ed'); bg.addColorStop(0.38, '#adc6c7'); bg.addColorStop(0.7, '#6d8f95'); bg.addColorStop(1, '#c3d8d6');
        } else {
          bg.addColorStop(0, '#e7e4d2'); bg.addColorStop(0.38, '#b8b8a4'); bg.addColorStop(0.7, '#868c7e'); bg.addColorStop(1, '#d4d2bd');
        }
        rr(ctx, x - ew / 2, topY, ew, bottomY - 9 - topY, ew / 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x - ew * 0.13, topY + 8);
        ctx.lineTo(x - ew * 0.13, bottomY - 22);
        ctx.stroke();
      });

      /* 电极标签 */
      const isCompact = w < 520;
      this.drawPill(ctx, '− 阴极', lx + 9, topY - 16, {
        font: '500 ' + (isCompact ? 8.5 : 9.5) + 'px "Noto Sans SC", sans-serif',
        padX: 7, h: 21, bg: 'rgba(8, 24, 20, 0.72)', fg: 'rgba(238, 247, 238, 0.8)',
        border: 'rgba(127, 230, 209, 0.28)'
      });
      this.drawPill(ctx, '＋ 阳极', rx - 9, topY - 16, {
        font: '500 ' + (isCompact ? 8.5 : 9.5) + 'px "Noto Sans SC", sans-serif',
        padX: 7, h: 21, bg: 'rgba(8, 24, 20, 0.72)', fg: 'rgba(238, 247, 238, 0.8)',
        border: 'rgba(205, 243, 106, 0.27)'
      });
      ctx.restore();
    }

    drawFlameRow(ctx, w, h, lean, strength) {
      if (strength <= 0.01) return;
      const u = this.view.unit;
      const baseY = h - 10;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 5; i++) {
        const x = w * (0.28 + i * 0.11);
        const phase = i * 1.73 + 1.1;
        const hgt = u * (2.65 + 0.36 * Math.sin(this.time * 0.007 + phase)) * (lean ? 1.24 : 1);
        const hw = u * (lean ? 0.86 : 0.7);
        this.drawFlameShape(ctx, x, baseY, hw, hgt * (0.35 + 0.65 * strength), this.time * 0.006 + phase, lean, 0.92 * strength);
      }
      /* 台面映出的微光：径向渐变，柔和散开 */
      const glowH = u * 4.8;
      const gl = ctx.createRadialGradient(w * 0.5, baseY, 2, w * 0.5, baseY, w * 0.48);
      if (lean) {
        gl.addColorStop(0, 'rgba(255, 162, 76, ' + (0.14 * strength).toFixed(3) + ')');
        gl.addColorStop(1, 'rgba(255, 162, 76, 0)');
      } else {
        gl.addColorStop(0, 'rgba(72, 142, 255, ' + (0.17 * strength).toFixed(3) + ')');
        gl.addColorStop(1, 'rgba(72, 142, 255, 0)');
      }
      ctx.fillStyle = gl;
      ctx.fillRect(0, baseY - glowH, w, glowH);
      ctx.restore();
    }

    drawFlameShape(ctx, x, baseY, hw, fh, phase, lean, opacity) {
      if (fh <= 0 || hw <= 0) return;
      const sway = Math.sin(phase * 1.3) * hw * 0.7;
      const tipX = x + sway;
      ctx.save();
      ctx.globalAlpha = opacity * ctx.globalAlpha;
      const grad = ctx.createLinearGradient(0, baseY, 0, baseY - fh);
      if (lean) {
        grad.addColorStop(0, 'rgba(255, 142, 34, 0.9)');
        grad.addColorStop(0.52, 'rgba(255, 186, 65, 0.56)');
        grad.addColorStop(1, 'rgba(255, 108, 38, 0)');
      } else {
        grad.addColorStop(0, 'rgba(55, 135, 255, 0.9)');
        grad.addColorStop(0.5, 'rgba(78, 190, 255, 0.56)');
        grad.addColorStop(1, 'rgba(86, 150, 255, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x - hw, baseY);
      ctx.bezierCurveTo(x - hw * 1.05, baseY - fh * 0.28, x - hw * 0.55 + sway * 0.4, baseY - fh * 0.58, tipX, baseY - fh);
      ctx.bezierCurveTo(x + hw * 0.5 + sway * 0.5, baseY - fh * 0.55, x + hw * 0.95, baseY - fh * 0.26, x + hw, baseY);
      ctx.quadraticCurveTo(x, baseY + hw * 0.25, x - hw, baseY);
      ctx.fill();

      ctx.translate(x, baseY);
      ctx.scale(0.52, 0.62);
      ctx.translate(-x, -baseY);
      const grad2 = ctx.createLinearGradient(0, baseY, 0, baseY - fh);
      if (lean) {
        grad2.addColorStop(0, 'rgba(255, 232, 156, 0.92)');
        grad2.addColorStop(0.55, 'rgba(255, 204, 96, 0.5)');
        grad2.addColorStop(1, 'rgba(255, 170, 80, 0)');
      } else {
        grad2.addColorStop(0, 'rgba(190, 238, 255, 0.94)');
        grad2.addColorStop(0.55, 'rgba(126, 219, 255, 0.5)');
        grad2.addColorStop(1, 'rgba(180, 230, 255, 0)');
      }
      ctx.fillStyle = grad2;
      ctx.beginPath();
      ctx.moveTo(x - hw, baseY);
      ctx.bezierCurveTo(x - hw * 1.05, baseY - fh * 0.28, x - hw * 0.55 + sway * 0.4, baseY - fh * 0.58, tipX, baseY - fh);
      ctx.bezierCurveTo(x + hw * 0.5 + sway * 0.5, baseY - fh * 0.55, x + hw * 0.95, baseY - fh * 0.26, x + hw, baseY);
      ctx.quadraticCurveTo(x, baseY + hw * 0.25, x - hw, baseY);
      ctx.fill();
      ctx.restore();
    }

    drawSplintStick(ctx, env) {
      const tip = this.splintTip();
      const w = this.view.w, h = this.view.h, u = this.view.unit;
      const end = { x: w * 0.028, y: h - 38 };
      ctx.save();
      ctx.globalAlpha = env;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#b98c60';
      ctx.lineWidth = Math.max(5, u * 0.27);
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 238, 204, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tip.x + u * 0.1, tip.y + u * 0.08);
      ctx.lineTo(end.x + u * 0.1, end.y + u * 0.08);
      ctx.stroke();
      /* 木条前端烧焦的部分 */
      ctx.strokeStyle = '#2d231f';
      ctx.lineWidth = Math.max(5, u * 0.27);
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(tip.x + u * 0.52, tip.y + u * 0.21);
      ctx.stroke();
      ctx.restore();
    }

    /* ---------- 区域标题、箭头、化学键 ---------- */

    drawZoneFrame(ctx) {
      const { w, h, unit, top, bottom, midY, compact } = this.view;
      const accent = this.reaction.accent;

      const head = (cn, en, startX, align) => {
        ctx.save();
        ctx.textBaseline = 'middle';
        ctx.font = (compact ? '600 11.5px' : '600 12.5px') + ' "Noto Sans SC", sans-serif';
        const cw = ctx.measureText(cn).width;
        ctx.font = '500 ' + (compact ? 8.5 : 9.5) + 'px "DM Mono", monospace';
        const ew = ctx.measureText(en).width;
        const totalW = 4 + 8 + cw + 8 + ew;
        let x = align === 'right' ? startX - totalW : startX;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(x + 2.5, 26, 2.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 244, 233, 0.88)';
        ctx.textAlign = 'left';
        ctx.font = (compact ? '600 11.5px' : '600 12.5px') + ' "Noto Sans SC", sans-serif';
        ctx.fillText(cn, x + 12, 26);
        ctx.fillStyle = 'rgba(248, 244, 233, 0.43)';
        ctx.font = '500 ' + (compact ? 8.5 : 9.5) + 'px "DM Mono", monospace';
        ctx.fillText(en, x + 12 + cw + 8, 26.5);
        ctx.restore();
      };
      head('反应物', 'REACTANTS', compact ? 15 : 19, 'left');
      head('生成物', 'PRODUCTS', w - (compact ? 15 : 19), 'right');

      /* 待反应时，给空着的生成物一侧一个轻盈的占位提示 */
      if (this.state === 'idle') {
        const gx = w * 0.745;
        const gw = Math.min(w * 0.35, unit * 9.5);
        const gh = Math.min(compact ? 68 : 82, unit * 4.1);
        ctx.save();
        ctx.strokeStyle = 'rgba(248, 244, 232, 0.14)';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 7]);
        rr(ctx, gx - gw / 2, midY - gh / 2, gw, gh, 18);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(248, 244, 232, 0.36)';
        ctx.font = '500 ' + (compact ? 9.8 : 11) + 'px "Noto Sans SC", sans-serif';
        ctx.fillText('新的分子将在这里出现', gx, midY - (compact ? 6 : 8));
        ctx.fillStyle = 'rgba(248, 244, 232, 0.23)';
        ctx.font = '500 ' + (compact ? 7.2 : 8.2) + 'px "DM Mono", monospace';
        ctx.fillText('NEW MOLECULES APPEAR HERE', gx, midY + (compact ? 11 : 14));
        ctx.restore();
      }

      /* 中间分界虚线 */
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 244, 233, 0.105)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 7]);
      ctx.beginPath();
      ctx.moveTo(w * 0.5, top - 4);
      ctx.lineTo(w * 0.5, bottom + 6);
      ctx.stroke();
      ctx.setLineDash([]);

      /* 条件胶囊 */
      const cond = this.reaction.condition;
      ctx.font = '600 ' + (compact ? 10 : 10.8) + 'px "DM Mono", "Noto Sans SC", monospace';
      const tw = ctx.measureText(cond).width;
      const cw = tw + (compact ? 19 : 24), ch = compact ? 23 : 25;
      const pillY = midY - (compact ? 17 : 19);
      ctx.shadowColor = 'rgba(' + this.rgb.accent + ', 0.3)';
      ctx.shadowBlur = 16;
      rr(ctx, w * 0.5 - cw / 2, pillY - ch / 2, cw, ch, ch / 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0e251f';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cond, w * 0.5, pillY + 0.6);

      /* 反应箭头 */
      const ay = midY + (compact ? 11 : 13);
      const aw = Math.min(compact ? 27 : 38, w * 0.095);
      const ax = w * 0.5;
      const running = this.state === 'running';
      ctx.strokeStyle = running ? 'rgba(' + this.rgb.accent + ', 0.8)' : 'rgba(248, 244, 233, 0.48)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ax - aw / 2, ay);
      ctx.lineTo(ax + aw / 2, ay);
      ctx.moveTo(ax + aw / 2 - 5, ay - 5);
      ctx.lineTo(ax + aw / 2, ay);
      ctx.lineTo(ax + aw / 2 - 5, ay + 5);
      ctx.stroke();
      if (running) {
        const t = frac(this.progress * 4.5);
        const dx = lerp(ax - aw / 2, ax + aw / 2, t);
        ctx.fillStyle = accent;
        ctx.shadowColor = accent;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(dx, ay, 2.2, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    drawBond(ctx, a, b, order, alpha, unit, colorOverride) {
      if (alpha <= 0.005) return;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (this.state === 'running') {
        ctx.shadowColor = this.reaction.accent;
        ctx.shadowBlur = unit * 0.5;
      }
      if (order === 'ionic') {
        ctx.strokeStyle = colorOverride || 'rgba(' + this.rgb.accent + ', 0.88)';
        ctx.lineWidth = Math.max(1.7, unit * 0.105);
        ctx.setLineDash([unit * 0.2, unit * 0.25]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else {
        const n = order === 2 ? 2 : 1;
        const sep = unit * 0.13;
        ctx.strokeStyle = colorOverride || 'rgba(248, 243, 231, 0.68)';
        ctx.lineWidth = Math.max(1.9, unit * 0.145);
        for (let i = 0; i < n; i++) {
          const off = n === 1 ? 0 : (i === 0 ? -sep : sep);
          ctx.beginPath();
          ctx.moveTo(a.x + nx * off, a.y + ny * off);
          ctx.lineTo(b.x + nx * off, b.y + ny * off);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    drawBonds(ctx) {
      const p = this.state === 'idle' ? 0 : this.progress;
      const time = this.time, unit = this.view.unit, focus = this.focus;

      if (this.state === 'idle' || this.state === 'running') {
        const baseA = this.state === 'idle' ? 1 : 1 - smooth(clamp((p - 0.21) / 0.2));
        if (baseA > 0.01) {
          this.reaction.reactants.forEach((key, mi) => {
            const def = MOLECULES[key];
            def.bonds.forEach((bond) => {
              const A = def.atoms[bond[0]], B = def.atoms[bond[1]];
              const fa = !focus || A.el === focus || B.el === focus ? 1 : 0.17;
              const a = this.reactantPoint(mi, bond[0], p, time);
              const b = this.reactantPoint(mi, bond[1], p, time);
              this.drawBond(ctx, a, b, bond[2], baseA * fa, unit);
            });
          });
        }
      }

      if (this.state === 'complete' || this.state === 'running') {
        this.reaction.products.forEach((key, mi) => {
          const def = MOLECULES[key];
          const aBase = this.state === 'complete' ? 1 : smooth(clamp((p - (this.pMolArrival[mi] - 0.035)) / 0.12));
          if (aBase <= 0.01) return;
          def.bonds.forEach((bond) => {
            const A = def.atoms[bond[0]], B = def.atoms[bond[1]];
            const fa = !focus || A.el === focus || B.el === focus ? 1 : 0.17;
            const a = this.productPoint(mi, bond[0], p, time);
            const b = this.productPoint(mi, bond[1], p, time);
            this.drawBond(ctx, a, b, bond[2], aBase * fa, unit);
          });
        });
      }
    }

    drawAtom(ctx, x, y, el, atom, unit, opts) {
      const E = ELEMENTS[el];
      const r = unit * E.radius * (opts.scale || 1);
      const alpha = opts.alpha === undefined ? 1 : opts.alpha;
      const glow = opts.glow || 0;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      if (opts.rot) ctx.rotate(opts.rot);

      if (opts.highlight) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 0.006 + (atom.phase || 0));
        ctx.beginPath();
        ctx.arc(0, 0, r + unit * (0.26 + 0.06 * pulse), 0, TAU);
        ctx.strokeStyle = 'rgba(' + this.rgb.accent + ', ' + (0.68 + 0.25 * pulse).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1.6, unit * 0.085);
        ctx.shadowColor = this.reaction.accent;
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      if (glow > 0.01 || opts.highlight) {
        ctx.shadowColor = E.light;
        ctx.shadowBlur = unit * (0.9 + glow * 1.1 + (opts.highlight ? 0.6 : 0));
      }
      const grad = ctx.createRadialGradient(-r * 0.34, -r * 0.4, r * 0.08, 0, 0, r * 1.08);
      grad.addColorStop(0, E.light);
      grad.addColorStop(0.4, E.color);
      grad.addColorStop(1, E.dark);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;

      /* 边缘与高光 */
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineWidth = Math.max(1, unit * 0.05);
      ctx.beginPath();
      ctx.arc(0, 0, r - unit * 0.025, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.lineWidth = Math.max(1.2, r * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, Math.PI * 1.05, Math.PI * 1.36);
      ctx.stroke();

      /* 元素符号 */
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const two = el.length > 1;
      const fontPx = Math.max(9, r * (two ? 0.68 : 0.93));
      ctx.font = '700 ' + fontPx.toFixed(1) + 'px "DM Mono", "Noto Sans SC", sans-serif';
      ctx.fillStyle = E.text;
      ctx.fillText(el, 0, r * 0.055);
      if (atom.charge) {
        ctx.font = '600 ' + Math.max(8, unit * 0.5).toFixed(1) + 'px "DM Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(7, 22, 18, 0.72)';
        ctx.lineWidth = Math.max(2.5, unit * 0.18);
        ctx.strokeText(atom.charge, r * 0.68, -r * 0.68);
        ctx.fillStyle = '#fff8e8';
        ctx.fillText(atom.charge, r * 0.68, -r * 0.68);
      }
      ctx.restore();
    }

    drawAtoms(ctx) {
      const p = this.state === 'idle' ? 0 : this.progress;
      const time = this.time, unit = this.view.unit;
      const states = this.atoms.map((a) => ({ a: a, st: this.atomState(a, time, p) }));
      const focus = this.focus;
      const drawOne = (item, dim, highlight) => {
        this.drawAtom(ctx, item.st.x, item.st.y, item.a.el, item.a, unit, {
          alpha: dim, scale: item.st.scale, glow: item.st.glow, rot: item.st.rot, highlight: highlight
        });
      };
      if (focus) {
        states.forEach(function (it) { if (it.a.el !== focus) drawOne(it, 0.15, false); });
        states.forEach(function (it) { if (it.a.el === focus) drawOne(it, 1, true); });
      } else {
        states.forEach(function (it) { drawOne(it, 1, false); });
      }
    }

    drawPill(ctx, text, cx, cy, opts) {
      opts = opts || {};
      const font = opts.font || '500 10.5px "DM Mono", "Noto Sans SC", monospace';
      const padX = opts.padX === undefined ? 8 : opts.padX;
      const h = opts.h === undefined ? 21 : opts.h;
      ctx.save();
      if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width;
      const w = tw + padX * 2;
      rr(ctx, cx - w / 2, cy - h / 2, w, h, opts.radius === undefined ? h / 2 : opts.radius);
      ctx.fillStyle = opts.bg || 'rgba(7, 23, 19, 0.68)';
      ctx.fill();
      if (opts.border) {
        ctx.strokeStyle = opts.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = opts.fg || 'rgba(248, 244, 233, 0.86)';
      ctx.fillText(text, cx, cy + 0.5);
      ctx.restore();
      return w;
    }

    drawFormulaLabels(ctx) {
      const p = this.state === 'idle' ? 0 : this.progress;
      const compact = this.view.compact;
      const font = '500 ' + (compact ? 10 : 10.8) + 'px "DM Mono", "Noto Sans SC", monospace';
      let ra = 0, pa = 0;
      if (this.state === 'idle') { ra = 1; pa = 0; }
      else if (this.state === 'running') {
        ra = 1 - smooth(clamp((p - 0.1) / 0.14));
        pa = smooth(clamp((p - 0.84) / 0.1));
      } else { ra = 0; pa = 1; }

      if (ra > 0.01) {
        this.layout.reactants.forEach((slot) => {
          this.drawPill(ctx, MOLECULES[slot.key].label, slot.cx, slot.labelY, {
            font: font, padX: compact ? 6.5 : 8, h: compact ? 19 : 21,
            bg: 'rgba(7, 22, 18, 0.64)', fg: 'rgba(247, 243, 230, 0.84)', border: 'rgba(255, 255, 255, 0.06)', alpha: ra
          });
        });
      }
      if (pa > 0.01) {
        this.layout.products.forEach((slot) => {
          const label = MOLECULES[slot.key].label;
          const isIon = label.indexOf('²') >= 0 && (slot.key === 'cu2' || slot.key === 'fe2');
          this.drawPill(ctx, label, slot.cx, slot.labelY, {
            font: font, padX: compact ? 6.5 : 8, h: compact ? 19 : 21,
            bg: isIon ? 'rgba(7, 22, 18, 0.76)' : 'rgba(7, 22, 18, 0.7)',
            fg: isIon ? 'rgba(' + this.rgb.accent + ', 0.96)' : 'rgba(248, 244, 231, 0.9)',
            border: 'rgba(255, 255, 255, 0.09)', alpha: pa
          });
        });
      }
    }

    /* ---------- 前景：粒子、闪光、叠加层 ---------- */

    drawParticles(ctx) {
      const ps = this.particles;
      if (!ps.length) return;
      const additive = { spark: 1, mote: 1, sparkle: 1 };
      for (let pass = 0; pass < 2; pass++) {
        ctx.save();
        if (pass === 1) ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < ps.length; i++) {
          const p = ps[i];
          if ((!!additive[p.kind]) !== (pass === 1)) continue;
          const lifeT = clamp(p.age / p.life);
          const fade = Math.min(1, p.age / 0.08) * (1 - smooth(clamp((lifeT - 0.65) / 0.35)));
          if (fade <= 0.01) continue;
          ctx.globalAlpha = fade * (p.alpha === undefined ? 1 : p.alpha);
          if (p.kind === 'bubble') {
            const rad = p.size * (0.8 + 0.2 * Math.min(1, p.age * 5));
            ctx.globalAlpha = fade * 0.85;
            ctx.beginPath();
            ctx.arc(p.x, p.y, rad, 0, TAU);
            ctx.fillStyle = 'rgba(' + p.color + ', 0.065)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(' + p.color + ', 0.82)';
            ctx.lineWidth = Math.max(1, rad * 0.22);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(p.x - rad * 0.3, p.y - rad * 0.32, rad * 0.22, 0, TAU);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
            ctx.fill();
          } else if (p.kind === 'spark') {
            const trail = 0.022;
            ctx.strokeStyle = 'rgba(' + p.color + ', 0.96)';
            ctx.lineWidth = p.size;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * trail, p.y - p.vy * trail);
            ctx.stroke();
          } else if (p.kind === 'mote') {
            const tw = 0.68 + 0.32 * Math.sin(p.age * 7 + (p.twinkle || 0));
            ctx.fillStyle = 'rgba(' + p.color + ', ' + (0.84 * tw).toFixed(3) + ')';
            ctx.shadowColor = 'rgba(' + p.color + ', 0.9)';
            ctx.shadowBlur = p.size * 4;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, TAU);
            ctx.fill();
            ctx.shadowBlur = 0;
          } else if (p.kind === 'sparkle') {
            const tw = 0.55 + 0.45 * Math.sin(p.age * 8 + (p.twinkle || 0));
            const s = p.size * tw;
            ctx.strokeStyle = 'rgba(' + p.color + ', 0.95)';
            ctx.lineWidth = Math.max(1.1, p.size * 0.25);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p.x - s, p.y); ctx.lineTo(p.x + s, p.y);
            ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x, p.y + s);
            ctx.stroke();
          } else if (p.kind === 'confetti') {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot || 0);
            ctx.fillStyle = 'rgba(' + p.color + ', 0.95)';
            rr(ctx, -p.size / 2, -p.size * 0.3, p.size, p.size * 0.6, 1.3);
            ctx.fill();
            ctx.restore();
          } else if (p.kind === 'precipitate') {
            const tw = 0.55 + 0.45 * Math.sin(p.age * 6 + (p.twinkle || 0));
            ctx.fillStyle = 'rgba(' + p.color + ', ' + (0.75 * tw).toFixed(3) + ')';
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, TAU);
            ctx.fill();
          } else if (p.kind === 'smoke') {
            const grow = 0.65 + lifeT * 0.85;
            ctx.fillStyle = 'rgba(' + p.color + ', ' + (0.28 * (1 - lifeT * 0.6)).toFixed(3) + ')';
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * grow, 0, TAU);
            ctx.fill();
          } else if (p.kind === 'soot') {
            ctx.fillStyle = 'rgba(' + p.color + ', 0.9)';
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, TAU);
            ctx.fill();
            ctx.strokeStyle = 'rgba(238, 176, 112, 0.22)';
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    drawFrontFx(ctx) {
      const { w, h, unit, midY } = this.view;
      const r = this.reaction;
      const p = this.state === 'idle' ? 0 : this.progress;

      /* 石灰水变浑浊：一层柔白薄雾与白色沉淀 */
      if (this.bonusFx && this.bonusFx.mode === 'lime') {
        const env = this.bonusEnv();
        ctx.save();
        ctx.fillStyle = 'rgba(232, 241, 229, ' + (0.045 * env).toFixed(3) + ')';
        ctx.fillRect(0, 0, w, h);
        const hz = ctx.createRadialGradient(w * 0.58, h * 0.86, 8, w * 0.58, h * 0.86, w * 0.57);
        hz.addColorStop(0, 'rgba(240, 246, 232, ' + (0.3 * env).toFixed(3) + ')');
        hz.addColorStop(0.55, 'rgba(230, 240, 226, ' + (0.1 * env).toFixed(3) + ')');
        hz.addColorStop(1, 'rgba(230, 240, 226, 0)');
        ctx.fillStyle = hz;
        ctx.fillRect(0, h * 0.28, w, h * 0.72);
        ctx.restore();
      }

      /* 镁燃烧：白昼般的闪光（在粒子之后、HUD 之前盖上一层） */
      if (r.id === 'magnesium' && this.state === 'running') {
        const peak = Math.exp(-Math.pow((p - 0.485) / 0.078, 2));
        const pre = Math.exp(-Math.pow((p - 0.35) / 0.09, 2)) * 0.2;
        const f = this.reducedMotion ? 0.34 : 1;
        const amt = clamp((peak + pre) * f, 0, 0.8);
        if (amt > 0.01) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const cx = w * 0.5, cy = midY;
          const rays = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.62);
          rays.addColorStop(0, 'rgba(255, 253, 235, ' + (0.84 * amt).toFixed(3) + ')');
          rays.addColorStop(0.42, 'rgba(229, 255, 165, ' + (0.34 * amt).toFixed(3) + ')');
          rays.addColorStop(1, 'rgba(210, 240, 120, 0)');
          ctx.fillStyle = rays;
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = 'rgba(255, 251, 230, ' + (0.3 * amt).toFixed(3) + ')';
          ctx.fillRect(0, 0, w, h);
          ctx.translate(cx, cy);
          ctx.rotate(this.time * 0.00012);
          ctx.fillStyle = 'rgba(255, 252, 231, ' + (0.11 * amt).toFixed(3) + ')';
          for (let i = 0; i < 12; i++) {
            ctx.rotate(TAU / 12);
            ctx.beginPath();
            ctx.moveTo(0, -4);
            ctx.lineTo(w * 0.36, -unit * 0.7);
            ctx.lineTo(w * 0.36, unit * 0.7);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
      }

      /* CO₂ 灭火测试：一层暗色烟气（其余烟尘由粒子负责） */
      if (this.bonusFx && this.bonusFx.mode === 'co2') {
        const env = this.bonusEnv();
        const sg = ctx.createRadialGradient(w * 0.5, midY, 4, w * 0.5, midY, w * 0.44);
        sg.addColorStop(0, 'rgba(20, 24, 24, ' + (0.28 * env).toFixed(3) + ')');
        sg.addColorStop(1, 'rgba(20, 24, 24, 0)');
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, w, h);
      }

      /* 粒子 */
      this.drawParticles(ctx);

      /* 能量波与完成冲击环 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (this.state === 'running' && p > 0.24 && p < 0.76) {
        const u = (p - 0.24) / 0.52;
        for (let i = 0; i < 2; i++) {
          const uu = clamp(u - i * 0.13);
          if (uu <= 0 || uu >= 1) continue;
          const rad = lerp(unit * 0.6, w * 0.38, easeOut(uu));
          const a = Math.sin(Math.PI * uu) * (i === 0 ? 0.24 : 0.13);
          ctx.strokeStyle = 'rgba(' + this.rgb.accent + ', ' + a.toFixed(3) + ')';
          ctx.lineWidth = i === 0 ? 1.8 : 1;
          ctx.beginPath();
          ctx.arc(w * 0.5, midY, rad, 0, TAU);
          ctx.stroke();
        }
      }
      this.rings.forEach((ring) => {
        const t = clamp(ring.age / ring.life);
        if (t <= 0) return;
        const rad = lerp(ring.r0, ring.r1, easeOut(t));
        const a = Math.pow(1 - t, 1.5) * 0.5;
        ctx.strokeStyle = 'rgba(' + ring.color + ', ' + a.toFixed(3) + ')';
        ctx.lineWidth = ring.width * (1 - t * 0.55);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, rad, 0, TAU);
        ctx.stroke();
      });
      ctx.restore();

      /* 木条前端的辉光 */
      if (this.bonusFx && this.bonusFx.mode === 'splint') {
        const env = this.bonusEnv();
        const tip = this.splintTip();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const gl = ctx.createRadialGradient(tip.x, tip.y, 1, tip.x, tip.y, unit * 4.1);
        gl.addColorStop(0, 'rgba(255, 252, 227, ' + (0.95 * env).toFixed(3) + ')');
        gl.addColorStop(0.22, 'rgba(255, 206, 122, ' + (0.5 * env).toFixed(3) + ')');
        gl.addColorStop(0.6, 'rgba(127, 232, 225, ' + (0.2 * env).toFixed(3) + ')');
        gl.addColorStop(1, 'rgba(127, 232, 225, 0)');
        ctx.fillStyle = gl;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, unit * 4.1, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 252, 234, ' + env.toFixed(3) + ')';
        ctx.shadowColor = 'rgba(255, 220, 150, 0.95)';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, Math.max(3, unit * 0.33), 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      /* 旁观离子的小标签：放在完成反应后空出来的左侧区域 */
      if (this.bonus.active && this.bonus.mode === 'spectator' && this.state === 'complete') {
        const cx = w * 0.255, cy = midY;
        const c = w < 520;
        this.drawPill(ctx, 'SO₄²⁻ · 旁观离子', cx, cy - 14, {
          font: '600 ' + (c ? 10.5 : 11.5) + 'px "Noto Sans SC", sans-serif',
          padX: c ? 10 : 13, h: c ? 26 : 30,
          bg: 'rgba(17, 42, 36, 0.9)', fg: this.reaction.accent,
          border: 'rgba(' + this.rgb.accent + ', 0.45)', alpha: 0.94
        });
        ctx.save();
        ctx.font = '500 ' + (c ? 9 : 9.8) + 'px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(247, 243, 231, 0.58)';
        ctx.fillText('反应前后没有变化', cx, cy + 12);
        ctx.strokeStyle = 'rgba(' + this.rgb.accent + ', 0.28)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.min(w * 0.2, unit * 4.9), 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawHud(ctx) {
      const { w, h, unit, midY, compact } = this.view;
      const r = this.reaction;

      /* 聚焦元素提示 */
      if (this.focus) {
        const el = this.focus, info = ELEMENTS[el];
        const row = r.ledger.find(function (x) { return x.el === el; });
        const count = row ? row.before : 0;
        const text = '聚焦 · ' + info.name + ' ' + el + ' × ' + count;
        ctx.save();
        ctx.font = '600 ' + (compact ? 10 : 10.8) + 'px "Noto Sans SC", sans-serif';
        const tw = ctx.measureText(text).width;
        const pillW = tw + 34, px = w * 0.5 - pillW / 2, py = 39, ph = 24;
        rr(ctx, px, py, pillW, ph, ph / 2);
        ctx.fillStyle = 'rgba(7, 22, 18, 0.88)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(' + this.rgb.accent + ', 0.6)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px + 13, py + ph / 2, 4, 0, TAU);
        ctx.fillStyle = info.color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = 'rgba(248, 244, 233, 0.92)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, px + 24, py + ph / 2 + 0.5);
        ctx.restore();
      }

      /* 实验演示提示（例如带火星木条、石灰水） */
      let caption = null;
      if (this.bonusFx) caption = this.bonusFx.mode;
      else if (this.bonus.active && this.bonus.mode) caption = this.bonus.mode;
      if (caption) {
        const labels = {
          lime: '石灰水变浑浊 · 生成 CaCO₃↓',
          splint: '带火星木条复燃 · O₂ 支持燃烧',
          co2: '镁 + CO₂ → MgO + C · 继续燃烧',
          ignite: 'H₂ 验纯后点燃 · 淡蓝色火焰',
          spectator: 'SO₄²⁻ 没有参与反应 · 旁观离子',
          lean: '缺氧燃烧 · 可能生成 CO 和炭黑'
        };
        const label = labels[caption];
        if (label) {
          ctx.save();
          let fs = compact ? 10.3 : 11.3;
          ctx.font = '600 ' + fs + 'px "Noto Sans SC", sans-serif';
          let tw = ctx.measureText(label).width;
          const maxW = w - 28;
          while (tw + 28 > maxW && fs > 8.5) {
            fs -= 0.4;
            ctx.font = '600 ' + fs.toFixed(1) + 'px "Noto Sans SC", sans-serif';
            tw = ctx.measureText(label).width;
          }
          const pw = Math.min(maxW, tw + 28), ph = compact ? 25 : 27;
          const px = w * 0.5 - pw / 2, py = h - ph - 10;
          ctx.globalAlpha = 0.97;
          rr(ctx, px, py, pw, ph, ph / 2);
          ctx.fillStyle = r.accent;
          ctx.fill();
          ctx.fillStyle = '#0e241e';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, w * 0.5, py + ph / 2 + 0.6);
          ctx.restore();
        }
      }
    }
  }

  window.ReactScene = ReactionScene;
})();
