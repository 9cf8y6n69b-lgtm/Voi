// رسالة التوب: صورة متحركة + أزرار (ستريك / فويس / شات / نقاط) + تفاعلي
const { AttachmentBuilder } = require('discord.js');
const eco = require('./eco');
const cards = require('./cards');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');

const names = new Map();
async function who(client, guild, uid) {
  const k = guild.id + uid, c = names.get(k);
  if (c && Date.now() - c.t < 600000) return c;
  let name = 'Unknown', avatar = null;
  try { const m = await guild.members.fetch(uid); name = m.displayName; avatar = m.displayAvatarURL({ extension: 'png', size: 128 }); }
  catch { try { const u = await client.users.fetch(uid); name = u.globalName || u.username; avatar = u.displayAvatarURL({ extension: 'png', size: 128 }); } catch { /* مجهول */ } }
  const v = { name, avatar, t: Date.now() };
  names.set(k, v); return v;
}

const CATS = {
  points: { title: 'TOP POINTS', ar: 'أعلى النقاط', fmt: v => `${v.toLocaleString('en')} pts` },
  voice: { title: 'TOP VOICE', ar: 'أكثر وقت في الفويس', fmt: v => eco.fmtVoice(v) },
  chat: { title: 'TOP CHAT', ar: 'أكثر تفاعل بالشات', fmt: v => `${v.toLocaleString('en')} msgs` },
  streak: { title: 'TOP STREAK', ar: 'أعلى ستريك', fmt: v => `${v} days` },
};

async function render(client, guild, cat, animated) {
  const rows = await Promise.all(eco.top(guild.id, cat, 10).map(async r => {
    const w = await who(client, guild, r.uid);
    return { name: w.name, avatar: w.avatar, value: CATS[cat].fmt(r.v) };
  }));
  return cards.topCard({ title: CATS[cat].title, subtitle: `${CATS[cat].ar} • ${guild.name}`, rows }, { animated });
}

function payload(img, withFooter = true) {
  const name = `top.${img.ext}`;
  const c = ui.box({
    image: `attachment://${name}`,
    rows: [ui.row(
      ui.btn('t:streak', 'ستريك', 'flame'), ui.btn('t:voice', 'فويس', 'speaker'), ui.btn('t:chat', 'شات', 'chat'),
      ui.btn('t:points', 'نقاط', 'coin'), ui.btn('t:me', 'تفاعلي', 'trophy'),
    )],
    footer: withFooter ? `${BRAND} • يتحدث كل دقيقتين` : BRAND,
  });
  return ui.msg(c, { files: [new AttachmentBuilder(img.buffer, { name })] });
}

async function publish(client, guild, channel) {
  const g = eco.G(guild.id);
  if (g.topMsg) { const oc = await guild.channels.fetch(g.topMsg.c).catch(() => null); await oc?.messages.delete(g.topMsg.m).catch(() => {}); }
  const img = await render(client, guild, 'points', true);
  const m = await channel.send(payload(img));
  g.topMsg = { c: channel.id, m: m.id }; eco.touch();
}

async function refreshAll(client) {
  for (const guild of client.guilds.cache.values()) {
    const g = eco.G(guild.id); if (!g.topMsg) continue;
    try {
      const ch = await guild.channels.fetch(g.topMsg.c); const msg = await ch.messages.fetch(g.topMsg.m);
      const img = await render(client, guild, 'points', true);
      await msg.edit({ ...payload(img), attachments: [] });
    } catch (e) { console.error('[top]', e.message); }
  }
}

function start(client) {
  client.once('ready', () => { setInterval(() => refreshAll(client), 120000); });
}

async function handle(i, client) {
  const cat = i.customId.split(':')[1];
  if (cat === 'me') return i.reply(eco.profilePayload(i.guildId, i.user.id, i.member?.displayName));
  if (!CATS[cat]) return;
  await i.reply(ui.msg(ui.box({ body: `${E('clock')} جاري تجهيز ${CATS[cat].ar}...` }), { eph: true }));
  try {
    const img = await render(client, i.guild, cat, false);
    await i.editReply(payload(img, false));
  } catch (e) { await i.editReply(ui.msg(ui.box({ body: `${E('cross')} ${e.message}` }))); }
}

module.exports = { publish, start, handle };
