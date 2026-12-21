// نظام السجن: رتبة سجين + إخفاء كل الرومات + قرآن + عداد متحرك + سجن تلقائي للمخالفين
const { AttachmentBuilder, ChannelType, PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const bans = require('./bans');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { sendLog } = require('./logsend');
const { roomCard } = require('./cards');

let V = null;
try { V = require('@discordjs/voice'); try { process.env.FFMPEG_PATH ||= require('ffmpeg-static'); } catch { /* اختياري */ } } catch { console.warn('[jail] @discordjs/voice غير مثبت — القرآن معطّل'); }

const J = gid => {
  const g = db.guild(gid); g.jail ||= {}; const j = g.jail;
  j.prisoners ||= {}; j.offenses ||= {}; j.immune ||= []; j.keep ||= [];
  j.durations ||= ['30m', '2h', '6h', '1d']; j.quran ||= 'https://server8.mp3quran.net/afs/'; j.history ||= {};
  return j;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return [d && `${d}ي`, h && `${h}س`, m && `${m}د`, (!d && !h) && `${sec}ث`].filter(Boolean).join(' ') || '0ث';
}

/* ---------- القرآن ---------- */
const SURAHS = [2, 18, 36, 55, 56, 67, 78, 1];
const quran = new Map();
const quranUrl = (j, n) => `${j.quran.replace(/\/?$/, '/')}${String(n).padStart(3, '0')}.mp3`;

function playNext(guild, st) {
  const j = J(guild.id);
  try { st.player.play(V.createAudioResource(quranUrl(j, SURAHS[st.idx++ % SURAHS.length]))); }
  catch (e) { console.error('[quran]', e.message); }
}
async function ensureQuran(guild) {
  if (!V) return;
  const j = J(guild.id); if (!j.voiceId) return;
  const ch = guild.channels.cache.get(j.voiceId); if (!ch) return;
  let st = quran.get(guild.id);
  if (!st) {
    const player = V.createAudioPlayer();
    st = { player, idx: 0 }; quran.set(guild.id, st);
    player.on(V.AudioPlayerStatus.Idle, () => playNext(guild, st));
    player.on('error', e => { console.error('[quran]', e.message); setTimeout(() => playNext(guild, st), 3000); });
  }
  const cur = V.getVoiceConnection(guild.id);
  if (cur && cur.joinConfig.channelId === ch.id) return;
  const conn = V.joinVoiceChannel({ channelId: ch.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator, selfDeaf: false });
  conn.subscribe(st.player);
  conn.on(V.VoiceConnectionStatus.Disconnected, async () => {
    try { await Promise.race([V.entersState(conn, V.VoiceConnectionStatus.Signalling, 5000), V.entersState(conn, V.VoiceConnectionStatus.Connecting, 5000)]); }
    catch { conn.destroy(); setTimeout(() => ensureQuran(guild), 5000); }
  });
  playNext(guild, st);
  syncPlayer(guild);
}
function syncPlayer(guild) {
  const st = quran.get(guild.id), j = J(guild.id), ch = guild.channels.cache.get(j.voiceId);
  if (!st || !ch) return;
  const humans = ch.members.filter(m => !m.user.bot).size;
  if (humans > 0) st.player.unpause(); else st.player.pause();
}

/* ---------- الإعداد ---------- */
async function applyOverwrites(guild, role) {
  const j = J(guild.id); let n = 0;
  for (const ch of guild.channels.cache.values()) {
    if ([j.categoryId, j.voiceId, j.textId].includes(ch.id)) continue;
    if (ch.isThread?.()) continue;
    await ch.permissionOverwrites.edit(role, { ViewChannel: false }).catch(() => {});
    n++; await sleep(350);
  }
  return n;
}

async function setup(guild) {
  const j = J(guild.id);
  const role = j.roleId && guild.roles.cache.get(j.roleId) || await guild.roles.create({ name: 'سجين', color: 0x6b7280, permissions: [], reason: 'Jail setup' });
  j.roleId = role.id;
  const hide = [{ id: guild.id, deny: [P.ViewChannel] }];
  const cat = j.categoryId && guild.channels.cache.get(j.categoryId) || await guild.channels.create({
    name: 'السجن', type: ChannelType.GuildCategory,
    permissionOverwrites: [...hide, { id: role.id, allow: [P.ViewChannel] }],
  });
  j.categoryId = cat.id;
  const voice = j.voiceId && guild.channels.cache.get(j.voiceId) || await guild.channels.create({
    name: 'روم السجن', type: ChannelType.GuildVoice, parent: cat.id,
    permissionOverwrites: [...hide, { id: role.id, allow: [P.ViewChannel, P.Connect], deny: [P.Speak, P.Stream] }],
  });
  j.voiceId = voice.id;
  const text = j.textId && guild.channels.cache.get(j.textId) || await guild.channels.create({
    name: 'تعليمات-السجن', type: ChannelType.GuildText, parent: cat.id,
    permissionOverwrites: [...hide, { id: role.id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] }],
  });
  j.textId = text.id; db.save();
  ensureQuran(guild);
  const total = guild.channels.cache.size;
  applyOverwrites(guild, role).then(n => text.send(`تم تطبيق إخفاء الرومات عن رتبة السجين على ${n} روم.`).catch(() => {})).catch(() => {});
  return { role, voice, text, total };
}
async function onChannelCreate(ch) {
  const j = J(ch.guild.id);
  if (!j.roleId || [j.categoryId, j.voiceId, j.textId].includes(ch.id) || ch.isThread?.()) return;
  await ch.permissionOverwrites.edit(j.roleId, { ViewChannel: false }).catch(() => {});
}

/* ---------- رسالة السجين (عداد متحرك بـ <t:R>) ---------- */
async function postMsg(guild, uid, p, first = false) {
  const j = J(guild.id), ch = guild.channels.cache.get(j.textId); if (!ch) return;
  const end = Math.floor((Date.now() + p.remaining) / 1000);
  const state = p.done ? `${E('check')} **تم الإفراج**`
    : p.running ? `${E('live')} **العداد شغّال** — ينتهي <t:${end}:R>`
      : `${E('clock')} **العداد متوقف** — المتبقي ${fmt(p.remaining)}\nادخل <#${j.voiceId}> وافتح السماعة عشان يكمل.`;
  const c = ui.box({
    title: `${E('lock')} سجن`,
    body: [
      `**المسجون:** <@${uid}>`, `**السبب:** ${p.reason}`, `**المدة الكلية:** ${fmt(p.total)}`, `**بواسطة:** <@${p.by}>`, '', state, '',
      '### تعليمات',
      `• ادخل روم السجن <#${j.voiceId}> واسمع القرآن.`,
      '• **لا تسوي دفن (Deafen) ولا تطلع من الروم**، لأن لو سويت دفن أو طلعت يوقف العداد.',
      '• المدة ما تنقص إلا وأنت **داخل الروم وبدون دفن**.',
    ].join('\n'),
    footer: BRAND,
  });
  const payload = ui.msg(c, { pre: `<@${uid}>` });
  let msg = p.msgId && await ch.messages.fetch(p.msgId).catch(() => null);
  if (msg) await msg.edit(payload).catch(() => {});
  else { msg = await ch.send({ ...payload, allowedMentions: { users: [uid] } }).catch(() => null); if (msg) { p.msgId = msg.id; db.save(); } }
}

/* ---------- العداد ---------- */
let ticks = 0;
async function tick(guild) {
  const j = J(guild.id); if (!j.voiceId) return;
  const now = Date.now();
  for (const [uid, p] of Object.entries(j.prisoners)) {
    const vs = guild.voiceStates.cache.get(uid);
    const inRoom = !!vs && vs.channelId === j.voiceId && !vs.selfDeaf && !vs.serverDeaf;
    const dt = p.lastTick ? now - p.lastTick : 0; p.lastTick = now;
    if (p.running && dt > 0) p.remaining -= Math.min(dt, 15000);
    const changed = p.running !== inRoom; p.running = inRoom;
    if (p.remaining <= 0) { await release(guild, uid, { by: guild.client.user.id, reason: 'انتهت المدة' }).catch(e => console.error('[jail]', e.message)); continue; }
    if (changed) { await postMsg(guild, uid, p); db.save(); }
  }
}

/* ---------- سجن / إفراج ---------- */
async function jail(guild, target, { ms, reason, by }) {
  const j = J(guild.id);
  if (!j.roleId || !j.voiceId || !j.textId) throw new Error('نظام السجن غير مفعّل. استخدم /jail setup');
  const me = await guild.members.fetchMe();
  if (target.id === guild.ownerId || target.permissions.has(P.Administrator)) throw new Error('ما يمدي تسجن أدمن أو صاحب السيرفر.');
  if (j.immune.some(r => target.roles.cache.has(r))) throw new Error('هذا العضو مستثنى من السجن.');
  if (target.roles.highest.position >= me.roles.highest.position) throw new Error('رتبة العضو أعلى من رتبة البوت.');
  const old = j.prisoners[target.id];
  const botTop = me.roles.highest.position;
  const saved = old ? old.roles : target.roles.cache.filter(r => r.id !== guild.id && r.id !== j.roleId && !r.managed && r.position < botTop).map(r => r.id);
  const stay = target.roles.cache.filter(r => r.id !== guild.id && (r.managed || r.position >= botTop || j.keep.includes(r.id))).map(r => r.id);
  await target.roles.set([...new Set([...stay, j.roleId])], `Jail: ${reason}`);
  const p = { roles: saved, remaining: ms, total: ms, reason, by, at: Date.now(), lastTick: Date.now(), running: false, msgId: old?.msgId || null };
  j.prisoners[target.id] = p;
  (j.history[target.id] ||= []).push({ at: Date.now(), ms, reason, by }); db.save();
  if (target.voice.channelId) await target.voice.setChannel(j.voiceId).catch(() => {});
  await postMsg(guild, target.id, p, true);
  ensureQuran(guild);
  sendLog(guild, 'jail', ui.msg(ui.box({
    title: `${E('lock')} تم سجن عضو`,
    body: `**العضو:** <@${target.id}>\n**المدة:** ${fmt(ms)}\n**السبب:** ${reason}\n**بواسطة:** <@${by}>\n**الرتب المسحوبة:** ${saved.map(r => `<@&${r}>`).join(' ') || '—'}`,
    footer: BRAND,
  })));
  return p;
}

async function release(guild, uid, { by, reason }) {
  const j = J(guild.id), p = j.prisoners[uid]; if (!p) throw new Error('هذا العضو مو مسجون.');
  delete j.prisoners[uid]; db.save();
  const m = await guild.members.fetch(uid).catch(() => null);
  if (m) {
    const cur = m.roles.cache.filter(r => r.id !== guild.id && r.id !== j.roleId).map(r => r.id);
    const back = p.roles.filter(id => guild.roles.cache.has(id));
    await m.roles.set([...new Set([...cur, ...back])], `Release: ${reason}`).catch(e => console.error('[jail]', e.message));
    m.send(ui.msg(ui.box({ title: `${E('check')} تم الإفراج عنك`, body: `تم الإفراج عنك في **${guild.name}**. ${reason}`, footer: BRAND }))).catch(() => {});
  }
  p.done = true; p.running = false; await postMsg(guild, uid, p);
  sendLog(guild, 'jail', ui.msg(ui.box({ title: `${E('unlock')} إفراج`, body: `**العضو:** <@${uid}>\n**السبب:** ${reason}\n**بواسطة:** <@${by}>`, footer: BRAND })));
}

/* ---------- المخالفات التلقائية ---------- */
async function violation(guild, { executor, victim, action, room, revert }) {
  try {
    const g = db.guild(guild.id), r = g.voice.rooms[room.id];
    if (!r || !executor || executor.bot || executor.id === victim.id) return;
    if (executor.id === r.owner || r.trusted.includes(executor.id)) return;
    const j = J(guild.id); if (!j.roleId) return;
    const em = await guild.members.fetch(executor.id).catch(() => null); if (!em) return;
    if (em.permissions.has(P.Administrator) || j.immune.some(x => em.roles.cache.has(x))) return;
    try { await revert?.(); } catch { /* ما قدرنا نتراجع */ }
    const n = (j.offenses[executor.id] = (j.offenses[executor.id] || 0) + 1); db.save();
    const ms = bans.parse(j.durations[Math.min(n, j.durations.length) - 1]) || 1800000;
    let p = null, err = null;
    try { p = await jail(guild, em, { ms, reason: `مخالفة: ${action} في روم مؤقت مو لك`, by: guild.client.user.id }); } catch (e) { err = e.message; }
    const png = await roomCard({
      name: room.name, createdAt: room.createdTimestamp, status: `${action} (reverted)`, statusIcon: 'alert',
      members: [...room.members.values()].map(m => ({ name: m.displayName, avatar: m.displayAvatarURL({ extension: 'png', size: 64 }), muted: m.voice.mute || m.voice.selfMute, deafened: m.voice.deaf || m.voice.selfDeaf, highlight: m.id === victim.id })),
    }).catch(() => null);
    const c = ui.box({
      title: `${E('alert')} رصد إشراف صوتي غير مصرّح`,
      body: [
        'حادثة إساءة استخدام صلاحيات تم رصدها وتفعيل الاستجابة الأمنية.', '',
        `**المنفّذ:** <@${executor.id}> (\`${executor.id}\`)`, `**الضحية:** <@${victim.id}> (\`${victim.id}\`)`,
        `**الإجراء:** ${action} (تم التراجع)`, `**الروم:** <#${room.id}>`, `**الوقت:** <t:${Math.floor(Date.now() / 1000)}:F>`,
        `**المخالفة رقم:** ${n}`, err ? `**السجن:** تعذر — ${err}` : `**مدة السجن:** ${fmt(ms)}`,
        `**الرتب المسحوبة:** ${p?.roles.map(x => `<@&${x}>`).join(' ') || '—'}`,
        `**رتب محتفظ بها:** ${j.keep.map(x => `<@&${x}>`).join(' ') || '—'}`,
      ].join('\n'),
      image: png ? 'attachment://v.png' : undefined, footer: BRAND,
    });
    await sendLog(guild, 'violation', ui.msg(c, png ? { files: [new AttachmentBuilder(png, { name: 'v.png' })] } : {}));
  } catch (e) { console.error('[guard]', e.message); }
}

/* ---------- أحداث ---------- */
function onVoice(o, n) {
  const guild = n.guild || o.guild, j = J(guild.id);
  if (!j.voiceId) return;
  if (o.channelId === j.voiceId || n.channelId === j.voiceId) syncPlayer(guild);
  if (j.prisoners[n.id]) tick(guild).catch(() => {});
}
function start(client) {
  client.once('ready', () => {
    for (const guild of client.guilds.cache.values()) ensureQuran(guild).catch(e => console.error('[quran]', e.message));
    setInterval(async () => {
      for (const guild of client.guilds.cache.values()) { await tick(guild).catch(() => {}); }
      if (++ticks % 12 === 0) db.save();
    }, 5000);
  });
}

/* ---------- الأوامر ---------- */
async function command(i) {
  const j = J(i.guildId), sub = i.options.getSubcommand();
  const say = (t, good = true, pub = false) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: !pub }));

  if (sub === 'setup') {
    await i.deferReply({ flags: ui.EPH });
    try { const r = await setup(i.guild); return i.editReply(`${E('check')} تم تجهيز السجن: ${r.voice} و ${r.text} ورتبة ${r.role}.\nجاري إخفاء الرومات عن رتبة السجين في الخلفية (ياخذ دقايق لو الروم كثير).`); }
    catch (e) { return i.editReply(`${E('cross')} ${e.message}`); }
  }
  if (sub === 'add') {
    const m = i.options.getMember('user'); if (!m) return say('العضو مو موجود بالسيرفر.', false);
    const ms = bans.parse(i.options.getString('duration'));
    if (!ms || Number.isNaN(ms)) return say('مدة غير صحيحة. مثال: `30m` أو `2h` أو `1d`.', false);
    try { await jail(i.guild, m, { ms, reason: i.options.getString('reason') || 'بدون سبب', by: i.user.id }); return say(`تم سجن <@${m.id}> لمدة **${fmt(ms)}**.`, true, true); }
    catch (e) { return say(e.message, false); }
  }
  if (sub === 'release') {
    const u = i.options.getUser('user');
    try { await release(i.guild, u.id, { by: i.user.id, reason: i.options.getString('reason') || 'إفراج يدوي' }); return say(`تم الإفراج عن <@${u.id}>.`, true, true); }
    catch (e) { return say(e.message, false); }
  }
  if (sub === 'list') {
    const t = Object.entries(j.prisoners).map(([uid, p]) => `<@${uid}> — ${p.running ? 'يعدّ' : 'متوقف'} • المتبقي ${fmt(p.remaining)} • ${p.reason}`).join('\n') || 'ما فيه سجناء.';
    return i.reply(ui.msg(ui.box({ title: 'السجناء', body: t.slice(0, 3500), footer: BRAND }), { eph: true }));
  }
  if (sub === 'history') {
    const u = i.options.getUser('user'), h = j.history[u.id] || [];
    return i.reply(ui.msg(ui.box({ title: `سوابق ${u.username}`, body: `مخالفات تلقائية: **${j.offenses[u.id] || 0}**\n` + (h.slice(-10).map(x => `<t:${Math.floor(x.at / 1000)}:d> • ${fmt(x.ms)} • ${x.reason}`).join('\n') || 'ما فيه سوابق.'), footer: BRAND }), { eph: true }));
  }
  if (sub === 'immune' || sub === 'keep') {
    const role = i.options.getRole('role'), arr = j[sub], rm = i.options.getBoolean('remove');
    if (rm) j[sub] = arr.filter(x => x !== role.id); else if (!arr.includes(role.id)) arr.push(role.id);
    db.save(); return say(`${sub === 'immune' ? 'المستثنين من السجن' : 'الرتب المحتفظ بها'}: ${j[sub].map(x => `<@&${x}>`).join(' ') || '—'}`);
  }
  if (sub === 'quran') { j.quran = i.options.getString('url'); db.save(); const st = quran.get(i.guildId); if (st) playNext(i.guild, st); return say('تم تحديث مصدر القرآن (رابط مجلد ملفات mp3 بأسماء 001.mp3 ...).'); }
  if (sub === 'durations') {
    const list = i.options.getString('list').split(/[,\s]+/).filter(Boolean);
    if (!list.length || list.some(x => !bans.parse(x) || Number.isNaN(bans.parse(x)))) return say('صيغة غير صحيحة. مثال: `30m,2h,6h,1d`', false);
    j.durations = list; db.save(); return say(`مدد المخالفات: ${list.join(' ← ')}`);
  }
}

module.exports = { start, onVoice, onChannelCreate, command, violation, jail, release, setup };
