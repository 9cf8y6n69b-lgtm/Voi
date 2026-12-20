// تصميم الايموجيات: كل أيقونة SVG مرسومة هنا، ويتم رفعها تلقائياً كـ Application Emojis للبوت.
// تبي تغير أيقونة؟ حط ملف PNG باسم الأيقونة داخل مجلد icons/ (مثال: icons/lock.png) وبيستخدمه البوت بدل التصميم.
const fs = require('fs');
const path = require('path');

const P = ['#a78bfa', '#6d28d9'], R = ['#f87171', '#b91c1c'], G = ['#4ade80', '#15803d'], B = ['#60a5fa', '#1d4ed8'];
const Y = ['#fbbf24', '#b45309'], K = ['#6b7280', '#1f2937'], T = ['#2dd4bf', '#0f766e'], PK = ['#f472b6', '#be185d'];

const MIC = '<rect x="24" y="10" width="16" height="28" rx="8"/><path d="M16 30a16 16 0 0 0 32 0M32 46v8"/>';
const EYE = '<path d="M8 32c6-10 14-15 24-15s18 5 24 15c-6 10-14 15-24 15S14 42 8 32z"/><circle cx="32" cy="32" r="7"/>';
const CHAT = '<path d="M10 14h44v30H30l-12 10V44h-8z"/>';
const HEAD = '<path d="M12 38V32a20 20 0 0 1 40 0v6"/><rect x="10" y="36" width="9" height="14" rx="3"/><rect x="45" y="36" width="9" height="14" rx="3"/>';
const SLASH = '<path d="M12 12l40 40"/>';
const USER = '<circle cx="24" cy="22" r="9"/><path d="M8 52c0-10 7-16 16-16"/>';
const NOTE = '<path d="M26 44V16l22-5v28"/><circle cx="20" cy="45" r="6"/><circle cx="42" cy="40" r="6"/>';

const GLYPHS = {
  lock: [R, '<rect x="17" y="29" width="30" height="21" rx="5"/><path d="M23 29v-6a9 9 0 0 1 18 0v6"/>'],
  unlock: [G, '<rect x="17" y="29" width="30" height="21" rx="5"/><path d="M23 29v-6a9 9 0 0 1 17-4"/>'],
  hide: [K, EYE + SLASH],
  show: [B, EYE],
  rename: [P, '<path d="M14 50l4-14L42 12l10 10-24 24z"/><path d="M36 18l10 10"/>'],
  limit: [B, '<circle cx="24" cy="24" r="8"/><path d="M8 50c0-9 7-15 16-15s16 6 16 15"/><circle cx="46" cy="26" r="6"/><path d="M46 36c6 1 10 5 10 11"/>'],
  region: [T, '<circle cx="32" cy="32" r="21"/><ellipse cx="32" cy="32" rx="9" ry="21"/><path d="M11 32h42"/>'],
  ptt: [Y, MIC],
  music: [PK, NOTE],
  trust: [G, '<circle cx="28" cy="22" r="9"/><path d="M10 52c0-10 8-16 18-16"/><path d="M38 44l6 6 12-13"/>'],
  untrust: [R, '<circle cx="28" cy="22" r="9"/><path d="M10 52c0-10 8-16 18-16"/><path d="M38 46h18"/>'],
  trusted: [B, '<circle cx="24" cy="24" r="8"/><path d="M8 50c0-9 7-15 16-15"/><circle cx="46" cy="26" r="6"/><path d="M40 46l5 5 10-11"/>'],
  block: [R, '<circle cx="32" cy="32" r="21"/><path d="M17 17l30 30"/>'],
  unblock: [G, '<circle cx="32" cy="32" r="21"/><path d="M22 33l7 7 14-15"/>'],
  kick: [Y, USER + '<path d="M36 44h20M48 36l8 8-8 8"/>'],
  crown: [Y, '<path d="M12 46l-2-26 14 12 8-16 8 16 14-12-2 26z"/>'],
  list: [K, '<path d="M24 18h30M24 32h30M24 46h30"/><path d="M12 18h2M12 32h2M12 46h2"/>'],
  mute: [R, MIC + SLASH],
  unmute: [G, MIC],
  deaf: [R, HEAD + SLASH],
  undeaf: [G, HEAD],
  move: [B, '<path d="M10 24h40M40 14l10 10-10 10M54 42H14M24 32l-10 10 10 10"/>'],
  join: [G, '<path d="M10 32h28M28 20l12 12-12 12"/><path d="M40 14h10a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H40"/>'],
  leave: [R, '<path d="M26 14H16a4 4 0 0 0-4 4v28a4 4 0 0 0 4 4h10"/><path d="M26 32h28M44 20l12 12-12 12"/>'],
  speaker: [K, '<path d="M10 26h10l14-12v36L20 38H10z"/><path d="M44 24a12 12 0 0 1 0 16M50 16a22 22 0 0 1 0 32"/>'],
  chat: [B, CHAT],
  chat_open: [G, CHAT + '<path d="M22 29h1M32 29h1M42 29h1"/>'],
  chat_lock: [R, CHAT + '<rect x="25" y="24" width="14" height="10" rx="2"/>'],
  chat_mute: [R, CHAT + SLASH],
  chat_unmute: [G, CHAT + '<path d="M22 29l6 6 14-12"/>'],
  clear: [P, '<path d="M32 8l6 18 18 6-18 6-6 18-6-18-18-6 18-6z"/>'],
  alert: [R, '<path d="M32 10L56 52H8z"/><path d="M32 26v12M32 45v1"/>'],
  bell: [Y, '<path d="M16 44V30a16 16 0 0 1 32 0v14l4 4H12z"/><path d="M27 54h10"/>'],
  live: [R, '<circle cx="32" cy="32" r="6"/><path d="M20 20a17 17 0 0 0 0 24M44 20a17 17 0 0 1 0 24"/>'],
  clip: [P, '<rect x="10" y="14" width="44" height="36" rx="6"/><path d="M27 24l14 8-14 8z"/>'],
  doc: [B, '<path d="M16 8h24l10 10v38H16z"/><path d="M40 8v10h10M24 32h18M24 42h18"/>'],
  check: [G, '<path d="M14 34l12 12 24-26"/>'],
  cross: [R, '<path d="M16 16l32 32M48 16L16 48"/>'],
  link: [B, '<path d="M27 37a9 9 0 0 0 13 0l9-9a9 9 0 0 0-13-13l-3 3"/><path d="M37 27a9 9 0 0 0-13 0l-9 9a9 9 0 0 0 13 13l3-3"/>'],
  shield: [P, '<path d="M32 8l20 8v16c0 12-8 20-20 24C20 52 12 44 12 32V16z"/>'],
  plus: [G, '<path d="M32 14v36M14 32h36"/>'],
  trash: [R, '<path d="M14 18h36M26 18v-6h12v6M18 18l3 36h22l3-36"/>'],
  flame: [Y, '<path d="M32 8c2 10 14 14 14 28a14 14 0 0 1-28 0c0-8 5-10 6-18 4 3 6 6 8 10 2-6 2-12 0-20z"/>'],
  coin: [Y, '<circle cx="32" cy="32" r="21"/><path d="M32 20v24M26 26h9a4 4 0 0 1 0 8h-9"/>'],
  cart: [G, '<path d="M8 12h8l6 28h24l6-20H18"/><circle cx="26" cy="50" r="3"/><circle cx="44" cy="50" r="3"/>'],
  trophy: [Y, '<path d="M20 10h24v14a12 12 0 0 1-24 0zM20 16h-8c0 8 4 12 10 12M44 16h8c0 8-4 12-10 12M32 36v10M22 54h20"/>'],
  gift: [PK, '<rect x="10" y="26" width="44" height="26" rx="4"/><path d="M8 18h48v8H8zM32 18v34M32 18c-6-10-16-6-12 0M32 18c6-10 16-6 12 0"/>'],
  clock: [K, '<circle cx="32" cy="32" r="21"/><path d="M32 18v14l9 6"/>'],
  hammer: [R, '<path d="M30 14l16 16M22 22l16-12 16 16-12 16M36 36L12 56"/>'],
  image: [B, '<rect x="10" y="12" width="44" height="40" rx="6"/><circle cx="24" cy="26" r="4"/><path d="M12 48l14-14 10 10 8-8 10 10"/>'],
  p_tiktok: [K, NOTE],
  p_youtube: [R, '<rect x="10" y="17" width="44" height="30" rx="9"/><path d="M28 25l11 7-11 7z"/>'],
  p_twitch: [P, '<path d="M14 12h38v26l-10 10H32l-8 8v-8H14z"/><path d="M28 22v10M38 22v10"/>'],
  p_kick: [G, '<path d="M20 14v36M20 32l22-18M28 28l18 22"/>'],
  p_instagram: [PK, '<rect x="12" y="12" width="40" height="40" rx="12"/><circle cx="32" cy="32" r="9"/><path d="M43 21h1"/>'],
  p_x: [K, '<path d="M16 14l32 36M48 14L16 50"/>'],
  p_rss: [Y, '<path d="M16 48h1M14 30a20 20 0 0 1 20 20M14 14a36 36 0 0 1 36 36"/>'],
};

// أيقونات بيضاء بخلفية شفافة (بدون مربع ملوّن)
function svg(name, bg, inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 56 56"><g fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
}
const DEFS = Object.fromEntries(Object.entries(GLYPHS).map(([n, [bg, inner]]) => [n, svg(n, bg, inner)]));

// أيقونة بدون خلفية بلون محدد (تستخدم داخل صور الكروت)
function glyphSvg(name, color) {
  const g = GLYPHS[name];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${g[1]}</g></svg>`;
}

async function render(name) {
  const file = path.join(__dirname, '..', 'icons', name + '.png');
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const img = await loadImage(Buffer.from(DEFS[name]));
  const c = createCanvas(128, 128);
  c.getContext('2d').drawImage(img, 0, 0, 128, 128);
  return c.toBuffer('image/png');
}

const map = {};
async function ensure(client) {
  let existing;
  try { existing = await client.application.emojis.fetch(); }
  catch (e) { console.error('[icons] تعذر جلب ايموجيات التطبيق:', e.message); return; }
  // حذف الايموجيات القديمة الملوّنة (au_) عشان تتبدل بالبيضاء الشفافة (aw_)
  for (const e of existing.values()) {
    if (e.name.startsWith('au_')) await client.application.emojis.delete(e.id).catch(() => {});
  }
  for (const name of Object.keys(DEFS)) {
    const full = 'aw_' + name;
    let e = existing.find(x => x.name === full);
    if (!e) {
      try { e = await client.application.emojis.create({ attachment: await render(name), name: full }); }
      catch (err) { console.error('[icons] فشل رفع', full, err.message); continue; }
    }
    map[name] = { id: e.id, name: full };
  }
  console.log(`[icons] جاهزة: ${Object.keys(map).length}/${Object.keys(DEFS).length}`);
}
const E = n => (map[n] ? `<:${map[n].name}:${map[n].id}>` : '');
const X = n => (map[n] ? { id: map[n].id, name: map[n].name } : undefined);
const withEmoji = (builder, n) => { if (map[n]) builder.setEmoji(X(n)); return builder; };

module.exports = { ensure, E, X, withEmoji, DEFS, glyphSvg, render };
