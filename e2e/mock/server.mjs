// Lokaler Ersatz für Supabase (Auth + PostgREST-Teilmenge) und OnlyMonsters (nur Notizen) für Klick-Tests
// ohne echte Zugangsdaten: `npm run e2e:mock` baut die App gegen diesen Server und klickt alles durch.
// Daten sind erfunden (Testdaten), relativ zu „jetzt“. Keine RLS: Rechte prüft hier nur die App selbst.
import http from 'node:http';
import crypto from 'node:crypto';
import { seed, USERS } from './seed.mjs';

const PORT = Number(process.env.MOCK_PORT || 54329);
const db = seed();
const outbox = [];
// Tabellen, deren Lesezugriffe gerade scheitern sollen (Test der Fehlerseite): /__mock/fail?table=…, ohne table wieder aus.
let failTable = null;
// Lesezugriffe je Tabelle (/__mock/reads?table=…): So wartet ein Test auf Arbeit im Hintergrund statt auf die Uhr.
const reads = {};
// Telegram: gesendete und geänderte Nachrichten (/__mock/telegram) und die angemeldete Webhook-Adresse.
let telegram = { url: '', calls: [] };
// Spalten mit Standardwert in der Datenbank, auf die sich die App verlässt.
const DEFAULTS = { bt_telegram_chats: () => ({ kinds: ['waiting', 'purchase'] }), bt_telegram_alerts: () => ({ status: 'queued' }) };
// Eindeutige Spalten laut supabase/migrations, damit doppelte Einträge auch hier scheitern.
const UNIQUE = {
  bt_mm_plan: ['creator_slug', 'day', 'slot'], bt_mm_week: ['creator_slug', 'week_start'], bt_shift_reports: ['day', 'shift', 'creator_slug', 'created_by'],
  bt_checklist_marks: ['day', 'owner', 'item_id', 'section', 'subject'], bt_team_members: ['email'],
};
const MAX_ROWS = 1000;
const INITIAL_USERS = USERS.map(u => ({ ...u }));

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (user) => {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600, session_id: `s-${user.id}` })}.mock`;
};
const userFromToken = (auth) => {
  const token = (auth || '').replace(/^Bearer /i, '');
  const part = token.split('.')[1];
  if (!part) return null;
  try { const c = JSON.parse(Buffer.from(part, 'base64url').toString()); return USERS.find(u => u.id === c.sub) || null; } catch { return null; }
};
const authUser = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' });
const session = (u) => ({ access_token: jwt(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `r-${u.id}`, user: authUser(u) });

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

// ---------- PostgREST ----------
const cmpVal = (a, b) => {
  if (a == null || b == null) return a == null ? (b == null ? 0 : -1) : 1;
  const na = Number(a), nb = Number(b);
  if (typeof a === 'number' || (a !== '' && b !== '' && !Number.isNaN(na) && !Number.isNaN(nb) && !/^\d{4}-/.test(String(a)))) return na - nb;
  const da = Date.parse(a), dbb = Date.parse(b);
  if (/^\d{4}-\d{2}-\d{2}/.test(String(a)) && !Number.isNaN(da) && !Number.isNaN(dbb)) return da - dbb;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
};
/** Anfrage, die auch das echte Supabase ablehnen würde oder die der Mock nicht kennt: Antwort 400 statt still alles durchzulassen. */
class BadRequest extends Error {}
function matches(row, col, expr) {
  let negate = false;
  if (expr.startsWith('not.')) { negate = true; expr = expr.slice(4); }
  const dot = expr.indexOf('.');
  const op = expr.slice(0, dot), raw = expr.slice(dot + 1);
  const v = row[col];
  let ok;
  switch (op) {
    case 'eq': ok = v != null && cmpVal(v, raw) === 0; break;
    case 'neq': ok = v == null ? false : cmpVal(v, raw) !== 0; break;
    case 'gte': ok = v != null && cmpVal(v, raw) >= 0; break;
    case 'lte': ok = v != null && cmpVal(v, raw) <= 0; break;
    case 'gt': ok = v != null && cmpVal(v, raw) > 0; break;
    case 'lt': ok = v != null && cmpVal(v, raw) < 0; break;
    case 'is': ok = raw === 'null' ? v == null : raw === 'true' ? v === true : v === false; break;
    case 'in': { const list = raw.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, '')); ok = list.some(x => cmpVal(v, x) === 0); break; }
    case 'like': { const re = new RegExp(`^${raw.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*')}$`); ok = v != null && re.test(String(v)); break; }
    case 'ilike': { const re = new RegExp(`^${raw.replace(/\\([%_\\])/g, '$1').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*')}$`, 'i'); ok = v != null && re.test(String(v)); break; }
    case 'cs': { const want = raw.replace(/^\{|\}$/g, '').split(','); ok = Array.isArray(v) && want.every(w => v.map(String).includes(w)); break; }
    default: throw new BadRequest(`mock: filter "${op}" on ${col} is not implemented`);
  }
  return negate ? !ok : ok;
}
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
// or=(spalte.op.wert,spalte.op.wert); Klammern innerhalb der Werte braucht die App nicht.
const matchesAny = (row, expr) => expr.replace(/^\(|\)$/g, '').split(',').some(part => {
  const dot = part.indexOf('.');
  return matches(row, part.slice(0, dot), part.slice(dot + 1));
});
function filterRows(rows, params) {
  return rows.filter(r => [...params.entries()].every(([k, v]) => RESERVED.has(k) || (k === 'or' ? matchesAny(r, v) : matches(r, k, v))));
}
function orderRows(rows, order) {
  if (!order) return rows;
  const keys = order.split(',').map(p => { const [col, dir] = p.split('.'); return { col, desc: dir === 'desc' }; });
  return [...rows].sort((a, b) => { for (const k of keys) { const c = cmpVal(a[k.col], b[k.col]); if (c) return k.desc ? -c : c; } return 0; });
}

async function body(req) {
  let data = '';
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : null;
}

async function rest(req, res, table, params) {
  if (!db[table]) return send(res, 404, { code: 'PGRST205', message: `mock: table ${table} is not in seed.mjs` });
  const prefer = req.headers.prefer || '';
  const wantsObject = (req.headers.accept || '').includes('vnd.pgrst.object');
  if (req.method === 'GET' || req.method === 'HEAD') {
    reads[table] = (reads[table] ?? 0) + 1;
    let rows = orderRows(filterRows(db[table], params), params.get('order'));
    const total = rows.length;
    const offset = Number(params.get('offset') || 0);
    // Wie Supabase: nie mehr als 1000 Zeilen auf einmal.
    const limit = Math.min(params.has('limit') ? Number(params.get('limit')) : MAX_ROWS, MAX_ROWS);
    rows = rows.slice(offset, offset + limit);
    if (wantsObject) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
    const counted = prefer.includes('count=exact');
    const range = rows.length ? `${offset}-${offset + rows.length - 1}` : '*';
    if (req.method === 'HEAD') return send(res, 200, undefined, { 'content-range': `${range}/${counted ? total : '*'}` });
    return send(res, 200, rows, { 'content-range': `${range}/${counted ? total : '*'}` });
  }
  if (req.method === 'POST') {
    const input = [].concat(await body(req));
    const keys = (params.get('on_conflict') || '').split(',').filter(Boolean);
    const merge = prefer.includes('merge-duplicates');
    const ignore = prefer.includes('ignore-duplicates');
    const out = [];
    for (const row of input) {
      const unique = keys.length ? keys : UNIQUE[table];
      const existing = unique?.length ? db[table].find(r => unique.every(k => String(r[k]) === String(row[k]))) : null;
      if (existing && merge) { Object.assign(existing, row); out.push(existing); }
      else if (existing && ignore) continue;
      else if (existing) return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint' });
      else { const r = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...DEFAULTS[table]?.(), ...row }; db[table].push(r); out.push(r); }
    }
    if (wantsObject && prefer.includes('return=representation')) return send(res, 201, out[0]);
    return prefer.includes('return=representation') ? send(res, 201, out) : send(res, 201);
  }
  if (req.method === 'PATCH') {
    const patch = await body(req);
    const rows = filterRows(db[table], params);
    rows.forEach(r => Object.assign(r, patch));
    return prefer.includes('return=representation') ? send(res, 200, rows) : send(res, 204);
  }
  if (req.method === 'DELETE') {
    const rows = filterRows(db[table], params);
    db[table] = db[table].filter(r => !rows.includes(r));
    return prefer.includes('return=representation') ? send(res, 200, rows) : send(res, 204);
  }
  return send(res, 405, { message: 'method not allowed' });
}

// ---------- Auth ----------
async function auth(req, res, path, params) {
  if (path === '/auth/v1/token') {
    const b = await body(req);
    if (params.get('grant_type') === 'password') {
      const u = USERS.find(x => x.email === String(b?.email).toLowerCase() && x.password === b?.password);
      return u ? send(res, 200, session(u)) : send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (params.get('grant_type') === 'refresh_token') {
      const u = USERS.find(x => `r-${x.id}` === b?.refresh_token);
      return u ? send(res, 200, session(u)) : send(res, 400, { error: 'invalid_grant', code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
    }
  }
  if (path === '/auth/v1/user') {
    const u = userFromToken(req.headers.authorization);
    if (!u) return send(res, 401, { code: 'bad_jwt', msg: 'invalid JWT' });
    if (req.method === 'PUT') {
      const b = await body(req);
      if (b?.password) {
        if (b.password === u.password) return send(res, 422, { code: 'same_password', msg: 'New password should be different from the old password.' });
        u.password = b.password;
      }
    }
    return send(res, 200, authUser(u));
  }
  if (path === '/auth/v1/recover') { const b = await body(req); outbox.push({ type: 'recovery', email: b?.email, redirect_to: params.get('redirect_to') }); return send(res, 200, {}); }
  // Admin-API (Service Role): Konten auflisten, anlegen, Passwort setzen.
  if (path === '/auth/v1/admin/users' && req.method === 'GET') {
    const page = Number(params.get('page') || 1), per = Number(params.get('per_page') || 50);
    return send(res, 200, { users: USERS.slice((page - 1) * per, page * per).map(authUser), aud: 'authenticated' }, { 'x-total-count': String(USERS.length) });
  }
  if (path === '/auth/v1/admin/users' && req.method === 'POST') {
    const b = await body(req);
    const email = String(b?.email || '').toLowerCase();
    if (USERS.some(u => u.email === email)) return send(res, 422, { code: 'email_exists', msg: 'A user with this email address has already been registered' });
    const u = { id: crypto.randomUUID(), email, password: b?.password ?? null };
    USERS.push(u);
    outbox.push({ type: 'created', email });
    return send(res, 200, authUser(u));
  }
  const adminUser = path.match(/^\/auth\/v1\/admin\/users\/([^/]+)$/);
  if (adminUser && req.method === 'PUT') {
    const u = USERS.find(x => x.id === decodeURIComponent(adminUser[1]));
    if (!u) return send(res, 404, { code: 'user_not_found', msg: 'User not found' });
    const b = await body(req);
    if (b?.password) u.password = b.password;
    outbox.push({ type: 'password', email: u.email });
    return send(res, 200, authUser(u));
  }
  if (path === '/auth/v1/logout') return send(res, 204);
  if (path === '/auth/v1/otp') { const b = await body(req); outbox.push({ type: 'otp', email: b?.email }); return send(res, 200, {}); }
  if (path === '/auth/v1/invite') {
    const b = await body(req);
    const email = String(b?.email || '').toLowerCase();
    if (USERS.some(u => u.email === email)) return send(res, 422, { code: 'email_exists', msg: 'A user with this email address has already been registered' });
    const u = { id: crypto.randomUUID(), email, password: null };
    USERS.push(u);
    outbox.push({ type: 'invite', email, redirect_to: params.get('redirect_to') });
    return send(res, 200, authUser(u));
  }
  return send(res, 404, { msg: `mock: ${path} not implemented` });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const path = url.pathname;
    if (req.method === 'OPTIONS') return send(res, 204);
    if (path === '/__mock/outbox') return send(res, 200, outbox);
    if (path === '/__mock/fail') { failTable = url.searchParams.get('table'); return send(res, 200, { failTable }); }
    if (failTable && path === `/rest/v1/${failTable}`) return send(res, 500, { code: '57014', message: 'canceling statement due to statement timeout' });
    if (path === '/__mock/reads') return send(res, 200, reads[url.searchParams.get('table')] ?? 0);
    if (path === '/__mock/telegram') return send(res, 200, telegram);
    if (path === '/__mock/reset') { failTable = null; telegram = { url: '', calls: [] }; Object.assign(db, seed()); outbox.length = 0; USERS.splice(0, USERS.length, ...INITIAL_USERS.map(u => ({ ...u }))); return send(res, 200, { ok: true }); }
    if (path.startsWith('/rest/v1/')) return await rest(req, res, decodeURIComponent(path.slice('/rest/v1/'.length)), url.searchParams);
    if (path.startsWith('/auth/v1/')) return await auth(req, res, path, url.searchParams);
    const tg = path.match(/^\/bot[^/]+\/(\w+)$/);
    if (tg) {
      const params = await body(req);
      if (tg[1] === 'setWebhook') telegram.url = params.url;
      if (!tg[1].startsWith('get')) telegram.calls.push({ method: tg[1], ...params });
      const result = { getMe: { username: 'SafariTestBot' }, getWebhookInfo: { url: telegram.url }, sendMessage: { message_id: 1000 + telegram.calls.length } }[tg[1]] ?? true;
      return send(res, 200, { ok: true, result });
    }
    // OnlyMonsters: Notizen eines Fans
    const notes = path.match(/^\/api\/v0\/accounts\/(\d+)\/fans\/(\d+)\/notes$/);
    if (notes) return send(res, 200, { items: Number(notes[2]) % 2 ? [{ id: 'n1', title: 'Likes', note: 'Feet, gym pics', pinned: true, updated_at: new Date().toISOString() }] : [] });
    // OnlyMonsters: Fan-Namen (vergebener Name und Username); Fans ohne beides heißen dort „Nick …“
    const fan = path.match(/^\/api\/v0\/accounts\/(\d+)\/fans\/(\d+)$/);
    if (fan) {
      const known = db.bt_fans.find(f => String(f.om_account_id) === fan[1] && f.fan_id === fan[2]);
      return send(res, 200, { username: known?.username ?? null, custom_name: known?.custom_name ?? (known?.username ? null : `Nick ${fan[2]}`) });
    }
    // OnlyMonsters: Chat-Nachrichten (Fan schrieb vor 3 Tagen, wir danach) und mark-as-unread
    if (/^\/api\/v0\/accounts\/\d+\/chats\/\d+\/messages$/.test(path)) {
      const at = (ms) => new Date(Date.now() - ms).toISOString();
      return send(res, 200, { items: [
        { id: 1, is_sent_by_me: false, is_new: false, created_at: at(3 * 86_400_000), sender: null },
        { id: 2, is_sent_by_me: true, is_new: false, created_at: at(2 * 86_400_000), sender: { type: 'mass_message', user_id: null } },
      ], has_more: false });
    }
    if (/^\/api\/v0\/accounts\/\d+\/chats\/\d+\/mark-as-unread$/.test(path)) return send(res, 204);
    return send(res, 404, { message: `mock: ${path} not found` });
  } catch (e) {
    const known = e instanceof BadRequest;
    if (!known) console.error(req.method, req.url, e);
    if (!res.headersSent) send(res, known ? 400 : 500, { message: e instanceof Error ? e.message : String(e) });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`supabase/OM mock on http://127.0.0.1:${PORT}`));
