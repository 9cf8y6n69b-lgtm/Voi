// أوامر نصية: بريفكس / بدون بريفكس / الاثنين (يحتاج Message Content Intent)
const { PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const mod = require('./modactions');
const bans = require('./bans');
const jail = require('./jail');
const eco = require('./eco');
const help = require('./help');

const CMDS = {
  ban: ['ban', 'باند'], unban: ['unban', 'فك_باند'], kick: ['kick', 'طرد'],
  timeout: ['timeout', 'mute', 'تايم', 'ميوت'], untimeout: ['untimeout', 'unmute', 'فك_تايم'],
  warn: ['warn', 'تحذير'], warns: ['warns', 'تحذيرات'], jail: ['jail', 'سجن'], release: ['release', 'افراج', 'إفراج'],
  points: ['points', 'نقاط', 'رصيد'], streak: ['streak', 'ستريك'], help: ['help', 'اوامر', 'الاوامر', 'مساعدة'],
};
const LOOKUP = Object.fromEntries(Object.entries(CMDS).flatMap(([k, arr]) => arr.map(a => [a, k])));
const NEED = { ban: P.BanMembers, unban: P.BanMembers, kick: P.KickMembers, timeout: P.ModerateMembers, untimeout: P.ModerateMembers, warn: P.ModerateMembers, warns: P.ModerateMembers, jail: P.ModerateMembers, release: P.ModerateMembers };
const S = gid => { const s = db.guild(gid).settings; s.prefix ??= '-'; s.prefixMode ||= 'prefix'; return s; };
const idOf = t => (t || '').replace(/[<@!>]/g, '').match(/^\d{15,22}$/)?.[0] || null;

async function onMessage(client, m) {
  if (!m.guildId || m.author.bot || !m.content) return;
  const s = S(m.guildId);
  let text = m.content.trim(), viaPrefix = false;
  if (s.prefixMode !== 'none' && s.prefix && text.startsWith(s.prefix)) { text = text.slice(s.prefix.length); viaPrefix = true; }
  else if (s.prefixMode === 'prefix') return;
  const parts = text.split(/\s+/); const cmd = LOOKUP[(parts[0] || '').toLowerCase()];
  if (!cmd) return;
  if ((cmd === 'points' || cmd === 'streak' || cmd === 'help') && !viaPrefix) return;          // العامة تحتاج بريفكس عشان ما تزعج الشات
  if (NEED[cmd] && !m.member.permissions.has(NEED[cmd])) return;               // بدون صلاحية: تجاهل صامت

  const reply = (t, good = true) => m.channel.send({
    ...ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` })), reply: { messageReference: m.id, failIfNotExists: false }, allowedMentions: { repliedUser: false },
  }).catch(() => {});
  const uid = idOf(parts[1]);
  const rest = a => parts.slice(a).join(' ') || undefined;
  try {
    if (cmd === 'help') return m.channel.send({ ...help.payload(null), reply: { messageReference: m.id, failIfNotExists: false }, allowedMentions: { repliedUser: false } }).catch(() => {});
    if (cmd === 'points') { const id = uid || m.author.id; return reply(`${E('coin')} رصيد <@${id}>: **${eco.U(m.guildId, id).points}** نقطة • ستريك **${eco.U(m.guildId, id).streak}**`); }
    if (cmd === 'streak') { const u = eco.U(m.guildId, m.author.id); return reply(`${E('flame')} ستريكك **${u.streak}** يوم (أطول: ${u.best})`); }
    if (!uid) return reply(`اكتب العضو: \`${viaPrefix ? s.prefix : ''}${parts[0]} @عضو\``, false);
    if (cmd === 'ban') return reply(await mod.ban(m.guild, m.member, uid, rest(2)));
    if (cmd === 'unban') return reply(await mod.unban(m.guild, m.member, uid, rest(2)));
    if (cmd === 'warns') return reply(`تحذيرات <@${uid}>:\n${mod.warns(m.guild, uid)}`);
    const tm = await m.guild.members.fetch(uid).catch(() => null);
    if (!tm) return reply('العضو مو موجود بالسيرفر.', false);
    if (cmd === 'kick') return reply(await mod.kick(m.guild, m.member, tm, rest(2)));
    if (cmd === 'warn') return reply(await mod.warn(m.guild, m.member, tm, rest(2)));
    if (cmd === 'untimeout') return reply(await mod.untimeout(m.guild, m.member, tm, rest(2)));
    if (cmd === 'timeout' || cmd === 'jail') {
      const ms = bans.parse(parts[2]);
      if (!ms || Number.isNaN(ms)) return reply(`اكتب المدة: \`${parts[0]} @عضو 30m السبب\` (m / h / d / w)`, false);
      if (cmd === 'timeout') return reply(await mod.timeout(m.guild, m.member, tm, ms, rest(3)));
      await jail.jail(m.guild, tm, { ms, reason: rest(3) || 'بدون سبب', by: m.author.id });
      return reply(`تم سجن <@${uid}>.`);
    }
    if (cmd === 'release') { await jail.release(m.guild, uid, { by: m.author.id, reason: rest(2) || 'إفراج يدوي' }); return reply(`تم الإفراج عن <@${uid}>.`); }
  } catch (e) { reply(e.message, false); }
}

async function command(i) {
  const s = S(i.guildId), sub = i.options.getSubcommand();
  const say = t => i.reply(ui.msg(ui.box({ body: `${E('check')} ${t}` }), { eph: true }));
  if (sub === 'set') { s.prefix = i.options.getString('value').trim().slice(0, 5); if (s.prefixMode === 'none') s.prefixMode = 'both'; db.save(); return say(`البريفكس الحين: \`${s.prefix}\` (الوضع: ${s.prefixMode})`); }
  if (sub === 'mode') { s.prefixMode = i.options.getString('mode'); db.save(); return say(`وضع الأوامر: **${{ prefix: 'بريفكس فقط', none: 'بدون بريفكس فقط', both: 'الاثنين' }[s.prefixMode]}**`); }
  return i.reply(ui.msg(ui.box({
    title: 'الأوامر النصية',
    body: `البريفكس: \`${s.prefix}\`\nالوضع: **${{ prefix: 'بريفكس فقط', none: 'بدون بريفكس فقط', both: 'الاثنين' }[s.prefixMode]}**\n\nالأوامر: ban/باند • unban/فك_باند • kick/طرد • timeout/تايم • untimeout/فك_تايم • warn/تحذير • warns/تحذيرات • jail/سجن • release/افراج • points/نقاط • streak/ستريك`,
    footer: BRAND,
  }), { eph: true }));
}

module.exports = { onMessage, command };
