/*
 * 反应之间 RE:ACT — 页面交互
 * 负责反应选择、实验档案、原子账本、实验手账、安装引导与 PWA 注册。
 */
(function () {
  'use strict';

  const DATA = window.ReactData;
  const REACTIONS = DATA.REACTIONS;
  const ELEMENTS = DATA.ELEMENTS;
  const STORAGE_PROGRESS = 'react-between.progress.v1';
  const STORAGE_MUTED = 'react-between.muted.v1';
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  const ICON_PATHS = {
    kitchen: '<path d="M3.5 11.5h17a8.5 8.5 0 0 1-17 0Z"/><path d="M8.2 11.5c0-2.6 1.8-2.8 1.8-5.3M13.8 11.5c0-2.6 1.8-2.8 1.8-5.3"/><circle cx="18.7" cy="5.2" r=".9" fill="currentColor" stroke="none"/><path d="M7 21h10"/>',
    bottle: '<path d="M9 2.8h6v3.1l1.9 2.2v10.3a2 2 0 0 1-2 2H9.1a2 2 0 0 1-2-2V8.1L9 5.9Z"/><path d="M10.8 13.7h2.4M12 12.5v2.4"/><circle cx="18.8" cy="8" r="1.5"/><circle cx="5.2" cy="14.8" r="1.2"/><circle cx="18.8" cy="19.5" r="1"/>',
    spark: '<path d="M12 2.5c.7 5.7 3.8 8.8 9.5 9.5-5.7.7-8.8 3.8-9.5 9.5-.7-5.7-3.8-8.8-9.5-9.5 5.7-.7 8.8-3.8 9.5-9.5Z"/><path d="M19.5 2.5v3M18 4h3"/>',
    copper: '<path d="M4 7.5h15l-3.2-3.2M20 16.5H5l3.2 3.2"/><circle cx="12" cy="12" r=".9" fill="currentColor" stroke="none"/>',
    flame: '<path d="M12 21c-4 0-6.7-2.7-6.7-6.1 0-3 2.1-5.2 4.4-8 1 2.2 2.1 3.1 3 4.6 1.4-1.8 2.1-3.8 2.3-6.2 3 2.3 4.2 5.5 4.2 8.7C18.7 18.1 16 21 12 21Z"/><path d="M12 21c-1.8 0-3.1-1.4-3.1-3.1 0-1.6 1.1-2.5 2.1-3.7.6 1.1 1.4 1.6 1.9 2.5.7-.7 1.1-1.5 1.3-2.5.9 1.1 1.3 2.4 1.3 3.9 0 1.6-1.4 2.9-3.5 2.9Z"/>',
    energy: '<path d="M12 2.8c-3.1 4.2-5.8 7.2-5.8 11.2a5.8 5.8 0 0 0 11.6 0c0-4-2.7-7-5.8-11.2Z"/><path d="m13 8.4-2.8 4.2H13l-1 3.9 3-5.2h-2.2z"/>'
  };
  const REACTION_ICONS = {
    baking: 'kitchen', peroxide: 'bottle', magnesium: 'spark',
    copper: 'copper', methane: 'flame', electrolysis: 'energy'
  };

  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function iconSvg(name, size) {
    const s = size || 24;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICON_PATHS[name] || ICON_PATHS.spark) + '</svg>';
  }

  function hexToRgbString(hex) {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map(function (c) { return c + c; }).join('') : h;
    const n = parseInt(full, 16);
    return ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255);
  }

  function readStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? fallback : raw;
    } catch (err) { return fallback; }
  }
  function writeStorage(key, value) {
    try { window.localStorage.setItem(key, value); } catch (err) { /* 隐私模式或 file:// 下静默降级 */ }
  }

  function getInitialReactionId() {
    let candidate = null;
    try { candidate = new URLSearchParams(window.location.search).get('r'); } catch (err) { /* ignore */ }
    if (candidate && REACTIONS.some(function (r) { return r.id === candidate; })) return candidate;
    const hash = (window.location.hash || '').replace('#', '');
    if (hash && REACTIONS.some(function (r) { return r.id === hash; })) return hash;
    return 'baking';
  }

  function getSavedProgress() {
    const raw = readStorage(STORAGE_PROGRESS, '[]');
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.filter(function (id) { return REACTIONS.some(function (r) { return r.id === id; }); });
    } catch (err) { /* ignore */ }
    return [];
  }

  const els = {
    header: $('#siteHeader'),
    deck: $('#reactionDeck'),
    lab: $('#lab'),
    stage: $('#stage'),
    canvas: $('#reactionCanvas'),
    canvasWrap: $('#canvasWrap'),
    stageIndex: $('#stageIndex'),
    stageTitle: $('#stageTitle'),
    stageStateText: $('#stageStateText'),
    primaryBtn: $('#primaryBtn'),
    primaryLabel: $('#primaryLabel'),
    bonusBtn: $('#bonusBtn'),
    bonusLabel: $('#bonusLabel'),
    resetBtn: $('#resetBtn'),
    speedBtn: $('#speedBtn'),
    soundToggle: $('#soundToggle'),
    soundState: $('#soundState'),
    journalTrigger: $('#journalTrigger'),
    navJournal: $('#navJournal'),
    journalBadge: $('#journalBadge'),
    installButton: $('#installButton'),
    footerInstall: $('#footerInstall'),
    elementLegend: $('#elementLegend'),
    progressLabel: $('#progressLabel'),
    progressPct: $('#progressPct'),
    progressFill: $('#progressFill'),
    progressTrack: $('#progressTrack'),
    dossierTags: $('#dossierTags'),
    dossierStamp: $('#dossierStamp'),
    dossierTitle: $('#dossierTitle'),
    dossierLead: $('#dossierLead'),
    equationMain: $('#equationMain'),
    equationFoot: $('#equationFoot'),
    equationAtoms: $('#equationAtoms'),
    observationText: $('#observationText'),
    dailyArt: $('#dailyArt'),
    lifeTitle: $('#lifeTitle'),
    lifeText: $('#lifeText'),
    whyText: $('#whyText'),
    rigorText: $('#rigorText'),
    ledgerGrid: $('#ledgerGrid'),
    journalDialog: $('#journalDialog'),
    journalDone: $('#journalDone'),
    journalRing: $('#journalRing'),
    journalHeadline: $('#journalHeadline'),
    journalSummaryText: $('#journalSummaryText'),
    journalList: $('#journalList'),
    resetProgressBtn: $('#resetProgressBtn'),
    installDialog: $('#installDialog'),
    installLead: $('#installLead'),
    installSteps: $('#installSteps'),
    installNowBtn: $('#installNowBtn'),
    installLater: $('#installLater'),
    installSmall: $('#installSmall'),
    toast: $('#toast'),
    toastIcon: $('#toastIcon'),
    toastTitle: $('#toastTitle'),
    toastText: $('#toastText'),
    srLive: $('#srLive')
  };

  const state = {
    currentId: null,
    phase: 'idle',
    progress: 0,
    speed: 1,
    muted: readStorage(STORAGE_MUTED, '0') === '1',
    bonusActive: false,
    bonusToggle: false,
    focusEl: null,
    completed: new Set(getSavedProgress()),
    deferredPrompt: null,
    installed: false,
    installDialogMode: 'instructions',
    lastDialogTrigger: null,
    toastTimer: null,
    progressResetTimer: null
  };

  let lastProgressPct = -1;
  let lastStep = '';
  let audio = null;
  let scene = null;

  const isStandalone = function () {
    try {
      return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    } catch (err) { return false; }
  };
  const scrollMode = function () { return reducedMotionQuery.matches ? 'auto' : 'smooth'; };
  const currentReaction = function () { return REACTIONS.find(function (r) { return r.id === state.currentId; }); };

  /* ---------- 通用界面反馈 ---------- */

  function announce(text) {
    if (!els.srLive) return;
    els.srLive.textContent = '';
    window.setTimeout(function () { els.srLive.textContent = text; }, 40);
  }

  function showToast(title, text, icon, duration) {
    if (!els.toast) return;
    window.clearTimeout(state.toastTimer);
    els.toastTitle.textContent = title || '';
    els.toastText.textContent = text || '';
    els.toastIcon.textContent = icon || '✓';
    els.toast.classList.add('is-visible');
    state.toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('is-visible');
    }, duration || 4800);
  }
  function hideToast() {
    window.clearTimeout(state.toastTimer);
    if (els.toast) els.toast.classList.remove('is-visible');
  }

  function persistProgress() {
    writeStorage(STORAGE_PROGRESS, JSON.stringify(Array.from(state.completed)));
  }

  function syncUrl(id) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('r', id);
      url.hash = '';
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch (err) { /* ignore */ }
  }

  function haptic(pattern) {
    if (state.muted) return;
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (err) { /* ignore */ }
    }
  }

  /* ---------- 卡片、档案与账本渲染 ---------- */

  function buildDeck() {
    els.deck.innerHTML = REACTIONS.map(function (r) {
      return '<button class="reaction-card" type="button" data-reaction="' + r.id + '" aria-pressed="false" style="--card-accent:' + r.accent + '" title="' + r.stageTitle + '">' +
        '<span class="reaction-top"><span class="reaction-num">' + r.index + '</span><span class="reaction-check" aria-hidden="true">✓</span></span>' +
        '<span class="reaction-title">' + r.cardTitle + '</span>' +
        '<span class="reaction-formula">' + r.cardFormula + '</span>' +
        '<span class="reaction-cat">' + r.cardCategory + '</span>' +
        '<span class="reaction-icon" aria-hidden="true">' + iconSvg(REACTION_ICONS[r.id], 16) + '</span>' +
        '<span class="sr-only reaction-done-text" hidden>，已观察</span>' +
        '</button>';
    }).join('');
  }

  function updateDeckUI() {
    $$('.reaction-card', els.deck).forEach(function (btn) {
      const id = btn.dataset.reaction;
      const done = state.completed.has(id);
      const active = id === state.currentId;
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('is-done', done);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const doneText = $('.reaction-done-text', btn);
      if (doneText) doneText.hidden = !done;
    });
  }

  function updateCountsUI() {
    const done = state.completed.size;
    const label = done + '/6';
    if (els.journalBadge) els.journalBadge.textContent = label;
    $$('[data-progress-count]').forEach(function (el) { el.textContent = label; });
  }

  function updateStampUI() {
    if (!els.dossierStamp || !state.currentId) return;
    const done = state.completed.has(state.currentId);
    els.dossierStamp.classList.toggle('is-done', done);
    els.dossierStamp.innerHTML = done ? '<span>已观察</span><small>OBSERVED</small>' : '<span>待观察</span><small>NOT YET</small>';
    els.dossierStamp.setAttribute('aria-label', done ? '已观察' : '尚未观察');
  }

  function updateFocusUI() {
    if (!els.elementLegend) return;
    $$('.el-chip', els.elementLegend).forEach(function (btn) {
      const pressed = !!state.focusEl && btn.dataset.el === state.focusEl;
      btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    });
    els.elementLegend.classList.toggle('has-focus', !!state.focusEl);
  }

  function renderLedgerAndLegend(r) {
    els.ledgerGrid.innerHTML = r.ledger.map(function (row) {
      const E = ELEMENTS[row.el];
      return '<div class="ledger-row">' +
        '<span class="ledger-ball" style="--ball-color:' + E.color + ';--ball-text:' + E.text + '">' + row.el + '</span>' +
        '<span class="ledger-name">' + E.name + '</span>' +
        '<span class="ledger-counts"><b>' + row.before + '</b><i>→</i><b>' + row.after + '</b></span>' +
        '<span class="ledger-check" aria-label="前后相等">✓</span>' +
        '</div>';
    }).join('');

    els.elementLegend.innerHTML = r.ledger.map(function (row) {
      const E = ELEMENTS[row.el];
      return '<button class="el-chip" type="button" data-el="' + row.el + '" aria-pressed="false" style="--ball-color:' + E.color + ';--ball-text:' + E.text + '" title="点击高亮' + E.name + '原子">' +
        '<span class="el-ball" aria-hidden="true">' + row.el + '</span><span>' + E.name + '</span><b>×' + row.before + '</b>' +
        '</button>';
    }).join('');
    updateFocusUI();
  }

  function renderEquation(r) {
    const left = r.equation.left.map(function (t, i) { return (i ? '<span class="op" aria-hidden="true">+</span>' : '') + '<span class="term">' + t + '</span>'; }).join('');
    const right = r.equation.right.map(function (t, i) { return (i ? '<span class="op" aria-hidden="true">+</span>' : '') + '<span class="term">' + t + '</span>'; }).join('');
    els.equationMain.innerHTML = '<div class="eq-row eq-reactants">' + left + '</div>' +
      '<div class="eq-arrow"><span class="eq-cond">' + r.equation.arrow + '</span><span class="eq-arrow-line" aria-hidden="true"></span></div>' +
      '<div class="eq-row eq-products">' + right + '</div>';
    els.equationMain.setAttribute('aria-label', '化学方程式：' + r.eqText);
    els.equationFoot.textContent = r.equationFoot;
    els.equationAtoms.textContent = r.atomTotal + ' 个原子 · 反应前后不变';
  }

  function renderDossier(r) {
    els.dossierTags.innerHTML = '<span class="dossier-tag">' + r.type + '</span><span class="dossier-tag energy">' + r.energy + '</span>';
    els.dossierTitle.textContent = r.title;
    els.dossierLead.textContent = r.lead;
    renderEquation(r);
    els.observationText.textContent = r.observation;
    els.dailyArt.innerHTML = iconSvg(r.dailyIcon, 27);
    els.lifeTitle.textContent = r.lifeTitle;
    els.lifeText.textContent = r.lifeText;
    els.whyText.textContent = r.why;
    els.rigorText.textContent = r.rigor;
    renderLedgerAndLegend(r);
    updateStampUI();
  }

  function updateSpeedUI() {
    const slow = state.speed < 1;
    if (!els.speedBtn) return;
    els.speedBtn.setAttribute('aria-pressed', slow ? 'true' : 'false');
    const speedEl = $('.tool-speed', els.speedBtn);
    const labelEl = $('.tool-label', els.speedBtn);
    if (speedEl) speedEl.textContent = slow ? '1×' : '0.5×';
    if (labelEl) labelEl.textContent = slow ? '恢复速度' : '慢镜头';
    els.speedBtn.title = slow ? '当前为 0.5× 慢镜头，点击恢复 1×' : '切换 0.5× 慢镜头';
  }

  function updateMuteUI() {
    if (!els.soundToggle) return;
    els.soundToggle.classList.toggle('is-muted', state.muted);
    els.soundToggle.setAttribute('aria-pressed', state.muted ? 'false' : 'true');
    els.soundToggle.title = state.muted ? '打开声效' : '关闭声效';
    els.soundState.textContent = state.muted ? '关' : '开';
  }

  function updateProgress(p, phase) {
    const clamped = Math.max(0, Math.min(1, p));
    const pct = Math.round(clamped * 100);
    if (pct !== lastProgressPct) {
      els.progressPct.textContent = pct + '%';
      els.progressFill.style.width = pct + '%';
      els.progressTrack.setAttribute('aria-valuenow', String(pct));
      lastProgressPct = pct;
    }
    let step = 'idle';
    let label = '准备就绪 · 点击按钮开始';
    if (phase === 'running') {
      if (clamped < 0.22) {
        step = 'approach';
        label = '反应启动 · 分子正在靠近';
      } else if (clamped < 0.42) {
        step = 'break';
        label = '旧键断裂中 · 原子准备出发';
      } else if (clamped < 0.72) {
        step = 'move';
        label = '原子重排中 · 寻找新的搭档';
      } else {
        step = 'form';
        label = '新键形成中 · 产物正在就位';
      }
    } else if (phase === 'complete') {
      step = 'done';
      label = '观察完成 · 试试延伸检验';
    }
    if (step !== lastStep) {
      lastStep = step;
      els.stage.dataset.step = step;
      els.progressLabel.textContent = label;
    }
  }

  function updateBonusUI() {
    const r = currentReaction();
    if (!r) return;
    const b = r.bonus;
    if (state.phase !== 'complete') {
      els.bonusBtn.hidden = true;
      els.bonusBtn.disabled = false;
      els.bonusBtn.setAttribute('aria-pressed', 'false');
      els.bonusLabel.textContent = b.label;
      return;
    }
    els.bonusBtn.hidden = false;
    if (b.toggle) {
      els.bonusBtn.disabled = false;
      els.bonusBtn.setAttribute('aria-pressed', state.bonusActive ? 'true' : 'false');
      els.bonusLabel.textContent = state.bonusActive ? b.activeLabel : b.label;
    } else {
      els.bonusBtn.disabled = state.bonusActive;
      els.bonusBtn.setAttribute('aria-pressed', state.bonusActive ? 'true' : 'false');
      els.bonusLabel.textContent = b.label;
    }
  }

  function setPhaseUI(phase) {
    const r = currentReaction();
    if (!r) return;
    state.phase = phase;
    els.stage.dataset.phase = phase;
    els.primaryBtn.disabled = phase === 'running';
    els.primaryBtn.setAttribute('aria-busy', phase === 'running' ? 'true' : 'false');
    els.primaryLabel.textContent = phase === 'idle' ? r.primaryAction : (phase === 'running' ? '反应进行中…' : '再演一次');
    els.stageStateText.textContent = phase === 'idle' ? '等待开始' : (phase === 'running' ? '反应进行中' : '观察完成');
    els.resetBtn.disabled = phase === 'idle';
    updateBonusUI();
  }

  function applyReactionUI(r) {
    els.lab.style.setProperty('--accent', r.accent);
    els.lab.style.setProperty('--accent2', r.accent2);
    els.lab.style.setProperty('--accent-rgb', hexToRgbString(r.accent));
    els.stageIndex.textContent = r.index + ' / 06';
    els.stageTitle.textContent = r.stageTitle;
    els.canvas.setAttribute('aria-label', '微观反应动画：' + r.stageActionHint + '，生成' + r.equation.right.join('、').replace(/<[^>]+>/g, '') + '。' + r.eqText);
    lastProgressPct = -1;
    lastStep = '';
    setPhaseUI('idle');
    updateProgress(0, 'idle');
    updateSpeedUI();
    renderDossier(r);
  }

  /* ---------- 选择与反应控制 ---------- */

  function centerDeckCard(id) {
    const btn = $('.reaction-card[data-reaction="' + id + '"]', els.deck);
    if (!btn) return;
    if (els.deck.scrollWidth <= els.deck.clientWidth + 2) return;
    const dr = els.deck.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    const target = els.deck.scrollLeft + (br.left - dr.left) - (els.deck.clientWidth - br.width) / 2;
    try { els.deck.scrollTo({ left: target, behavior: scrollMode() }); } catch (err) { els.deck.scrollLeft = target; }
  }

  function selectReaction(id, opts) {
    opts = opts || {};
    const r = REACTIONS.find(function (x) { return x.id === id; });
    if (!r) return;
    const same = state.currentId === id;
    if (same && !opts.initial && !opts.force) {
      if (opts.scroll) els.lab.scrollIntoView({ behavior: scrollMode(), block: 'start' });
      return;
    }
    audio.stopReaction();
    if (!opts.initial) audio.ui('select');

    state.currentId = id;
    state.phase = 'idle';
    state.progress = 0;
    state.bonusActive = false;
    state.bonusToggle = false;
    state.focusEl = null;

    scene.load(r);
    scene.setSpeed(state.speed);
    scene.setFocus(null);
    applyReactionUI(r);
    updateDeckUI();
    updateStampUI();
    centerDeckCard(id);
    hideToast();

    if (opts.updateUrl !== false) syncUrl(id);
    document.title = r.stageTitle + '｜' + r.title + ' — 反应之间 RE:ACT';

    if (opts.sound !== false) {
      /* 选择音已由上方 ui('select') 播放 */
    }
    if (opts.scroll) {
      els.lab.scrollIntoView({ behavior: scrollMode(), block: 'start' });
    }
    if (opts.focusPrimary) {
      window.setTimeout(function () { els.primaryBtn.focus({ preventScroll: true }); }, opts.scroll ? 420 : 0);
    }
    if (!opts.initial) announce('已选择：' + r.title + '，' + r.stageTitle + '。' + r.lead);
    if (els.journalDialog.open) fillJournalDialog();
  }

  function startExperiment() {
    const r = currentReaction();
    if (!r || state.phase === 'running') return;
    audio.unlock();
    audio.ui('click');
    audio.stopReaction();

    state.phase = 'running';
    state.progress = 0;
    state.bonusActive = false;
    state.bonusToggle = false;
    state.focusEl = null;
    scene.setFocus(null);
    updateFocusUI();

    if (!scene.start()) {
      state.phase = 'idle';
      setPhaseUI('idle');
      return;
    }
    lastProgressPct = -1;
    lastStep = '';
    setPhaseUI('running');
    updateProgress(0, 'running');
    audio.startReaction(r.id, (r.duration / 1000) / state.speed);
    hideToast();
    announce('反应开始：' + r.stageActionHint + '。');
    haptic(10);
  }

  function resetExperiment(fromButton) {
    const r = currentReaction();
    if (!r) return;
    audio.stopReaction();
    state.phase = 'idle';
    state.progress = 0;
    state.bonusActive = false;
    state.bonusToggle = false;
    state.focusEl = null;
    scene.setFocus(null);
    scene.reset();
    updateFocusUI();
    lastProgressPct = -1;
    lastStep = '';
    setPhaseUI('idle');
    updateProgress(0, 'idle');
    hideToast();
    if (fromButton) audio.ui('click');
    announce('实验已重置。' + r.primaryAction + '。');
  }

  function toggleSpeed() {
    state.speed = state.speed < 1 ? 1 : 0.5;
    scene.setSpeed(state.speed);
    updateSpeedUI();
    audio.ui('toggle');
    announce(state.speed < 1 ? '已切换为 0.5 倍慢镜头。' : '已恢复常规速度。');
  }

  function toggleMute() {
    state.muted = !state.muted;
    writeStorage(STORAGE_MUTED, state.muted ? '1' : '0');
    audio.unlock();
    audio.setMuted(state.muted);
    updateMuteUI();
    if (!state.muted) audio.ui('toggle');
    announce(state.muted ? '声效已关闭。' : '声效已开启。');
  }

  function handleBonus() {
    const r = currentReaction();
    if (!r || state.phase !== 'complete') return;
    const b = r.bonus;
    audio.unlock();
    audio.ui('click');
    if (b.toggle) {
      state.bonusActive = !state.bonusActive;
      state.bonusToggle = state.bonusActive;
      scene.setBonus(b.mode, true, state.bonusActive);
      updateBonusUI();
      audio.bonus(b.mode, true, state.bonusActive);
      if (state.bonusActive) showToast(b.onTitle, b.onText, '✦', 5400);
      else showToast(b.offTitle, b.offText, '✓', 3600);
      announce(state.bonusActive ? b.onTitle : b.offTitle);
    } else {
      state.bonusActive = true;
      scene.setBonus(b.mode, false, true);
      updateBonusUI();
      audio.bonus(b.mode, false, true);
      showToast(b.toastTitle, b.toastText, '✦', 6000);
      announce(b.toastTitle);
    }
    haptic(8);
  }

  /* ---------- 手账 ---------- */

  function fillJournalDialog() {
    if (!els.journalList) return;
    const done = state.completed.size;
    els.journalDone.textContent = String(done);
    els.journalRing.style.setProperty('--p', Math.round((done / REACTIONS.length) * 100) + '%');
    if (done === 0) {
      els.journalHeadline.textContent = '第一枚微观观察印章，等你来盖。';
      els.journalSummaryText.textContent = '完成任意一场反应，就会在这里留下一枚“已观察”印章。进度只保存在当前设备。';
    } else if (done >= REACTIONS.length) {
      els.journalHeadline.textContent = '六场反应，全部观察完成！';
      els.journalSummaryText.textContent = '从厨房到氢能，你已经看过六种原子换搭档的方式。你就是一位微观观察员。';
    } else {
      els.journalHeadline.textContent = '已经收集 ' + done + ' 枚观察印章。';
      els.journalSummaryText.textContent = '还差 ' + (REACTIONS.length - done) + ' 场，就能集齐六枚印章。进度只保存在当前设备。';
    }
    els.journalList.innerHTML = REACTIONS.map(function (r) {
      const isDone = state.completed.has(r.id);
      return '<div class="journal-row' + (isDone ? ' is-done' : '') + '" data-journal-row="' + r.id + '">' +
        '<span class="journal-row-num">' + r.index + '</span>' +
        '<div class="journal-row-main"><b>' + r.cardTitle + '</b><small>' + r.stageTitle + ' · ' + r.eqText + '</small></div>' +
        '<span class="journal-row-state">' + (isDone ? '已观察 ✓' : '待观察') + '</span>' +
        '<button class="journal-go" type="button" data-journal-go="' + r.id + '">' + (isDone ? '再观察' : '去做实验') + '</button>' +
        '</div>';
    }).join('');
    els.resetProgressBtn.dataset.confirm = '0';
    els.resetProgressBtn.textContent = '清空手账进度';
  }

  function openDialog(dialog, trigger) {
    if (!dialog) return;
    state.lastDialogTrigger = trigger || document.activeElement;
    try { dialog.showModal(); } catch (err) { dialog.setAttribute('open', ''); }
    document.body.classList.add('is-dialog-open');
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    try { dialog.close(); } catch (err) { dialog.removeAttribute('open'); }
  }

  function handleDialogClosed() {
    const anyOpen = $$('dialog.sheet-dialog[open]').length > 0;
    document.body.classList.toggle('is-dialog-open', anyOpen);
    if (state.lastDialogTrigger && document.contains(state.lastDialogTrigger)) {
      try { state.lastDialogTrigger.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
    state.lastDialogTrigger = null;
  }

  function resetProgressWithConfirm() {
    if (state.completed.size === 0) {
      showToast('手账还是空的', '完成任意一场反应，就会自动盖上一枚观察印章。', '○', 3200);
      return;
    }
    const btn = els.resetProgressBtn;
    if (btn.dataset.confirm !== '1') {
      btn.dataset.confirm = '1';
      btn.textContent = '再点一次，确认清空';
      window.clearTimeout(state.progressResetTimer);
      state.progressResetTimer = window.setTimeout(function () {
        btn.dataset.confirm = '0';
        btn.textContent = '清空手账进度';
      }, 3600);
      return;
    }
    window.clearTimeout(state.progressResetTimer);
    state.completed.clear();
    persistProgress();
    updateDeckUI();
    updateCountsUI();
    updateStampUI();
    fillJournalDialog();
    showToast('手账已清空', '新的观察随时可以开始。已完成标记已清空，但每个实验仍然可以重看。', '↺', 3800);
  }

  /* ---------- 安装引导 ---------- */

  function manualInstallInstructions() {
    const ua = navigator.userAgent || '';
    let html = '';
    if (window.location.protocol === 'file:') {
      html = '<b>当前是通过本地文件打开的。</b>PWA 安装与离线缓存需要 HTTPS 或 localhost（安全上下文）。请把整个文件夹部署到 HTTPS 静态站点，或在文件夹内运行本地服务器后访问。<br>';
    } else if (!window.isSecureContext) {
      html = '<b>当前页面不是安全上下文（HTTPS 或 localhost）。</b>浏览器不会启用安装与离线缓存，请换用 HTTPS 地址打开。<br>';
    } else if (/MicroMessenger/i.test(ua)) {
      html = '<b>当前在微信内置浏览器中。</b>请点右上角“…”选择“在浏览器中打开”，再按下面步骤安装：<br>';
    }
    if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      html += '<b>iPhone / iPad（Safari）：</b><ol><li>点击浏览器底部的“分享”按钮。</li><li>向下找到并选择“添加到主屏幕”。</li><li>确认名称后点“添加”。</li></ol>';
    } else if (/Android/i.test(ua)) {
      html += '<b>Android 手机：</b><ol><li>点击浏览器右上角的“⋮”菜单。</li><li>选择“安装应用”或“添加到主屏幕”。</li><li>按提示确认安装。</li></ol>';
    } else {
      html += '<b>桌面浏览器（Chrome / Edge）：</b><ol><li>看地址栏右侧，点击“安装”图标，或打开浏览器菜单。</li><li>选择“安装反应之间”或“将此站点作为应用安装”。</li><li>确认后即可从桌面或应用列表启动。</li></ol>';
    }
    return html;
  }

  function fillInstallDialog(mode) {
    state.installDialogMode = mode;
    const steps = els.installSteps;
    if (mode === 'prompt') {
      els.installLead.textContent = '安装后可以从主屏幕直接打开，断网也能做实验。';
      steps.hidden = true;
      steps.innerHTML = '';
      els.installNowBtn.innerHTML = '立即安装 <span aria-hidden="true">→</span>';
      els.installLater.hidden = false;
      els.installLater.textContent = '先随便逛逛';
      els.installNowBtn.disabled = false;
      els.installSmall.hidden = false;
    } else if (mode === 'installed') {
      els.installLead.textContent = '你已经在使用已安装的版本。实验室已经住进这台设备，断网也能继续做实验。';
      steps.hidden = true;
      steps.innerHTML = '';
      els.installNowBtn.innerHTML = '继续实验';
      els.installLater.hidden = true;
      els.installNowBtn.disabled = false;
      els.installSmall.hidden = true;
    } else {
      els.installLead.textContent = '当前浏览器没有弹出一键安装入口，可以按下面的方法手动添加：';
      steps.hidden = false;
      steps.innerHTML = manualInstallInstructions();
      els.installNowBtn.innerHTML = '知道了';
      els.installLater.hidden = true;
      els.installNowBtn.disabled = false;
      els.installSmall.textContent = '小提示：安装后，即使没有网络，六个实验、微观动画与声景仍然可用。';
      els.installSmall.hidden = false;
    }
  }

  function openInstallEntry() {
    audio.unlock();
    audio.ui('click');
    if (isStandalone() || state.installed) {
      fillInstallDialog('installed');
    } else if (state.deferredPrompt) {
      fillInstallDialog('prompt');
    } else {
      fillInstallDialog('instructions');
    }
    openDialog(els.installDialog, document.activeElement);
  }

  async function handleInstallNow() {
    if (state.installDialogMode === 'prompt' && state.deferredPrompt) {
      const promptEvent = state.deferredPrompt;
      state.deferredPrompt = null;
      els.installNowBtn.disabled = true;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        closeDialog(els.installDialog);
        if (choice && choice.outcome === 'accepted') {
          showToast('正在安装…', '确认后，「反应之间」会出现在你的主屏幕或应用列表里。', '↓', 4000);
        } else {
          showToast('没关系，随时可以再安装', '浏览器的“安装应用”或“添加到主屏幕”菜单里通常也能找到入口。', '○', 4200);
        }
      } catch (err) {
        els.installNowBtn.disabled = false;
        fillInstallDialog('instructions');
      }
      return;
    }
    closeDialog(els.installDialog);
  }

  function syncInstalledUI() {
    const installed = isStandalone() || state.installed;
    const label = $('.install-label', els.installButton);
    if (label) label.textContent = installed ? '已安装' : '安装 App';
    if (els.installButton) {
      els.installButton.classList.toggle('is-installed', installed);
      els.installButton.setAttribute('aria-label', installed ? '已安装：反应之间' : '安装 App：把反应之间装到设备');
      els.installButton.title = installed ? '已安装' : '安装到设备';
    }
    if (els.footerInstall) els.footerInstall.textContent = installed ? '已安装' : '安装到手机';
  }

  /* ---------- 事件绑定 ---------- */

  function bindEvents() {
    els.deck.addEventListener('click', function (e) {
      const btn = e.target.closest('.reaction-card');
      if (!btn) return;
      selectReaction(btn.dataset.reaction);
    });

    $$('[data-goto]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        if (e.defaultPrevented) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (e.button !== undefined && e.button !== 0)) return;
        e.preventDefault();
        selectReaction(link.dataset.goto, { scroll: true, force: true, initial: false });
      });
    });

    els.primaryBtn.addEventListener('click', startExperiment);
    els.resetBtn.addEventListener('click', function () { resetExperiment(true); });
    els.speedBtn.addEventListener('click', toggleSpeed);
    els.bonusBtn.addEventListener('click', handleBonus);
    els.soundToggle.addEventListener('click', toggleMute);

    els.elementLegend.addEventListener('click', function (e) {
      const btn = e.target.closest('.el-chip');
      if (!btn) return;
      const el = btn.dataset.el;
      state.focusEl = state.focusEl === el ? null : el;
      scene.setFocus(state.focusEl);
      updateFocusUI();
      audio.ui('click');
      if (state.focusEl) {
        const row = currentReaction().ledger.find(function (x) { return x.el === state.focusEl; });
        announce('聚焦' + ELEMENTS[state.focusEl].name + '原子，共 ' + (row ? row.before : 0) + ' 个。');
      } else {
        announce('已取消元素聚焦。');
      }
    });

    $$('[data-open-journal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        audio.unlock();
        audio.ui('click');
        fillJournalDialog();
        openDialog(els.journalDialog, btn);
      });
    });

    els.journalList.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-journal-go]');
      if (!btn) return;
      const id = btn.dataset.journalGo;
      closeDialog(els.journalDialog);
      if (state.currentId === id) {
        els.lab.scrollIntoView({ behavior: scrollMode(), block: 'start' });
        window.setTimeout(function () { els.primaryBtn.focus({ preventScroll: true }); }, 360);
        if (state.phase !== 'complete') {
          /* 保留未完成状态，用户可继续观察 */
        }
      } else {
        selectReaction(id, { scroll: true, focusPrimary: true, force: true, initial: false });
      }
    });

    els.resetProgressBtn.addEventListener('click', resetProgressWithConfirm);

    $$('[data-close-dialog]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const dialog = document.getElementById(btn.dataset.closeDialog);
        closeDialog(dialog);
      });
    });
    $$('dialog.sheet-dialog').forEach(function (dialog) {
      dialog.addEventListener('click', function (e) {
        if (e.target === dialog) closeDialog(dialog);
      });
      dialog.addEventListener('close', handleDialogClosed);
      dialog.addEventListener('cancel', function () {
        window.setTimeout(handleDialogClosed, 0);
      });
    });

    els.installButton.addEventListener('click', openInstallEntry);
    els.footerInstall.addEventListener('click', openInstallEntry);
    els.installNowBtn.addEventListener('click', handleInstallNow);
    els.installLater.addEventListener('click', function () { closeDialog(els.installDialog); });

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      state.deferredPrompt = e;
      if (els.installButton) els.installButton.classList.add('can-install');
      if (els.installDialog.open && state.installDialogMode === 'instructions') fillInstallDialog('prompt');
    });
    window.addEventListener('appinstalled', function () {
      state.installed = true;
      state.deferredPrompt = null;
      syncInstalledUI();
      if (els.installDialog.open) fillInstallDialog('installed');
      showToast('已安装到设备', '以后可以从主屏幕或应用列表直接打开，离线也能做实验。', '✓', 4600);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if ($$('dialog.sheet-dialog[open]').length) return;
      e.preventDefault();
      const idx = REACTIONS.findIndex(function (r) { return r.id === state.currentId; });
      const next = REACTIONS[(idx + (e.key === 'ArrowRight' ? 1 : -1) + REACTIONS.length) % REACTIONS.length];
      const focusedCard = t && t.closest ? t.closest('.reaction-card') : null;
      selectReaction(next.id, { initial: false });
      const newCard = $('.reaction-card[data-reaction="' + next.id + '"]', els.deck);
      if (newCard) centerDeckCard(next.id);
      if (focusedCard && newCard) newCard.focus({ preventScroll: true });
    });

    window.addEventListener('scroll', updateScrollEffects, { passive: true });
    els.header.classList.toggle('is-scrolled', window.scrollY > 8);
  }

  function updateScrollEffects() {
    const y = window.scrollY || window.pageYOffset || 0;
    if (els.header) els.header.classList.toggle('is-scrolled', y > 8);
    const lifeTop = $('#life') ? $('#life').offsetTop : Infinity;
    const activeLife = window.innerHeight + y > lifeTop + 70;
    $$('.main-nav a.nav-link').forEach(function (a) {
      const isLifeLink = a.getAttribute('href') === '#life';
      a.classList.toggle('is-active', isLifeLink === activeLife);
    });
  }

  /* ---------- PWA ---------- */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js?v=1.0.0', { scope: './' }).catch(function (err) {
        if (window.console && console.warn) console.warn('[RE:ACT] Service worker registration failed:', err);
      });
    });
  }

  /* ---------- 场景回调 ---------- */

  function onProgress(p) {
    if (state.phase !== 'running') return;
    state.progress = p;
    updateProgress(p, 'running');
  }

  function onComplete(id) {
    const r = currentReaction();
    if (!r || r.id !== id) return;
    const wasDone = state.completed.has(id);
    if (!wasDone) {
      state.completed.add(id);
      persistProgress();
    }
    state.bonusActive = false;
    state.bonusToggle = false;
    state.progress = 1;
    lastStep = '';
    setPhaseUI('complete');
    updateProgress(1, 'complete');
    updateDeckUI();
    updateCountsUI();
    updateStampUI();
    fillJournalDialog();
    showToast(
      wasDone ? '实验完成 · 再观察也很棒' : '实验完成 · 已记入实验手账',
      '原子守恒，一个没少。延伸检验「' + r.bonus.label + '」已解锁。',
      '✓',
      5200
    );
    announce(r.title + '反应完成。原子守恒，一个没少。延伸检验' + r.bonus.label + '已解锁。');
    haptic([10, 36, 16]);
  }

  function onBonusEnd() {
    state.bonusActive = false;
    state.bonusToggle = false;
    updateBonusUI();
    announce('延伸检验演示结束。');
  }

  /* ---------- 初始化 ---------- */

  function init() {
    audio = new window.ReactAudio();
    audio.setMuted(state.muted);
    scene = new window.ReactScene(els.canvas, {
      onProgress: onProgress,
      onComplete: onComplete,
      onBonusEnd: onBonusEnd
    });

    buildDeck();
    updateMuteUI();
    syncInstalledUI();
    bindEvents();
    registerServiceWorker();

    const initialId = getInitialReactionId();
    selectReaction(initialId, { initial: true, updateUrl: false });
    updateCountsUI();
    updateScrollEffects();
  }

  init();
})();
