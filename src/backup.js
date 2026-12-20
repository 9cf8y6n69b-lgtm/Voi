// نسخ احتياطي: ملف zip يوصل على الخاص مع كل تغيير، و /restore يرجّع كل شي منه
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { AttachmentBuilder } = require('discord.js');
const events = require('./events');
const db = require('./db');
const host = require('./host');
const status = require('./status');
const ui = require('./ui');
const { E } = require('./icons');
const { BRAND } = require('./config');
const { isOwner } = require('./owner');
const eco = require('./eco');

const ROOT = path.join(__dirname, '..');
const BACKUPS = path.join(ROOT, 'backups');
const BOTS = path.join(ROOT, 'bots');
const HOSTED = path.join(ROOT, 'hosted.json');
const LAST = path.join(BACKUPS, '.last.json');
const TARGET = process.env.BACKUP_USER_ID || '1345715711095472280';
const LIMIT = 24 * 1024 * 1024;
fs.mkdirSync(BACKUPS, { recursive: true });

let client = null, timer = null, firstAt = 0, busy = false;
let last = { hash: null, sections: {} };
try { last = JSON.parse(fs.readFileSync(LAST, 'utf8')); } catch {}

/* ---------- بصمة التغييرات (نتجاهل الحقول اللي تتغير لحالها) ---------- */
const NOISE = new Set(['lastId', 'seen', 'liveId', 'init', 'err', 'state', 'meta', 'remaining', 'lastTick', 'running']);
let lastError = null;
const h = x => crypto.createHash('sha1').update(JSON.stringify(x, (k, v) => (NOISE.has(k) ? undefined : v))).digest('hex');
const LABELS = { voice: 'الرومات المؤقتة', logs: 'اللوقات', social: 'السوشل', apply: 'التقديمات', settings: 'الإعدادات', reports: 'البلاغات', sticky: 'تعليمات الرومات', map: 'الخريطة' };

function hostedState() { try { return JSON.parse(fs.readFileSync(HOSTED, 'utf8')); } catch { return {}; } }

function walkBots() {
  const out = [];
  if (!fs.existsSync(BOTS)) return out;
  (function w(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) w(p);
      else if (e.isFile()) {
        const rel = path.relative(BOTS, p).split(path.sep).join('/');
        if (rel.includes('/')) out.push({ abs: p, rel, size: fs.statSync(p).size });
      }
    }
  })(BOTS);
  return out;
}

function sections() {
  const out = {};
  for (const [gid, g] of Object.entries(db.all())) {
    for (const k of Object.keys(g)) {
      if (k === 'voice') { const v = { ...g.voice }; delete v.rooms; out[`${gid}:voice`] = h(v); }
      else out[`${gid}:${k}`] = h(g[k]);
    }
  }
  for (const [n, v] of Object.entries(hostedState())) out[`hosted:${n}`] = h(v);
  const byBot = {};
  for (const f of walkBots()) (byBot[f.rel.split('/')[0]] ||= []).push(f.rel + ':' + f.size);
  for (const [n, list] of Object.entries(byBot)) out[`files:${n}`] = h(list.sort());
  return out;
}

function describe(prev, cur) {
  const keys = new Set([...Object.keys(prev), ...Object.keys(cur)]);
  const names = new Set();
  for (const k of keys) {
    if (prev[k] === cur[k]) continue;
    if (k.startsWith('hosted:')) names.add(k === 'hosted:_teem' ? 'حالة Teem Leo' : `بوت مستضاف: ${k.slice(7)}`);
    else if (k.startsWith('files:')) names.add(`ملفات البوت: ${k.slice(6)}`);
    else names.add(LABELS[k.split(':')[1]] || k.split(':')[1]);
  }
  return [...names];
}

/* ---------- بناء الملف ---------- */
function buildZip(reason, light) {
  const zip = new AdmZip();
  zip.addFile('manifest.json', Buffer.from(JSON.stringify({ type: 'teemleo-backup', version: 1, createdAt: new Date().toISOString(), reason, hasBots: !light }, null, 1)));
  zip.addFile('data.json', Buffer.from(JSON.stringify(db.all(), null, 1)));
  zip.addFile('economy.json', Buffer.from(JSON.stringify(eco.all())));
  zip.addFile('hosted.json', Buffer.from(fs.existsSync(HOSTED) ? fs.readFileSync(HOSTED) : '{}'));
  if (!light) for (const f of walkBots()) zip.addFile('bots/' + f.rel, fs.readFileSync(f.abs));
  return zip.toBuffer();
}
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
function prune() {
  const files = fs.readdirSync(BACKUPS).filter(f => /^teemleo-backup-.*\.zip$/.test(f)).sort();
  for (const f of files.slice(0, -10)) fs.rmSync(path.join(BACKUPS, f), { force: true });
}

/* ---------- الإرسال ---------- */
async function run(force, reasonText) {
  if (busy || !client?.isReady()) return false;
  busy = true;
  try {
    const sec = sections(), hash = h(sec);
    if (!force && hash === last.hash) return true;
    const changed = describe(last.sections || {}, sec);
    const reason = reasonText || (last.hash ? changed.join('، ') || 'تغيير' : 'أول نسخة');

    const total = walkBots().reduce((s, f) => s + f.size, 0);
    let light = total > 100 * 1024 * 1024;
    let buf = buildZip(reason, light);
    if (!light && buf.length > LIMIT) { buf = buildZip(reason, true); light = true; }

    const name = `teemleo-backup-${stamp()}.zip`;
    fs.writeFileSync(path.join(BACKUPS, name), buf);
    prune();

    // رسالة عادية + ملف (مو V2) عشان الملف يوصل مضمون
    const text = [
      '**نسخة احتياطية جديدة**',
      `**التغيير:** ${reason}`,
      `**الحجم:** ${(buf.length / 1048576).toFixed(2)}MB`,
      light ? 'ملفات البوتات المستضافة كبيرة، النسخة فيها الإعدادات وبيانات البوتات فقط بدون ملفاتها.' : '',
      'للاسترجاع: استخدم `/restore` وارفق هذا الملف.',
      '-# الملف فيه توكنات البوتات المستضافة، لا تشاركه مع أحد.',
    ].filter(Boolean).join('\n');
    const payload = { content: text, files: [new AttachmentBuilder(buf, { name })] };
    let sent = false; lastError = null;
    try { const user = await client.users.fetch(TARGET); await user.send(payload); sent = true; }
    catch (e) { lastError = `الخاص: ${e.message}`; }
    if (!sent && process.env.BACKUP_CHANNEL_ID) {
      try { const ch = await client.channels.fetch(process.env.BACKUP_CHANNEL_ID); await ch.send({ content: text, files: [new AttachmentBuilder(buf, { name })] }); sent = true; }
      catch (e) { lastError += ` | الروم: ${e.message}`; }
    }
    if (!sent) throw new Error(lastError);
    last = { hash, sections: sec };
    fs.writeFileSync(LAST, JSON.stringify(last));
    return true;
  } catch (e) {
    lastError = lastError || e.message;
    console.error('[backup]', e.message);
    return false;
  } finally { busy = false; }
}

// تجميع التغييرات: ينتظر 30 ثانية بعد آخر تغيير (وأقصى انتظار 5 دقايق)
function schedule() {
  if (!firstAt) firstAt = Date.now();
  clearTimeout(timer);
  const delay = Math.max(1000, Math.min(30000, firstAt + 300000 - Date.now()));
  timer = setTimeout(() => { firstAt = 0; run(false); }, delay);
}

function start(c) {
  client = c;
  events.on('change', schedule);
  setTimeout(() => run(false), 15000);
  setInterval(() => run(true, 'نسخة يومية'), 24 * 60 * 60 * 1000);
}

/* ---------- الأوامر ---------- */
const deny = i => i.reply(ui.msg(ui.box({ body: `${E('cross')} هذا الأمر لمالك البوت فقط.` }), { eph: true }));

async function backupNow(i) {
  if (!isOwner(i.user)) return deny(i);
  await i.deferReply({ flags: ui.EPH });
  const ok = await run(true, 'نسخة يدوية');
  return i.editReply(ok ? `${E('check')} تم إرسال النسخة على الخاص.` : `${E('cross')} تعذر الإرسال: ${lastError || 'خطأ غير معروف'}\nتأكد إن الخاص مفتوح وإن البوت يشارك صاحب الحساب سيرفر، أو حط BACKUP_CHANNEL_ID في ملف leo.`);
}

async function restore(i) {
  if (!isOwner(i.user)) return deny(i);
  await i.deferReply({ flags: ui.EPH });
  const fail = t => i.editReply(`${E('cross')} ${t}`);

  let buf;
  const att = i.options.getAttachment('file');
  if (att) {
    if (!/\.zip$/i.test(att.name)) return fail('لازم ملف zip.');
    buf = Buffer.from(await (await fetch(att.url)).arrayBuffer());
  } else {
    const f = fs.readdirSync(BACKUPS).filter(x => /^teemleo-backup-.*\.zip$/.test(x)).sort().pop();
    if (!f) return fail('ارفق ملف النسخة، ما فيه نسخة محفوظة محلياً.');
    buf = fs.readFileSync(path.join(BACKUPS, f));
  }

  let zip, man, data;
  try {
    zip = new AdmZip(buf);
    man = JSON.parse(zip.getEntry('manifest.json').getData().toString());
    data = JSON.parse(zip.getEntry('data.json').getData().toString());
  } catch { return fail('هذا مو ملف نسخة احتياطية صحيح.'); }
  if (man.type !== 'teemleo-backup') return fail('هذا مو ملف نسخة احتياطية صحيح.');

  // نسخة أمان قبل الاسترجاع
  fs.writeFileSync(path.join(BACKUPS, `pre-restore-${stamp()}.zip`), buildZip('قبل الاسترجاع', false));

  await host.stopAll();
  db.replace(data);
  const ez = zip.getEntry('economy.json');
  if (ez) { try { eco.replace(JSON.parse(ez.getData().toString())); } catch { /* تجاهل */ } }
  for (const [gid, g] of Object.entries(db.all())) {   // رومات مؤقتة قديمة ما لها وجود
    const guild = client.guilds.cache.get(gid);
    for (const id of Object.keys(g.voice?.rooms || {})) if (!guild?.channels.cache.has(id)) delete g.voice.rooms[id];
  }
  db.save();

  const hz = zip.getEntry('hosted.json');
  fs.writeFileSync(HOSTED, hz ? hz.getData() : '{}', { mode: 0o600 });
  host.reload();

  let restored = 0;
  if (man.hasBots) {
    for (const d of fs.readdirSync(BOTS, { withFileTypes: true })) if (d.isDirectory()) fs.rmSync(path.join(BOTS, d.name), { recursive: true, force: true });
    const seen = new Set();
    for (const e of zip.getEntries()) {
      if (e.isDirectory || !e.entryName.startsWith('bots/')) continue;
      const rel = e.entryName.slice(5);
      if (rel.split('/').includes('node_modules')) continue;
      const target = path.resolve(BOTS, rel);
      if (!target.startsWith(BOTS + path.sep)) continue;   // حماية zip-slip
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, e.getData());
      seen.add(rel.split('/')[0]);
    }
    restored = seen.size;
  }

  status.applySaved(client);
  const toStart = Object.entries(hostedState()).filter(([n, s]) => !n.startsWith('_') && s.running).length;
  host.autostart();   // يثبّت الحزم لو ناقصة ويشغّل البوتات اللي كانت شغّالة
  return i.editReply([
    `${E('check')} تم الاسترجاع من نسخة **${man.createdAt?.slice(0, 16).replace('T', ' ') || '؟'}**.`,
    `• السيرفرات: ${Object.keys(data).length}`,
    man.hasBots ? `• البوتات المستضافة المسترجعة: ${restored} (يتم تشغيل ${toStart} منها الحين، أول مرة ممكن تاخذ دقيقة للتثبيت)` : '• النسخة بدون ملفات البوتات (حجمها كان كبير)، رجعت الإعدادات فقط.',
    `• نسخة أمان لحالتك قبل الاسترجاع محفوظة في مجلد backups/.`,
  ].join('\n'));
}

const list = () => fs.readdirSync(BACKUPS).filter(f => /^(teemleo-backup|pre-restore)-[\w-]+\.zip$/.test(f)).map(f => ({ name: f, size: fs.statSync(path.join(BACKUPS, f)).size, mtime: fs.statSync(path.join(BACKUPS, f)).mtimeMs })).sort((a, b) => b.mtime - a.mtime);
const filePath = name => (/^(teemleo-backup|pre-restore)-[\w-]+\.zip$/.test(name) && fs.existsSync(path.join(BACKUPS, name)) ? path.join(BACKUPS, name) : null);
const runNow = () => run(true, 'نسخة يدوية (من الداشبورد)');

module.exports = { start, backupNow, restore, list, filePath, runNow };
