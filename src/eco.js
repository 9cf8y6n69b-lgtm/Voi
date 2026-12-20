// النقاط + الستريك + وقت الفويس + عدد الرسائل (ملف economy.json منفصل عشان ما يثقل الإعدادات)
const fs = require('fs');
const path = require('path');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');

const FILE = path.join(__dirname, '..', 'economy.json');
let data = {};
try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
let dirty = false;
const touch = () => { dirty = true; };
function flush() { if (!dirty) return; dirty = false; try { fs.writeFileSync(FILE, JSON.stringify(data)); } catch (e) { console.error('[eco]', e.message); } }
setInterval(flush, 15000).unref?.();
process.on('exit', flush);

const DEF = { restoreBase: 50, restorePer: 5, chatPts: 1, chatCooldown: 60, chatCap: 100, voicePts: 1, voiceCap: 200 };
function G(gid) {
  const g = (data[gid] ||= {});
  g.users ||= {}; g.jobs ||= {}; g.tasks ||= {};
  g.shop ||= {}; g.shop.items ||= {}; g.shop.timed ||= []; g.shop.seq ||= 0;
  g.cfg ||= {}; for (const [k, v] of Object.entries(DEF)) if (g.cfg[k] == null) g.cfg[k] = v;
  g.cfg.milestones ||= {};
  return g;
}
function U(gid, uid) {
  const g = G(gid);
  return (g.users[uid] ||= { points: 0, voiceMs: 0, msgs: 0, streak: 0, best: 0, last: null, lost: null, freeUsed: false, shield: 0, remind: true, day: { d: null, chat: 0, voice: 0 }, lastMsg: 0 });
}
const dayStr = (off = 0) => new Date(Date.now() + 3 * 3600e3 + off * 864e5).toISOString().slice(0, 10);   // توقيت الرياض
const riyadh = () => { const d = new Date(Date.now() + 3 * 3600e3); return { h: d.getUTCHours(), m: d.getUTCMinutes() }; };
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function addPoints(gid, uid, n, kind) {
  const g = G(gid), u = U(gid, uid), today = dayStr();
  if (u.day.d !== today) u.day = { d: today, chat: 0, voice: 0 };
  if (kind === 'chat' || kind === 'voice') {
    const cap = kind === 'chat' ? g.cfg.chatCap : g.cfg.voiceCap;
    n = Math.max(0, Math.min(n, cap - u.day[kind])); u.day[kind] += n;
  }
  u.points += n; dirty = true; return n;
}
function pay(gid, uid, n) { const u = U(gid, uid); if (u.points < n) return false; u.points -= n; dirty = true; return true; }

const KEY = { points: 'points', voice: 'voiceMs', chat: 'msgs', streak: 'streak' };
const top = (gid, cat, n = 10) => Object.entries(G(gid).users).map(([uid, u]) => ({ uid, v: u[KEY[cat]] || 0 })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, n);
function rankOf(gid, cat, uid) {
  const all = Object.entries(G(gid).users).map(([id, u]) => ({ id, v: u[KEY[cat]] || 0 })).sort((a, b) => b.v - a.v);
  const k = all.findIndex(x => x.id === uid); return k < 0 ? null : k + 1;
}
const fmtVoice = ms => { const m = Math.floor(ms / 60000); return `${Math.floor(m / 60)}h ${m % 60}m`; };

/* ---------- الرسائل + الستريك ---------- */
function onMessage(client, m) {
  if (!m.guildId || m.author.bot) return;
  const g = G(m.guildId), u = U(m.guildId, m.author.id), now = Date.now();
  if (now - u.lastMsg >= g.cfg.chatCooldown * 1000) {
    u.lastMsg = now; u.msgs++; addPoints(m.guildId, m.author.id, g.cfg.chatPts, 'chat'); dirty = true;
  }
  if (g.cfg.streakChannel && m.channelId === g.cfg.streakChannel) streakHit(client, m, g, u).catch(e => console.error('[streak]', e.message));
}

const restoreCost = (g, u) => (u.freeUsed ? g.cfg.restoreBase + g.cfg.restorePer * u.lost.count : 0);
const lostValid = u => u.lost && u.lost.expires > Date.now();

async function streakHit(client, m, g, u) {
  if (m.content && m.content.trim().length < 3 && m.attachments.size === 0) return;   // رسالة قصيرة جداً ما تحسب
  const today = dayStr(), y = dayStr(-1);
  if (u.last === today) return;
  if (u.last === y) u.streak += 1;
  else if (!u.last || u.streak === 0) u.streak = 1;
  else if (u.shield > 0 && u.last === dayStr(-2)) { u.shield--; u.streak += 1; }          // الدرع يحمي يوم واحد
  else { u.lost = { count: u.streak, expires: Date.now() + 864e5 }; u.streak = 1; }      // انكسر
  u.last = today; u.best = Math.max(u.best, u.streak); dirty = true;

  let extra = '';
  const ms = g.cfg.milestones[u.streak];
  if (ms) {
    if (ms.points) addPoints(m.guildId, m.author.id, ms.points);
    if (ms.roleId) await m.member?.roles.add(ms.roleId).catch(() => {});
    extra = `\n${E('trophy')} مرحلة **${u.streak}** يوم! ${ms.points ? `+${ms.points} نقطة` : ''}`;
  }
  const rows = [];
  let note = '';
  if (lostValid(u)) {
    const cost = restoreCost(g, u);
    note = `\nخسرت ستريك **${u.lost.count}** يوم. ${cost ? `استرجاعه بـ **${cost}** نقطة` : '**استرجاعه مجاني (أول مرة)**'}`;
    rows.push(ui.row(ui.btn(`e:rs:${m.guildId}:${m.author.id}`, 'استرجاع الستريك', 'flame')));
  }
  const msg = await m.channel.send({
    ...ui.msg(ui.box({ body: `${E('flame')} ستريكك **${u.streak}** يوم${extra}${note}`, rows, footer: BRAND })),
    reply: { messageReference: m.id, failIfNotExists: false }, allowedMentions: { repliedUser: false },
  }).catch(() => null);
  if (msg) setTimeout(() => msg.delete().catch(() => {}), rows.length ? 90000 : 8000);
}

/* ---------- استرجاع / تذكير ---------- */
function restore(gid, uid) {
  const g = G(gid), u = U(gid, uid);
  if (!lostValid(u)) return { ok: false, text: 'ما عندك ستريك مفقود تقدر تسترجعه (انتهت المهلة أو ما فيه).' };
  const cost = restoreCost(g, u);
  if (cost && !pay(gid, uid, cost)) return { ok: false, text: `رصيدك ما يكفي. تحتاج **${cost}** نقطة وعندك **${u.points}**.` };
  if (!cost) u.freeUsed = true;
  const today = dayStr();
  if (u.last === today) u.streak = u.lost.count + 1;
  else { u.streak = u.lost.count; u.last = dayStr(-1); }
  u.best = Math.max(u.best, u.streak); u.lost = null; dirty = true;
  return { ok: true, text: `تم استرجاع ستريكك: **${u.streak}** يوم ${cost ? `(-${cost} نقطة)` : '(مجاناً)'}` };
}

async function dm(client, uid, payload) { const u = await client.users.fetch(uid).catch(() => null); return u?.send(payload).then(() => true).catch(() => false); }

async function jobs(client) {
  const { h, m } = riyadh(), today = dayStr();
  for (const gid of Object.keys(data)) {
    const g = G(gid); if (!g.cfg.streakChannel) continue;
    // 00:05 → فحص الانكسار
    if (h === 0 && m >= 5 && g.jobs.rollover !== today) {
      g.jobs.rollover = today;
      const broken = [];
      for (const [uid, u] of Object.entries(g.users)) {
        if (!(u.streak > 0) || !u.last || u.last >= dayStr(-1)) continue;
        if (u.shield > 0 && u.last === dayStr(-2)) { u.shield--; u.last = dayStr(-1); continue; }
        u.lost = { count: u.streak, expires: Date.now() + 864e5 }; u.streak = 0; broken.push(uid);
      }
      for (const uid of broken) {
        const u = U(gid, uid), cost = restoreCost(g, u);
        const ok = await dm(client, uid, ui.msg(ui.box({
          title: `${E('flame')} انكسر ستريكك`, body: `خسرت ستريك **${u.lost.count}** يوم.\n${cost ? `تقدر تسترجعه بـ **${cost}** نقطة` : '**استرجاعه مجاني (أول مرة)**'} خلال 24 ساعة.`,
          rows: [ui.row(ui.btn(`e:rs:${gid}:${uid}`, 'استرجاع الستريك', 'flame'))], footer: BRAND,
        })));
        if (!ok) {
          const ch = await client.channels.fetch(g.cfg.streakChannel).catch(() => null);
          ch?.send({ content: `<@${uid}> انكسر ستريكك (${u.lost.count} يوم). أرسل رسالة هنا وتطلع لك خيار الاسترجاع.`, allowedMentions: { users: [uid] } }).catch(() => {});
        }
      }
      dirty = true;
    }
    // 21:00 → تذكير
    if (h === 21 && m >= 0 && g.jobs.remind !== today) {
      g.jobs.remind = today;
      for (const [uid, u] of Object.entries(g.users)) {
        if (u.streak > 0 && u.remind && u.last === dayStr(-1)) {
          dm(client, uid, ui.msg(ui.box({ body: `${E('clock')} تذكير: ستريكك **${u.streak}** يوم ينتهي بعد 3 ساعات! أرسل رسالة في <#${g.cfg.streakChannel}>.`, rows: [ui.row(ui.btn(`e:rm:${gid}`, 'إيقاف التذكير', 'bell'))], footer: BRAND })));
        }
      }
      dirty = true;
    }
  }
}

function voiceTick(client) {
  for (const guild of client.guilds.cache.values()) {
    const g = G(guild.id), jv = require('./db').guild(guild.id).jail?.voiceId;
    for (const ch of guild.channels.cache.values()) {
      if (!ch.isVoiceBased() || ch.id === guild.afkChannelId || ch.id === jv) continue;
      const humans = ch.members.filter(x => !x.user.bot);
      for (const mb of humans.values()) {
        if (mb.voice.selfDeaf || mb.voice.serverDeaf) continue;
        const u = U(guild.id, mb.id); u.voiceMs += 60000;
        if (humans.size >= 2) addPoints(guild.id, mb.id, g.cfg.voicePts, 'voice');
      }
    }
  }
  dirty = true;
}

function start(client) {
  client.once('ready', () => {
    setInterval(() => voiceTick(client), 60000);
    setInterval(() => jobs(client).catch(e => console.error('[eco jobs]', e.message)), 60000);
  });
}

/* ---------- واجهات ---------- */
function profilePayload(gid, uid, name) {
  const u = U(gid, uid), r = c => rankOf(gid, c, uid);
  const body = [
    `**النقاط:** ${u.points.toLocaleString('en')} (ترتيب ${r('points') ?? '—'})`,
    `**الستريك:** ${u.streak} يوم (أطول: ${u.best}) • ترتيب ${r('streak') ?? '—'} ${u.shield ? `• درع ×${u.shield}` : ''}`,
    `**الفويس:** ${fmtVoice(u.voiceMs)} (ترتيب ${r('voice') ?? '—'})`,
    `**الشات:** ${u.msgs.toLocaleString('en')} رسالة (ترتيب ${r('chat') ?? '—'})`,
  ].join('\n');
  return ui.msg(ui.box({ title: `${E('trophy')} ${name || 'تفاعلي'}`, body, footer: BRAND }), { eph: true });
}

async function handle(i) {
  const [, kind, gid, uid] = i.customId.split(':');
  if (kind === 'rs') {
    if (uid && i.user.id !== uid) return i.reply(ui.msg(ui.box({ body: `${E('cross')} هذا الزر مو لك.` }), { eph: true }));
    const r = restore(gid || i.guildId, uid || i.user.id);
    const p = ui.msg(ui.box({ body: `${E(r.ok ? 'check' : 'cross')} ${r.text}` }));
    return i.guildId ? i.reply({ ...p, flags: p.flags | ui.EPH }) : i.update(p);
  }
  if (kind === 'rm') { const u = U(gid, i.user.id); u.remind = false; dirty = true; return i.update(ui.msg(ui.box({ body: `${E('check')} تم إيقاف التذكير.` }))); }
  if (kind === 'st') return i.reply(profilePayload(i.guildId, i.user.id, i.member?.displayName));
  if (kind === 'rsp') {
    const r = restore(i.guildId, i.user.id);
    return i.reply(ui.msg(ui.box({ body: `${E(r.ok ? 'check' : 'cross')} ${r.text}` }), { eph: true }));
  }
}

async function command(i) {
  const g = G(i.guildId), name = i.commandName, sub = i.options.getSubcommand(false);
  const say = (t, good = true, pub = false) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: !pub }));

  if (name === 'balance') {
    const t = i.options.getUser('user') || i.user, u = U(i.guildId, t.id);
    return i.reply(ui.msg(ui.box({ body: `${E('coin')} رصيد <@${t.id}>: **${u.points.toLocaleString('en')}** نقطة • ستريك **${u.streak}**` }), { eph: true }));
  }
  if (name === 'points') {
    const t = i.options.getUser('user'), n = i.options.getInteger('amount');
    if (sub === 'give') { addPoints(i.guildId, t.id, n); return say(`تم إعطاء <@${t.id}> **${n}** نقطة.`, true, true); }
    if (sub === 'remove') { const u = U(i.guildId, t.id); u.points = Math.max(0, u.points - n); dirty = true; return say(`تم خصم **${n}** نقطة من <@${t.id}>.`, true, true); }
    if (sub === 'set') { U(i.guildId, t.id).points = n; dirty = true; return say(`تم ضبط رصيد <@${t.id}> على **${n}**.`, true, true); }
  }
  if (name === 'eco') {
    if (sub === 'streak') { g.cfg.streakChannel = i.options.getChannel('channel').id; dirty = true; return say(`روم الستريك: <#${g.cfg.streakChannel}>`); }
    if (sub === 'streak-panel') {
      const ch = i.options.getChannel('channel');
      await ch.send(ui.msg(ui.box({
        title: `${E('flame')} الستريك`, body: 'أرسل رسالة وحدة كل يوم في روم الستريك عشان يزيد عدادك. إذا فاتك يوم ينكسر، وتقدر تسترجعه.',
        rows: [ui.row(ui.btn('e:st', 'ستريكي', 'trophy'), ui.btn('e:rsp', 'استرجاع ستريكي', 'flame'))], footer: BRAND,
      })));
      return say(`تم نشر لوحة الستريك في ${ch}.`);
    }
    if (sub === 'config') {
      const opt = i.options.getString('option'), val = i.options.getInteger('value');
      g.cfg[opt] = val; dirty = true; return say(`تم ضبط \`${opt}\` على **${val}**.`);
    }
    if (sub === 'milestone') {
      const days = i.options.getInteger('days'), pts = i.options.getInteger('points') || 0, role = i.options.getRole('role');
      g.cfg.milestones[days] = { points: pts, roleId: role?.id || null }; dirty = true;
      return say(`مرحلة ستريك **${days}** يوم: ${pts} نقطة ${role ? `+ رتبة ${role}` : ''}.`);
    }
    if (sub === 'stats') {
      const c = g.cfg;
      return i.reply(ui.msg(ui.box({ title: 'إعدادات النقاط', body: Object.entries(c).filter(([k]) => k !== 'milestones').map(([k, v]) => `\`${k}\`: ${k === 'streakChannel' ? `<#${v}>` : v}`).join('\n') + `\n\nالمراحل: ${Object.entries(c.milestones).map(([d, m]) => `${d}ي→${m.points}`).join('، ') || '—'}`, footer: BRAND }), { eph: true }));
    }
  }
}

module.exports = { G, U, touch, onMessage, start, handle, command, top, rankOf, profilePayload, addPoints, pay, dayStr, fmtVoice, all: () => data, replace: o => { for (const k of Object.keys(data)) delete data[k]; Object.assign(data, o); dirty = true; flush(); }, flush };
