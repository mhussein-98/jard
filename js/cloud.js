/* الاتصال بـ Supabase من غير مكتبات: الدخول بجوجل أو بإيميل وباسورد، REST، وطابور المزامنة (offline-first).
   كل حاجة بتتحفظ على الموبايل الأول، والطابور بيترفع لما النت يكون موجود. */
window.Cloud = (() => {
  const C = window.JARD_CONFIG || {};
  const url = String(C.supabaseUrl || '').replace(/\/+$/, '');
  const key = String(C.supabaseKey || '');
  const on = !!(url && key);
  const LS = (() => { try { localStorage.getItem('x'); return localStorage; } catch (e) { return null; } })();
  const get = (k, d) => { try { const v = LS?.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const put = (k, v) => { try { LS?.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const del = k => { try { LS?.removeItem(k); } catch (e) { } };

  class NetErr extends Error { constructor() { super('offline'); this.net = true; } }
  class ApiErr extends Error {
    constructor(status, body) { super(body?.message || body?.msg || body?.error_description || ('HTTP ' + status)); this.status = status; this.body = body; this.code = body?.code || body?.error_code; }
  }

  let ses = get('jard:auth', null);   // {access_token, refresh_token, expires_at, user:{id,email}}
  let prof = get('jard:prof', null);  // {id, email, name, role}
  const listeners = { signout: [], queue: [] };
  const emit = (n, x) => listeners[n].forEach(f => { try { f(x); } catch (e) { } });

  async function raw(path, { method = 'GET', body, headers = {}, auth = true, blob = false } = {}) {
    const bin = typeof Blob !== 'undefined' && body instanceof Blob;
    const h = { apikey: key, 'Content-Type': bin ? (body.type || 'application/octet-stream') : 'application/json', ...headers };
    if (auth && ses?.access_token) h.Authorization = 'Bearer ' + ses.access_token;
    let r;
    try { r = await fetch(url + path, { method, headers: h, body: body == null ? undefined : bin ? body : JSON.stringify(body), cache: 'no-store' }); }
    catch (e) { throw new NetErr(); }
    if (blob && r.ok) return r.blob();
    const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { }
    if (!r.ok) throw new ApiErr(r.status, j);
    return j;
  }
  function setSes(j) {
    ses = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || (Math.floor(Date.now() / 1000) + (+j.expires_in || 3600)), user: { id: j.user.id, email: j.user.email } };
    put('jard:auth', ses);
  }
  let refreshing = null;
  function refresh() {
    if (!refreshing) refreshing = (async () => {
      if (!ses?.refresh_token) throw new ApiErr(401, { message: 'no session' });
      try { setSes(await raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: ses.refresh_token }, auth: false })); }
      catch (e) { if (!e.net && e.status >= 400 && e.status < 500) { ses = null; del('jard:auth'); emit('signout', 'expired'); } throw e; }
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function api(path, opts = {}) {
    if (!on) throw new ApiErr(0, { message: 'not configured' });
    if (ses && ses.expires_at - 60 < Date.now() / 1000) await refresh();
    try { return await raw(path, opts); }
    catch (e) { if (e.status === 401 && ses) { await refresh(); return raw(path, opts); } throw e; }
  }

  /* ---------- auth: Google, or email + password (accounts made by the admin in Supabase) ---------- */
  const auth = {
    // full-page redirect (not a popup) so it works inside the app added to the home screen
    google(back) { location.href = url + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(back); },
    // coming back from Google: the session is in the address (#access_token=…)
    async fromRedirect() {
      const h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
      let err = h.get('error_description') || q.get('error_description');
      if (err) try { err = decodeURIComponent(err.replace(/\+/g, ' ')); } catch (e) { }
      const at = h.get('access_token');
      if (!at && !err) return null;
      history.replaceState(null, '', location.pathname);
      if (err) throw new ApiErr(400, { message: err });
      const user = await raw('/auth/v1/user', { headers: { Authorization: 'Bearer ' + at }, auth: false });
      setSes({ access_token: at, refresh_token: h.get('refresh_token'), expires_at: +h.get('expires_at') || 0, expires_in: +h.get('expires_in') || 3600, user });
      return loadProfile();
    },
    async password(email, password) {
      setSes(await raw('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password } }));
      return loadProfile();
    },
    async signOut() {
      try { if (ses) await raw('/auth/v1/logout', { method: 'POST' }); } catch (e) { }
      ses = null; prof = null; del('jard:auth'); del('jard:prof');
    }
  };
  // role comes from the allowed-emails list; null there = not allowed ('pending' here)
  async function loadProfile() {
    const w = await api('/rest/v1/rpc/whoami', { method: 'POST', body: {} });
    prof = { id: ses.user.id, email: w?.email || ses.user.email, name: w?.name || '', role: w?.role || 'pending', rejected: !!w?.rejected };
    put('jard:prof', prof); return prof;
  }
  /* ---------- REST ---------- */
  const enc = encodeURIComponent;
  const rest = {
    sel: (table, q) => api('/rest/v1/' + table + (q ? '?' + q : '')),
    upsert: (table, rows, conflict, ignore) => api('/rest/v1/' + table + '?on_conflict=' + enc(conflict), { method: 'POST', body: rows, headers: { Prefer: (ignore ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates') + ',return=minimal' } }),
    patch: (table, q, body) => api('/rest/v1/' + table + '?' + q, { method: 'PATCH', body, headers: { Prefer: 'return=minimal' } }),
    del: (table, q) => api('/rest/v1/' + table + '?' + q, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }),
    rpc: (fn, args) => api('/rest/v1/rpc/' + fn, { method: 'POST', body: args })
  };

  /* ---------- files (Supabase Storage, private bucket): upload once, never replaced; read with the session ---------- */
  const storage = {
    async up(bucket, path, blob) {
      try { await api('/storage/v1/object/' + bucket + '/' + path, { method: 'POST', body: blob, headers: { 'x-upsert': 'false' } }); return true; }
      catch (e) { const m = String(e.body?.statusCode || '') + ' ' + String(e.body?.error || '') + ' ' + String(e.body?.message || ''); if (/409|Duplicate|already exists/i.test(m)) return true; throw e; }
    },
    get: (bucket, path) => api('/storage/v1/object/authenticated/' + bucket + '/' + path, { blob: true }),
    rm: (bucket, paths) => api('/storage/v1/object/' + bucket, { method: 'DELETE', body: { prefixes: paths } })
  };

  /* ---------- outbox: ops waiting to be uploaded ----------
     op = {key, table, mode:'upsert'|'insert'|'patch'|'rpc', row, conflict, q, n}
     same key => the newer op replaces the older one. Upload order by table so parents go first. */
  const ORDER = ['catalog', 'sheets', 'assign', 'sheet_items', 'entries', 'notes', 'signs', 'photos', 'history', 'profiles'];
  let Q = get('jard:q', []);
  let seq = get('jard:qs', 0);
  let qOk = true;
  const saveQ = () => { qOk = put('jard:q', Q) && put('jard:qs', seq); emit('queue', Q); };
  // the app may be open twice on one device: start from what's saved, so one window never drops what the other is waiting to send
  const loadQ = () => { if (qOk && LS) { Q = get('jard:q', []); seq = Math.max(seq, get('jard:qs', 0)); } };
  function enqueue(op) {
    loadQ(); op.n = ++seq;
    const i = Q.findIndex(o => o.key === op.key);
    if (i >= 0) Q.splice(i, 1);
    Q.push(op); saveQ();
  }
  const pending = () => Q.length;
  const pendingEntries = () => Q.filter(o => o.table === 'entries').length;
  const pendingKeys = table => (loadQ(), new Set(Q.filter(o => o.table === table).map(o => o.key)));
  let flushing = null;
  function flush() {
    if (!flushing) flushing = doFlush().finally(() => { flushing = null; });
    return flushing;
  }
  const isRetry = e => e.net || e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500;
  async function sendOne(op) {
    if (op.mode === 'patch') return rest.patch(op.table, op.q, op.row);
    if (op.mode === 'rpc') return rest.rpc(op.fn, op.row);
    return rest.upsert(op.table, [op.row], op.conflict || 'id', op.mode === 'insert');
  }
  async function doFlush() {
    loadQ(); if (!on || !ses || !Q.length) return { sent: 0, bad: 0 };
    let sent = 0, bad = 0;
    const done = ops => { const ns = new Set(ops.map(o => o.n)); loadQ(); Q = Q.filter(o => !ns.has(o.n)); saveQ(); };
    const fail = (op, e) => { const b = get('jard:qbad', []); b.push({ op, err: String(e.message || e), at: new Date().toISOString() }); put('jard:qbad', b.slice(-200)); bad++; };
    for (const table of ORDER) {
      const ops = Q.filter(o => o.table === table);
      if (!ops.length) continue;
      // batch the plain upserts, one request per conflict target
      const groups = new Map();
      for (const o of ops) if (o.mode === 'upsert' || o.mode === 'insert') { const g = o.mode + '|' + (o.conflict || 'id'); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(o); }
      for (const [g, list] of groups) {
        const [mode, conflict] = g.split('|');
        for (let i = 0; i < list.length; i += 200) {
          const chunk = list.slice(i, i + 200);
          try { await rest.upsert(table, chunk.map(o => o.row), conflict, mode === 'insert'); done(chunk); sent += chunk.length; }
          catch (e) {
            if (isRetry(e)) throw e;
            // one bad row breaks the whole batch: send one by one to find it
            for (const o of chunk) {
              try { await sendOne(o); sent++; } catch (e2) { if (isRetry(e2)) throw e2; fail(o, e2); }
              done([o]);
            }
          }
        }
      }
      for (const o of ops.filter(o => o.mode === 'patch' || o.mode === 'rpc')) {
        try { await sendOne(o); sent++; } catch (e) { if (isRetry(e)) throw e; fail(o, e); }
        done([o]);
      }
    }
    return { sent, bad };
  }

  return {
    on, url, get, put, del, NetErr, ApiErr,
    get session() { return ses; }, get profile() { return prof; },
    uid: () => ses?.user?.id || prof?.id || null,
    signedIn: () => !!ses,
    on_: (n, f) => listeners[n].push(f),
    auth, loadProfile, api, rest, storage,
    enqueue, flush, pending, pendingEntries, pendingKeys,
    clearQueue() { Q = []; saveQ(); }
  };
})();
