const {
  ActionRowBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, MessageFlags,
} = require('discord.js');
const db = require('./db');
const { E, X } = require('./icons');
const ui = require('./ui');
const bans = require('./bans');
const { BRAND } = require('./config');
const { sendLog } = require('./logsend');

const EPH = MessageFlags.Ephemeral;
const cooldown = new Map();

/* ---------- أدوات ---------- */
const okP = t => ui.msg(ui.box({ body: `${E('check')} ${t}` }));
const errP = t => ui.msg(ui.box({ body: `${E('cross')} ${t}` }));
const eph = p => ({ ...p, flags: p.flags | EPH });
const fromPanel = i => i.message && !i.message.flags.has(EPH);       // الضغط جا من اللوحة العامة
const resetPanel = i => fromPanel(i) && i.message.edit(panelPayload(i.guild)).catch(() => {});
async function respond(i, payload) {
  if (i.isMessageComponent() && !fromPanel(i) && !i.replied && !i.deferred) return i.update(payload);
  if (i.replied || i.deferred) return i.editReply(payload);
  await i.reply(eph(payload));
  return resetPanel(i);
}
const sheet = (title, row) => ui.msg(ui.box({ title, rows: [row] }));
const menu = (id, ph, items) => new ActionRowBuilder().addComponents(
  new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).addOptions(
    items.map(([value, label, description, icon]) => ({ label, value, description, ...(X(icon) ? { emoji: X(icon) } : {}) })),
  ),
);
const userPick = (action, ph) => new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId(`v:pick:${action}`).setPlaceholder(ph).setMinValues(1).setMaxValues(1));

const LOOK = ['تغيير شكل الروم', [
  ['lock', 'قفل الروم', 'منع دخول أعضاء جدد', 'lock'],
  ['open', 'فتح الروم', 'السماح للجميع بالدخول', 'unlock'],
  ['hide', 'إخفاء الروم', 'إخفاء الروم عن الأعضاء', 'hide'],
  ['show', 'إظهار الروم', 'إظهار الروم للأعضاء', 'show'],
  ['rename', 'تغيير الاسم', 'تغيير اسم الروم', 'rename'],
  ['limit', 'تغيير الحد', 'تحديد عدد الأعضاء', 'limit'],
  ['region', 'تغيير المنطقة', 'تغيير منطقة الصوت', 'region'],
  ['ptt', 'اضغط للتحدث', 'تفعيل أو إيقاف اضغط للتحدث', 'ptt'],
  ['music', 'بوت الموسيقى', 'نقل بوت موسيقى لرومك', 'music'],
]];
const ACCESS = ['التحكم بالوصول للروم', [
  ['trust', 'توثيق عضو', 'السماح لعضو بالتحكم بالروم معك', 'trust'],
  ['untrust', 'إلغاء توثيق', 'سحب صلاحية التحكم من عضو', 'untrust'],
  ['trusted', 'الأعضاء الموثوقين', 'عرض من وثقتهم', 'trusted'],
  ['block', 'حظر عضو', 'منع عضو من دخول رومك', 'block'],
  ['unblock', 'فك حظر عضو', 'السماح لعضو محظور بالدخول', 'unblock'],
  ['kick', 'طرد عضو', 'فصل عضو من رومك', 'kick'],
  ['transfer', 'نقل الملكية', 'إعطاء الروم لعضو داخله', 'crown'],
  ['blocked', 'المحظورين', 'عرض من حظرتهم', 'list'],
]];
const CHATM = ['إدارة شات الروم', [
  ['unmutechat', 'السماح بالكتابة', 'فك كتم عضو في الشات', 'chat_unmute'],
  ['mutechat', 'كتم عضو بالشات', 'منع عضو من الكتابة بشات الروم', 'chat_mute'],
  ['chatopen', 'فتح الشات', 'السماح للجميع بالكتابة', 'chat_open'],
  ['chatlock', 'قفل الشات', 'الكتابة للمالك والموثوقين فقط', 'chat_lock'],
  ['autoclear', 'مسح الشات التلقائي', 'تشغيل أو إيقاف مسح الرسائل', 'clear'],
]];
const REGIONS = ['auto', 'brazil', 'hongkong', 'india', 'japan', 'rotterdam', 'russia', 'singapore', 'southafrica', 'sydney', 'us-central', 'us-east', 'us-south', 'us-west'];

/* ---------- اللوحة: 3 قوائم مباشرة مثل الصورة ---------- */
function panelPayload(guild) {
  const s = db.guild(guild.id);
  const c = ui.box({
    title: 'التحكم بالروم الخاص بك',
    body:
      'أهلاً بك في نظام الرومات المؤقتة. لو تبي تعدّل تفاصيل رومك اختر اللي تحتاجه من القوائم تحت.\n' +
      (s.voice.creator ? `ادخل <#${s.voice.creator}> عشان تنشئ رومك، وبعدها تتحكم فيه من هنا.\n` : '') +
      '\n### أوامر الروم\nاستخدم القوائم تحت للتحكم بالروم أو بالأعضاء.',
    thumb: s.settings.panelImage,
    footer: `${BRAND} • ${guild.name}`,
  });
  c.addActionRowComponents(
    menu('v:panel:look', 'تغيير شكل الروم', LOOK[1]),
    menu('v:panel:access', 'التحكم بالوصول للروم', ACCESS[1]),
    menu('v:panel:chat', 'إدارة شات الروم', CHATM[1]),
    ui.row(ui.btn('r:new', 'إبلاغ عن تخريب', 'alert')),
  );
  return ui.msg(c);
}

/* ---------- لوقات الرومات ---------- */
const kv = (...a) => a.filter(Boolean).join('\n');
async function roomLog(guild, key, title, icon, lines, footer) {
  await sendLog(guild, key, ui.msg(ui.box({ title: `${E(icon)} ${title}`, body: kv(...lines), footer: footer || BRAND })));
}

/* ---------- الغرف ---------- */
function getCtx(i) {
  const g = db.guild(i.guildId), rooms = g.voice.rooms;
  const cur = i.member.voice?.channelId;
  const can = id => rooms[id] && (rooms[id].owner === i.user.id || rooms[id].trusted.includes(i.user.id));
  const id = can(cur) ? cur : Object.keys(rooms).find(k => rooms[k].owner === i.user.id);
  if (!id) return null;
  const ch = i.guild.channels.cache.get(id);
  if (!ch) return null;
  return { g, ch, r: rooms[id], isOwner: rooms[id].owner === i.user.id };
}
const NO_ROOM = 'لازم تكون مالك روم مؤقت (أو موثوق فيه) عشان تستخدم هذا.';
const ONLY_OWNER = 'هذا الأمر لمالك الروم فقط.';

async function onVoice(oldS, newS) {
  const guild = newS.guild, g = db.guild(guild.id), v = g.voice;
  if (newS.channelId && newS.channelId === v.creator && oldS.channelId !== newS.channelId) {
    const m = newS.member;
    const ban = bans.active(g, m.id);
    if (ban) {
      await m.voice.disconnect().catch(() => {});
      m.send(ui.msg(ui.box({ title: `${E('block')} ممنوع من إنشاء رومات مؤقتة`, body: `${bans.when(ban)}${ban.reason ? `\n**السبب:** ${ban.reason}` : ''}`, footer: BRAND }))).catch(() => {});
      return;
    }
    const last = cooldown.get(m.id) || 0;
    if (Date.now() - last < 5000) return m.voice.disconnect().catch(() => {});
    cooldown.set(m.id, Date.now());
    const creator = newS.channel;
    const ch = await guild.channels.create({
      name: `${m.displayName}'s Room`.slice(0, 90), type: ChannelType.GuildVoice, parent: v.category || creator.parentId, userLimit: 0,
      permissionOverwrites: [{ id: m.id, allow: ['ViewChannel', 'Connect', 'Speak', 'SendMessages'] }],
    });
    v.rooms[ch.id] = { owner: m.id, trusted: [], blocked: [], autoClear: false, createdAt: Date.now() };
    db.save();
    const moved = await m.voice.setChannel(ch).then(() => true).catch(() => false);
    if (!moved) { await ch.delete().catch(() => {}); delete v.rooms[ch.id]; db.save(); return; }
    const cat = ch.parent;
    roomLog(guild, 'room', 'تم إنشاء روم مؤقت', 'check', [
      `**المالك:** <@${m.id}> • \`${m.id}\``, `**الروم:** <#${ch.id}> • \`${ch.id}\``,
      `**الكاتجوري:** ${cat ? `${cat.name} • \`${cat.id}\`` : '—'}`, `**أُنشئ من:** <#${creator.id}> • \`${creator.id}\``,
      '**الحد الابتدائي:** بدون حد', `**الوقت:** <t:${Math.floor(Date.now() / 1000)}:F> (<t:${Math.floor(Date.now() / 1000)}:R>)`,
    ], `Room ID: ${ch.id}`);
  }
  if (oldS.channelId && v.rooms[oldS.channelId] && oldS.channelId !== newS.channelId) {
    const ch = oldS.channel;
    if (ch && ch.members.size === 0) {
      const r = v.rooms[ch.id];
      delete v.rooms[ch.id]; db.save();
      await ch.delete().catch(() => {});
      roomLog(guild, 'room', 'تم حذف الروم المؤقت', 'trash', [
        `**الروم:** \`${ch.name}\` • \`${ch.id}\``, `**المالك:** <@${r.owner}>`, `**الوقت:** <t:${Math.floor(Date.now() / 1000)}:F>`,
      ], `Room ID: ${ch.id}`);
    }
  }
}

function start(client) {
  client.once('ready', async () => {
    for (const [gid, g] of Object.entries(db.all())) {
      const guild = client.guilds.cache.get(gid); if (!guild) continue;
      for (const id of Object.keys(g.voice?.rooms || {})) {
        const ch = await guild.channels.fetch(id).catch(() => null);
        if (!ch) delete g.voice.rooms[id];
        else if (ch.members.size === 0) { delete g.voice.rooms[id]; await ch.delete().catch(() => {}); }
      }
    }
    db.save();
  });
  setInterval(async () => {   // مسح الشات التلقائي كل 10 دقايق
    for (const [gid, g] of Object.entries(db.all())) {
      const guild = client.guilds.cache.get(gid); if (!guild) continue;
      for (const [id, r] of Object.entries(g.voice?.rooms || {})) {
        if (!r.autoClear) continue;
        const ch = guild.channels.cache.get(id);
        if (ch?.bulkDelete) await ch.bulkDelete(100, true).catch(() => {});
      }
    }
  }, 10 * 60 * 1000);
}

/* ---------- التفاعلات ---------- */
async function handle(i) {
  const [, kind, arg] = i.customId.split(':');
  if (i.isStringSelectMenu() && (kind === 'panel' || kind === 'act')) return act(i, i.values[0]);
  if (i.isUserSelectMenu() && kind === 'pick') return pick(i, arg, i.values[0]);
  if (i.isModalSubmit()) {
    const ctx = getCtx(i); if (!ctx) return i.reply(eph(errP(NO_ROOM)));
    const val = i.fields.getTextInputValue('v');
    if (arg === 'rename') { await ctx.ch.setName(val.slice(0, 90)).catch(() => {}); return i.reply(eph(okP(`تم تغيير اسم الروم إلى **${val.slice(0, 90)}**`))); }
    if (arg === 'limit') {
      const n = Math.max(0, Math.min(99, parseInt(val) || 0)); await ctx.ch.setUserLimit(n);
      return i.reply(eph(okP(n ? `تم تحديد الحد بـ **${n}** أعضاء` : 'تم إلغاء الحد')));
    }
  }
}
function modal(id, title, label, ph) {
  return new ModalBuilder().setCustomId(`v:modal:${id}`).setTitle(title).addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('v').setLabel(label).setPlaceholder(ph).setStyle(TextInputStyle.Short).setRequired(true)),
  );
}

async function moveMusic(i, ch) {
  const g = db.guild(i.guildId), s = g.settings;
  const ids = s.musicBots?.length ? s.musicBots : (s.musicBot ? [s.musicBot] : []);
  if (!ids.length) return errP('ما فيه بوتات موسيقى. الإدارة تضيفها بـ `/music add`.');
  const bots = (await Promise.all(ids.map(id => i.guild.members.fetch(id).catch(() => null)))).filter(Boolean);
  const inRoom = bots.find(b => b.voice.channelId === ch.id);
  if (inRoom) return okP(`بوت الموسيقى <@${inRoom.id}> موجود بالفعل في رومك.`);
  const free = bots.find(b => b.voice.channel && b.voice.channel.members.filter(x => !x.user.bot).size === 0);
  if (!free) return errP('كل بوتات الموسيقى مشغولة أو مو متصلة بروم صوتي.');
  await free.voice.setChannel(ch).catch(() => {});
  return okP(`تم نقل <@${free.id}> لرومك.`);
}

async function act(i, action) {
  const ctx = getCtx(i);
  if (!ctx) return respond(i, errP(NO_ROOM));
  const { ch, r, isOwner } = ctx;
  const everyone = i.guild.roles.everyone, edit = p => ch.permissionOverwrites.edit(everyone, p);

  switch (action) {
    case 'lock': await edit({ Connect: false }); return respond(i, okP('تم قفل الروم'));
    case 'open': await edit({ Connect: null }); return respond(i, okP('تم فتح الروم'));
    case 'hide': await edit({ ViewChannel: false }); return respond(i, okP('تم إخفاء الروم'));
    case 'show': await edit({ ViewChannel: null }); return respond(i, okP('تم إظهار الروم'));
    case 'rename': await i.showModal(modal('rename', 'تغيير اسم الروم', 'الاسم الجديد', 'رومي')); return resetPanel(i);
    case 'limit': await i.showModal(modal('limit', 'تغيير الحد', 'عدد الأعضاء (0 = بدون حد)', '5')); return resetPanel(i);
    case 'region': return respond(i, sheet('تغيير المنطقة', menu('v:act:setregion', 'اختر منطقة الصوت', REGIONS.map(x => [x, x === 'auto' ? 'تلقائي' : x, 'منطقة الصوت', 'region']))));
    case 'ptt': {
      const on = ch.permissionOverwrites.cache.get(everyone.id)?.deny.has('UseVAD');
      await edit({ UseVAD: on ? null : false });
      return respond(i, okP(`اضغط للتحدث الحين **${on ? 'متوقف' : 'شغّال'}**`));
    }
    case 'music': return respond(i, await moveMusic(i, ch));
    case 'trust': case 'untrust': case 'transfer':
      if (!isOwner) return respond(i, errP(ONLY_OWNER));
    // eslint-disable-next-line no-fallthrough
    case 'block': case 'unblock': case 'kick': case 'mutechat': case 'unmutechat': {
      const ph = { trust: 'اختر عضو لتوثيقه', untrust: 'اختر عضو لإلغاء توثيقه', transfer: 'اختر المالك الجديد', block: 'اختر عضو لحظره', unblock: 'اختر عضو لفك حظره', kick: 'اختر عضو لطرده', mutechat: 'اختر عضو لكتمه بالشات', unmutechat: 'اختر عضو لفك كتمه' }[action];
      return respond(i, sheet(ph, userPick(action, ph)));
    }
    case 'trusted': return respond(i, listP('الأعضاء الموثوقين', r.trusted));
    case 'blocked': return respond(i, listP('المحظورين', r.blocked));
    case 'chatopen': await edit({ SendMessages: null }); return respond(i, okP('تم فتح الشات للجميع'));
    case 'chatlock': await edit({ SendMessages: false }); return respond(i, okP('تم قفل الشات، الكتابة لك وللموثوقين فقط'));
    case 'autoclear': r.autoClear = !r.autoClear; db.save(); return respond(i, okP(`مسح الشات التلقائي الحين **${r.autoClear ? 'شغّال' : 'متوقف'}** (كل 10 دقايق)`));
    default:
      if (REGIONS.includes(action)) { await ch.setRTCRegion(action === 'auto' ? null : action).catch(() => {}); return respond(i, okP(`تم تغيير المنطقة إلى **${action}**`)); }
  }
}
const listP = (title, ids) => ui.msg(ui.box({ title, body: ids.length ? ids.map(x => `<@${x}>`).join('\n') : 'ما فيه أحد.' }));

async function pick(i, action, uid) {
  const ctx = getCtx(i);
  if (!ctx) return respond(i, errP(NO_ROOM));
  const { ch, r, isOwner } = ctx;
  if (['trust', 'untrust', 'transfer'].includes(action) && !isOwner) return respond(i, errP(ONLY_OWNER));
  if (uid === r.owner && action !== 'unmutechat') return respond(i, errP('ما تقدر تسوي هذا لمالك الروم.'));
  const m = await i.guild.members.fetch(uid).catch(() => null);
  if (!m || m.user.bot) return respond(i, errP('اختر عضو حقيقي.'));
  const po = ch.permissionOverwrites;
  const drop = a => { a.splice(0, a.length, ...a.filter(x => x !== uid)); };
  const AR = { trust: 'توثيق', untrust: 'إلغاء توثيق', block: 'حظر', unblock: 'فك حظر', kick: 'طرد', transfer: 'نقل ملكية', mutechat: 'كتم بالشات', unmutechat: 'فك كتم بالشات' };
  const log = () => roomLog(i.guild, 'trust', AR[action], 'trusted', [
    `**الإجراء:** ${AR[action]}`, `**الروم:** <#${ch.id}>`, `**المالك:** <@${r.owner}>`, `**العضو:** <@${uid}>`, `**بواسطة:** <@${i.user.id}>`, `**الوقت:** <t:${Math.floor(Date.now() / 1000)}:F>`,
  ], `Room ID: ${ch.id}`);

  switch (action) {
    case 'trust':
      await po.edit(uid, { ViewChannel: true, Connect: true, SendMessages: true });
      drop(r.blocked); if (!r.trusted.includes(uid)) r.trusted.push(uid);
      db.save(); log(); return respond(i, okP(`<@${uid}> صار يقدر يتحكم بروم معك`));
    case 'untrust': await po.delete(uid).catch(() => {}); drop(r.trusted); db.save(); log(); return respond(i, okP(`تم سحب صلاحية <@${uid}>`));
    case 'block':
      await po.edit(uid, { Connect: false }); drop(r.trusted); if (!r.blocked.includes(uid)) r.blocked.push(uid);
      if (m.voice.channelId === ch.id) await m.voice.disconnect().catch(() => {});
      db.save(); log(); return respond(i, okP(`تم حظر <@${uid}> من رومك`));
    case 'unblock': await po.delete(uid).catch(() => {}); drop(r.blocked); db.save(); log(); return respond(i, okP(`<@${uid}> يقدر يدخل مرة ثانية`));
    case 'kick':
      if (m.voice.channelId !== ch.id) return respond(i, errP('هذا العضو مو داخل رومك.'));
      await m.voice.disconnect().catch(() => {}); log(); return respond(i, okP(`تم فصل <@${uid}>`));
    case 'transfer': {
      if (m.voice.channelId !== ch.id) return respond(i, errP('المالك الجديد لازم يكون داخل الروم.'));
      const old = r.owner;
      await po.edit(uid, { ViewChannel: true, Connect: true, Speak: true, SendMessages: true });
      await po.edit(old, { ViewChannel: true, Connect: true, Speak: true, SendMessages: true });
      r.owner = uid; drop(r.trusted); if (!r.trusted.includes(old)) r.trusted.push(old);
      db.save(); log(); return respond(i, okP(`<@${uid}> الحين مالك الروم`));
    }
    case 'mutechat': await po.edit(uid, { SendMessages: false }); log(); return respond(i, okP(`<@${uid}> ما يقدر يكتب بشات الروم`));
    case 'unmutechat': await po.edit(uid, { SendMessages: null }); log(); return respond(i, okP(`<@${uid}> يقدر يكتب مرة ثانية`));
  }
}

module.exports = { start, onVoice, handle, panelPayload };
