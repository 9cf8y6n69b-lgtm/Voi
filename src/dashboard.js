// داشبورد ويب: يشتغل على نفس PORT، محمي بكلمة سر (DASHBOARD_PASSWORD)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ChannelType } = require('discord.js');
const db = require('./db');
const host = require('./host');
const social = require('./social');
const backup = require('./backup');
const bans = require('./bans');
const servermap = require('./servermap');
const status = require('./status');
const shop = require('./shop');

const PAGE = path.join(__dirname, '..', 'dashboard', 'index.html');
const sessions = new Map();
const attempts = new Map();
const COOKIE = 'tl_sess';
const STREAM_URL = /^https?:\/\/(www\.|m\.)?(twitch\.tv|youtube\.com|youtu\.be)\//i;
const sha = s => crypto.createHash('sha256').update(String(s)).digest();

const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const fail = (res, code, msg) => json(res, code, { error: msg });

function cookies(req) {
  const out = {};
  for (const c of (req.headers.cookie || '').split(';')) { const [k, ...v] = c.trim().split('='); if (k) out[k] = decodeURIComponent(v.join('=')); }
  return out;
}
function session(req) {
  const t = cookies(req)[COOKIE]; const s = t && sessions.get(t);
  if (!s || s.exp < Date.now()) { if (t) sessions.delete(t); return null; }
  return s;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > 100 * 1024) { reject(new Error('الطلب كبير')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch { reject(new Error('JSON غير صحيح')); } });
  });
}

function start(client, port) {
  const guildOf = id => { const g = client.guilds.cache.get(id); if (!g) throw new Error('السيرفر غير موجود'); return g; };
  const chName = (guild, id) => guild.channels.cache.get(id)?.name || id;

  async function api(req, res, url, p) {
    const PASS = process.env.DASHBOARD_PASSWORD;
    if (!PASS) return fail(res, 503, 'الداشبورد غير مفعّل: حط DASHBOARD_PASSWORD في ملف leo');

    if (req.method === 'POST' && p === '/api/login') {
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const a = attempts.get(ip) || { n: 0, until: 0 };
      if (a.until > Date.now()) return fail(res, 429, 'محاولات كثيرة، انتظر شوي');
      const b = await readBody(req);
      if (!crypto.timingSafeEqual(sha(b.password || ''), sha(PASS))) {
        a.n++; if (a.n >= 5) { a.until = Date.now() + 10 * 60 * 1000; a.n = 0; }
        attempts.set(ip, a);
        return fail(res, 401, 'كلمة السر غلط');
      }
      attempts.delete(ip);
      const t = crypto.randomBytes(32).toString('hex');
      sessions.set(t, { exp: Date.now() + 12 * 3600 * 1000 });
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader('Set-Cookie', `${COOKIE}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}`);
      return json(res, 200, { ok: true });
    }

    if (!session(req)) return fail(res, 401, 'unauthorized');
    if (req.method === 'POST' && (req.headers['x-tl'] !== '1' || !/json/.test(req.headers['content-type'] || ''))) return fail(res, 403, 'طلب غير مسموح');
    const q = Object.fromEntries(url.searchParams);
    const body = req.method === 'POST' ? await readBody(req) : {};

    if (p === '/api/logout') { sessions.delete(cookies(req)[COOKIE]); return json(res, 200, { ok: true }); }

    if (p === '/api/me') return json(res, 200, { guilds: client.guilds.cache.map(g => ({ id: g.id, name: g.name })) });

    if (p === '/api/overview') {
      const all = Object.values(db.all());
      const subs = all.flatMap(g => g.social || []);
      return json(res, 200, {
        tag: client.user?.tag, ping: client.ws.ping, uptime: Math.floor(process.uptime()),
        guilds: client.guilds.cache.size, members: client.guilds.cache.reduce((s, g) => s + g.memberCount, 0),
        hosted: host.list(), social: subs.length, socialErrors: subs.filter(s => s.err).length,
        backups: backup.list().slice(0, 1),
      });
    }

    if (p === '/api/guild') {
      const g = guildOf(q.id);
      return json(res, 200, {
        channels: g.channels.cache.filter(c => [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type)).map(c => ({ id: c.id, name: c.name })),
        roles: g.roles.cache.filter(r => !r.managed && r.id !== g.id).map(r => ({ id: r.id, name: r.name })),
        platforms: Object.entries(social.NAMES).map(([id, name]) => ({ id, name })),
      });
    }

    /* السوشل */
    if (p === '/api/social') {
      const g = guildOf(q.guild), d = db.guild(g.id);
      return json(res, 200, d.social.map(s => ({ id: s.id, platform: s.platform, username: s.username, channel: chName(g, s.channelId), mode: s.mode, mention: s.mention?.type || 'none', err: s.err || null, lastCheck: s.lastCheck || null })));
    }
    if (p === '/api/social/add') {
      guildOf(body.guild);
      const r = await social.addSub(client, body.guild, { platform: body.platform, username: body.username, channelId: body.channel, mode: body.mode, mention: { type: body.mention || 'none', id: body.role || undefined }, message: body.message || null });
      return json(res, 200, { id: r.sub.id, found: r.found });
    }
    if (p === '/api/social/remove') {
      const d = db.guild(guildOf(body.guild).id); d.social = d.social.filter(s => s.id !== body.id); db.save();
      return json(res, 200, { ok: true });
    }
    if (p === '/api/social/test') {
      const sub = db.guild(guildOf(body.guild).id).social.find(s => s.id === body.id);
      if (!sub) return fail(res, 404, 'الحساب غير موجود');
      return json(res, 200, { kind: await social.sendTest(client, body.guild, sub) });
    }

    /* البوتات المستضافة */
    const botName = n => { if (!host.list().some(b => b.name === n)) throw new Error('البوت غير موجود'); return n; };
    if (p === '/api/bots') return json(res, 200, host.list());
    if (p === '/api/bots/logs') return json(res, 200, { lines: host.logsOf(botName(q.name)) });
    if (p === '/api/bots/stop') { await host.stop(botName(body.name)); return json(res, 200, { ok: true }); }
    if (p === '/api/bots/restart') { await host.restartSaved(botName(body.name)); return json(res, 200, { ok: true }); }

    /* الحالة */
    if (p === '/api/presence') {
      if (req.method === 'GET') return json(res, 200, { teem: host.getTeem(), targets: [{ id: '_teem', name: 'Teem Leo' }, ...host.list().filter(b => b.running).map(b => ({ id: b.name, name: b.tag || b.name }))] });
      const pr = { status: ['online', 'idle', 'dnd', 'invisible'].includes(body.status) ? body.status : 'online', type: [0, 1, 2, 3, 5].includes(Number(body.type)) ? Number(body.type) : 0, text: String(body.text || '').slice(0, 100), url: String(body.url || '').trim() };
      if (pr.type === 1 && pr.text && !STREAM_URL.test(pr.url)) throw new Error('حالة البث تحتاج رابط تويتش أو يوتيوب صحيح');
      if (body.target === '_teem') { client.user.setPresence(status.toPresence(pr)); host.setTeem(pr); }
      else { host.setPresence(botName(body.target), pr); }
      return json(res, 200, { ok: true });
    }

    /* النسخ الاحتياطي */
    if (p === '/api/backups') return json(res, 200, backup.list());
    if (p === '/api/backups/now') return json(res, 200, { ok: await backup.runNow() });
    if (p === '/api/backups/download') {
      const f = backup.filePath(q.name);
      if (!f) return fail(res, 404, 'الملف غير موجود');
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${path.basename(f)}"` });
      return fs.createReadStream(f).pipe(res);
    }

    /* الإعدادات: باندات / تعليمات / خريطة */
    if (p === '/api/settings') {
      const g = guildOf(q.guild), d = db.guild(g.id);
      return json(res, 200, {
        bans: Object.keys(d.voice.bans || {}).filter(id => bans.active(d, id)).map(id => ({ id, until: d.voice.bans[id].until, reason: d.voice.bans[id].reason })),
        sticky: Object.entries(d.sticky).map(([id, s]) => ({ id, channel: chName(g, id), title: s.title, text: s.text.slice(0, 120) })),
        map: Object.entries(d.map.entries).map(([id, t]) => ({ id, channel: chName(g, id), text: t.slice(0, 120) })),
        forms: Object.values(d.apply.forms).map(f => ({ name: f.name, title: f.title, open: f.open, questions: f.questions.length })),
        reports: Object.values(d.reports).filter(r => r.status === 'open').length,
      });
    }
    if (p === '/api/settings/unban') { bans.remove(db.guild(guildOf(body.guild).id), body.id); return json(res, 200, { ok: true }); }
    if (p === '/api/settings/sticky-remove') {
      const g = guildOf(body.guild), d = db.guild(g.id), st = d.sticky[body.id];
      if (st?.lastId) { const ch = g.channels.cache.get(body.id); await ch?.messages.delete(st.lastId).catch(() => {}); }
      delete d.sticky[body.id]; db.save(); return json(res, 200, { ok: true });
    }
    if (p === '/api/settings/map-remove') {
      const g = guildOf(body.guild), d = db.guild(g.id);
      delete d.map.entries[body.id]; db.save(); await servermap.refresh(g);
      return json(res, 200, { ok: true });
    }
    return fail(res, 404, 'غير موجود');
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:");
    try {
      const url = new URL(req.url, 'http://x'), p = url.pathname;
      if (p === '/health') return json(res, 200, { name: 'Teem Leo', status: 'ok', ready: client.isReady(), uptime: Math.floor(process.uptime()) });
      if (p.startsWith('/go/')) {
        const r = shop.redeem(decodeURIComponent(p.slice(4)));
        if (!r.ok) { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(r.error || 'رابط غير صالح'); }
        res.writeHead(302, { Location: r.url }); return res.end();
      }
      if (p.startsWith('/api/')) {
        try { return await api(req, res, url, p); }
        catch (e) { return fail(res, 400, e.message || 'خطأ'); }
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(PAGE));
    } catch (e) { console.error('[dash]', e); if (!res.headersSent) fail(res, 500, 'خطأ داخلي'); }
  });
  server.listen(port, '0.0.0.0', () => console.log(`[web] port ${port} • dashboard ${process.env.DASHBOARD_PASSWORD ? 'ON' : 'OFF (حط DASHBOARD_PASSWORD)'}`))
    .on('error', e => console.error('[web]', e.message));
}

module.exports = { start };
