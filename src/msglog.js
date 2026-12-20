// لوق حذف رسالة / تعديل رسالة / حذف صورة (مع إظهار الصورة). يحتاج Message Content Intent عشان يشوف النص
const { AttachmentBuilder, AuditLogEvent } = require('discord.js');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { sendLog, target, isLogChannel } = require('./logsend');
const db = require('./db');

const cache = new Map();           // id -> {author, channelId, content, files:[{name,buf}], at}
let bytes = 0;
const MAXB = 60 * 1024 * 1024, MAXN = 4000;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function trim() {
  while ((cache.size > MAXN || bytes > MAXB) && cache.size) {
    const [k, v] = cache.entries().next().value;
    bytes -= v.files.reduce((s, f) => s + f.buf.length, 0); cache.delete(k);
  }
}

async function onCreate(m) {
  if (!m.guildId || m.author?.bot || isLogChannel(m.guildId, m.channelId)) return;
  const entry = { author: { id: m.author.id, tag: m.author.username }, channelId: m.channelId, content: m.content || '', files: [], at: Date.now() };
  cache.set(m.id, entry);
  for (const a of [...m.attachments.values()].slice(0, 4)) {
    if (!a.contentType?.startsWith('image/') || a.size > 8 * 1024 * 1024) continue;
    try {
      const buf = Buffer.from(await (await fetch(a.url)).arrayBuffer());
      const ext = (a.name || 'img.png').split('.').pop().slice(0, 5);
      entry.files.push({ name: `img${entry.files.length}.${ext}`, buf }); bytes += buf.length;
    } catch { /* تجاهل */ }
  }
  trim();
}

async function deleter(guild, authorId, channelId) {
  try {
    await new Promise(r => setTimeout(r, 1000));
    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 5 });
    const e = logs.entries.find(x => Date.now() - x.createdTimestamp < 6000 && x.target?.id === authorId && x.extra?.channel?.id === channelId);
    return e?.executor || null;
  } catch { return null; }
}

async function onDelete(m) {
  if (!m.guildId || isLogChannel(m.guildId, m.channelId)) return;
  const e = cache.get(m.id);
  const author = e?.author || (m.author && !m.author.bot ? { id: m.author.id, tag: m.author.username } : null);
  if (!author) return;
  if (m.author?.bot) return;
  const guild = m.guild || (m.client.guilds.cache.get(m.guildId)); if (!guild) return;
  const content = e?.content ?? m.content ?? '';
  const files = e?.files || [];
  if (e) { bytes -= files.reduce((s, f) => s + f.buf.length, 0); cache.delete(m.id); }
  const by = await deleter(guild, author.id, m.channelId);
  const hasImg = files.length > 0;
  const key = hasImg && (await target(guild, 'msgimage')) ? 'msgimage' : 'msgdelete';
  const c = ui.box({
    title: `${E(hasImg ? 'image' : 'trash')} ${hasImg ? 'حذف صورة' : 'حذف رسالة'}`,
    body: [
      `**الكاتب:** <@${author.id}> (${author.tag})`, `**الروم:** <#${m.channelId}>`, `**الحاذف:** ${by ? `<@${by.id}>` : 'الكاتب نفسه أو غير معروف'}`,
      `**الوقت:** <t:${Math.floor(Date.now() / 1000)}:F>`,
      content ? `**المحتوى:**\n${cut(content, 1500)}` : (e ? '' : '**المحتوى:** غير متاح (الرسالة قديمة أو Message Content Intent مو مفعّل)'),
    ].filter(Boolean).join('\n'),
    images: files.map(f => `attachment://${f.name}`), footer: BRAND,
  });
  await sendLog(guild, key, ui.msg(c, { files: files.map(f => new AttachmentBuilder(f.buf, { name: f.name })) }));
}

async function onUpdate(o, n) {
  if (!n.guildId || n.author?.bot || isLogChannel(n.guildId, n.channelId)) return;
  const e = cache.get(n.id);
  const before = e?.content ?? o.content ?? '', after = n.content ?? '';
  if (before === after || (!before && !after)) return;
  if (e) e.content = after;
  const guild = n.guild || n.client.guilds.cache.get(n.guildId); if (!guild) return;
  const c = ui.box({
    title: `${E('rename')} تعديل رسالة`,
    body: [
      `**الكاتب:** <@${n.author?.id || e?.author.id}>`, `**الروم:** <#${n.channelId}> • [الرسالة](https://discord.com/channels/${n.guildId}/${n.channelId}/${n.id})`,
      `**قبل:**\n${before ? cut(before, 900) : '(غير متاح)'}`, `**بعد:**\n${cut(after, 900)}`,
    ].join('\n'),
    footer: BRAND,
  });
  await sendLog(guild, 'msgedit', ui.msg(c));
}

module.exports = { onCreate, onDelete, onUpdate };
