/* Sirius Reborn funding: takes Ko-fi and Patreon webhooks, serves the goals, the last backers and the top backers.
 *
 *   GET  /funding                 public: { goals: [{ label, target, raised, currency, monthly, reached, archived }], backers: [{ name, source, at }],
 *                                           top: [{ name, total, currency }], total: { amount, currency, people } }
 *   POST /kofi                    Ko-fi webhook (form field "data", checked against KOFI_TOKEN)
 *   POST /patreon                 Patreon webhook (X-Patreon-Signature, HMAC-MD5 with PATREON_SECRET)
 *   GET  /admin                   goals and the last 100 payments            } Authorization: Bearer ADMIN_TOKEN
 *   PUT  /admin/goals             { goals: [...] }                           }
 *   POST /admin/donations         a payment by hand: { name, amount, currency }   (a stream tip, a transfer)
 *   POST /admin/donations/<id>    { hidden, void }
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const BACKERS = 10;
const TOP = 10;
const NAME_MAX = 32;
const SNAPSHOT_KEY = 'funding_snapshot';
const MEM_TTL_MS = 15_000;
// Ko-fi types that are support; shop orders and commissions are sales.
const KOFI_TYPES = new Set(['Donation', 'Subscription']);

let memCache = null; // { month, currency, body, exp }

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (path === '/funding' && req.method === 'GET') {
        return rawJson(await getFundingBody(env), 200, { 'Cache-Control': 'public, max-age=30' });
      }
      if (path === '/kofi' && req.method === 'POST') return await kofi(req, env);
      if (path === '/patreon' && req.method === 'POST') return await patreon(req, env);
      if (path.startsWith('/admin')) {
        if (!sameSecret(bearer(req), env.ADMIN_TOKEN)) return json({ error: 'unauthorized' }, 401);
        if (path === '/admin' && req.method === 'GET') return json(await admin(env));
        if (path === '/admin/goals' && req.method === 'PUT') return json(await putGoals(env, await req.json()));
        if (path === '/admin/donations' && req.method === 'POST') return json(await addManual(env, await req.json()));
        const m = path.match(/^\/admin\/donations\/(.+)$/);
        if (m && req.method === 'POST') return json(await flag(env, decodeURIComponent(m[1]), await req.json()));
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      if (e instanceof BadRequest) return json({ error: e.message }, 400);
      console.error(e);
      return json({ error: 'server error' }, 500);
    }
  },
};

// ------------------------------------------------------------------ public

async function getFundingBody(env) {
  const month = currentMonthStart();
  const now = Date.now();
  if (memCache && memCache.exp > now && memCache.month === month && memCache.currency === env.CURRENCY) {
    return memCache.body;
  }
  const raw = await env.DB.prepare('SELECT value FROM config WHERE key = ?').bind(SNAPSHOT_KEY).first('value');
  if (raw) {
    try {
      const snap = JSON.parse(raw);
      if (snap && snap.month === month && snap.currency === env.CURRENCY && typeof snap.body === 'string') {
        memCache = { month, currency: env.CURRENCY, body: snap.body, exp: now + MEM_TTL_MS };
        return snap.body;
      }
    } catch { /* rebuild on malformed snapshot */ }
  }
  return await refreshSnapshot(env, month);
}

async function refreshSnapshot(env, month = currentMonthStart()) {
  const body = JSON.stringify(await computeFunding(env, month));
  const snap = JSON.stringify({ month, currency: env.CURRENCY, body });
  await env.DB.prepare('INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .bind(SNAPSHOT_KEY, snap).run();
  memCache = { month, currency: env.CURRENCY, body, exp: Date.now() + MEM_TTL_MS };
  return body;
}

async function computeFunding(env, monthStart) {
  const [goalsRes, donationsRes] = await env.DB.batch([
    env.DB.prepare("SELECT value FROM config WHERE key = 'goals'"),
    env.DB.prepare('SELECT source, backer, name, amount_cents, currency, at, hidden FROM donations WHERE void = 0 ORDER BY at ASC, id ASC'),
  ]);
  const goalsRaw = goalsRes.results[0] && goalsRes.results[0].value;
  const goals = goalsRaw ? JSON.parse(goalsRaw) : [];
  const rows = donationsRes.results;

  const computed = computeGoals(goals, rows, monthStart);

  // One pass over non-void donations (ordered oldest-first):
  // - total counts every payment in CURRENCY (hidden names too)
  // - backers & top exclude hidden names; each person is merged by name across sources (Anonymous stays per payment)
  const latestByPerson = new Map();
  const topByPerson = new Map();
  let totalCents = 0;
  const totalPeople = new Set();

  for (const d of rows) {
    const person = personKey(d);
    if (d.currency === env.CURRENCY) {
      totalCents += d.amount_cents;
      totalPeople.add(person);
    }
    if (d.hidden) continue;
    latestByPerson.set(person, { name: d.name, source: d.source, at: d.at });
    if (d.currency === env.CURRENCY) {
      let entry = topByPerson.get(person);
      if (!entry) {
        entry = { person, cents: 0, firstAt: d.at };
        topByPerson.set(person, entry);
      }
      entry.cents += d.amount_cents;
    }
  }

  const backers = Array.from(latestByPerson.values())
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, BACKERS);

  const top = Array.from(topByPerson.values())
    .sort((a, b) => (b.cents - a.cents) || (a.firstAt < b.firstAt ? -1 : a.firstAt > b.firstAt ? 1 : 0))
    .slice(0, TOP)
    .map((e) => ({ name: latestByPerson.get(e.person).name, total: e.cents / 100, currency: env.CURRENCY }));

  return {
    goals: computed,
    backers,
    top,
    total: { amount: totalCents / 100, currency: env.CURRENCY, people: totalPeople.size },
  };
}

// Monthly goals count the current UTC month independently and stay on the main card.
// One-time goals form an ordered waterfall per currency: donations from each goal's start date fill goals in order up
// to their target, spilling overflow into the next eligible goal. Earlier completed goals (or any manually marked
// reached) are archived into the site's toggleable Reached list; the last active goal keeps any overflow visible until
// a newer goal is added or it is marked reached.
function computeGoals(goals, rows, monthStart) {
  const out = new Array(goals.length);
  const byCurrency = new Map();

  for (let i = 0; i < goals.length; i++) {
    const g = goals[i];
    const targetCents = Math.round(g.target * 100);
    if (g.monthly) {
      let cents = 0;
      for (const d of rows) {
        if (d.currency === g.currency && d.at >= monthStart) cents += d.amount_cents;
      }
      out[i] = {
        label: g.label,
        target: g.target,
        raised: cents / 100,
        currency: g.currency,
        monthly: true,
        reached: Boolean(g.reached || cents >= targetCents),
        archived: false,
      };
      continue;
    }
    if (g.reached) {
      out[i] = {
        label: g.label,
        target: g.target,
        raised: g.target,
        currency: g.currency,
        monthly: false,
        reached: true,
        archived: true,
      };
      continue;
    }
    if (!byCurrency.has(g.currency)) byCurrency.set(g.currency, []);
    byCurrency.get(g.currency).push({ g, i, targetCents, allocated: 0 });
  }

  for (const [currency, list] of byCurrency.entries()) {
    const earliest = list.reduce((min, item) => (item.g.since && (!min || item.g.since < min) ? item.g.since : min), null);
    const lastIdx = list.length - 1;
    if (earliest) {
      for (const d of rows) {
        if (d.currency !== currency || d.at < earliest) continue;
        let rem = d.amount_cents;
        for (let k = 0; k < list.length && rem > 0; k++) {
          const item = list[k];
          if (item.g.since && d.at < item.g.since) continue;
          if (k === lastIdx) {
            item.allocated += rem;
            rem = 0;
          } else {
            const need = Math.max(0, item.targetCents - item.allocated);
            if (need <= 0) continue;
            const take = Math.min(rem, need);
            item.allocated += take;
            rem -= take;
          }
        }
      }
    }

    for (let k = 0; k < list.length; k++) {
      const item = list[k];
      const reached = item.allocated >= item.targetCents;
      out[item.i] = {
        label: item.g.label,
        target: item.g.target,
        raised: item.allocated / 100,
        currency: item.g.currency,
        monthly: false,
        reached,
        archived: reached && k < lastIdx,
      };
    }
  }

  return out;
}

// One name across Ko-fi, Patreon and by hand (case aside); each Anonymous payment is someone of their own.
function personKey(d) {
  return d.name === 'Anonymous' ? d.backer : d.name.toLowerCase();
}

function currentMonthStart() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

// ----------------------------------------------------------------- webhooks

async function kofi(req, env) {
  let d;
  try { d = JSON.parse((await req.formData()).get('data')); } catch { throw new BadRequest('no data'); }
  if (!sameSecret(d.verification_token, env.KOFI_TOKEN)) return json({ error: 'unauthorized' }, 401);
  if (!KOFI_TYPES.has(d.type)) return json({ ok: true, ignored: d.type });
  const cents = Math.round(parseFloat(d.amount) * 100);
  if (!(cents > 0)) throw new BadRequest('bad amount');
  // Ko-fi's "make this private" box: counted, shown as Anonymous.
  const name = d.is_public === false ? '' : cleanName(d.from_name);
  const r = await insert(env, {
    id: 'kofi:' + d.message_id,
    source: 'kofi',
    backer: name ? 'kofi:' + name.toLowerCase() : 'kofi:' + d.message_id,
    name: name || 'Anonymous',
    cents,
    currency: String(d.currency || '').toUpperCase(),
    at: isoOrNow(d.timestamp),
  });
  if (r.meta.changes) await refreshSnapshot(env);
  return json({ ok: true });
}

async function patreon(req, env) {
  const body = await req.text();
  const sig = createHmac('md5', env.PATREON_SECRET || '').update(body).digest('hex');
  if (!sameSecret(req.headers.get('X-Patreon-Signature'), sig)) return json({ error: 'unauthorized' }, 401);
  const doc = JSON.parse(body);
  const m = doc.data;
  if (!m || m.type !== 'member') return json({ ok: true, ignored: 'not a member' });
  const a = m.attributes || {};
  const lifetime = a.campaign_lifetime_support_cents;
  if (!Number.isInteger(lifetime)) return json({ ok: true, ignored: 'no lifetime total' });

  const prev = await env.DB.prepare('SELECT lifetime_cents FROM patreon_members WHERE member_id = ?').bind(m.id).first('lifetime_cents');
  const rise = lifetime - (prev || 0);
  const stmts = [env.DB.prepare(
    'INSERT INTO patreon_members (member_id, lifetime_cents) VALUES (?, ?) ON CONFLICT (member_id) DO UPDATE SET lifetime_cents = excluded.lifetime_cents'
  ).bind(m.id, lifetime)];
  if (rise > 0) {
    // Patreon names are account names, often real ones: the first name only.
    const name = cleanName(String(a.full_name || '').trim().split(/\s+/)[0]);
    stmts.push(insertStmt(env, {
      id: `patreon:${m.id}:${lifetime}`,
      source: 'patreon',
      backer: 'patreon:' + m.id,
      name: name || 'Anonymous',
      cents: rise,
      currency: env.CURRENCY,
      at: isoOrNow(a.last_charge_date),
    }));
  }
  await env.DB.batch(stmts);
  if (rise > 0) await refreshSnapshot(env);
  return json({ ok: true });
}

// ------------------------------------------------------------------- admin

async function admin(env) {
  const { results } = await env.DB.prepare(
    'SELECT id, source, name, amount_cents, currency, at, hidden, void FROM donations ORDER BY at DESC LIMIT 100'
  ).all();
  return { goals: await getGoals(env), donations: results };
}

async function getGoals(env) {
  const v = await env.DB.prepare("SELECT value FROM config WHERE key = 'goals'").first('value');
  return v ? JSON.parse(v) : [];
}

async function putGoals(env, body) {
  if (!Array.isArray(body.goals)) throw new BadRequest('goals must be a list');
  const goals = body.goals.map((g) => {
    const label = String(g.label || '').trim().slice(0, 120);
    const target = Number(g.target);
    const currency = String(g.currency || '').toUpperCase();
    const monthly = !!g.monthly;
    const reached = !!g.reached;
    const rawSince = monthly ? null : (g.since ? new Date(g.since) : null);
    if (!label) throw new BadRequest('a goal needs a label');
    if (!(target > 0)) throw new BadRequest(`"${label}": the target must be above 0`);
    if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequest(`"${label}": currency is a 3-letter code like EUR`);
    if (!monthly && !reached && (!rawSince || isNaN(rawSince))) throw new BadRequest(`"${label}": needs a start date or monthly`);
    if (rawSince && isNaN(rawSince)) throw new BadRequest(`"${label}": invalid start date`);
    return { label, target, currency, monthly, reached, since: rawSince && rawSince.toISOString() };
  });
  await env.DB.prepare("INSERT INTO config (key, value) VALUES ('goals', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(goals)).run();
  await refreshSnapshot(env);
  return { goals };
}

async function addManual(env, body) {
  const name = cleanName(body.name) || 'Anonymous';
  const cents = Math.round(Number(body.amount) * 100);
  const currency = String(body.currency || '').toUpperCase();
  if (!(cents > 0)) throw new BadRequest('the amount must be above 0');
  if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequest('currency is a 3-letter code like EUR');
  const id = 'manual:' + crypto.randomUUID();
  await insert(env, { id, source: 'manual', backer: 'manual:' + name.toLowerCase(), name, cents, currency, at: isoOrNow(body.at) });
  await refreshSnapshot(env);
  return { ok: true, id };
}

async function flag(env, id, body) {
  const r = await env.DB.prepare('UPDATE donations SET hidden = COALESCE(?, hidden), void = COALESCE(?, void) WHERE id = ?')
    .bind(bit(body.hidden), bit(body.void), id).run();
  if (!r.meta.changes) throw new BadRequest('no such payment');
  await refreshSnapshot(env);
  return { ok: true };
}

// ----------------------------------------------------------------- helpers

function insertStmt(env, d) {
  return env.DB.prepare(
    'INSERT OR IGNORE INTO donations (id, source, backer, name, amount_cents, currency, at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(d.id, d.source, d.backer, d.name, d.cents, d.currency, d.at);
}
const insert = (env, d) => insertStmt(env, d).run();

// What a donor typed, as plain text: no control characters, collapsed spaces, short.
function cleanName(s) {
  return String(s || '').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
}

function isoOrNow(t) {
  const d = new Date(t || NaN);
  return (isNaN(d) ? new Date() : d).toISOString();
}

function bit(v) { return v === undefined || v === null ? null : v ? 1 : 0; }

function bearer(req) {
  const h = req.headers.get('Authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

// Constant-time compare; an unset secret never matches.
function sameSecret(given, secret) {
  if (!secret || typeof given !== 'string') return false;
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

class BadRequest extends Error {}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function rawJson(body, status = 200, headers = {}) {
  return new Response(body, { status, headers: { 'Content-Type': 'application/json', ...CORS, ...headers } });
}

function json(data, status = 200, headers = {}) {
  return rawJson(JSON.stringify(data), status, headers);
}
