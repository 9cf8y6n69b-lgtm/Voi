// أوامر رتب مخصصة: "صور @العضو" يعطيه الرتبة اللي حددتها (وكلمة اختيارية لسحبها)
const { PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { norm } = require('./textutil');

const R = gid => { const g = db.guild(gid); g.rolecmd ||= {}; g.rolecmd.cmds ||= {}; g.rolecmd.seq ||= 0; return g.rolecmd; };

function add(gid, o) {
  const r = R(gid), word = String(o.word || '').trim().slice(0, 30);
  if (norm(word).length < 1) throw new Error('اكتب الكلمة.');
  if (!o.roleId) throw new Error('حدد الرتبة.');
  const id = o.id && r.cmds[o.id] ? o.id : String(++r.seq);
  r.cmds[id] = {
    id, word, roleId: o.roleId, removeWord: String(o.removeWord || '').trim().slice(0, 30) || null,
    reply: String(o.reply || '').trim().slice(0, 500), allowed: [...new Set(o.allowed || [])].slice(0, 10),
  };
  db.save(); return r.cmds[id];
}
const remove = (gid, id) => { const r = R(gid); if (!r.cmds[id]) return false; delete r.cmds[id]; db.save(); return true; };

async function onMessage(client, m) {
  if (!m.guildId || m.author.bot || !m.content || !m.member) return;
  const cmds = Object.values(R(m.guildId).cmds); if (!cmds.length) return;
  const toks = m.content.trim().split(/\s+/), first = norm(toks[0]); if (!first) return;
  const cmd = cmds.find(c => norm(c.word) === first || (c.removeWord && norm(c.removeWord) === first)); if (!cmd) return;
  const removing = !!cmd.removeWord && norm(cmd.removeWord) === first && norm(cmd.word) !== first;
  const me = m.member;
  if (!(me.permissions.has(P.ManageRoles) || cmd.allowed.some(r => me.roles.cache.has(r)))) return;   // بدون صلاحية: تجاهل صامت

  let uid = m.mentions.users.filter(u => !u.bot).first()?.id
    || toks.slice(1).find(t => /^<?@?!?\d{17,20}>?$/.test(t))?.replace(/\D/g, '');
  if (!uid && m.reference?.messageId) uid = (await m.fetchReference().catch(() => null))?.author?.id;
  if (!uid) return;

  const say = t => m.reply({ content: t, allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
  const target = await m.guild.members.fetch(uid).catch(() => null);
  if (!target) return say('⚠ العضو مو موجود بالسيرفر.');
  const role = m.guild.roles.cache.get(cmd.roleId);
  if (!role) return say('⚠ الرتبة محذوفة، عدّل الأمر.');
  const bot = await m.guild.members.fetchMe();
  if (role.managed || role.position >= bot.roles.highest.position) return say('⚠ ما أقدر أتحكم بهذي الرتبة (أعلى من رتبتي).');
  if (m.guild.ownerId !== me.id && !me.permissions.has(P.Administrator) && role.position >= me.roles.highest.position) return say('⚠ هذي الرتبة أعلى من رتبتك.');
  try {
    if (removing) await target.roles.remove(role, `rolecmd by ${m.author.tag}`); else await target.roles.add(role, `rolecmd by ${m.author.tag}`);
  } catch (e) { return say(`⚠ ${e.message}`); }
  const tpl = (removing ? '' : cmd.reply) || (removing ? 'تم سحب رتبة {role} من {target}' : 'تم إعطاء {target} رتبة {role}');
  say(tpl.replaceAll('{target}', `<@${target.id}>`).replaceAll('{role}', `**${role.name}**`).replaceAll('{user}', `<@${m.author.id}>`));
}

/* ---------- الأوامر ---------- */
async function command(i) {
  const r = R(i.guildId), sub = i.options.getSubcommand();
  const say = (t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));
  if (sub === 'add') {
    try {
      const c = add(i.guildId, {
        word: i.options.getString('word'), roleId: i.options.getRole('role').id, reply: i.options.getString('reply'),
        removeWord: i.options.getString('remove_word'), allowed: [i.options.getRole('allowed_role')?.id].filter(Boolean),
      });
      return say(`تم: **${c.word} @عضو** يعطي <@&${c.roleId}>${c.removeWord ? ` و **${c.removeWord} @عضو** يسحبها` : ''} (آيدي \`${c.id}\`).`);
    } catch (e) { return say(e.message, false); }
  }
  if (sub === 'remove') return say(remove(i.guildId, i.options.getString('id')) ? 'تم الحذف.' : 'ما لقيت هذا الآيدي.');
  return i.reply(ui.msg(ui.box({
    title: `${E('crown')} أوامر الرتب`,
    body: Object.values(r.cmds).map(c => `\`${c.id}\` **${c.word}** → <@&${c.roleId}>${c.removeWord ? ` • سحب: **${c.removeWord}**` : ''} • من يقدر: ${c.allowed.length ? c.allowed.map(x => `<@&${x}>`).join(' ') + ' + إدارة الرتب' : 'إدارة الرتب'}`).join('\n') || 'ما فيه أوامر رتب.',
    footer: BRAND,
  }), { eph: true }));
}

module.exports = { onMessage, command, add, remove, R };
