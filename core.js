/* Finca Tracker: core logic with no screen code, so it can be tested on its own. */
(function (g) {
  'use strict';
  const C = {};

  C.uid = () =>
    g.crypto && g.crypto.randomUUID
      ? g.crypto.randomUUID()
      : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

  const pad = n => String(n).padStart(2, '0');
  C.ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  C.today = () => C.ymd(new Date());
  C.parseYmd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  C.addDays = (s, n) => { const d = C.parseYmd(s); d.setDate(d.getDate() + Number(n || 0)); return C.ymd(d); };
  C.daysFrom = (a, b) => Math.round((C.parseYmd(b) - C.parseYmd(a)) / 86400000);
  C.niceDate = s => {
    if (!s) return '';
    const d = C.parseYmd(s);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  };

  // Season runs July to June (southern hemisphere vintage).
  C.seasonStart = s => { const d = C.parseYmd(s || C.today()); const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return y + '-07-01'; };
  C.seasonLabel = s => { const y = Number(C.seasonStart(s).slice(0, 4)); return y + '–' + String(y + 1).slice(2); };

  // ---------- geometry ----------
  const R = 6371000, rad = x => (x * Math.PI) / 180;
  C.dist = (a1, o1, a2, o2) => {
    const dA = rad(a2 - a1), dO = rad(o2 - o1);
    const h = Math.sin(dA / 2) ** 2 + Math.cos(rad(a1)) * Math.cos(rad(a2)) * Math.sin(dO / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  C.xy = (lat, lon, lat0, lon0) => ({ x: rad(lon - lon0) * R * Math.cos(rad(lat0)), y: rad(lat - lat0) * R });
  C.segDist = (lat, lon, a, b) => {
    const p = C.xy(lat, lon, a.lat, a.lon), q = C.xy(b.lat, b.lon, a.lat, a.lon);
    const L2 = q.x * q.x + q.y * q.y;
    let t = L2 ? (p.x * q.x + p.y * q.y) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    return { d: Math.hypot(p.x - t * q.x, p.y - t * q.y), t, len: Math.sqrt(L2) };
  };
  C.hasLoc = r => r && typeof r.lat === 'number' && typeof r.lon === 'number' && isFinite(r.lat) && isFinite(r.lon);
  C.rowEnds = row => (C.hasLoc(row) && typeof row.lat2 === 'number' && typeof row.lon2 === 'number')
    ? [{ lat: row.lat, lon: row.lon }, { lat: row.lat2, lon: row.lon2 }] : null;
  C.rowLength = row => { const e = C.rowEnds(row); return e ? C.dist(e[0].lat, e[0].lon, e[1].lat, e[1].lon) : 0; };

  C.nearest = (items, lat, lon, n = 6, max = Infinity) => {
    const out = [];
    for (const it of items) {
      let d;
      if (it.kind === 'row' && C.rowEnds(it)) { const e = C.rowEnds(it); d = C.segDist(lat, lon, e[0], e[1]).d; }
      else if (C.hasLoc(it)) d = C.dist(lat, lon, it.lat, it.lon);
      else continue;
      if (d <= max) out.push({ item: it, d });
    }
    out.sort((a, b) => a.d - b.d);
    return out.slice(0, n);
  };

  C.nearestRow = (rows, lat, lon) => {
    let best = null;
    for (const r of rows) {
      const e = C.rowEnds(r);
      let d;
      if (e) d = C.segDist(lat, lon, e[0], e[1]).d;
      else if (C.hasLoc(r)) d = C.dist(lat, lon, r.lat, r.lon);
      else continue;
      if (!best || d < best.d) best = { row: r, d };
    }
    return best;
  };

  // Points spread evenly from row start to row end (both ends included).
  C.alongRow = (row, count) => {
    const e = C.rowEnds(row);
    if (!e || count < 1) return [];
    const pts = [];
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1);
      pts.push({ lat: e[0].lat + (e[1].lat - e[0].lat) * t, lon: e[0].lon + (e[1].lon - e[0].lon) * t, dist: C.rowLength(row) * t });
    }
    return pts;
  };
  C.countForSpacing = (row, spacing) => { const L = C.rowLength(row); return spacing > 0 && L > 0 ? Math.floor(L / spacing + 1e-6) + 1 : 0; };

  // Weighted average of recent GPS readings (better readings count more).
  C.averageFix = fixes => {
    if (!fixes.length) return null;
    let w = 0, la = 0, lo = 0, best = Infinity;
    for (const f of fixes) { const k = 1 / Math.max(1, f.acc) ** 2; w += k; la += f.lat * k; lo += f.lon * k; best = Math.min(best, f.acc); }
    return { lat: la / w, lon: lo / w, acc: Math.round(Math.max(1, best / Math.sqrt(fixes.length > 1 ? 2 : 1))) };
  };

  // Compass bearing in degrees (0 = north) from point 1 to point 2.
  C.bearing = (a1, o1, a2, o2) => {
    const y = Math.sin(rad(o2 - o1)) * Math.cos(rad(a2));
    const x = Math.cos(rad(a1)) * Math.sin(rad(a2)) - Math.sin(rad(a1)) * Math.cos(rad(a2)) * Math.cos(rad(o2 - o1));
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  };
  C.compassWord = b => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((b % 360) + 360) % 360 / 45) % 8];

  // Outline helpers. pts = [[lat, lon], ...]
  C.parsePts = s => { try { const a = typeof s === 'string' ? JSON.parse(s) : s; return Array.isArray(a) ? a.filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) : []; } catch (e) { return []; } };
  C.areaHa = pts => {
    if (!pts || pts.length < 3) return 0;
    const la0 = pts[0][0], lo0 = pts[0][1];
    const q = pts.map(p => C.xy(p[0], p[1], la0, lo0));
    let a = 0;
    for (let i = 0; i < q.length; i++) { const j = (i + 1) % q.length; a += q[i].x * q[j].y - q[j].x * q[i].y; }
    return Math.abs(a) / 2 / 10000;
  };
  C.inPoly = (lat, lon, pts) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [yi, xi] = pts[i], [yj, xj] = pts[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  C.pathLength = pts => { let d = 0; for (let i = 1; i < pts.length; i++) d += C.dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); return d; };

  // Rows a recorded pass went along: a row counts when at least 60% of it lies within `width` m of the path.
  C.rowsCovered = (rows, path, width = 2) => {
    if (!path || path.length < 2) return [];
    const segs = [];
    for (let i = 1; i < path.length; i++) segs.push([{ lat: path[i - 1][0], lon: path[i - 1][1] }, { lat: path[i][0], lon: path[i][1] }]);
    const near = (lat, lon) => { for (const s of segs) if (C.segDist(lat, lon, s[0], s[1]).d <= width) return true; return false; };
    const out = [];
    for (const r of rows) {
      const e = C.rowEnds(r);
      if (!e) continue;
      const n = Math.max(5, Math.min(40, Math.round(C.rowLength(r) / 3)));
      let hit = 0;
      for (let i = 0; i <= n; i++) { const t = i / n; if (near(e[0].lat + (e[1].lat - e[0].lat) * t, e[0].lon + (e[1].lon - e[0].lon) * t)) hit++; }
      if (hit / (n + 1) >= 0.6) out.push(r);
    }
    return out;
  };

  // Figures per row for colouring the map.
  C.rowMetrics = (recs, since, until) => {
    const items = recs.filter(r => r.t === 'item' && !r.deleted);
    const m = new Map();
    const M = id => { if (!m.has(id)) m.set(id, { hs: 0, hn: 0, ps: 0, pn: 0, broken: 0, kg: 0, brix: [], waterL: 0, hasKg: false }); return m.get(id); };
    for (const it of items) {
      if (it.kind === 'row') M(it.id);
      if (it.kind === 'vine' && it.rowId && Number(it.score)) { const x = M(it.rowId); x.hs += Number(it.score); x.hn++; }
      if (it.kind === 'post' && it.rowId) { const x = M(it.rowId); const sc = it.broken ? 1 : Number(it.score); if (sc) { x.ps += sc; x.pn++; } if (it.broken || sc === 1) x.broken++; }
    }
    for (const l of recs) {
      if (l.t !== 'log' || l.deleted || (since && (l.date || '') < since) || (until && (l.date || '') >= until)) continue;
      const ids = [];
      if (l.itemId && m.has(l.itemId)) ids.push(l.itemId);
      if (l.kind === 'water' && l.rowIds) for (const id of String(l.rowIds).split('|')) if (m.has(id) && !ids.includes(id)) ids.push(id);
      for (const id of ids) {
        const x = m.get(id);
        if (l.kind === 'harvest') { x.kg += Number(l.kg) || 0; x.hasKg = true; if (Number(l.brix)) x.brix.push(Number(l.brix)); }
        if (l.kind === 'water' && l.itemId === id) x.waterL += Number(l.liters) || 0;
      }
    }
    const out = new Map();
    for (const [id, x] of m) out.set(id, {
      health: x.hn ? x.hs / x.hn : null,
      posts: x.pn ? x.ps / x.pn : null,
      broken: x.broken,
      kg: x.hasKg ? x.kg : null,
      brix: x.brix.length ? x.brix.reduce((a, b) => a + b, 0) / x.brix.length : null,
      water: x.waterL || null
    });
    return out;
  };
  // Red to amber to green for t in 0..1.
  C.ramp = t => {
    t = Math.max(0, Math.min(1, t));
    const A = [224, 49, 49], B = [242, 169, 0], G = [47, 158, 68];
    const mix = (p, q, k) => p.map((v, i) => Math.round(v + (q[i] - v) * k));
    const c = t < 0.5 ? mix(A, B, t * 2) : mix(B, G, (t - 0.5) * 2);
    return 'rgb(' + c.join(',') + ')';
  };
  C.blueRamp = t => { t = Math.max(0, Math.min(1, t)); const a = [190, 225, 255], b = [10, 70, 160]; return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')'; };

  // ---------- record helpers ----------
  C.nextNum = (items, kind, scope) => {
    let m = 0;
    for (const it of items) if (it.kind === kind && (!scope || it[scope.key] === scope.id) && Number(it.num) > m) m = Number(it.num);
    return m + 1;
  };

  C.SCALE = {
    health: ['', 'Very poor', 'Poor', 'Fair', 'Good', 'Excellent'],
    post: ['', 'Broken', 'Bad', 'Fair', 'Good', 'Like new'],
    pest: ['', 'Very light', 'Light', 'Moderate', 'Heavy', 'Severe']
  };
  C.scoreTone = (kind, s) => {
    if (!s) return 'none';
    if (kind === 'pest') return s >= 4 ? 'bad' : s === 3 ? 'mid' : 'ok';
    return s <= 2 ? 'bad' : s === 3 ? 'mid' : 'ok';
  };

  C.KIND = {
    block: 'Block', row: 'Row', tree: 'Tree', vine: 'Vine', post: 'Post', pest: 'Pest sighting'
  };
  C.LOG = {
    health: 'Health check', check: 'Post check', water: 'Irrigation', prune: 'Pruning', canopy: 'Canopy work',
    feed: 'Fertilizer', spray: 'Pest control', harvest: 'Harvest', mow: 'Mowing', note: 'Note'
  };

  C.itemTitle = (it, byId) => {
    if (!it) return '';
    if (it.kind === 'block') return it.name || 'Block';
    if (it.kind === 'row') return 'Row ' + (it.num ?? '?');
    if (it.kind === 'pest') return (it.pest || 'Pest') + ' sighting';
    const base = C.KIND[it.kind] + ' ' + (it.num ?? '?');
    if ((it.kind === 'vine' || it.kind === 'post') && it.rowId && byId) { const r = byId(it.rowId); if (r) return base + ' · Row ' + r.num; }
    return base;
  };

  // Liters from an amount and a unit.
  C.liters = (amount, unit) => { const a = Number(amount) || 0; return unit === 'm3' ? a * 1000 : a; };
  C.fmtNum = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d });
  C.fmtWater = l => l >= 1000 ? C.fmtNum(l / 1000, 1) + ' m³' : C.fmtNum(l) + ' L';

  // ---------- totals ----------
  C.totals = (recs, since) => {
    const items = recs.filter(r => r.t === 'item' && !r.deleted);
    const logs = recs.filter(r => r.t === 'log' && !r.deleted && (!since || (r.date || '') >= since));
    const byId = new Map(items.map(i => [i.id, i]));
    const blockOf = it => !it ? null : it.kind === 'block' ? it.id : it.blockId || (it.rowId && byId.get(it.rowId) ? byId.get(it.rowId).blockId : null);
    const blocks = new Map();
    const B = id => { if (!blocks.has(id)) blocks.set(id, { rows: 0, vines: 0, posts: 0, broken: 0, trees: 0, pests: 0, waterL: 0, harvestKg: 0 }); return blocks.get(id); };
    const rows = new Map();
    const Rw = id => { if (!rows.has(id)) rows.set(id, { vines: 0, posts: 0, broken: 0, harvestKg: 0, brix: [], waterL: 0 }); return rows.get(id); };
    const trees = new Map();
    for (const it of items) {
      const b = blockOf(it);
      if (it.kind === 'block') B(it.id);
      if (it.kind === 'row') { B(b).rows++; Rw(it.id); }
      if (it.kind === 'vine') { B(b).vines++; if (it.rowId) Rw(it.rowId).vines++; }
      if (it.kind === 'post') {
        const br = it.broken || Number(it.score) === 1;
        B(b).posts++; if (br) B(b).broken++;
        if (it.rowId) { Rw(it.rowId).posts++; if (br) Rw(it.rowId).broken++; }
      }
      if (it.kind === 'tree') { B(b).trees++; trees.set(it.id, { harvestKg: 0 }); }
      if (it.kind === 'pest' && it.status !== 'gone') B(b).pests++;
    }
    let waterL = 0, harvestKg = 0, feeds = 0, sprays = 0, organic = 0;
    for (const l of logs) {
      const tgt = byId.get(l.itemId);
      const b = blockOf(tgt);
      if (l.kind === 'water') {
        const L = Number(l.liters) || 0; waterL += L;
        if (b) B(b).waterL += L;
        if (tgt && tgt.kind === 'row') Rw(tgt.id).waterL += L;
      }
      if (l.kind === 'harvest') {
        const kg = Number(l.kg) || 0; harvestKg += kg;
        if (b) B(b).harvestKg += kg;
        if (tgt && tgt.kind === 'row') { Rw(tgt.id).harvestKg += kg; if (Number(l.brix)) Rw(tgt.id).brix.push(Number(l.brix)); }
        if (tgt && tgt.kind === 'tree' && trees.has(tgt.id)) trees.get(tgt.id).harvestKg += kg;
      }
      if (l.kind === 'feed' || l.kind === 'spray') { l.kind === 'feed' ? feeds++ : sprays++; if (l.organic) organic++; }
    }
    const all = { blocks: 0, rows: 0, vines: 0, posts: 0, broken: 0, trees: 0, pests: 0 };
    for (const it of items) {
      if (it.kind === 'block') all.blocks++;
      if (it.kind === 'row') all.rows++;
      if (it.kind === 'vine') all.vines++;
      if (it.kind === 'post') { all.posts++; if (it.broken || Number(it.score) === 1) all.broken++; }
      if (it.kind === 'tree') all.trees++;
      if (it.kind === 'pest' && it.status !== 'gone') all.pests++;
    }
    return { all, blocks, rows, trees, waterL, harvestKg, feeds, sprays, organic };
  };

  // ---------- backup / merge ----------
  const KEEP = new Set(['item', 'log', 'plan']);
  const BIG = new Set(['track', 'outline', 'rowIds']);
  C.cleanRecord = r => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
    if (typeof r.id !== 'string' || !r.id || r.id.length > 80) return null;
    if (!KEEP.has(r.t)) return null;
    const out = {};
    for (const [k, v] of Object.entries(r)) {
      if (k.length > 40) continue;
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
        if (typeof v === 'string' && v.length > (k === 'photo' ? 3e6 : BIG.has(k) ? 4e5 : 5000)) continue;
        if (typeof v === 'number' && !isFinite(v)) continue;
        out[k] = v;
      }
    }
    if (k_photoBad(out.photo)) delete out.photo;
    out.updatedAt = Number(out.updatedAt) || 0;
    return out;
  };
  function k_photoBad(p) { return p != null && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p); }

  // Returns records from `incoming` that are new or newer than what we have.
  C.merge = (localById, incoming) => {
    const put = []; let added = 0, updated = 0, skipped = 0, bad = 0;
    for (const raw of incoming || []) {
      const r = C.cleanRecord(raw);
      if (!r) { bad++; continue; }
      const cur = localById.get(r.id);
      if (!cur) { put.push(r); added++; }
      else if (r.updatedAt > (cur.updatedAt || 0)) { put.push(r); updated++; }
      else skipped++;
    }
    return { put, added, updated, skipped, bad };
  };

  C.parseBackup = text => {
    let j;
    try { j = JSON.parse(text); } catch (e) { return { error: 'This file is not a Finca Tracker backup.' }; }
    const recs = Array.isArray(j) ? j : j && Array.isArray(j.records) ? j.records : null;
    if (!recs) return { error: 'This file is not a Finca Tracker backup.' };
    return { records: recs, exportedAt: j.exportedAt || null };
  };

  C.csv = (rows, cols) => {
    const q = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [cols.map(c => q(c[1])).join(',')].concat(rows.map(r => cols.map(c => q(typeof c[0] === 'function' ? c[0](r) : r[c[0]])).join(','))).join('\n');
  };

  // ---------- sample farm (clearly marked, removable) ----------
  C.sample = (lat0 = -33.0412, lon0 = -68.8835) => {
    const out = [], now = Date.now(), T = C.today();
    const mk = o => { const r = Object.assign({ id: C.uid(), sample: true, createdAt: now, updatedAt: now }, o); out.push(r); return r; };
    const off = (dx, dy) => ({ lat: lat0 + dy / 111320, lon: lon0 + dx / (111320 * Math.cos(rad(lat0))) });
    const vb = mk({ t: 'item', kind: 'block', name: 'Sample vine block', crop: 'vines', variety: 'Malbec', ...off(0, 0) });
    for (let r = 1; r <= 6; r++) {
      const a = off(r * 2.5, 0), b = off(r * 2.5, 90);
      const row = mk({ t: 'item', kind: 'row', blockId: vb.id, num: r, variety: 'Malbec', lat: a.lat, lon: a.lon, lat2: b.lat, lon2: b.lon });
      const vines = C.alongRow(row, 61);
      vines.forEach((p, i) => mk({ t: 'item', kind: 'vine', rowId: row.id, blockId: vb.id, num: i + 1, variety: 'Malbec', lat: p.lat, lon: p.lon, score: (i * 7 + r) % 23 === 0 ? 2 : 4 }));
      C.alongRow(row, 16).forEach((p, i) => mk({ t: 'item', kind: 'post', rowId: row.id, blockId: vb.id, num: i + 1, lat: p.lat, lon: p.lon, score: (i + r) % 9 === 0 ? 1 : 4, broken: (i + r) % 9 === 0 }));
      mk({ t: 'log', kind: 'harvest', itemId: row.id, date: C.addDays(T, -280), kg: 900 + r * 40, brix: 24 + r / 10, acidity: 5.8, ph: 3.6, grade: 'A' });
    }
    mk({ t: 'item', kind: 'pest', blockId: vb.id, pest: 'Mealybug', score: 3, status: 'active', ...off(7.5, 40) });
    mk({ t: 'log', kind: 'water', itemId: vb.id, date: C.addDays(T, -3), minutes: 240, liters: 36000, method: 'Drip' });
    const ob = mk({ t: 'item', kind: 'block', name: 'Sample olive block', crop: 'olives', variety: 'Arbequina', ...off(-40, 0) });
    for (let i = 0; i < 12; i++) {
      const p = off(-40 - (i % 4) * 7, 5 + Math.floor(i / 4) * 7);
      const tr = mk({ t: 'item', kind: 'tree', blockId: ob.id, num: i + 1, species: 'Olive · Arbequina', score: i === 5 ? 2 : 4, ...p });
      mk({ t: 'log', kind: 'harvest', itemId: tr.id, date: C.addDays(T, -200), kg: 18 + (i % 5) * 3, grade: 'A' });
    }
    mk({ t: 'plan', kind: 'water', itemId: vb.id, due: C.addDays(T, 2), every: 7, note: 'Drip, 4 hours' });
    mk({ t: 'plan', kind: 'canopy', itemId: vb.id, due: C.addDays(T, 10), every: 0, note: 'Leaf removal on the east side' });
    return out;
  };

  g.Core = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof globalThis !== 'undefined' ? globalThis : this);
