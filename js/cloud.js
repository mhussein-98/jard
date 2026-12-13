/* الاتصال بـ Supabase من غير مكتبات: تسجيل الدخول بكود الإيميل، REST، وطابور المزامنة (offline-first).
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

  async function raw(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
    const h = { apikey: key, 'Content-Type': 'application/json', ...headers };
    if (auth && ses?.access_token) h.Authorization = 'Bearer ' + ses.access_token;
    let r;
    try { r = await fetch(url + path, { method, headers: h, body: body == null ? undefined : JSON.stringify(body), cache: 'no-store' }); }
    catch (e) { throw new NetErr(); }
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

  /* ---------- auth: 6-digit code by email ---------- */
  const auth = {
    sendCode: (email, name) => raw('/auth/v1/otp', { method: 'POST', auth: false, body: { email, create_user: true, data: name ? { name } : {} } }),
    async verify(email, token) {
      setSes(await raw('/auth/v1/verify', { method: 'POST', auth: false, body: { type: 'email', email, token } }));
      return loadProfile();
    },
    async signOut() {
      try { if (ses) await raw('/auth/v1/logout', { method: 'POST' }); } catch (e) { }
      ses = null; prof = null; del('jard:auth'); del('jard:prof');
    }
  };
  async function loadProfile() {
    const rows = await api('/rest/v1/profiles?select=id,email,name,role&id=eq.' + ses.user.id);
    prof = rows?.[0] || { id: ses.user.id, email: ses.user.email, name: '', role: 'pending' };
    put('jard:prof', prof); return prof;
  }

  /* ---------- REST ---------- */
  const enc = encodeURIComponent;
  const rest = {
    sel: (table, q) => api('/rest/v1/' + table + (q ? '?' + q : '')),
    upsert: (table, rows, conflict, ignore) => api('/rest/v1/' + table + '?on_conflict=' + enc(conflict), { method: 'POST', body: rows, headers: { Prefer: (ignore ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates') + ',return=minimal' } }),
    patch: (table, q, body) => api('/rest/v1/' + table + '?' + q, { method: 'PATCH', body, headers: { Prefer: 'return=minimal' } }),
    rpc: (fn, args) => api('/rest/v1/rpc/' + fn, { method: 'POST', body: args })
  };

  /* ---------- outbox: ops waiting to be uploaded ----------
     op = {key, table, mode:'upsert'|'insert'|'patch'|'rpc', row, conflict, q, n}
     same key => the newer op replaces the older one. Upload order by table so parents go first. */
  const ORDER = ['catalog', 'sheets', 'sheet_items', 'entries', 'notes', 'history', 'profiles'];
  let Q = get('jard:q', []);
  let seq = get('jard:qs', 0);
  const saveQ = () => { put('jard:q', Q); put('jard:qs', seq); emit('queue', Q); };
  function enqueue(op) {
    op.n = ++seq;
    const i = Q.findIndex(o => o.key === op.key);
    if (i >= 0) Q.splice(i, 1);
    Q.push(op); saveQ();
  }
  const pending = () => Q.length;
  const pendingEntries = () => Q.filter(o => o.table === 'entries').length;
  const pendingKeys = table => new Set(Q.filter(o => o.table === table).map(o => o.key));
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
    if (!on || !ses || !Q.length) return { sent: 0, bad: 0 };
    let sent = 0, bad = 0;
    const done = ops => { const ns = new Set(ops.map(o => o.n)); Q = Q.filter(o => !ns.has(o.n)); saveQ(); };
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
    auth, loadProfile, api, rest,
    enqueue, flush, pending, pendingEntries, pendingKeys,
    clearQueue() { Q = []; saveQ(); }
  };
})();
