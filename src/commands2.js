const { SlashCommandBuilder: S, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const jail = require('./jail');
const eco = require('./eco');
const top = require('./top');
const shop = require('./shop');
const mod = require('./modactions');
const prefix = require('./prefix');
const autoreply = require('./autoreply');
const archive = require('./archive');
const rolecmd = require('./rolecmd');
const help = require('./help');

const TXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const ch = (o, name = 'channel', desc = 'الروم', types = TXT) => o.setName(name).setDescription(desc).addChannelTypes(...types).setRequired(true);
const usr = (o, req = true) => o.setName('user').setDescription('العضو').setRequired(req);
const rsn = o => o.setName('reason').setDescription('السبب');
const dur = (req = true) => o => o.setName('duration').setDescription('المدة: 30m / 2h / 1d').setRequired(req);
const name = o => o.setName('name').setDescription('الاسم').setRequired(true);
const price = o => o.setName('price').setDescription('السعر بالنقاط').setRequired(true).setMinValue(1);
const desc = o => o.setName('desc').setDescription('وصف');
const stock = o => o.setName('stock').setDescription('المخزون (فاضي = غير محدود)').setMinValue(1);
const limit = o => o.setName('limit').setDescription('الحد لكل عضو').setMinValue(1);

const arOpts = s => s
  .addStringOption(o => o.setName('match').setDescription('طريقة المطابقة').addChoices({ name: 'موجودة بجملة', value: 'contains' }, { name: 'نفس الكلمة فقط', value: 'exact' }))
  .addRoleOption(o => o.setName('role').setDescription('رتبة مطلوبة (فاضي = الجميع)'))
  .addChannelOption(o => o.setName('channel').setDescription('روم (فاضي = كل الرومات)').addChannelTypes(...TXT))
  .addChannelOption(o => o.setName('channel2').setDescription('روم ثاني').addChannelTypes(...TXT))
  .addChannelOption(o => o.setName('channel3').setDescription('روم ثالث').addChannelTypes(...TXT))
  .addIntegerOption(o => o.setName('cooldown').setDescription('ثواني انتظار بين الردود لنفس العضو (الافتراضي 30)').setMinValue(0).setMaxValue(3600));

const builders = [
  new S().setName('jail').setDescription('نظام السجن').setDefaultMemberPermissions(P.ModerateMembers)
    .addSubcommand(s => s.setName('setup').setDescription('تجهيز السجن (رتبة + روم صوتي + روم تعليمات + إخفاء الرومات)'))
    .addSubcommand(s => s.setName('add').setDescription('سجن عضو').addUserOption(usr).addStringOption(dur()).addStringOption(rsn))
    .addSubcommand(s => s.setName('release').setDescription('الإفراج عن عضو').addUserOption(usr).addStringOption(rsn))
    .addSubcommand(s => s.setName('list').setDescription('السجناء الحاليين'))
    .addSubcommand(s => s.setName('history').setDescription('سوابق عضو').addUserOption(usr))
    .addSubcommand(s => s.setName('immune').setDescription('رتبة مستثناة من السجن التلقائي واليدوي').addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)).addBooleanOption(o => o.setName('remove').setDescription('حذفها من القائمة')))
    .addSubcommand(s => s.setName('keep').setDescription('رتبة يحتفظ فيها السجين (ما تنسحب)').addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)).addBooleanOption(o => o.setName('remove').setDescription('حذفها من القائمة')))
    .addSubcommand(s => s.setName('quran').setDescription('مصدر القرآن (رابط مجلد mp3 بأسماء 001.mp3 ...)').addStringOption(o => o.setName('url').setDescription('الرابط').setRequired(true)))
    .addSubcommand(s => s.setName('durations').setDescription('مدد المخالفات المتصاعدة').addStringOption(o => o.setName('list').setDescription('مثال: 30m,2h,6h,1d').setRequired(true))),

  new S().setName('eco').setDescription('إعدادات النقاط والستريك والتوب').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('streak').setDescription('روم الستريك').addChannelOption(o => ch(o)))
    .addSubcommand(s => s.setName('streak-panel').setDescription('نشر لوحة الستريك').addChannelOption(o => ch(o)))
    .addSubcommand(s => s.setName('top').setDescription('نشر رسالة التوب المتحركة').addChannelOption(o => ch(o)))
    .addSubcommand(s => s.setName('config').setDescription('ضبط قيمة')
      .addStringOption(o => o.setName('option').setDescription('الخيار').setRequired(true).addChoices(
        { name: 'سعر الاسترجاع الأساسي', value: 'restoreBase' }, { name: 'زيادة السعر لكل يوم ستريك', value: 'restorePer' },
        { name: 'نقاط الرسالة', value: 'chatPts' }, { name: 'ثواني بين رسائل النقاط', value: 'chatCooldown' }, { name: 'حد نقاط الشات اليومي', value: 'chatCap' },
        { name: 'نقاط الفويس بالدقيقة', value: 'voicePts' }, { name: 'حد نقاط الفويس اليومي', value: 'voiceCap' }))
      .addIntegerOption(o => o.setName('value').setDescription('القيمة').setRequired(true).setMinValue(0)))
    .addSubcommand(s => s.setName('milestone').setDescription('جائزة لمرحلة ستريك')
      .addIntegerOption(o => o.setName('days').setDescription('عدد الأيام').setRequired(true).setMinValue(1))
      .addIntegerOption(o => o.setName('points').setDescription('النقاط'))
      .addRoleOption(o => o.setName('role').setDescription('رتبة')))
    .addSubcommand(s => s.setName('stats').setDescription('عرض الإعدادات')),

  new S().setName('points').setDescription('إدارة النقاط').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('give').setDescription('إعطاء نقاط').addUserOption(usr).addIntegerOption(o => o.setName('amount').setDescription('العدد').setRequired(true).setMinValue(1)))
    .addSubcommand(s => s.setName('remove').setDescription('خصم نقاط').addUserOption(usr).addIntegerOption(o => o.setName('amount').setDescription('العدد').setRequired(true).setMinValue(1)))
    .addSubcommand(s => s.setName('set').setDescription('ضبط رصيد').addUserOption(usr).addIntegerOption(o => o.setName('amount').setDescription('العدد').setRequired(true).setMinValue(0))),
  new S().setName('balance').setDescription('رصيد النقاط').addUserOption(o => usr(o, false)),

  new S().setName('shop').setDescription('المتجر').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('add-role').setDescription('منتج: رتبة').addStringOption(name).addIntegerOption(price).addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true))
      .addIntegerOption(o => o.setName('hours').setDescription('مدة الرتبة بالساعات (فاضي = دائمة)').setMinValue(1)).addIntegerOption(stock).addIntegerOption(limit).addStringOption(desc))
    .addSubcommand(s => s.setName('add-shield').setDescription('منتج: درع ستريك').addStringOption(name).addIntegerOption(price).addIntegerOption(stock).addIntegerOption(limit).addStringOption(desc))
    .addSubcommand(s => s.setName('add-code').setDescription('منتج: أكواد تتسلّم تلقائياً').addStringOption(name).addIntegerOption(price).addStringOption(o => o.setName('codes').setDescription('الأكواد مفصولة بفاصلة').setRequired(true)).addIntegerOption(limit).addStringOption(desc))
    .addSubcommand(s => s.setName('add-manual').setDescription('منتج: يدوي (الإدارة تسلّمه)').addStringOption(name).addIntegerOption(price).addIntegerOption(stock).addIntegerOption(limit).addStringOption(desc))
    .addSubcommand(s => s.setName('remove').setDescription('حذف منتج').addStringOption(o => o.setName('id').setDescription('الآيدي').setRequired(true)))
    .addSubcommand(s => s.setName('list').setDescription('المنتجات'))
    .addSubcommand(s => s.setName('panel').setDescription('نشر المتجر').addChannelOption(o => ch(o)))
    .addSubcommand(s => s.setName('log').setDescription('روم لوق المشتريات').addChannelOption(o => ch(o))),

  new S().setName('task').setDescription('مهام تعطي نقاط').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('add').setDescription('إضافة مهمة').addStringOption(name).addStringOption(o => o.setName('url').setDescription('الرابط').setRequired(true))
      .addIntegerOption(o => o.setName('reward').setDescription('النقاط').setRequired(true).setMinValue(1)).addStringOption(desc)
      .addIntegerOption(o => o.setName('cooldown_hours').setDescription('كل كم ساعة تتكرر (فاضي = مرة وحدة)').setMinValue(1)))
    .addSubcommand(s => s.setName('remove').setDescription('حذف مهمة').addStringOption(o => o.setName('id').setDescription('الآيدي').setRequired(true)))
    .addSubcommand(s => s.setName('list').setDescription('المهام'))
    .addSubcommand(s => s.setName('panel').setDescription('نشر المهام').addChannelOption(o => ch(o))),

  new S().setName('ban').setDescription('باند عضو').setDefaultMemberPermissions(P.BanMembers).addUserOption(usr).addStringOption(rsn)
    .addIntegerOption(o => o.setName('delete_days').setDescription('حذف رسائله (أيام)').setMinValue(0).setMaxValue(7)),
  new S().setName('unban').setDescription('فك باند').setDefaultMemberPermissions(P.BanMembers).addStringOption(o => o.setName('user_id').setDescription('آيدي العضو').setRequired(true)).addStringOption(rsn),
  new S().setName('kick').setDescription('طرد عضو').setDefaultMemberPermissions(P.KickMembers).addUserOption(usr).addStringOption(rsn),
  new S().setName('timeout').setDescription('تايم أوت').setDefaultMemberPermissions(P.ModerateMembers).addUserOption(usr).addStringOption(dur()).addStringOption(rsn),
  new S().setName('untimeout').setDescription('فك تايم أوت').setDefaultMemberPermissions(P.ModerateMembers).addUserOption(usr).addStringOption(rsn),
  new S().setName('warn').setDescription('تحذير (مع رتبة حسب العدد)').setDefaultMemberPermissions(P.ModerateMembers).addUserOption(usr).addStringOption(rsn),
  new S().setName('warns').setDescription('تحذيرات عضو').setDefaultMemberPermissions(P.ModerateMembers).addUserOption(usr),
  new S().setName('mod').setDescription('إعدادات الإدارة').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('warn-roles').setDescription('رتب التحذيرات (1 ثم 2 ثم 3)')
      .addRoleOption(o => o.setName('level1').setDescription('رتبة التحذير الأول').setRequired(true))
      .addRoleOption(o => o.setName('level2').setDescription('رتبة التحذير الثاني')).addRoleOption(o => o.setName('level3').setDescription('رتبة التحذير الثالث وما بعده')))
    .addSubcommand(s => s.setName('clear-warns').setDescription('مسح تحذيرات عضو').addUserOption(usr)),

  new S().setName('prefix').setDescription('البريفكس والأوامر النصية').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('set').setDescription('تغيير البريفكس').addStringOption(o => o.setName('value').setDescription('مثال: - أو ! أو .').setRequired(true).setMaxLength(5)))
    .addSubcommand(s => s.setName('mode').setDescription('وضع الأوامر النصية').addStringOption(o => o.setName('mode').setDescription('الوضع').setRequired(true).addChoices(
      { name: 'بريفكس فقط', value: 'prefix' }, { name: 'بدون بريفكس فقط', value: 'none' }, { name: 'الاثنين', value: 'both' })))
    .addSubcommand(s => s.setName('show').setDescription('عرض الإعدادات')),

  new S().setName('music').setDescription('بوتات الموسيقى لزر الروم المؤقت').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('add').setDescription('إضافة بوت موسيقى').addUserOption(o => o.setName('bot').setDescription('البوت').setRequired(true)))
    .addSubcommand(s => s.setName('remove').setDescription('حذف بوت موسيقى').addUserOption(o => o.setName('bot').setDescription('البوت').setRequired(true)))
    .addSubcommand(s => s.setName('list').setDescription('بوتات الموسيقى')),

  new S().setName('help').setDescription('عرض كل الأوامر'),
  new S().setName('الاوامر').setDescription('عرض كل الأوامر'),

  new S().setName('autoreply').setDescription('الردود التلقائية').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => arOpts(s.setName('add').setDescription('رد تلقائي جديد (كلمة ← رد)')))
    .addSubcommand(s => arOpts(s.setName('edit').setDescription('تعديل رد').addStringOption(o => o.setName('id').setDescription('الآيدي من /autoreply list').setRequired(true))))
    .addSubcommand(s => s.setName('list').setDescription('عرض الردود'))
    .addSubcommand(s => s.setName('remove').setDescription('حذف رد').addStringOption(o => o.setName('id').setDescription('الآيدي').setRequired(true)))
    .addSubcommand(s => ['channel', 'channel2', 'channel3', 'channel4', 'channel5'].reduce((b, n) => b.addChannelOption(o => o.setName(n).setDescription('روم').addChannelTypes(...TXT)), s.setName('channels').setDescription('تحديد رومات رد (فاضي = كل الرومات)').addStringOption(o => o.setName('id').setDescription('الآيدي').setRequired(true))).addBooleanOption(o => o.setName('all').setDescription('كل الرومات'))),

  new S().setName('archive').setDescription('الأرشيف').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('channel').setDescription('روم الأرشيف').addChannelOption(o => ch(o)))
    .addSubcommand(s => s.setName('mode').setDescription('شكل الأرشيف').addStringOption(o => o.setName('mode').setDescription('الشكل').setRequired(true).addChoices({ name: 'رسالة', value: 'message' }, { name: 'ملف', value: 'file' }, { name: 'رسالة + ملف', value: 'both' })))
    .addSubcommand(s => s.setName('role').setDescription('رتبة مسموح لها بالأرشفة').addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)).addBooleanOption(o => o.setName('remove').setDescription('حذفها من القائمة')))
    .addSubcommand(s => s.setName('save').setDescription('أرشفة رسالة بالآيدي').addStringOption(o => o.setName('message_id').setDescription('آيدي الرسالة').setRequired(true)).addChannelOption(o => o.setName('channel').setDescription('روم الرسالة (الافتراضي هذا الروم)').addChannelTypes(...TXT)))
    .addSubcommand(s => s.setName('show').setDescription('عرض الإعدادات')),

  new S().setName('rolecmd').setDescription('أوامر رتب مخصصة (مثل: صور @عضو)').setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand(s => s.setName('add').setDescription('إضافة أمر رتبة').addStringOption(o => o.setName('word').setDescription('الكلمة مثل: صور').setRequired(true)).addRoleOption(o => o.setName('role').setDescription('الرتبة اللي تنعطى').setRequired(true))
      .addStringOption(o => o.setName('reply').setDescription('رد بعد الإعطاء: {target} {role} {user}')).addStringOption(o => o.setName('remove_word').setDescription('كلمة سحب الرتبة (اختياري)'))
      .addRoleOption(o => o.setName('allowed_role').setDescription('رتبة تقدر تستخدم الأمر (غير إدارة الرتب)')))
    .addSubcommand(s => s.setName('list').setDescription('عرض الأوامر'))
    .addSubcommand(s => s.setName('remove').setDescription('حذف أمر').addStringOption(o => o.setName('id').setDescription('الآيدي').setRequired(true))),
];

const MOD = new Set(['ban', 'unban', 'kick', 'timeout', 'untimeout', 'warn', 'warns', 'mod']);

async function run(i) {
  const n = i.commandName;
  if (n === 'jail') { await jail.command(i); return true; }
  if (n === 'eco') {
    if (i.options.getSubcommand() === 'top') {
      await i.deferReply({ flags: ui.EPH });
      try { await top.publish(i.client, i.guild, i.options.getChannel('channel')); await i.editReply(`${E('check')} تم نشر التوب. يتحدث كل دقيقتين.`); }
      catch (e) { await i.editReply(`${E('cross')} ${e.message}`); }
      return true;
    }
    await eco.command(i); return true;
  }
  if (n === 'points' || n === 'balance') { await eco.command(i); return true; }
  if (n === 'shop' || n === 'task') { await shop.command(i); return true; }
  if (MOD.has(n)) { await mod.slash(i); return true; }
  if (n === 'prefix') { await prefix.command(i); return true; }
  if (n === 'help' || n === 'الاوامر') { await help.command(i); return true; }
  if (n === 'autoreply') { await autoreply.command(i); return true; }
  if (n === 'archive') { await archive.command(i); return true; }
  if (n === 'rolecmd') { await rolecmd.command(i); return true; }
  if (n === 'music') {
    const s = db.guild(i.guildId).settings, sub = i.options.getSubcommand();
    s.musicBots ||= [];
    const say = t => i.reply(ui.msg(ui.box({ body: `${E('music')} ${t}`, footer: BRAND }), { eph: true }));
    if (sub === 'add') { const b = i.options.getUser('bot'); if (!s.musicBots.includes(b.id)) s.musicBots.push(b.id); db.save(); return say(`تمت إضافة <@${b.id}>. (${s.musicBots.length} بوت)`), true; }
    if (sub === 'remove') { const b = i.options.getUser('bot'); s.musicBots = s.musicBots.filter(x => x !== b.id); db.save(); return say(`تم حذف <@${b.id}>.`), true; }
    return say(s.musicBots.map(x => `<@${x}>`).join('\n') || 'ما فيه بوتات موسيقى. أضف بـ `/music add`.'), true;
  }
  return false;
}

module.exports = { builders: builders.map(b => b), run };
