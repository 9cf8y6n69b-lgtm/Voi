const { AttachmentBuilder, AuditLogEvent, ChannelType } = require('discord.js');
const ui = require('./ui');
const db = require('./db');
const { E } = require('./icons');
const { roomCard } = require('./cards');
const { BRAND, COLOR } = require('./config');

const TYPES = {
  join: { title: 'Member Joined', icon: 'join', color: 0x23a55a, statusIcon: 'join' },
  leave: { title: 'Member Disconnected', icon: 'leave', color: 0xf23f43, statusIcon: 'leave' },
  move: { title: 'Member Moved', icon: 'move', color: 0x5865f2, statusIcon: 'move' },
  mute: { title: 'Member Muted', icon: 'mute', color: 0xf23f43, statusIcon: 'mute' },
  unmute: { title: 'Member Unmuted', icon: 'unmute', color: 0x23a55a, statusIcon: 'unmute', cfg: 'mute' },
  deafen: { title: 'Member Deafened', icon: 'deaf', color: 0xf23f43, statusIcon: 'deaf' },
  undeafen: { title: 'Member Undeafened', icon: 'undeaf', color: 0x23a55a, statusIcon: 'undeaf', cfg: 'deafen' },
};

async function auditBy(guild, type, targetId) {
  await new Promise(r => setTimeout(r, 1200));
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 6 });
    const now = Date.now();
    const e = logs.entries.find(x => now - x.createdTimestamp < 8000 && (!targetId || x.target?.id === targetId));
    return e?.executor || null;
  } catch { return null; }
}

function snapshot(channel, highlightId) {
  if (!channel) return [];
  return [...channel.members.values()].map(m => ({
    name: m.displayName,
    avatar: m.displayAvatarURL({ extension: 'png', size: 64 }),
    muted: m.voice.mute || m.voice.selfMute,
    deafened: m.voice.deaf || m.voice.selfDeaf,
    highlight: m.id === highlightId,
  }));
}

async function target(guild, cfgKey) {
  const g = db.guild(guild.id);
  const id = g.logs[cfgKey]; if (!id) return null;
  const ch = await guild.channels.fetch(id).catch(() => null);
  if (!ch) return null;
  if (ch.type !== ChannelType.GuildForum) return ch;
  // قناة منتدى (threads only): نستخدم موضوع واحد ثابت لكل نوع
  let th = g.logs.threads[cfgKey] && await guild.channels.fetch(g.logs.threads[cfgKey]).catch(() => null);
  if (!th) {
    th = await ch.threads.create({ name: `${cfgKey}-logs`, message: { content: `${BRAND} voice logs` } });
    g.logs.threads[cfgKey] = th.id; db.save();
  }
  if (th.archived) await th.setArchived(false).catch(() => {});
  return th;
}

async function emit(type, { guild, member, room, byUser, roomChannel, extra = [], statusText, from, to }) {
  const t = TYPES[type];
  const dest = await target(guild, t.cfg || type);
  if (!dest) return;
  const main = roomChannel;
  const card = await roomCard({
    name: main?.name || room?.name || 'Unknown room',
    createdAt: main?.createdTimestamp || Date.now(),
    status: statusText,
    statusIcon: t.statusIcon,
    members: snapshot(main, member.id),
  });
  const lines = type === 'move'
    ? [`${E('leave')} **From:** ${from ? `<#${from.id}>` : '`unknown`'}`, `${E('join')} **To:** ${to ? `<#${to.id}>` : '`unknown`'}`]
    : [`${E('speaker')} **Room:** ${main ? `<#${main.id}>` : '`unknown`'}`];
  const c = ui.box({
    title: `${E(t.icon)} ${t.title}`,
    body: [`${E('trusted')} **Member:** <@${member.id}>`, ...lines, `${E('shield')} **By:** ${byUser ? `<@${byUser.id}>` : `<@${member.id}>`}`, ...extra].join('\n'),
    image: 'attachment://card.png',
    footer: `${BRAND} • ${guild.name}`,
  });
  await dest.send({ ...ui.msg(c, { files: [new AttachmentBuilder(card, { name: 'card.png' })] }), allowedMentions: { parse: [] } });
}

async function onVoice(o, n) {
  const guild = n.guild || o.guild, member = n.member || o.member;
  if (!member || member.user.bot && false) return;

  if (o.channelId !== n.channelId) {
    if (!o.channelId) return emit('join', { guild, member, roomChannel: n.channel, statusText: `${member.displayName} joined` });
    if (!n.channelId) {
      const by = await auditBy(guild, AuditLogEvent.MemberDisconnect);
      return emit('leave', { guild, member, roomChannel: o.channel, byUser: by, statusText: `${member.displayName} left the room` });
    }
    const by = await auditBy(guild, AuditLogEvent.MemberMove);
    return emit('move', { guild, member, roomChannel: n.channel, from: o.channel, to: n.channel, byUser: by, statusText: `${member.displayName} joined` });
  }

  const ch = n.channel; if (!ch) return;
  const check = async (type, flag, statusFn) => {
    const by = await auditBy(guild, AuditLogEvent.MemberUpdate, member.id);
    return emit(type, { guild, member, roomChannel: ch, byUser: by, statusText: statusFn(by?.displayName || by?.username || member.displayName) });
  };
  if (o.serverMute !== n.serverMute) return check(n.serverMute ? 'mute' : 'unmute', 'mute', b => `${n.serverMute ? 'Muted' : 'Unmuted'} by ${b}`);
  if (o.serverDeaf !== n.serverDeaf) return check(n.serverDeaf ? 'deafen' : 'undeafen', 'deaf', b => `${n.serverDeaf ? 'Deafened' : 'Undeafened'} by ${b}`);
  if (o.selfMute !== n.selfMute) return emit(n.selfMute ? 'mute' : 'unmute', { guild, member, roomChannel: ch, statusText: `${n.selfMute ? 'Muted' : 'Unmuted'} by ${member.displayName}` });
  if (o.selfDeaf !== n.selfDeaf) return emit(n.selfDeaf ? 'deafen' : 'undeafen', { guild, member, roomChannel: ch, statusText: `${n.selfDeaf ? 'Deafened' : 'Undeafened'} by ${member.displayName}` });
}

module.exports = { onVoice };
