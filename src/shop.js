// المتجر (شراء بالنقاط) + المهام (رابط تعطي نقاط)
const crypto = require('crypto');
const { ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const eco = require('./eco');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');

const SECRET = process.env.DASHBOARD_PASSWORD || process.env.TOKEN || 'teemleo';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url').slice(0, 22);
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const EPHP = p => ({ ...p, flags: p.flags | ui.EPH });
const note = (t, good = true) => ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }));
const TYPE_AR = { role: 'رتبة', shield: 'درع ستريك', code: 'كود', manual: 'منتج يدوي' };

/* ---------- لوحة المتجر ---------- */
function shopPanel(guild) {
  const g = eco.G(guild.id), items = Object.values(g.shop.items);
  const lines = items.map(it => `${E('coin')} **${it.name}** — ${it.price} نقطة${it.stock != null ? ` • متبقي ${Math.max(0, it.stock - it.sold)}` : ''}${it.desc ? `\n-# ${it.desc}` : ''}`).join('\n\n') || 'ما فيه منتجات بعد.';
  const rows = [];
  if (items.length) rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('sh:pick').setPlaceholder('اختر منتج للشراء').addOptions(
    items.slice(0, 25).map(it => ({ label: cut(`${it.name} — ${it.price}`, 100), value: it.id, description: cut(`${TYPE_AR[it.type]}${it.desc ? ' • ' + it.desc : ''}`, 100) })),
  )));
  rows.push(ui.row(ui.btn('sh:bal', 'رصيدي', 'coin')));
  return ui.msg(ui.box({ title: `${E('cart')} المتجر`, body: lines, rows, footer: BRAND }));
}
function taskPanel(guild) {
  const g = eco.G(guild.id), tasks = Object.values(g.tasks);
  const lines = tasks.map(t => `${E('gift')} **${t.name}** — +${t.reward} نقطة${t.cooldownH ? ` • كل ${t.cooldownH} ساعة` : ' • مرة وحدة'}${t.desc ? `\n-# ${t.desc}` : ''}`).join('\n\n') || 'ما فيه مهام بعد.';
  const rows = [];
  for (let k = 0; k < Math.min(tasks.length, 10); k += 5) rows.push(ui.row(...tasks.slice(k, k + 5).map(t => ui.btn(`sh:task:${t.id}`, cut(t.name, 40), 'gift'))));
  return ui.msg(ui.box({ title: `${E('gift')} المهام`, body: lines, rows, footer: BRAND }));
}

/* ---------- الشراء ---------- */
async function buy(i, itemId) {
  const gid = i.guildId, g = eco.G(gid), it = g.shop.items[itemId], uid = i.user.id;
  if (!it) return note('هذا المنتج ما عاد موجود.', false);
  it.bought ||= {};
  if (it.stock != null && it.sold >= it.stock) return note('نفد المخزون.', false);
  if (it.limit && (it.bought[uid] || 0) >= it.limit) return note(`وصلت الحد الأقصى للشراء (${it.limit}).`, false);
  const u = eco.U(gid, uid);
  if (u.points < it.price) return note(`رصيدك ما يكفي. السعر **${it.price}** ورصيدك **${u.points}**.`, false);
  if (it.type === 'code' && !it.codes?.length) return note('ما فيه أكواد متبقية.', false);

  let result = '';
  const refund = () => { u.points += it.price; eco.touch(); };
  eco.pay(gid, uid, it.price);
  try {
    if (it.type === 'role') {
      await i.member.roles.add(it.roleId);
      if (it.durationH) { g.shop.timed.push({ uid, roleId: it.roleId, until: Date.now() + it.durationH * 3600e3 }); }
      result = `تم إعطاؤك رتبة <@&${it.roleId}>${it.durationH ? ` لمدة ${it.durationH} ساعة` : ''}.`;
    } else if (it.type === 'shield') { u.shield++; result = `حصلت على درع ستريك (عندك ${u.shield}). يحمي ستريكك إذا فاتك يوم.`; }
    else if (it.type === 'code') { const code = it.codes.shift(); result = `كودك: \`${code}\``; i.user.send(ui.msg(ui.box({ title: it.name, body: `كودك: \`${code}\``, footer: BRAND }))).catch(() => {}); }
    else { // manual
      const order = ++g.shop.seq; const ch = g.shop.logChannel && await i.guild.channels.fetch(g.shop.logChannel).catch(() => null);
      if (ch) await ch.send(ui.msg(ui.box({ title: `${E('cart')} طلب يدوي #${order}`, body: `**المنتج:** ${it.name}\n**العضو:** <@${uid}>\n**السعر:** ${it.price}`, rows: [ui.row(ui.btn(`sh:done:${uid}:${order}`, 'تم التسليم', 'check'))], footer: BRAND })));
      result = 'تم إنشاء طلبك، الإدارة بتسلّمه لك قريباً.';
    }
  } catch (e) { refund(); return note(`تعذر تنفيذ الشراء: ${e.message}`, false); }
  it.sold++; it.bought[uid] = (it.bought[uid] || 0) + 1; eco.touch();
  const log = g.shop.logChannel && await i.guild.channels.fetch(g.shop.logChannel).catch(() => null);
  if (log && it.type !== 'manual') log.send(ui.msg(ui.box({ title: `${E('cart')} عملية شراء`, body: `<@${uid}> اشترى **${it.name}** بـ ${it.price} نقطة`, footer: BRAND }))).catch(() => {});
  return note(`${result}\nرصيدك الحين: **${u.points}**`);
}

/* ---------- المهام ---------- */
function canClaim(t, uid) {
  const last = t.claims?.[uid];
  if (!last) return { ok: true };
  if (!t.cooldownH) return { ok: false, text: 'أخذت نقاط هذي المهمة من قبل.' };
  const left = last + t.cooldownH * 3600e3 - Date.now();
  return left <= 0 ? { ok: true } : { ok: false, text: `تقدر تعيدها بعد ${Math.ceil(left / 3600e3)} ساعة.` };
}
function award(gid, uid, t) { t.claims ||= {}; t.claims[uid] = Date.now(); eco.addPoints(gid, uid, t.reward); eco.touch(); }

function redeem(token) {
  try {
    const [p, sig] = String(token).split('.');
    if (!p || sig !== sign(p)) return { ok: false, error: 'رابط غير صالح' };
    const d = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (Date.now() > d.x) return { ok: false, error: 'انتهت صلاحية الرابط، ارجع اضغط الزر من ديسكورد' };
    const t = eco.G(d.g).tasks[d.t]; if (!t) return { ok: false, error: 'المهمة غير موجودة' };
    const c = canClaim(t, d.u);
    if (c.ok) award(d.g, d.u, t);
    return { ok: true, url: t.url };
  } catch { return { ok: false, error: 'رابط غير صالح' }; }
}

/* ---------- تفاعلات ---------- */
async function handle(i) {
  const [, kind, a, b] = i.customId.split(':');
  const g = eco.G(i.guildId);
  if (kind === 'bal') return i.reply(EPHP(note(`رصيدك: **${eco.U(i.guildId, i.user.id).points}** نقطة`)));
  if (kind === 'pick') {
    const it = g.shop.items[i.values[0]]; if (!it) return i.reply(EPHP(note('المنتج غير موجود.', false)));
    const u = eco.U(i.guildId, i.user.id);
    return i.reply(ui.msg(ui.box({
      title: it.name, body: `${it.desc || ''}\n**النوع:** ${TYPE_AR[it.type]}\n**السعر:** ${it.price} نقطة\n**رصيدك:** ${u.points}`,
      rows: [ui.row(ui.btn(`sh:ok:${it.id}`, 'تأكيد الشراء', 'check'))],
    }), { eph: true }));
  }
  if (kind === 'ok') return i.update(await buy(i, a));
  if (kind === 'done') {
    if (!i.memberPermissions.has('ManageGuild')) return i.reply(EPHP(note('ما عندك صلاحية.', false)));
    i.client.users.fetch(a).then(u => u.send(ui.msg(ui.box({ body: `${E('check')} تم تسليم طلبك #${b}.`, footer: BRAND }))).catch(() => {})).catch(() => {});
    return i.update(ui.msg(ui.box({ body: `${E('check')} الطلب #${b} للعضو <@${a}> تم تسليمه بواسطة ${i.user}` })));
  }
  if (kind === 'task') {
    const t = g.tasks[a]; if (!t) return i.reply(EPHP(note('المهمة غير موجودة.', false)));
    const c = canClaim(t, i.user.id); if (!c.ok) return i.reply(EPHP(note(c.text, false)));
    const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
    if (base) {
      const p = b64({ g: i.guildId, u: i.user.id, t: t.id, x: Date.now() + 15 * 60e3 });
      return i.reply(ui.msg(ui.box({ body: `افتح الرابط تحت وبتنحسب لك **+${t.reward}** نقطة تلقائياً.`, rows: [ui.row(ui.linkBtn(`${base}/go/${p}.${sign(p)}`, 'افتح واستلم النقاط', 'gift'))] }), { eph: true }));
    }
    award(i.guildId, i.user.id, t);
    return i.reply(ui.msg(ui.box({ body: `${E('check')} حصلت على **+${t.reward}** نقطة!`, rows: [ui.row(ui.linkBtn(t.url, 'افتح الرابط', 'link'))] }), { eph: true }));
  }
}

/* ---------- أوامر الإدارة ---------- */
async function command(i) {
  const g = eco.G(i.guildId), name = i.commandName, sub = i.options.getSubcommand();
  const say = (t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));

  if (name === 'shop') {
    if (sub.startsWith('add-')) {
      const type = sub.slice(4), id = String(++g.shop.seq);
      const it = { id, type, name: i.options.getString('name'), price: i.options.getInteger('price'), desc: i.options.getString('desc') || '', stock: i.options.getInteger('stock') ?? null, limit: i.options.getInteger('limit') || 0, sold: 0, bought: {} };
      if (type === 'role') { it.roleId = i.options.getRole('role').id; it.durationH = i.options.getInteger('hours') || 0; }
      if (type === 'code') { it.codes = i.options.getString('codes').split(/[,\n]/).map(s => s.trim()).filter(Boolean); it.stock = it.codes.length; }
      g.shop.items[id] = it; eco.touch();
      return say(`تمت إضافة **${it.name}** (آيدي \`${id}\`). انشر اللوحة بـ \`/shop panel\`.`);
    }
    if (sub === 'remove') { const id = i.options.getString('id'); if (!g.shop.items[id]) return say('الآيدي غير موجود.', false); delete g.shop.items[id]; eco.touch(); return say('تم الحذف.'); }
    if (sub === 'list') return i.reply(ui.msg(ui.box({ title: 'المنتجات', body: Object.values(g.shop.items).map(it => `\`${it.id}\` **${it.name}** — ${it.price} • ${TYPE_AR[it.type]} • مباع ${it.sold}`).join('\n') || 'ما فيه.', footer: BRAND }), { eph: true }));
    if (sub === 'panel') {
      const ch = i.options.getChannel('channel'); await ch.send(shopPanel(i.guild)); return say(`تم نشر المتجر في ${ch}.`);
    }
    if (sub === 'log') { g.shop.logChannel = i.options.getChannel('channel').id; eco.touch(); return say('تم تحديد روم لوق المتجر.'); }
  }
  if (name === 'task') {
    if (sub === 'add') {
      const id = String(++g.shop.seq);
      g.tasks[id] = { id, name: i.options.getString('name'), url: i.options.getString('url'), reward: i.options.getInteger('reward'), desc: i.options.getString('desc') || '', cooldownH: i.options.getInteger('cooldown_hours') || 0, claims: {} };
      eco.touch(); return say(`تمت إضافة المهمة (آيدي \`${id}\`). انشر اللوحة بـ \`/task panel\`.`);
    }
    if (sub === 'remove') { const id = i.options.getString('id'); if (!g.tasks[id]) return say('الآيدي غير موجود.', false); delete g.tasks[id]; eco.touch(); return say('تم الحذف.'); }
    if (sub === 'list') return i.reply(ui.msg(ui.box({ title: 'المهام', body: Object.values(g.tasks).map(t => `\`${t.id}\` **${t.name}** +${t.reward} • ${Object.keys(t.claims || {}).length} استلموا`).join('\n') || 'ما فيه.', footer: BRAND }), { eph: true }));
    if (sub === 'panel') { const ch = i.options.getChannel('channel'); await ch.send(taskPanel(i.guild)); return say(`تم نشر المهام في ${ch}.`); }
  }
}

function start(client) {
  client.once('ready', () => {
    setInterval(async () => {   // إزالة الرتب المؤقتة المنتهية
      for (const guild of client.guilds.cache.values()) {
        const g = eco.G(guild.id), now = Date.now(), done = g.shop.timed.filter(t => t.until <= now);
        if (!done.length) continue;
        g.shop.timed = g.shop.timed.filter(t => t.until > now); eco.touch();
        for (const t of done) { const m = await guild.members.fetch(t.uid).catch(() => null); await m?.roles.remove(t.roleId).catch(() => {}); }
      }
    }, 60000);
  });
}

module.exports = { start, handle, command, redeem };
