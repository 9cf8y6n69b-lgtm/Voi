// باند / طرد / تايم أوت / تحذير (مع رتبة) + لوق للإدارة. تستخدمه أوامر السلاش وأوامر البريفكس
const { PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { sendLog } = require('./logsend');
const bans = require('./bans');

const M = gid => { const g = db.guild(gid); g.mod ||= {}; g.mod.cases ||= 0; g.mod.warns ||= {}; g.mod.warnRoles ||= []; return g.mod; };
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const outranks = (guild, mod, target) => mod.id === guild.ownerId || mod.roles.highest.position > target.roles.highest.position;
const MAX_TO = 28 * 864e5;

async function caseLog(guild, { title, icon, mod, targetId, reason, extra = [] }) {
  const m = M(guild.id); const id = ++m.cases; db.save();
  await sendLog(guild, 'mod', ui.msg(ui.box({
    title: `${E(icon)} ${title} #${id}`,
    body: [`**العضو:** <@${targetId}> (\`${targetId}\`)`, `**المشرف:** <@${mod.id}>`, `**السبب:** ${cut(reason || 'بدون سبب', 500)}`, ...extra.filter(Boolean), `**الوقت:** <t:${Math.floor(Date.now() / 1000)}:F>`].join('\n'),
    footer: BRAND,
  })));
  return id;
}
const dmUser = (client, id, title, body) => client.users.fetch(id).then(u => u.send(ui.msg(ui.box({ title, body, footer: BRAND }))).catch(() => {})).catch(() => {});

async function ban(guild, mod, userId, reason, days = 0) {
  const tm = await guild.members.fetch(userId).catch(() => null);
  if (tm && (tm.id === guild.ownerId || !outranks(guild, mod, tm) || !tm.bannable)) throw new Error('ما أقدر أبند هذا العضو (رتبته أعلى أو مثل رتبتك).');
  await dmUser(guild.client, userId, `${E('hammer')} تم حظرك`, `تم حظرك من **${guild.name}**.\n**السبب:** ${reason || 'بدون سبب'}`);
  await guild.members.ban(userId, { reason: `${mod.user.tag}: ${reason || '-'}`, deleteMessageSeconds: Math.min(Math.max(days, 0), 7) * 86400 });
  const id = await caseLog(guild, { title: 'باند', icon: 'hammer', mod, targetId: userId, reason, extra: [days ? `**حذف رسائل:** ${days} يوم` : ''] });
  return `تم باند <@${userId}> (قضية #${id})`;
}
async function unban(guild, mod, userId, reason) {
  await guild.bans.remove(userId, `${mod.user.tag}: ${reason || '-'}`).catch(() => { throw new Error('هذا العضو مو محظور.'); });
  const id = await caseLog(guild, { title: 'فك باند', icon: 'unblock', mod, targetId: userId, reason });
  return `تم فك الباند عن <@${userId}> (قضية #${id})`;
}
async function kick(guild, mod, member, reason) {
  if (member.id === guild.ownerId || !outranks(guild, mod, member) || !member.kickable) throw new Error('ما أقدر أطرد هذا العضو.');
  await dmUser(guild.client, member.id, `${E('kick')} تم طردك`, `تم طردك من **${guild.name}**.\n**السبب:** ${reason || 'بدون سبب'}`);
  await member.kick(`${mod.user.tag}: ${reason || '-'}`);
  const id = await caseLog(guild, { title: 'طرد', icon: 'kick', mod, targetId: member.id, reason });
  return `تم طرد <@${member.id}> (قضية #${id})`;
}
async function timeout(guild, mod, member, ms, reason) {
  if (!ms || ms > MAX_TO) throw new Error('المدة لازم تكون بين دقيقة و 28 يوم.');
  if (member.id === guild.ownerId || !outranks(guild, mod, member) || !member.moderatable) throw new Error('ما أقدر أعطي هذا العضو تايم أوت.');
  await member.timeout(ms, `${mod.user.tag}: ${reason || '-'}`);
  await dmUser(guild.client, member.id, `${E('clock')} تايم أوت`, `أخذت تايم أوت في **${guild.name}** لمدة <t:${Math.floor((Date.now() + ms) / 1000)}:R>.\n**السبب:** ${reason || 'بدون سبب'}`);
  const id = await caseLog(guild, { title: 'تايم أوت', icon: 'clock', mod, targetId: member.id, reason, extra: [`**ينتهي:** <t:${Math.floor((Date.now() + ms) / 1000)}:R>`] });
  return `تم تايم أوت <@${member.id}> (قضية #${id})`;
}
async function untimeout(guild, mod, member, reason) {
  await member.timeout(null, `${mod.user.tag}: ${reason || '-'}`);
  const id = await caseLog(guild, { title: 'فك تايم أوت', icon: 'unmute', mod, targetId: member.id, reason });
  return `تم فك التايم أوت عن <@${member.id}> (قضية #${id})`;
}
async function warn(guild, mod, member, reason) {
  if (member.user.bot) throw new Error('ما تقدر تحذر بوت.');
  const m = M(guild.id), list = (m.warns[member.id] ||= []);
  list.push({ by: mod.id, reason: reason || 'بدون سبب', at: Date.now() }); db.save();
  const n = list.length, roles = m.warnRoles;
  let rid = null;
  if (roles.length) {
    rid = roles[Math.min(n, roles.length) - 1];
    const rm = roles.filter(r => r !== rid && member.roles.cache.has(r));
    if (rm.length) await member.roles.remove(rm).catch(() => {});
    await member.roles.add(rid).catch(() => {});
  }
  await dmUser(guild.client, member.id, `${E('alert')} تحذير`, `وصلك تحذير في **${guild.name}**.\n**السبب:** ${reason || 'بدون سبب'}\n**عدد تحذيراتك:** ${n}`);
  const id = await caseLog(guild, { title: 'تحذير', icon: 'alert', mod, targetId: member.id, reason, extra: [`**عدد التحذيرات:** ${n}`, rid ? `**الرتبة:** <@&${rid}>` : ''] });
  return `تم تحذير <@${member.id}> (التحذير رقم ${n}${rid ? `، رتبة <@&${rid}>` : ''}) — قضية #${id}`;
}
function warns(guild, userId) {
  const list = M(guild.id).warns[userId] || [];
  return list.length ? list.slice(-10).map((w, k) => `**${k + 1}.** <t:${Math.floor(w.at / 1000)}:d> — ${cut(w.reason, 100)} (بواسطة <@${w.by}>)`).join('\n') : 'ما عليه تحذيرات.';
}
async function clearWarns(guild, member) {
  const m = M(guild.id); delete m.warns[member.id]; db.save();
  if (m.warnRoles.length) await member.roles.remove(m.warnRoles).catch(() => {});
}

/* ---------- أوامر السلاش ---------- */
async function slash(i) {
  const name = i.commandName, g = i.guild, mod = i.member;
  const out = (t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` })));
  try {
    if (name === 'ban') return out(await ban(g, mod, i.options.getUser('user').id, i.options.getString('reason'), i.options.getInteger('delete_days') || 0));
    if (name === 'unban') return out(await unban(g, mod, i.options.getString('user_id').trim(), i.options.getString('reason')));
    const m = i.options.getMember('user');
    if (['kick', 'timeout', 'untimeout', 'warn'].includes(name) && !m) return out('العضو مو موجود بالسيرفر.', false);
    if (name === 'kick') return out(await kick(g, mod, m, i.options.getString('reason')));
    if (name === 'timeout') return out(await timeout(g, mod, m, bans.parse(i.options.getString('duration')), i.options.getString('reason')));
    if (name === 'untimeout') return out(await untimeout(g, mod, m, i.options.getString('reason')));
    if (name === 'warn') return out(await warn(g, mod, m, i.options.getString('reason')));
    if (name === 'warns') return i.reply(ui.msg(ui.box({ title: 'التحذيرات', body: warns(g, i.options.getUser('user').id), footer: BRAND }), { eph: true }));
    if (name === 'mod') {
      const sub = i.options.getSubcommand();
      if (sub === 'warn-roles') {
        M(g.id).warnRoles = ['level1', 'level2', 'level3'].map(k => i.options.getRole(k)?.id).filter(Boolean); db.save();
        return out(`رتب التحذيرات: ${M(g.id).warnRoles.map(r => `<@&${r}>`).join(' ← ') || '—'}`);
      }
      if (sub === 'clear-warns') { const t = i.options.getMember('user'); if (!t) return out('العضو مو موجود.', false); await clearWarns(g, t); return out(`تم مسح تحذيرات <@${t.id}>.`); }
    }
  } catch (e) {
    const p = ui.msg(ui.box({ body: `${E('cross')} ${e.message}` }), { eph: true });
    return i.replied || i.deferred ? i.followUp(p) : i.reply(p);
  }
}

module.exports = { ban, unban, kick, timeout, untimeout, warn, warns, clearWarns, slash, M, P };
