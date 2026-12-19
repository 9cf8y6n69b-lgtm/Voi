const {
  ActionRowBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, MessageFlags,
} = require('discord.js');
const db = require('./db');
const { E, X } = require('./icons');
const ui = require('./ui');
const { BRAND } = require('./config');
const bans = require('./bans');

const EPH = MessageFlags.Ephemeral;
const cooldown = new Map();

/* ---------- أدوات ---------- */
const okP = t => ui.msg(ui.box({ body: `${E('check')} ${t}` }));
const errP = t => ui.msg(ui.box({ body: `${E('cross')} ${t}` }));
const eph = p => ({ ...p, flags: p.flags | EPH });
function respond(i, payload) {
  if (i.isMessageComponent() && !i.replied && !i.deferred) return i.update(payload);
  if (i.replied || i.deferred) return i.editReply(payload);
  return i.reply(eph(payload));
}
const sheet = (title, row) => ui.msg(ui.box({ title, rows: [row] }));
const menu = (id, ph, items) => new ActionRowBuilder().addComponents(
  new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).addOptions(
    items.map(([value, label, description, icon]) => ({ label, value, description, ...(X(icon) ? { emoji: X(icon) } : {}) })),
  ),
);
const userPick = (action, ph) => new ActionRowBuilder().addComponents(
  new UserSelectMenuBuilder().setCustomId(`v:pick:${action}`).setPlaceholder(ph).setMinValues(1).setMaxValues(1),
);

const LOOK = ['v:act:look', 'Change the look of your room', [
  ['lock', 'Lock', 'Prevent new members from joining', 'lock'],
  ['open', 'Open', 'Allow everyone to join', 'unlock'],
  ['hide', 'Hide', 'Hide the room from other members', 'hide'],
  ['show', 'Show', 'Show the room to other members', 'show'],
  ['rename', 'Rename Room', 'Change the room name', 'rename'],
  ['limit', 'Change Limit', 'Set the member limit', 'limit'],
  ['region', 'Change Region', 'Change the voice region', 'region'],
  ['ptt', 'Push To Talk', 'Turn push to talk on or off for the room', 'ptt'],
  ['music', 'Music Bot', 'Move the music bot to your room', 'music'],
]];
const ACCESS = ['v:act:access', 'Change access to your room', [
  ['trust', 'Trust Member', 'Let a member control your room with you', 'trust'],
  ['untrust', 'Untrust Member', "Remove a member's control access", 'untrust'],
  ['trusted', 'Trusted Users', 'View the members you trust', 'trusted'],
  ['block', 'Block Member', 'Stop a member from joining your room', 'block'],
  ['unblock', 'Unblock Member', 'Let a blocked member join again', 'unblock'],
  ['kick', 'Kick Member', 'Disconnect a member from your room', 'kick'],
  ['transfer', 'Transfer Ownership', 'Give the room to a member inside it', 'crown'],
  ['blocked', 'View Blocked Members', 'View the members you blocked', 'list'],
]];
const CHATM = ['v:act:chat', 'Manage your room chat', [
  ['unmutechat', 'Unmute in Chat', 'Let a muted member type again', 'chat_unmute'],
  ['mutechat', 'Mute in Chat', 'Stop a member from typing in the room chat', 'chat_mute'],
  ['chatopen', 'Open Chat', 'Let everyone type in the room chat', 'chat_open'],
  ['chatlock', 'Lock Chat', 'Only the owner and trusted members can type', 'chat_lock'],
  ['autoclear', 'Auto Clear Chat', 'Turn automatic message clearing on or off', 'clear'],
]];
const REGIONS = ['auto', 'brazil', 'hongkong', 'india', 'japan', 'rotterdam', 'russia', 'singapore', 'southafrica', 'sydney', 'us-central', 'us-east', 'us-south', 'us-west'];

/* ---------- اللوحة ---------- */
function panelPayload(guild) {
  const s = db.guild(guild.id);
  const c = ui.box({
    title: 'Your Voice Room',
    body:
      `Welcome to the temporary voice system. If you want to edit your room details pick what you need from the options below.\n` +
      (s.voice.creator ? `Join <#${s.voice.creator}> to create your room, then control it from here.\n` : '') +
      `\n### Room Commands\nUse the room controls or member controls below to manage your room.`,
    thumb: s.settings.panelImage,
    rows: [
      ui.row(ui.btn('v:menu:look', 'Change the look of your room', 'rename')),
      ui.row(ui.btn('v:menu:access', 'Change access to your room', 'shield')),
      ui.row(ui.btn('v:menu:chat', 'Manage your room chat', 'chat')),
      ui.row(ui.btn('r:new', 'Report Vandalism', 'alert')),
    ],
    footer: `${BRAND} • ${guild.name}`,
  });
  return ui.msg(c);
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
const NO_ROOM = 'You need to own a room (or be trusted in one) to use this.';
const ONLY_OWNER = 'Only the room owner can do this.';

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
      name: `${m.displayName}'s Room`.slice(0, 90),
      type: ChannelType.GuildVoice,
      parent: v.category || creator.parentId,
      userLimit: 0,
      permissionOverwrites: [{ id: m.id, allow: ['ViewChannel', 'Connect', 'Speak', 'SendMessages'] }],
    });
    v.rooms[ch.id] = { owner: m.id, trusted: [], blocked: [], autoClear: false, createdAt: Date.now() };
    db.save();
    await m.voice.setChannel(ch).catch(async () => { await ch.delete().catch(() => {}); delete v.rooms[ch.id]; db.save(); });
  }
  if (oldS.channelId && v.rooms[oldS.channelId] && oldS.channelId !== newS.channelId) {
    const ch = oldS.channel;
    if (ch && ch.members.size === 0) {
      delete v.rooms[ch.id]; db.save();
      await ch.delete().catch(() => {});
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
  // مسح الشات التلقائي كل 10 دقايق
  setInterval(async () => {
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

  if (i.isButton() && kind === 'menu') {
    if (!getCtx(i)) return i.reply(eph(errP(NO_ROOM)));
    const m = { look: LOOK, access: ACCESS, chat: CHATM }[arg];
    return i.reply(eph(sheet(m[1], menu(...m))));
  }

  if (i.isStringSelectMenu() && kind === 'act') return act(i, i.values[0]);

  if (i.isUserSelectMenu() && kind === 'pick') return pick(i, arg, i.values[0]);

  if (i.isModalSubmit()) {
    const ctx = getCtx(i); if (!ctx) return i.reply(eph(errP(NO_ROOM)));
    const val = i.fields.getTextInputValue('v');
    if (arg === 'rename') {
      await ctx.ch.setName(val.slice(0, 90)).catch(() => {});
      return i.reply(eph(okP(`Room renamed to **${val.slice(0, 90)}**`)));
    }
    if (arg === 'limit') {
      const n = Math.max(0, Math.min(99, parseInt(val) || 0));
      await ctx.ch.setUserLimit(n);
      return i.reply(eph(okP(n ? `Member limit set to **${n}**` : 'Member limit removed')));
    }
  }
}

function modal(id, title, label, ph) {
  return new ModalBuilder().setCustomId(`v:modal:${id}`).setTitle(title).addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('v').setLabel(label).setPlaceholder(ph).setStyle(TextInputStyle.Short).setRequired(true)),
  );
}

async function act(i, action) {
  if (action === 'region' && i.customId === 'v:act:region') { /* تحت */ }
  const ctx = getCtx(i);
  if (!ctx) return respond(i, errP(NO_ROOM));
  const { ch, r, isOwner, g } = ctx;
  const everyone = i.guild.roles.everyone;
  const edit = p => ch.permissionOverwrites.edit(everyone, p);

  switch (action) {
    case 'lock': await edit({ Connect: false }); return respond(i, okP('Room locked'));
    case 'open': await edit({ Connect: null }); return respond(i, okP('Room opened'));
    case 'hide': await edit({ ViewChannel: false }); return respond(i, okP('Room hidden'));
    case 'show': await edit({ ViewChannel: null }); return respond(i, okP('Room visible'));
    case 'rename': return i.showModal(modal('rename', 'Rename Room', 'New room name', 'My room'));
    case 'limit': return i.showModal(modal('limit', 'Change Limit', 'Member limit (0 = no limit)', '5'));
    case 'region':
      return respond(i, sheet('Change Region', menu('v:act:setregion', 'Choose a voice region', REGIONS.map(x => [x, x === 'auto' ? 'Automatic' : x, 'Voice region', 'region']))));
    case 'ptt': {
      const on = ch.permissionOverwrites.cache.get(everyone.id)?.deny.has('UseVAD');
      await edit({ UseVAD: on ? null : false });
      return respond(i, okP(`Push to talk is now **${on ? 'off' : 'on'}**`));
    }
    case 'music': {
      const id = g.settings.musicBot;
      if (!id) return respond(i, errP('No music bot configured. An admin can use `/setup musicbot`.'));
      const mb = await i.guild.members.fetch(id).catch(() => null);
      if (!mb?.voice.channelId) return respond(i, errP('The music bot is not in a voice channel.'));
      await mb.voice.setChannel(ch).catch(() => {});
      return respond(i, okP('Music bot moved to your room'));
    }
    case 'trust': case 'untrust': case 'transfer':
      if (!isOwner) return respond(i, errP(ONLY_OWNER));
    // eslint-disable-next-line no-fallthrough
    case 'block': case 'unblock': case 'kick': case 'mutechat': case 'unmutechat': {
      const ph = { trust: 'Pick a member to trust', untrust: 'Pick a member to untrust', transfer: 'Pick the new owner', block: 'Pick a member to block', unblock: 'Pick a member to unblock', kick: 'Pick a member to kick', mutechat: 'Pick a member to mute in chat', unmutechat: 'Pick a member to unmute in chat' }[action];
      return respond(i, sheet(ph, userPick(action, ph)));
    }
    case 'trusted': return respond(i, listP('Trusted Users', r.trusted));
    case 'blocked': return respond(i, listP('Blocked Members', r.blocked));
    case 'chatopen': await edit({ SendMessages: null }); return respond(i, okP('Room chat is open for everyone'));
    case 'chatlock': await edit({ SendMessages: false }); return respond(i, okP('Room chat locked. Only you and trusted members can type'));
    case 'autoclear': r.autoClear = !r.autoClear; db.save(); return respond(i, okP(`Auto clear chat is now **${r.autoClear ? 'on' : 'off'}** (every 10 minutes)`));
    default:
      if (REGIONS.includes(action)) {
        await ch.setRTCRegion(action === 'auto' ? null : action).catch(() => {});
        return respond(i, okP(`Region set to **${action}**`));
      }
  }
}
const listP = (title, ids) => ui.msg(ui.box({ title, body: ids.length ? ids.map(x => `<@${x}>`).join('\n') : 'Nobody yet.' }));

async function pick(i, action, uid) {
  const ctx = getCtx(i);
  if (!ctx) return respond(i, errP(NO_ROOM));
  const { ch, r, isOwner } = ctx;
  if (['trust', 'untrust', 'transfer'].includes(action) && !isOwner) return respond(i, errP(ONLY_OWNER));
  if (uid === r.owner && action !== 'unmutechat') return respond(i, errP("You can't do that to the room owner."));
  const m = await i.guild.members.fetch(uid).catch(() => null);
  if (!m || m.user.bot) return respond(i, errP('Pick a real member.'));
  const po = ch.permissionOverwrites;
  const drop = a => { a.splice(0, a.length, ...a.filter(x => x !== uid)); };

  switch (action) {
    case 'trust':
      await po.edit(uid, { ViewChannel: true, Connect: true, SendMessages: true });
      drop(r.blocked); if (!r.trusted.includes(uid)) r.trusted.push(uid);
      db.save(); return respond(i, okP(`<@${uid}> can now control your room`));
    case 'untrust':
      await po.delete(uid).catch(() => {}); drop(r.trusted); db.save();
      return respond(i, okP(`<@${uid}> no longer has control access`));
    case 'block':
      await po.edit(uid, { Connect: false }); drop(r.trusted); if (!r.blocked.includes(uid)) r.blocked.push(uid);
      if (m.voice.channelId === ch.id) await m.voice.disconnect().catch(() => {});
      db.save(); return respond(i, okP(`<@${uid}> is blocked from your room`));
    case 'unblock':
      await po.delete(uid).catch(() => {}); drop(r.blocked); db.save();
      return respond(i, okP(`<@${uid}> can join again`));
    case 'kick':
      if (m.voice.channelId !== ch.id) return respond(i, errP('That member is not in your room.'));
      await m.voice.disconnect().catch(() => {});
      return respond(i, okP(`<@${uid}> was disconnected`));
    case 'transfer': {
      if (m.voice.channelId !== ch.id) return respond(i, errP('The new owner must be inside the room.'));
      const old = r.owner;
      await po.edit(uid, { ViewChannel: true, Connect: true, Speak: true, SendMessages: true });
      await po.edit(old, { ViewChannel: true, Connect: true, Speak: true, SendMessages: true });
      r.owner = uid; drop(r.trusted); if (!r.trusted.includes(old)) r.trusted.push(old);
      db.save(); return respond(i, okP(`<@${uid}> is now the room owner`));
    }
    case 'mutechat': await po.edit(uid, { SendMessages: false }); return respond(i, okP(`<@${uid}> can't type in the room chat`));
    case 'unmutechat': await po.edit(uid, { SendMessages: null }); return respond(i, okP(`<@${uid}> can type again`));
  }
}

module.exports = { start, onVoice, handle, panelPayload };
