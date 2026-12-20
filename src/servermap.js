// خريطة السيرفر: تشرح كل روم تبيه، وتتحدث لحالها لما تضيف أو تحذف
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');

const say = (i, t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));
const MAXC = 3400;

const iconOf = ch => (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice ? 'speaker'
  : ch.type === ChannelType.GuildAnnouncement ? 'bell' : ch.type === ChannelType.GuildForum ? 'doc' : 'chat');

function build(guild, g) {
  const items = Object.entries(g.map.entries).map(([id, d]) => ({ ch: guild.channels.cache.get(id), d })).filter(x => x.ch);
  const groups = new Map();
  for (const it of items) {
    const key = it.ch.parentId || '_none';
    if (!groups.has(key)) groups.set(key, { name: it.ch.parent?.name || 'عام', pos: it.ch.parent?.position ?? -1, list: [] });
    groups.get(key).list.push(it);
  }
  const sorted = [...groups.values()].sort((a, b) => a.pos - b.pos);
  const chunks = []; let cur = '';
  const flush = () => { if (cur.trim()) chunks.push(cur.trim()); cur = ''; };
  for (const grp of sorted) {
    grp.list.sort((a, b) => a.ch.position - b.ch.position);
    let head = `### ${grp.name}\n`;
    if (cur.length + head.length > MAXC) flush();
    cur += head;
    for (const it of grp.list) {
      const line = `${E(iconOf(it.ch))} <#${it.ch.id}> — ${it.d}\n`;
      if (cur.length + line.length > MAXC) { flush(); cur += `### ${grp.name} (تابع)\n`; }
      cur += line;
    }
    cur += '\n';
  }
  flush();
  if (!chunks.length) chunks.push('ما فيه شرح للرومات بعد. استخدم `/map add`.');
  return chunks.map((body, n) => ui.msg(ui.box({
    title: n === 0 ? (g.map.title || 'Server Map') : undefined, body, image: n === 0 ? g.map.image || undefined : undefined,
    footer: `${BRAND} • ${guild.name}`,
  })));
}

async function refresh(guild) {
  const g = db.guild(guild.id), m = g.map;
  if (!m.channelId) return false;
  const ch = await guild.channels.fetch(m.channelId).catch(() => null);
  if (!ch) return false;
  const payloads = build(guild, g);
  if (payloads.length === m.msgs.length) {
    try {
      for (let n = 0; n < payloads.length; n++) await (await ch.messages.fetch(m.msgs[n])).edit(payloads[n]);
      return true;
    } catch { /* نرسلها من جديد */ }
  }
  for (const id of m.msgs) await ch.messages.delete(id).catch(() => {});
  m.msgs = [];
  for (const p of payloads) m.msgs.push((await ch.send(p)).id);
  db.save();
  return true;
}

async function command(i) {
  const g = db.guild(i.guildId), sub = i.options.getSubcommand();

  if (sub === 'list') {
    const t = Object.entries(g.map.entries).map(([id, d]) => `<#${id}> — ${d.slice(0, 80)}`).join('\n') || 'ما فيه شرح.';
    return i.reply(ui.msg(ui.box({ title: 'Map entries', body: t.slice(0, 3500), footer: BRAND }), { eph: true }));
  }
  if (sub === 'publish') {
    const ch = i.options.getChannel('channel');
    g.map.title = i.options.getString('title') || g.map.title || 'Server Map';
    const img = i.options.getString('image'); if (img) g.map.image = img;
    if (g.map.channelId && g.map.channelId !== ch.id) {
      const old = await i.guild.channels.fetch(g.map.channelId).catch(() => null);
      for (const id of g.map.msgs) await old?.messages.delete(id).catch(() => {});
      g.map.msgs = [];
    }
    g.map.channelId = ch.id; db.save();
    await i.deferReply({ flags: ui.EPH });
    await refresh(i.guild);
    return i.editReply(`${E('check')} تم نشر الخريطة في ${ch}. تتحدث تلقائياً مع أي تعديل.`);
  }

  const ch = i.options.getChannel('channel');
  if (sub === 'remove') {
    if (!g.map.entries[ch.id]) return say(i, 'هذا الروم ما له شرح.', false);
    delete g.map.entries[ch.id]; db.save();
    await refresh(i.guild);
    return say(i, `تم حذف شرح ${ch} من الخريطة.`);
  }
  // add
  const t = new TextInputBuilder().setCustomId('d').setLabel(`شرح الروم (${ch.name})`.slice(0, 45)).setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(300);
  if (g.map.entries[ch.id]) t.setValue(g.map.entries[ch.id]);
  return i.showModal(new ModalBuilder().setCustomId(`m:add:${ch.id}`).setTitle('شرح الروم').addComponents(new ActionRowBuilder().addComponents(t)));
}

async function handle(i) {
  if (!i.isModalSubmit()) return;
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return say(i, 'ما عندك صلاحية.', false);
  const cid = i.customId.split(':')[2], g = db.guild(i.guildId);
  g.map.entries[cid] = i.fields.getTextInputValue('d').trim(); db.save();
  const live = g.map.channelId;
  await say(i, `تمت إضافة شرح <#${cid}>.${live ? ' جاري تحديث الخريطة...' : ' انشر الخريطة بـ `/map publish`.'}`);
  if (live) await refresh(i.guild);
}

module.exports = { command, handle, refresh };
