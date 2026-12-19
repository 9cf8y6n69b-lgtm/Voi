const {
  ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder, PermissionFlagsBits,
} = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const bans = require('./bans');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { roomCard } = require('./cards');

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const cool = new Map();
const eph = p => ({ ...p, flags: p.flags | ui.EPH });
const note = (t, good = true) => ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }));
const rid = () => Math.random().toString(36).slice(2, 8);

const canReview = (i, g) => i.memberPermissions.has(PermissionFlagsBits.ManageChannels) || (g.settings.reportRole && i.member.roles.cache.has(g.settings.reportRole));

async function dm(client, uid, title, body) {
  const u = await client.users.fetch(uid).catch(() => null);
  return u?.send(ui.msg(ui.box({ title, body, footer: BRAND }))).catch(() => {});
}

/* ---------- كرت البلاغ ---------- */
function card(rep) {
  const status = {
    open: 'قيد المراجعة',
    accepted: `مقبول — <@${rep.handler}>`,
    rejected: `مرفوض — <@${rep.handler}>`,
    closed: `مغلق — <@${rep.handler}>`,
  }[rep.status];
  const lines = [
    `**الروم:** <#${rep.roomId}> (\`${cut(rep.roomName, 40)}\`)`,
    `**المالك:** <@${rep.ownerId}>`,
    `**المبلّغ:** <@${rep.reporter}> • <t:${Math.floor(rep.createdAt / 1000)}:R>`,
    `**السالفة:**\n> ${cut(rep.reason, 500).replace(/\n/g, '\n> ')}`,
    `**الأعضاء وقت البلاغ:** ${rep.members.map(m => `<@${m.id}>`).join(' ').slice(0, 700) || '—'}`,
    `**الحالة:** ${status}`,
  ];
  if (rep.status === 'rejected') lines.push(`**سبب الرفض:** ${cut(rep.rejectReason || '—', 300)}`);
  if (rep.status === 'accepted') lines.push(`**الهدف المحدد للإجراءات:** <@${rep.target}>`);
  if (rep.actions.length) lines.push(`\n**الإجراءات:**\n${rep.actions.slice(-6).join('\n')}`);

  let rows = [];
  if (rep.status === 'open') {
    rows = [ui.row(ui.btn(`r:acc:${rep.id}`, 'قبول', 'check'), ui.btn(`r:rej:${rep.id}`, 'رفض', 'cross'))];
  } else if (rep.status === 'accepted') {
    const opts = rep.members.slice(0, 25).map(m => ({
      label: cut(m.name, 100), value: m.id, default: m.id === rep.target,
      ...(m.id === rep.ownerId ? { description: 'مالك الروم' } : {}),
    }));
    rows = [
      ui.row(
        ui.btn(`r:act:${rep.id}:view`, 'عرض الروم', 'show'), ui.btn(`r:act:${rep.id}:lock`, 'قفل الروم', 'lock'),
        ui.btn(`r:act:${rep.id}:rename`, 'إعادة الاسم', 'rename'), ui.btn(`r:act:${rep.id}:delete`, 'حذف الروم', 'trash'),
        ui.btn(`r:act:${rep.id}:warn`, 'تحذير المالك', 'alert'),
      ),
      new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`r:tgt:${rep.id}`).setPlaceholder('اختر العضو المستهدف').addOptions(opts)),
      ui.row(
        ui.btn(`r:act:${rep.id}:dc`, 'فصل العضو', 'kick'), ui.btn(`r:act:${rep.id}:ban`, 'باند الرومات', 'block'),
        ui.btn(`r:act:${rep.id}:timeout`, 'تايم أوت', 'bell'), ui.btn(`r:act:${rep.id}:unban`, 'فك الباند', 'unblock'),
        ui.btn(`r:act:${rep.id}:close`, 'إغلاق البلاغ', 'check'),
      ),
    ];
  }
  return ui.box({ title: `${E('alert')} بلاغ #${rep.id}`, body: lines.join('\n'), rows, footer: `${BRAND} • Report #${rep.id}` });
}
const refresh = (i, rep) => i.update(ui.msg(card(rep)));
const log = (rep, uid, icon, text) => { rep.actions.push(`${E(icon)} <@${uid}>: ${text}`); db.save(); };

/* ---------- إنشاء بلاغ (من العضو) ---------- */
async function start(i) {
  const g = db.guild(i.guildId);
  const room = i.member.voice?.channelId;
  if (!room || !g.voice.rooms[room]) return i.reply(eph(note('لازم تكون داخل روم مؤقت عشان تبلّغ. إذا كنت خارج أي روم ما تقدر ترسل بلاغ.', false)));
  if (!g.settings.reportChannel) return i.reply(eph(note('نظام البلاغات غير مفعّل. الإدارة تستخدم `/setup report`.', false)));
  if (Date.now() - (cool.get(i.user.id) || 0) < 120000) return i.reply(eph(note('انتظر شوي قبل ما ترسل بلاغ ثاني.', false)));
  if (Object.values(g.reports).some(r => r.reporter === i.user.id && r.roomId === room && r.status === 'open')) return i.reply(eph(note('عندك بلاغ مفتوح على هذا الروم.', false)));
  return i.showModal(new ModalBuilder().setCustomId(`r:newm:${room}`).setTitle('بلاغ على الروم').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('why').setLabel('وش السالفة؟').setPlaceholder('اكتب وش صار بالتفصيل...').setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(10).setMaxLength(500)),
  ));
}

async function submit(i, room) {
  const g = db.guild(i.guildId), r = g.voice.rooms[room], ch = i.guild.channels.cache.get(room);
  if (!r || !ch) return i.reply(eph(note('الروم ما عاد موجود.', false)));
  if (i.member.voice?.channelId !== room) return i.reply(eph(note('لازم تكون داخل الروم وقت إرسال البلاغ.', false)));
  const rc = await i.guild.channels.fetch(g.settings.reportChannel).catch(() => null);
  if (!rc) return i.reply(eph(note('روم البلاغات غير موجود، بلّغ الإدارة.', false)));

  const members = [...ch.members.values()].filter(m => !m.user.bot).map(m => ({ id: m.id, name: m.displayName }));
  if (!members.some(m => m.id === r.owner)) {
    const o = await i.guild.members.fetch(r.owner).catch(() => null);
    members.unshift({ id: r.owner, name: o?.displayName || 'Owner' });
  }
  const rep = {
    id: rid(), roomId: room, roomName: ch.name, ownerId: r.owner, reporter: i.user.id, reason: i.fields.getTextInputValue('why').trim(),
    members, status: 'open', target: r.owner, actions: [], createdAt: Date.now(),
  };
  const role = g.settings.reportRole;
  const sent = await rc.send({ ...ui.msg(card(rep), { pre: role ? `<@&${role}>` : undefined }), allowedMentions: { roles: role ? [role] : [] } });
  rep.msgId = sent.id; rep.channelId = rc.id;
  g.reports[rep.id] = rep; db.save();
  cool.set(i.user.id, Date.now());
  return i.reply(eph(note('تم إرسال بلاغك للإدارة، بنراجعه ونرد عليك بالخاص.')));
}

/* ---------- تفاعلات الإدارة ---------- */
async function handle(i) {
  const [, kind, id, action] = i.customId.split(':');
  if (kind === 'new') return start(i);
  if (kind === 'newm') return submit(i, id);

  const g = db.guild(i.guildId), rep = g.reports[id];
  if (!rep) return i.reply(eph(note('هذا البلاغ ما عاد موجود.', false)));
  if (!canReview(i, g)) return i.reply(eph(note('ما عندك صلاحية.', false)));
  const client = i.client;

  if (kind === 'acc') {
    if (rep.status !== 'open') return i.reply(eph(note('هذا البلاغ تم التعامل معه.', false)));
    rep.status = 'accepted'; rep.handler = i.user.id; db.save();
    dm(client, rep.reporter, `${E('check')} تم قبول بلاغك`, `الإدارة استلمت بلاغك عن الروم **${cut(rep.roomName, 40)}** وبتتعامل معه. شكراً لك.`);
    return refresh(i, rep);
  }
  if (kind === 'rej') {
    if (rep.status !== 'open') return i.reply(eph(note('هذا البلاغ تم التعامل معه.', false)));
    return i.showModal(new ModalBuilder().setCustomId(`r:rejm:${id}`).setTitle('سبب رفض البلاغ').addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('why').setLabel('السبب').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(300)),
    ));
  }
  if (kind === 'rejm') {
    rep.status = 'rejected'; rep.handler = i.user.id; rep.rejectReason = i.fields.getTextInputValue('why').trim(); db.save();
    dm(client, rep.reporter, `${E('cross')} تم رفض بلاغك`, `**الروم:** ${cut(rep.roomName, 40)}\n**السبب:** ${rep.rejectReason}`);
    return refresh(i, rep);
  }

  if (rep.status !== 'accepted') return i.reply(eph(note('اقبل البلاغ أول.', false)));

  if (kind === 'tgt') { rep.target = i.values[0]; db.save(); return refresh(i, rep); }

  if (kind === 'tom') {
    const ms = bans.parse(i.fields.getTextInputValue('d'));
    if (!ms || Number.isNaN(ms)) return i.reply(eph(note('مدة غير صحيحة. مثال: `30m` أو `2h` أو `7d`.', false)));
    return applyBan(i, g, rep, Date.now() + ms);
  }

  if (kind === 'act') return act(i, g, rep, action);
}

async function targetMember(i, rep) {
  const m = await i.guild.members.fetch(rep.target).catch(() => null);
  if (!m) return null;
  return m;
}
const isStaff = m => m.permissions.has(PermissionFlagsBits.ManageGuild);

async function applyBan(i, g, rep, until) {
  const m = await targetMember(i, rep);
  if (m && isStaff(m)) return i.reply(eph(note('ما تقدر تطبق هذا على عضو من الإدارة.', false)));
  bans.add(g, rep.target, { until, reason: `بلاغ #${rep.id}: ${cut(rep.reason, 100)}`, by: i.user.id });
  if (m?.voice.channelId === rep.roomId) await m.voice.disconnect().catch(() => {});
  dm(i.client, rep.target, `${E('block')} تم منعك من إنشاء رومات مؤقتة`, `${bans.when({ until })}\n**السبب:** بلاغ على الروم **${cut(rep.roomName, 40)}**`);
  log(rep, i.user.id, 'block', until ? `منع <@${rep.target}> من إنشاء رومات (${bans.when({ until })})` : `باند دائم لـ <@${rep.target}> من إنشاء الرومات`);
  return refresh(i, rep);
}

async function act(i, g, rep, action) {
  const ch = i.guild.channels.cache.get(rep.roomId);
  const roomGone = () => i.reply(eph(note('الروم انحذف أو ما عاد موجود.', false)));

  switch (action) {
    case 'view': {
      if (!ch) return i.reply(eph(note(`الروم انحذف. آخر أعضاء مسجلين: ${rep.members.map(m => `<@${m.id}>`).join(' ')}`, false)));
      const png = await roomCard({
        name: ch.name, createdAt: ch.createdTimestamp, status: `Report #${rep.id}`, statusIcon: 'alert',
        members: [...ch.members.values()].map(m => ({ name: m.displayName, avatar: m.displayAvatarURL({ extension: 'png', size: 64 }), muted: m.voice.mute || m.voice.selfMute, deafened: m.voice.deaf || m.voice.selfDeaf, highlight: m.id === rep.target })),
      });
      const r = g.voice.rooms[rep.roomId] || { trusted: [], blocked: [] };
      const ow = ch.permissionOverwrites.cache.get(i.guild.id);
      const body = [
        `**الروم:** <#${ch.id}>`, `**المالك:** <@${r.owner || rep.ownerId}>`,
        `**الحد:** ${ch.userLimit || 'بدون'} • **مقفل:** ${ow?.deny.has('Connect') ? 'نعم' : 'لا'} • **مخفي:** ${ow?.deny.has('ViewChannel') ? 'نعم' : 'لا'}`,
        `**الموثوقين:** ${r.trusted.map(x => `<@${x}>`).join(' ') || '—'}`, `**المحظورين:** ${r.blocked.map(x => `<@${x}>`).join(' ') || '—'}`,
      ].join('\n');
      return i.reply(ui.msg(ui.box({
        title: 'عرض الروم', body, image: 'attachment://room.png',
        rows: [ui.row(ui.linkBtn(`https://discord.com/channels/${i.guildId}/${ch.id}`, 'افتح الروم', 'link'))],
      }), { eph: true, files: [new AttachmentBuilder(png, { name: 'room.png' })] }));
    }
    case 'lock':
      if (!ch) return roomGone();
      await ch.permissionOverwrites.edit(i.guild.roles.everyone, { Connect: false });
      log(rep, i.user.id, 'lock', 'قفل الروم'); return refresh(i, rep);
    case 'rename': {
      if (!ch) return roomGone();
      const o = await i.guild.members.fetch(rep.ownerId).catch(() => null);
      await ch.setName(`${o?.displayName || 'User'}'s Room`.slice(0, 90)).catch(() => {});
      log(rep, i.user.id, 'rename', 'إعادة اسم الروم للاسم الافتراضي'); return refresh(i, rep);
    }
    case 'delete':
      if (!ch) return roomGone();
      delete g.voice.rooms[rep.roomId]; db.save();
      await ch.delete().catch(() => {});
      log(rep, i.user.id, 'trash', 'حذف الروم'); return refresh(i, rep);
    case 'warn': {
      await dm(i.client, rep.ownerId, `${E('alert')} تحذير من الإدارة`, `وصلنا بلاغ على روم **${cut(rep.roomName, 40)}**.\n**السالفة:** ${cut(rep.reason, 300)}\nالتزم بقوانين السيرفر، التكرار يعرضك للعقوبة.`);
      log(rep, i.user.id, 'alert', `تحذير <@${rep.ownerId}> بالخاص`); return refresh(i, rep);
    }
    case 'dc': {
      const m = await targetMember(i, rep);
      if (!m) return i.reply(eph(note('ما لقيت العضو.', false)));
      if (isStaff(m)) return i.reply(eph(note('ما تقدر تطبق هذا على عضو من الإدارة.', false)));
      if (m.voice.channelId !== rep.roomId) return i.reply(eph(note('العضو مو داخل الروم الحين.', false)));
      await m.voice.disconnect().catch(() => {});
      log(rep, i.user.id, 'kick', `فصل <@${rep.target}> من الروم`); return refresh(i, rep);
    }
    case 'ban': return applyBan(i, g, rep, null);
    case 'timeout':
      return i.showModal(new ModalBuilder().setCustomId(`r:tom:${rep.id}`).setTitle('تايم أوت من الرومات المؤقتة').addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('d').setLabel('المدة (مثال: 30m أو 2h أو 7d)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10)),
      ));
    case 'unban': {
      const had = bans.remove(g, rep.target);
      if (!had) return i.reply(eph(note('هذا العضو ما عليه باند.', false)));
      log(rep, i.user.id, 'unblock', `فك الباند عن <@${rep.target}>`); return refresh(i, rep);
    }
    case 'close': {
      rep.status = 'closed'; rep.handler = i.user.id; db.save();
      dm(i.client, rep.reporter, `${E('check')} تمت معالجة بلاغك`, `تم إغلاق بلاغك عن الروم **${cut(rep.roomName, 40)}** بعد اتخاذ الإجراء المناسب. شكراً لتعاونك.`);
      return refresh(i, rep);
    }
  }
}

module.exports = { handle };
