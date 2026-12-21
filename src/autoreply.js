// ردود تلقائية: كلمة -> رد. مطابقة (نفس الكلمة / موجودة بجملة) + رومات محددة أو كلها + رتبة مطلوبة أو الجميع
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { norm } = require('./textutil');

const A = gid => { const g = db.guild(gid); g.autoreply ||= {}; g.autoreply.rules ||= {}; g.autoreply.seq ||= 0; return g.autoreply; };
const cuts = new Map();
const drafts = new Map();
const trigs = r => String(r.trigger).split('|').map(norm).filter(t => t.length >= 2);
const matches = (r, text) => { const t = trigs(r); return r.match === 'exact' ? t.includes(text) : t.some(x => text.includes(x)); };
const longest = r => Math.max(0, ...trigs(r).map(x => x.length));

function upsert(gid, o) {
  const a = A(gid);
  const trigger = String(o.trigger || '').trim().slice(0, 200), reply = String(o.reply || '').trim().slice(0, 1900);
  if (!trigger || !reply) throw new Error('الكلمة والرد مطلوبين.');
  if (!trigs({ trigger }).length) throw new Error('الكلمة قصيرة (حرفين على الأقل).');
  const id = o.id && a.rules[o.id] ? o.id : String(++a.seq);
  const cd = o.cooldown === undefined || o.cooldown === null || o.cooldown === '' ? 30 : (parseInt(o.cooldown) || 0);
  a.rules[id] = {
    id, trigger, reply, match: o.match === 'exact' ? 'exact' : 'contains',
    channels: [...new Set(o.channels || [])].slice(0, 25), roleId: o.roleId || null, cooldown: Math.min(Math.max(cd, 0), 3600),
  };
  db.save(); return a.rules[id];
}
function remove(gid, id) { const a = A(gid); if (!a.rules[id]) return false; delete a.rules[id]; db.save(); return true; }

function onMessage(client, m) {
  if (!m.guildId || m.author.bot || !m.content) return;
  const rules = Object.values(A(m.guildId).rules); if (!rules.length) return;
  const text = norm(m.content); if (!text) return;
  const where = [m.channelId, m.channel?.parentId].filter(Boolean);
  const hit = rules
    .filter(r => (!r.channels.length || r.channels.some(c => where.includes(c))) && (!r.roleId || m.member?.roles.cache.has(r.roleId)) && matches(r, text))
    .sort((a, b) => (b.match === 'exact') - (a.match === 'exact') || longest(b) - longest(a))[0];
  if (!hit) return;
  const k = `${m.guildId}:${hit.id}:${m.author.id}`, now = Date.now();
  if (hit.cooldown && now - (cuts.get(k) || 0) < hit.cooldown * 1000) return;
  if (cuts.size > 5000) cuts.clear();
  cuts.set(k, now);
  const out = hit.reply.replaceAll('{user}', `<@${m.author.id}>`).replaceAll('{server}', m.guild.name).replaceAll('{channel}', `<#${m.channelId}>`);
  m.reply({ content: out.slice(0, 2000), allowedMentions: { repliedUser: false, users: [m.author.id] } }).catch(() => {});
}

/* ---------- الأوامر ---------- */
const say = (i, t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));
const chOpts = i => ['channel', 'channel2', 'channel3', 'channel4', 'channel5'].map(n => i.options.getChannel(n)?.id).filter(Boolean);
const where = r => (r.channels.length ? r.channels.map(c => `<#${c}>`).join(' ') : 'كل الرومات');

async function command(i) {
  const a = A(i.guildId), sub = i.options.getSubcommand();
  if (sub === 'list') {
    const t = Object.values(a.rules).map(r => `\`${r.id}\` **${r.trigger}** (${r.match === 'exact' ? 'نفس الكلمة' : 'بجملة'}) • ${where(r)} • ${r.roleId ? `<@&${r.roleId}>` : 'الجميع'}\n-# ${r.reply.slice(0, 70).replace(/\n/g, ' ')}`).join('\n\n') || 'ما فيه ردود.';
    return i.reply(ui.msg(ui.box({ title: `${E('chat')} الردود التلقائية`, body: t.slice(0, 3800), footer: BRAND }), { eph: true }));
  }
  if (sub === 'remove') return say(i, remove(i.guildId, i.options.getString('id')) ? 'تم حذف الرد.' : 'ما لقيت هذا الآيدي.', !!a.rules);
  if (sub === 'channels') {
    const r = a.rules[i.options.getString('id')]; if (!r) return say(i, 'ما لقيت هذا الآيدي.', false);
    r.channels = i.options.getBoolean('all') ? [] : chOpts(i); db.save();
    return say(i, `الرومات: ${where(r)}`);
  }
  // add / edit
  let old = null;
  if (sub === 'edit') { old = a.rules[i.options.getString('id')]; if (!old) return say(i, 'ما لقيت هذا الآيدي.', false); }
  const chs = chOpts(i);
  drafts.set(i.user.id, {
    id: old?.id, match: i.options.getString('match') || old?.match || 'contains',
    roleId: i.options.getRole('role')?.id ?? old?.roleId ?? null, cooldown: i.options.getInteger('cooldown') ?? old?.cooldown ?? 30,
    channels: chs.length ? chs : (old?.channels || []),
  });
  const inp = (id, label, style, max, val, ph) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(true).setMaxLength(max);
    if (ph) t.setPlaceholder(ph); if (val) t.setValue(val.slice(0, max));
    return new ActionRowBuilder().addComponents(t);
  };
  return i.showModal(new ModalBuilder().setCustomId('ar:save').setTitle(old ? 'تعديل رد تلقائي' : 'رد تلقائي جديد').addComponents(
    inp('trigger', 'الكلمات (افصل بينها بـ |)', TextInputStyle.Short, 200, old?.trigger, 'سلام عليكم | السلام عليكم'),
    inp('reply', 'الرد ({user} {server} {channel})', TextInputStyle.Paragraph, 1900, old?.reply),
  ));
}

async function handle(i) {
  if (!i.isModalSubmit()) return;
  const d = drafts.get(i.user.id) || {};
  try {
    const r = upsert(i.guildId, { ...d, trigger: i.fields.getTextInputValue('trigger'), reply: i.fields.getTextInputValue('reply') });
    drafts.delete(i.user.id);
    return say(i, `تم حفظ الرد (آيدي \`${r.id}\`): **${r.trigger}** • ${r.match === 'exact' ? 'نفس الكلمة' : 'بجملة'} • ${where(r)} • ${r.roleId ? `<@&${r.roleId}>` : 'الجميع'}`);
  } catch (e) { return say(i, e.message, false); }
}

module.exports = { onMessage, command, handle, upsert, remove, A };
