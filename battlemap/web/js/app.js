/* ==========================================================================
   NEBBIA — logica del tavolo
   Pannello DM + schermo giocatori, sincronizzati via SSE.
   ========================================================================== */
(() => {
  'use strict';

  const params = new URLSearchParams(location.search);
  const ROLE = params.get('view') === 'player' ? 'player' : 'dm';
  const DEFAULT_GRID = { px: 70, offsetX: 0, offsetY: 0, feet: 5 };

  document.body.classList.add(ROLE === 'player' ? 'player' : 'dm-mode');
  document.title = ROLE === 'player' ? 'Nebbia — tavolo' : 'Nebbia — pannello DM';

  function clientLog(level, message, extra = {}) {
    try {
      fetch('/api/clientlog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level, message, ...extra }),
        keepalive: true,
      }).catch(() => {});
    } catch (_) { /* nulla */ }
  }

  window.addEventListener('error', (e) => {
    clientLog('error', e.message || 'errore sconosciuto', {
      source: e.filename || '', line: e.lineno || 0, col: e.colno || 0,
      stack: e.error && e.error.stack ? e.error.stack : '',
    });
  });
  window.addEventListener('unhandledrejection', (e) => {
    clientLog('error', `promise: ${String(e.reason)}`, {
      stack: e.reason && e.reason.stack ? e.reason.stack : '',
    });
  });
  clientLog('info', `boot-start ${ROLE}`, { source: location.pathname });

  const $ = (sel) => document.querySelector(sel);
  const stage = $('#stage');
  const canvas = $('#board');
  const ctx = canvas.getContext('2d', { alpha: false });
  const blackoutEl = $('#blackout');
  const bootEl = $('#boot');
  const toastEl = $('#toast');

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'c' + Math.random().toString(36).slice(2));

  const S = {
    maps: [],
    dungeons: [],
    dungeonId: null,
    dungeonDraft: null,
    dungeonModalOpen: false,
    linkMode: null,
    linkSource: null,
    linkDraft: null,
    linkDrag: null,
    linkModalOpen: false,
    gridMove: false,
    gridDrag: null,
    fogRectMode: false,
    fogArea: null,
    sectionDraft: null,
    sectionsModalOpen: false,
    map: null,
    mapId: null,
    mapImg: null,
    imgCache: new Map(),
    fog: null,
    fogCache: new Map(),
    fogOps: {},
    revs: {},
    grids: {},
    tokens: {},
    views: {},
    templates: {},
    tableMode: false,
    tablePx: 70,
    measureTool: null,
    measureDraft: null,
    template: null,
    measureMeters: 6,
    tokenMode: null,
    selectedToken: null,
    dragToken: null,
    gen: {
      open: false,
      job: null,
      config: null,
      poll: 0,
      submitting: false,
      promptTouched: false,
      lastStatus: '',
      batch: null,
    },
    grid: { ...DEFAULT_GRID },
    view: { scale: 1, x: 0, y: 0 },
    fitScale: 1,
    autoFit: true,
    tool: 'reveal',
    pingMode: false,
    brush: 90,
    memory: true,
    dmGhost: true,
    showGrid: true,
    showLabels: true,
    blackout: false,
    ping: null,
    measure: null,
    pointer: { x: 0, y: 0, inside: false },
    paint: null,
    pan: null,
    spaceDown: false,
    connected: false,
    booted: false,
    sseReady: false,
    needs: true,
    clientId: uid(),
    idleTimer: 0,
  };

  let W = 1, H = 1, DPR = 1;

  /* ---------------------------------------------------------------------- */
  /*  API                                                                   */
  /* ---------------------------------------------------------------------- */
  async function getJSON(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${r.status} su ${url}`);
    return r.json();
  }

  async function postJSON(url, body) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    let data = {};
    try { data = await r.json(); } catch (_) { /* ignore */ }
    if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  }

  const api = {
    state: () => getJSON('/api/state'),
    maps: () => getJSON('/api/maps'),
    map: (id) => postJSON('/api/map', { id, source: S.clientId }),
    fog: (mapId, ops) => postJSON('/api/fog', { mapId, ops, source: S.clientId }),
    resetFog: (mapId) => postJSON('/api/fog/reset', { mapId, source: S.clientId }),
    ping: (x, y) => postJSON('/api/ping', { x, y, source: S.clientId }),
    grid: (mapId, grid) => postJSON('/api/grid', { mapId, grid, source: S.clientId }),
    options: (patch) => postJSON('/api/options', {
      ...(typeof patch === 'boolean' ? { grid: patch } : patch), source: S.clientId,
    }),
    views: (mapId, action, payload = {}) => postJSON('/api/views', {
      mapId, action, source: S.clientId, ...payload,
    }),
    focus: (mapId, cx, cy, scale) => postJSON('/api/focus', {
      mapId, cx, cy, scale, source: S.clientId,
    }),
    template: (mapId, template) => postJSON('/api/template', {
      mapId, template, source: S.clientId,
    }),
    blackout: (on) => postJSON('/api/blackout', { on, source: S.clientId }),
    tokens: (action, payload) => postJSON('/api/tokens', {
      mapId: S.mapId, action, source: S.clientId, ...payload,
    }),
    genConfig: () => getJSON('/api/generate'),
    genStatus: (id) => getJSON(`/api/generate/${id}`),
    genSubmit: (body) => postJSON('/api/generate', { ...body, source: S.clientId }),
    genCancel: (id) => postJSON('/api/generate/cancel', { id, source: S.clientId }),
    createDungeon: (title, maps) => postJSON('/api/dungeons', { title, maps, source: S.clientId }),
    deleteDungeon: (id) => postJSON('/api/dungeons/delete', { id, source: S.clientId }),
    travel: (fromMap, toMap, carryAllies, x = null, y = null) => postJSON('/api/dungeon/travel', {
      fromMap, toMap, carryAllies, x, y, source: S.clientId,
    }),
    updateDungeon: (id, links) => postJSON('/api/dungeons/update', {
      id, links, source: S.clientId,
    }),
    updateSections: (id, sections) => postJSON('/api/dungeons/update', {
      id, sections, source: S.clientId,
    }),
    renameMap: (id, title) => postJSON('/api/maps/update', { id, title, source: S.clientId }),
    deleteMap: (id) => postJSON('/api/maps/delete', { id, source: S.clientId }),
  };

  /* ---------------------------------------------------------------------- */
  /*  Utility UI                                                            */
  /* ---------------------------------------------------------------------- */
  let toastTimer = 0;
  function toast(message, ms = 2400) {
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), ms);
  }

  function showConn(text, ok = false) {
    const el = $('#conn');
    el.textContent = text;
    el.classList.toggle('is-ok', ok);
    el.classList.add('is-visible');
  }

  function hideConn() {
    $('#conn').classList.remove('is-visible');
  }

  function invalidate() { S.needs = true; }

  function resetIdle() {
    if (ROLE !== 'player') return;
    document.body.classList.remove('idle');
    clearTimeout(S.idleTimer);
    S.idleTimer = setTimeout(() => document.body.classList.add('idle'), 3200);
  }

  function updateZoom() {
    if (S.tableMode) {
      $('#zoomBadge').textContent = '1:1';
      return;
    }
    const rel = S.fitScale ? (S.view.scale / S.fitScale) * 100 : S.view.scale * 100;
    $('#zoomBadge').textContent = `${Math.round(rel)}%`;
  }

  function tableScale() {
    return S.tablePx / Math.max(16, S.grid.px || 70);
  }

  function updateTableUi() {
    const cb = $('#tableMode');
    if (cb) cb.checked = S.tableMode;
    const px = $('#tablePx');
    if (px && document.activeElement !== px) px.value = String(S.tablePx);
    const fitBtn = $('#fit');
    if (fitBtn) fitBtn.innerHTML = S.tableMode ? 'Centra <kbd>F</kbd>' : 'Adatta <kbd>F</kbd>';
    const pFit = $('#pFit');
    if (pFit) pFit.textContent = S.tableMode ? 'Centra' : 'Adatta';
  }

  function updateGridUi() {
    const cb = $('#gridToggle');
    if (cb) cb.checked = S.showGrid;
    const pb = $('#pGrid');
    if (pb) pb.textContent = S.showGrid ? 'Griglia ✓' : 'Griglia';
  }

  function updateFogStatus() {
    const el = $('#fogStatus');
    if (!el) return;
    const n = S.mapId ? (S.fogOps[S.mapId] || []).length : 0;
    el.textContent = n ? `${n} tratti` : 'pulita';
  }

  function updateTitle() {
    const title = S.map ? S.map.title : 'Nebbia';
    const sub = S.map ? (S.map.subtitle || S.map.theme || 'Tingen City') : 'Tingen City';
    const a = $('#pTitle'); if (a) a.textContent = title;
    const b = $('#pSub'); if (b) b.textContent = sub;
    document.title = `${title} — Nebbia`;
  }

  function applyBlackout() {
    if (ROLE === 'player') {
      blackoutEl.hidden = !S.blackout;
    }
    const btn = $('#blackoutBtn');
    if (btn) btn.innerHTML = S.blackout ? 'Riprendi il tavolo <kbd>B</kbd>' : 'Schermo nero <kbd>B</kbd>';
  }

  function updateBrushUi() {
    $('#brushOut').textContent = `${S.brush} px`;
    $('#brush').value = String(S.brush);
  }

  /* ---------------------------------------------------------------------- */
  /*  Geometria                                                             */
  /* ---------------------------------------------------------------------- */
  function centerAt(cx, cy, scale) {
    S.view.scale = clamp(scale, 0.02, 8);
    S.view.x = W / 2 - cx * S.view.scale;
    S.view.y = H / 2 - cy * S.view.scale;
    S.autoFit = false;
    updateZoom();
    invalidate();
  }

  function fit() {
    if (!S.mapImg) return;
    const iw = S.mapImg.naturalWidth;
    const ih = S.mapImg.naturalHeight;
    const pad = ROLE === 'player' ? 0.985 : 0.95;
    const sc = Math.min(W / iw, H / ih) * pad;
    S.fitScale = sc;
    if (S.tableMode) {
      centerAt(iw / 2, ih / 2, tableScale());
      return;
    }
    S.view.scale = sc;
    S.view.x = (W - iw * sc) / 2;
    S.view.y = (H - ih * sc) / 2;
    S.autoFit = true;
    updateZoom();
    invalidate();
  }

  function applyTableMode(preserveCenter = true) {
    if (!S.mapImg) {
      updateTableUi();
      return;
    }
    if (!S.tableMode) {
      updateTableUi();
      fit();
      return;
    }
    const scale = tableScale();
    let cx = S.mapImg.naturalWidth / 2;
    let cy = S.mapImg.naturalHeight / 2;
    if (preserveCenter && S.view.scale > 0) {
      cx = (W / 2 - S.view.x) / S.view.scale;
      cy = (H / 2 - S.view.y) / S.view.scale;
    }
    centerAt(cx, cy, scale);
    updateTableUi();
  }

  function zoomAt(sx, sy, factor) {
    if (S.tableMode) return;
    const ns = clamp(S.view.scale * factor, 0.04, 8);
    const k = ns / S.view.scale;
    S.view.x = sx - (sx - S.view.x) * k;
    S.view.y = sy - (sy - S.view.y) * k;
    S.view.scale = ns;
    S.autoFit = false;
    updateZoom();
    invalidate();
  }

  function setGridMove(on) {
    S.gridMove = !!on;
    S.gridDrag = null;
    const btn = $('#gridMove');
    if (btn) {
      btn.classList.toggle('is-active', S.gridMove);
      btn.textContent = S.gridMove ? 'Fine spostamento griglia' : 'Sposta griglia a mano';
    }
    if (S.gridMove) {
      S.showGrid = true;
      const toggle = $('#gridToggle');
      if (toggle) toggle.checked = true;
      api.options(S.showGrid).catch(() => {});
    }
    updateCursor();
    invalidate();
    if (S.gridMove) toast('Trascina la mappa per spostare la griglia · Esc per uscire');
  }

  function zoomStep(direction) {
    if (S.tableMode) {
      toast('Scala tavolo attiva: lo zoom è bloccato');
      return;
    }
    zoomAt(W / 2, H / 2, direction > 0 ? 1.25 : 0.8);
  }

  function zoomActual() {
    if (S.tableMode) {
      toast('Scala tavolo attiva: lo zoom è bloccato');
      return;
    }
    const target = 1;
    if (S.view.scale > 0) zoomAt(W / 2, H / 2, target / S.view.scale);
  }

  function toMap(sx, sy) {
    return { x: (sx - S.view.x) / S.view.scale, y: (sy - S.view.y) / S.view.scale };
  }

  function toScreen(x, y) {
    return { x: x * S.view.scale + S.view.x, y: y * S.view.scale + S.view.y };
  }

  function eventPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function roomAt(p) {
    if (!S.map || !Array.isArray(S.map.rooms)) return null;
    for (const r of S.map.rooms) {
      if (!r || typeof r.x !== 'number') continue;
      if (p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h) return r;
    }
    return null;
  }

  /* ---------------------------------------------------------------------- */
  /*  Nebbia — maschere                                                     */
  /* ---------------------------------------------------------------------- */
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  function makeFog(w, h) {
    return {
      w, h,
      explored: makeCanvas(w, h),
      visible: makeCanvas(w, h),
      overlay: makeCanvas(w, h),
      overlayDirty: true,
      opCount: 0,
      rev: 0,
    };
  }

  function softCircle(target, x, y, r, erase, strength = 1) {
    if (!target || !(r > 0)) return;
    const c = target.getContext('2d');
    const a = clamp(strength, 0, 1);
    const g = c.createRadialGradient(x, y, r * 0.06, x, y, r);
    g.addColorStop(0.00, `rgba(255,255,255,${a})`);
    g.addColorStop(0.52, `rgba(255,255,255,${a * 0.94})`);
    g.addColorStop(0.80, `rgba(255,255,255,${a * 0.55})`);
    g.addColorStop(1.00, 'rgba(255,255,255,0)');
    c.save();
    c.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function roundRectPath(c, x, y, w, h, radius) {
    const r = Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function softRect(target, x, y, w, h, erase) {
    if (!target) return;
    const c = target.getContext('2d');
    c.save();
    c.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    try { c.filter = 'blur(7px)'; } catch (_) { /* non supportato */ }
    c.fillStyle = '#fff';
    roundRectPath(c, x, y, w, h, 12);
    c.fill();
    c.restore();
  }

  function applyOp(f, op, opts = {}) {
    if (!f || !op || !op.t) return;
    switch (op.t) {
      case 'r': {
        const r = Number(op.r) || 0;
        softCircle(f.explored, op.x, op.y, r, false, op.a ?? 1);
        softCircle(f.visible, op.x, op.y, r, false, op.a ?? 1);
        f.overlayDirty = true;
        break;
      }
      case 'h': {
        const r = Number(op.r) || 0;
        softCircle(f.visible, op.x, op.y, r, true, 1);
        f.overlayDirty = true;
        break;
      }
      case 'rr': {
        softRect(f.explored, op.x, op.y, op.w, op.h, false);
        softRect(f.visible, op.x, op.y, op.w, op.h, false);
        f.overlayDirty = true;
        break;
      }
      case 'hr': {
        softRect(f.visible, op.x, op.y, op.w, op.h, true);
        f.overlayDirty = true;
        break;
      }
      case 'ra': {
        for (const cv of [f.explored, f.visible]) {
          const c = cv.getContext('2d');
          c.save();
          c.globalCompositeOperation = 'source-over';
          c.fillStyle = '#fff';
          c.fillRect(0, 0, f.w, f.h);
          c.restore();
        }
        f.overlayDirty = true;
        break;
      }
      case 'ha': {
        for (const cv of [f.explored, f.visible]) {
          const c = cv.getContext('2d');
          c.clearRect(0, 0, f.w, f.h);
        }
        f.overlayDirty = true;
        break;
      }
      default:
        break;
    }
    if (!opts.silent) f.opCount += 1;
  }

  function buildOverlay(f) {
    const o = f.overlay.getContext('2d');
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = 'source-over';
    o.globalAlpha = 1;
    o.clearRect(0, 0, f.w, f.h);
    o.fillStyle = '#060504';
    o.fillRect(0, 0, f.w, f.h);
    o.globalCompositeOperation = 'destination-out';
    // I giocatori non devono vedere la "memoria" delle zone esplorate:
    // per loro la nebbia resta nera piena, solo le zone attualmente visibili si aprono.
    o.globalAlpha = (S.memory && ROLE === 'dm') ? 0.62 : 1;
    o.drawImage(f.explored, 0, 0);
    o.globalAlpha = 1;
    o.drawImage(f.visible, 0, 0);
    o.globalCompositeOperation = 'source-over';
    f.overlayDirty = false;
  }

  function getFog(meta, img) {
    const ops = S.fogOps[meta.id] || [];
    const cached = S.fogCache.get(meta.id);
    if (cached && cached.w === img.naturalWidth && cached.h === img.naturalHeight) {
      if (cached.opCount === ops.length) return cached;
    }
    const f = makeFog(img.naturalWidth, img.naturalHeight);
    for (const op of ops) applyOp(f, op, { silent: true });
    f.opCount = ops.length;
    f.rev = S.revs[meta.id] || 0;
    buildOverlay(f);
    S.fogCache.set(meta.id, f);
    trimFogCache();
    return f;
  }

  function trimFogCache() {
    while (S.fogCache.size > 2) {
      const first = S.fogCache.keys().next().value;
      if (first === S.mapId && S.fogCache.size > 1) {
        const entries = [...S.fogCache.keys()].filter(k => k !== S.mapId);
        if (!entries.length) break;
        S.fogCache.delete(entries[0]);
      } else {
        S.fogCache.delete(first);
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Caricamento mappe                                                     */
  /* ---------------------------------------------------------------------- */
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Immagine non caricata: ${src}`));
      img.src = src;
    });
  }

  function mergedGrid(meta) {
    const g = { ...DEFAULT_GRID, ...(meta.grid || {}), ...(S.grids[meta.id] || {}) };
    g.px = clamp(Number(g.px) || 70, 16, 400);
    g.feet = clamp(Number(g.feet) || 5, 1, 60);
    g.offsetX = Number(g.offsetX) || 0;
    g.offsetY = Number(g.offsetY) || 0;
    return g;
  }

  function setGridInputs() {
    const set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = String(v); };
    set('#gridPx', S.grid.px);
    set('#feet', S.grid.feet);
    set('#gridOx', S.grid.offsetX);
    set('#gridOy', S.grid.offsetY);
  }

  async function showMap(meta, opts = {}) {
    if (!meta) return;
    const same = S.mapId === meta.id && S.mapImg;
    S.map = meta;
    S.mapId = meta.id;
    syncDungeonForMap(meta.id);
    renderDungeonPanel();
    S.grid = mergedGrid(meta);
    setGridInputs();
    updateTitle();
    updateFogStatus();

    let img = S.imgCache.get(meta.id);
    if (!img) {
      img = await loadImage(meta.image);
      S.imgCache.set(meta.id, img);
      while (S.imgCache.size > 4) {
        const first = S.imgCache.keys().next().value;
        if (first === meta.id) break;
        S.imgCache.delete(first);
      }
    }
    if (S.mapId !== meta.id) return;
    S.mapImg = img;
    S.fog = getFog(meta, img);
    S.selectedToken = null;
    S.measureDraft = null;
    S.fogArea = null;
    S.linkMode = null;
    S.linkSource = null;
    S.linkDrag = null;
    if (S.linkModalOpen) closeLinkModal();
    S.template = S.templates[meta.id] || null;
    if (S.template) S.measureMeters = S.template.meters;
    renderTokenList();
    renderViewList();
    updateMeasureUi();
    $('#mapEmpty').hidden = true;
    if (!same || opts.fit !== false) fit();
    else invalidate();
    if (opts.toast) toast(opts.toast);
    updateZoom();
    if (ROLE === 'player') resetIdle();
    renderMapList();
    invalidate();
  }

  async function selectMap(id, opts = {}) {
    const meta = S.maps.find(m => m.id === id);
    if (!meta) return;
    if (!opts.remote) {
      api.map(id).catch(() => toast('Non riesco a cambiare mappa'));
    }
    await showMap(meta, { fit: true });
    renderMapList();
  }

  function renderMapList() {
    const list = $('#mapList');
    if (!list) return;
    const renameBtn = $('#mapRename');
    const deleteBtn = $('#mapDelete');
    if (renameBtn) renameBtn.disabled = !S.mapId;
    if (deleteBtn) deleteBtn.disabled = !S.mapId;
    if (!S.maps.length) {
      list.innerHTML = '<p class="hint">Nessuna mappa. Genera le mappe con <code>generate.py</code>.</p>';
      return;
    }
    list.innerHTML = S.maps.map(m => `
      <button class="map-item${m.id === S.mapId ? ' is-active' : ''}" data-id="${esc(m.id)}"
              type="button" role="option" aria-selected="${m.id === S.mapId}">
        <img src="${esc(m.thumb)}" alt="" loading="lazy">
        <span class="mi-text">
          <strong>${esc(m.title)}</strong>
          <span>${esc(m.subtitle || m.theme || '')}</span>
        </span>
      </button>`).join('');
  }

  async function renameCurrentMap() {
    const meta = S.maps.find(m => m.id === S.mapId);
    if (!meta) return;
    const title = prompt('Nuovo nome della mappa:', meta.title);
    if (!title || !title.trim() || title.trim() === meta.title) return;
    try {
      const res = await api.renameMap(meta.id, title.trim());
      S.maps = res.maps || S.maps;
      if (S.map && S.map.id === meta.id) S.map = { ...S.map, ...(res.map || {}) };
      renderMapList();
      renderDungeonPanel();
      invalidate();
      toast('Mappa rinominata');
    } catch (err) {
      toast(`Rinomina non riuscita: ${err.message}`);
    }
  }

  async function deleteCurrentMap() {
    const meta = S.maps.find(m => m.id === S.mapId);
    if (!meta) return;
    if (!confirm(`Eliminare “${meta.title}”?\nI file verranno spostati in maps/.trash.`)) return;
    try {
      const res = await api.deleteMap(meta.id);
      S.maps = res.maps || S.maps;
      renderMapList();
      renderDungeonPanel();
      if (res.current && res.current !== S.mapId) {
        await selectMap(res.current, { remote: true });
      }
      toast('Mappa eliminata');
    } catch (err) {
      toast(`Eliminazione non riuscita: ${err.message}`);
    }
  }

  async function refreshMaps(announce = true) {
    try {
      const data = await api.maps();
      S.maps = data.maps || [];
      renderMapList();
      renderDungeonPanel();
      if (announce) toast(`${S.maps.length} mappe in archivio`);
      if (!S.mapId && S.maps.length) await selectMap(S.maps[0].id, { remote: true });
    } catch (_) {
      toast('Archivio mappe non raggiungibile');
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Rendering                                                             */
  /* ---------------------------------------------------------------------- */
  function drawGrid() {
    const g = S.grid;
    if (!S.mapImg) return;
    if (g.px * S.view.scale < 7) return;
    const iw = S.mapImg.naturalWidth;
    const ih = S.mapImg.naturalHeight;
    const ls = 1 / S.view.scale;
    let x = ((g.offsetX % g.px) + g.px) % g.px;
    while (x <= iw + 0.5) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ih);
      ctx.lineWidth = 1 * ls;
      ctx.strokeStyle = 'rgba(238,226,201,0.145)';
      ctx.stroke();
      x += g.px;
    }
    let y = ((g.offsetY % g.px) + g.px) % g.px;
    while (y <= ih + 0.5) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(iw, y);
      ctx.lineWidth = 1 * ls;
      ctx.strokeStyle = 'rgba(238,226,201,0.145)';
      ctx.stroke();
      y += g.px;
    }
    ctx.lineWidth = 1 * ls;
    ctx.strokeStyle = 'rgba(194,162,106,0.22)';
    ctx.strokeRect(0, 0, iw, ih);
  }

  function drawLabels() {
    if (!S.map || !Array.isArray(S.map.rooms) || !S.showLabels) return;
    const sc = S.view.scale;
    const fs = 11 / sc;
    ctx.save();
    ctx.font = `italic ${fs}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of S.map.rooms) {
      if (!r || !r.name || !r.w || !r.h) continue;
      if (r.w * sc < 78 || r.h * sc < 30) continue;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const tw = ctx.measureText(r.name).width;
      const padX = 7 / sc;
      const padY = 4 / sc;
      ctx.globalAlpha = 0.78;
      ctx.fillStyle = 'rgba(8,6,4,0.46)';
      roundRectPath(ctx, cx - tw / 2 - padX, cy - fs * 0.72 - padY, tw + padX * 2, fs * 1.44 + padY * 2, 3 / sc);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(226,209,180,0.86)';
      ctx.fillText(r.name, cx, cy);
    }
    ctx.restore();
  }

  function drawMeasure() {
    const m = S.measure;
    if (!m) return;
    const sc = S.view.scale;
    const dx = (m.x2 - m.x1) / S.grid.px;
    const dy = (m.y2 - m.y1) / S.grid.px;
    const squares = Math.hypot(dx, dy);
    const meters = squares * METERS_PER_SQUARE;
    const label = `${fmtMeters(meters)} m · ${squares.toFixed(1)} caselle`;

    ctx.save();
    ctx.strokeStyle = 'rgba(224,196,141,0.92)';
    ctx.fillStyle = 'rgba(224,196,141,0.92)';
    ctx.lineWidth = 1.7 / sc;
    ctx.setLineDash([9 / sc, 6 / sc]);
    ctx.beginPath();
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2, m.y2);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [x, y] of [[m.x1, m.y1], [m.x2, m.y2]]) {
      ctx.beginPath();
      ctx.arc(x, y, 3.4 / sc, 0, Math.PI * 2);
      ctx.fill();
    }
    const fs = 12 / sc;
    ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const mx = (m.x1 + m.x2) / 2;
    const my = (m.y1 + m.y2) / 2 - 17 / sc;
    ctx.fillStyle = 'rgba(10,7,5,0.82)';
    roundRectPath(ctx, mx - tw / 2 - 8 / sc, my - fs * 0.85, tw + 16 / sc, fs * 1.7, 3 / sc);
    ctx.fill();
    ctx.fillStyle = '#eed9b2';
    ctx.fillText(label, mx, my);
    ctx.restore();
  }

  function drawBrushCursor() {
    if (ROLE !== 'dm' || !S.pointer.inside || S.pan || !S.mapImg || S.tokenMode || S.measureTool) return;
    const p = toMap(S.pointer.x, S.pointer.y);
    const sc = S.view.scale;
    if (S.tool === 'room') {
      const r = roomAt(p);
      if (r) {
        ctx.save();
        ctx.strokeStyle = 'rgba(224,196,141,0.85)';
        ctx.fillStyle = 'rgba(224,196,141,0.08)';
        ctx.lineWidth = 1.5 / sc;
        ctx.setLineDash([7 / sc, 5 / sc]);
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.restore();
      }
      return;
    }
    if (S.tool !== 'reveal' && S.tool !== 'hide') return;
    const radius = Math.max(6, S.brush / 2 / sc);
    const col = S.tool === 'hide' ? '183,86,74' : '224,196,141';
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${col},0.07)`;
    ctx.fill();
    ctx.lineWidth = 1.3 / sc;
    ctx.setLineDash([6 / sc, 5 / sc]);
    ctx.strokeStyle = `rgba(${col},0.82)`;
    ctx.stroke();
    ctx.restore();
  }

  function currentLinks() {
    const d = currentDungeon();
    if (!d) return [];
    return (d.links || []).filter(l => l.from === S.mapId &&
      Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)));
  }

  function linkAt(p) {
    const r = 0.58 * (S.grid ? S.grid.px : 70);
    const links = currentLinks();
    for (let i = links.length - 1; i >= 0; i -= 1) {
      const l = links[i];
      if (Math.hypot(p.x - Number(l.x), p.y - Number(l.y)) <= r) return l;
    }
    return null;
  }

  function drawDungeonLinks() {
    if (ROLE !== 'dm') return;
    const links = currentLinks();
    if (!links.length) return;
    const sc = S.view.scale;
    for (const link of links) {
      const x = Number(link.x);
      const y = Number(link.y);
      const down = (link.label || '').toLowerCase().includes('giù') ||
        (link.label || '').toLowerCase().includes('giu');
      const r = 0.34 * (S.grid.px || 70);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(12,9,6,0.88)';
      ctx.fill();
      ctx.lineWidth = 2 / sc;
      ctx.strokeStyle = link.kind === 'door' ? 'rgba(196,154,94,0.95)' : 'rgba(112,154,170,0.95)';
      ctx.stroke();
      ctx.strokeStyle = '#eadcc3';
      ctx.lineWidth = 1.4 / sc;
      if (link.kind === 'door') {
        ctx.strokeRect(x - r * 0.38, y - r * 0.48, r * 0.76, r * 0.96);
        ctx.beginPath();
        ctx.arc(x, y - r * 0.48, r * 0.38, Math.PI, Math.PI * 2);
        ctx.stroke();
      } else {
        for (let i = 0; i < 3; i += 1) {
          const yy = y - r * 0.34 + i * r * 0.28;
          ctx.beginPath();
          ctx.moveTo(x - r * 0.42, yy);
          ctx.lineTo(x + r * 0.42, yy);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(x + r * 0.50, y + (down ? r * 0.15 : -r * 0.15));
        ctx.lineTo(x + r * 0.78, y + (down ? r * 0.45 : -r * 0.45));
        ctx.lineTo(x + r * 0.50, y + (down ? r * 0.75 : -r * 0.75));
        ctx.stroke();
      }
      const label = link.label || (link.kind === 'door' ? 'Porta' : 'Scale');
      const fs = 9 / sc;
      ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(label).width;
      const ly = y + r + 9 / sc;
      ctx.fillStyle = 'rgba(9,7,5,0.78)';
      roundRectPath(ctx, x - tw / 2 - 5 / sc, ly - fs * 0.8, tw + 10 / sc, fs * 1.6, 2 / sc);
      ctx.fill();
      ctx.fillStyle = 'rgba(234,220,195,0.95)';
      ctx.fillText(label, x, ly);
      ctx.restore();
    }
  }

  async function removeDungeonLink(link) {
    const d = currentDungeon();
    if (!d || !link) return;
    const links = (d.links || []).filter(l => l.id !== link.id);
    try {
      const res = await api.updateDungeon(d.id, links);
      S.dungeons = res.dungeons || S.dungeons;
      S.dungeonId = res.dungeon ? res.dungeon.id : S.dungeonId;
      renderDungeonPanel();
      toast('Collegamento rimosso');
    } catch (err) {
      toast(`Collegamento non rimosso: ${err.message}`);
    }
  }

  async function saveLinkPosition(link, oldX, oldY) {
    const d = currentDungeon();
    if (!d || !link) return;
    const links = (d.links || []).map(l => ({
      id: l.id, from: l.from, to: l.to,
      x: Number(l.x), y: Number(l.y),
      tx: Number(l.tx), ty: Number(l.ty),
      kind: l.kind || 'stairs', label: l.label || '',
    }));
    let current = links.find(l => l.id && l.id === link.id);
    if (!current) {
      current = links.find(l => l.from === link.from && l.to === link.to &&
        Math.abs(l.x - oldX) < 3 && Math.abs(l.y - oldY) < 3);
    }
    if (!current) return;
    const nx = Number(link.x);
    const ny = Number(link.y);
    current.x = nx;
    current.y = ny;
    // Se esiste il collegamento di ritorno, sposta anche il suo punto di arrivo.
    const back = links.find(l => l.from === link.to && l.to === link.from &&
      Math.abs(l.tx - oldX) < 5 && Math.abs(l.ty - oldY) < 5);
    if (back) {
      back.tx = nx;
      back.ty = ny;
    }
    try {
      const res = await api.updateDungeon(d.id, links);
      S.dungeons = res.dungeons || S.dungeons;
      S.dungeonId = res.dungeon ? res.dungeon.id : S.dungeonId;
      renderDungeonPanel();
      toast('Posizione collegamento aggiornata');
    } catch (err) {
      toast(`Posizione non salvata: ${err.message}`);
    }
  }

  async function travelLink(link) {
    if (!link || !link.to || !S.mapId) return;
    const meta = S.maps.find(m => m.id === link.to);
    if (!meta) {
      toast('Sezione di destinazione non trovata');
      return;
    }
    const fromMap = S.mapId;
    const carry = $('#carryAllies') ? $('#carryAllies').checked : true;
    try {
      const res = await api.travel(fromMap, link.to, carry, link.tx, link.ty);
      if (res.tokens) {
        S.tokens[fromMap] = res.tokens.from || [];
        S.tokens[link.to] = res.tokens.to || [];
      }
      await showMap(meta, { fit: true });
      renderTokenList();
      toast(`${link.label || 'Passaggio'} → ${meta.title}`);
    } catch (err) {
      toast(`Passaggio non riuscito: ${err.message}`);
    }
  }

  const TOKEN_STYLE = {
    ally: { ring: '#74a6a1', fill: 'rgba(84, 138, 132, 0.30)', label: 'Alleato' },
    enemy: { ring: '#c06555', fill: 'rgba(158, 74, 61, 0.32)', label: 'Nemico' },
    neutral: { ring: '#c9aa72', fill: 'rgba(158, 128, 76, 0.28)', label: 'Neutro' },
  };

  function currentTokens() {
    return (S.mapId && S.tokens[S.mapId]) || [];
  }

  function tokenRadius() {
    return 0.40 * (S.grid ? S.grid.px : 70);
  }

  function tokenAt(p) {
    const list = currentTokens();
    const r = tokenRadius() * 1.25;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const t = list[i];
      if (Math.hypot(p.x - t.x, p.y - t.y) <= r) return t;
    }
    return null;
  }

  function drawTokens() {
    const list = currentTokens();
    if (!list.length) return;
    const sc = S.view.scale;
    const r = tokenRadius();
    for (const t of list) {
      const st = TOKEN_STYLE[t.kind] || TOKEN_STYLE.neutral;
      // ombra
      ctx.beginPath();
      ctx.arc(t.x + 3 / sc, t.y + 4 / sc, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fill();
      // disco
      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(13,10,8,0.90)';
      ctx.fill();
      ctx.lineWidth = 2.6 / sc;
      ctx.strokeStyle = st.ring;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(t.x, t.y, r * 0.72, 0, Math.PI * 2);
      ctx.fillStyle = st.fill;
      ctx.fill();
      if (t.id === S.selectedToken) {
        ctx.beginPath();
        ctx.arc(t.x, t.y, r + 4 / sc, 0, Math.PI * 2);
        ctx.setLineDash([5 / sc, 4 / sc]);
        ctx.lineWidth = 1.5 / sc;
        ctx.strokeStyle = 'rgba(224,196,141,0.95)';
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const initial = (t.name || st.label).trim().charAt(0).toUpperCase() || '?';
      ctx.fillStyle = '#f1e4cd';
      ctx.font = `600 ${13 / sc}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initial, t.x, t.y + 0.5 / sc);
      if (t.name && sc > 0.34) {
        const fs = 9 / sc;
        const tw = Math.min(120 / sc, ctx.measureText(t.name).width + 10 / sc);
        ctx.font = `500 ${fs}px "Segoe UI", system-ui, sans-serif`;
        const label = t.name.length > 18 ? `${t.name.slice(0, 17)}…` : t.name;
        const lw = Math.min(120 / sc, ctx.measureText(label).width + 8 / sc);
        const ly = t.y + r + 11 / sc;
        ctx.fillStyle = 'rgba(10,7,5,0.72)';
        roundRectPath(ctx, t.x - lw / 2, ly - fs * 0.82, lw, fs * 1.64, 3 / sc);
        ctx.fill();
        ctx.fillStyle = 'rgba(232,219,196,0.92)';
        ctx.fillText(label, t.x, ly);
      }
    }
  }

  function renderTokenList() {
    const list = currentTokens();
    const count = $('#tokenCount');
    if (count) count.textContent = String(list.length);
    const box = $('#tokenList');
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<p class="token-empty">Nessun segnalino su questa mappa.</p>';
      return;
    }
    box.innerHTML = list.map(t => {
      const st = TOKEN_STYLE[t.kind] || TOKEN_STYLE.neutral;
      return `<div class="token-row${t.id === S.selectedToken ? ' is-selected' : ''}" data-id="${esc(t.id)}">
        <span class="dot" style="background:${st.ring}"></span>
        <span class="tn-name">${esc(t.name || st.label)}</span>
        <span class="tn-kind">${esc(st.label)}</span>
        <button class="tn-del" data-del="${esc(t.id)}" type="button" title="Elimina">×</button>
      </div>`;
    }).join('');
  }

  function setTokenMode(kind) {
    S.tokenMode = S.tokenMode === kind ? null : kind;
    S.pingMode = false;
    S.measureTool = null;
    S.measureDraft = null;
    S.linkMode = null;
    if (S.gridMove) setGridMove(false);
    if (S.tokenMode) {
      S.fogRectMode = false;
      const rect = $('#fogRect');
      if (rect) rect.checked = false;
    }
    updateMeasureUi();
    updateCursor();
    document.querySelectorAll('.token-btn').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.token === S.tokenMode);
    });
    invalidate();
    if (S.tokenMode) {
      const label = (TOKEN_STYLE[S.tokenMode] || {}).label || S.tokenMode;
      toast(`Piazzamento ${label}: clicca sulla mappa`);
    } else {
      toast('Piazzamento segnalini annullato');
    }
  }

  function addTokenAt(p) {
    if (!S.mapId || !S.tokenMode) return;
    const kind = S.tokenMode;
    const st = TOKEN_STYLE[kind];
    const input = $('#tokenName');
    const typed = input ? input.value.trim() : '';
    const count = currentTokens().filter(t => t.kind === kind).length + 1;
    const token = {
      id: uid(),
      kind,
      name: typed || `${st.label} ${count}`,
      x: p.x,
      y: p.y,
    };
    if (!S.tokens[S.mapId]) S.tokens[S.mapId] = [];
    S.tokens[S.mapId].push(token);
    S.selectedToken = token.id;
    if (input) input.value = '';
    renderTokenList();
    invalidate();
    api.tokens('add', { token }).catch(() => toast('Segnalino non salvato'));
  }

  function deleteToken(id) {
    if (!S.mapId) return;
    const list = S.tokens[S.mapId] || [];
    S.tokens[S.mapId] = list.filter(t => t.id !== id);
    if (S.selectedToken === id) S.selectedToken = null;
    renderTokenList();
    invalidate();
    api.tokens('delete', { id }).catch(() => toast('Eliminazione non salvata'));
  }

  function clearTokens() {
    if (!S.mapId || !currentTokens().length) return;
    if (!window.confirm('Rimuovere tutti i segnalini di questa mappa?')) return;
    S.tokens[S.mapId] = [];
    S.selectedToken = null;
    renderTokenList();
    invalidate();
    api.tokens('clear', {}).catch(() => toast('Reset segnalini non salvato'));
  }

  function startTokenDrag(e, token) {
    const p = toMap(S.pointer.x, S.pointer.y);
    S.selectedToken = token.id;
    S.dragToken = { id: token.id, dx: token.x - p.x, dy: token.y - p.y, moved: false };
    canvas.setPointerCapture(e.pointerId);
    renderTokenList();
    invalidate();
  }

  function drawPing(now) {
    if (!S.ping) return;
    const age = now - S.ping.t;
    const life = 2600;
    if (age < 0 || age > life) return;
    const a = 1 - age / life;
    const p = toScreen(S.ping.x, S.ping.y);
    ctx.save();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (let i = 0; i < 3; i += 1) {
      const r = 13 + i * 10 + age * 0.035;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(228,182,108,${a * (0.85 - i * 0.22)})`;
      ctx.lineWidth = 2 - i * 0.4;
      ctx.stroke();
    }
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 20);
    glow.addColorStop(0, `rgba(255,218,160,${a * 0.65})`);
    glow.addColorStop(1, 'rgba(255,218,160,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function render(now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#070504';
    ctx.fillRect(0, 0, W, H);

    if (!S.mapImg) {
      drawPing(now);
      return;
    }

    const iw = S.mapImg.naturalWidth;
    const ih = S.mapImg.naturalHeight;
    const sc = S.view.scale;

    ctx.save();
    ctx.translate(S.view.x, S.view.y);
    ctx.scale(sc, sc);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 28 / sc;
    ctx.shadowOffsetY = 8 / sc;
    ctx.drawImage(S.mapImg, 0, 0);
    ctx.restore();

    if (S.showGrid) drawGrid();

    if (ROLE === 'player') drawTokens();

    if (S.fog) {
      if (S.fog.overlayDirty) buildOverlay(S.fog);
      ctx.globalAlpha = ROLE === 'dm' && S.dmGhost ? 0.58 : 1;
      ctx.drawImage(S.fog.overlay, 0, 0);
      ctx.globalAlpha = 1;
    }

    drawFogArea();
    drawTemplates();

    if (ROLE === 'dm') {
      drawDungeonLinks();
      drawTokens();
      drawLabels();
      drawBrushCursor();
    }
    drawMeasure();
    ctx.restore();

    drawPing(now);
  }

  function tick(now) {
    requestAnimationFrame(tick);
    if (S.ping) {
      if (now - S.ping.t > 2600) {
        S.ping = null;
        invalidate();
      } else {
        invalidate();
      }
    }
    if (S.measure && !S.measure.active && now > S.measure.expires) {
      S.measure = null;
      invalidate();
    }
    if (!S.needs) return;
    render(now);
    S.needs = false;
  }

  /* ---------------------------------------------------------------------- */
  /*  Nebbia — azioni                                                       */
  /* ---------------------------------------------------------------------- */
  function postFog(ops) {
    if (!S.mapId || !ops || !ops.length) return;
    S.fogOps[S.mapId] = (S.fogOps[S.mapId] || []).concat(ops);
    if (S.fog) S.fog.opCount = S.fogOps[S.mapId].length;
    updateFogStatus();
    api.fog(S.mapId, ops).then(res => {
      S.revs[S.mapId] = res.rev;
    }).catch(() => toast('Nebbia non sincronizzata col tavolo'));
  }

  function beginFogArea(e) {
    if (!S.fog) return;
    const p = toMap(S.pointer.x, S.pointer.y);
    S.fogArea = {
      x0: p.x, y0: p.y, x1: p.x, y1: p.y,
      erase: S.tool === 'hide',
    };
    canvas.setPointerCapture(e.pointerId);
    invalidate();
  }

  function commitFogArea() {
    const a = S.fogArea;
    S.fogArea = null;
    if (!a || !S.fog) return;
    const x = Math.min(a.x0, a.x1);
    const y = Math.min(a.y0, a.y1);
    const w = Math.abs(a.x1 - a.x0);
    const h = Math.abs(a.y1 - a.y0);
    if (w < 2 || h < 2) return;
    const op = { t: a.erase ? 'hr' : 'rr', x, y, w, h };
    applyOp(S.fog, op);
    postFog([op]);
    updateFogStatus();
    invalidate();
  }

  function drawFogArea() {
    if (ROLE !== 'dm' || !S.fogArea) return;
    const a = S.fogArea;
    const x = Math.min(a.x0, a.x1);
    const y = Math.min(a.y0, a.y1);
    const w = Math.abs(a.x1 - a.x0);
    const h = Math.abs(a.y1 - a.y0);
    const sc = S.view.scale;
    ctx.save();
    ctx.fillStyle = a.erase ? 'rgba(190,70,60,0.20)' : 'rgba(220,185,120,0.18)';
    ctx.strokeStyle = a.erase ? 'rgba(230,110,90,0.95)' : 'rgba(230,200,140,0.95)';
    ctx.lineWidth = 1.5 / sc;
    ctx.setLineDash([8 / sc, 5 / sc]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function beginPaint(e) {
    if (!S.fog) return;
    const p = toMap(S.pointer.x, S.pointer.y);
    const mode = S.tool;
    S.paint = { last: p, ops: [], timer: 0, mode };
    canvas.setPointerCapture(e.pointerId);
    paintAt(p.x, p.y);
  }

  function paintAt(x, y) {
    if (!S.paint || !S.fog) return;
    const radius = Math.max(6, S.brush / 2 / S.view.scale);
    const op = S.paint.mode === 'hide'
      ? { t: 'h', x, y, r: radius }
      : { t: 'r', x, y, r: radius };
    S.paint.ops.push(op);
    applyOp(S.fog, op);
    scheduleFlush();
    invalidate();
  }

  function paintMove(p) {
    if (!S.paint) return;
    const last = S.paint.last;
    const dx = p.x - last.x;
    const dy = p.y - last.y;
    const dist = Math.hypot(dx, dy);
    const radius = Math.max(6, S.brush / 2 / S.view.scale);
    const step = Math.max(3, radius * 0.30);
    if (dist < step) return;
    const n = Math.min(64, Math.ceil(dist / step));
    for (let i = 1; i <= n; i += 1) {
      const t = i / n;
      paintAt(last.x + dx * t, last.y + dy * t);
    }
    S.paint.last = p;
  }

  function scheduleFlush() {
    if (!S.paint || S.paint.timer) return;
    S.paint.timer = setTimeout(() => {
      if (!S.paint) return;
      S.paint.timer = 0;
      const ops = S.paint.ops.splice(0);
      if (ops.length) postFog(ops);
    }, 55);
  }

  function endPaint() {
    if (!S.paint) return;
    clearTimeout(S.paint.timer);
    const ops = S.paint.ops.splice(0);
    if (ops.length) postFog(ops);
    S.paint = null;
    invalidate();
  }

  function revealRoomAt(p, hide = false) {
    const room = roomAt(p);
    if (!room) {
      toast('Nessuna stanza sotto il cursore');
      return;
    }
    const pad = S.grid.px * 0.4;
    const op = {
      t: hide ? 'hr' : 'rr',
      x: room.x - pad,
      y: room.y - pad,
      w: room.w + pad * 2,
      h: room.h + pad * 2,
    };
    applyOp(S.fog, op);
    postFog([op]);
    invalidate();
    toast(hide ? `Nascosta: ${room.name || 'stanza'}` : `Rivelata: ${room.name || 'stanza'}`);
  }

  function revealAll() {
    if (!S.fog) return;
    const op = { t: 'ra' };
    applyOp(S.fog, op);
    postFog([op]);
    invalidate();
    toast('Mappa rivelata');
  }

  async function resetFog() {
    if (!S.mapId) return;
    if (!window.confirm('Azzerare tutta la nebbia su questa mappa?')) return;
    try {
      const res = await api.resetFog(S.mapId);
      S.fogOps[S.mapId] = [];
      S.revs[S.mapId] = res.rev;
      S.fogCache.delete(S.mapId);
      if (S.fog) {
        for (const cv of [S.fog.explored, S.fog.visible, S.fog.overlay]) {
          cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
        }
        S.fog.opCount = 0;
        S.fog.overlayDirty = true;
      }
      updateFogStatus();
      invalidate();
      toast('Nebbia azzerata');
    } catch (_) {
      toast('Reset non riuscito');
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Ping / pausa                                                          */
  /* ---------------------------------------------------------------------- */
  function doPing(p) {
    S.ping = { x: p.x, y: p.y, t: performance.now() };
    S.pingMode = false;
    updateCursor();
    api.ping(p.x, p.y).catch(() => toast('Ping non inviato'));
    invalidate();
  }

  async function toggleBlackout() {
    S.blackout = !S.blackout;
    applyBlackout();
    try { await api.blackout(S.blackout); } catch (_) { toast('Pausa non sincronizzata'); }
    invalidate();
  }

  /* ---------------------------------------------------------------------- */
  /*  Interazione canvas                                                    */
  /* ---------------------------------------------------------------------- */
  function updateCursor() {
    stage.dataset.tool = S.gridMove ? 'gridmove'
      : (S.fogRectMode && !S.tokenMode && (S.tool === 'reveal' || S.tool === 'hide') ? 'fogrect'
        : (S.linkMode ? 'link'
          : (S.measureTool ? 'measure'
            : (S.tokenMode ? 'token' : (S.pingMode ? 'ping' : S.tool)))));
    const btn = $('#pingTool');
    if (btn) btn.classList.toggle('is-active', S.pingMode);
    document.querySelectorAll('.token-btn').forEach(b => {
      b.classList.toggle('is-active', b.dataset.token === S.tokenMode);
    });
  }

  function startPan(e) {
    S.pan = {
      sx: e.clientX, sy: e.clientY,
      vx: S.view.x, vy: S.view.y,
      id: e.pointerId,
    };
    canvas.setPointerCapture(e.pointerId);
    document.body.classList.add('is-panning');
  }

  function startMeasure(e) {
    const p = toMap(S.pointer.x, S.pointer.y);
    S.measure = { x1: p.x, y1: p.y, x2: p.x, y2: p.y, active: true, expires: Infinity };
    canvas.setPointerCapture(e.pointerId);
    invalidate();
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    resetIdle();
    S.pointer = { ...eventPoint(e), inside: true };
    if (e.button === 2 || e.button === 1 || S.spaceDown) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;

    if (e.shiftKey) {
      e.preventDefault();
      startMeasure(e);
      return;
    }

    if (ROLE === 'player') {
      startPan(e);
      return;
    }

    if (S.pingMode) {
      doPing(toMap(S.pointer.x, S.pointer.y));
      return;
    }

    if (!S.mapImg) return;

    if (S.gridMove) {
      e.preventDefault();
      S.gridDrag = {
        sx: e.clientX,
        sy: e.clientY,
        ox: Number(S.grid.offsetX) || 0,
        oy: Number(S.grid.offsetY) || 0,
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // In modalità piazzamento il token ha priorità assoluta: nessun altro
    // strumento (nebbia, collegamenti, misura) deve rubare il click.
    if (S.tokenMode) {
      const tokenPoint = toMap(S.pointer.x, S.pointer.y);
      const tokenHit = tokenAt(tokenPoint);
      if (tokenHit) startTokenDrag(e, tokenHit);
      else addTokenAt(tokenPoint);
      return;
    }

    if (S.fogRectMode && (S.tool === 'reveal' || S.tool === 'hide')) {
      e.preventDefault();
      beginFogArea(e);
      return;
    }

    if (S.linkMode === 'source') {
      e.preventDefault();
      openLinkModalAt(toMap(S.pointer.x, S.pointer.y));
      return;
    }

    if (S.linkMode === 'landing') {
      e.preventDefault();
      completeLinkAt(toMap(S.pointer.x, S.pointer.y));
      return;
    }

    if (S.measureTool) {
      e.preventDefault();
      const p = toMap(S.pointer.x, S.pointer.y);
      if (S.measureTool === 'ruler') {
        startMeasure(e);
      } else if (S.measureTool === 'sphere') {
        pushTemplate({ type: 'sphere', x: p.x, y: p.y, angle: 0, meters: S.measureMeters });
      } else {
        S.measureDraft = {
          type: S.measureTool, x: p.x, y: p.y, angle: 0, meters: S.measureMeters,
        };
        canvas.setPointerCapture(e.pointerId);
        invalidate();
      }
      return;
    }

    // Un collegamento porta/scale ha priorità: il DM ci clicca per cambiare sezione.
    if (ROLE === 'dm' && !S.measureTool) {
      const link = linkAt(toMap(S.pointer.x, S.pointer.y));
      if (link) {
        if (e.altKey) {
          removeDungeonLink(link);
        } else {
          S.linkDrag = {
            link,
            x0: Number(link.x),
            y0: Number(link.y),
            moved: false,
          };
          canvas.setPointerCapture(e.pointerId);
          invalidate();
        }
        return;
      }
    }

    // Se hai preso un segnalino esistente, trascinalo anche mentre un tipo
    // di segnalino è ancora attivo: altrimenti ogni click ne creerebbe uno nuovo.
    const hit = tokenAt(toMap(S.pointer.x, S.pointer.y));
    if (hit) {
      startTokenDrag(e, hit);
      return;
    }

    if (S.selectedToken) {
      S.selectedToken = null;
      renderTokenList();
      invalidate();
    }

    if (S.tool === 'room') {
      revealRoomAt(toMap(S.pointer.x, S.pointer.y), e.altKey);
      return;
    }
    beginPaint(e);
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = eventPoint(e);
    S.pointer = { ...p, inside: true };
    if (S.gridDrag) {
      const sc = Math.max(0.04, S.view.scale);
      S.grid.offsetX = Math.round(S.gridDrag.ox + (e.clientX - S.gridDrag.sx) / sc);
      S.grid.offsetY = Math.round(S.gridDrag.oy + (e.clientY - S.gridDrag.sy) / sc);
      setGridInputs();
      invalidate();
      return;
    }
    if (S.pan) {
      S.view.x = S.pan.vx + (e.clientX - S.pan.sx);
      S.view.y = S.pan.vy + (e.clientY - S.pan.sy);
      S.autoFit = false;
      invalidate();
      return;
    }
    if (S.fogArea) {
      const m = toMap(p.x, p.y);
      S.fogArea.x1 = m.x;
      S.fogArea.y1 = m.y;
      invalidate();
      return;
    }
    if (S.linkDrag) {
      const m = toMap(p.x, p.y);
      S.linkDrag.link.x = m.x;
      S.linkDrag.link.y = m.y;
      if (Math.hypot(m.x - S.linkDrag.x0, m.y - S.linkDrag.y0) > 3) {
        S.linkDrag.moved = true;
      }
      invalidate();
      return;
    }
    if (S.measureDraft) {
      const m = toMap(p.x, p.y);
      S.measureDraft.angle = Math.atan2(m.y - S.measureDraft.y, m.x - S.measureDraft.x);
      invalidate();
      return;
    }
    if (S.dragToken) {
      const t = currentTokens().find(x => x.id === S.dragToken.id);
      if (t) {
        const m = toMap(p.x, p.y);
        t.x = m.x + S.dragToken.dx;
        t.y = m.y + S.dragToken.dy;
        S.dragToken.moved = true;
        invalidate();
      }
      return;
    }
    if (S.measure && S.measure.active) {
      const m = toMap(p.x, p.y);
      S.measure.x2 = m.x;
      S.measure.y2 = m.y;
      invalidate();
      return;
    }
    if (S.paint) {
      paintMove(toMap(p.x, p.y));
      return;
    }
    if (ROLE === 'dm') invalidate();
    resetIdle();
  });

  canvas.addEventListener('pointerenter', () => {
    S.pointer.inside = true;
    if (ROLE === 'dm') invalidate();
  });

  canvas.addEventListener('pointerleave', () => {
    S.pointer.inside = false;
    if (ROLE === 'dm') invalidate();
  });

  canvas.addEventListener('pointerup', (e) => {
    if (S.gridDrag) {
      S.gridDrag = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      api.grid(S.mapId, S.grid).catch(() => toast('Griglia non salvata'));
      S.grids[S.mapId] = { ...S.grid };
      toast('Griglia spostata');
      invalidate();
      return;
    }
    if (S.fogArea) {
      commitFogArea();
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      return;
    }
    if (S.linkDrag) {
      const drag = S.linkDrag;
      S.linkDrag = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      if (drag.moved) saveLinkPosition(drag.link, drag.x0, drag.y0);
      else travelLink(drag.link);
      invalidate();
      return;
    }
    if (S.pan) {
      S.pan = null;
      document.body.classList.remove('is-panning');
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      invalidate();
      return;
    }
    if (S.measureDraft) {
      const draft = { ...S.measureDraft };
      S.measureDraft = null;
      pushTemplate(draft);
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      invalidate();
      return;
    }
    if (S.dragToken) {
      const drag = S.dragToken;
      S.dragToken = null;
      const t = currentTokens().find(x => x.id === drag.id);
      if (t && drag.moved) {
        api.tokens('move', { id: t.id, x: t.x, y: t.y })
          .catch(() => toast('Posizione non salvata'));
      }
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      invalidate();
      return;
    }
    if (S.measure && S.measure.active) {
      S.measure.active = false;
      S.measure.expires = performance.now() + 4500;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      invalidate();
      return;
    }
    if (S.paint) {
      endPaint();
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
  });

  canvas.addEventListener('pointercancel', () => {
    if (S.paint) endPaint();
    S.fogArea = null;
    S.gridDrag = null;
    S.pan = null;
    if (S.linkDrag) {
      S.linkDrag.link.x = S.linkDrag.x0;
      S.linkDrag.link.y = S.linkDrag.y0;
      S.linkDrag = null;
    }
    S.dragToken = null;
    S.measureDraft = null;
    document.body.classList.remove('is-panning');
    if (S.measure) S.measure.active = false;
    invalidate();
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (S.tableMode) return;
    const p = eventPoint(e);
    zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0016));
    resetIdle();
  }, { passive: false });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.sectionsModalOpen) {
      closeSectionsEditor();
      return;
    }
    if (e.key === 'Escape' && (S.linkModalOpen || S.linkMode)) {
      cancelLinkFlow();
      return;
    }
    if (e.key === 'Escape' && S.dungeonModalOpen) {
      closeDungeonModal();
      return;
    }
    if (e.key === 'Escape' && S.gen.open) {
      closeGenerator();
      return;
    }
    if (e.key === 'Escape' && S.gridMove) {
      setGridMove(false);
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    resetIdle();

    if (e.code === 'Space') {
      S.spaceDown = true;
      e.preventDefault();
      return;
    }

    const k = e.key.toLowerCase();
    if (k === '+' || k === '=') { zoomStep(1); return; }
    if (k === '-') { zoomStep(-1); return; }
    if (k === 'escape') {
      S.measure = null;
      S.pingMode = false;
      S.tokenMode = null;
      S.measureTool = null;
      S.measureDraft = null;
      S.selectedToken = null;
      S.dragToken = null;
      renderTokenList();
      updateMeasureUi();
      updateCursor();
      invalidate();
      return;
    }
    if ((k === 'delete' || k === 'backspace') && ROLE === 'dm' && S.selectedToken) {
      e.preventDefault();
      deleteToken(S.selectedToken);
      return;
    }
    if (k === 'f') { fit(); return; }
    if (k === 'g') { toggleGrid(); return; }
    if (k === 'h' && ROLE === 'player') { document.body.classList.toggle('idle'); return; }

    if (ROLE !== 'dm') return;

    if (k === '1') { setTool('reveal'); return; }
    if (k === '2') { setTool('hide'); return; }
    if (k === '3') { setTool('room'); return; }
    if (k === '4') {
      const cb = $('#fogRect');
      if (cb) {
        cb.checked = !cb.checked;
        cb.dispatchEvent(new Event('change'));
      }
      return;
    }
    if (k === '[') { setBrush(S.brush - 10); return; }
    if (k === ']') { setBrush(S.brush + 10); return; }
    if (k === 'p') {
      S.pingMode = !S.pingMode;
      S.measureTool = null;
      S.measureDraft = null;
      S.linkMode = null;
      if (S.gridMove) setGridMove(false);
      updateMeasureUi();
      updateCursor();
      toast(S.pingMode ? 'Clicca sulla mappa per il ping' : 'Ping annullato');
      invalidate();
      return;
    }
    if (k === 'n') {
      S.showLabels = !S.showLabels;
      const cb = $('#labelsToggle');
      if (cb) cb.checked = S.showLabels;
      invalidate();
      return;
    }
    if (k === 'b') { toggleBlackout(); }
  });

  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space') S.spaceDown = false;
  });

  window.addEventListener('blur', () => {
    S.spaceDown = false;
    if (S.paint) endPaint();
    S.pan = null;
  });

  /* ---------------------------------------------------------------------- */
  /*  Pannello DM                                                           */
  /* ---------------------------------------------------------------------- */
  const GEN_PRESETS = {
    safehouse: {
      type: 'safehouse', light: 'candle', title: 'Safehouse del Culto — sala principale',
      details: 'with a parlor, a ritual chamber, a study, a kitchen and a central corridor',
      extra: 'a round oak table with nine chairs, a fireplace, red patterned rugs, a brass ritual beacon, candles, scattered papers',
    },
    manor: {
      type: 'manor', light: 'gas', title: 'Villa nobiliare — salone',
      details: 'with a ballroom, a dining room, a library, a parlor and a servants wing',
      extra: 'marble checkerboard floor, chandeliers, long dining table, velvet curtains, dark wood paneling',
    },
    warehouse: {
      type: 'warehouse', light: 'dark', title: 'Magazzino dell Aurora Order',
      details: 'with a large open floor, stacked crates, a mezzanine catwalk and a small office',
      extra: 'wooden crates, barrels, chains, a summoning circle painted on the floor, overturned shelves, dust',
    },
    sewer: {
      type: 'sewer', light: 'fog', title: 'Fogne di Tingen',
      details: 'with arched tunnels, a central water channel, narrow walkways and rusty pipes',
      extra: 'murky green water, moss, iron ladders, broken grates, a small cultist camp with crates and a brazier',
    },
    street: {
      type: 'street', light: 'fog', title: 'Strada di Tingen — notte',
      details: 'with cobblestones, townhouse facades, gas lamps, a hansom cab and a narrow alley',
      extra: 'wet cobblestones, puddles, glowing windows, wrought iron fences, crates and barrels near the walls',
    },
    crypt: {
      type: 'crypt', light: 'moon', title: 'Cripta sotto la cattedrale',
      details: 'with pillars, sarcophagi, arched niches and a central altar',
      extra: 'stone flagstones, cobwebs, melted candles, old bones, a dark ritual circle, damp walls',
    },
    hideout: {
      type: 'safehouse', light: 'gas', title: 'Hideout di Tingen',
      details: 'a Victorian criminal hideout on multiple floors, with a ground floor, an upper floor and a cellar connected by staircases, visible wooden doors',
      extra: 'richly furnished and cluttered: wooden tables, chairs, beds, cabinets, bookshelves, crates, barrels, rugs, fireplaces, candles, oil lamps, paintings, doors with wooden frames, staircases with visible steps and railings, secret doors, papers, bottles, chests, dust and wear',
      multi: 3, dungeonTitle: 'Hideout di Tingen',
    },
  };

  const GEN_LEVELS = [
    'the ground floor: main entrance door, parlor, kitchen, staircase going up',
    'the upper floor: bedrooms, a study, a hidden door, staircase going down',
    'the cellar: storage rooms, a secret shrine, stairs going up',
    'the attic: servant rooms, storage, a locked door, narrow stairs going down',
  ];

  const GEN_TYPES = {
    safehouse: 'a narrow Victorian townhouse interior',
    manor: 'a grand Victorian manor interior',
    warehouse: 'an abandoned Victorian brick warehouse interior',
    sewer: 'a Victorian brick sewer network',
    street: 'a foggy Victorian city street',
    crypt: 'an ancient stone crypt beneath a cathedral',
    cathedral: 'a Gothic cathedral interior',
    asylum: 'a Victorian asylum ward',
    other: 'an interior battlemap location',
  };

  const GEN_LIGHTS = {
    candle: 'lit by warm candles and a fireplace, deep shadows',
    gas: 'lit by warm gas lamps, evening shadows',
    rain: 'cold rainy daylight through tall windows, wet reflections',
    fog: 'thick creeping fog, diffuse cold light',
    moon: 'pale moonlight through windows, deep blue shadows',
    dark: 'very dark interior, scattered candles, heavy shadows',
  };

  const DEFAULT_NEGATIVE = 'text, labels, letters, numbers, grid lines, perspective view, isometric, 3d render, people, characters, ceiling, roof, watermark, logo, blurry, low contrast, distorted architecture';

  function genEl(id) { return document.getElementById(id); }

  function updateGenChars() {
    const p = genEl('genPrompt');
    const c = genEl('genChars');
    if (p && c) c.textContent = `${p.value.length} / 5000`;
  }

  function composeGenPrompt() {
    const prompt = genEl('genPrompt');
    if (!prompt) return;
    const type = genEl('genType')?.value || 'other';
    const light = genEl('genLight')?.value || 'candle';
    const details = (genEl('genDetails')?.value || '').trim();
    const extra = (genEl('genExtra')?.value || '').trim();
    const parts = [
      'Top-down orthographic battlemap, strict flat 2D view from directly above, roof removed, detailed floor plan',
      'walls seen from above, no perspective, no isometric, balanced exposure, readable detail in shadow, clear room boundaries, readable walls',
      GEN_TYPES[type] || GEN_TYPES.other,
      details,
      extra,
      GEN_LIGHTS[light] || GEN_LIGHTS.candle,
      'painted digital battlemap for tabletop RPG, high detail, crisp architecture, muted sepia and teal palette',
      'no text, no labels, no numbers, no grid, no people, no watermark',
    ];
    prompt.value = parts.filter(Boolean).join(', ').replace(/\s+/g, ' ').trim();
    S.gen.promptTouched = false;
    updateGenChars();
  }

  function syncGenMultiUi() {
    const on = !!genEl('genMulti')?.checked;
    const box = genEl('genMultiFields');
    if (box) box.hidden = !on;
    renderGen();
  }

  function applyGenPreset(name) {
    const p = GEN_PRESETS[name];
    if (!p) return;
    genEl('genType').value = p.type;
    genEl('genLight').value = p.light;
    genEl('genDetails').value = p.details;
    genEl('genExtra').value = p.extra;
    genEl('genTitle').value = p.title;
    const multi = genEl('genMulti');
    if (multi) multi.checked = !!p.multi;
    if (p.multi) {
      genEl('genLevels').value = String(p.multi);
      genEl('genDungeonTitle').value = p.dungeonTitle || p.title;
    }
    syncGenMultiUi();
    composeGenPrompt();
  }

  function setGenBadge() {
    const el = genEl('genBadge');
    if (!el) return;
    const job = S.gen.job;
    let text = 'AI';
    if (job && (job.status === 'queued' || job.status === 'running')) text = 'in corso';
    else if (job && job.status === 'done') text = 'pronta';
    else if (job && job.status === 'error') text = 'errore';
    el.textContent = text;
  }

  function renderGenStatus() {
    const box = genEl('genStatus');
    if (!box) return;
    const job = S.gen.job;
    const cfg = S.gen.config;
    if (!job) {
      if (!cfg) {
        box.innerHTML = '<div class="gen-empty"><span class="gen-glyph">✦</span><p>Controllo ComfyUI…</p></div>';
      } else if (!cfg.comfy.online) {
        box.innerHTML = `<div class="gen-error"><h3>ComfyUI non raggiungibile</h3>
          <p>Avvia ComfyUI su <code>${esc(cfg.comfy.url)}</code> e riapri questa finestra.</p>
          <p>${esc(cfg.comfy.error || '')}</p></div>`;
      } else {
        const m = cfg.comfy.models || {};
        box.innerHTML = `<div class="gen-empty"><span class="gen-glyph">✦</span>
          <p>ComfyUI online.<br>${esc(m.unet || 'Qwen')} · ${esc(m.clip || '')}<br>
          Pronto per generare a 1536×1024.</p></div>`;
      }
      return;
    }
    if (job.status === 'queued' || job.status === 'running') {
      const pos = job.queuePosition ? ` · in coda (#${job.queuePosition})` : '';
      const pct = Math.max(0, Math.min(100, Math.round((job.progress || 0) * 100)));
      const batch = S.gen.batch;
      const batchText = batch ? `Livello ${batch.index + 1}/${batch.total} · ` : '';
      box.innerHTML = `<div class="gen-running">
        <div class="gen-spinner"></div>
        <h3>${job.status === 'queued' ? 'In coda' : 'Generazione in corso'}</h3>
        <p>${batchText}Qwen Image 2.1 · ${job.width}×${job.height} · ${job.steps} step${pos}</p>
        <div class="gen-bar"><i style="width:${pct}%"></i></div>
        <span class="gen-timer" id="genElapsed">${pct ? pct + '% · ' : ''}${Math.round(job.elapsed || 0)} s</span>
      </div>`;
    } else if (job.status === 'done') {
      box.innerHTML = `<div class="gen-done"><h3>Mappa pronta</h3>
        <p>${esc(job.title)}<br>${job.width}×${job.height} · ${Math.round(job.elapsed || 0)} s</p></div>`;
    } else if (job.status === 'canceled') {
      box.innerHTML = '<div class="gen-error"><h3>Generazione annullata</h3><p>Nessuna immagine importata.</p></div>';
    } else {
      box.innerHTML = `<div class="gen-error"><h3>Generazione fallita</h3>
        <p>${esc(job.error || 'Errore sconosciuto')}</p></div>`;
    }
  }

  function renderGen() {
    renderGenStatus();
    const job = S.gen.job;
    const cfg = S.gen.config;
    const active = job && (job.status === 'queued' || job.status === 'running');
    const start = genEl('genStart');
    const openai = genEl('genOpenAI');
    const cancel = genEl('genCancel');
    const multiOn = !!genEl('genMulti')?.checked;
    const multiLevels = clamp(parseInt(genEl('genLevels')?.value, 10) || 3, 2, 4);
    if (start) {
      start.disabled = !!active || !!S.gen.submitting || !!S.gen.batch ||
        (cfg && !cfg.comfy.online) || (multiOn && cfg && !cfg.comfy.models?.ready);
      start.textContent = S.gen.submitting ? 'Invio…'
        : (multiOn ? `Genera ${multiLevels} livelli` : 'Genera con Qwen locale');
    }
    if (openai) {
      openai.disabled = !!active || !!S.gen.submitting || !!S.gen.batch ||
        !(cfg && cfg.openai.configured) || multiOn;
      openai.title = multiOn
        ? 'Il multi-livello è disponibile solo con Qwen locale'
        : (cfg && cfg.openai.configured
          ? 'Chiamata API a pagamento, con conferma'
          : 'Richiede OPENAI_API_KEY');
    }
    if (cancel) cancel.hidden = !active;
    const preview = genEl('genPreview');
    if (preview) {
      if (job && job.status === 'done' && job.mapId) {
        preview.innerHTML = `<img src="/maps/${encodeURIComponent(job.mapId)}.webp?t=${Math.round(job.created || 0)}" alt="Anteprima mappa generata">`;
      } else {
        preview.innerHTML = '';
      }
    }
    const hint = genEl('genHint');
    if (hint) {
      hint.textContent = S.gen.batch
        ? `Dungeon in generazione: ${S.gen.batch.mapIds.length}/${S.gen.batch.total} livelli completati.`
        : (active
          ? 'Puoi chiudere questa finestra: la generazione continua in background.'
          : 'Il modello locale può impiegare diversi minuti.');
    }
    setGenBadge();
  }

  function adoptGenJob(job) {
    S.gen.job = job;
    S.gen.lastStatus = job.status;
    renderGen();
    startGenPoll();
  }

  function startGenPoll() {
    clearInterval(S.gen.poll);
    const job = S.gen.job;
    if (!job || (job.status !== 'queued' && job.status !== 'running')) return;
    S.gen.poll = setInterval(async () => {
      if (!S.gen.job) return;
      try {
        const data = await api.genStatus(S.gen.job.id);
        if (data.job) updateGenJob(data.job);
      } catch (_) { /* server occupato: riprova */ }
    }, 1500);
  }

  async function updateGenJob(job) {
    const prev = S.gen.job ? S.gen.job.status : '';
    S.gen.job = job;
    renderGen();
    if (job.status === 'done' && prev !== 'done') {
      clearInterval(S.gen.poll);
      if (S.gen.batch) {
        await handleBatchDone(job);
        S.gen.lastStatus = job.status;
        return;
      }
      await refreshMaps(false);
      if (ROLE === 'dm' && genEl('genAutoOpen')?.checked && job.mapId) {
        await selectMap(job.mapId, { remote: true });
      }
      toast('Mappa generata e salvata in archivio');
    } else if ((job.status === 'error' || job.status === 'canceled') && prev !== job.status) {
      clearInterval(S.gen.poll);
      if (S.gen.batch) {
        S.gen.batch = null;
        renderGen();
        toast('Dungeon interrotto: la generazione si è fermata');
      }
    }
    S.gen.lastStatus = job.status;
  }

  async function startBatchLevel() {
    const batch = S.gen.batch;
    if (!batch) return;
    if (batch.index >= batch.total) {
      await finalizeBatch(batch);
      return;
    }
    const idx = batch.index;
    const level = GEN_LEVELS[Math.min(idx, GEN_LEVELS.length - 1)];
    const prompt = `${batch.basePrompt} This is level ${idx + 1} of ${batch.total}: ${level}. ` +
      'Include visible wooden doors and a staircase connecting the levels.';
    const body = {
      provider: 'comfy',
      prompt,
      title: `${batch.title} — livello ${idx + 1}`,
      negative: batch.negative,
      width: batch.width,
      height: batch.height,
      steps: batch.steps,
      seed: batch.seed ? batch.seed + idx * 101 : 0,
    };
    S.gen.submitting = true;
    renderGen();
    try {
      const res = await api.genSubmit(body);
      adoptGenJob(res.job);
    } catch (err) {
      S.gen.batch = null;
      S.gen.job = {
        id: 'errore', status: 'error', error: err.message,
        title: 'Errore', width: batch.width, height: batch.height, steps: 0,
        elapsed: 0, created: Date.now() / 1000,
      };
      renderGen();
      toast(`Livello non avviato: ${err.message}`);
    } finally {
      S.gen.submitting = false;
      renderGen();
    }
  }

  async function handleBatchDone(job) {
    const batch = S.gen.batch;
    if (!batch) return;
    if (!job.mapId) {
      S.gen.batch = null;
      toast('Livello generato senza immagine: dungeon annullato');
      renderGen();
      return;
    }
    batch.mapIds.push(job.mapId);
    batch.index += 1;
    renderGen();
    if (batch.index < batch.total) {
      toast(`Livello ${batch.index}/${batch.total} completato`);
      setTimeout(() => { startBatchLevel(); }, 400);
      return;
    }
    await finalizeBatch(batch);
  }

  async function finalizeBatch(batch) {
    if (!batch || !batch.mapIds.length) {
      S.gen.batch = null;
      renderGen();
      return;
    }
    try {
      const res = await api.createDungeon(batch.title, batch.mapIds);
      S.dungeons = res.dungeons || S.dungeons;
      S.dungeonId = res.dungeon ? res.dungeon.id : null;
      await refreshMaps(false);
      renderDungeonPanel();
      if (batch.autoOpen) {
        await selectMap(batch.mapIds[0], { remote: true });
      }
      toast(`Dungeon "${batch.title}" creato con ${batch.mapIds.length} livelli`);
    } catch (err) {
      toast(`Mappe pronte, ma dungeon non creato: ${err.message}`);
    } finally {
      S.gen.batch = null;
      renderGen();
      renderDungeonPanel();
    }
  }

  async function loadGenConfig() {
    try {
      const data = await api.genConfig();
      S.gen.config = data.config;
      const active = (data.jobs || []).find(j => j.status === 'queued' || j.status === 'running');
      if (active && !S.gen.job) adoptGenJob(active);
      else renderGen();
    } catch (err) {
      S.gen.config = null;
      const box = genEl('genStatus');
      if (box) box.innerHTML = `<div class="gen-error"><h3>Server non raggiungibile</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  function openGenerator() {
    S.gen.open = true;
    const modal = genEl('genModal');
    if (!modal) return;
    modal.hidden = false;
    if (!genEl('genPrompt').value.trim()) applyGenPreset('safehouse');
    if (!genEl('genNegative').value.trim()) genEl('genNegative').value = DEFAULT_NEGATIVE;
    updateGenChars();
    renderGen();
    loadGenConfig();
  }

  function closeGenerator() {
    S.gen.open = false;
    const modal = genEl('genModal');
    if (modal) modal.hidden = true;
  }

  async function submitGen(provider) {
    if (S.gen.submitting || S.gen.batch) return;
    const prompt = genEl('genPrompt').value.trim();
    if (prompt.length < 12) {
      toast('Scrivi un prompt un po\' più dettagliato');
      return;
    }
    let [width, height] = (genEl('genSize').value || '1536x1024').split('x').map(Number);
    if (provider === 'openai') {
      if (!confirm('La generazione con OpenAI è a pagamento e viene addebitata sul tuo account API. Procedere?')) return;
      width = 1536;
      height = 1024;
    }
    const type = genEl('genType').value;
    const title = genEl('genTitle').value.trim()
      || `Mappa AI — ${genEl('genType').selectedOptions[0]?.textContent || type}`;

    const multi = provider === 'comfy' && !!genEl('genMulti')?.checked;
    if (provider === 'openai' && genEl('genMulti')?.checked) {
      toast('Il multi-livello è disponibile solo con Qwen locale');
      return;
    }
    if (multi) {
      const total = clamp(parseInt(genEl('genLevels')?.value, 10) || 3, 2, 4);
      const dungeonTitle = (genEl('genDungeonTitle')?.value || '').trim() || title;
      S.gen.batch = {
        total,
        index: 0,
        mapIds: [],
        title: dungeonTitle,
        basePrompt: prompt,
        negative: genEl('genNegative').value.trim(),
        width,
        height,
        steps: Number(genEl('genSteps').value) || 20,
        seed: Number(genEl('genSeed').value) || 0,
        autoOpen: !!genEl('genAutoOpen')?.checked,
      };
      await startBatchLevel();
      return;
    }

    const body = {
      provider, prompt, title,
      negative: genEl('genNegative').value.trim(),
      width, height,
      steps: Number(genEl('genSteps').value) || 20,
      seed: Number(genEl('genSeed').value) || 0,
    };
    S.gen.submitting = true;
    renderGen();
    try {
      const res = await api.genSubmit(body);
      adoptGenJob(res.job);
      toast(provider === 'openai' ? 'Richiesta inviata a OpenAI' : 'Generazione avviata su Qwen locale');
    } catch (err) {
      S.gen.job = {
        id: 'errore', status: 'error', error: err.message,
        title: 'Errore', width, height, steps: 0, elapsed: 0, created: Date.now() / 1000,
      };
      renderGen();
      toast('Generazione non avviata');
    } finally {
      S.gen.submitting = false;
      renderGen();
    }
  }

  function bindGenUi() {
    const open = genEl('openGen');
    if (open) open.addEventListener('click', openGenerator);
    const close = genEl('genClose');
    if (close) close.addEventListener('click', closeGenerator);
    const modal = genEl('genModal');
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeGenerator(); });

    document.querySelectorAll('[data-preset]').forEach(btn => {
      btn.addEventListener('click', () => applyGenPreset(btn.dataset.preset));
    });
    ['genType', 'genLight', 'genDetails', 'genExtra'].forEach(id => {
      const el = genEl(id);
      if (el) el.addEventListener('input', () => { if (!S.gen.promptTouched) composeGenPrompt(); });
      if (el) el.addEventListener('change', () => { if (!S.gen.promptTouched) composeGenPrompt(); });
    });
    const prompt = genEl('genPrompt');
    if (prompt) prompt.addEventListener('input', () => {
      S.gen.promptTouched = true;
      updateGenChars();
    });
    const compose = genEl('genCompose');
    if (compose) compose.addEventListener('click', composeGenPrompt);
    const start = genEl('genStart');
    if (start) start.addEventListener('click', () => submitGen('comfy'));
    const openai = genEl('genOpenAI');
    if (openai) openai.addEventListener('click', () => submitGen('openai'));
    const multi = genEl('genMulti');
    if (multi) multi.addEventListener('change', syncGenMultiUi);
    const levels = genEl('genLevels');
    if (levels) levels.addEventListener('change', () => renderGen());
    const dungeonTitle = genEl('genDungeonTitle');
    if (dungeonTitle) dungeonTitle.addEventListener('input', () => renderGen());
    const cancel = genEl('genCancel');
    if (cancel) cancel.addEventListener('click', async () => {
      if (!S.gen.job) return;
      try {
        await api.genCancel(S.gen.job.id);
        if (S.gen.batch) {
          S.gen.batch = null;
          renderGen();
        }
        toast('Annullamento richiesto');
      } catch (err) {
        toast(`Annullamento non riuscito: ${err.message}`);
      }
    });
  }

  function currentDungeon() {
    return S.dungeons.find(d => d.id === S.dungeonId) || null;
  }

  function dungeonIndexForMap(mapId) {
    const d = currentDungeon();
    if (!d) return -1;
    return d.sections.findIndex(s => s.map === mapId);
  }

  function syncDungeonForMap(mapId) {
    const d = S.dungeons.find(x => x.sections.some(s => s.map === mapId));
    S.dungeonId = d ? d.id : null;
  }

  function renderDungeonPanel() {
    const sel = $('#dungeonSelect');
    const list = $('#dungeonSections');
    const tag = $('#dungeonTag');
    const prev = $('#dungeonPrev');
    const next = $('#dungeonNext');
    const del = $('#dungeonDelete');
    const linkBtn = $('#dungeonLink');
    const editSections = $('#dungeonEditSections');
    if (!sel || !list) return;

    if (!S.dungeons.length) {
      sel.innerHTML = '<option value="">Nessun dungeon</option>';
      sel.disabled = true;
      list.innerHTML = '<p class="token-empty">Crea un gruppo di mappe per giocare un dungeon a sezioni.</p>';
      if (tag) tag.textContent = '—';
      if (prev) prev.disabled = true;
      if (next) next.disabled = true;
      if (del) del.hidden = true;
      if (linkBtn) linkBtn.disabled = true;
      if (editSections) editSections.disabled = true;
      const linkBox = $('#dungeonLinks');
      if (linkBox) linkBox.innerHTML = '';
      return;
    }

    sel.disabled = false;
    sel.innerHTML = '<option value="">— scegli —</option>' + S.dungeons.map(d =>
      `<option value="${esc(d.id)}">${esc(d.title)}</option>`).join('');
    sel.value = S.dungeonId || '';

    const d = currentDungeon();
    if (!d) {
      list.innerHTML = '<p class="token-empty">Scegli un dungeon dall\'elenco.</p>';
      if (tag) tag.textContent = '—';
      if (prev) prev.disabled = true;
      if (next) next.disabled = true;
      if (del) del.hidden = true;
      if (linkBtn) linkBtn.disabled = true;
      if (editSections) editSections.disabled = true;
      const linkBox = $('#dungeonLinks');
      if (linkBox) linkBox.innerHTML = '';
      return;
    }

    if (linkBtn) linkBtn.disabled = d.sections.length < 2;
    if (editSections) editSections.disabled = false;
    const idx = dungeonIndexForMap(S.mapId);
    list.innerHTML = d.sections.map((s, i) => `
      <button class="dungeon-item${s.map === S.mapId ? ' is-active' : ''}" data-map="${esc(s.map)}" type="button">
        <span class="di-num">${i + 1}</span>
        <span class="di-label">${esc(s.label)}</span>
        ${s.map === S.mapId ? '<span class="di-cur">qui</span>' : ''}
      </button>`).join('');
    if (tag) tag.textContent = idx >= 0 ? `${idx + 1}/${d.sections.length}` : `—/${d.sections.length}`;
    if (prev) prev.disabled = idx <= 0;
    if (next) next.disabled = idx < 0 || idx >= d.sections.length - 1;
    if (del) del.hidden = false;
    const linkBox = $('#dungeonLinks');
    if (linkBox) {
      const links = (d.links || []).filter(l => l.from === S.mapId);
      linkBox.innerHTML = links.length
        ? links.map((l, i) => {
            const target = d.sections.find(s => s.map === l.to);
            return `<button class="dungeon-link" type="button"
              data-link-id="${esc(l.id || '')}" data-link-index="${i}">
              <span class="dl-label">${esc(l.label || (l.kind === 'door' ? 'Porta' : 'Scale'))}</span>
              <span class="dl-to">${esc(target ? target.label : '?')} →</span>
            </button>`;
          }).join('')
        : '<p class="hint">Nessun passaggio da qui. Usa “Succ.” o “Collega porta/scale…”.</p>';
    }
  }

  async function travelToMap(toMap) {
    if (!S.mapId || !toMap || toMap === S.mapId) return;
    const meta = S.maps.find(m => m.id === toMap);
    if (!meta) {
      toast('Mappa di destinazione non trovata');
      return;
    }
    const fromMap = S.mapId;
    const carry = $('#carryAllies') ? $('#carryAllies').checked : true;
    try {
      const res = await api.travel(fromMap, toMap, carry);
      if (res.tokens) {
        S.tokens[fromMap] = res.tokens.from || [];
        S.tokens[toMap] = res.tokens.to || [];
      }
      await showMap(meta, { fit: true });
      renderTokenList();
      const d = currentDungeon();
      const section = d ? d.sections.find(s => s.map === toMap) : null;
      if (section) toast(`Sezione: ${section.label}`);
    } catch (err) {
      toast(`Viaggio non riuscito: ${err.message}`);
    }
  }

  function startLinkMode() {
    const d = currentDungeon();
    if (!d) {
      toast('Seleziona prima un dungeon');
      return;
    }
    if (d.sections.length < 2) {
      toast('Il dungeon ha bisogno di almeno due sezioni');
      return;
    }
    S.linkMode = 'source';
    S.linkSource = null;
    S.linkDraft = null;
    if (S.gridMove) setGridMove(false);
    S.measureTool = null;
    S.measureDraft = null;
    S.tokenMode = null;
    updateMeasureUi();
    updateCursor();
    toast('Clicca il punto di partenza sulla mappa');
  }

  function openLinkModalAt(p) {
    const d = currentDungeon();
    if (!d) return;
    const targets = d.sections.filter(s => s.map !== S.mapId);
    if (!targets.length) {
      toast('Nessuna sezione di destinazione');
      return;
    }
    S.linkMode = null;
    S.linkSource = { x: p.x, y: p.y };
    S.linkDraft = {
      sourceMap: S.mapId,
      x: p.x,
      y: p.y,
      targetId: targets[0].map,
      kind: $('#linkKind')?.value === 'door' ? 'door' : 'stairs',
      label: $('#linkLabel')?.value || 'Scale',
    };
    const sel = $('#linkTarget');
    if (sel) {
      sel.innerHTML = targets.map(s =>
        `<option value="${esc(s.map)}">${esc(s.label)}</option>`).join('');
    }
    const info = $('#linkSourceText');
    if (info) info.textContent = `Partenza: ${S.map ? S.map.title : 'mappa'} · x ${Math.round(p.x)}, y ${Math.round(p.y)}`;
    const label = $('#linkLabel');
    if (label) label.value = $('#linkKind')?.value === 'door' ? 'Porta' : 'Scale';
    const modal = $('#linkModal');
    if (modal) modal.hidden = false;
    S.linkModalOpen = true;
    updateCursor();
  }

  function closeLinkModal() {
    S.linkModalOpen = false;
    const modal = $('#linkModal');
    if (modal) modal.hidden = true;
    updateCursor();
  }

  async function cancelLinkFlow() {
    const draft = S.linkDraft;
    closeLinkModal();
    S.linkMode = null;
    S.linkDraft = null;
    S.linkSource = null;
    updateCursor();
    if (draft && draft.sourceMap && S.mapId !== draft.sourceMap) {
      const source = S.maps.find(m => m.id === draft.sourceMap);
      if (source) await showMap(source, { fit: true });
    }
  }

  async function beginLinkLanding() {
    const d = currentDungeon();
    const draft = S.linkDraft;
    const targetId = $('#linkTarget')?.value;
    if (!d || !draft || !targetId) return;
    const target = S.maps.find(m => m.id === targetId);
    if (!target) {
      toast('Sezione di destinazione non trovata');
      return;
    }
    const kind = $('#linkKind')?.value === 'door' ? 'door' : 'stairs';
    const label = ($('#linkLabel')?.value || '').trim() || (kind === 'door' ? 'Porta' : 'Scale');
    draft.targetId = targetId;
    draft.kind = kind;
    draft.label = label;
    closeLinkModal();
    await showMap(target, { fit: true });
    S.linkDraft = draft;
    S.linkMode = 'landing';
    updateCursor();
    toast(`Clicca il punto di arrivo su ${target.title}`);
  }

  async function completeLinkAt(p) {
    const d = currentDungeon();
    const draft = S.linkDraft;
    if (!d || !draft) return;
    const sourceMeta = S.maps.find(m => m.id === draft.sourceMap);
    if (!sourceMeta) {
      toast('Mappa di partenza non trovata');
      return;
    }
    const links = (d.links || [])
      .filter(l => Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)))
      .map(l => ({
        id: l.id, from: l.from, to: l.to, x: Number(l.x), y: Number(l.y),
        tx: Number(l.tx), ty: Number(l.ty), kind: l.kind || 'stairs', label: l.label || '',
      }));
    links.push({
      id: uid(), from: draft.sourceMap, to: S.mapId,
      x: draft.x, y: draft.y, tx: p.x, ty: p.y,
      kind: draft.kind, label: draft.label,
    });
    links.push({
      id: uid(), from: S.mapId, to: draft.sourceMap,
      x: p.x, y: p.y, tx: draft.x, ty: draft.y,
      kind: draft.kind, label: 'Ritorno',
    });
    try {
      const res = await api.updateDungeon(d.id, links);
      S.dungeons = res.dungeons || S.dungeons;
      S.dungeonId = res.dungeon ? res.dungeon.id : S.dungeonId;
      S.linkDraft = null;
      S.linkMode = null;
      S.linkSource = null;
      await showMap(sourceMeta, { fit: true });
      renderDungeonPanel();
      toast(`Collegamento creato: ${draft.label}`);
    } catch (err) {
      toast(`Collegamento non creato: ${err.message}`);
    }
  }

  function openSectionsEditor() {
    const d = currentDungeon();
    if (!d) {
      toast('Seleziona prima un dungeon');
      return;
    }
    S.sectionDraft = d.sections.map(s => ({ map: s.map, label: s.label }));
    S.sectionsModalOpen = true;
    renderSectionsEditor();
    const modal = $('#sectionsModal');
    if (modal) modal.hidden = false;
  }

  function renderSectionsEditor() {
    const box = $('#sectionEditor');
    if (!box) return;
    const draft = S.sectionDraft || [];
    box.innerHTML = draft.map((s, i) => `
      <div class="section-row">
        <span class="section-pos">${i + 1}</span>
        <input type="text" maxlength="60" data-label="${i}" value="${esc(s.label || s.map)}"
               aria-label="Nome sezione ${i + 1}">
        <button class="section-move" type="button" data-dir="-1" data-i="${i}"
                title="Sposta su" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="section-move" type="button" data-dir="1" data-i="${i}"
                title="Sposta giù" ${i === draft.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="section-move section-del" type="button" data-del="${i}"
                title="Rimuovi sezione" ${draft.length <= 2 || s.map === S.mapId ? 'disabled' : ''}>×</button>
      </div>`).join('');
    const count = $('#sectionCount');
    if (count) count.textContent = `${draft.length} sezioni`;
  }

  function moveSection(index, delta) {
    const draft = S.sectionDraft;
    if (!draft) return;
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    const [item] = draft.splice(index, 1);
    draft.splice(target, 0, item);
    renderSectionsEditor();
  }

  function removeSection(index) {
    const draft = S.sectionDraft;
    if (!draft) return;
    if (draft.length <= 2) {
      toast('Un dungeon deve avere almeno due sezioni');
      return;
    }
    if (draft[index]?.map === S.mapId) {
      toast('Non puoi rimuovere la sezione in cui ti trovi');
      return;
    }
    draft.splice(index, 1);
    renderSectionsEditor();
  }

  async function saveSections() {
    const d = currentDungeon();
    const draft = S.sectionDraft;
    if (!d || !draft || draft.length < 2) return;
    try {
      const res = await api.updateSections(d.id, draft);
      S.dungeons = res.dungeons || S.dungeons;
      S.dungeonId = res.dungeon ? res.dungeon.id : S.dungeonId;
      closeSectionsEditor();
      renderDungeonPanel();
      toast('Sezioni aggiornate');
    } catch (err) {
      toast(`Sezioni non salvate: ${err.message}`);
    }
  }

  function closeSectionsEditor() {
    S.sectionsModalOpen = false;
    S.sectionDraft = null;
    const modal = $('#sectionsModal');
    if (modal) modal.hidden = true;
  }

  function bindSectionsUi() {
    const open = $('#dungeonEditSections');
    if (open) open.addEventListener('click', openSectionsEditor);
    const close = $('#sectionsClose');
    if (close) close.addEventListener('click', closeSectionsEditor);
    const cancel = $('#sectionCancel');
    if (cancel) cancel.addEventListener('click', closeSectionsEditor);
    const save = $('#sectionSave');
    if (save) save.addEventListener('click', saveSections);
    const modal = $('#sectionsModal');
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeSectionsEditor(); });
    const box = $('#sectionEditor');
    if (box) {
      box.addEventListener('click', (e) => {
        const move = e.target.closest('[data-dir]');
        if (move) {
          moveSection(Number(move.dataset.i), Number(move.dataset.dir));
          return;
        }
        const del = e.target.closest('[data-del]');
        if (del) removeSection(Number(del.dataset.del));
      });
      box.addEventListener('input', (e) => {
        const input = e.target.closest('[data-label]');
        if (!input) return;
        const idx = Number(input.dataset.label);
        if (S.sectionDraft?.[idx]) S.sectionDraft[idx].label = input.value;
      });
    }
  }

  function bindLinkUi() {
    const start = $('#dungeonLink');
    if (start) start.addEventListener('click', startLinkMode);
    const close = $('#linkClose');
    if (close) close.addEventListener('click', cancelLinkFlow);
    const cancel = $('#linkCancel');
    if (cancel) cancel.addEventListener('click', cancelLinkFlow);
    const modal = $('#linkModal');
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) cancelLinkFlow(); });
    const create = $('#linkCreate');
    if (create) create.addEventListener('click', beginLinkLanding);
    const kind = $('#linkKind');
    if (kind) kind.addEventListener('change', () => {
      const label = $('#linkLabel');
      if (label) label.value = kind.value === 'door' ? 'Porta' : 'Scale';
    });
  }

  function renderDungeonPicker() {
    const box = $('#dungeonPicker');
    if (!box || !S.dungeonDraft) return;
    box.innerHTML = S.dungeonDraft.map((row, i) => {
      const m = S.maps.find(x => x.id === row.id);
      if (!m) return '';
      return `<div class="dp-row${row.selected ? ' is-selected' : ''}" data-index="${i}">
        <input type="checkbox" ${row.selected ? 'checked' : ''} aria-label="Seleziona ${esc(m.title)}">
        <img src="${esc(m.thumb)}" alt="" loading="lazy">
        <span class="dp-title">${esc(m.title)}</span>
        <span class="dp-order">
          <button type="button" data-move="-1" title="Su" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" data-move="1" title="Giù" ${i === S.dungeonDraft.length - 1 ? 'disabled' : ''}>↓</button>
        </span>
      </div>`;
    }).join('');
    const count = S.dungeonDraft.filter(r => r.selected).length;
    const el = $('#dungeonCount');
    if (el) el.textContent = `${count} sezioni`;
    const create = $('#dungeonCreate');
    if (create) create.disabled = count < 2;
  }

  function openDungeonModal() {
    S.dungeonModalOpen = true;
    S.dungeonDraft = S.maps.map(m => ({ id: m.id, selected: false }));
    const modal = $('#dungeonModal');
    if (!modal) return;
    modal.hidden = false;
    $('#dungeonTitle').value = '';
    renderDungeonPicker();
  }

  function closeDungeonModal() {
    S.dungeonModalOpen = false;
    const modal = $('#dungeonModal');
    if (modal) modal.hidden = true;
  }

  function moveDungeonDraft(index, delta) {
    if (!S.dungeonDraft) return;
    const target = index + delta;
    if (target < 0 || target >= S.dungeonDraft.length) return;
    const [row] = S.dungeonDraft.splice(index, 1);
    S.dungeonDraft.splice(target, 0, row);
    renderDungeonPicker();
  }

  async function createDungeonFromDraft() {
    const title = ($('#dungeonTitle')?.value || '').trim();
    const maps = (S.dungeonDraft || []).filter(r => r.selected).map(r => r.id);
    if (maps.length < 2) {
      toast('Seleziona almeno due mappe');
      return;
    }
    try {
      const res = await api.createDungeon(title || 'Nuovo dungeon', maps);
      S.dungeons = res.dungeons || S.dungeons;
      if (res.dungeon) S.dungeonId = res.dungeon.id;
      closeDungeonModal();
      renderDungeonPanel();
      toast(`Dungeon creato: ${res.dungeon?.title || title}`);
    } catch (err) {
      toast(`Dungeon non creato: ${err.message}`);
    }
  }

  async function deleteCurrentDungeon() {
    const d = currentDungeon();
    if (!d) return;
    if (!window.confirm(`Eliminare il gruppo "${d.title}"? Le mappe restano in archivio.`)) return;
    try {
      const res = await api.deleteDungeon(d.id);
      S.dungeons = res.dungeons || S.dungeons.filter(x => x.id !== d.id);
      S.dungeonId = null;
      renderDungeonPanel();
      toast('Dungeon eliminato');
    } catch (err) {
      toast(`Eliminazione non riuscita: ${err.message}`);
    }
  }

  function bindDungeonUi() {
    const sel = $('#dungeonSelect');
    if (sel) sel.addEventListener('change', () => {
      S.dungeonId = sel.value || null;
      renderDungeonPanel();
    });
    const list = $('#dungeonSections');
    if (list) list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-map]');
      if (btn) travelToMap(btn.dataset.map);
    });
    const linksBox = $('#dungeonLinks');
    if (linksBox) linksBox.addEventListener('click', (e) => {
      const btn = e.target.closest('.dungeon-link');
      if (!btn) return;
      const d = currentDungeon();
      if (!d) return;
      let link = (d.links || []).find(l => l.id && l.id === btn.dataset.linkId);
      if (!link) {
        const idx = Number(btn.dataset.linkIndex);
        link = (d.links || []).filter(l => l.from === S.mapId)[idx];
      }
      if (link) travelLink(link);
    });
    const prev = $('#dungeonPrev');
    const next = $('#dungeonNext');
    if (prev) prev.addEventListener('click', () => {
      const d = currentDungeon();
      const idx = dungeonIndexForMap(S.mapId);
      if (d && idx > 0) travelToMap(d.sections[idx - 1].map);
    });
    if (next) next.addEventListener('click', () => {
      const d = currentDungeon();
      const idx = dungeonIndexForMap(S.mapId);
      if (d && idx >= 0 && idx < d.sections.length - 1) travelToMap(d.sections[idx + 1].map);
    });
    const newBtn = $('#dungeonNew');
    if (newBtn) newBtn.addEventListener('click', openDungeonModal);
    const closeBtn = $('#dungeonClose');
    if (closeBtn) closeBtn.addEventListener('click', closeDungeonModal);
    const cancelBtn = $('#dungeonCancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeDungeonModal);
    const modal = $('#dungeonModal');
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeDungeonModal(); });
    const createBtn = $('#dungeonCreate');
    if (createBtn) createBtn.addEventListener('click', createDungeonFromDraft);
    const del = $('#dungeonDelete');
    if (del) del.addEventListener('click', deleteCurrentDungeon);

    const picker = $('#dungeonPicker');
    if (picker) picker.addEventListener('click', (e) => {
      const row = e.target.closest('.dp-row');
      if (!row || !S.dungeonDraft) return;
      const idx = Number(row.dataset.index);
      const move = e.target.closest('[data-move]');
      if (move) {
        moveDungeonDraft(idx, Number(move.dataset.move));
        return;
      }
      const cb = row.querySelector('input[type="checkbox"]');
      if (!cb) return;
      if (e.target !== cb) cb.checked = !cb.checked;
      S.dungeonDraft[idx].selected = cb.checked;
      renderDungeonPicker();
    });
  }

  const METERS_PER_SQUARE = 1.5;
  const HALF_CONE = Math.atan(0.5);
  const EFFECT_STYLE = {
    sphere: { rgb: '224, 160, 80', label: 'Sfera' },
    cone: { rgb: '208, 106, 74', label: 'Cono' },
    line: { rgb: '111, 154, 176', label: 'Linea' },
  };

  function fmtMeters(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
  }

  function bindTableUi() {
    const cb = $('#tableMode');
    if (cb) cb.addEventListener('change', () => {
      S.tableMode = cb.checked;
      applyTableMode(true);
      api.options({ tableMode: S.tableMode }).catch(() => toast('Scala tavolo non sincronizzata'));
      toast(S.tableMode ? 'Scala tavolo attiva: zoom bloccato' : 'Scala tavolo disattivata');
    });
    const px = $('#tablePx');
    if (px) {
      const save = debounce(() => {
        S.tablePx = clamp(parseInt(px.value, 10) || 70, 30, 180);
        updateTableUi();
        if (S.tableMode) applyTableMode(true);
        api.options({ tablePx: S.tablePx }).catch(() => toast('Scala tavolo non sincronizzata'));
      }, 260);
      px.addEventListener('input', save);
    }
  }

  function currentViews() {
    return (S.mapId && S.views[S.mapId]) || [];
  }

  function renderViewList() {
    const box = $('#viewList');
    const count = $('#viewCount');
    if (!box) return;
    const views = currentViews();
    if (count) count.textContent = String(views.length);
    if (!views.length) {
      box.innerHTML = '<p class="view-empty">Nessuna vista salvata su questa mappa.</p>';
      return;
    }
    box.innerHTML = views.map(v => `
      <div class="view-item" data-id="${esc(v.id)}" title="Vai a ${esc(v.name)}">
        <span class="v-name">${esc(v.name)}</span>
        <button class="v-del" data-del="${esc(v.id)}" type="button" title="Elimina vista">×</button>
      </div>`).join('');
  }

  async function saveCurrentView() {
    if (!S.mapId || !S.mapImg) {
      toast('Nessuna mappa su cui salvare la vista');
      return;
    }
    const input = $('#viewName');
    const name = (input?.value || '').trim() || `Vista ${currentViews().length + 1}`;
    const cx = (W / 2 - S.view.x) / S.view.scale;
    const cy = (H / 2 - S.view.y) / S.view.scale;
    try {
      const res = await api.views(S.mapId, 'add', { name, cx, cy, scale: S.view.scale });
      S.views[S.mapId] = res.views || [];
      if (input) input.value = '';
      renderViewList();
      toast(`Vista salvata: ${name}`);
    } catch (err) {
      toast(`Vista non salvata: ${err.message}`);
    }
  }

  async function deleteView(id) {
    if (!S.mapId) return;
    try {
      const res = await api.views(S.mapId, 'delete', { id });
      S.views[S.mapId] = res.views || [];
      renderViewList();
    } catch (err) {
      toast(`Vista non eliminata: ${err.message}`);
    }
  }

  function applyView(view) {
    if (!S.mapImg) return;
    const scale = S.tableMode ? tableScale() : (view.scale || S.view.scale);
    centerAt(view.cx, view.cy, scale);
    if ($('#syncView')?.checked) {
      api.focus(S.mapId, view.cx, view.cy, scale).catch(() => toast('Vista non inviata al tavolo'));
    }
    toast(`Vista: ${view.name}`);
  }

  function bindViewsUi() {
    const save = $('#viewSave');
    if (save) save.addEventListener('click', saveCurrentView);
    const name = $('#viewName');
    if (name) name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveCurrentView();
      }
    });
    const list = $('#viewList');
    if (list) list.addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        deleteView(del.dataset.del);
        return;
      }
      const row = e.target.closest('.view-item');
      if (!row) return;
      const view = currentViews().find(v => v.id === row.dataset.id);
      if (view) applyView(view);
    });
  }

  function applyFocus(mapId, cx, cy, scale) {
    if (mapId !== S.mapId || !S.mapImg) return;
    const sc = S.tableMode ? tableScale() : scale;
    centerAt(cx, cy, sc);
  }

  function renderMeasureTag() {
    const tag = $('#measureTag');
    if (!tag) return;
    const t = S.template;
    if (S.measureTool === 'ruler') tag.textContent = 'Righello';
    else if (S.measureTool) tag.textContent = `${EFFECT_STYLE[S.measureTool].label} ${fmtMeters(S.measureMeters)} m`;
    else if (t) tag.textContent = `${EFFECT_STYLE[t.type].label} ${fmtMeters(t.meters)} m`;
    else tag.textContent = '—';
  }

  function updateMeasureUi() {
    document.querySelectorAll('.measure-btn').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.measure === S.measureTool);
    });
    const label = $('#measureLabel');
    const meters = $('#measureMeters');
    if (label) {
      label.textContent = S.measureTool === 'cone' || S.measureTool === 'line'
        ? 'Lunghezza' : (S.measureTool === 'ruler' ? 'Righello' : 'Raggio');
    }
    if (meters) {
      meters.disabled = !S.measureTool || S.measureTool === 'ruler';
      if (document.activeElement !== meters) meters.value = String(S.measureMeters);
    }
    renderMeasureTag();
  }

  function setMeasureTool(tool) {
    S.measureTool = S.measureTool === tool ? null : tool;
    S.measureDraft = null;
    S.pingMode = false;
    S.tokenMode = null;
    S.linkMode = null;
    if (S.gridMove) setGridMove(false);
    if (S.measureTool && S.measureTool !== 'ruler') {
      S.measureMeters = S.measureTool === 'sphere' ? 6 : (S.measureTool === 'cone' ? 4.5 : 9);
    }
    document.querySelectorAll('.token-btn').forEach(b => b.classList.remove('is-active'));
    updateMeasureUi();
    updateCursor();
    invalidate();
  }

  function updateTemplateSize(value) {
    S.measureMeters = clamp(Number(value) || 1.5, 1.5, 60);
    const input = $('#measureMeters');
    if (input && document.activeElement !== input) input.value = String(S.measureMeters);
    renderMeasureTag();
    if (S.template && (!S.measureTool || S.template.type === S.measureTool)) {
      S.template.meters = S.measureMeters;
      pushTemplate(S.template);
    }
    invalidate();
  }

  function pushTemplate(template) {
    S.template = template;
    if (S.mapId) {
      if (template) S.templates[S.mapId] = template;
      else delete S.templates[S.mapId];
    }
    const sync = $('#measureSync') ? $('#measureSync').checked : true;
    if (S.mapId) {
      if (sync) api.template(S.mapId, template).catch(() => toast('Effetto non sincronizzato'));
      else api.template(S.mapId, null).catch(() => { /* ignore */ });
    }
    renderMeasureTag();
    invalidate();
  }

  function clearTemplate() {
    S.measureDraft = null;
    pushTemplate(null);
    toast('Effetto rimosso');
  }

  function bindMeasureUi() {
    document.querySelectorAll('.measure-btn').forEach(btn => {
      btn.addEventListener('click', () => setMeasureTool(btn.dataset.measure));
    });
    const meters = $('#measureMeters');
    if (meters) {
      meters.addEventListener('input', () => {
        S.measureMeters = clamp(Number(meters.value) || 1.5, 1.5, 60);
        renderMeasureTag();
      });
      meters.addEventListener('change', () => updateTemplateSize(meters.value));
    }
    document.querySelectorAll('[data-meters]').forEach(btn => {
      btn.addEventListener('click', () => {
        S.measureMeters = Number(btn.dataset.meters);
        if (meters) meters.value = String(S.measureMeters);
        updateTemplateSize(S.measureMeters);
      });
    });
    const clear = $('#measureClear');
    if (clear) clear.addEventListener('click', clearTemplate);
  }

  function effectCells(t) {
    const px = S.grid.px || 70;
    const ox = S.grid.offsetX || 0;
    const oy = S.grid.offsetY || 0;
    const meters = Number(t.meters) || 1.5;
    const len = (meters / METERS_PER_SQUARE) * px;
    const x = Number(t.x) || 0;
    const y = Number(t.y) || 0;
    const angle = Number(t.angle) || 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minX = x - len - px;
    let maxX = x + len + px;
    let minY = y - len - px;
    let maxY = y + len + px;
    if (t.type === 'sphere') {
      minX = x - len; maxX = x + len; minY = y - len; maxY = y + len;
    } else {
      const ex = x + cos * len;
      const ey = y + sin * len;
      minX = Math.min(x, ex) - px;
      maxX = Math.max(x, ex) + px;
      minY = Math.min(y, ey) - px;
      maxY = Math.max(y, ey) + px;
    }
    const i0 = Math.floor((minX - ox) / px) - 1;
    const i1 = Math.ceil((maxX - ox) / px) + 1;
    const j0 = Math.floor((minY - oy) / px) - 1;
    const j1 = Math.ceil((maxY - oy) / px) + 1;
    const maxCells = 8000;
    const cells = [];
    for (let j = j0; j <= j1 && cells.length < maxCells; j += 1) {
      for (let i = i0; i <= i1 && cells.length < maxCells; i += 1) {
        const cx = ox + (i + 0.5) * px;
        const cy = oy + (j + 0.5) * px;
        let inside = false;
        if (t.type === 'sphere') {
          inside = Math.hypot(cx - x, cy - y) <= len;
        } else if (t.type === 'cone') {
          const dx = cx - x;
          const dy = cy - y;
          const d = Math.hypot(dx, dy);
          if (d <= len) {
            if (d < px * 0.5) inside = true;
            else {
              let da = Math.atan2(dy, dx) - angle;
              while (da > Math.PI) da -= Math.PI * 2;
              while (da < -Math.PI) da += Math.PI * 2;
              inside = Math.abs(da) <= HALF_CONE;
            }
          }
        } else {
          const dx = cx - x;
          const dy = cy - y;
          const along = dx * cos + dy * sin;
          const perp = -dx * sin + dy * cos;
          inside = along >= 0 && along <= len && Math.abs(perp) <= px * 0.5;
        }
        if (inside) cells.push([cx, cy]);
      }
    }
    return { cells, len, px };
  }

  function drawEffect(t, draft = false) {
    if (!S.mapImg || !t || !EFFECT_STYLE[t.type]) return;
    const style = EFFECT_STYLE[t.type];
    const { cells, len, px } = effectCells(t);
    const sc = S.view.scale;
    const x = Number(t.x) || 0;
    const y = Number(t.y) || 0;
    const angle = Number(t.angle) || 0;

    ctx.save();
    ctx.lineWidth = (draft ? 1.3 : 1.8) / sc;
    ctx.strokeStyle = `rgba(${style.rgb},${draft ? 0.6 : 0.92})`;
    if (draft) ctx.setLineDash([7 / sc, 5 / sc]);

    ctx.fillStyle = `rgba(${style.rgb},0.10)`;
    if (t.type === 'sphere') {
      ctx.beginPath();
      ctx.arc(x, y, len, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (t.type === 'cone') {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle - HALF_CONE) * len,
                 y + Math.sin(angle - HALF_CONE) * len);
      ctx.arc(x, y, len, angle - HALF_CONE, angle + HALF_CONE);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillRect(0, -px / 2, len, px);
      ctx.strokeRect(0, -px / 2, len, px);
      ctx.restore();
    }
    ctx.setLineDash([]);

    // caselle coperte
    ctx.fillStyle = `rgba(${style.rgb},0.17)`;
    for (const [cx, cy] of cells) {
      ctx.fillRect(cx - px / 2, cy - px / 2, px, px);
    }
    ctx.strokeStyle = `rgba(255,255,255,0.16)`;
    ctx.lineWidth = 0.6 / sc;
    for (const [cx, cy] of cells) {
      ctx.strokeRect(cx - px / 2, cy - px / 2, px, px);
    }

    // etichetta
    const covered = cells.length;
    const squares = Math.max(1, Math.round((Number(t.meters) || 1.5) / METERS_PER_SQUARE));
    const label = `${style.label} ${fmtMeters(t.meters)} m · ${squares} caselle${t.type === 'sphere' ? ' di raggio' : ''} · ${covered} celle`;
    const fs = 10.5 / sc;
    ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    let lx = x;
    let ly = y;
    if (t.type !== 'sphere') {
      lx = x + Math.cos(angle) * len * 0.5;
      ly = y + Math.sin(angle) * len * 0.5;
    }
    ly -= 1.9 * px;
    ctx.fillStyle = 'rgba(9,7,5,0.82)';
    roundRectPath(ctx, lx - tw / 2 - 7 / sc, ly - fs * 0.85, tw + 14 / sc, fs * 1.7, 3 / sc);
    ctx.fill();
    ctx.fillStyle = `rgba(${style.rgb},0.98)`;
    ctx.fillText(label, lx, ly);
    ctx.restore();
  }

  function drawTemplates() {
    if (S.template) drawEffect(S.template, false);
    if (S.measureDraft) drawEffect(S.measureDraft, true);
  }

  function initCollapsiblePanels() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem('nebbia.panels') || '{}') || {};
    } catch (_) { saved = {}; }
    document.querySelectorAll('#sidebar .panel').forEach(panel => {
      const head = panel.querySelector('.panel-head h2');
      if (!head) return;
      const key = head.textContent.trim();
      if (saved[key]) panel.classList.add('is-collapsed');
      head.title = 'Clicca per comprimere o espandere';
      head.addEventListener('click', () => {
        panel.classList.toggle('is-collapsed');
        const collapsed = {};
        document.querySelectorAll('#sidebar .panel.is-collapsed .panel-head h2')
          .forEach(el => { collapsed[el.textContent.trim()] = 1; });
        try {
          localStorage.setItem('nebbia.panels', JSON.stringify(collapsed));
        } catch (_) { /* localStorage non disponibile */ }
      });
    });
  }

  function setTool(tool) {
    S.tool = tool;
    S.pingMode = false;
    S.tokenMode = null;
    S.measureTool = null;
    S.measureDraft = null;
    S.linkMode = null;
    if (S.gridMove) setGridMove(false);
    updateMeasureUi();
    updateCursor();
    document.querySelectorAll('.tool').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.tool === tool);
    });
    const hints = {
      reveal: 'Trascina sul tavolo per svelare. <kbd>Shift</kbd>+trascina per misurare.',
      hide: 'Trascina per riportare la nebbia su una zona già vista.',
      room: 'Clicca una stanza per svelarla. Solo mappe con stanze nei metadati; per le AI usa Rettangolo.',
    };
    const hint = $('#fogHint');
    if (hint) hint.innerHTML = hints[tool] || '';
    if (tool === 'room' && S.map && !(S.map.rooms || []).length) {
      toast('Questa mappa non ha stanze nei metadati: usa Rettangolo');
    }
    invalidate();
  }

  function setBrush(value) {
    S.brush = clamp(Math.round(value), 16, 380);
    updateBrushUi();
    invalidate();
  }

  function toggleGrid() {
    S.showGrid = !S.showGrid;
    updateGridUi();
    invalidate();
    api.options(S.showGrid).catch(() => toast('Griglia non sincronizzata'));
  }

  function bindDmUi() {
    document.querySelectorAll('.tool').forEach(btn => {
      btn.addEventListener('click', () => setTool(btn.dataset.tool));
    });

    $('#brush').addEventListener('input', (e) => setBrush(Number(e.target.value)));
    $('#fogRect').addEventListener('change', (e) => {
      S.fogRectMode = e.target.checked;
      if (S.fogRectMode && S.tool !== 'reveal' && S.tool !== 'hide') {
        setTool('reveal');
      }
      updateCursor();
      toast(S.fogRectMode ? 'Rettangolo nebbia: trascina un’area' : 'Pennello nebbia');
    });

    $('#memory').addEventListener('change', (e) => {
      S.memory = e.target.checked;
      if (S.fog) S.fog.overlayDirty = true;
      invalidate();
    });

    $('#dmGhost').addEventListener('change', (e) => {
      S.dmGhost = e.target.checked;
      invalidate();
    });

    $('#revealAll').addEventListener('click', revealAll);
    $('#hideAll').addEventListener('click', resetFog);
    $('#fit').addEventListener('click', fit);
    const zoomOut = $('#zoomOut');
    if (zoomOut) zoomOut.addEventListener('click', () => zoomStep(-1));
    const zoomIn = $('#zoomIn');
    if (zoomIn) zoomIn.addEventListener('click', () => zoomStep(1));
    const zoomReset = $('#zoomReset');
    if (zoomReset) zoomReset.addEventListener('click', zoomActual);
    $('#pingTool').addEventListener('click', () => {
      S.pingMode = !S.pingMode;
      S.measureTool = null;
      S.measureDraft = null;
      S.linkMode = null;
      if (S.gridMove) setGridMove(false);
      updateMeasureUi();
      updateCursor();
      toast(S.pingMode ? 'Clicca sulla mappa per il ping' : 'Ping annullato');
    });
    $('#gridToggle').addEventListener('change', (e) => {
      S.showGrid = e.target.checked;
      updateGridUi();
      invalidate();
      api.options(S.showGrid).catch(() => toast('Griglia non sincronizzata'));
    });
    const gridMove = $('#gridMove');
    if (gridMove) gridMove.addEventListener('click', () => setGridMove(!S.gridMove));
    $('#labelsToggle').addEventListener('change', (e) => {
      S.showLabels = e.target.checked;
      invalidate();
    });
    $('#blackoutBtn').addEventListener('click', toggleBlackout);
    $('#reloadMaps').addEventListener('click', () => refreshMaps(true));
    const mapRename = $('#mapRename');
    if (mapRename) mapRename.addEventListener('click', renameCurrentMap);
    const mapDelete = $('#mapDelete');
    if (mapDelete) mapDelete.addEventListener('click', deleteCurrentMap);
    $('#openPlayer').addEventListener('click', () => {
      const w = window.open('/app.html?view=player', 'nebbia-player',
        'popup=yes,width=1600,height=900,menubar=no,toolbar=no,location=no,status=no');
      if (w) w.focus();
    });

    document.querySelectorAll('.token-btn').forEach(btn => {
      btn.addEventListener('click', () => setTokenMode(btn.dataset.token));
    });
    $('#tokenClear').addEventListener('click', clearTokens);
    $('#tokenList').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        deleteToken(del.dataset.del);
        return;
      }
      const row = e.target.closest('.token-row');
      if (row) {
        S.selectedToken = row.dataset.id;
        renderTokenList();
        invalidate();
      }
    });

    $('#mapList').addEventListener('click', (e) => {
      const btn = e.target.closest('.map-item');
      if (btn && btn.dataset.id) selectMap(btn.dataset.id);
    });

    const gridHandler = debounce(() => {
      if (!S.mapId) return;
      S.grids[S.mapId] = { ...S.grid };
      if (S.fog) S.fog.overlayDirty = true;
      if (S.tableMode) applyTableMode(true);
      api.grid(S.mapId, S.grid).catch(() => toast('Griglia non salvata'));
      invalidate();
    }, 260);

    const gridIds = ['#gridPx', '#feet', '#gridOx', '#gridOy'];
    for (const id of gridIds) {
      const el = $(id);
      if (!el) continue;
      el.addEventListener('input', () => {
        const px = clamp(parseInt($('#gridPx').value, 10) || 70, 16, 400);
        const feet = S.grid.feet || 5;
        const ox = parseInt($('#gridOx').value, 10) || 0;
        const oy = parseInt($('#gridOy').value, 10) || 0;
        S.grid = { px, feet, offsetX: ox, offsetY: oy };
        gridHandler();
      });
    }
  }

  function bindPlayerUi() {
    $('#pFit').addEventListener('click', fit);
    $('#pGrid').addEventListener('click', toggleGrid);
    $('#pFull').addEventListener('click', toggleFullscreen);
    const hud = $('#hud');
    hud.addEventListener('pointerdown', resetIdle);
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (_) {
      toast('Schermo intero non disponibile');
    }
  }

  function debounce(fn, ms) {
    let timer = 0;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }

  /* ---------------------------------------------------------------------- */
  /*  SSE                                                                   */
  /* ---------------------------------------------------------------------- */
  function connectSse() {
    const es = new EventSource('/api/events');
    es.onopen = () => {
      S.connected = true;
      hideConn();
    };
    es.onerror = () => {
      S.connected = false;
      showConn('Connessione persa — riconnessione…');
    };
    es.onmessage = (e) => {
      let ev;
      try { ev = JSON.parse(e.data); } catch (_) { return; }
      handleEvent(ev);
    };
  }

  function handleEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.source && ev.source === S.clientId) return;

    switch (ev.type) {
      case 'hello':
        if (S.booted && S.sseReady) resync();
        S.sseReady = true;
        break;

      case 'map':
        if (ev.id && ev.id !== S.mapId) {
          selectMap(ev.id, { remote: true });
        }
        break;

      case 'maps':
        S.maps = ev.maps || S.maps;
        if (S.mapId) S.map = S.maps.find(m => m.id === S.mapId) || S.map;
        renderMapList();
        renderDungeonPanel();
        invalidate();
        break;

      case 'fog': {
        const id = ev.mapId;
        if (!id || !Array.isArray(ev.ops)) return;
        S.revs[id] = ev.rev;
        const ops = S.fogOps[id] || (S.fogOps[id] = []);
        ops.push(...ev.ops);
        if (id === S.mapId && S.fog) {
          for (const op of ev.ops) applyOp(S.fog, op);
          S.fog.opCount = ops.length;
          updateFogStatus();
          invalidate();
        }
        break;
      }

      case 'fogReset': {
        const id = ev.mapId;
        if (!id) return;
        S.revs[id] = ev.rev;
        S.fogOps[id] = [];
        S.fogCache.delete(id);
        if (id === S.mapId && S.fog && S.mapImg) {
          S.fog = makeFog(S.mapImg.naturalWidth, S.mapImg.naturalHeight);
          buildOverlay(S.fog);
          updateFogStatus();
          invalidate();
        }
        break;
      }

      case 'grid': {
        const id = ev.mapId;
        if (!id || !ev.grid) return;
        S.grids[id] = ev.grid;
        if (id === S.mapId && S.map) {
          S.grid = mergedGrid(S.map);
          setGridInputs();
          S.fog && (S.fog.overlayDirty = true);
          invalidate();
        }
        break;
      }

      case 'dungeons':
        S.dungeons = Array.isArray(ev.dungeons) ? ev.dungeons : [];
        if (S.dungeonId && !S.dungeons.some(d => d.id === S.dungeonId)) S.dungeonId = null;
        renderDungeonPanel();
        break;

      case 'gen':
        if (ROLE === 'dm' && ev.job) {
          if (!S.gen.job || S.gen.job.id === ev.job.id) {
            if (S.gen.lastStatus !== ev.job.status) updateGenJob(ev.job);
          }
        }
        break;

      case 'tokens': {
        if (!ev.mapId || !Array.isArray(ev.tokens)) return;
        S.tokens[ev.mapId] = ev.tokens;
        if (ev.mapId === S.mapId) {
          renderTokenList();
          invalidate();
        }
        break;
      }

      case 'views':
        if (ev.mapId && Array.isArray(ev.views)) {
          S.views[ev.mapId] = ev.views;
          if (ev.mapId === S.mapId) renderViewList();
        }
        break;

      case 'focus':
        if (ev.mapId && typeof ev.cx === 'number' && typeof ev.cy === 'number') {
          applyFocus(ev.mapId, ev.cx, ev.cy, Number(ev.scale) || 1);
        }
        break;

      case 'template': {
        if (!ev.mapId) return;
        S.templates[ev.mapId] = ev.template || null;
        if (ev.mapId === S.mapId) {
          S.template = ev.template || null;
          if (S.template) S.measureMeters = S.template.meters;
          updateMeasureUi();
          invalidate();
        }
        break;
      }

      case 'options': {
        if (typeof ev.grid === 'boolean') {
          S.showGrid = ev.grid;
          updateGridUi();
        }
        let modeChanged = false;
        if (typeof ev.tablePx === 'number') {
          S.tablePx = clamp(ev.tablePx, 30, 180);
          updateTableUi();
        }
        if (typeof ev.tableMode === 'boolean') {
          S.tableMode = ev.tableMode;
          modeChanged = true;
        }
        if (S.tableMode || modeChanged) applyTableMode(true);
        invalidate();
        break;
      }

      case 'ping':
        S.ping = { x: ev.x, y: ev.y, t: performance.now() };
        invalidate();
        break;

      case 'blackout':
        S.blackout = !!ev.on;
        applyBlackout();
        invalidate();
        break;

      default:
        break;
    }
  }

  async function resync() {
    try {
      const st = await api.state();
      S.maps = st.maps || [];
      S.dungeons = st.dungeons || [];
      S.grids = st.grids || {};
      S.tokens = st.tokens || {};
      S.views = st.views || {};
      S.templates = st.templates || {};
      S.tableMode = !!st.tableMode;
      S.tablePx = st.tablePx || 70;
      S.showGrid = st.gridVisible !== false;
      S.blackout = !!st.blackout;
      S.fogOps = {};
      S.revs = {};
      S.fogCache.clear();
      for (const [id, slot] of Object.entries(st.fog || {})) {
        S.fogOps[id] = Array.isArray(slot.ops) ? slot.ops.slice() : [];
        S.revs[id] = slot.rev || 0;
      }
      updateGridUi();
      updateTableUi();
      updateMeasureUi();
      applyBlackout();
      renderMapList();
      const meta = S.maps.find(m => m.id === (S.mapId || st.map));
      if (meta) await showMap(meta, { fit: false });
      else if (S.maps.length) await showMap(S.maps[0], { fit: true });
    } catch (_) {
      showConn('Sincronizzazione fallita');
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Avvio                                                                 */
  /* ---------------------------------------------------------------------- */
  async function boot() {
    resize();
    bindDmUi();
    bindPlayerUi();
    bindGenUi();
    bindDungeonUi();
    bindLinkUi();
    bindSectionsUi();
    bindTableUi();
    bindViewsUi();
    bindMeasureUi();
    initCollapsiblePanels();
    updateBrushUi();
    updateGridUi();
    updateTableUi();
    updateMeasureUi();
    updateCursor();
    applyBlackout();

    try {
      const st = await api.state();
      S.maps = st.maps || [];
      S.dungeons = st.dungeons || [];
      S.grids = st.grids || {};
      S.tokens = st.tokens || {};
      S.views = st.views || {};
      S.templates = st.templates || {};
      S.tableMode = !!st.tableMode;
      S.tablePx = st.tablePx || 70;
      S.fogOps = {};
      S.revs = {};
      for (const [id, slot] of Object.entries(st.fog || {})) {
        S.fogOps[id] = Array.isArray(slot.ops) ? slot.ops.slice() : [];
        S.revs[id] = slot.rev || 0;
      }
      S.showGrid = st.gridVisible !== false;
      S.blackout = !!st.blackout;
      S.memory = ROLE === 'dm';
      updateGridUi();
      updateTableUi();
      updateMeasureUi();
      applyBlackout();
      renderMapList();
      renderTokenList();
      renderDungeonPanel();

      const meta = S.maps.find(m => m.id === st.map) || S.maps[0];
      if (meta) {
        if (!st.map) api.map(meta.id).catch(() => { /* il tavolo si apre comunque */ });
        await showMap(meta, { fit: true });
      } else {
        $('#mapEmpty').hidden = false;
        updateTitle();
      }

      S.booted = true;
      if (params.get('nosse') !== '1') connectSse();
      bootEl.classList.add('is-hidden');
      setTimeout(() => { bootEl.hidden = true; }, 700);
      clientLog('info', `boot-ok ${ROLE} maps=${S.maps.length} map=${S.mapId || '-'}`);
      if (params.get('gen') === '1' && ROLE === 'dm') {
        setTimeout(openGenerator, 700);
      }
      if (params.get('dungeon') === '1' && ROLE === 'dm') {
        setTimeout(openDungeonModal, 700);
      }
      if (params.get('tokentest') === '1' && ROLE === 'dm') {
        setTimeout(() => {
          try {
            setTokenMode('enemy');
            const rect = canvas.getBoundingClientRect();
            canvas.dispatchEvent(new PointerEvent('pointerdown', {
              clientX: rect.left + rect.width / 2,
              clientY: rect.top + rect.height / 2,
              button: 0, pointerId: 99, bubbles: true,
            }));
            clientLog('info', `tokentest mode=${S.tokenMode} tokens=${currentTokens().length}`);
          } catch (err) {
            clientLog('error', `tokentest: ${err.message}`, { stack: err.stack || '' });
          }
        }, 1200);
      }
      if (params.get('effect') === '1' && ROLE === 'dm') {
        setTimeout(() => {
          setMeasureTool('sphere');
          pushTemplate({ type: 'sphere', x: 910, y: 665, angle: 0, meters: 6 });
        }, 1000);
      }
      if (params.get('selftest') === '1' && ROLE === 'dm') {
        setTimeout(() => {
          try {
            const oldMode = S.tableMode;
            const oldPx = S.tablePx;
            S.tableMode = true;
            S.tablePx = 90;
            applyTableMode(false);
            const cells = effectCells({ type: 'sphere', x: 800, y: 420, meters: 6 }).cells.length;
            clientLog('info', `selftest table=${tableScale().toFixed(3)} cells=${cells} zoom=${S.view.scale.toFixed(3)}`);
            S.tableMode = oldMode;
            S.tablePx = oldPx;
            applyTableMode(false);
          } catch (err) {
            clientLog('error', `selftest: ${err.message}`, { stack: err.stack || '' });
          }
        }, 1200);
      }
      if (ROLE === 'player') {
        resetIdle();
        keepAwake();
      }
    } catch (err) {
      clientLog('error', `boot-fail: ${err.message}`, { stack: err.stack || '' });
      bootEl.innerHTML = `
        <div class="sigil">✦</div>
        <h2 style="font-size:22px;color:#d9c9ad;margin-top:6px">Server non raggiungibile</h2>
        <p style="font-size:12px;color:#8d7f6b;line-height:1.7;max-width:380px;text-align:center">
          Avvia <code>AVVIA.bat</code> (o <code>python server.py</code>) nella cartella
          <code>battlemap</code>, poi ricarica questa pagina.
        </p>
        <button class="btn btn-primary" style="width:auto;padding:9px 18px;margin-top:12px" onclick="location.reload()">Riprova</button>`;
      updateTitle();
    }
  }

  let wakeLock = null;
  async function keepAwake() {
    if (ROLE !== 'player' || !('wakeLock' in navigator)) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (_) { /* niente wake lock: pazienza */ }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (ROLE === 'player') keepAwake();
      invalidate();
    }
  });

  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const oldW = W;
    const oldH = H;
    const hadMap = !!S.mapImg && S.view.scale > 0;
    const cx = hadMap ? (oldW / 2 - S.view.x) / S.view.scale : 0;
    const cy = hadMap ? (oldH / 2 - S.view.y) / S.view.scale : 0;
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    if (S.tableMode && S.mapImg) {
      S.view.x = W / 2 - cx * S.view.scale;
      S.view.y = H / 2 - cy * S.view.scale;
      invalidate();
    } else if (S.autoFit && S.mapImg) fit();
    else invalidate();
  }

  window.addEventListener('resize', resize);
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => resize()).observe(stage);
  }

  // hook di servizio (utile per test automatici e debug)
  window.NEBBIA = { S, api, fit, showMap, selectMap, revealAll, resetFog, setTool, buildOverlay };

  requestAnimationFrame(tick);
  boot();
})();
