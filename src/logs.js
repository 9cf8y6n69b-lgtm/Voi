const { AttachmentBuilder, AuditLogEvent } = require('discord.js');
const ui = require('./ui');
const { E } = require('./icons');
const { roomCard } = require('./cards');
const { BRAND } = require('./config');
const { sendLog } = require('./logsend');
const jail = require('./jail');

const TYPES = {
  join: { title: 'دخول عضو', icon: 'join', statusIcon: 'join' },
  leave: { title: 'خروج / فصل عضو', icon: 'leave', statusIcon: 'leave' },
  move: { title: 'نقل عضو', icon: 'move', statusIcon: 'move' },
  mute: { title: 'ميوت عضو', icon: 'mute', statusIcon: 'mute' },
  unmute: { title: 'فك ميوت', icon: 'unmute', statusIcon: 'unmute', cfg: 'mute' },
  deafen: { title: 'دفن عضو', icon: 'deaf', statusIcon: 'deaf' },
  undeafen: { title: 'فك دفن', icon: 'undeaf', statusIcon: 'undeaf', cfg: 'deafen' },
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function auditBy(guild, type, { targetId, destId, keys } = {}) {
  await sleep(1200);
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 8 });
    const now = Date.now();
    const e = logs.entries.find(x => now - x.createdTimestamp < 6000
      && (!targetId || x.target?.id === targetId)
      && (!destId || x.extra?.channel?.id === destId)
      && (!keys || x.changes?.some(c => keys.includes(c.key))));
    return e?.executor || null;
  } catch { return null; }
}

const snapshot = (channel, hid) => (channel ? [...channel.members.values()].map(m => ({
  name: m.displayName, avatar: m.displayAvatarURL({ extension: 'png', size: 64 }),
  muted: m.voice.mute || m.voice.selfMute, deafened: m.voice.deaf || m.voice.selfDeaf, highlight: m.id === hid,
})) : []);

async function emit(type, { guild, member, roomChannel, byUser, statusText, from, to }) {
  const t = TYPES[type];
  const png = await roomCard({
    name: roomChannel?.name || 'Unknown room', createdAt: roomChannel?.createdTimestamp || Date.now(),
    status: statusText, statusIcon: t.statusIcon, members: snapshot(roomChannel, member.id),
  });
  const lines = type === 'move'
    ? [`${E('leave')} **من:** ${from ? `<#${from.id}>` : '`unknown`'}`, `${E('join')} **إلى:** ${to ? `<#${to.id}>` : '`unknown`'}`]
    : [`${E('speaker')} **الروم:** ${roomChannel ? `<#${roomChannel.id}>` : '`unknown`'}`];
  const by = byUser || member.user;
  const c = ui.box({
    title: `${E(t.icon)} ${t.title}`,
    body: [`${E('trusted')} **العضو:** <@${member.id}> (${member.displayName})`, ...lines, `${E('shield')} **بواسطة:** <@${by.id}>`].join('\n'),
    image: 'attachment://card.png', footer: `${BRAND} • ${guild.name}`,
  });
  await sendLog(guild, t.cfg || type, ui.msg(c, { files: [new AttachmentBuilder(png, { name: 'card.png' })] }));
}

async function onVoice(o, n) {
  const guild = n.guild || o.guild, member = n.member || o.member;
  if (!member) return;

  if (o.channelId !== n.channelId) {
    if (!o.channelId) return emit('join', { guild, member, roomChannel: n.channel, statusText: `${member.displayName} دخل` });
    if (!n.channelId) {
      const by = await auditBy(guild, AuditLogEvent.MemberDisconnect);
      return emit('leave', { guild, member, roomChannel: o.channel, byUser: by, statusText: `${member.displayName} طلع من الروم` });
    }
    const by = await auditBy(guild, AuditLogEvent.MemberMove, { destId: n.channelId });
    await emit('move', { guild, member, roomChannel: n.channel, from: o.channel, to: n.channel, byUser: by, statusText: `${member.displayName} انتقل` });
    if (by && o.channel) jail.violation(guild, { executor: by, victim: member, action: 'Voice Move', room: o.channel, revert: () => member.voice.setChannel(o.channel) });
    return;
  }

  const ch = n.channel; if (!ch) return;
  const server = async (type, keys, label, action, revert, active) => {
    const by = await auditBy(guild, AuditLogEvent.MemberUpdate, { targetId: member.id, keys });
    await emit(type, { guild, member, roomChannel: ch, byUser: by, statusText: `${label} بواسطة ${by?.username || member.displayName}` });
    if (active && by) jail.violation(guild, { executor: by, victim: member, action, room: ch, revert });
  };
  if (o.serverMute !== n.serverMute) return server(n.serverMute ? 'mute' : 'unmute', ['mute'], n.serverMute ? 'ميوت' : 'فك ميوت', 'Voice Mute', () => member.voice.setMute(false), n.serverMute);
  if (o.serverDeaf !== n.serverDeaf) return server(n.serverDeaf ? 'deafen' : 'undeafen', ['deaf'], n.serverDeaf ? 'دفن' : 'فك دفن', 'Voice Deafen', () => member.voice.setDeaf(false), n.serverDeaf);
  if (o.selfMute !== n.selfMute) return emit(n.selfMute ? 'mute' : 'unmute', { guild, member, roomChannel: ch, statusText: `${n.selfMute ? 'ميوت' : 'فك ميوت'} ذاتي` });
  if (o.selfDeaf !== n.selfDeaf) return emit(n.selfDeaf ? 'deafen' : 'undeafen', { guild, member, roomChannel: ch, statusText: `${n.selfDeaf ? 'دفن' : 'فك دفن'} ذاتي` });
}

module.exports = { onVoice };
