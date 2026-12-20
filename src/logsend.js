// إرسال اللوقات لأي روم (نصي أو منتدى threads-only)
const { ChannelType } = require('discord.js');
const db = require('./db');
const { BRAND } = require('./config');

async function target(guild, key) {
  const g = db.guild(guild.id);
  const id = g.logs[key]; if (!id) return null;
  const ch = await guild.channels.fetch(id).catch(() => null);
  if (!ch) return null;
  if (ch.type !== ChannelType.GuildForum) return ch;
  let th = g.logs.threads[key] && await guild.channels.fetch(g.logs.threads[key]).catch(() => null);
  if (!th) {
    th = await ch.threads.create({ name: `${key}-logs`, message: { content: `${BRAND} logs` } });
    g.logs.threads[key] = th.id; db.save();
  }
  if (th.archived) await th.setArchived(false).catch(() => {});
  return th;
}

async function sendLog(guild, key, payload) {
  const dest = await target(guild, key).catch(() => null);
  if (!dest) return null;
  return dest.send({ ...payload, allowedMentions: { parse: [] } }).catch(e => { console.error('[log]', key, e.message); return null; });
}

const isLogChannel = (guildId, channelId) => Object.entries(db.guild(guildId).logs).some(([k, v]) => k !== 'threads' && v === channelId) || Object.values(db.guild(guildId).logs.threads).includes(channelId);

module.exports = { target, sendLog, isLogChannel };
