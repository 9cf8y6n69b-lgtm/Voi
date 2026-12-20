const { ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const ui = require('./ui');
const host = require('./host');
const { E } = require('./icons');
const { isOwner } = require('./owner');
const { BRAND } = require('./config');

const sess = new Map();
const STATUSES = [['online', 'Online'], ['idle', 'Idle'], ['dnd', 'Do Not Disturb'], ['invisible', 'Invisible']];
const TYPES = [[0, 'Playing'], [1, 'Streaming'], [3, 'Watching'], [2, 'Listening'], [5, 'Competing']];
const S = u => { if (!sess.has(u)) sess.set(u, { target: '_teem', status: 'online', type: 0, text: '', url: '' }); return sess.get(u); };
const toPresence = p => ({ status: p.status, activities: p.text ? [{ name: p.text, type: p.type, ...(p.type === 1 && p.url ? { url: p.url } : {}) }] : [] });

const select = (id, ph, opts) => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).addOptions(opts));

function render(userId, notice, bad = false) {
  const s = S(userId);
  const targets = [{ label: 'Teem Leo', value: '_teem' }, ...host.running().map(b => ({ label: b.tag.slice(0, 100), value: b.name, description: `bots/${b.name}` }))];
  if (!targets.some(t => t.value === s.target)) s.target = '_teem';
  const mark = (arr, cur) => arr.map(([v, l]) => ({ label: l, value: String(v), default: String(v) === String(cur) }));
  const tName = targets.find(t => t.value === s.target).label;
  const c = ui.box({
    title: `${E('bell')} Bot Status`,
    body: [
      `**البوت:** ${tName}`,
      `**الحالة:** ${s.status}`,
      `**النشاط:** ${TYPES.find(t => t[0] === Number(s.type))[1]} ${s.text ? `\`${s.text}\`` : '(بدون نص)'}`,
      Number(s.type) === 1 ? `**رابط البث:** ${s.url || '(حط رابط تويتش أو يوتيوب من زر نص النشاط)'}` : '',
      notice ? `\n${E(bad ? 'cross' : 'check')} ${notice}` : '',
    ].filter(Boolean).join('\n'),
    rows: [
      select('s:target', 'اختر البوت', targets.map(t => ({ ...t, default: t.value === s.target }))),
      select('s:status', 'الحالة', mark(STATUSES, s.status)),
      select('s:type', 'نوع النشاط', mark(TYPES, s.type)),
      ui.row(ui.btn('s:text', 'نص النشاط', 'rename'), ui.btn('s:apply', 'تطبيق', 'check'), ui.btn('s:clear', 'مسح النشاط', 'trash')),
    ],
    footer: `${BRAND} • البوتات المستضافة تظهر هنا لما تكون شغّالة`,
  });
  return ui.msg(c);
}

async function panel(i) {
  if (!isOwner(i.user)) return i.reply(ui.msg(ui.box({ body: `${E('cross')} هذا الأمر لمالك البوت فقط.` }), { eph: true }));
  return i.reply({ ...render(i.user.id), flags: ui.V2 | ui.EPH });
}

async function handle(i, client) {
  if (!isOwner(i.user)) return;
  const [, kind] = i.customId.split(':');
  const s = S(i.user.id);

  if (i.isStringSelectMenu()) {
    s[kind === 'target' ? 'target' : kind === 'status' ? 'status' : 'type'] = i.values[0];
    return i.update(render(i.user.id));
  }
  if (kind === 'text' && i.isButton()) {
    return i.showModal(new ModalBuilder().setCustomId('s:modal').setTitle('نص النشاط').addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('t').setLabel('النص').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(100).setValue(s.text || '')),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('u').setLabel('رابط البث (تويتش/يوتيوب) — لحالة Streaming').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200).setValue(s.url || '')),
    ));
  }
  if (kind === 'modal' && i.isModalSubmit()) {
    s.text = i.fields.getTextInputValue('t').trim();
    s.url = i.fields.getTextInputValue('u').trim();
    return i.update(render(i.user.id));
  }
  if (kind === 'clear') { s.text = ''; }
  if (kind === 'apply' || kind === 'clear') {
    const p = { status: s.status, type: Number(s.type), text: s.text, url: s.url };
    if (kind === 'apply' && p.type === 1 && p.text && !/^https?:\/\/(www\.|m\.)?(twitch\.tv|youtube\.com|youtu\.be)\//i.test(p.url || '')) {
      return i.update(render(i.user.id, 'حالة البث تحتاج رابط تويتش أو يوتيوب صحيح (من زر نص النشاط).', true));
    }
    if (s.target === '_teem') { client.user.setPresence(toPresence(p)); host.setTeem(p); }
    else host.setPresence(s.target, p);
    return i.update(render(i.user.id, 'تم التطبيق.'));
  }
}

function applySaved(client) {
  const p = host.getTeem();
  if (p) client.user.setPresence(toPresence(p));
}

module.exports = { panel, handle, applySaved, toPresence };
