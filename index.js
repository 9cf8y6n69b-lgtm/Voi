// ملف الإعدادات: leo (أو leo.env أو .env) — أول واحد موجود ينقرأ
const fs = require('fs');
const path = require('path');
for (const f of ['leo', 'leo.env', '.env']) {
  const p = path.join(__dirname, f);
  if (fs.existsSync(p) && fs.statSync(p).isFile()) { require('dotenv').config({ path: p }); break; }
}
const { Client, GatewayIntentBits, Partials, Events, MessageFlags } = require('discord.js');
const icons = require('./src/icons');
const commands = require('./src/commands');
const voice = require('./src/voice');
const logs = require('./src/logs');
const social = require('./src/social');
const apply = require('./src/apply');
const host = require('./src/host');
const status = require('./src/status');
const owner = require('./src/owner');
const reports = require('./src/reports');
const sticky = require('./src/sticky');
const servermap = require('./src/servermap');
const backup = require('./src/backup');
const eco = require('./src/eco');
const top = require('./src/top');
const shop = require('./src/shop');
const jail = require('./src/jail');
const msglog = require('./src/msglog');
const prefix = require('./src/prefix');
const autoreply = require('./src/autoreply');
const archive = require('./src/archive');
const rolecmd = require('./src/rolecmd');
const help = require('./src/help');
const dashboard = require('./src/dashboard');

const PORT = parseInt(process.env.PORT) || 3000;
let dashStarted = false;
const BASE = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages];

function makeClient(withContent) {
  const client = new Client({ intents: withContent ? [...BASE, GatewayIntentBits.MessageContent] : BASE, partials: [Partials.Message, Partials.Channel] });

  voice.start(client); social.start(client); eco.start(client); top.start(client); shop.start(client); jail.start(client);

  client.once(Events.ClientReady, async () => {
    console.log(`Teem Leo online as ${client.user.tag} (Message Content: ${withContent ? 'ON' : 'OFF'})`);
    await owner.load(client);
    status.applySaved(client);
    await icons.ensure(client);
    await commands.register(client).catch(e => console.error('[commands]', e.message));
    host.autostart();
    backup.start(client);
    if (!dashStarted) { dashStarted = true; dashboard.start(client, PORT); }
  });

  client.on(Events.VoiceStateUpdate, (o, n) => {
    voice.onVoice(o, n).catch(e => console.error('[voice]', e));
    logs.onVoice(o, n).catch(e => console.error('[logs]', e));
    try { jail.onVoice(o, n); } catch (e) { console.error('[jail]', e); }
  });
  client.on(Events.ChannelCreate, ch => { if (ch.guild) jail.onChannelCreate(ch).catch(() => {}); });

  client.on(Events.MessageCreate, m => {
    try { sticky.onMessage(client, m); eco.onMessage(client, m); } catch (e) { console.error('[msg]', e); }
    msglog.onCreate(m).catch(() => {});
    if (withContent) {
      prefix.onMessage(client, m).catch(e => console.error('[prefix]', e));
      rolecmd.onMessage(client, m).catch(e => console.error('[rolecmd]', e));
      archive.onMessage(client, m).catch(e => console.error('[archive]', e));
      try { autoreply.onMessage(client, m); } catch (e) { console.error('[autoreply]', e); }
    }
  });
  client.on(Events.MessageDelete, m => { msglog.onDelete(m).catch(e => console.error('[msglog]', e)); });
  client.on(Events.MessageUpdate, async (o, n) => {
    try { if (n.partial) n = await n.fetch().catch(() => n); await msglog.onUpdate(o, n); } catch (e) { console.error('[msglog]', e); }
  });

  client.on(Events.InteractionCreate, async i => {
    try {
      if (i.isAutocomplete()) return await host.autocomplete(i);
      if (i.isChatInputCommand()) return await commands.run(i);
      const id = i.customId || '';
      if (id.startsWith('v:')) return await voice.handle(i);
      if (id.startsWith('a:')) return await apply.handle(i);
      if (id.startsWith('r:')) return await reports.handle(i);
      if (id.startsWith('k:')) return await sticky.handle(i);
      if (id.startsWith('m:')) return await servermap.handle(i);
      if (id.startsWith('h:')) return await host.handle(i);
      if (id.startsWith('e:')) return await eco.handle(i);
      if (id.startsWith('t:')) return await top.handle(i, client);
      if (id.startsWith('sh:')) return await shop.handle(i);
      if (id.startsWith('ar:')) return await autoreply.handle(i);
      if (id.startsWith('hp:')) return await help.handle(i);
      if (id.startsWith('s:')) return await status.handle(i, client);
    } catch (e) {
      console.error('[interaction]', e);
      if (i.isAutocomplete?.()) return;
      const p = { content: 'صار خطأ، حاول مرة ثانية.', flags: MessageFlags.Ephemeral };
      if (i.replied || i.deferred) i.followUp(p).catch(() => {}); else i.reply(p).catch(() => {});
    }
  });
  return client;
}

async function main() {
  for (const withContent of [true, false]) {
    const client = makeClient(withContent);
    try { await client.login(process.env.TOKEN); return; }
    catch (e) {
      client.destroy();
      if (withContent && /disallowed intents/i.test(e.message)) {
        console.warn('[intents] Message Content Intent مو مفعّل، البوت بيشتغل بدونه (الأوامر النصية ولوق نص الرسائل معطلين). فعّله من Developer Portal ← Bot ← Privileged Gateway Intents ← Message Content Intent.');
        continue;
      }
      throw e;
    }
  }
}

process.on('unhandledRejection', e => console.error('[unhandled]', e));
process.on('SIGTERM', () => process.exit(0));
main().catch(e => { console.error('[login]', e.message); process.exit(1); });
