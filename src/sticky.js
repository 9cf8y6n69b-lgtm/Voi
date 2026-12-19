// تعليمات ثابتة لكل روم: كل ما أحد يرسل رسالة، البوت يحذف تعليماته القديمة ويرسلها من جديد تحت
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, PermissionFlagsBits } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');

const timers = new Map();
const say = (i, t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));

const payload = st => ui.msg(ui.box({ title: st.title || undefined, body: st.text, image: st.image || undefined, footer: `${BRAND} • تعليمات الروم` }));

async function repost(client, guildId, channelId) {
  const st = db.guild(guildId).sticky[channelId];
  if (!st) return;
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (!ch?.send) return;
  if (st.lastId) await ch.messages.delete(st.lastId).catch(() => {});
  const m = await ch.send(payload(st)).catch(e => { console.error('[sticky]', e.message); return null; });
  if (m) { st.lastId = m.id; db.save(); }
}

function onMessage(client, m) {
  if (!m.guildId || m.author.id === client.user.id) return;
  if (!db.guild(m.guildId).sticky[m.channelId]) return;
  clearTimeout(timers.get(m.channelId));
  timers.set(m.channelId, setTimeout(() => repost(client, m.guildId, m.channelId), 2000));
}

async function command(i) {
  const g = db.guild(i.guildId), sub = i.options.getSubcommand();
  if (sub === 'list') {
    const t = Object.entries(g.sticky).map(([id, s]) => `<#${id}> — ${s.title ? `**${s.title}** • ` : ''}${s.text.slice(0, 60).replace(/\n/g, ' ')}…`).join('\n') || 'ما فيه تعليمات.';
    return i.reply(ui.msg(ui.box({ title: 'Sticky instructions', body: t.slice(0, 3500), footer: BRAND }), { eph: true }));
  }
  const ch = i.options.getChannel('channel');
  if (sub === 'remove') {
    const st = g.sticky[ch.id];
    if (!st) return say(i, 'هذا الروم ما فيه تعليمات.', false);
    if (st.lastId) await ch.messages.delete(st.lastId).catch(() => {});
    delete g.sticky[ch.id]; db.save();
    return say(i, `تم حذف التعليمات من ${ch}.`);
  }
  // set
  const old = g.sticky[ch.id];
  const input = (id, label, style, req, max, val) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(req).setMaxLength(max);
    if (val) t.setValue(val.slice(0, max));
    return new ActionRowBuilder().addComponents(t);
  };
  return i.showModal(new ModalBuilder().setCustomId(`k:set:${ch.id}`).setTitle('تعليمات الروم').addComponents(
    input('title', 'العنوان (اختياري)', TextInputStyle.Short, false, 100, old?.title),
    input('text', 'نص التعليمات', TextInputStyle.Paragraph, true, 3000, old?.text),
    input('image', 'رابط صورة (اختياري)', TextInputStyle.Short, false, 300, old?.image),
  ));
}

async function handle(i) {
  if (!i.isModalSubmit()) return;
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return say(i, 'ما عندك صلاحية.', false);
  const cid = i.customId.split(':')[2], g = db.guild(i.guildId);
  const old = g.sticky[cid];
  g.sticky[cid] = {
    title: i.fields.getTextInputValue('title').trim(), text: i.fields.getTextInputValue('text').trim(),
    image: i.fields.getTextInputValue('image').trim(), lastId: old?.lastId || null,
  };
  db.save();
  await say(i, `تم حفظ التعليمات في <#${cid}>.`);
  await repost(i.client, i.guildId, cid);
}

module.exports = { command, handle, onMessage };
