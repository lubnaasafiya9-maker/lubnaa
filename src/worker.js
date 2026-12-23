// Soft Morning Café: serves the game, counts plays, and feeds the private dashboard.
import { DurableObject } from 'cloudflare:workers';

const ID = /^[a-z0-9-]{8,40}$/, DISH = /^[a-z]{2,12}$/, DAY = 864e5, IST = 198e5; // days follow India time
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = async (a, b) => { const [x, y] = await Promise.all([sha(a), sha(b)]); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) {
      const page = await env.ASSETS.fetch(req);
      // chat apps need a full address for the preview picture
      return url.pathname === '/' && page.ok && page.status !== 304 ? new HTMLRewriter().on('meta[property="og:image"]', { element(m) { m.setAttribute('content', url.origin + '/icons/share.jpg'); } }).transform(page) : page;
    }
    if (req.method !== 'POST') return json({ error: 'Not found' }, 404);
    const stats = env.STATS.get(env.STATS.idFromName('cafe')), ip = req.headers.get('cf-connecting-ip') || 'local';
    if (url.pathname === '/api/play') {
      const from = req.headers.get('origin');
      let host = ''; try { host = from ? new URL(from).host : url.host; } catch {}
      if (host !== url.host) return json({ error: 'Wrong site' }, 403);
      const text = await req.text();
      if (text.length > 2000) return json({ error: 'Too large' }, 413);
      let b; try { b = JSON.parse(text); } catch { return json({ error: 'Bad data' }, 400); }
      if (!b || !ID.test(b.p) || !ID.test(b.s)) return json({ error: 'Bad data' }, 400);
      const ok = await stats.play(ip, { p: b.p, s: b.s, sec: +b.sec || 0, right: +b.right || 0, wrong: +b.wrong || 0, phone: b.phone ? 1 : 0, dishes: b.dishes && typeof b.dishes === 'object' ? b.dishes : {}, country: /^[A-Z]{2}$/.test(req.cf?.country) ? req.cf.country : '' });
      return ok ? new Response(null, { status: 204 }) : json({ error: 'Slow down' }, 429);
    }
    if (url.pathname === '/api/stats') {
      if (!env.DASH_PASSWORD) return json({ error: 'setup' }, 503);
      if (!(await stats.mayTry(ip))) return json({ error: 'Too many wrong tries. Wait 10 minutes.' }, 429);
      const given = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
      let pass = ''; try { pass = decodeURIComponent(given); } catch {}
      if (!(await same(pass, env.DASH_PASSWORD))) { await stats.wrongTry(ip); return json({ error: 'That password is not right.' }, 401); }
      const days = [7, 30, 90].includes(+url.searchParams.get('days')) ? +url.searchParams.get('days') : 30;
      return json(await stats.report(days));
    }
    return json({ error: 'Not found' }, 404);
  }
};

export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.db = ctx.storage.sql; this.hits = new Map(); this.tries = new Map();
    this.db.exec(`CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY,pid TEXT NOT NULL,start INTEGER NOT NULL,last INTEGER NOT NULL,sec INTEGER NOT NULL DEFAULT 0,good INTEGER NOT NULL DEFAULT 0,miss INTEGER NOT NULL DEFAULT 0,phone INTEGER NOT NULL DEFAULT 0,country TEXT NOT NULL DEFAULT '');
      CREATE INDEX IF NOT EXISTS by_start ON sessions(start);
      CREATE TABLE IF NOT EXISTS dishes(sid TEXT NOT NULL,dish TEXT NOT NULL,start INTEGER NOT NULL,n INTEGER NOT NULL,PRIMARY KEY(sid,dish)) WITHOUT ROWID;`);
  }
  // visitor addresses are only held in memory for rate limits, never saved
  count(map, key, max, ms) { const now = Date.now(); if (map.size > 5000) map.clear(); let v = map.get(key); if (!v || now > v.end) map.set(key, v = { n: 0, end: now + ms }); return ++v.n <= max; }
  mayTry(ip) { const v = this.tries.get(ip); return !v || Date.now() > v.end || v.n < 10; }
  wrongTry(ip) { this.count(this.tries, ip, 10, 6e5); }
  play(ip, b) {
    if (!this.count(this.hits, ip, 120, 6e4)) return false;
    const now = Date.now(), int = (v, max) => Math.max(0, Math.min(max, Math.floor(v) || 0));
    const old = this.db.exec('SELECT pid,start,sec FROM sessions WHERE sid=?', b.s).toArray()[0];
    if (old && old.pid !== b.p) return true;
    // a session can never claim more play time than has really passed
    const start = old ? old.start : now, sec = int(b.sec, old ? (now - start) / 1000 + 60 : 60);
    this.db.exec(`INSERT INTO sessions(sid,pid,start,last,sec,good,miss,phone,country) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(sid) DO UPDATE SET last=excluded.last,sec=max(sec,excluded.sec),good=max(good,excluded.good),miss=max(miss,excluded.miss)`, b.s, b.p, start, now, sec, int(b.right, 500), int(b.wrong, 500), b.phone, b.country);
    for (const [d, n] of Object.entries(b.dishes).slice(0, 30)) if (DISH.test(d) && n > 0)
      this.db.exec('INSERT INTO dishes VALUES(?,?,?,?) ON CONFLICT(sid,dish) DO UPDATE SET n=excluded.n WHERE excluded.n>n', b.s, d, start, int(n, 500));
    return true;
  }
  report(days) {
    const now = Date.now(), today = Math.floor((now + IST) / DAY), from = (today - days + 1) * DAY - IST, one = (q, ...a) => this.db.exec(q, ...a).toArray()[0], all = (q, ...a) => this.db.exec(q, ...a).toArray();
    const sum = `count(DISTINCT pid) people,count(*) visits,coalesce(sum(sec),0) sec`;
    return {
      now, today, days,
      total: one(`SELECT ${sum} FROM sessions`),
      range: one(`SELECT ${sum},coalesce(sum(good),0) good,coalesce(sum(miss),0) miss,coalesce(sum(phone),0) phone FROM sessions WHERE start>=?`, from),
      todayTotals: one(`SELECT ${sum} FROM sessions WHERE start>=?`, today * DAY - IST),
      live: one('SELECT count(DISTINCT pid) n FROM sessions WHERE start>=? AND last>=?', now - DAY, now - 12e4).n,
      back: one('SELECT count(*) n FROM (SELECT pid FROM sessions WHERE pid IN (SELECT pid FROM sessions WHERE start>=?) GROUP BY pid HAVING count(*)>1)', from).n,
      daily: all(`SELECT CAST((start+${IST})/${DAY} AS INTEGER) day,${sum} FROM sessions WHERE start>=? GROUP BY day ORDER BY day`, from),
      dishes: all('SELECT dish,sum(n) n FROM dishes WHERE start>=? GROUP BY dish ORDER BY n DESC', from),
      countries: all('SELECT country,count(DISTINCT pid) people FROM sessions WHERE start>=? GROUP BY country ORDER BY people DESC LIMIT 12', from),
      players: all(`SELECT substr(pid,1,6) id,min(start) first,max(last) last,count(*) visits,sum(sec) sec,(SELECT coalesce(sum(d.n),0) FROM dishes d JOIN sessions s2 ON s2.sid=d.sid WHERE s2.pid=sessions.pid AND d.start>=?1) dishes,max(country) country FROM sessions WHERE start>=?1 GROUP BY pid ORDER BY last DESC LIMIT 200`, from)
    };
  }
}
