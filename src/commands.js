const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, PermissionsBitField } = require('discord.js');
const ui = require('./ui');
const host = require('./host');
const status = require('./status');
const bans = require('./bans');
const sticky = require('./sticky');
const servermap = require('./servermap');
const backup = require('./backup');
const extra = require('./commands2');
const db = require('./db');
const voice = require('./voice');
const apply = require('./apply');
const { NAMES } = require('./social');
const socialSys = require('./social');
const { E } = require('./icons');
const { BRAND } = require('./config');

const EPH = MessageFlags.Ephemeral;
const say = (i, t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));
const LOGCH = [ChannelType.GuildText, ChannelType.GuildForum, ChannelType.GuildAnnouncement];
const ADMIN = PermissionFlagsBits.ManageGuild;

const setup = new SlashCommandBuilder().setName('setup').setDescription('إعدادات البوت').setDefaultMemberPermissions(ADMIN)
  .addSubcommand(s => s.setName('voice').setDescription('تفعيل نظام الرومات المؤقتة ونشر لوحة التحكم')
    .addChannelOption(o => o.setName('creator').setDescription('روم الفويس اللي يدخله العضو عشان ينشأ روم').addChannelTypes(ChannelType.GuildVoice).setRequired(true))
    .addChannelOption(o => o.setName('panel').setDescription('الروم اللي تنزل فيه لوحة التحكم').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addChannelOption(o => o.setName('category').setDescription('الكاتجوري اللي تنفتح فيه الرومات').addChannelTypes(ChannelType.GuildCategory)))
  .addSubcommand(s => s.setName('logs').setDescription('تحديد روم لوقات الفويس')
    .addStringOption(o => o.setName('type').setDescription('نوع اللوق').setRequired(true).addChoices(
      { name: 'الكل', value: 'all' }, { name: 'دخول', value: 'join' }, { name: 'خروج/فصل', value: 'leave' },
      { name: 'نقل', value: 'move' }, { name: 'ميوت', value: 'mute' }, { name: 'ديفن', value: 'deafen' },
      { name: 'إنشاء/حذف الرومات المؤقتة', value: 'room' }, { name: 'توثيق/حظر الرومات', value: 'trust' }, { name: 'الإدارة (باند/تايم/تحذير)', value: 'mod' },
      { name: 'السجن', value: 'jail' }, { name: 'المخالفات الصوتية', value: 'violation' }, { name: 'حذف رسائل', value: 'msgdelete' },
      { name: 'تعديل رسائل', value: 'msgedit' }, { name: 'حذف صور', value: 'msgimage' }))
    .addChannelOption(o => o.setName('channel').setDescription('الروم (يدعم المنتدى/threads only)').addChannelTypes(...LOGCH).setRequired(true)))
  .addSubcommand(s => s.setName('logs-auto').setDescription('إنشاء كاتجوري وقنوات اللوقات تلقائياً (مخفية عن الأعضاء)'))
  .addSubcommand(s => s.setName('image').setDescription('صورة لوحة التحكم')
    .addStringOption(o => o.setName('url').setDescription('رابط الصورة'))
    .addAttachmentOption(o => o.setName('file').setDescription('أو ارفع صورة')))
  .addSubcommand(s => s.setName('musicbot').setDescription('تحديد بوت الموسيقى لزر Music Bot')
    .addUserOption(o => o.setName('bot').setDescription('بوت الموسيقى').setRequired(true)))
  .addSubcommand(s => s.setName('report').setDescription('إعدادات زر Report Vandalism')
    .addChannelOption(o => o.setName('channel').setDescription('روم البلاغات').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('رتبة تنمنشن مع البلاغ')));

const social = new SlashCommandBuilder().setName('social').setDescription('ربط حسابات السوشل ميديا').setDefaultMemberPermissions(ADMIN)
  .addSubcommand(s => s.setName('add').setDescription('ربط حساب')
    .addStringOption(o => o.setName('platform').setDescription('المنصة').setRequired(true).addChoices(...Object.entries(NAMES).map(([v, n]) => ({ name: n, value: v }))))
    .addStringOption(o => o.setName('username').setDescription('اليوزر أو رابط الحساب (للـ RSS رابط الفيد)').setRequired(true))
    .addChannelOption(o => o.setName('channel').setDescription('روم الإشعارات').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true))
    .addStringOption(o => o.setName('mode').setDescription('وش يرسل؟').setRequired(true).addChoices({ name: 'الكل (بث + مقاطع)', value: 'all' }, { name: 'البث فقط', value: 'live' }, { name: 'المقاطع/المنشورات فقط', value: 'posts' }))
    .addStringOption(o => o.setName('mention').setDescription('المنشن').addChoices({ name: 'بدون', value: 'none' }, { name: '@everyone', value: 'everyone' }, { name: '@here', value: 'here' }, { name: 'رتبة (حدد الرتبة تحت)', value: 'role' }))
    .addRoleOption(o => o.setName('role').setDescription('الرتبة لو اخترت منشن رتبة'))
    .addStringOption(o => o.setName('message').setDescription('رسالة مخصصة: {mention} {user} {title} {url} {platform}')))
  .addSubcommand(s => s.setName('list').setDescription('عرض الحسابات المربوطة'))
  .addSubcommand(s => s.setName('test').setDescription('إرسال إشعار تجريبي للتأكد من الربط').addStringOption(o => o.setName('id').setDescription('الآيدي من /social list').setRequired(true)))
  .addSubcommand(s => s.setName('remove').setDescription('حذف حساب').addStringOption(o => o.setName('id').setDescription('الآيدي من /social list').setRequired(true)));

const applyCmd = new SlashCommandBuilder().setName('apply').setDescription('نظام التقديمات').setDefaultMemberPermissions(ADMIN)
  .addSubcommand(s => s.setName('create').setDescription('إنشاء تقديم جديد')
    .addStringOption(o => o.setName('form').setDescription('اسم قصير بالإنجليزي').setRequired(true))
    .addStringOption(o => o.setName('title').setDescription('عنوان التقديم').setRequired(true))
    .addChannelOption(o => o.setName('results').setDescription('روم استقبال التقديمات').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addRoleOption(o => o.setName('accept_role').setDescription('الرتبة اللي تنعطى عند القبول'))
    .addRoleOption(o => o.setName('reviewer_role').setDescription('رتبة المراجعين'))
    .addStringOption(o => o.setName('description').setDescription('وصف اللوحة')))
  .addSubcommand(s => s.setName('question-add').setDescription('إضافة سؤال')
    .addStringOption(o => o.setName('form').setDescription('اسم التقديم').setRequired(true))
    .addStringOption(o => o.setName('question').setDescription('السؤال').setRequired(true))
    .addStringOption(o => o.setName('style').setDescription('نوع الإجابة').addChoices({ name: 'قصيرة', value: 'short' }, { name: 'طويلة', value: 'long' }))
    .addBooleanOption(o => o.setName('required').setDescription('إجباري؟')))
  .addSubcommand(s => s.setName('question-remove').setDescription('حذف سؤال')
    .addStringOption(o => o.setName('form').setDescription('اسم التقديم').setRequired(true))
    .addIntegerOption(o => o.setName('number').setDescription('رقم السؤال').setRequired(true).setMinValue(1)))
  .addSubcommand(s => s.setName('panel').setDescription('نشر لوحة التقديم')
    .addStringOption(o => o.setName('form').setDescription('اسم التقديم').setRequired(true))
    .addChannelOption(o => o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addStringOption(o => o.setName('image').setDescription('رابط صورة (اختياري)')))
  .addSubcommand(s => s.setName('toggle').setDescription('فتح/قفل التقديم').addStringOption(o => o.setName('form').setDescription('اسم التقديم').setRequired(true)))
  .addSubcommand(s => s.setName('delete').setDescription('حذف تقديم').addStringOption(o => o.setName('form').setDescription('اسم التقديم').setRequired(true)))
  .addSubcommand(s => s.setName('list').setDescription('عرض التقديمات'));

const OWN = PermissionFlagsBits.Administrator;
const runCmd = new SlashCommandBuilder().setName('تشغيل').setDescription('تشغيل بوت جديد على نفس استضافة Teem Leo').setDefaultMemberPermissions(OWN);
const statusCmd = new SlashCommandBuilder().setName('حالة').setDescription('التحكم بحالة Teem Leo والبوتات المستضافة').setDefaultMemberPermissions(OWN);
const nameOpt = o => o.setName('name').setDescription('اسم البوت (المجلد)').setAutocomplete(true).setRequired(true);
const hostCmd = new SlashCommandBuilder().setName('host').setDescription('إدارة البوتات المستضافة').setDefaultMemberPermissions(OWN)
  .addSubcommand(s => s.setName('upload').setDescription('رفع بوت كملف zip')
    .addAttachmentOption(o => o.setName('file').setDescription('ملف zip للبوت').setRequired(true))
    .addStringOption(o => o.setName('name').setDescription('اسم المجلد (اختياري)')))
  .addSubcommand(s => s.setName('list').setDescription('عرض البوتات'))
  .addSubcommand(s => s.setName('stop').setDescription('إيقاف بوت').addStringOption(nameOpt))
  .addSubcommand(s => s.setName('restart').setDescription('إعادة تشغيل بوت').addStringOption(nameOpt))
  .addSubcommand(s => s.setName('logs').setDescription('سجل البوت').addStringOption(nameOpt))
  .addSubcommand(s => s.setName('remove').setDescription('حذف بوت نهائياً').addStringOption(nameOpt));

const tempban = new SlashCommandBuilder().setName('tempban').setDescription('منع عضو من إنشاء رومات مؤقتة').setDefaultMemberPermissions(ADMIN)
  .addSubcommand(s => s.setName('add').setDescription('باند أو تايم أوت من الرومات المؤقتة')
    .addUserOption(o => o.setName('user').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('duration').setDescription('المدة: 30m / 2h / 7d (فاضي = دائم)'))
    .addStringOption(o => o.setName('reason').setDescription('السبب')))
  .addSubcommand(s => s.setName('remove').setDescription('فك المنع').addUserOption(o => o.setName('user').setDescription('العضو').setRequired(true)))
  .addSubcommand(s => s.setName('list').setDescription('قائمة الممنوعين'));

const stickyCmd = new SlashCommandBuilder().setName('sticky').setDescription('تعليمات ثابتة لكل روم (ترجع تحت كل رسالة)').setDefaultMemberPermissions(ADMIN)
  .addSubcommand(s => s.setName('set').setDescription('كتابة أو تعديل تعليمات روم')
    .addChannelOption(o => o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)))
  .addSubcommand(s => s.setName('remove').setDescription('حذف تعليمات روم')
    .addChannelOption(o => o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)))
  .addSubcommand(s => s.setName('list').setDescription('عرض الرومات اللي فيها تعليمات'));

const MAPCH = [ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildStageVoice];
const mapCmd = new SlashCommandBuilder().setName('map').setDescription('خريطة السيرفر: شرح كل روم').setDefaultMemberPermissions(ADMIN)
  .addSubcommand(s => s.setName('add').setDescription('إضافة أو تعديل شرح روم')
    .addChannelOption(o => o.setName('channel').setDescription('الروم').addChannelTypes(...MAPCH).setRequired(true)))
  .addSubcommand(s => s.setName('remove').setDescription('حذف شرح روم من الخريطة')
    .addChannelOption(o => o.setName('channel').setDescription('الروم').addChannelTypes(...MAPCH).setRequired(true)))
  .addSubcommand(s => s.setName('list').setDescription('عرض الرومات المشروحة'))
  .addSubcommand(s => s.setName('publish').setDescription('نشر الخريطة (وتتحدث لحالها بعدها)')
    .addChannelOption(o => o.setName('channel').setDescription('الروم اللي تنزل فيه الخريطة').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true))
    .addStringOption(o => o.setName('title').setDescription('عنوان الخريطة'))
    .addStringOption(o => o.setName('image').setDescription('رابط صورة للخريطة')));

const backupCmd = new SlashCommandBuilder().setName('backup').setDescription('إرسال نسخة احتياطية الحين على الخاص').setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
const restoreCmd = new SlashCommandBuilder().setName('restore').setDescription('استرجاع كل شي من ملف نسخة احتياطية').setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addAttachmentOption(o => o.setName('file').setDescription('ملف النسخة (zip). لو تركته فاضي يستخدم آخر نسخة محفوظة محلياً'));

async function register(client) {
  const body = [setup, social, applyCmd, runCmd, statusCmd, hostCmd, tempban, stickyCmd, mapCmd, backupCmd, restoreCmd, ...extra.builders].map(c => c.toJSON());
  if (process.env.GUILD_ID) await client.guilds.cache.get(process.env.GUILD_ID)?.commands.set(body);
  else await client.application.commands.set(body);
  console.log('[commands] registered');
}

async function run(i) {
  if (await extra.run(i)) return;
  const g = db.guild(i.guildId);
  if (i.commandName === 'apply') return apply.command(i);
  if (i.commandName === 'تشغيل') return host.panel(i);
  if (i.commandName === 'حالة') return status.panel(i);
  if (i.commandName === 'host') return host.command(i);
  if (i.commandName === 'backup') return backup.backupNow(i);
  if (i.commandName === 'restore') return backup.restore(i);
  if (i.commandName === 'sticky') return sticky.command(i);
  if (i.commandName === 'map') return servermap.command(i);
  if (i.commandName === 'tempban') {
    const sub = i.options.getSubcommand();
    if (sub === 'list') {
      const t = Object.entries(g.voice.bans).filter(([id]) => bans.active(g, id)).map(([id, b]) => `<@${id}> — ${bans.when(b)}${b.reason ? ` • ${b.reason}` : ''}`).join('\n') || 'ما فيه ممنوعين.';
      return i.reply(ui.msg(ui.box({ title: 'Temp room bans', body: t.slice(0, 3500), footer: BRAND }), { eph: true }));
    }
    const u = i.options.getUser('user');
    if (sub === 'remove') return say(i, bans.remove(g, u.id) ? `تم فك المنع عن <@${u.id}>.` : 'هذا العضو ما عليه منع.', true);
    const ms = bans.parse(i.options.getString('duration'));
    if (Number.isNaN(ms)) return say(i, 'مدة غير صحيحة. مثال: `30m` أو `2h` أو `7d`.', false);
    bans.add(g, u.id, { until: ms ? Date.now() + ms : null, reason: i.options.getString('reason') || '', by: i.user.id });
    const m = await i.guild.members.fetch(u.id).catch(() => null);
    if (m?.voice.channelId && g.voice.rooms[m.voice.channelId]) await m.voice.disconnect().catch(() => {});
    return say(i, `تم منع <@${u.id}> من إنشاء رومات مؤقتة (${bans.when({ until: ms ? Date.now() + ms : null })}).`);
  }

  if (i.commandName === 'social') {
    const sub = i.options.getSubcommand();
    if (sub === 'add') {
      await i.deferReply({ flags: EPH });
      const mention = i.options.getString('mention') || 'none', role = i.options.getRole('role');
      try {
        const { sub: item, found } = await socialSys.addSub(i.client, i.guildId, {
          platform: i.options.getString('platform'), username: i.options.getString('username'),
          channelId: i.options.getChannel('channel').id, mode: i.options.getString('mode'),
          mention: { type: mention, id: role?.id }, message: i.options.getString('message'),
        });
        const now = found.live ? `${E('live')} مباشر الحين: ${found.live}` : found.latest ? `آخر منشور: ${found.latest}` : 'ما لقيت بث ولا منشورات حالياً (لو المفروض فيه، تأكد من اليوزر أو استخدم RSSHUB).';
        return i.editReply(`${E('check')} تم ربط **${NAMES[item.platform]}** \`${item.username}\` (آيدي: \`${item.id}\`)\n${now}\nجرّب الإشعار بـ \`/social test id:${item.id}\``);
      } catch (e) { return i.editReply(`${E('cross')} فشل الربط: ${e.message}`); }
    }
    if (sub === 'test') {
      const item = g.social.find(s => s.id === i.options.getString('id'));
      if (!item) return say(i, 'ما لقيت هذا الآيدي.', false);
      await i.deferReply({ flags: EPH });
      try { const k = await socialSys.sendTest(i.client, i.guildId, item); return i.editReply(`${E('check')} تم إرسال إشعار تجريبي (${k === 'live' ? 'بث' : 'منشور'}) في <#${item.channelId}>.`); }
      catch (e) { return i.editReply(`${E('cross')} ${e.message}`); }
    }
    if (sub === 'list') {
      const t = g.social.map(s => `\`${s.id}\` ${E('p_' + s.platform)} **${NAMES[s.platform]}** ${s.username} → <#${s.channelId}> • ${s.mode}${s.err ? ` • ⚠ ${s.err}` : s.lastCheck ? ` • ✓ <t:${Math.floor(s.lastCheck / 1000)}:R>` : ' • لم يُفحص بعد'}`).join('\n') || 'ما فيه حسابات مربوطة.';
      return i.reply(ui.msg(ui.box({ title: 'Social accounts', body: t, footer: BRAND }), { eph: true }));
    }
    if (sub === 'remove') {
      const id = i.options.getString('id'), n = g.social.length;
      g.social = g.social.filter(s => s.id !== id); db.save();
      return say(i, n === g.social.length ? 'ما لقيت هذا الآيدي.' : 'تم الحذف.', n !== g.social.length);
    }
  }

  if (i.commandName === 'setup') {
    const sub = i.options.getSubcommand();
    if (sub === 'voice') {
      g.voice.creator = i.options.getChannel('creator').id;
      g.voice.category = i.options.getChannel('category')?.id || null;
      db.save();
      await i.options.getChannel('panel').send(voice.panelPayload(i.guild));
      return say(i, 'تم تفعيل نظام الرومات المؤقتة ونشر اللوحة.');
    }
    if (sub === 'logs') {
      const t = i.options.getString('type'), ch = i.options.getChannel('channel').id;
      for (const k of t === 'all' ? ['join', 'leave', 'move', 'mute', 'deafen'] : [t]) g.logs[k] = ch;
      db.save(); return say(i, 'تم تحديد روم اللوقات.');
    }
    if (sub === 'logs-auto') {
      await i.deferReply({ flags: EPH });
      const cat = await i.guild.channels.create({
        name: 'Voice Logs', type: ChannelType.GuildCategory,
        permissionOverwrites: [{ id: i.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] }],
      });
      for (const [k, n] of [['join', 'join-logs'], ['leave', 'disconnect-logs'], ['move', 'move-logs'], ['mute', 'mute-logs'], ['deafen', 'deafen-logs'], ['room', 'log-create'], ['trust', 'log-trust'], ['mod', 'log-mod'], ['jail', 'log-jail'], ['violation', 'log-violation'], ['msgdelete', 'log-msg-delete'], ['msgedit', 'log-msg-edit'], ['msgimage', 'log-images']]) {
        g.logs[k] = (await i.guild.channels.create({ name: n, type: ChannelType.GuildText, parent: cat.id })).id;
      }
      db.save(); return i.editReply(`${E('check')} تم إنشاء قنوات اللوقات.`);
    }
    if (sub === 'image') {
      const url = i.options.getString('url') || i.options.getAttachment('file')?.url;
      if (!url) return say(i, 'حط رابط أو ارفع صورة.', false);
      g.settings.panelImage = url; db.save(); return say(i, 'تم حفظ الصورة. أعد نشر اللوحة بـ `/setup voice` عشان تظهر.');
    }
    if (sub === 'musicbot') { const id = i.options.getUser('bot').id; g.settings.musicBot = id; g.settings.musicBots = [...new Set([...(g.settings.musicBots || []), id])]; db.save(); return say(i, 'تمت إضافة بوت الموسيقى للمجموعة.'); }
    if (sub === 'report') { g.settings.reportChannel = i.options.getChannel('channel').id; g.settings.reportRole = i.options.getRole('role')?.id || null; db.save(); return say(i, 'تم.'); }
  }
}

module.exports = { register, run };
