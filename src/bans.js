// باند / تايم أوت من إنشاء الرومات المؤقتة
const db = require('./db');
const MAX = 365 * 864e5;

function active(g, uid) {
  const b = g.voice.bans?.[uid];
  if (!b) return null;
  if (b.until && b.until < Date.now()) { delete g.voice.bans[uid]; db.save(); return null; }
  return b;
}
function add(g, uid, { until = null, reason = '', by }) {
  (g.voice.bans ||= {})[uid] = { until, reason, by, at: Date.now() };
  db.save();
}
function remove(g, uid) {
  const had = !!g.voice.bans?.[uid];
  if (had) { delete g.voice.bans[uid]; db.save(); }
  return had;
}
// يرجع: ms للمدة، 0 = دائم، NaN = غير صحيح
function parse(s) {
  s = String(s || '').trim().toLowerCase();
  if (!s || ['perm', 'permanent', 'forever', 'دائم'].includes(s)) return 0;
  const m = s.match(/^(\d+)\s*(m|h|d|w)$/);
  if (!m) return NaN;
  return Math.min(+m[1] * { m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[m[2]], MAX);
}
const when = b => (b.until ? `ينتهي <t:${Math.floor(b.until / 1000)}:R>` : 'دائم');

module.exports = { active, add, remove, parse, when };
