/* Finca Tracker: screens and actions. */
(function () {
  'use strict';
  const C = window.Core, Store = window.Store;
  const PREVIEW = !!window.FINCA_PREVIEW;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const byId = id => Store.get(id);
  const title = it => C.itemTitle(it, byId);

  // ---------- preferences (small conveniences only) ----------
  const P = (() => { try { return JSON.parse(localStorage.getItem('finca-prefs') || '{}') || {}; } catch (e) { return {}; } })();
  const savePrefs = () => { try { localStorage.setItem('finca-prefs', JSON.stringify(P)); } catch (e) { /* not kept */ } };

  // ---------- state ----------
  const S = { tab: 'here', list: 'blocks', block: null, row: null, q: '', mapShow: { row: true, vine: true, post: true, tree: true, pest: true, block: true, pass: true }, placing: null, sheetBack: null };

  // ---------- icons ----------
  const ICON = {
    tree: '<svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="7" fill="currentColor" opacity=".9"/><rect x="11" y="14" width="2.4" height="8" rx="1" fill="currentColor"/></svg>',
    vine: '<svg viewBox="0 0 24 24"><g fill="currentColor"><circle cx="9" cy="10" r="2.4"/><circle cx="14" cy="10" r="2.4"/><circle cx="11.5" cy="14" r="2.4"/><circle cx="7" cy="14" r="2.2"/><circle cx="16" cy="14" r="2.2"/><circle cx="9.5" cy="18" r="2.2"/><circle cx="13.8" cy="18" r="2.2"/><circle cx="11.6" cy="21.5" r="2"/></g><path d="M12 8V3m0 2c2-2 4-2 6-1" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>',
    post: '<svg viewBox="0 0 24 24"><rect x="10" y="3" width="4" height="19" rx="1" fill="currentColor"/><path d="M2 8h20M2 13h20" stroke="currentColor" stroke-width="1.6"/></svg>',
    pest: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="14" rx="5" ry="6.5" fill="currentColor"/><circle cx="12" cy="6" r="3" fill="currentColor"/><path d="M7 11L3 9M7 15H2.5M7.5 19l-3 2.5M17 11l4-2M17 15h4.5M16.5 19l3 2.5M10.5 3.5L9 1.5M13.5 3.5L15 1.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    row: '<svg viewBox="0 0 24 24"><circle cx="4" cy="12" r="3" fill="currentColor"/><circle cx="20" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 12h10" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2.5"/></svg>',
    pass: '<svg viewBox="0 0 24 24"><path d="M4 20c3-8 6 2 9-6s5-6 7-10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1 4"/><circle cx="4" cy="20" r="2.5" fill="currentColor"/><path d="M17 3h4v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    walk: '<svg viewBox="0 0 24 24"><path d="M12 2l7 19-7-4-7 4z" fill="currentColor"/></svg>',
    note: '<svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 11h8M8 15h8M8 19h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };

  // ---------- GPS ----------
  const G = { fixes: [], last: null, err: null, watching: false, t: 0 };
  function startGPS() {
    if (G.watching) return;
    if (!navigator.geolocation) { G.err = 'none'; G.t = 0; setTimeout(onGps, 0); return; }
    G.watching = true;
    try {
      navigator.geolocation.watchPosition(p => {
        const f = { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy || 99), at: Date.now() };
        if (G.last && C.dist(G.last.lat, G.last.lon, f.lat, f.lon) >= Math.max(4, f.acc)) G.course = { deg: C.bearing(G.last.lat, G.last.lon, f.lat, f.lon), at: f.at };
        G.last = f; G.err = null;
        if (T.on) trackFix(f);
        G.fixes = G.fixes.concat(f).filter(x => f.at - x.at < 15000 && C.dist(x.lat, x.lon, f.lat, f.lon) < Math.max(5, f.acc)).slice(-8);
        onGps();
      }, e => {
        G.err = e.code === 1 ? 'denied' : 'weak';
        if (e.code === 1) G.watching = false;
        onGps();
      }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    } catch (e) { G.err = 'denied'; G.watching = false; }
  }
  function fixNow() {
    if (!G.last || Date.now() - G.last.at > 30000) return null;
    return C.averageFix(G.fixes.filter(x => x.acc <= Math.max(G.last.acc * 2, 25)));
  }
  function onGps() {
    status();
    if (W.id) drawGuide();
    if (T.on) drawTrackSheet();
    const now = Date.now();
    if (now - G.t < 1200) return;
    G.t = now;
    if (S.tab === 'here' && !sheetOpen()) refreshHere();
    if (S.tab === 'map' && M.map) drawMe();
  }

  // ---------- status bar ----------
  function status() {
    const f = fixNow();
    const on = navigator.onLine;
    $('#status').innerHTML =
      (on ? '' : '<span class="pill warn">No signal · saving on phone</span>') +
      '<span class="pill">' + (f ? 'GPS ±' + f.acc + ' m' : G.err === 'denied' ? 'GPS off' : 'GPS…') + '</span>';
  }
  addEventListener('online', status);
  addEventListener('offline', status);

  function banner(html) {
    const b = $('#banner');
    if (!html) { b.hidden = true; document.body.classList.remove('hasbanner'); return; }
    b.innerHTML = html; b.hidden = false; document.body.classList.add('hasbanner');
  }

  // ---------- toast ----------
  let toastTimer = 0;
  function toast(msg, buttons, ms) {
    const t = $('#toast');
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (buttons || []).map((b, i) => '<button type="button" data-ti="' + i + '">' + esc(b[0]) + '</button>').join('');
    t.hidden = false;
    t.onclick = e => { const b = e.target.closest('[data-ti]'); if (!b) return; t.hidden = true; buttons[+b.dataset.ti][1](); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || (buttons && buttons.length ? 7000 : 3000));
  }

  // ---------- sheets ----------
  const sheetOpen = () => !$('#sheetwrap').hidden;
  function sheet(head, body, opts) {
    opts = opts || {};
    S.sheetBack = opts.back || null;
    $('#sheet').innerHTML = '<div class="sheethead">' + (opts.back ? '<button type="button" class="x" data-act="sheetBack" aria-label="Back">‹</button>' : '') +
      '<h3>' + head + '</h3><button type="button" class="x" data-act="closeSheet" aria-label="Close">×</button></div>' + body;
    $('#sheetwrap').hidden = false;
    $('#sheet').scrollTop = 0;
  }
  function closeSheet() { W.id = null; $('#sheetwrap').hidden = true; $('#sheet').innerHTML = ''; S.sheetBack = null; render(); }
  function confirmBox(text, ok, fn, back) {
    sheet('Are you sure?', '<p>' + esc(text) + '</p><div class="row-btns"><button type="button" class="btn ghost" data-act="sheetBack">Cancel</button><button type="button" class="btn danger" id="okBtn">' + esc(ok) + '</button></div>', { back: back || closeSheet });
    $('#okBtn').onclick = fn;
  }

  // ---------- form helpers ----------
  const scoreBtns = (name, scale, val, cls) => '<div class="score ' + (cls || '') + '" data-name="' + name + '"' + (val ? ' data-v="' + val + '"' : '') + '>' +
    [1, 2, 3, 4, 5].map(n => '<button type="button" class="s' + n + (Number(val) === n ? ' on' : '') + '" data-act="pick" data-v="' + n + '"><b>' + n + '</b><small>' + scale[n] + '</small></button>').join('') + '</div>';
  const chips = (name, opts, val, multi) => {
    const set = new Set([].concat(val == null ? [] : multi ? String(val).split('|').filter(Boolean) : [String(val)]));
    return '<div class="chips" data-name="' + name + '"' + (multi ? ' data-multi="1"' : '') + ' data-v="' + esc([...set].join('|')) + '">' +
      opts.map(o => '<button type="button" data-act="chip" data-v="' + esc(o) + '" class="' + (set.has(String(o)) ? 'on' : '') + '">' + esc(o) + '</button>').join('') + '</div>';
  };
  const yesNo = (name, val) => chips(name, ['Yes', 'No'], val ? 'Yes' : 'No');
  const field = (label, html) => '<div class="field"><span class="lab">' + label + '</span>' + html + '</div>';
  const textIn = (name, val, ph, list) => '<input type="text" name="' + name + '" value="' + esc(val) + '" placeholder="' + esc(ph || '') + '"' + (list ? ' list="dl-' + name + '"' : '') + ' autocomplete="off">' +
    (list ? '<datalist id="dl-' + name + '">' + list.map(v => '<option value="' + esc(v) + '">').join('') + '</datalist>' : '');
  const numIn = (name, val, ph, step) => '<input type="number" inputmode="decimal" name="' + name + '" value="' + esc(val == null ? '' : val) + '" placeholder="' + esc(ph || '') + '" step="' + (step || 'any') + '">';
  const sel = (name, opts, val) => '<select name="' + name + '">' + opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('') + '</select>';
  const stepper = (name, val) => '<div class="stepper"><button type="button" data-act="step" data-d="-1" aria-label="One less">−</button><input type="number" inputmode="numeric" name="' + name + '" value="' + esc(val) + '"><button type="button" data-act="step" data-d="1" aria-label="One more">+</button></div>';
  const notes = val => field('Notes', '<textarea name="notes" placeholder="Anything worth remembering">' + esc(val || '') + '</textarea>');
  const photoField = val => field('Photo', '<div><button type="button" class="btn ghost small" data-act="photo">' + (val ? 'Change photo' : 'Take or add a photo') + '</button><div class="photo-prev" id="photoPrev">' + (val ? '<img alt="Photo" src="' + esc(val) + '">' : '') + '</div><input type="hidden" name="photo" value=""></div>');

  function readForm(root) {
    const o = {};
    $$('input[name],select[name],textarea[name]', root).forEach(el => { if (el.type !== 'hidden' || el.name !== 'photo') o[el.name] = el.value.trim(); });
    $$('.score[data-name],.chips[data-name]', root).forEach(el => { o[el.dataset.name] = el.dataset.v || ''; });
    const ph = $('#photoPrev img', root);
    if (ph && ph.dataset.fresh) o.photo = ph.src;
    return o;
  }
  const num = v => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);

  function uniqueVals(key, filter) {
    const s = new Set();
    for (const r of Store.raw()) if (!r.deleted && r[key] && (!filter || filter(r))) s.add(r[key]);
    return [...s].slice(0, 40);
  }

  // ---------- data lookups ----------
  const items = kind => Store.list('item').filter(i => !kind || i.kind === kind);
  const sortNum = (a, b) => (Number(a.num) || 0) - (Number(b.num) || 0);
  const blocks = () => items('block').sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const rowsOf = blockId => items('row').filter(r => !blockId || r.blockId === blockId).sort(sortNum);
  const kidsOfRow = (rowId, kind) => items(kind).filter(v => v.rowId === rowId).sort(sortNum);
  const logsOf = id => Store.list('log').filter(l => l.itemId === id).sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt - a.createdAt);
  const blockName = id => { const b = byId(id); return b ? b.name : 'No block'; };
  const rowLabel = r => 'Row ' + r.num + ' · ' + blockName(r.blockId);
  const tone = it => C.scoreTone(it.kind, it.kind === 'post' && it.broken ? 1 : Number(it.score));
  const scaleFor = kind => kind === 'post' ? C.SCALE.post : kind === 'pest' ? C.SCALE.pest : C.SCALE.health;

  // ---------- rendering ----------
  function render() {
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
    const mapOn = S.tab === 'map';
    $('#mapwrap').hidden = !mapOn;
    $('#view').hidden = mapOn;
    if (mapOn) { showMap(); return; }
    const v = { here: vHere, lists: vLists, plan: vPlan, more: vMore }[S.tab] || vHere;
    $('#view').innerHTML = v();
  }
  function refreshHere() { if (S.tab === 'here') $('#view').innerHTML = vHere(); }

  function gpsCard() {
    const f = fixNow();
    if (f) {
      const cls = f.acc <= 6 ? 'ok' : f.acc <= 15 ? 'mid' : 'bad';
      const msg = f.acc <= 6 ? 'Good GPS. Ready to record where you stand.' : f.acc <= 15 ? 'GPS is fair. Stand still a few seconds for better.' : 'GPS is weak. Stand still with a clear view of the sky.';
      return '<div class="gps ' + cls + '"><b>±' + f.acc + ' m</b><span>' + msg + '</span></div>';
    }
    if (G.err === 'denied' || G.err === 'none') {
      return '<div class="gps bad"><b>Location is off</b><span>' + (PREVIEW
        ? 'This preview can’t use GPS. Once the app is installed on your phone it can. For now you can place things on the Map tab.'
        : 'Allow location for this app (iPhone Settings, Privacy & Security, Location Services, Safari Websites, While Using). You can still place things on the Map tab.') + '</span></div>';
    }
    return '<div class="gps wait"><b>Finding you…</b><span>Stand still with a clear view of the sky. GPS works without phone signal.</span></div>';
  }

  function vHere() {
    const f = fixNow();
    const all = items();
    let h = gpsCard();
    h += '<div class="big">' +
      '<button type="button" data-act="add" data-k="vine">' + ICON.vine + 'Add vine</button>' +
      '<button type="button" data-act="add" data-k="post">' + ICON.post + 'Add post</button>' +
      '<button type="button" class="alt" data-act="add" data-k="tree">' + ICON.tree + 'Add tree</button>' +
      '<button type="button" class="alt" data-act="add" data-k="pest">' + ICON.pest + 'Mark pest</button>' +
      '<button type="button" class="plain" data-act="add" data-k="row">' + ICON.row + 'Row start or end</button>' +
      '<button type="button" class="plain" data-act="add" data-k="note">' + ICON.note + 'Note here</button>' +
      '<button type="button" class="plain" data-act="passStart">' + ICON.pass + (T.on ? 'Pass running…' : 'Record a pass') + '</button></div>';
    if (!all.length) {
      h += '<h2>Getting started</h2><div class="empty"><p>Your farm is empty. Walk to the first post of a row and tap <b>Row start or end</b>. At the last post, tap it again to finish the row. Then you can number its vines and posts in one go, or add them one by one as you walk.</p><p>For trees, stand next to a tree and tap <b>Add tree</b>.</p>' +
        '<div class="row-btns"><button type="button" class="btn ghost" data-act="sample">Try it with a sample farm</button></div></div>';
      return h;
    }
    h += '<h2>Near you</h2>';
    if (f) {
      const near = C.nearest(all.filter(i => i.kind !== 'block'), f.lat, f.lon, 6, 80);
      h += near.length ? '<ul class="list">' + near.map(n => itemLi(n.item, Math.round(n.d) + ' m')).join('') + '</ul>' : '<p class="soft">Nothing recorded within 80 m of you.</p>';
    } else h += '<p class="soft">This list fills in once GPS finds you.</p>';
    const due = Store.list('plan').filter(p => !p.done && p.due && C.daysFrom(C.today(), p.due) <= 7).sort((a, b) => String(a.due).localeCompare(b.due));
    if (due.length) h += '<h2>Coming up</h2><ul class="list">' + due.map(planLi).join('') + '</ul>';
    return h;
  }

  function itemLi(it, right) {
    const sc = it.kind === 'post' && it.broken ? 'Broken' : it.score ? scaleFor(it.kind)[it.score] : '';
    let sub = '';
    if (it.kind === 'tree') sub = [it.species, blockName(it.blockId)].filter(Boolean).join(' · ');
    else if (it.kind === 'vine') sub = [it.variety, sc].filter(Boolean).join(' · ');
    else if (it.kind === 'post') sub = sc ? 'Condition: ' + sc : 'Not scored yet';
    else if (it.kind === 'row') sub = [it.variety, blockName(it.blockId)].filter(Boolean).join(' · ');
    else if (it.kind === 'pest') sub = (sc ? sc + ' · ' : '') + (it.status === 'gone' ? 'Gone' : 'Active');
    else if (it.kind === 'block') sub = it.crop || '';
    return '<li><button type="button" data-act="item" data-id="' + esc(it.id) + '"><span class="dot ' + tone(it) + '"></span><span class="grow"><span class="t">' + esc(title(it)) + (it.sample ? '<span class="mark">Sample</span>' : '') + '</span><span class="s">' + esc(sub) + '</span></span>' + (right ? '<span class="r">' + esc(right) + '</span>' : '') + '</button></li>';
  }
  function planLi(p) {
    const tgt = byId(p.itemId);
    const d = C.daysFrom(C.today(), p.due);
    const when = d < 0 ? '<span class="due-late">' + (-d) + ' day' + (d === -1 ? '' : 's') + ' late</span>' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : C.niceDate(p.due);
    return '<li><button type="button" data-act="plan" data-id="' + esc(p.id) + '"><span class="grow"><span class="t">' + esc(C.LOG[p.kind] || 'Task') + ' · ' + esc(tgt ? title(tgt) : 'Whole farm') + (p.sample ? '<span class="mark">Sample</span>' : '') + '</span><span class="s">' + esc(p.note || (p.every ? 'Every ' + p.every + ' days' : 'Once')) + '</span></span><span class="r">' + when + '</span></button></li>';
  }

  // ---------- add items ----------
  function beginAdd(kind, at) {
    if (!at) {
      const f = fixNow();
      if (!f) return noFix(kind);
      at = f;
    }
    if (kind === 'note') return logForm('note', null, { at });
    if (kind === 'row') return rowStartEnd(at);
    itemForm(kind, { at });
  }
  function noFix(kind) {
    sheet('No GPS position yet', '<p>' + (PREVIEW ? 'This preview can’t use GPS.' : 'Your phone hasn’t found its position yet. Stand still in the open for a few seconds.') + '</p>' +
      '<div class="row-btns"><button type="button" class="btn olive" data-act="pickOnMap" data-k="' + kind + '">Place it on the map</button>' +
      '<button type="button" class="btn ghost" data-act="addNoLoc" data-k="' + kind + '">Save without a location</button></div>');
  }

  function rowStartEnd(at) {
    const open = items('row').filter(r => C.hasLoc(r) && r.lat2 == null);
    const near = C.nearestRow(open, at.lat, at.lon);
    let h = '<p class="sub">You are here (±' + (at.acc || '?') + ' m).</p><div class="row-btns" style="flex-direction:column">';
    h += '<button type="button" class="btn" data-act="newRow">Start a new row here</button>';
    open.sort((a, b) => (near && a.id === near.row.id ? -1 : near && b.id === near.row.id ? 1 : sortNum(a, b))).slice(0, 6).forEach(r => {
      h += '<button type="button" class="btn olive" data-act="endRow" data-id="' + esc(r.id) + '">End ' + esc(rowLabel(r)) + ' here</button>';
    });
    h += '</div>';
    if (!open.length) h += '<p class="soft">To finish a row later, come back here at its last post.</p>';
    sheet('Row start or end', h);
    S.pendingAt = at;
  }

  function itemForm(kind, opts) {
    opts = opts || {};
    const ex = opts.edit ? byId(opts.edit) : null;
    const at = opts.at || null;
    const v = ex ? Object.assign({}, ex) : {};
    let h = '';
    const bl = blocks();
    if (kind === 'block') {
      h += field('Block name', textIn('name', v.name || '', 'For example: North Malbec'));
      h += field('Crop', chips('crop', ['Vines', 'Olives', 'Fruit trees', 'Other'], v.crop || 'Vines'));
      h += field('Variety', textIn('variety', v.variety || '', 'Malbec, Arbequina…', uniqueVals('variety')));
    }
    if (kind === 'tree' || kind === 'row' || kind === 'pest') {
      const def = v.blockId || (at && nearestBlock(at)) || P.lastBlock || (bl[0] && bl[0].id) || '';
      h += field('Block', sel('blockId', (kind === 'pest' ? [['', 'No block']] : []).concat(bl.map(b => [b.id, b.name])).concat([['__new', 'New block…']]), bl.length ? def : '__new') +
        '<input type="text" name="newBlock" placeholder="Name of the new block" ' + (bl.length ? 'hidden' : '') + '>');
    }
    if (kind === 'vine' || kind === 'post') {
      const rows = rowsOf();
      if (!rows.length && !ex) {
        sheet('Start a row first', '<p>' + (kind === 'vine' ? 'Vines' : 'Posts') + ' are numbered within a row. Walk to the first post of the row and start it there.</p><div class="row-btns"><button type="button" class="btn" data-act="add" data-k="row">Start a row here</button></div>');
        return;
      }
      let def = v.rowId;
      if (!def && at) { const nr = C.nearestRow(rows, at.lat, at.lon); if (nr && nr.d < 15) def = nr.row.id; }
      if (!def) def = P.lastRow && byId(P.lastRow) ? P.lastRow : rows[0].id;
      h += field('Row', sel('rowId', rows.map(r => [r.id, rowLabel(r)]), def));
      v._row = def;
    }
    if (kind !== 'block' && kind !== 'pest') {
      const scope = kind === 'tree' ? { key: 'blockId', id: v.blockId || (at && nearestBlock(at)) || P.lastBlock } : kind === 'row' ? { key: 'blockId', id: v.blockId || (at && nearestBlock(at)) || P.lastBlock || (bl[0] && bl[0].id) } : { key: 'rowId', id: v._row };
      const n = ex ? ex.num : (opts.num || C.nextNum(items(), kind, scope));
      h += field(C.KIND[kind] + ' number', stepper('num', n));
    }
    if (kind === 'vine' || kind === 'row') {
      const r = v._row ? byId(v._row) : null;
      h += field('Variety', textIn('variety', v.variety || (r && r.variety) || P.lastVariety || '', 'Malbec, Bonarda…', uniqueVals('variety')));
    }
    if (kind === 'tree') h += field('Kind of tree', textIn('species', v.species || P.lastSpecies || '', 'Olive · Arbequina, Peach…', uniqueVals('species')));
    if (kind === 'pest') h += field('Which pest', chips('pest', ['Mealybug', 'Grape moth', 'Mites', 'Ants', 'Hares', 'Birds', 'Wasps', 'Olive fly', 'Scale', 'Other'], v.pest || '') + textIn('pestOther', '', 'Or type it'));
    if (kind === 'tree' || kind === 'vine') h += field('Health (optional)', scoreBtns('score', C.SCALE.health, v.score));
    if (kind === 'post') { h += field('Condition', scoreBtns('score', C.SCALE.post, v.score)); h += field('Broken?', yesNo('broken', v.broken)); }
    if (kind === 'pest') h += field('How bad', scoreBtns('score', C.SCALE.pest, v.score || 3, 'pest'));
    h += notes(v.notes);
    if (!opts.edit) h += '<div class="loc">' + (at ? 'Location saved: ±' + (at.acc || '?') + ' m' : 'No location') + '</div>';
    h += '<div class="save"><button type="button" class="btn" data-act="saveItem">' + (ex ? 'Save changes' : 'Save ' + C.KIND[kind].toLowerCase()) + '</button></div>';
    sheet(ex ? 'Edit ' + title(ex) : 'New ' + C.KIND[kind].toLowerCase(), h, opts.back ? { back: opts.back } : undefined);
    S.form = { kind, at, edit: ex ? ex.id : null, then: opts.then };
  }
  function nearestBlock(at) {
    for (const b of blocks()) { const o = C.parsePts(b.outline); if (o.length > 2 && C.inPoly(at.lat, at.lon, o)) return b.id; }
    const n = C.nearest(items().filter(i => i.kind !== 'block' && i.kind !== 'pest' && (i.blockId || i.rowId)), at.lat, at.lon, 1, 60)[0];
    if (!n) return null;
    return n.item.blockId || (byId(n.item.rowId) || {}).blockId || null;
  }

  async function saveItem() {
    const F = S.form, f = readForm($('#sheet'));
    const ex = F.edit ? byId(F.edit) : null;
    const rec = ex ? Object.assign({}, ex) : { id: C.uid(), t: 'item', kind: F.kind };
    if (!ex && F.at) { rec.lat = F.at.lat; rec.lon = F.at.lon; rec.acc = F.at.acc || null; }
    const extra = [];
    if ('blockId' in f) {
      if (f.blockId === '__new') {
        const name = f.newBlock || 'Block ' + (blocks().length + 1);
        const b = { id: C.uid(), t: 'item', kind: 'block', name, crop: F.kind === 'tree' ? 'Fruit trees' : 'Vines' };
        if (F.at) { b.lat = F.at.lat; b.lon = F.at.lon; }
        extra.push(b); rec.blockId = b.id;
      } else rec.blockId = f.blockId || null;
    }
    if (F.kind === 'block') {
      if (!f.name) return toast('Give the block a name.');
      rec.name = f.name; rec.crop = f.crop; rec.variety = f.variety;
    }
    if ('rowId' in f) { rec.rowId = f.rowId; const r = byId(f.rowId); rec.blockId = r ? r.blockId : null; }
    if ('num' in f) rec.num = num(f.num);
    if ('variety' in f && F.kind !== 'block') rec.variety = f.variety;
    if ('species' in f) rec.species = f.species;
    if (F.kind === 'pest') { rec.pest = f.pestOther || f.pest || 'Unknown pest'; if (!ex) rec.status = 'active'; }
    if ('score' in f) rec.score = num(f.score);
    if ('broken' in f) { rec.broken = f.broken === 'Yes'; if (rec.broken) rec.score = 1; }
    rec.notes = f.notes;
    if (F.kind === 'pest' && F.at && !ex) {
      const n = C.nearest(items().filter(i => i.kind === 'vine' || i.kind === 'tree'), F.at.lat, F.at.lon, 1, 5)[0];
      if (n) rec.nearId = n.item.id;
    }
    if (F.kind === 'row' && !ex && F.at) { rec.lat = F.at.lat; rec.lon = F.at.lon; }
    // number clash check
    if (!ex && rec.num != null && (F.kind === 'vine' || F.kind === 'post' || F.kind === 'tree' || F.kind === 'row')) {
      const key = F.kind === 'vine' || F.kind === 'post' ? 'rowId' : 'blockId';
      const clash = items(F.kind).find(i => i[key] === rec[key] && Number(i.num) === rec.num);
      if (clash && !S.form.clashOk) {
        S.form.clashOk = true;
        return toast(C.KIND[F.kind] + ' ' + rec.num + ' already exists there. Tap Save again to keep both.');
      }
    }
    await Store.save(extra.concat(rec));
    if (rec.blockId) P.lastBlock = rec.blockId;
    if (rec.rowId) P.lastRow = rec.rowId;
    if (rec.variety && F.kind !== 'block') P.lastVariety = rec.variety;
    if (rec.species) P.lastSpecies = rec.species;
    savePrefs();
    const then = F.then;
    closeSheet();
    if (then) return then(rec);
    const btns = [['Undo', async () => { if (ex) await Store.save(ex); else await Store.remove([rec.id].concat(extra.map(e => e.id))); render(); toast('Undone.'); }]];
    if (!ex && (F.kind === 'vine' || F.kind === 'post' || F.kind === 'tree')) btns.push(['Add next', () => { const f2 = fixNow(); if (!f2) return noFix(F.kind); itemForm(F.kind, { at: f2, num: rec.num + 1 }); }]);
    toast(title(rec) + (ex ? ' updated.' : ' saved.'), btns);
  }

  // ---------- item sheet ----------
  function openItem(id, back) {
    const it = byId(id);
    if (!it) return closeSheet();
    const f = fixNow();
    let h = '';
    const sub = [];
    if (it.kind === 'vine' || it.kind === 'post') sub.push(blockName(it.blockId));
    if (it.kind === 'tree') sub.push(it.species, blockName(it.blockId));
    if (it.kind === 'row') { sub.push(it.variety, blockName(it.blockId)); const L = C.rowLength(it); if (L) sub.push(C.fmtNum(L) + ' m long'); }
    if (it.kind === 'block') sub.push(it.crop, it.variety);
    if (it.kind === 'pest') sub.push(it.status === 'gone' ? 'Gone' : 'Active', blockName(it.blockId));
    if (f && C.hasLoc(it)) sub.push(C.fmtNum(C.dist(f.lat, f.lon, it.lat, it.lon)) + ' m from you');
    h += '<p class="sub">' + esc(sub.filter(Boolean).join(' · ')) + (it.sample ? '<span class="mark">Sample</span>' : '') + '</p>';
    if (it.score || it.broken) h += '<p><span class="dot ' + tone(it) + '" style="display:inline-block;vertical-align:-2px"></span> ' + esc(it.kind === 'post' && it.broken ? 'Broken' : scaleFor(it.kind)[it.score]) + ' (' + (it.broken ? 1 : it.score) + ' of 5)</p>';
    const A = (act, label, k, hot) => '<button type="button" class="' + (hot ? 'hot' : '') + '" data-act="' + act + '" data-k="' + (k || '') + '" data-id="' + esc(it.id) + '">' + label + '</button>';
    const acts = {
      tree: [A('log', 'Health check', 'health', 1), A('log', 'Water', 'water'), A('log', 'Prune', 'prune'), A('log', 'Fertilizer', 'feed'), A('log', 'Pest control', 'spray'), A('log', 'Harvest', 'harvest'), A('pestAt', 'Pest here'), A('log', 'Note', 'note')],
      vine: [A('log', 'Health check', 'health', 1), A('pestAt', 'Pest here'), A('log', 'Prune', 'prune'), A('log', 'Note', 'note')],
      post: [A('log', 'Post check', 'check', 1), A('broken', it.broken ? 'Mark fixed' : 'Mark broken'), A('log', 'Note', 'note')],
      row: [A('openRow', 'Open row', '', 1), A('log', 'Water', 'water'), A('log', 'Prune', 'prune'), A('log', 'Canopy', 'canopy'), A('log', 'Fertilizer', 'feed'), A('log', 'Pest control', 'spray'), A('log', 'Harvest', 'harvest'), A('log', 'Note', 'note')],
      block: [A('openBlock', 'Open block', '', 1), A('log', 'Water', 'water'), A('log', 'Fertilizer', 'feed'), A('log', 'Pest control', 'spray'), A('log', 'Harvest', 'harvest'), A('log', 'Canopy', 'canopy'), A('log', 'Note', 'note')],
      pest: [A('log', 'Pest control', 'spray', 1), A('pestGone', it.status === 'gone' ? 'Still here' : 'It’s gone'), A('log', 'Note', 'note')]
    }[it.kind] || [];
    h += '<div class="acts">' + acts.join('') + '</div>';
    if (it.notes) h += '<div class="card"><p>' + esc(it.notes) + '</p></div>';
    const logs = logsOf(it.id);
    h += '<h2>History</h2>' + (logs.length ? '<ul class="hist">' + logs.slice(0, 40).map(logLi).join('') + '</ul>' : '<p class="soft">Nothing logged yet.</p>');
    if (it.kind === 'pest' && it.nearId && byId(it.nearId)) h += '<p class="soft">Found next to ' + esc(title(byId(it.nearId))) + '.</p>';
    h += '<h2>More</h2><div class="row-btns">' +
      (C.hasLoc(it) && it.kind !== 'block' ? '<button type="button" class="btn olive small" data-act="walk" data-id="' + esc(it.id) + '">Walk me there</button>' : '') +
      (it.kind === 'block' ? '<button type="button" class="btn olive small" data-act="outline" data-id="' + esc(it.id) + '">' + (it.outline ? 'Redo outline' : 'Outline this block') + '</button>' : '') +
      (C.hasLoc(it) ? '<button type="button" class="btn ghost small" data-act="showOnMap" data-id="' + esc(it.id) + '">Show on map</button>' : '') +
      '<button type="button" class="btn ghost small" data-act="edit" data-id="' + esc(it.id) + '">Edit</button>' +
      (it.kind !== 'block' && it.kind !== 'row' ? '<button type="button" class="btn ghost small" data-act="moveHere" data-id="' + esc(it.id) + '">Move to where I stand</button>' : '') +
      (it.kind === 'row' ? '<button type="button" class="btn ghost small" data-act="rowStart" data-id="' + esc(it.id) + '">Set start where I stand</button><button type="button" class="btn ghost small" data-act="rowEnd" data-id="' + esc(it.id) + '">Set end where I stand</button>' : '') +
      '<button type="button" class="btn danger small" data-act="del" data-id="' + esc(it.id) + '">Delete</button></div>';
    if (C.hasLoc(it)) h += '<p class="soft" style="font-size:13px">GPS ' + it.lat.toFixed(6) + ', ' + it.lon.toFixed(6) + (it.acc ? ' (±' + it.acc + ' m)' : '') + '</p>';
    sheet(esc(title(it)), h, back ? { back } : undefined);
    S.item = it.id;
  }

  function logLi(l) {
    const bits = [];
    if (l.score) bits.push((l.kind === 'check' ? C.SCALE.post : C.SCALE.health)[l.score] + ' (' + l.score + '/5)');
    if (l.broken) bits.push('Broken');
    if (l.symptoms) bits.push(l.symptoms.split('|').join(', '));
    if (l.minutes) bits.push(l.minutes + ' min');
    if (l.liters) bits.push(C.fmtWater(l.liters));
    if (l.method) bits.push(l.method);
    if (l.style) bits.push(l.style);
    if (l.buds) bits.push(l.buds + ' buds per vine');
    if (l.op) bits.push(l.op);
    if (l.product) bits.push(l.product + (l.organic ? ' (organic)' : ''));
    if (l.amount) bits.push(l.amount + ' ' + (l.unit || ''));
    if (l.target) bits.push('for ' + l.target);
    if (l.kg) bits.push(C.fmtNum(l.kg, 1) + ' kg');
    if (l.grade) bits.push('Grade ' + l.grade);
    if (l.brix) bits.push(l.brix + ' °Brix');
    if (l.acidity) bits.push(l.acidity + ' g/L acidity');
    if (l.ph) bits.push('pH ' + l.ph);
    if (l.bunches) bits.push(l.bunches + ' bunches');
    if (l.distM) bits.push('Pass ' + (l.distM >= 1000 ? C.fmtNum(l.distM / 1000, 2) + ' km' : C.fmtNum(l.distM) + ' m') + (l.rowIds ? ', ' + String(l.rowIds).split('|').filter(Boolean).length + ' rows covered' : ''));
    return '<li><b>' + esc(C.LOG[l.kind] || 'Entry') + '</b> · ' + esc(C.niceDate(l.date)) + (l.sample ? '<span class="mark">Sample</span>' : '') +
      (bits.length ? '<br>' + esc(bits.join(' · ')) : '') + (l.notes ? '<br><span class="soft">' + esc(l.notes) + '</span>' : '') +
      (l.photo ? '<img alt="Photo" src="' + esc(l.photo) + '">' : '') +
      (l.track ? ' <button type="button" class="back" data-act="showPass" data-id="' + esc(l.id) + '">Show path</button>' : '') +
      ' <button type="button" class="back" data-act="editLog" data-id="' + esc(l.id) + '">Edit</button></li>';
  }

  // ---------- logs ----------
  function logForm(kind, targetId, opts) {
    opts = opts || {};
    const ex = opts.edit ? Store.get(opts.edit) : null;
    const v = ex ? Object.assign({}, ex) : {};
    const tgt = targetId ? byId(targetId) : null;
    const vineish = tgt && (tgt.kind === 'vine' || tgt.kind === 'row' || (tgt.kind === 'block' && /vine/i.test(tgt.crop || '')));
    let h = '<p class="sub">' + (tgt ? 'For ' + esc(title(tgt)) : opts.at ? 'At this spot (±' + (opts.at.acc || '?') + ' m)' : '') + '</p>';
    h += field('Date', '<input type="date" name="date" value="' + esc(v.date || C.today()) + '">');
    if (kind === 'health') {
      h += field('Health', scoreBtns('score', C.SCALE.health, v.score));
      h += field('What you see', chips('symptoms', ['Looks fine', 'Yellow leaves', 'Leaf spots', 'Mildew', 'Wilting', 'Dead wood', 'Trunk damage', 'Weak growth', 'Other'], v.symptoms, true));
      h += photoField(v.photo);
    }
    if (kind === 'check') {
      h += field('Condition', scoreBtns('score', C.SCALE.post, v.score || (tgt && tgt.score)));
      h += field('Broken?', yesNo('broken', v.broken != null ? v.broken : tgt && tgt.broken));
      h += photoField(v.photo);
    }
    if (kind === 'water') {
      h += '<div class="pair">' + field('Minutes', numIn('minutes', v.minutes, '240', '1')) + field('Method', sel('method', ['Drip', 'Furrow', 'Flood', 'Sprinkler'], v.method || P.lastMethod || 'Drip')) + '</div>';
      h += '<div class="pair">' + field('Water used', numIn('amount', v.liters != null ? (v.unitIn === 'm3' ? v.liters / 1000 : v.liters) : '', 'Amount')) + field('Unit', sel('unitIn', [['m3', 'm³'], ['L', 'Liters']], v.unitIn || P.lastWaterUnit || 'm3')) + '</div>';
    }
    if (kind === 'prune') {
      h += field('Pruning', chips('style', ['Spur', 'Cane', 'Thinning', 'Formation', 'Renewal', 'Other'], v.style || ''));
      if (!tgt || vineish) h += field('Buds left per vine', numIn('buds', v.buds, 'e.g. 12', '1'));
    }
    if (kind === 'canopy') h += field('Work done', chips('op', ['Shoot thinning', 'Leaf removal', 'Tucking wires', 'Hedging', 'Green harvest', 'Netting', 'Other'], v.op || ''));
    if (kind === 'feed' || kind === 'spray') {
      h += field('Product', textIn('product', v.product || '', kind === 'feed' ? 'Compost, manure, humus…' : 'Sulphur, copper, oil…', uniqueVals('product', r => r.kind === kind)));
      h += field('Organic approved?', yesNo('organic', v.organic != null ? v.organic : true));
      if (kind === 'spray') h += field('Against', textIn('target', v.target || (tgt && tgt.kind === 'pest' ? tgt.pest : ''), 'Pest or disease'));
      h += '<div class="pair">' + field('Amount', numIn('amount', v.amount, '')) + field('Unit', sel('unit', ['kg', 'L', 'g', 'mL', 'kg/ha', 'L/ha'], v.unit || 'kg')) + '</div>';
      if (kind === 'feed') h += field('How', chips('method', ['Soil', 'Foliar', 'Fertigation'], v.method || 'Soil'));
    }
    if (kind === 'harvest') {
      h += '<div class="pair">' + field('Kilos picked', numIn('kg', v.kg, 'kg')) + field('Quality grade', chips('grade', ['A', 'B', 'C'], v.grade || '')) + '</div>';
      if (vineish || (!tgt)) h += '<div class="pair">' + field('Sugar (°Brix)', numIn('brix', v.brix, '24.5')) + field('Acidity (g/L)', numIn('acidity', v.acidity, '5.8')) + '</div><div class="pair">' + field('pH', numIn('ph', v.ph, '3.6')) + field('Bunches', numIn('bunches', v.bunches, '', '1')) + '</div>';
    }
    if (kind === 'note') h += photoField(v.photo);
    const tr = opts.track || (ex && ex.track ? { distM: ex.distM, rowIds: ex.rowIds, minutes: ex.minutes } : null);
    if (tr) h += '<div class="card"><p><b>Recorded pass:</b> ' + passSummary(tr) + '</p></div>';
    h += notes(v.notes);
    h += '<div class="save"><button type="button" class="btn" data-act="saveLog">Save ' + esc((C.LOG[kind] || 'entry').toLowerCase()) + '</button></div>';
    if (ex) h += '<div class="row-btns"><button type="button" class="btn danger small" data-act="delLog" data-id="' + esc(ex.id) + '">Delete this entry</button></div>';
    sheet((ex ? 'Edit ' : '') + esc(C.LOG[kind] || 'Entry'), h, { back: tgt ? () => openItem(tgt.id) : opts.back });
    S.log = { kind, targetId, at: opts.at, edit: ex ? ex.id : null, planId: opts.planId, track: opts.track || null };
  }

  async function saveLog() {
    const F = S.log, f = readForm($('#sheet'));
    const ex = F.edit ? Store.get(F.edit) : null;
    const rec = ex ? Object.assign({}, ex) : { id: C.uid(), t: 'log', kind: F.kind, itemId: F.targetId || null };
    if (!ex && F.at) { rec.lat = F.at.lat; rec.lon = F.at.lon; }
    rec.date = f.date || C.today();
    for (const k of ['symptoms', 'method', 'style', 'op', 'product', 'target', 'unit', 'grade', 'notes']) if (k in f) rec[k] = f[k];
    for (const k of ['score', 'minutes', 'buds', 'kg', 'brix', 'acidity', 'ph', 'bunches']) if (k in f) rec[k] = num(f[k]);
    if ('amount' in f) {
      if (F.kind === 'water') { rec.unitIn = f.unitIn; rec.liters = f.amount === '' ? null : C.liters(f.amount, f.unitIn); P.lastWaterUnit = f.unitIn; P.lastMethod = f.method; savePrefs(); }
      else rec.amount = num(f.amount);
    }
    if ('organic' in f) rec.organic = f.organic === 'Yes';
    if ('broken' in f) rec.broken = f.broken === 'Yes';
    if (f.photo) rec.photo = f.photo;
    if (F.track && !ex) { rec.track = F.track.track; rec.distM = Math.round(F.track.distM); rec.rowIds = F.track.rowIds; rec.passStart = F.track.start; if (rec.minutes == null) rec.minutes = F.track.minutes; if (F.kind === 'water' && F.track.rowIds) rec.rowIds = F.track.rowIds; }
    const changes = [rec];
    const tgt = rec.itemId ? byId(rec.itemId) : null;
    if (tgt && (F.kind === 'health' || F.kind === 'check')) {
      const latest = logsOf(tgt.id).filter(l => l.id !== rec.id && (l.kind === 'health' || l.kind === 'check'))[0];
      if (!latest || String(rec.date) >= String(latest.date)) {
        const t2 = Object.assign({}, tgt);
        if (rec.score) t2.score = rec.score;
        if (F.kind === 'check') { t2.broken = !!rec.broken; if (rec.broken) t2.score = 1; }
        changes.push(t2);
      }
    }
    if (F.planId) {
      const p = Store.get(F.planId);
      if (p) { const p2 = Object.assign({}, p, { lastDone: rec.date }); if (Number(p.every) > 0) { let d = p.due; while (d <= rec.date) d = C.addDays(d, p.every); p2.due = d; } else p2.done = true; changes.push(p2); }
    }
    await Store.save(changes);
    if (F.track) clearPassDraft();
    closeSheet();
    toast((C.LOG[F.kind] || 'Entry') + ' saved.', [['Undo', async () => { if (ex) await Store.save(changes.map(c => c.id === ex.id ? ex : c)); else { await Store.remove([rec.id]); if (tgt) await Store.save(tgt); if (F.planId) { const p = Store.get(F.planId); if (p) await Store.save(Object.assign({}, p)); } } render(); toast('Undone.'); }]]);
    if (tgt) openItem(tgt.id);
  }

  // ---------- photos ----------
  function pickPhoto() {
    const inp = $('#photoFile');
    inp.value = '';
    inp.onchange = () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, 1024 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL('image/jpeg', 0.72);
        URL.revokeObjectURL(url);
        const prev = $('#photoPrev');
        if (prev) { prev.innerHTML = '<img alt="Photo" data-fresh="1" src="' + data + '">'; }
      };
      img.onerror = () => toast('That photo could not be read.');
      img.src = url;
    };
    inp.click();
  }

  // ---------- records (lists) ----------
  function vLists() {
    if (S.row && byId(S.row)) return vRow(byId(S.row));
    if (S.block && byId(S.block)) return vBlock(byId(S.block));
    let h = '<div class="seg">' + [['blocks', 'Blocks & rows'], ['trees', 'Trees'], ['attention', 'Needs attention']].map(([k, l]) => '<button type="button" data-act="seg" data-k="' + k + '" class="' + (S.list === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
    h += '<input type="text" id="q" placeholder="Search: row 12, vine 34, post 5, Malbec…" value="' + esc(S.q) + '" autocomplete="off" style="margin-bottom:12px">';
    h += '<div id="listBody">' + listBody() + '</div>';
    return h;
  }
  function listBody() {
    if (S.q) return searchResults(S.q);
    if (S.list === 'trees') {
      const tr = items('tree');
      if (!tr.length) return '<p class="soft">No trees yet. Stand at a tree and tap Add tree on the Here tab.</p>';
      const tot = C.totals(Store.raw(), C.seasonStart());
      return blocks().concat([{ id: null, name: 'No block' }]).map(b => {
        const list = tr.filter(t => (t.blockId || null) === b.id).sort(sortNum);
        if (!list.length) return '';
        return '<h2>' + esc(b.name) + '</h2><ul class="list">' + list.map(t => itemLi(t, (tot.trees.get(t.id) || {}).harvestKg ? C.fmtNum(tot.trees.get(t.id).harvestKg, 1) + ' kg' : '')).join('') + '</ul>';
      }).join('');
    }
    if (S.list === 'attention') {
      const bad = items().filter(i => (i.kind === 'post' && (i.broken || Number(i.score) <= 2 && i.score)) || ((i.kind === 'vine' || i.kind === 'tree') && i.score && Number(i.score) <= 2) || (i.kind === 'pest' && i.status !== 'gone'));
      if (!bad.length) return '<p class="soft">Nothing needs attention. Broken or poor posts, weak vines and trees, and active pests show up here.</p>';
      const grp = [['post', 'Broken or poor posts'], ['pest', 'Active pests'], ['vine', 'Weak vines'], ['tree', 'Weak trees']];
      return grp.map(([k, l]) => { const list = bad.filter(i => i.kind === k).sort(sortNum); return list.length ? '<h2>' + l + ' (' + list.length + ')</h2><ul class="list">' + list.map(i => itemLi(i, i.rowId && byId(i.rowId) ? 'Row ' + byId(i.rowId).num : '')).join('') + '</ul>' : ''; }).join('');
    }
    const bl = blocks();
    const tot = C.totals(Store.raw(), C.seasonStart());
    let h = '';
    if (!bl.length) h += '<p class="soft">No blocks yet. A block is created when you start your first row or tree. You can also add one now.</p>';
    else h += '<ul class="list">' + bl.map(b => {
      const t = tot.blocks.get(b.id) || {};
      const parts = [];
      if (t.rows) parts.push(t.rows + ' rows', t.vines + ' vines', t.posts + ' posts' + (t.broken ? ' (' + t.broken + ' broken)' : ''));
      if (t.trees) parts.push(t.trees + ' trees');
      return '<li><button type="button" data-act="openBlock" data-id="' + esc(b.id) + '"><span class="grow"><span class="t">' + esc(b.name) + (b.sample ? '<span class="mark">Sample</span>' : '') + '</span><span class="s">' + esc([b.crop, b.variety].filter(Boolean).join(' · ')) + '</span><span class="s">' + esc(parts.join(' · ') || 'Empty') + '</span></span><span class="r">›</span></button></li>';
    }).join('') + '</ul>';
    h += '<div class="row-btns" style="margin-top:12px"><button type="button" class="btn ghost" data-act="newBlock">Add a block</button></div>';
    return h;
  }
  function searchResults(q) {
    const s = q.toLowerCase().trim();
    let res;
    const m = s.match(/^(?:r|row)\s*(\d+)(?:\s*(v|vine|p|post)\s*(\d+))?$/);
    const m2 = s.match(/^(tree|t|vine|v|post|p|row|r)\s*(\d+)$/);
    if (m) {
      const rows = items('row').filter(r => String(r.num) === m[1]);
      if (m[2]) { const kind = m[2][0] === 'v' ? 'vine' : 'post'; res = items(kind).filter(i => rows.some(r => r.id === i.rowId) && String(i.num) === m[3]); }
      else res = rows;
    } else if (m2) {
      const kind = { t: 'tree', v: 'vine', p: 'post', r: 'row' }[m2[1][0]];
      res = items(kind).filter(i => String(i.num) === m2[2]);
    } else {
      res = items().filter(i => [i.name, i.variety, i.species, i.pest, i.notes, i.crop].some(x => x && String(x).toLowerCase().includes(s)) || String(i.num) === s);
    }
    if (!res.length) return '<p class="soft">Nothing matches “' + esc(q) + '”.</p>';
    return '<ul class="list">' + res.slice(0, 60).map(i => itemLi(i, i.rowId && byId(i.rowId) ? 'Row ' + byId(i.rowId).num : '')).join('') + '</ul>' + (res.length > 60 ? '<p class="soft">Showing 60 of ' + res.length + '. Type more to narrow it down.</p>' : '');
  }

  function vBlock(b) {
    const tot = C.totals(Store.raw(), C.seasonStart());
    const t = tot.blocks.get(b.id) || {};
    let h = '<button type="button" class="back" data-act="up">‹ All blocks</button>';
    h += '<div class="head"><h1>' + esc(b.name) + (b.sample ? '<span class="mark">Sample</span>' : '') + '</h1><button type="button" class="btn ghost small" data-act="item" data-id="' + esc(b.id) + '">Log or edit</button></div>';
    h += '<p class="soft">' + esc([b.crop, b.variety].filter(Boolean).join(' · ')) + '</p>';
    h += '<div class="stats"><div><b>' + (t.rows || 0) + '</b><span>rows</span></div><div><b>' + (t.vines || 0) + '</b><span>vines</span></div><div><b>' + (t.posts || 0) + '</b><span>posts</span></div><div><b>' + (t.trees || 0) + '</b><span>trees</span></div></div>';
    const ha = C.areaHa(C.parsePts(b.outline));
    h += '<p>' + (ha ? '<b>' + C.fmtNum(ha, 2) + ' ha</b> · ' : '') + 'This season (' + C.seasonLabel() + '): water ' + C.fmtWater(t.waterL || 0) + (ha && t.waterL ? ' (' + C.fmtWater(t.waterL / ha) + ' per ha)' : '') + ' · harvest ' + C.fmtNum(t.harvestKg || 0) + ' kg' + (t.broken ? ' · <b>' + t.broken + ' broken posts</b>' : '') + (t.pests ? ' · ' + t.pests + ' active pests' : '') + '</p>';
    const rows = rowsOf(b.id);
    if (rows.length) {
      h += '<h2>Rows</h2><ul class="list">' + rows.map(r => {
        const rt = tot.rows.get(r.id) || {};
        return '<li><button type="button" data-act="openRow" data-id="' + esc(r.id) + '"><span class="grow"><span class="t">Row ' + esc(r.num) + '</span><span class="s">' + esc([r.variety, rt.vines + ' vines', rt.posts + ' posts', rt.broken ? rt.broken + ' broken' : '', r.lat2 == null ? 'No end point yet' : ''].filter(Boolean).join(' · ')) + '</span></span><span class="r">›</span></button></li>';
      }).join('') + '</ul>';
    }
    h += '<div class="row-btns"><button type="button" class="btn olive small" data-act="outline" data-id="' + esc(b.id) + '">' + (b.outline ? 'Redo outline' : 'Outline this block') + '</button>' + (b.outline ? '<button type="button" class="btn ghost small" data-act="showOnMap" data-id="' + esc(b.id) + '">Show on map</button>' : '') + '</div>';
    const trees = items('tree').filter(x => x.blockId === b.id).sort(sortNum);
    if (trees.length) h += '<h2>Trees</h2><ul class="list">' + trees.map(x => itemLi(x)).join('') + '</ul>';
    const logs = logsOf(b.id);
    if (logs.length) h += '<h2>Block history</h2><ul class="hist">' + logs.slice(0, 20).map(logLi).join('') + '</ul>';
    return h;
  }

  function vRow(r) {
    const tot = C.totals(Store.raw(), C.seasonStart());
    const rt = tot.rows.get(r.id) || {};
    const vines = kidsOfRow(r.id, 'vine'), posts = kidsOfRow(r.id, 'post');
    let h = '<button type="button" class="back" data-act="up">‹ ' + esc(blockName(r.blockId)) + '</button>';
    h += '<div class="head"><h1>Row ' + esc(r.num) + (r.sample ? '<span class="mark">Sample</span>' : '') + '</h1><button type="button" class="btn ghost small" data-act="item" data-id="' + esc(r.id) + '">Log or edit</button></div>';
    const L = C.rowLength(r);
    h += '<p class="soft">' + esc([r.variety, L ? C.fmtNum(L) + ' m long' : 'Start' + (C.hasLoc(r) ? ' set, end not set yet' : ' and end not set yet')].filter(Boolean).join(' · ')) + '</p>';
    h += '<div class="stats"><div><b>' + vines.length + '</b><span>vines</span></div><div><b>' + posts.length + '</b><span>posts</span></div><div><b>' + (rt.broken || 0) + '</b><span>broken</span></div><div><b>' + C.fmtNum(rt.harvestKg || 0) + '</b><span>kg this season</span></div></div>';
    h += '<div class="row-btns">' + (L ? '<button type="button" class="btn olive small" data-act="fill" data-k="vine" data-id="' + esc(r.id) + '">Number vines along row</button><button type="button" class="btn olive small" data-act="fill" data-k="post" data-id="' + esc(r.id) + '">Number posts along row</button>' : '<button type="button" class="btn small" data-act="rowEnd" data-id="' + esc(r.id) + '">Set row end where I stand</button>') + '</div>';
    const grid = (list, kind) => '<div class="grid-nums">' + list.map(i => '<button type="button" class="' + tone(i) + '" data-act="item" data-id="' + esc(i.id) + '" aria-label="' + esc(C.KIND[kind] + ' ' + i.num) + '">' + esc(i.num) + '</button>').join('') + '</div>';
    h += '<h2>Vines</h2>' + (vines.length ? grid(vines, 'vine') : '<p class="soft">No vines in this row yet.</p>');
    h += '<h2>Posts</h2>' + (posts.length ? grid(posts, 'post') : '<p class="soft">No posts in this row yet.</p>');
    h += '<p class="soft" style="font-size:14px">Green is good, yellow is fair, red needs attention, grey is not scored.</p>';
    const logs = logsOf(r.id);
    if (logs.length) h += '<h2>Row history</h2><ul class="hist">' + logs.slice(0, 20).map(logLi).join('') + '</ul>';
    return h;
  }

  function fillForm(rowId, kind) {
    const r = byId(rowId), L = C.rowLength(r);
    const have = kidsOfRow(rowId, kind).length;
    let h = '<p class="sub">Row ' + esc(r.num) + ' is ' + C.fmtNum(L) + ' m from start to end. This places numbered ' + (kind === 'vine' ? 'vines' : 'posts') + ' evenly between the two ends. You can fix any of them later.</p>';
    if (have) h += '<div class="card"><p>This row already has ' + have + ' ' + kind + 's. New ones will be added after them.</p></div>';
    h += '<div class="pair">' + field('How many', numIn('count', '', 'e.g. ' + (kind === 'vine' ? 80 : 15), '1')) + field('or spacing (m)', numIn('spacing', '', kind === 'vine' ? '1.2' : '6')) + '</div>';
    h += field('First number', stepper('first', C.nextNum(items(), kind, { key: 'rowId', id: rowId })));
    h += '<div class="save"><button type="button" class="btn" data-act="doFill">Add ' + kind + 's</button></div>';
    sheet('Number ' + kind + 's in Row ' + esc(r.num), h, { back: closeSheet });
    S.fill = { rowId, kind };
  }
  async function doFill() {
    const f = readForm($('#sheet')), r = byId(S.fill.rowId), kind = S.fill.kind;
    let n = num(f.count);
    if (!n && num(f.spacing)) n = C.countForSpacing(r, num(f.spacing));
    if (!n || n < 1 || n > 2000) return toast('Enter how many, or the spacing in meters.');
    const first = num(f.first) || 1;
    const pts = C.alongRow(r, n);
    const recs = pts.map((p, i) => ({ id: C.uid(), t: 'item', kind, rowId: r.id, blockId: r.blockId, num: first + i, lat: p.lat, lon: p.lon, variety: kind === 'vine' ? r.variety : undefined, placed: 'along row' }));
    await Store.save(recs);
    closeSheet();
    toast(n + ' ' + kind + 's added to Row ' + r.num + '.', [['Undo', async () => { await Store.remove(recs.map(x => x.id)); render(); toast('Undone.'); }]]);
  }

  // ---------- plan ----------
  function vPlan() {
    const plans = Store.list('plan').filter(p => !p.done).sort((a, b) => String(a.due).localeCompare(b.due));
    let h = '<div class="head"><h1>Plan</h1><button type="button" class="btn small" data-act="newPlan">Add to plan</button></div>';
    h += '<p class="soft">Irrigation, pruning, canopy work, fertilizer and sprays you want to remember. Tap one when it’s done to log it, and repeating ones move to their next date.</p>';
    h += plans.length ? '<ul class="list">' + plans.map(planLi).join('') + '</ul>' : '<div class="empty"><p>Nothing planned yet.</p></div>';
    const done = Store.list('plan').filter(p => p.done).slice(-10);
    if (done.length) h += '<h2>Done</h2><ul class="list">' + done.map(p => '<li><div class="li"><span class="grow"><span class="t">' + esc(C.LOG[p.kind]) + ' · ' + esc(byId(p.itemId) ? title(byId(p.itemId)) : 'Whole farm') + '</span><span class="s">Done ' + esc(C.niceDate(p.lastDone)) + '</span></span></div></li>').join('') + '</ul>';
    return h;
  }
  function planForm(id) {
    const ex = id ? Store.get(id) : null, v = ex || {};
    const targets = [['', 'Whole farm']].concat(blocks().map(b => [b.id, b.name])).concat(items('row').sort((a, b) => blockName(a.blockId).localeCompare(blockName(b.blockId)) || sortNum(a, b)).map(r => [r.id, rowLabel(r)]));
    let h = field('What', sel('kind', ['water', 'prune', 'canopy', 'feed', 'spray', 'harvest', 'health', 'check', 'note'].map(k => [k, C.LOG[k]]), v.kind || 'water'));
    h += field('Where', sel('itemId', targets, v.itemId || ''));
    h += '<div class="pair">' + field('Next date', '<input type="date" name="due" value="' + esc(v.due || C.today()) + '">') + field('Repeat every (days)', numIn('every', v.every || '', '0 = once', '1')) + '</div>';
    h += field('Details', textIn('note', v.note || '', 'e.g. Drip 4 hours, 30 m³'));
    h += '<div class="save"><button type="button" class="btn" data-act="savePlan">Save to plan</button></div>';
    if (ex) h += '<div class="row-btns"><button type="button" class="btn olive" data-act="planDone" data-id="' + esc(ex.id) + '">Mark done and log it</button><button type="button" class="btn danger small" data-act="delPlan" data-id="' + esc(ex.id) + '">Remove</button></div>';
    sheet(ex ? 'Planned: ' + esc(C.LOG[ex.kind]) : 'Add to plan', h);
    S.plan = ex ? ex.id : null;
  }
  async function savePlan() {
    const f = readForm($('#sheet'));
    const ex = S.plan ? Store.get(S.plan) : null;
    const rec = Object.assign(ex ? Object.assign({}, ex) : { id: C.uid(), t: 'plan' }, { kind: f.kind, itemId: f.itemId || null, due: f.due || C.today(), every: num(f.every) || 0, note: f.note });
    await Store.save(rec);
    closeSheet();
    toast('Saved to plan.');
  }

  // ---------- more ----------
  function vMore() {
    const tot = C.totals(Store.raw(), C.seasonStart());
    const a = tot.all;
    const hasSample = Store.list().some(r => r.sample);
    let h = '<h1 style="font-size:28px">Farm totals</h1>';
    h += '<div class="stats"><div><b>' + a.rows + '</b><span>rows</span></div><div><b>' + C.fmtNum(a.vines) + '</b><span>vines</span></div><div><b>' + C.fmtNum(a.posts) + '</b><span>posts</span></div><div><b>' + a.trees + '</b><span>trees</span></div></div>';
    h += '<p>' + (a.rows ? 'Average ' + C.fmtNum(a.vines / a.rows, 1) + ' vines per row. ' : '') + (a.broken ? '<b>' + a.broken + ' broken posts.</b> ' : '') + (a.pests ? a.pests + ' active pest sightings.' : '') + '</p>';
    h += '<h2>This season (' + C.seasonLabel() + ')</h2>';
    const bl = blocks();
    if (bl.length) {
      h += '<div class="scroll"><table class="tbl"><thead><tr><th>Block</th><th>Water</th><th>Harvest</th><th>Broken posts</th></tr></thead><tbody>' +
        bl.map(b => { const t = tot.blocks.get(b.id) || {}; const ha = C.areaHa(C.parsePts(b.outline)); return '<tr><td>' + esc(b.name) + (ha ? ' <small>' + C.fmtNum(ha, 2) + ' ha</small>' : '') + '</td><td>' + C.fmtWater(t.waterL || 0) + (ha && t.waterL ? '<br><small>' + C.fmtWater(t.waterL / ha) + '/ha</small>' : '') + '</td><td>' + C.fmtNum(t.harvestKg || 0) + ' kg</td><td>' + (t.broken || 0) + '</td></tr>'; }).join('') +
        '</tbody></table></div>';
    }
    h += '<p>' + tot.feeds + ' fertilizer and ' + tot.sprays + ' pest control entries' + (tot.feeds + tot.sprays ? ', ' + tot.organic + ' of them organic approved.' : '.') + '</p>';

    h += '<h2>Move your records to the Mac</h2><div class="card"><p>Everything is saved on this device, with or without signal. To see the same records on your Mac (or the other way round), send a backup file and open it on the other device. Records are combined, nothing is lost, and the newest change wins.</p>' +
      '<p class="soft">' + (P.lastBackup ? 'Last backup: ' + esc(C.niceDate(P.lastBackup)) + '.' : 'No backup made on this device yet.') + ' ' + Store.list().length + ' records on this device.</p>' +
      (PREVIEW ? '<p><b>Backups and spreadsheets work in the installed app, not in this preview.</b></p>' : '') + '<div class="row-btns"><button type="button" class="btn" data-act="shareBackup">Send backup (AirDrop, Mail…)</button><button type="button" class="btn ghost" data-act="saveBackup">Save backup file</button><button type="button" class="btn ghost" data-act="importBackup">Open a backup file</button></div></div>';
    h += '<h2>Spreadsheets</h2><div class="row-btns"><button type="button" class="btn ghost" data-act="csv" data-k="items">Trees, vines, posts (CSV)</button><button type="button" class="btn ghost" data-act="csv" data-k="logs">All logged work (CSV)</button></div><p class="soft">These open in Numbers or Excel.</p>';
    h += '<h2>Sample farm</h2>' + (hasSample
      ? '<div class="card"><p>The sample farm is showing. Everything marked Sample is made up.</p><button type="button" class="btn danger" data-act="removeSample">Remove the sample farm</button></div>'
      : '<div class="row-btns"><button type="button" class="btn ghost" data-act="sample">Add a made-up sample farm to try things</button></div>');
    h += '<h2>About</h2><p class="soft">Finca Tracker, first version. ' + (Store.persistent ? 'Saving on this device.' : '<b>This browser is not keeping your records.</b>') + ' Map imagery from Esri and OpenStreetMap when there is signal; areas you have viewed or saved stay available without signal.</p>';
    return h;
  }

  function backupBlob() {
    return new Blob([JSON.stringify({ app: 'finca-tracker', version: 1, exportedAt: new Date().toISOString(), records: Store.raw() })], { type: 'application/json' });
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  async function shareFile(blob, name, mime) {
    try {
      const file = new File([blob], name, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    return false;
  }
  function markBackup() { P.lastBackup = C.today(); savePrefs(); render(); }
  async function doImport() {
    const inp = $('#importFile');
    inp.value = '';
    inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      const text = await file.text();
      const parsed = C.parseBackup(text);
      if (parsed.error) return toast(parsed.error);
      const res = C.merge(Store.mem, parsed.records);
      await Store.save(res.put, true);
      render();
      toast('Backup opened: ' + res.added + ' new, ' + res.updated + ' updated' + (res.bad ? ', ' + res.bad + ' skipped' : '') + '.');
    };
    inp.click();
  }
  function csvFor(which) {
    const it = id => byId(id);
    if (which === 'items') {
      const list = items().sort((a, b) => a.kind.localeCompare(b.kind) || sortNum(a, b));
      return C.csv(list, [['kind', 'Type'], [r => blockName(r.blockId || (it(r.rowId) || {}).blockId), 'Block'], [r => r.rowId && it(r.rowId) ? it(r.rowId).num : '', 'Row'], ['num', 'Number'], [r => r.name || r.variety || r.species || r.pest || '', 'Name or variety'], ['score', 'Score (1-5)'], [r => r.broken ? 'Yes' : '', 'Broken'], ['status', 'Status'], ['lat', 'Latitude'], ['lon', 'Longitude'], ['lat2', 'Row end latitude'], ['lon2', 'Row end longitude'], [r => r.kind === 'block' && r.outline ? C.fmtNum(C.areaHa(C.parsePts(r.outline)), 3) : '', 'Hectares'], ['notes', 'Notes'], [r => r.sample ? 'Sample' : '', 'Sample']]);
    }
    const logs = Store.list('log').sort((a, b) => String(a.date).localeCompare(b.date));
    return C.csv(logs, [['date', 'Date'], [r => C.LOG[r.kind], 'Work'], [r => r.itemId && it(r.itemId) ? title(it(r.itemId)) : '', 'For'], ['score', 'Score'], ['symptoms', 'Seen'], ['minutes', 'Minutes'], ['liters', 'Water (L)'], ['method', 'Method'], ['style', 'Pruning'], ['buds', 'Buds per vine'], ['op', 'Canopy work'], ['product', 'Product'], [r => r.organic == null ? '' : r.organic ? 'Yes' : 'No', 'Organic'], ['target', 'Against'], ['amount', 'Amount'], ['unit', 'Unit'], ['kg', 'Kg'], ['grade', 'Grade'], ['brix', 'Brix'], ['acidity', 'Acidity g/L'], ['ph', 'pH'], ['bunches', 'Bunches'], ['distM', 'Pass distance (m)'], [r => r.rowIds ? String(r.rowIds).split('|').filter(Boolean).length : '', 'Rows covered'], ['notes', 'Notes'], [r => r.sample ? 'Sample' : '', 'Sample']]);
  }

  // ---------- map ----------
  const M = { map: null, layer: null, me: null, meAcc: null, sat: null, street: null, useSat: true, fitted: false };
  const TILE_SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const TILE_STREET = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const COLORS = { ok: '#2f9e44', mid: '#f2a900', bad: '#e03131', none: '#9aa0a6' };
  function showMap() {
    if (!window.L) { $('#map').innerHTML = '<p style="padding:20px">The map could not load.</p>'; return; }
    if (!M.map) {
      M.map = L.map('map', { zoomControl: false, preferCanvas: true, maxZoom: 21 });
      M.sat = L.tileLayer(TILE_SAT, { maxZoom: 21, maxNativeZoom: 19, attribution: 'Imagery © Esri' });
      M.street = L.tileLayer(TILE_STREET, { maxZoom: 21, maxNativeZoom: 19, attribution: '© OpenStreetMap' });
      (P.street ? M.street : M.sat).addTo(M.map); M.useSat = !P.street;
      $('#layerBtn').textContent = M.useSat ? 'Map' : 'Photo';
      M.layer = L.layerGroup().addTo(M.map);
      M.map.on('zoomend moveend', () => { drawItems(); P.view = [M.map.getCenter().lat, M.map.getCenter().lng, M.map.getZoom()]; savePrefs(); });
      M.map.on('click', e => { if (S.placing === 'corner') { O.pts.push([e.latlng.lat, e.latlng.lng]); cornerHint(); drawItems(); return; } if (S.placing) { const k = S.placing; S.placing = null; $('#maphint').hidden = true; const at = { lat: e.latlng.lat, lon: e.latlng.lng, acc: null }; if (k === 'pick') pickKind(at); else beginAdd(k, at); } });
    }
    mapBar();
    setTimeout(() => {
      M.map.invalidateSize();
      if (!M.fitted) { M.fitted = true; fitAll(); }
      drawItems(); drawMe();
    }, 30);
  }
  function fitAll() {
    const pts = items().filter(C.hasLoc).map(i => [i.lat, i.lon]);
    const f = fixNow();
    if (P.view) M.map.setView([P.view[0], P.view[1]], P.view[2]);
    else if (pts.length) M.map.fitBounds(pts, { padding: [30, 30], maxZoom: 19 });
    else if (f) M.map.setView([f.lat, f.lon], 18);
    else M.map.setView([-32.95, -68.85], 10);
  }
  function mapBar() {
    const k = [['vine', 'Vines'], ['post', 'Posts'], ['tree', 'Trees'], ['pest', 'Pests'], ['row', 'Rows'], ['pass', 'Passes']];
    $('#mapbar').innerHTML = '<button type="button" data-act="colorMenu" class="' + (P.rowColor ? 'on' : '') + '">Color rows: ' + esc(COLOR_BY[P.rowColor || ''].label) + '</button>' + k.map(([x, l]) => '<button type="button" data-act="mapShow" data-k="' + x + '" class="' + (S.mapShow[x] ? 'on' : '') + '">' + l + '</button>').join('');
  }
  function drawItems() {
    if (!M.map) return;
    M.layer.clearLayers();
    const z = M.map.getZoom();
    const b = M.map.getBounds().pad(0.3);
    const all = items();
    drawOutlines(z);
    if (S.mapShow.pass) drawPasses();
    const RC = rowColors();
    for (const it of all) {
      if (!S.mapShow[it.kind] && it.kind !== 'block') continue;
      if (it.kind === 'row') {
        const e = C.rowEnds(it);
        if (e) {
          const rc = RC.get(it.id);
          L.polyline([[e[0].lat, e[0].lon], [e[1].lat, e[1].lon]], rc ? { color: rc, weight: z >= 18 ? 7 : 5, opacity: .95 } : { color: P.rowColor ? '#9aa0a6' : '#f8e7ee', weight: 3, opacity: .85, dashArray: P.rowColor ? '4 6' : null }).addTo(M.layer).on('click', () => openItem(it.id));
          if (z >= 17) L.marker([e[0].lat, e[0].lon], { icon: L.divIcon({ className: '', html: '<div style="background:#5a1630;color:#fff;border-radius:6px;padding:1px 5px;font-size:12px;font-weight:700;white-space:nowrap;transform:translate(-50%,-130%)">R' + esc(it.num) + '</div>' }) }).addTo(M.layer).on('click', () => openItem(it.id));
        } else if (C.hasLoc(it)) L.circleMarker([it.lat, it.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#5a1630', fillOpacity: 1 }).addTo(M.layer).on('click', () => openItem(it.id));
        continue;
      }
      if (!C.hasLoc(it) || it.kind === 'block') continue;
      if (!b.contains([it.lat, it.lon])) continue;
      if (it.kind === 'vine' && z < 17) continue;
      if (it.kind === 'post' && z < 16 && !(it.broken || Number(it.score) === 1)) continue;
      const col = COLORS[tone(it)];
      let o;
      if (it.kind === 'tree') o = { radius: z >= 18 ? 9 : 6, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 };
      else if (it.kind === 'vine') o = { radius: z >= 19 ? 6 : 4, color: '#3b0d22', weight: 1, fillColor: col, fillOpacity: .95 };
      else if (it.kind === 'post') o = { radius: z >= 19 ? 6 : 4, color: '#111', weight: 2, fillColor: it.broken || Number(it.score) <= 2 ? COLORS.bad : '#d9d4c7', fillOpacity: 1 };
      else if (it.kind === 'pest') o = { radius: z >= 18 ? 10 : 7, color: '#000', weight: 2, fillColor: it.status === 'gone' ? '#9aa0a6' : '#ff7a00', fillOpacity: 1 };
      L.circleMarker([it.lat, it.lon], o).addTo(M.layer).on('click', () => openItem(it.id));
    }
  }
  function drawMe() {
    const f = fixNow();
    if (!M.map || !f) return;
    if (!M.me) {
      M.meAcc = L.circle([f.lat, f.lon], { radius: f.acc, color: '#1971c2', weight: 1, fillOpacity: .12 }).addTo(M.map);
      M.me = L.circleMarker([f.lat, f.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#1971c2', fillOpacity: 1 }).addTo(M.map);
    } else { M.me.setLatLng([f.lat, f.lon]); M.meAcc.setLatLng([f.lat, f.lon]).setRadius(f.acc); }
  }
  function pickKind(at) {
    sheet('What goes here?', '<div class="big">' + [['vine', 'Vine'], ['post', 'Post'], ['tree', 'Tree'], ['pest', 'Pest'], ['row', 'Row start or end'], ['note', 'Note']].map(([k, l], i) => '<button type="button" class="' + (i > 3 ? 'plain' : i > 1 ? 'alt' : '') + '" data-act="addAt" data-k="' + k + '">' + ICON[k] + l + '</button>').join('') + '</div>');
    S.pendingAt = at;
  }
  async function saveArea() {
    if (!navigator.onLine) return toast('You need signal to save map pictures.');
    if (!('caches' in window)) return toast('This browser can’t keep map pictures.');
    const b = M.map.getBounds(), z0 = Math.max(14, Math.min(M.map.getZoom(), 19));
    const tiles = [];
    const t2 = (lat, lon, z) => { const n = 2 ** z; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * n)]; };
    for (let z = z0; z <= 19 && tiles.length < 1500; z++) {
      const [x1, y1] = t2(b.getNorth(), b.getWest(), z), [x2, y2] = t2(b.getSouth(), b.getEast(), z);
      for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) tiles.push(TILE_SAT.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
    if (tiles.length > 1500) return toast('That area is too big. Zoom in closer and try again.');
    const cache = await caches.open('finca-tiles-v1');
    let done = 0, failed = 0;
    toast('Saving map pictures… 0 of ' + tiles.length, [], 60000);
    for (let i = 0; i < tiles.length; i += 6) {
      await Promise.all(tiles.slice(i, i + 6).map(async u => { try { if (!(await cache.match(u))) { const r = await fetch(u, { mode: 'no-cors' }); await cache.put(u, r); } done++; } catch (e) { failed++; } }));
      $('#toast span') && ($('#toast span').textContent = 'Saving map pictures… ' + (done + failed) + ' of ' + tiles.length);
    }
    toast(failed ? 'Saved ' + done + ' map pictures. ' + failed + ' failed; try again with better signal.' : 'This area’s satellite map now works without signal.');
  }

  // ---------- walk me there ----------
  const W = { id: null, heading: null, listening: false };
  function walkTo(id) {
    const it = byId(id);
    if (!it || !C.hasLoc(it)) return toast('This one has no location.');
    W.id = id;
    sheet('Walk to ' + esc(title(it)),
      '<div class="guide"><div class="garrow" id="wArrow">' + ICON.walk + '</div><div class="gdist" id="wDist">…</div><div class="gdir" id="wDir"></div></div>' +
      '<div class="row-btns"><button type="button" class="btn ghost" data-act="compass" id="wComp">' + (W.heading != null ? 'Compass on' : 'Turn on compass') + '</button><button type="button" class="btn" data-act="item" data-id="' + esc(id) + '">I’m here, open it</button></div>' +
      '<p class="soft" style="font-size:14px">With the compass on, the arrow points the way to go. Without it, the arrow follows the direction you are walking.</p>',
      { back: () => { W.id = null; openItem(id); } });
    W.id = id;
    drawGuide();
  }
  function drawGuide() {
    const it = byId(W.id), f = fixNow();
    const A = $('#wArrow'), D = $('#wDist'), R = $('#wDir');
    if (!it || !A) { W.id = null; return; }
    if (!f) { D.textContent = 'Finding you…'; R.textContent = 'Stand still in the open for a few seconds.'; return; }
    const d = C.dist(f.lat, f.lon, it.lat, it.lon), br = C.bearing(f.lat, f.lon, it.lat, it.lon);
    const course = G.course && Date.now() - G.course.at < 15000 ? G.course.deg : null;
    const head = W.heading != null ? W.heading : course;
    const rot = head != null ? br - head : br;
    A.style.transform = 'rotate(' + Math.round(rot) + 'deg)';
    A.classList.toggle('here', d <= 3);
    if (d <= 3) { D.textContent = 'You have arrived'; R.textContent = 'Within 3 m (GPS ±' + f.acc + ' m).'; return; }
    D.textContent = (d >= 1000 ? C.fmtNum(d / 1000, 2) + ' km' : C.fmtNum(d) + ' m');
    R.textContent = 'Head ' + C.compassWord(br) + (head == null ? '. Arrow shows north at the top; start walking or turn on the compass.' : '.') + (f.acc > d ? ' GPS is ±' + f.acc + ' m, so you are close.' : '');
  }
  function onOrient(e) {
    let h = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && typeof e.alpha === 'number') h = 360 - e.alpha;
    if (h == null) return;
    const so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    W.heading = (h + so + 360) % 360;
    if (W.id) drawGuide();
  }
  async function askCompass() {
    try {
      if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return toast('Compass not allowed. The arrow will follow your walking direction.');
      }
      if (!W.listening) { addEventListener('deviceorientationabsolute', onOrient); addEventListener('deviceorientation', onOrient); W.listening = true; }
      setTimeout(() => { const b = $('#wComp'); if (b) b.textContent = W.heading != null ? 'Compass on' : 'No compass found'; }, 1500);
    } catch (e) { toast('This device has no compass the app can use.'); }
  }

  // ---------- block outlines ----------
  const O = { blockId: null, pts: [] };
  function startOutline(id) { O.blockId = id; O.pts = []; outlineSheet(); }
  function outlineSheet() {
    const b = byId(O.blockId);
    if (!b) return closeSheet();
    const ha = C.areaHa(O.pts);
    let h = '<p class="sub">Walk to each corner of ' + esc(b.name) + ' in order around the edge and tap Add corner. Or tap the corners on the map.</p>';
    h += '<div class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div><b>' + O.pts.length + '</b><span>corners</span></div><div><b>' + (ha ? C.fmtNum(ha, 2) : '–') + '</b><span>hectares</span></div></div>';
    h += '<div class="big" style="grid-template-columns:minmax(0,1fr)"><button type="button" data-act="cornerHere">' + ICON.row + 'Add corner here</button></div>';
    h += '<div class="row-btns" style="margin-top:10px"><button type="button" class="btn ghost small" data-act="cornerMap">Tap corners on the map</button>' + (O.pts.length ? '<button type="button" class="btn ghost small" data-act="cornerUndo">Undo last corner</button>' : '') + (b.outline ? '<button type="button" class="btn danger small" data-act="outlineClear">Remove outline</button>' : '') + '</div>';
    h += '<div class="save"><button type="button" class="btn" data-act="outlineSave"' + (O.pts.length < 3 ? ' disabled' : '') + '>' + (O.pts.length < 3 ? 'Needs at least 3 corners' : 'Save outline · ' + C.fmtNum(ha, 2) + ' ha') + '</button></div>';
    sheet('Outline ' + esc(b.name), h, { back: () => openItem(b.id) });
  }
  function cornerHint() {
    const h = $('#maphint');
    const ha = C.areaHa(O.pts);
    h.innerHTML = '<span>Tap each corner. ' + O.pts.length + ' so far' + (ha ? ' · ' + C.fmtNum(ha, 2) + ' ha' : '') + '</span>' + (O.pts.length ? '<button type="button" data-act="cornerUndo">Undo</button>' : '') + '<button type="button" data-act="cornerDone">Done</button>';
    h.hidden = false;
  }
  async function saveOutline() {
    if (O.pts.length < 3) return;
    const b = Object.assign({}, byId(O.blockId));
    b.outline = JSON.stringify(O.pts.map(p => [Number(p[0].toFixed(7)), Number(p[1].toFixed(7))]));
    b.ha = Number(C.areaHa(O.pts).toFixed(3));
    if (!C.hasLoc(b)) { b.lat = O.pts.reduce((a, p) => a + p[0], 0) / O.pts.length; b.lon = O.pts.reduce((a, p) => a + p[1], 0) / O.pts.length; }
    const prev = byId(O.blockId);
    await Store.save(b);
    O.pts = []; O.blockId = null;
    closeSheet();
    toast(b.name + ' outlined: ' + C.fmtNum(b.ha, 2) + ' ha.', [['Undo', async () => { await Store.save(prev); render(); toast('Undone.'); }]]);
  }
  function drawOutlines(z) {
    for (const b of blocks()) {
      const o = C.parsePts(b.outline);
      if (o.length < 3) continue;
      L.polygon(o, { color: '#ffd8e6', weight: 2, fillColor: '#ffd8e6', fillOpacity: .08, interactive: false }).addTo(M.layer);
      if (z >= 15 && z <= 19) { let la = 0, lo = 0; o.forEach(p => { la += p[0]; lo += p[1]; }); L.marker([la / o.length, lo / o.length], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="blabel">' + esc(b.name) + '<br>' + C.fmtNum(C.areaHa(o), 2) + ' ha</div>' }) }).addTo(M.layer); }
    }
    if (S.placing === 'corner' && O.pts.length) {
      (O.pts.length > 2 ? L.polygon(O.pts, { color: '#f2a900', weight: 3, fillOpacity: .15, interactive: false }) : L.polyline(O.pts, { color: '#f2a900', weight: 3, interactive: false })).addTo(M.layer);
      O.pts.forEach(p => L.circleMarker(p, { radius: 6, color: '#000', weight: 2, fillColor: '#f2a900', fillOpacity: 1, interactive: false }).addTo(M.layer));
    }
  }

  // ---------- record a pass ----------
  const T = { on: false, kind: 'spray', blockId: '', width: 2, pts: [], start: 0, distM: 0, wake: null };
  const PASS_KINDS = [['spray', 'Pest control spray'], ['feed', 'Fertilizer'], ['mow', 'Mowing'], ['water', 'Irrigation'], ['prune', 'Pruning'], ['canopy', 'Canopy work'], ['note', 'Other']];
  function passForm() {
    const bl = blocks();
    let h = '<p class="sub">The app saves your path every 5 m while you drive or walk, then shows which rows you covered.</p>';
    h += field('Work', sel('pkind', PASS_KINDS, P.passKind || 'spray'));
    h += field('Block', sel('pblock', [['', 'Any block']].concat(bl.map(b => [b.id, b.name])), P.lastBlock || ''));
    h += field('Count a row as covered when it is within this many meters of your path', numIn('pwidth', P.passWidth || 2, '2', '0.5'));
    h += '<div class="card"><p>Keep the app open with the screen on. iPhone stops GPS for web apps when the screen locks or you switch apps; the path just pauses until you come back.</p></div>';
    h += '<div class="save"><button type="button" class="btn" data-act="passGo">Start recording</button></div>';
    sheet('Record a pass', h);
  }
  async function startPass() {
    const f = readForm($('#sheet'));
    Object.assign(T, { on: true, kind: f.pkind || 'spray', blockId: f.pblock || '', width: num(f.pwidth) || 2, pts: [], start: Date.now(), distM: 0 });
    P.passKind = T.kind; P.passWidth = T.width; savePrefs();
    savePassDraft();
    keepAwake();
    trackSheet();
    T.tick = setInterval(() => { if (T.on) drawTrackSheet(); else clearInterval(T.tick); }, 1000);
  }
  function trackFix(f) {
    if (f.acc > 25) return;
    const last = T.pts[T.pts.length - 1];
    if (last) { const d = C.dist(last[0], last[1], f.lat, f.lon); if (d < 5) return; T.distM += d; }
    T.pts.push([Number(f.lat.toFixed(7)), Number(f.lon.toFixed(7)), Math.round((f.at - T.start) / 1000)]);
    if (T.pts.length < 50 || T.pts.length % 5 === 0) savePassDraft();
    if (S.tab === 'map' && M.map) drawLive();
  }
  function passRows() {
    const rows = items('row').filter(r => !T.blockId || r.blockId === T.blockId);
    return C.rowsCovered(rows, T.pts, T.width);
  }
  function trackSheet() {
    sheet('Recording: ' + esc((PASS_KINDS.find(k => k[0] === T.kind) || [0, ''])[1]),
      '<div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><b id="tTime">0:00</b><span>time</span></div><div><b id="tDist">0 m</b><span>distance</span></div><div><b id="tRows">0</b><span>rows covered</span></div></div>' +
      '<p class="soft" id="tNote"></p>' +
      '<div class="big" style="grid-template-columns:minmax(0,1fr)"><button type="button" data-act="passStop">Finish and save</button></div>' +
      '<div class="row-btns" style="margin-top:10px"><button type="button" class="btn ghost small" data-act="closeSheet">Hide, keep recording</button><button type="button" class="btn danger small" data-act="passCancel">Throw away</button></div>');
    drawTrackSheet();
  }
  function drawTrackSheet() {
    const t = $('#tTime');
    if (!t) return;
    const s = Math.round((Date.now() - T.start) / 1000);
    t.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    $('#tDist').textContent = T.distM >= 1000 ? C.fmtNum(T.distM / 1000, 2) + ' km' : C.fmtNum(T.distM) + ' m';
    $('#tRows').textContent = passRows().length;
    const f = fixNow();
    $('#tNote').textContent = T.pts.length + ' points saved. ' + (f ? (f.acc > 25 ? 'GPS is weak (±' + f.acc + ' m), so points are paused.' : 'GPS ±' + f.acc + ' m.') : 'Waiting for GPS…');
  }
  async function stopPass() {
    const rows = passRows();
    const minutes = Math.max(1, Math.round((Date.now() - T.start) / 60000));
    T.on = false; releaseWake(); clearInterval(T.tick);
    const track = { track: JSON.stringify(T.pts.slice(0, 8000).map(p => [p[0], p[1]])), distM: T.distM, rowIds: rows.map(r => r.id).join('|'), minutes, start: T.start };
    savePassDraft(track);
    const target = T.blockId || (rows[0] && rows[0].blockId) || null;
    closeSheetQuiet();
    logForm(T.kind, target, { track });
  }
  function passSummary(tr) {
    const ids = String(tr.rowIds || '').split('|').filter(Boolean);
    const rows = ids.map(byId).filter(Boolean);
    const groups = {};
    rows.forEach(r => { (groups[blockName(r.blockId)] = groups[blockName(r.blockId)] || []).push(Number(r.num)); });
    const txt = Object.entries(groups).map(([bn, ns]) => bn + ' rows ' + rangeText(ns)).join('; ');
    return (tr.distM >= 1000 ? C.fmtNum(tr.distM / 1000, 2) + ' km' : C.fmtNum(tr.distM || 0) + ' m') + (tr.minutes ? ' in ' + tr.minutes + ' min' : '') + '. ' + (ids.length ? ids.length + ' rows covered: ' + esc(txt) + '.' : 'No mapped rows covered.');
  }
  function rangeText(ns) {
    ns = [...new Set(ns)].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < ns.length; i++) { let j = i; while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++; out.push(i === j ? String(ns[i]) : ns[i] + '–' + ns[j]); i = j; }
    return out.join(', ');
  }
  function savePassDraft(done) {
    try { localStorage.setItem('finca-pass', JSON.stringify(done ? { done } : { kind: T.kind, blockId: T.blockId, width: T.width, pts: T.pts, start: T.start, distM: T.distM })); } catch (e) { /* not kept */ }
  }
  function clearPassDraft() { try { localStorage.removeItem('finca-pass'); } catch (e) { /* ignore */ } }
  function resumePass() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem('finca-pass') || 'null'); } catch (e) { d = null; }
    if (!d) return;
    if (d.done) { toast('You have an unsaved pass.', [['Save it', () => logForm(P.passKind || 'spray', null, { track: d.done })], ['Throw away', () => clearPassDraft()]], 20000); return; }
    if (Date.now() - d.start > 12 * 3600000) { clearPassDraft(); return; }
    Object.assign(T, { on: true, kind: d.kind, blockId: d.blockId, width: d.width, pts: d.pts || [], start: d.start, distM: d.distM || 0 });
    T.tick = setInterval(() => { if (T.on) drawTrackSheet(); else clearInterval(T.tick); }, 1000);
    keepAwake();
    toast('Still recording your pass.', [['Open it', () => trackSheet()]], 10000);
  }
  async function keepAwake() { try { if (navigator.wakeLock) T.wake = await navigator.wakeLock.request('screen'); } catch (e) { T.wake = null; } }
  function releaseWake() { try { if (T.wake) T.wake.release(); } catch (e) { /* ignore */ } T.wake = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && T.on && !T.wake) keepAwake(); });
  const PASS_COLOR = { spray: '#ff7a00', feed: '#8f5b2e', mow: '#2b8a3e', water: '#1c7ed6', prune: '#ae3ec9', canopy: '#5c940d', note: '#495057' };
  function drawPasses() {
    const since = C.addDays(C.today(), -60);
    for (const l of Store.list('log')) {
      if (!l.track || (l.date < since && l.id !== S.focusPass)) continue;
      const pts = C.parsePts(l.track);
      if (pts.length < 2) continue;
      L.polyline(pts, { color: PASS_COLOR[l.kind] || '#495057', weight: l.id === S.focusPass ? 6 : 4, opacity: .8, dashArray: '8 6' }).addTo(M.layer).on('click', () => logForm(l.kind, l.itemId, { edit: l.id }));
    }
    if (T.on) drawLive();
  }
  function drawLive() {
    if (M.live) { M.live.remove(); M.live = null; }
    if (T.pts.length > 1) M.live = L.polyline(T.pts.map(p => [p[0], p[1]]), { color: '#f2a900', weight: 6, opacity: .95, interactive: false }).addTo(M.map);
  }

  // ---------- color rows ----------
  const COLOR_BY = {
    '': { label: 'Off' },
    health: { label: 'Vine health', fixed: [1, 5], fmt: v => C.fmtNum(v, 1) + ' of 5' },
    posts: { label: 'Post condition', fixed: [1, 5], fmt: v => C.fmtNum(v, 1) + ' of 5' },
    kg: { label: 'Harvest kg', fmt: v => C.fmtNum(v) + ' kg' },
    brix: { label: 'Brix', fmt: v => C.fmtNum(v, 1) + ' °Brix' },
    water: { label: 'Water', blue: true, fmt: v => C.fmtWater(v) }
  };
  function rowColors() {
    const out = new Map(), key = P.rowColor;
    const leg = $('#maplegend');
    if (!key || !COLOR_BY[key]) { if (leg) leg.hidden = true; return out; }
    const cfg = COLOR_BY[key];
    let met = C.rowMetrics(Store.raw(), C.seasonStart());
    let vals = [...met.entries()].filter(([, m]) => m[key] != null).map(([id, m]) => [id, m[key]]);
    let when = cfg.fixed ? '' : ' this season';
    if (!vals.length && !cfg.fixed) {
      const prev = C.addDays(C.seasonStart(), -365);
      met = C.rowMetrics(Store.raw(), prev, C.seasonStart());
      vals = [...met.entries()].filter(([, m]) => m[key] != null).map(([id, m]) => [id, m[key]]);
      when = ' last season (' + C.seasonLabel(prev) + ')';
    }
    let lo, hi;
    if (cfg.fixed) [lo, hi] = cfg.fixed; else { lo = Math.min(...vals.map(v => v[1])); hi = Math.max(...vals.map(v => v[1])); }
    for (const [id, v] of vals) { const t = hi > lo ? (v - lo) / (hi - lo) : 1; out.set(id, cfg.blue ? C.blueRamp(t) : C.ramp(t)); }
    if (leg) {
      const grad = cfg.blue ? 'linear-gradient(90deg,' + C.blueRamp(0) + ',' + C.blueRamp(1) + ')' : 'linear-gradient(90deg,' + C.ramp(0) + ',' + C.ramp(.5) + ',' + C.ramp(1) + ')';
      leg.innerHTML = vals.length ? '<b>' + esc(cfg.label + when) + '</b><div class="lbar" style="background:' + grad + '"></div><div class="lends"><span>' + esc(cfg.fmt(lo)) + '</span><span>' + esc(cfg.fmt(hi)) + '</span></div>' : '<b>' + esc(cfg.label) + '</b><div>No rows have this recorded yet.</div>';
      leg.hidden = false;
    }
    return out;
  }
  function colorMenu() {
    sheet('Color rows by', '<ul class="list">' + Object.entries(COLOR_BY).map(([k, c]) => '<li><button type="button" data-act="colorBy" data-k="' + k + '"><span class="grow"><span class="t">' + esc(c.label) + '</span><span class="s">' + ({ '': 'Rows drawn plain', health: 'Average score of the scored vines in each row', posts: 'Average post score; broken posts count as 1', kg: 'Kilos logged on each row this season', brix: 'Average Brix logged on each row this season', water: 'Water logged on each row this season' }[k]) + '</span></span>' + ((P.rowColor || '') === k ? '<span class="r">✓</span>' : '') + '</button></li>').join('') + '</ul>');
  }

  // ---------- actions ----------
  const A = {
    closeSheet: () => closeSheet(),
    walk: el => walkTo(el.dataset.id),
    compass: () => askCompass(),
    outline: el => startOutline(el.dataset.id),
    cornerHere: () => { const f = fixNow(); if (!f) return toast('No GPS position yet.'); O.pts.push([f.lat, f.lon]); outlineSheet(); },
    cornerUndo: () => { O.pts.pop(); if (S.placing === 'corner') { cornerHint(); drawItems(); } else outlineSheet(); },
    cornerMap: () => { closeSheetQuiet(); S.tab = 'map'; render(); S.placing = 'corner'; const bk = byId(O.blockId); setTimeout(() => { const o = C.parsePts(bk && bk.outline); if (O.pts.length) M.map.fitBounds(O.pts, { maxZoom: 19, padding: [40, 40] }); else if (bk && C.hasLoc(bk)) M.map.setView([bk.lat, bk.lon], 18); else if (o.length) M.map.fitBounds(o); }, 80); cornerHint(); },
    outlineSave: () => saveOutline(),
    outlineClear: () => confirmBox('Remove this block\'s outline?', 'Remove', async () => { const bk = Object.assign({}, byId(O.blockId)); delete bk.outline; bk.ha = null; await Store.save(bk); O.blockId = null; O.pts = []; closeSheet(); toast('Outline removed.'); }, () => outlineSheet()),
    passStart: () => T.on ? trackSheet() : passForm(),
    passGo: () => startPass(),
    passStop: () => stopPass(),
    passCancel: () => confirmBox('Throw away this pass? The path recorded so far is lost.', 'Throw away', () => { T.on = false; releaseWake(); clearPassDraft(); closeSheet(); toast('Pass thrown away.'); }, () => trackSheet()),
    showPass: el => { const l = Store.get(el.dataset.id); const pts = C.parsePts(l && l.track); if (!pts.length) return; closeSheetQuiet(); S.tab = 'map'; S.mapShow.pass = true; S.focusPass = l.id; render(); setTimeout(() => M.map.fitBounds(pts, { padding: [30, 30], maxZoom: 19 }), 80); },
    colorMenu: () => colorMenu(),
    colorBy: async el => { P.rowColor = el.dataset.k || ''; savePrefs(); closeSheetQuiet(); mapBar(); drawItems(); },
    sheetBack: () => { const b = S.sheetBack; if (b) b(); else closeSheet(); },
    pick: el => { const p = el.parentElement; $$('button', p).forEach(b => b.classList.toggle('on', b === el)); p.dataset.v = el.dataset.v; },
    chip: el => {
      const p = el.parentElement;
      if (p.dataset.multi) { el.classList.toggle('on'); p.dataset.v = $$('button.on', p).map(b => b.dataset.v).join('|'); }
      else { const was = el.classList.contains('on'); $$('button', p).forEach(b => b.classList.remove('on')); if (!was || p.dataset.name === 'broken' || p.dataset.name === 'organic') el.classList.add('on'); p.dataset.v = el.classList.contains('on') ? el.dataset.v : ''; }
    },
    step: el => { const inp = $('input', el.parentElement); inp.value = Math.max(0, (Number(inp.value) || 0) + Number(el.dataset.d)); inp.dispatchEvent(new Event('change', { bubbles: true })); },
    add: el => { closeSheetQuiet(); beginAdd(el.dataset.k); },
    addAt: el => { const at = S.pendingAt; closeSheetQuiet(); beginAdd(el.dataset.k, at); },
    addNoLoc: el => { closeSheetQuiet(); const k = el.dataset.k; if (k === 'note') logForm('note', null, {}); else if (k === 'row') { itemForm('row', {}); } else itemForm(k, {}); },
    pickOnMap: el => { closeSheetQuiet(); S.tab = 'map'; render(); S.placing = el.dataset.k; mapHint(); },
    newRow: () => { const at = S.pendingAt; closeSheetQuiet(); itemForm('row', { at }); },
    endRow: async el => { const r = Object.assign({}, byId(el.dataset.id)), at = S.pendingAt; r.lat2 = at.lat; r.lon2 = at.lon; await Store.save(r); closeSheet(); toast('Row ' + r.num + ' is ' + C.fmtNum(C.rowLength(r)) + ' m long.', [['Number its vines', () => fillForm(r.id, 'vine')]]); },
    saveItem: () => saveItem(),
    item: el => openItem(el.dataset.id),
    edit: el => { const it = byId(el.dataset.id); itemForm(it.kind, { edit: it.id, back: () => openItem(it.id) }); },
    log: el => logForm(el.dataset.k, el.dataset.id),
    editLog: el => { const l = Store.get(el.dataset.id); if (l) logForm(l.kind, l.itemId, { edit: l.id }); },
    saveLog: () => saveLog(),
    delLog: el => { const l = Store.get(el.dataset.id); confirmBox('Delete this ' + (C.LOG[l.kind] || 'entry').toLowerCase() + ' from ' + C.niceDate(l.date) + '?', 'Delete', async () => { await Store.remove(l.id); closeSheet(); if (l.itemId && byId(l.itemId)) openItem(l.itemId); toast('Entry deleted.'); }, () => logForm(l.kind, l.itemId, { edit: l.id })); },
    photo: () => pickPhoto(),
    pestAt: el => { const it = byId(el.dataset.id); closeSheetQuiet(); itemForm('pest', { at: C.hasLoc(it) ? { lat: it.lat, lon: it.lon, acc: it.acc } : fixNow() }); },
    broken: async el => { const it = Object.assign({}, byId(el.dataset.id)); const was = it.broken; it.broken = !was; if (it.broken) it.score = 1; else if (Number(it.score) === 1) it.score = null; await Store.save([it, { id: C.uid(), t: 'log', kind: 'check', itemId: it.id, date: C.today(), broken: it.broken, score: it.score || null, notes: it.broken ? 'Marked broken' : 'Marked fixed' }]); openItem(it.id); toast(title(it) + (it.broken ? ' marked broken.' : ' marked fixed.')); },
    pestGone: async el => { const it = Object.assign({}, byId(el.dataset.id)); it.status = it.status === 'gone' ? 'active' : 'gone'; await Store.save(it); openItem(it.id); },
    moveHere: async el => { const f = fixNow(); if (!f) return toast('No GPS position yet.'); const it = Object.assign({}, byId(el.dataset.id)); it.lat = f.lat; it.lon = f.lon; it.acc = f.acc; await Store.save(it); openItem(it.id); toast('Moved to where you stand.'); },
    rowStart: async el => { const f = fixNow(); if (!f) return toast('No GPS position yet.'); const r = Object.assign({}, byId(el.dataset.id)); r.lat = f.lat; r.lon = f.lon; await Store.save(r); openItem(r.id); toast('Row start set.'); },
    rowEnd: async el => { const f = fixNow(); if (!f) return toast('No GPS position yet.'); const r = Object.assign({}, byId(el.dataset.id)); if (!C.hasLoc(r)) return toast('Set the row start first.'); r.lat2 = f.lat; r.lon2 = f.lon; await Store.save(r); if (sheetOpen()) openItem(r.id); else render(); toast('Row end set. Row ' + r.num + ' is ' + C.fmtNum(C.rowLength(r)) + ' m long.'); },
    del: el => {
      const it = byId(el.dataset.id);
      let kids = [];
      if (it.kind === 'row') kids = items().filter(i => i.rowId === it.id);
      if (it.kind === 'block') kids = items().filter(i => i.blockId === it.id);
      const kidLogs = Store.list('log').filter(l => l.itemId === it.id || kids.some(k => k.id === l.itemId));
      confirmBox('Delete ' + title(it) + (kids.length ? ' and the ' + kids.length + ' things inside it' : '') + (kidLogs.length ? ', with ' + kidLogs.length + ' logged entries' : '') + '?', 'Delete', async () => {
        const ids = [it.id].concat(kids.map(k => k.id), kidLogs.map(l => l.id));
        const before = ids.map(id => Store.mem.get(id));
        await Store.remove(ids);
        if (S.row === it.id) S.row = null; if (S.block === it.id) S.block = null;
        closeSheet();
        toast(title(it) + ' deleted.', [['Undo', async () => { await Store.save(before); render(); toast('Undone.'); }]]);
      }, () => openItem(it.id));
    },
    showOnMap: el => { const it = byId(el.dataset.id); closeSheetQuiet(); S.tab = 'map'; render(); setTimeout(() => { M.map.setView([it.lat, it.lon], 19); }, 60); },
    openRow: el => { closeSheetQuiet(); const r = byId(el.dataset.id); S.tab = 'lists'; S.block = r.blockId; S.row = r.id; render(); scrollTo(0, 0); },
    openBlock: el => { closeSheetQuiet(); S.tab = 'lists'; S.block = el.dataset.id; S.row = null; render(); scrollTo(0, 0); },
    up: () => { if (S.row) S.row = null; else S.block = null; render(); scrollTo(0, 0); },
    seg: el => { S.list = el.dataset.k; S.q = ''; render(); },
    newBlock: () => itemForm('block', {}),
    fill: el => fillForm(el.dataset.id, el.dataset.k),
    doFill: () => doFill(),
    plan: el => planForm(el.dataset.id),
    newPlan: () => planForm(null),
    savePlan: () => savePlan(),
    planDone: el => { const p = Store.get(el.dataset.id); closeSheetQuiet(); logForm(p.kind, p.itemId, { planId: p.id, back: () => planForm(p.id) }); },
    delPlan: el => confirmBox('Remove this from the plan?', 'Remove', async () => { await Store.remove(el.dataset.id); closeSheet(); }, () => planForm(el.dataset.id)),
    sample: async () => {
      const f = fixNow();
      await Store.save(C.sample());
      M.fitted = false; P.view = null; savePrefs();
      render();
      toast('Sample farm added. Everything in it is marked Sample.' + (f ? '' : ''), [['See it on the map', () => { S.tab = 'map'; render(); }]]);
    },
    removeSample: () => confirmBox('Remove everything marked Sample? Your own records stay.', 'Remove sample', async () => {
      const ids = Store.list().filter(r => r.sample).map(r => r.id);
      await Store.remove(ids); S.row = null; S.block = null; P.view = null; M.fitted = false; savePrefs(); closeSheet(); toast('Sample farm removed.');
    }),
    shareBackup: async () => { const name = 'finca-backup-' + C.today() + '.json'; const r = await shareFile(backupBlob(), name, 'application/json'); if (r === 'cancel') return; if (!r) download(backupBlob(), name); markBackup(); },
    saveBackup: () => { download(backupBlob(), 'finca-backup-' + C.today() + '.json'); markBackup(); },
    importBackup: () => doImport(),
    csv: async el => { const k = el.dataset.k; const blob = new Blob(['\ufeff' + csvFor(k)], { type: 'text/csv' }); const name = 'finca-' + (k === 'items' ? 'trees-vines-posts' : 'work-log') + '-' + C.today() + '.csv'; const r = await shareFile(blob, name, 'text/csv'); if (!r) download(blob, name); },
    mapShow: el => { S.mapShow[el.dataset.k] = !S.mapShow[el.dataset.k]; mapBar(); drawItems(); },
    mapAdd: () => { S.placing = 'pick'; mapHint(); },
    mapLocate: () => { const f = fixNow(); if (!f) return toast(G.err === 'denied' ? 'Location is off for this app.' : 'Still finding you…'); M.map.setView([f.lat, f.lon], Math.max(M.map.getZoom(), 18)); drawMe(); },
    mapLayer: () => { M.useSat = !M.useSat; P.street = !M.useSat; savePrefs(); if (M.useSat) { M.map.removeLayer(M.street); M.sat.addTo(M.map); } else { M.map.removeLayer(M.sat); M.street.addTo(M.map); } $('#layerBtn').textContent = M.useSat ? 'Map' : 'Photo'; },
    mapSave: () => saveArea(),
    cancelPlace: () => { if (S.placing === 'corner') { S.placing = null; $('#maphint').hidden = true; drawItems(); return outlineSheet(); } S.placing = null; $('#maphint').hidden = true; },
    cornerDone: () => { S.placing = null; $('#maphint').hidden = true; outlineSheet(); },
    reload: () => location.reload(),
    hideBanner: () => banner('')
  };
  function closeSheetQuiet() { W.id = null; $('#sheetwrap').hidden = true; S.sheetBack = null; }
  function mapHint() { const h = $('#maphint'); h.innerHTML = '<span>Tap the map where it goes.</span><button type="button" data-act="cancelPlace">Cancel</button>'; h.hidden = false; }

  document.addEventListener('click', e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { closeSheetQuiet(); S.tab = tab.dataset.tab; if (S.tab === 'lists' && tab.classList.contains('on')) { S.row = null; S.block = null; } render(); scrollTo(0, 0); return; }
    const el = e.target.closest('[data-act]');
    if (!el || !A[el.dataset.act]) return;
    e.preventDefault();
    Promise.resolve(A[el.dataset.act](el, e)).catch(err => { console.error(err); toast('Something went wrong: ' + (err && err.message || err)); });
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'q') { S.q = e.target.value; $('#listBody').innerHTML = listBody(); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.name === 'blockId') { const nb = $('input[name=newBlock]', $('#sheet')); if (nb) nb.hidden = t.value !== '__new'; if (S.form && (S.form.kind === 'tree' || S.form.kind === 'row')) { const n = $('input[name=num]', $('#sheet')); if (n && !S.form.edit) n.value = C.nextNum(items(), S.form.kind, { key: 'blockId', id: t.value }); } }
    if (t.name === 'rowId' && S.form && !S.form.edit) { const n = $('input[name=num]', $('#sheet')); if (n) n.value = C.nextNum(items(), S.form.kind, { key: 'rowId', id: t.value }); const r = byId(t.value), vv = $('input[name=variety]', $('#sheet')); if (r && vv && r.variety) vv.value = r.variety; }
    if (S.form) S.form.clashOk = false;
  });

  // ---------- start ----------
  async function start() {
    const ok = await Store.open();
    if (PREVIEW) banner('Preview on claude.ai: GPS, working without signal and keeping records only work once the app is installed at its own web address.');
    else if (!ok) banner('This browser is not keeping your records. Add the app to your Home Screen, or check that private browsing is off.');
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }
    status();
    render();
    startGPS();
    resumePass();
    if (!PREVIEW && 'serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').then(reg => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (nw) nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('A new version of Finca Tracker is ready.', [['Reload', () => location.reload()]], 15000); });
        });
      }).catch(() => { /* offline support unavailable */ });
    }
  }
  window.FincaApp = { A, S, render, start, G, beginAdd, M, T, O, W, P };
  if (!window.FINCA_NO_AUTOSTART) start();
})();
