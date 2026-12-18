/* Finca Tracker: saves records on this device (IndexedDB), with a memory copy for fast lookups. */
(function (g) {
  'use strict';
  const S = { mem: new Map(), persistent: false, db: null };

  S.open = async function () {
    try {
      if (!g.indexedDB) throw new Error('no indexedDB');
      S.db = await new Promise((res, rej) => {
        const r = g.indexedDB.open('finca-tracker', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('recs', { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error('blocked'));
      });
      const all = await S._tx('readonly', s => s.getAll());
      for (const rec of all || []) S.mem.set(rec.id, rec);
      S.persistent = true;
    } catch (e) {
      S.persistent = false;
    }
    return S.persistent;
  };

  S._tx = (mode, fn) => new Promise((res, rej) => {
    const t = S.db.transaction('recs', mode);
    const st = t.objectStore('recs');
    let out;
    const q = fn(st);
    if (q && typeof q === 'object' && 'onsuccess' in q) q.onsuccess = () => { out = q.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('aborted'));
  });

  // keepTime: true when copying records from a backup, so their own times are kept.
  S.save = async function (recs, keepTime) {
    recs = [].concat(recs);
    const now = Date.now();
    for (const r of recs) {
      if (!keepTime) r.updatedAt = Math.max(now, (r.updatedAt || 0) + 1);
      if (!r.createdAt) r.createdAt = now;
      S.mem.set(r.id, r);
    }
    if (S.persistent) await S._tx('readwrite', st => { for (const r of recs) st.put(r); });
    return recs;
  };

  // Deleting leaves a small marker so the delete also reaches the other device.
  S.remove = function (ids) {
    const recs = [];
    for (const id of [].concat(ids)) {
      const r = S.mem.get(id);
      if (r) recs.push({ id: r.id, t: r.t, kind: r.kind, deleted: true, createdAt: r.createdAt, updatedAt: r.updatedAt });
    }
    return S.save(recs);
  };

  S.get = id => { const r = S.mem.get(id); return r && !r.deleted ? r : null; };
  S.list = t => { const out = []; for (const r of S.mem.values()) if (!r.deleted && (!t || r.t === t)) out.push(r); return out; };
  S.raw = () => [...S.mem.values()];

  g.Store = S;
})(typeof globalThis !== 'undefined' ? globalThis : this);
