const fs = require('fs');
const path = require('path');
const { fork, spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const ui = require('./ui');
const events = require('./events');
const { E } = require('./icons');
const { isOwner } = require('./owner');
const { BRAND } = require('./config');

const ROOT = path.join(__dirname, '..');
const BOTS = path.join(ROOT, 'bots');
const STATE = path.join(ROOT, 'hosted.json');
const PRELOAD = path.join(__dirname, 'hostPreload.js');
fs.mkdirSync(BOTS, { recursive: true });

let state = {};
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
const save = () => { fs.writeFileSync(STATE, JSON.stringify(state, null, 1), { mode: 0o600 }); events.emit('change', 'hosted'); };
const procs = new Map();
const sessions = new Map();

/* ---------- ملفات ---------- */
const folders = () => fs.readdirSync(BOTS, { withFileTypes: true }).filter(d => d.isDirectory() && /^[\w-]+$/.test(d.name)).map(d => d.name);

function entries(name) {
  const base = path.join(BOTS, name), out = [];
  (function walk(d, depth) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 2) walk(p, depth + 1); }
      else if (/\.(js|mjs|cjs|py)$/.test(e.name)) out.push(path.relative(base, p).split(path.sep).join('/'));
    }
  })(base, 0);
  const pref = ['index.js', 'main.js', 'bot.js', 'app.js', 'src/index.js'];
  const rank = f => { const k = pref.indexOf(f); return k < 0 ? 99 : k; };
  return out.sort((a, b) => rank(a) - rank(b) || a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, 25);
}

function extract(buf, name) {
  const zip = new AdmZip(buf);
  const list = zip.getEntries().filter(e => !e.isDirectory && !e.entryName.includes('__MACOSX') && !/(^|\/)\.DS_Store$/.test(e.entryName));
  const total = list.reduce((s, e) => s + e.header.size, 0);
  if (total > 300 * 1024 * 1024) throw new Error('الملف كبير بعد الفك (أكثر من 300MB)');
  const names = list.map(e => e.entryName.replace(/\\/g, '/'));
  const first = names[0]?.split('/')[0];
  const strip = names.length && names.every(n => n.includes('/') && n.split('/')[0] === first) ? first + '/' : '';
  const dir = path.join(BOTS, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const e of list) {
    let rel = e.entryName.replace(/\\/g, '/'); if (strip) rel = rel.slice(strip.length);
    const target = path.resolve(dir, rel);
    if (!target.startsWith(dir + path.sep)) continue; // حماية zip-slip
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.getData());
  }
  return list.length;
}

/* ---------- التشغيل ---------- */
const sh = (cmd, args, cwd, ms = 300000) => new Promise(res => {
  const p = spawn(cmd, args, { cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME || ROOT } });
  let out = ''; p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (out += d));
  const t = setTimeout(() => p.kill('SIGKILL'), ms);
  p.on('close', code => { clearTimeout(t); res({ code, out: out.slice(-1200) }); });
  p.on('error', e => { clearTimeout(t); res({ code: -1, out: e.message }); });
});

async function whoami(token) {
  const r = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bot ${token}` } });
  if (!r.ok) throw new Error('التوكن غير صحيح.');
  const u = await r.json();
  return { id: u.id, tag: u.username };
}

function patchFiles(dir, token) {
  const cfg = path.join(dir, 'config.json');
  if (fs.existsSync(cfg)) {
    try {
      const j = JSON.parse(fs.readFileSync(cfg, 'utf8')); let ch = false;
      for (const k of Object.keys(j)) if (/^(bot_?)?token$/i.test(k) && typeof j[k] === 'string') { j[k] = token; ch = true; }
      if (ch) fs.writeFileSync(cfg, JSON.stringify(j, null, 2));
    } catch {}
  }
  const envf = path.join(dir, '.env');
  if (fs.existsSync(envf)) {
    const t = fs.readFileSync(envf, 'utf8');
    if (/^(TOKEN|DISCORD_TOKEN|BOT_TOKEN)=/m.test(t)) fs.writeFileSync(envf, t.replace(/^(TOKEN|DISCORD_TOKEN|BOT_TOKEN)=.*$/gm, '$1=' + token));
  }
}

const isRunning = n => { const r = procs.get(n); return !!r && !r.exited; };
const running = () => [...procs.values()].filter(r => !r.exited).map(r => ({ name: r.name, tag: state[r.name]?.tag || r.name }));

// كل بوت مستضاف ياخذ بورت خاص (يبدأ من PORT+1) عشان ما يتعارض مع Teem Leo
function nextPort() {
  const used = new Set([...procs.values()].filter(r => !r.exited).map(r => r.port));
  let p = (parseInt(process.env.PORT) || 3000) + 1;
  while (used.has(p)) p++;
  return p;
}

async function start(name, entry, token, { install = true, restarts = 0 } = {}) {
  const dir = path.join(BOTS, name), abs = path.resolve(dir, entry);
  if (!fs.existsSync(dir)) throw new Error('المجلد غير موجود');
  if (!abs.startsWith(dir + path.sep) || !fs.existsSync(abs)) throw new Error('الملف غير موجود');
  if (token === process.env.TOKEN) throw new Error('هذا توكن Teem Leo نفسه.');
  if (isRunning(name)) await stop(name);

  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      if (install) {
        const r = await sh('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], dir);
        if (r.code !== 0) throw new Error('فشل npm install:\n' + r.out);
      }
    } else if (fs.existsSync(path.join(ROOT, 'node_modules'))) {
      try { fs.symlinkSync(path.join(ROOT, 'node_modules'), nm, 'junction'); } catch {}
    }
  }
  patchFiles(dir, token);

  const port = nextPort();
  const env = { PORT: String(port), PATH: process.env.PATH, HOME: process.env.HOME || dir, NODE_ENV: 'production', TOKEN: token, DISCORD_TOKEN: token, BOT_TOKEN: token, token, HOST_PRESENCE: JSON.stringify(state[name]?.presence || null) };
  Object.keys(env).forEach(k => env[k] === undefined && delete env[k]);
  const py = abs.endsWith('.py');
  const child = py ? spawn('python3', [abs], { cwd: dir, env }) : fork(abs, [], { cwd: dir, env, silent: true, execArgv: ['--require', PRELOAD] });

  const old = procs.get(name);
  const rec = { name, entry, child, log: old ? old.log.slice(-50) : [], startedAt: Date.now(), port, exited: false, stopping: false, restarts };
  const push = d => { for (const l of String(d).split('\n')) if (l.trim()) { rec.log.push(l.replaceAll(token, '***').slice(0, 400)); if (rec.log.length > 200) rec.log.shift(); } };
  child.stdout?.on('data', push); child.stderr?.on('data', push);
  child.on('error', e => push('[error] ' + e.message));
  child.on('exit', (code, sig) => {
    rec.exited = true; push(`[exit ${code ?? sig}]`);
    if (!rec.stopping && state[name]?.running && restarts < 5) {
      const next = Date.now() - rec.startedAt > 600000 ? 0 : restarts + 1;
      setTimeout(() => { if (state[name]?.running && !isRunning(name)) start(name, entry, token, { install: false, restarts: next }).catch(() => {}); }, 5000);
    }
  });
  procs.set(name, rec);
  state[name] = { ...(state[name] || {}), token, entry, running: true };
  save();
  return rec;
}

async function stop(name) {
  const rec = procs.get(name);
  if (state[name]) { state[name].running = false; save(); }
  if (!rec || rec.exited) return;
  rec.stopping = true;
  await new Promise(res => {
    rec.child.once('exit', res);
    rec.child.kill('SIGTERM');
    setTimeout(() => { if (!rec.exited) rec.child.kill('SIGKILL'); res(); }, 5000);
  });
}

function autostart() {
  for (const [name, s] of Object.entries(state)) {
    if (name.startsWith('_') || !s.running) continue;
    start(name, s.entry, s.token).catch(e => console.error('[host] autostart', name, e.message));
  }
}

/* ---------- الحالة (Presence) ---------- */
function setPresence(name, p) {
  state[name] = { ...(state[name] || {}), presence: p }; save();
  const rec = procs.get(name);
  if (rec && !rec.exited && rec.child.connected) rec.child.send({ type: 'presence', data: p });
}
const getTeem = () => state._teem || null;
const setTeem = p => { state._teem = p; save(); };

/* ---------- واجهات ---------- */
const deny = i => i.reply(ui.msg(ui.box({ body: `${E('cross')} هذا الأمر لمالك البوت فقط.` }), { eph: true }));
const note = (t, good = true) => ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }));
const selectRow = (id, ph, options) => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(ph).addOptions(options));

async function panel(i) {
  if (!isOwner(i.user)) return deny(i);
  const c = ui.box({
    title: `${E('shield')} Bot Hosting`,
    body: `شغّل بوت جديد على نفس استضافة ${BRAND}.\nاضغط **فعل البوت**، اختر المجلد ثم الملف، وبعدها حط التوكن.\n\nالبوتات المتوفرة: **${folders().length}** • الشغّالة: **${running().length}**`,
    rows: [ui.row(ui.btn('h:go', 'فعل البوت', 'plus'))], footer: BRAND,
  });
  return i.reply(ui.msg(c));
}

function controls(name) {
  return ui.row(ui.btn(`h:stop:${name}`, 'إيقاف', 'cross'), ui.btn(`h:restart:${name}`, 'إعادة تشغيل', 'link'), ui.btn(`h:logs:${name}`, 'السجل', 'list'));
}

async function handle(i) {
  if (!isOwner(i.user)) return deny(i);
  const [, kind, arg] = i.customId.split(':');

  if (kind === 'go') {
    const fs_ = folders();
    if (!fs_.length) return i.reply(ui.msg(ui.box({ body: `${E('cross')} ما فيه بوتات داخل \`bots/\`.\nارفع zip بالأمر \`/host upload\` أو حط مجلد البوت يدوياً.` }), { eph: true }));
    const opts = fs_.slice(0, 25).map(n => ({ label: n, value: n, description: isRunning(n) ? 'شغّال الحين' : `${entries(n).length} ملفات قابلة للتشغيل` }));
    return i.reply(ui.msg(ui.box({ title: '1) اختر مجلد البوت', rows: [selectRow('h:folder', 'اختر المجلد', opts)] }), { eph: true }));
  }

  if (kind === 'folder' && i.isStringSelectMenu()) {
    const name = i.values[0], list = entries(name);
    if (!list.length) return i.update(note('ما لقيت ملفات js/py داخل هذا المجلد.', false));
    sessions.set(i.user.id, { folder: name });
    const opts = list.map((f, n) => ({ label: f.slice(-100), value: f, ...(n === 0 ? { description: 'مقترح' } : {}) }));
    return i.update(ui.msg(ui.box({ title: '2) اختر الملف اللي يشغّله البوت', body: `المجلد: **${name}**`, rows: [selectRow('h:file', 'اختر الملف', opts)] })));
  }

  if (kind === 'file' && i.isStringSelectMenu()) {
    const s = sessions.get(i.user.id); if (!s) return i.update(note('انتهت الجلسة، اضغط فعل البوت من جديد.', false));
    s.file = i.values[0];
    const m = new ModalBuilder().setCustomId('h:token').setTitle('توكن البوت').addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('t').setLabel('Bot Token').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(50)),
    );
    return i.showModal(m);
  }

  if (kind === 'token' && i.isModalSubmit()) {
    const s = sessions.get(i.user.id);
    if (!s?.file) return i.reply(ui.msg(note('انتهت الجلسة، اضغط فعل البوت من جديد.', false).components[0], { eph: true }));
    const token = i.fields.getTextInputValue('t').trim();
    await i.reply(ui.msg(ui.box({ body: `${E('clear')} جاري التحقق من التوكن وتشغيل **${s.folder}** (${s.file})...\nأول تشغيل ممكن ياخذ دقيقة بسبب تثبيت الحزم.` }), { eph: true }));
    try {
      const me = await whoami(token);
      state[s.folder] = { ...(state[s.folder] || {}), tag: me.tag, botId: me.id }; // يحفظ قبل التشغيل
      await start(s.folder, s.file, token);
      sessions.delete(i.user.id);
      return i.editReply(ui.msg(ui.box({
        title: `${E('check')} تم تشغيل البوت`,
        body: `**${me.tag}** (\`${me.id}\`)\nالمجلد: \`${s.folder}\`\nالملف: \`${s.file}\`\n\nتحكم بحالته من \`/حالة\`.`,
        rows: [controls(s.folder)], footer: BRAND,
      })));
    } catch (e) {
      return i.editReply(ui.msg(ui.box({ body: `${E('cross')} ${String(e.message).slice(0, 1500)}` })));
    }
  }

  if (kind === 'stop') { await stop(arg); return i.update(note(`تم إيقاف **${arg}**.`)); }
  if (kind === 'restart') {
    const s = state[arg]; if (!s) return i.update(note('ما لقيت بيانات هذا البوت.', false));
    await i.update(note(`جاري إعادة تشغيل **${arg}**...`));
    try { await start(arg, s.entry, s.token, { install: false }); return i.editReply(ui.msg(ui.box({ body: `${E('check')} تمت إعادة التشغيل.`, rows: [controls(arg)] }))); }
    catch (e) { return i.editReply(note(String(e.message).slice(0, 1500), false)); }
  }
  if (kind === 'logs') {
    const rec = procs.get(arg);
    const t = rec?.log.slice(-25).join('\n') || 'لا يوجد سجل.';
    return i.reply(ui.msg(ui.box({ title: `سجل ${arg}`, body: '```\n' + t.slice(-3300).replaceAll('```', "'''") + '\n```' }), { eph: true }));
  }
}

/* ---------- /host ---------- */
async function command(i) {
  if (!isOwner(i.user)) return deny(i);
  const sub = i.options.getSubcommand();
  const reply = (t, good = true) => i.reply(ui.msg(ui.box({ body: `${E(good ? 'check' : 'cross')} ${t}` }), { eph: true }));

  if (sub === 'upload') {
    const att = i.options.getAttachment('file');
    if (!/\.zip$/i.test(att.name)) return reply('لازم ملف zip.', false);
    const name = (i.options.getString('name') || att.name.replace(/\.zip$/i, '')).toLowerCase().replace(/[^\w-]/g, '-').slice(0, 40);
    await i.deferReply({ flags: ui.EPH });
    try {
      const buf = Buffer.from(await (await fetch(att.url)).arrayBuffer());
      const n = extract(buf, name);
      events.emit('change', 'bots');
      return i.editReply(`${E('check')} تم رفع **${name}** (${n} ملف). الحين استخدم \`/تشغيل\`.`);
    } catch (e) { return i.editReply(`${E('cross')} ${e.message}`); }
  }
  if (sub === 'list') {
    const t = folders().map(n => `${isRunning(n) ? E('live') : E('list')} **${n}**${state[n]?.tag ? ` — ${state[n].tag}` : ''} • ${isRunning(n) ? 'شغّال' : 'متوقف'}`).join('\n') || 'ما فيه بوتات.';
    return i.reply(ui.msg(ui.box({ title: 'Hosted bots', body: t, footer: BRAND }), { eph: true }));
  }
  const name = i.options.getString('name');
  if (!folders().includes(name)) return reply('ما لقيت هذا البوت.', false);
  if (sub === 'stop') { await stop(name); return reply(`تم إيقاف **${name}**.`); }
  if (sub === 'restart') {
    const s = state[name]; if (!s?.token) return reply('شغّله أول مرة من `/تشغيل`.', false);
    await i.deferReply({ flags: ui.EPH });
    try { await start(name, s.entry, s.token, { install: false }); return i.editReply(`${E('check')} تمت إعادة التشغيل.`); }
    catch (e) { return i.editReply(`${E('cross')} ${String(e.message).slice(0, 1500)}`); }
  }
  if (sub === 'logs') {
    const t = procs.get(name)?.log.slice(-25).join('\n') || 'لا يوجد سجل.';
    return i.reply(ui.msg(ui.box({ title: `سجل ${name}`, body: '```\n' + t.slice(-3300).replaceAll('```', "'''") + '\n```' }), { eph: true }));
  }
  if (sub === 'remove') {
    await stop(name); delete state[name]; save();
    fs.rmSync(path.join(BOTS, name), { recursive: true, force: true });
    return reply(`تم حذف **${name}** نهائياً.`);
  }
}

async function autocomplete(i) {
  if (!isOwner(i.user)) return i.respond([]);
  const q = i.options.getFocused().toLowerCase();
  return i.respond(folders().filter(n => n.includes(q)).slice(0, 25).map(n => ({ name: n, value: n })));
}

function list() {
  return folders().map(n => ({ name: n, tag: state[n]?.tag || null, entry: state[n]?.entry || null, running: isRunning(n), startedAt: procs.get(n)?.startedAt || null, presence: state[n]?.presence || null }));
}
const logsOf = n => (procs.get(n)?.log || []).slice(-100);
async function restartSaved(name) {
  const s = state[name]; if (!s?.token) throw new Error('شغّله أول مرة من /تشغيل');
  await start(name, s.entry, s.token, { install: false });
}

async function stopAll() { for (const n of [...procs.keys()]) await stop(n); }
function reload() {
  let s = {}; try { s = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, s);
}

module.exports = { list, logsOf, restartSaved, stop, stopAll, reload, panel, handle, command, autocomplete, autostart, running, setPresence, getTeem, setTeem };
