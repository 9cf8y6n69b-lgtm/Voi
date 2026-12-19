const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const fs = require('fs');
const path = require('path');
const { glyphSvg } = require('./icons');

// ضع خط يدعم العربي (مثل NotoSansArabic-Regular.ttf) داخل مجلد fonts/
const fdir = path.join(__dirname, '..', 'fonts');
if (fs.existsSync(fdir)) for (const f of fs.readdirSync(fdir)) if (/\.(ttf|otf)$/i.test(f)) GlobalFonts.registerFromPath(path.join(fdir, f), 'Main');
const FONT = 'Main, sans-serif';

function rr(x, px, py, w, h, r) {
  x.beginPath(); x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath();
}
const icon = (n, c) => loadImage(Buffer.from(glyphSvg(n, c)));

function fmt(ms) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  const p = n => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}

// members: [{name, avatar, muted, deafened}]
async function roomCard({ name, createdAt, status, statusIcon = 'leave', members }) {
  const W = 760, row = 64, shown = members.slice(0, 8);
  const H = 150 + shown.length * row + 36 + (members.length > 8 ? 34 : 0);
  const c = createCanvas(W, H), x = c.getContext('2d');
  rr(x, 0, 0, W, H, 28); x.fillStyle = '#0f1012'; x.fill();

  const spk = await icon('speaker', '#23a55a');
  x.drawImage(spk, 36, 34, 40, 40);
  x.fillStyle = '#ffffff'; x.font = `bold 34px ${FONT}`; x.textBaseline = 'middle'; x.textAlign = 'left';
  x.fillText(name.slice(0, 26), 92, 54);
  x.fillStyle = '#23a55a'; x.font = `bold 30px ${FONT}`; x.textAlign = 'right';
  x.fillText(fmt(Date.now() - createdAt), W - 36, 54);

  x.textAlign = 'left';
  if (status) {
    const si = await icon(statusIcon, '#80848e');
    x.drawImage(si, 92, 86, 30, 30);
    x.fillStyle = '#80848e'; x.font = `28px ${FONT}`;
    x.fillText(status.slice(0, 40), 132, 101);
  }

  let y = 140;
  const mutedI = await icon('mute', '#f23f43'), deafI = await icon('deaf', '#f23f43');
  for (const m of shown) {
    x.save(); x.beginPath(); x.arc(70, y + 26, 22, 0, Math.PI * 2); x.clip();
    try { x.drawImage(await loadImage(m.avatar), 48, y + 4, 44, 44); }
    catch { x.fillStyle = '#4e5058'; x.fillRect(48, y + 4, 44, 44); }
    x.restore();
    x.fillStyle = m.highlight ? '#ffffff' : '#b5bac1'; x.font = `30px ${FONT}`;
    const nm = m.name.slice(0, 22); x.fillText(nm, 108, y + 28);
    let ix = 108 + x.measureText(nm).width + 14;
    if (m.muted) { x.drawImage(mutedI, ix, y + 12, 32, 32); ix += 40; }
    if (m.deafened) x.drawImage(deafI, ix, y + 12, 32, 32);
    y += row;
  }
  if (members.length > 8) { x.fillStyle = '#80848e'; x.font = `26px ${FONT}`; x.fillText(`+${members.length - 8} more`, 108, y + 14); }
  return c.toBuffer('image/png');
}
module.exports = { roomCard };
