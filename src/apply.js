const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits } = require('discord.js');
const db = require('./db');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');

const say = (i, t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// كرت التقديم المرسل للمراجعين
function submission(form, data, statusText, withButtons) {
  const body = [`المتقدم: <@${data.uid}>`, ...data.answers.map(a => `**${cut(a.q, 80)}**\n${cut(a.a || '—', 600)}`)].join('\n\n');
  return ui.box({
    title: `${E('doc')} ${form.title}`, body, thumb: data.avatar,
    rows: withButtons ? [ui.row(ui.btn(`a:acc:${form.name}:${data.uid}`, 'قبول', 'check'), ui.btn(`a:rej:${form.name}:${data.uid}`, 'رفض', 'cross'))] : [],
    footer: `${BRAND} • ${statusText}`,
  });
}

/* ---------- أوامر الأدمن ---------- */
async function command(i) {
  const g = db.guild(i.guildId), forms = g.apply.forms, sub = i.options.getSubcommand();
  const name = i.options.getString('form')?.toLowerCase();
  const form = name && forms[name];
  if (name && sub !== 'create' && !form) return say(i, 'ما لقيت هذا التقديم. استخدم `/apply list`.', false);

  switch (sub) {
    case 'create': {
      if (forms[name]) return say(i, 'الاسم مستخدم.', false);
      forms[name] = {
        name, title: i.options.getString('title'), desc: i.options.getString('description') || 'اضغط الزر تحت للتقديم.',
        resultChannel: i.options.getChannel('results').id, acceptRole: i.options.getRole('accept_role')?.id || null,
        reviewerRole: i.options.getRole('reviewer_role')?.id || null, open: true, questions: [], pending: {},
      };
      db.save(); return say(i, `تم إنشاء التقديم **${name}**. أضف الأسئلة بـ \`/apply question-add\` (حد أقصى 5) ثم انشر اللوحة بـ \`/apply panel\`.`);
    }
    case 'question-add': {
      if (form.questions.length >= 5) return say(i, 'ديسكورد يسمح بـ 5 أسئلة بالنموذج الواحد.', false);
      form.questions.push({ q: i.options.getString('question'), long: i.options.getString('style') === 'long', required: i.options.getBoolean('required') ?? true });
      db.save(); return say(i, `تمت إضافة السؤال (${form.questions.length}/5).`);
    }
    case 'question-remove': {
      const n = i.options.getInteger('number');
      if (!form.questions[n - 1]) return say(i, 'رقم غير صحيح.', false);
      form.questions.splice(n - 1, 1); db.save(); return say(i, 'تم حذف السؤال.');
    }
    case 'panel': {
      if (!form.questions.length) return say(i, 'أضف سؤال واحد على الأقل.', false);
      const ch = i.options.getChannel('channel');
      const c = ui.box({
        title: `${E('doc')} ${form.title}`, body: form.desc, image: i.options.getString('image') || undefined,
        rows: [ui.row(ui.btn(`a:open:${name}`, 'تقديم', 'doc'))], footer: BRAND,
      });
      await ch.send(ui.msg(c));
      return say(i, `تم نشر اللوحة في ${ch}.`);
    }
    case 'toggle': form.open = !form.open; db.save(); return say(i, form.open ? 'التقديم **مفتوح**.' : 'التقديم **مقفل**.');
    case 'delete': delete forms[name]; db.save(); return say(i, 'تم حذف التقديم.');
    case 'list': {
      const t = Object.values(forms).map(f => `**${f.name}** — ${f.title} • ${f.questions.length} أسئلة • ${f.open ? 'مفتوح' : 'مقفل'}`).join('\n') || 'ما فيه تقديمات.';
      return i.reply(ui.msg(ui.box({ title: 'Applications', body: t, footer: BRAND }), { eph: true }));
    }
  }
}

/* ---------- تفاعلات ---------- */
async function handle(i) {
  const [, kind, formName, uid] = i.customId.split(':');
  const g = db.guild(i.guildId), form = g.apply.forms[formName];

  if (kind === 'open') {
    if (!form) return say(i, 'هذا التقديم ما عاد موجود.', false);
    if (!form.open) return say(i, 'التقديم مقفل حالياً.', false);
    if (form.pending[i.user.id]) return say(i, 'عندك تقديم قيد المراجعة.', false);
    const m = new ModalBuilder().setCustomId(`a:sub:${formName}`).setTitle(cut(form.title, 45));
    form.questions.forEach((q, n) => m.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(`q${n}`).setLabel(cut(q.q, 45)).setPlaceholder(cut(q.q, 100))
        .setStyle(q.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(q.required).setMaxLength(q.long ? 600 : 200),
    )));
    return i.showModal(m);
  }

  if (kind === 'sub' && i.isModalSubmit()) {
    const rc = await i.guild.channels.fetch(form.resultChannel).catch(() => null);
    if (!rc) return say(i, 'روم النتائج غير موجود، بلّغ الإدارة.', false);
    const data = { uid: i.user.id, avatar: i.user.displayAvatarURL({ extension: 'png', size: 128 }), answers: form.questions.map((q, n) => ({ q: q.q, a: i.fields.getTextInputValue(`q${n}`) })) };
    const role = form.reviewerRole;
    await rc.send({ ...ui.msg(submission(form, data, 'قيد المراجعة', true), { pre: role ? `<@&${role}>` : undefined }), allowedMentions: { roles: role ? [role] : [] } });
    form.pending[i.user.id] = data; db.save();
    return say(i, 'تم إرسال تقديمك، انتظر رد الإدارة.');
  }

  const isReviewer = i.memberPermissions?.has(PermissionFlagsBits.ManageRoles) || (form?.reviewerRole && i.member?.roles.cache.has(form.reviewerRole));
  if ((kind === 'acc' || kind === 'rej') && !isReviewer) return say(i, 'ما عندك صلاحية.', false);

  if (kind === 'acc') {
    const m = await i.guild.members.fetch(uid).catch(() => null);
    if (m && form.acceptRole) await m.roles.add(form.acceptRole).catch(() => {});
    const data = form.pending[uid]; delete form.pending[uid]; db.save();
    m?.send(ui.msg(ui.box({ title: `${E('check')} تم قبول تقديمك`, body: `تم قبولك في **${form.title}** بسيرفر ${i.guild.name}.`, footer: BRAND }))).catch(() => {});
    return i.update(ui.msg(data ? submission(form, data, `تم القبول بواسطة ${i.user.tag}`, false) : ui.box({ body: `${E('check')} تم القبول بواسطة ${i.user.tag}` })));
  }
  if (kind === 'rej') {
    return i.showModal(new ModalBuilder().setCustomId(`a:rejm:${formName}:${uid}`).setTitle('سبب الرفض').addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('السبب (اختياري)').setStyle(TextInputStyle.Paragraph).setRequired(false)),
    ));
  }
  if (kind === 'rejm') {
    const reason = i.fields.getTextInputValue('reason') || 'بدون سبب';
    const m = await i.guild.members.fetch(uid).catch(() => null);
    const data = form?.pending[uid]; if (form) { delete form.pending[uid]; db.save(); }
    m?.send(ui.msg(ui.box({ title: `${E('cross')} تم رفض تقديمك`, body: `**السبب:** ${reason}`, footer: BRAND }))).catch(() => {});
    return i.update(ui.msg(data ? submission(form, data, `تم الرفض بواسطة ${i.user.tag} — ${cut(reason, 80)}`, false) : ui.box({ body: `${E('cross')} تم الرفض بواسطة ${i.user.tag}` })));
  }
}

module.exports = { command, handle };
