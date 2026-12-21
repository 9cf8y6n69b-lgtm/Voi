// أرشيف: رد على رسالة واكتب "ارشيف" (أو آيدي الرسالة/رابطها + ارشيف) والبوت يحفظها في روم الأرشيف كرسالة أو ملف
const { AttachmentBuilder, PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { norm } = require('./textutil');

const AR = gid => { const g = db.guild(gid); g.archive ||= {}; const a = g.archive; a.mode ||= 'message'; a.roles ||= []; a.done ||= {}; return a; };
const WORDS = new Set(['ارشيف', 'archive']);
const LINK = /discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)/;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

async function grab(msg) {
  const files = []; let total = 0, k = 0;
  for (const a of msg.attachments.values()) {
    if (a.size > 12 * 1024 * 1024 || total + a.size > 22 * 1024 * 1024) continue;
    try {
      const buf = Buffer.from(await (await fetch(a.url)).arrayBuffer()); total += buf.length;
      const image = !!a.contentType?.startsWith('image/');
      const ext = ((a.name || '').split('.').pop() || 'bin').replace(/[^\w]/g, '').slice(0, 6) || 'bin';
      files.push({ name: `${image ? 'img' : 'file'}${k++}.${ext}`, orig: a.name || `file${k}`, buf, image });
    } catch { /* نتجاوزه */ }
  }
  return files;
}

function asText(msg, by) {
  const L = [
    `الأرشيف — ${new Date().toISOString()}`, `رقم الرسالة: ${msg.id}`, `الكاتب: ${msg.author?.username} (${msg.author?.id})`,
    `الروم: #${msg.channel?.name} (${msg.channelId})`, `وقت الإرسال: ${msg.createdAt.toISOString()}`, `الرابط: ${msg.url}`,
    `أرشفها: ${by.username} (${by.id})`, '', '--- المحتوى ---', msg.content || '(بدون نص)',
  ];
  if (msg.embeds.length) { L.push('', '--- Embeds ---'); for (const e of msg.embeds) L.push([e.title, e.description].filter(Boolean).join(' — ') || '(embed)'); }
  if (msg.attachments.size) { L.push('', '--- المرفقات ---'); for (const a of msg.attachments.values()) L.push(`${a.name} (${a.size} bytes) ${a.url}`); }
  return L.join('\n');
}

async function archiveMessage(guild, msg, by) {
  const cfg = AR(guild.id);
  if (!cfg.channel) throw new Error('ما فيه روم أرشيف. استخدم /archive channel أو الداشبورد.');
  const dest = await guild.channels.fetch(cfg.channel).catch(() => null);
  if (!dest?.send) throw new Error('روم الأرشيف غير موجود.');
  if (cfg.done[msg.id]) throw new Error('هذي الرسالة مؤرشفة من قبل.');
  if (msg.partial) msg = await msg.fetch();
  const files = await grab(msg);

  if (cfg.mode === 'message' || cfg.mode === 'both') {
    const imgs = files.filter(f => f.image), others = files.filter(f => !f.image);
    const c = ui.box({
      title: `${E('box')} أرشيف رسالة`,
      body: [
        `**الكاتب:** <@${msg.author.id}> (${msg.author.username})`, `**الروم:** <#${msg.channelId}>`,
        `**الإرسال:** <t:${Math.floor(msg.createdTimestamp / 1000)}:F>`, `**الرابط:** [الرسالة الأصلية](${msg.url})`, `**أرشفها:** <@${by.id}>`,
        '', msg.content ? cut(msg.content, 2500) : '*(بدون نص)*',
        msg.embeds.length ? `\n-# يحتوي ${msg.embeds.length} embed` : '',
      ].filter(x => x !== '').join('\n'),
      images: imgs.map(f => `attachment://${f.name}`), footer: `${BRAND} • ${msg.id}`,
    });
    await dest.send({ ...ui.msg(c, { files: imgs.map(f => new AttachmentBuilder(f.buf, { name: f.name })) }), allowedMentions: { parse: [] } });
    if (others.length) await dest.send({ content: `ملفات الرسالة المؤرشفة \`${msg.id}\`:`, files: others.map(f => new AttachmentBuilder(f.buf, { name: f.orig })), allowedMentions: { parse: [] } });
  }
  if (cfg.mode === 'file' || cfg.mode === 'both') {
    await dest.send({
      content: `أرشيف رسالة \`${msg.id}\` من <@${msg.author.id}>`,
      files: [new AttachmentBuilder(Buffer.from(asText(msg, by), 'utf8'), { name: `archive-${msg.id}.txt` }), ...files.map(f => new AttachmentBuilder(f.buf, { name: f.orig }))],
      allowedMentions: { parse: [] },
    });
  }
  cfg.done[msg.id] = Date.now();
  const ids = Object.keys(cfg.done); if (ids.length > 800) for (const k of ids.slice(0, ids.length - 800)) delete cfg.done[k];
  db.save();
  return dest;
}

const canArchive = (member, cfg) => member.permissions.has(P.ManageMessages) || cfg.roles.some(r => member.roles.cache.has(r));

async function onMessage(client, m) {
  if (!m.guildId || m.author.bot || !m.content || m.content.length > 160) return;
  const raw = m.content.trim(), link = raw.match(LINK);
  const toks = norm(link ? raw.replace(/https?:\/\/\S+/g, '') : raw).split(' ').filter(Boolean);
  if (!toks.some(t => WORDS.has(t))) return;
  const rest = toks.filter(t => !WORDS.has(t));
  const idTok = rest.find(t => /^\d{17,20}$/.test(t));
  if (rest.length > (idTok ? 1 : 0)) return;             // الكلمة + (آيدي اختياري) فقط، عشان ما يشتغل بالدردشة العادية
  const cfg = AR(m.guildId);
  if (!m.member || !canArchive(m.member, cfg)) return;
  let target = null;
  try {
    if (link && link[1] === m.guildId) target = await (await m.guild.channels.fetch(link[2])).messages.fetch(link[3]);
    else if (idTok) target = await m.channel.messages.fetch(idTok);
    else if (m.reference?.messageId) target = await m.fetchReference();
  } catch { return m.reply({ content: '⚠ ما لقيت الرسالة.', allowedMentions: { repliedUser: false } }).catch(() => {}); }
  if (!target) return;
  try { await archiveMessage(m.guild, target, m.author); await m.react('✅').catch(() => {}); }
  catch (e) { m.reply({ content: `⚠ ${e.message}`, allowedMentions: { repliedUser: false } }).catch(() => {}); }
}

/* ---------- الأوامر ---------- */
async function command(i) {
  const cfg = AR(i.guildId), sub = i.options.getSubcommand();
  const say = (t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));
  const MODE = { message: 'رسالة', file: 'ملف', both: 'رسالة + ملف' };
  if (sub === 'channel') { cfg.channel = i.options.getChannel('channel').id; db.save(); return say(`روم الأرشيف: <#${cfg.channel}>`); }
  if (sub === 'mode') { cfg.mode = i.options.getString('mode'); db.save(); return say(`شكل الأرشيف: **${MODE[cfg.mode]}**`); }
  if (sub === 'role') {
    const r = i.options.getRole('role');
    cfg.roles = i.options.getBoolean('remove') ? cfg.roles.filter(x => x !== r.id) : [...new Set([...cfg.roles, r.id])]; db.save();
    return say(`الرتب المسموح لها بالأرشفة: ${cfg.roles.map(x => `<@&${x}>`).join(' ') || '— (صلاحية إدارة الرسائل فقط)'}`);
  }
  if (sub === 'save') {
    await i.deferReply({ flags: ui.EPH });
    try {
      const ch = i.options.getChannel('channel') || i.channel;
      const msg = await ch.messages.fetch(i.options.getString('message_id').trim());
      await archiveMessage(i.guild, msg, i.user);
      return i.editReply(`${E('check')} تمت الأرشفة في <#${cfg.channel}>.`);
    } catch (e) { return i.editReply(`${E('cross')} ${e.message}`); }
  }
  return i.reply(ui.msg(ui.box({
    title: `${E('box')} الأرشيف`,
    body: `**الروم:** ${cfg.channel ? `<#${cfg.channel}>` : 'غير محدد'}\n**الشكل:** ${MODE[cfg.mode]}\n**الرتب المسموحة:** ${cfg.roles.map(x => `<@&${x}>`).join(' ') || 'إدارة الرسائل فقط'}\n\nالطريقة: رد على الرسالة واكتب **ارشيف**، أو اكتب **ارشيف** مع آيدي الرسالة أو رابطها.`,
    footer: BRAND,
  }), { eph: true }));
}

module.exports = { onMessage, command, archiveMessage, AR };
