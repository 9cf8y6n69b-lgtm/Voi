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
const jail = require('./jail');
const eco = require('./eco');
const modact = require('./modactions');
const voiceSys = require('./voice');
const top = require('./top');
const archive = require('./archive');
const rolecmd = require('./rolecmd');
const autoreply = require('./autoreply');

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
  const names = new Map();
  async function nameOf(g, uid) {
    const k = g.id + uid; if (names.has(k)) return names.get(k);
    let n = uid;
    try { n = (await g.members.fetch(uid)).displayName; } catch { try { n = (await client.users.fetch(uid)).username; } catch { /* مجهول */ } }
    names.set(k, n); return n;
  }

  async function api(req, res, url, p) {
    const PASS = process.env.DASHBOARD_PASSWORD;
    if (p === '/api/status') return json(res, 200, { enabled: !!PASS });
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
        hosted: host.list(), jailed: all.reduce((s, g) => s + Object.keys(g.jail?.prisoners || {}).length, 0), ecoUsers: Object.keys(eco.G(client.guilds.cache.first()?.id || '0').users).length, social: subs.length, socialErrors: subs.filter(s => s.err).length,
        backups: backup.list().slice(0, 1),
      });
    }

    if (p === '/api/guild') {
      const g = guildOf(q.id), list = types => g.channels.cache.filter(c => types.includes(c.type)).map(c => ({ id: c.id, name: c.name }));
      return json(res, 200, {
        channels: list([ChannelType.GuildText, ChannelType.GuildAnnouncement]),
        voices: list([ChannelType.GuildVoice, ChannelType.GuildStageVoice]),
        categories: list([ChannelType.GuildCategory]),
        logChannels: list([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum]),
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
    /* الضبط (بديل الأوامر) */
    const LOGKEYS = ['join', 'leave', 'move', 'mute', 'deafen', 'room', 'trust', 'mod', 'jail', 'violation', 'msgdelete', 'msgedit', 'msgimage'];
    if (p === '/api/config' && req.method === 'GET') {
      const g = guildOf(q.guild), d = db.guild(g.id), es = eco.G(g.id), ec = es.cfg, jj = d.jail || {}, md = modact.M(g.id), ar = d.archive || {};
      const music = await Promise.all((d.settings.musicBots || []).map(async id => ({ id, name: await nameOf(g, id) })));
      return json(res, 200, {
        voice: { creator: d.voice.creator || '', category: d.voice.category || '' },
        logs: Object.fromEntries(LOGKEYS.map(k => [k, d.logs[k] || ''])),
        report: { channel: d.settings.reportChannel || '', role: d.settings.reportRole || '' },
        prefix: { value: d.settings.prefix ?? '-', mode: d.settings.prefixMode || 'prefix' },
        eco: { streakChannel: ec.streakChannel || '', restoreBase: ec.restoreBase, restorePer: ec.restorePer, chatPts: ec.chatPts, chatCooldown: ec.chatCooldown, chatCap: ec.chatCap, voicePts: ec.voicePts, voiceCap: ec.voiceCap },
        jail: { configured: !!(jj.roleId && jj.voiceId && jj.textId), quran: jj.quran || '', durations: (jj.durations || ['30m', '2h', '6h', '1d']).join(','), immune: jj.immune || [], keep: jj.keep || [] },
        mod: { warnRoles: md.warnRoles || [] }, music, shopLog: es.shop.logChannel || '',
        archive: { channel: ar.channel || '', mode: ar.mode || 'message', roles: ar.roles || [] },
        rolecmds: Object.values(d.rolecmd?.cmds || {}),
      });
    }
    if (p === '/api/config' && req.method === 'POST') {
      const g = guildOf(body.guild), d = db.guild(g.id);
      const chan = id => { if (!id) return null; if (!g.channels.cache.has(id)) throw new Error('الروم غير موجود'); return id; };
      const rl = id => { if (!id) return null; if (!g.roles.cache.has(id)) throw new Error('الرتبة غير موجودة'); return id; };
      const jj = (d.jail ||= {}); jj.immune ||= []; jj.keep ||= [];
      switch (body.section) {
        case 'voice':
          d.voice.creator = chan(body.creator); d.voice.category = chan(body.category); db.save();
          if (body.panel) await g.channels.cache.get(chan(body.panel)).send(voiceSys.panelPayload(g));
          break;
        case 'logs': {
          if (!LOGKEYS.includes(body.key)) throw new Error('نوع لوق غير صحيح');
          const c = chan(body.channel); if (c) d.logs[body.key] = c; else delete d.logs[body.key];
          delete d.logs.threads[body.key]; db.save(); break;
        }
        case 'report': d.settings.reportChannel = chan(body.channel); d.settings.reportRole = rl(body.role); db.save(); break;
        case 'prefix': {
          if (!['prefix', 'none', 'both'].includes(body.mode)) throw new Error('وضع غير صحيح');
          d.settings.prefix = String(body.value ?? '').trim().slice(0, 5); d.settings.prefixMode = body.mode; db.save(); break;
        }
        case 'eco': {
          const c = eco.G(g.id).cfg;
          for (const k of ['restoreBase', 'restorePer', 'chatPts', 'chatCooldown', 'chatCap', 'voicePts', 'voiceCap']) {
            if (body[k] === undefined || body[k] === '') continue;
            const n = parseInt(body[k]); if (!(n >= 0)) throw new Error('رقم غير صحيح: ' + k); c[k] = n;
          }
          if (body.streakChannel !== undefined) c.streakChannel = chan(body.streakChannel);
          eco.touch(); break;
        }
        case 'top': await top.publish(client, g, g.channels.cache.get(chan(body.channel))); break;
        case 'jail-setup': await jail.setup(g); break;
        case 'jail': {
          if (body.quran) jj.quran = String(body.quran).trim();
          if (body.durations) {
            const list = String(body.durations).split(/[,\s]+/).filter(Boolean);
            if (!list.length || list.some(x => !bans.parse(x) || Number.isNaN(bans.parse(x)))) throw new Error('صيغة المدد غير صحيحة (مثال: 30m,2h,6h,1d)');
            jj.durations = list;
          }
          for (const k of ['immune', 'keep']) {
            if (body[k + 'Add']) { const r = rl(body[k + 'Add']); if (!jj[k].includes(r)) jj[k].push(r); }
            if (body[k + 'Remove']) jj[k] = jj[k].filter(x => x !== body[k + 'Remove']);
          }
          db.save(); break;
        }
        case 'mod': modact.M(g.id).warnRoles = [body.l1, body.l2, body.l3].map(rl).filter(Boolean); db.save(); break;
        case 'music': {
          if (!/^\d{15,22}$/.test(body.id || '')) throw new Error('آيدي غير صحيح');
          const st = d.settings; st.musicBots ||= [];
          st.musicBots = body.action === 'remove' ? st.musicBots.filter(x => x !== body.id) : [...new Set([...st.musicBots, body.id])]; db.save(); break;
        }
        case 'shoplog': eco.G(g.id).shop.logChannel = chan(body.channel); eco.touch(); break;
        case 'archive': {
          const a = archive.AR(g.id);
          if (body.channel !== undefined) a.channel = chan(body.channel);
          if (body.mode) { if (!['message', 'file', 'both'].includes(body.mode)) throw new Error('شكل غير صحيح'); a.mode = body.mode; }
          if (body.roleAdd) a.roles = [...new Set([...a.roles, rl(body.roleAdd)])];
          if (body.roleRemove) a.roles = a.roles.filter(x => x !== body.roleRemove);
          db.save(); break;
        }
        case 'rolecmd-add': rolecmd.add(g.id, { word: body.word, roleId: rl(body.role), reply: body.reply, removeWord: body.removeWord, allowed: [rl(body.allowed)].filter(Boolean) }); break;
        case 'rolecmd-remove': rolecmd.remove(g.id, body.id); break;
        default: throw new Error('قسم غير معروف');
      }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/autoreply') {
      const g = guildOf(req.method === 'GET' ? q.guild : body.guild);
      if (req.method === 'POST') {
        if (body.action === 'remove') { autoreply.remove(g.id, body.id); return json(res, 200, { ok: true }); }
        const r = body.rule || {};
        const saved = autoreply.upsert(g.id, { ...r, channels: (r.channels || []).filter(c => g.channels.cache.has(c)), roleId: r.roleId && g.roles.cache.has(r.roleId) ? r.roleId : null });
        return json(res, 200, { id: saved.id });
      }
      return json(res, 200, { rules: Object.values(autoreply.A(g.id).rules) });
    }

    /* السجن */
    if (p === '/api/jail') {
      const g = guildOf(q.guild), j = db.guild(g.id).jail || {};
      const list = await Promise.all(Object.entries(j.prisoners || {}).map(async ([id, pr]) => ({ id, name: await nameOf(g, id), remaining: pr.remaining, total: pr.total, running: !!pr.running, reason: pr.reason })));
      const off = await Promise.all(Object.entries(j.offenses || {}).sort((a, b) => b[1] - a[1]).slice(0, 8).map(async ([id, n]) => ({ id, name: await nameOf(g, id), n })));
      return json(res, 200, { configured: !!(j.roleId && j.voiceId && j.textId), prisoners: list, offenders: off });
    }
    if (p === '/api/jail/release') { await jail.release(guildOf(body.guild), body.id, { by: client.user.id, reason: 'من الداشبورد' }); return json(res, 200, { ok: true }); }

    /* النقاط */
    if (p === '/api/eco') {
      const g = guildOf(q.guild), cat = ['points', 'voice', 'chat', 'streak'].includes(q.cat) ? q.cat : 'points', s = eco.G(g.id);
      const rows = await Promise.all(eco.top(g.id, cat, 10).map(async r => ({ id: r.uid, name: await nameOf(g, r.uid), value: r.v })));
      return json(res, 200, { cat, rows, users: Object.keys(s.users).length, streakChannel: s.cfg.streakChannel ? chName(g, s.cfg.streakChannel) : null });
    }
    if (p === '/api/eco/give') {
      guildOf(body.guild); const n = parseInt(body.amount);
      if (!n) throw new Error('رقم غير صحيح');
      if (!/^\d{15,22}$/.test(body.id || '')) throw new Error('آيدي العضو غير صحيح');
      if (n > 0) eco.addPoints(body.guild, body.id, n); else { const u = eco.U(body.guild, body.id); u.points = Math.max(0, u.points + n); eco.touch(); }
      return json(res, 200, { points: eco.U(body.guild, body.id).points });
    }

    /* المتجر والمهام */
    if (p === '/api/shop') {
      const s = eco.G(guildOf(q.guild).id);
      return json(res, 200, {
        items: Object.values(s.shop.items).map(i => ({ id: i.id, name: i.name, price: i.price, type: i.type, sold: i.sold, stock: i.stock })),
        tasks: Object.values(s.tasks).map(t => ({ id: t.id, name: t.name, reward: t.reward, claims: Object.keys(t.claims || {}).length })),
      });
    }
    if (p === '/api/shop/remove') { delete eco.G(guildOf(body.guild).id).shop.items[body.id]; eco.touch(); return json(res, 200, { ok: true }); }
    if (p === '/api/task/remove') { delete eco.G(guildOf(body.guild).id).tasks[body.id]; eco.touch(); return json(res, 200, { ok: true }); }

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
