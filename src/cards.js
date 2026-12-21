const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const fs = require('fs');
const path = require('path');
const { glyphSvg } = require('./icons');

// الخط: ضع ttf يدعم العربي في fonts/ (DejaVu Sans موجود افتراضياً)
const fdir = path.join(__dirname, '..', 'fonts');
let fontOk = false;
if (fs.existsSync(fdir)) {
  for (const f of fs.readdirSync(fdir)) {
    if (/\.(ttf|otf)$/i.test(f) && !/bold/i.test(f)) {
      try { GlobalFonts.registerFromPath(path.join(fdir, f), 'Main'); fontOk = true; } catch (e) { console.error('[font]', e.message); }
    }
  }
}
if (!fontOk) console.warn('[font] ما لقيت خط في fonts/ — الأسماء العربية ممكن ما تظهر');
const FONT = fontOk ? 'Main, sans-serif' : 'sans-serif';

function rr(x, px, py, w, h, r) {
  x.beginPath(); x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath();
}
const icon = (n, c) => loadImage(Buffer.from(glyphSvg(n, c)));
function fit(x, text, maxW) {
  text = String(text ?? '');
  if (x.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && x.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
// يشيل الرموز اللي الخط ما يدعمها (الزخرفة/الايموجي) عشان ما تطلع مربعات، ويحوّل الحروف المزخرفة لعادية
const OK = /[^\u0020-\u007E\u00A0-\u00FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u2010-\u2027\u2030-\u205E]/g;
function clean(s, fallback = 'User') {
  const t = String(s ?? '').normalize('NFKC').replace(OK, '').replace(/\s+/g, ' ').trim();
  return t || fallback;
}
function fmt(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  const p = n => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}
async function avatarOf(url) { try { return url ? await loadImage(url) : null; } catch { return null; } }
function circleImg(x, img, cx, cy, r) {
  x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.clip();
  if (img) x.drawImage(img, cx - r, cy - r, r * 2, r * 2); else { x.fillStyle = '#4e5058'; x.fillRect(cx - r, cy - r, r * 2, r * 2); }
  x.restore();
}

/* ---------- كرت الروم (اللوقات) ---------- */
async function roomCard({ name, createdAt, status, statusIcon = 'leave', members }) {
  const W = 760, row = 64, shown = members.slice(0, 8);
  const H = 150 + Math.max(1, shown.length) * row + 36 + (members.length > 8 ? 34 : 0);
  const c = createCanvas(W, H), x = c.getContext('2d');
  rr(x, 0, 0, W, H, 28); x.fillStyle = '#0f1012'; x.fill();
  x.textBaseline = 'middle';

  // العداد في كبسولة (يمين) والاسم يتقصّ على المساحة المتبقية
  const timer = fmt(Date.now() - createdAt);
  x.font = `bold 30px ${FONT}`;
  const tw = x.measureText(timer).width + 40;
  rr(x, W - 36 - tw, 30, tw, 48, 24); x.fillStyle = '#1c2a20'; x.fill();
  x.fillStyle = '#23a55a'; x.textAlign = 'center'; x.fillText(timer, W - 36 - tw / 2, 55);

  x.drawImage(await icon('speaker', '#23a55a'), 36, 34, 40, 40);
  x.textAlign = 'left'; x.fillStyle = '#ffffff'; x.font = `bold 34px ${FONT}`;
  x.fillText(fit(x, clean(name, 'Room'), W - 36 - tw - 100 - 20), 92, 54);

  if (status) {
    x.drawImage(await icon(statusIcon, '#80848e'), 92, 88, 30, 30);
    x.fillStyle = '#80848e'; x.font = `27px ${FONT}`;
    x.fillText(fit(x, clean(status, ''), W - 170), 132, 103);
  }

  let y = 140;
  const mutedI = await icon('mute', '#f23f43'), deafI = await icon('deaf', '#f23f43');
  for (const m of shown) {
    circleImg(x, await avatarOf(m.avatar), 70, y + 26, 22);
    x.fillStyle = m.highlight ? '#ffffff' : '#b5bac1'; x.font = `30px ${FONT}`;
    const nm = fit(x, clean(m.name), W - 108 - 120);
    x.textAlign = 'left'; x.fillText(nm, 108, y + 27);
    let ix = 108 + x.measureText(nm).width + 14;
    if (m.muted) { x.drawImage(mutedI, ix, y + 11, 32, 32); ix += 40; }
    if (m.deafened) x.drawImage(deafI, ix, y + 11, 32, 32);
    y += row;
  }
  if (!shown.length) { x.fillStyle = '#80848e'; x.font = `26px ${FONT}`; x.fillText('—', 108, y + 20); }
  if (members.length > 8) { x.fillStyle = '#80848e'; x.font = `26px ${FONT}`; x.fillText(`+${members.length - 8} more`, 108, y + 14); }
  return c.toBuffer('image/png');
}

/* ---------- كرت التوب (متحرك GIF أو PNG) ---------- */
// rows: [{name, avatar, value}]
async function topCard({ title, subtitle, rows }, { animated = false } = {}) {
  const W = 640, H = 870;
  const base = createCanvas(W, H), x = base.getContext('2d');
  x.fillStyle = '#17181a'; x.fillRect(0, 0, W, H);
  x.textBaseline = 'middle'; x.textAlign = 'center';
  x.fillStyle = '#ffffff'; x.font = `bold 40px ${FONT}`; x.fillText(title, W / 2, 50);
  x.fillStyle = '#80848e'; x.font = `20px ${FONT}`; x.fillText(clean(subtitle, ''), W / 2, 88);

  const imgs = await Promise.all(rows.map(r => avatarOf(r.avatar)));
  const baseY = 410;
  const pos = [{ i: 1, x: 125, r: 40, h: 110 }, { i: 0, x: 320, r: 52, h: 150 }, { i: 2, x: 515, r: 40, h: 90 }];
  for (const p of pos) {
    const r = rows[p.i]; if (!r) continue;
    const top = baseY - p.h;
    x.fillStyle = '#232428'; rr(x, p.x - 88, top, 176, p.h, 14); x.fill();
    const cy = top - p.r - 6;
    circleImg(x, imgs[p.i], p.x, cy, p.r);
    x.strokeStyle = p.i === 0 ? '#d1d5db' : '#6b7280'; x.lineWidth = 3; x.beginPath(); x.arc(p.x, cy, p.r, 0, Math.PI * 2); x.stroke();
    x.fillStyle = '#4e5058'; x.beginPath(); x.arc(p.x + p.r * 0.75, cy - p.r * 0.75, 15, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#fff'; x.font = `bold 18px ${FONT}`; x.fillText(String(p.i + 1), p.x + p.r * 0.75, cy - p.r * 0.75);
    x.fillStyle = '#ffffff'; x.font = `bold 22px ${FONT}`; x.fillText(fit(x, clean(r.name), 160), p.x, top + 28);
    x.fillStyle = '#b5bac1'; x.font = `20px ${FONT}`; x.fillText(fit(x, r.value, 160), p.x, top + 58);
  }

  let y = baseY + 26;
  for (let k = 3; k < 10; k++) {
    const r = rows[k];
    x.fillStyle = '#1f2023'; rr(x, 20, y, 600, 50, 12); x.fill();
    if (r) {
      x.textAlign = 'center'; x.fillStyle = '#80848e'; x.font = `bold 20px ${FONT}`; x.fillText(String(k + 1), 50, y + 25);
      circleImg(x, imgs[k], 96, y + 25, 18);
      x.textAlign = 'left'; x.fillStyle = '#dbdee1'; x.font = `22px ${FONT}`; x.fillText(fit(x, clean(r.name), 330), 126, y + 25);
      x.textAlign = 'right'; x.fillStyle = '#b5bac1'; x.font = `20px ${FONT}`; x.fillText(r.value, 604, y + 25);
    }
    y += 56;
  }
  x.textAlign = 'left'; x.fillStyle = '#4e5058'; x.font = `16px ${FONT}`; x.fillText('Teem Leo', 24, H - 22);
  x.textAlign = 'right'; x.fillText(new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC', W - 24, H - 22);

  if (animated) {
    try {
      const GIF = require('gif-encoder-2');
      const enc = new GIF(W, H, 'neuquant', false);
      enc.setDelay(120); enc.setRepeat(0); enc.setQuality(25); enc.start();
      const c = createCanvas(W, H), cx = c.getContext('2d');
      const F = 12, ps = Array.from({ length: 16 }, (_, k) => ({ x: (k * 97) % W, y: (k * 131) % H, s: 1.5 + (k % 3), sp: 1 + (k % 2), a: 0.25 + (k % 4) * 0.1 }));
      for (let f = 0; f < F; f++) {
        cx.drawImage(base, 0, 0);
        for (const p of ps) {
          const py = (p.y + (f / F) * H * p.sp) % H, px = p.x + Math.sin((f / F) * Math.PI * 2 + p.x) * 8;
          cx.globalAlpha = p.a; cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(px, py, p.s, 0, Math.PI * 2); cx.fill();
        }
        cx.globalAlpha = 1; enc.addFrame(cx);
      }
      enc.finish();
      return { buffer: enc.out.getData(), ext: 'gif' };
    } catch (e) { console.error('[gif]', e.message); }
  }
  return { buffer: base.toBuffer('image/png'), ext: 'png' };
}

module.exports = { roomCard, topCard, fmt, clean };
