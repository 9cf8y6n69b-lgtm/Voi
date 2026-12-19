// ملف الإعدادات: leo (أو leo.env أو .env) — أول واحد موجود ينقرأ
const fs = require('fs');
const path = require('path');
for (const f of ['leo', 'leo.env', '.env']) {
  const p = path.join(__dirname, f);
  if (fs.existsSync(p) && fs.statSync(p).isFile()) { require('dotenv').config({ path: p }); break; }
}
const { Client, GatewayIntentBits, Events, MessageFlags } = require('discord.js');
const icons = require('./src/icons');
const commands = require('./src/commands');
const voice = require('./src/voice');
const logs = require('./src/logs');
const social = require('./src/social');
const apply = require('./src/apply');
const host = require('./src/host');
const status = require('./src/status');
const reports = require('./src/reports');
const owner = require('./src/owner');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

voice.start(client);
social.start(client);

client.once(Events.ClientReady, async () => {
  console.log(`Teem Leo online as ${client.user.tag}`);
  await owner.load(client);
  status.applySaved(client);
  await icons.ensure(client);
  await commands.register(client).catch(e => console.error('[commands]', e.message));
  host.autostart();
});

client.on(Events.VoiceStateUpdate, (o, n) => {
  voice.onVoice(o, n).catch(e => console.error('[voice]', e));
  logs.onVoice(o, n).catch(e => console.error('[logs]', e));
});

client.on(Events.InteractionCreate, async i => {
  try {
    if (i.isAutocomplete()) return await host.autocomplete(i);
    if (i.isChatInputCommand()) return await commands.run(i);
    const id = i.customId || '';
    if (id.startsWith('v:')) return await voice.handle(i);
    if (id.startsWith('a:')) return await apply.handle(i);
    if (id.startsWith('r:')) return await reports.handle(i);
    if (id.startsWith('h:')) return await host.handle(i);
    if (id.startsWith('s:')) return await status.handle(i, client);
  } catch (e) {
    console.error('[interaction]', e);
    if (i.isAutocomplete?.()) return;
    const p = { content: 'صار خطأ، حاول مرة ثانية.', flags: MessageFlags.Ephemeral };
    if (i.replied || i.deferred) i.followUp(p).catch(() => {}); else i.reply(p).catch(() => {});
  }
});

process.on('unhandledRejection', e => console.error('[unhandled]', e));
process.on('SIGTERM', () => process.exit(0));
client.login(process.env.TOKEN);
