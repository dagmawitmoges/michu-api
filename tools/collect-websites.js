// Collects public contact facts from hotels' OWN websites (the 'website' tag in data/ethiopia.json).
// Run:  node tools/collect-websites.js [--popular] [--towns "Addis Ababa,Bahir Dar"] [--limit 10] [--id n489733000] [--delay 3000] [--refresh]
// Output: data/website-facts.json (resumable: places already collected are skipped unless --refresh).
// Needs Node 18+ (built-in fetch). No packages.
//
// Rules this script follows:
//  - Only the hotel's own site. Booking/review/social/aggregator hosts are skipped (see SKIP_HOSTS).
//  - Reads robots.txt first; skips anything it disallows for our user agent.
//  - One request at a time, a pause between requests (default 3 s) to the same host, 15 s timeout, 1 MB cap.
//  - Fetches the home page and at most one "contact" page.
//  - Keeps facts only (phone, email, address, star rating, social links), each with the page it came from.
//    It does NOT keep page text, photos, prices or reviews.
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');
const OUT = path.join(DATA, 'website-facts.json');
const UA = 'MichuBot/0.1 (+https://github.com/dagmawitmoges/michu; stay directory for Ethiopia)';

// Most visited places first. --popular keeps only these towns; --towns picks your own list.
const POPULAR = ['Addis Ababa', 'Bahir Dar', 'Lalibela', 'Gondar', 'Axum', 'Mekelle', 'Arba Minch', 'Hawassa', 'Dire Dawa', 'Harar', 'Bishoftu', 'Adama', 'Jinka', 'Debre Berhan', 'Debre Birhan', 'Wolaita Sodo'];

const SKIP_HOSTS = /(^|\.)(tripadvisor|booking|agoda|expedia|hotels|airbnb|trivago|kayak|google|goo\.gl|facebook|fb|instagram|twitter|x|linkedin|youtube|tiktok|wikipedia|wikimedia|business\.site|wixsite|blogspot|wordpress|weebly|linktr\.ee)\./i;

function args() {
  const a = process.argv.slice(2), o = { towns: null, limit: Infinity, delay: 3000, refresh: false, id: null, file: null };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--popular') o.towns = POPULAR;
    else if (a[i] === '--towns') o.towns = a[++i].split(',').map((x) => x.trim());
    else if (a[i] === '--limit') o.limit = +a[++i];
    else if (a[i] === '--delay') o.delay = +a[++i];
    else if (a[i] === '--id') o.id = a[++i];
    else if (a[i] === '--refresh') o.refresh = true;
    else if (a[i] === '--places') o.file = a[++i]; // test hook: alternative places file
  }
  return o;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, ms = 15000, anyType = false) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.8' }, signal: ctl.signal, redirect: 'follow' });
    const type = res.headers.get('content-type') || '';
    if (!res.ok) return { ok: false, status: res.status, url: res.url };
    if (!anyType && !/text\/|html|xml/i.test(type)) return { ok: false, status: 'not-text', url: res.url };
    const reader = res.body.getReader();
    const chunks = []; let size = 0;
    while (size < 1048576) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); size += value.length;
    }
    try { reader.cancel(); } catch (e) { /* ignore */ }
    return { ok: true, status: res.status, url: res.url, text: Buffer.concat(chunks).toString('utf8') };
  } catch (e) {
    return { ok: false, status: e.name === 'AbortError' ? 'timeout' : 'error:' + (e.cause && e.cause.code || e.message) };
  } finally { clearTimeout(t); }
}

// robots.txt: the group for our agent (or *), longest matching rule wins, Allow beats Disallow on a tie.
function parseRobots(txt) {
  const groups = []; let cur = null, lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase()); lastWasAgent = true;
    } else if ((k === 'allow' || k === 'disallow') && cur) {
      cur.rules.push({ allow: k === 'allow', path: v }); lastWasAgent = false;
    } else lastWasAgent = false;
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && 'michubot'.includes(a)));
  const star = groups.filter((g) => g.agents.includes('*'));
  return (mine.length ? mine : star).flatMap((g) => g.rules);
}
function robotsAllows(rules, pathname) {
  let best = null;
  for (const r of rules) {
    if (!r.path) continue;
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(pathname) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return !best || best.allow;
}

const robotsCache = new Map();
async function allowed(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    const r = await get(u.origin + '/robots.txt', 8000, true);
    await sleep(OPT.delay);
    // No robots.txt (404) means no restrictions. A server error means we play safe and skip.
    robotsCache.set(u.origin, r.ok ? parseRobots(r.text) : (r.status === 404 || r.status === 410 ? [] : (String(r.status).startsWith('5') ? [{ allow: false, path: '/' }] : [])));
  }
  return robotsAllows(robotsCache.get(u.origin), u.pathname + u.search);
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#43;/g, '+').replace(/&#64;/g, '@').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

function phoneNorm(raw) {
  const d = raw.replace(/[^\d+]/g, '');
  if (/^\+251\d{9}$/.test(d)) return d;
  if (/^00251\d{9}$/.test(d)) return '+' + d.slice(2);
  if (/^251\d{9}$/.test(d)) return '+' + d;
  if (/^0[1-9]\d{8}$/.test(d)) return '+251' + d.slice(1);
  return null;
}

function extract(html, pageUrl) {
  const out = { phones: new Set(), emails: new Set(), social: new Set(), address: null, stars: null, links: [] };
  // JSON-LD (schema.org Hotel / LodgingBusiness / LocalBusiness)
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch (e) { continue; }
    const stack = [].concat(j['@graph'] || j);
    while (stack.length) {
      const n = stack.pop();
      if (!n || typeof n !== 'object') continue;
      if (Array.isArray(n)) { stack.push(...n); continue; }
      if (n.telephone) for (const t of [].concat(n.telephone)) { const p = phoneNorm(String(t)); if (p) out.phones.add(p); }
      if (n.email) out.emails.add(String(n.email).replace(/^mailto:/i, '').toLowerCase());
      if (n.address && typeof n.address === 'object' && !out.address) {
        const a = n.address, s = [a.streetAddress, a.addressLocality, a.addressRegion].filter(Boolean).join(', ');
        if (s) out.address = s;
      } else if (typeof n.address === 'string' && !out.address) out.address = n.address;
      const sr = n.starRating && (n.starRating.ratingValue || n.starRating);
      if (sr && !out.stars && /^[1-5]$/.test(String(sr))) out.stars = +sr;
      if (n.sameAs) for (const s of [].concat(n.sameAs)) out.social.add(String(s));
      for (const v of Object.values(n)) if (v && typeof v === 'object') stack.push(v);
    }
  }
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) { const p = phoneNorm(decode(decodeURIComponent(m[1]))); if (p) out.phones.add(p); }
  for (const m of html.matchAll(/href=["']mailto:([^"'?]+)/gi)) out.emails.add(decode(decodeURIComponent(m[1])).trim().toLowerCase());
  // Visible numbers written as +251 ... or 09xx / 01xx
  const text = decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '));
  for (const m of text.matchAll(/(?:\+|00)?251[\s.\-()]*\d(?:[\s.\-()]*\d){8}|\b0[19]\d(?:[\s.\-]*\d){7}\b|\b011(?:[\s.\-]*\d){7}\b/g)) { const p = phoneNorm(m[0]); if (p) out.phones.add(p); }
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) out.emails.add(m[0].toLowerCase());
  for (const m of html.matchAll(/href=["'](https?:\/\/(?:www\.)?(?:facebook|instagram|twitter|x|linkedin|youtube|tiktok|t)\.(?:com|me)\/[^"'#?\s]+)/gi)) out.social.add(m[1]);
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (/contact|reach us|find us|get in touch|about/i.test(m[2].replace(/<[^>]+>/g, ' ') + ' ' + m[1])) {
      try { out.links.push(new URL(decode(m[1]), pageUrl).href); } catch (e) { /* bad link */ }
    }
  }
  // Drop image-like "emails" such as logo@2x.png
  for (const e of [...out.emails]) if (/\.(png|jpe?g|gif|svg|webp)$/i.test(e) || /^(you|name|user|email|example)@/.test(e) || /(sentry|wixpress|example)\./.test(e)) out.emails.delete(e);
  return out;
}

let OPT;
async function collectOne(p) {
  const rec = { id: p.id, title: p.title, website: p.website, fetched: new Date().toISOString(), status: 'ok', pages: [] };
  let start;
  try { start = new URL(/^https?:/i.test(p.website) ? p.website : 'http://' + p.website); } catch (e) { return { ...rec, status: 'bad-url' }; }
  if (SKIP_HOSTS.test(start.hostname + '.')) return { ...rec, status: 'skipped-third-party-host' };
  const facts = { phones: new Set(), emails: new Set(), social: new Set(), address: null, stars: null };
  const seen = new Set();
  let queue = [start.href], pages = 0, firstFail = null;
  while (queue.length && pages < 2) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    if (!(await allowed(url))) { rec.pages.push({ url, note: 'blocked-by-robots' }); if (!pages) { rec.status = 'blocked-by-robots'; break; } continue; }
    const r = await get(url);
    await sleep(OPT.delay);
    if (!r.ok) { rec.pages.push({ url, note: String(r.status) }); firstFail = firstFail || String(r.status); continue; }
    pages++;
    rec.pages.push({ url: r.url, note: 'ok' });
    const x = extract(r.text, r.url);
    x.phones.forEach((v) => facts.phones.add(v)); x.emails.forEach((v) => facts.emails.add(v)); x.social.forEach((v) => facts.social.add(v));
    facts.address = facts.address || x.address; facts.stars = facts.stars || x.stars;
    if (pages === 1) {
      const same = x.links.filter((l) => { try { return new URL(l).hostname === new URL(r.url).hostname; } catch (e) { return false; } });
      const contact = same.find((l) => /contact/i.test(l)) || same[0];
      if (contact) queue.push(contact);
    }
  }
  if (!pages && rec.status === 'ok') rec.status = 'unreachable:' + (firstFail || 'unknown');
  rec.phones = [...facts.phones].slice(0, 8);
  rec.emails = [...facts.emails].slice(0, 5);
  rec.social = [...facts.social].slice(0, 6);
  rec.address = facts.address; rec.stars = facts.stars;
  return rec;
}

async function main() {
  OPT = args();
  const src = JSON.parse(fs.readFileSync(OPT.file || path.join(DATA, 'ethiopia.json'), 'utf8'));
  const out = fs.existsSync(OUT) && !OPT.file ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { note: 'Facts collected from hotels\' own websites by tools/collect-websites.js', results: {} };
  const outFile = OPT.file ? OPT.file.replace(/\.json$/, '') + '.facts.json' : OUT;
  let todo = src.places.filter((p) => p.website && (!OPT.id || p.id === OPT.id) && (OPT.refresh || !out.results[p.id]));
  if (OPT.towns) todo = todo.filter((p) => OPT.towns.includes(p.city));
  // Order: town order first (Addis Ababa, Bahir Dar...), then bigger and higher-star places.
  const rank = (p) => { const t = OPT.towns ? OPT.towns.indexOf(p.city) : POPULAR.indexOf(p.city); return t < 0 ? 99 : t; };
  todo.sort((a, b) => rank(a) - rank(b) || (b.stars || 0) - (a.stars || 0) || (b.rooms || 0) - (a.rooms || 0));
  todo = todo.slice(0, OPT.limit);
  console.log(`${todo.length} websites to collect (delay ${OPT.delay} ms).`);
  let i = 0;
  for (const p of todo) {
    const r = await collectOne(p);
    out.results[p.id] = r;
    out.updated = new Date().toISOString();
    fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
    console.log(`[${++i}/${todo.length}] ${p.title}: ${r.status}` + (r.status === 'ok' ? `, ${r.phones.length} phones, ${r.emails.length} emails` : ''));
  }
  const all = Object.values(out.results);
  const ok = all.filter((r) => r.status === 'ok');
  console.log(`Done. ${ok.length} of ${all.length} sites gave facts; ${ok.filter((r) => r.phones.length).length} with a phone, ${ok.filter((r) => r.emails.length).length} with an email. Saved ${path.relative(process.cwd(), outFile)}.`);
}
main().catch((e) => { console.error(e); process.exit(1); });
