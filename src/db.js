const fs = require('fs');
const path = require('path');
const events = require('./events');
const FILE = path.join(__dirname, '..', 'data.json');
let data = {};
try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
let t;
function save() { clearTimeout(t); t = setTimeout(() => fs.writeFileSync(FILE, JSON.stringify(data, null, 1)), 300); events.emit('change', 'db'); }
// استبدال كل البيانات (للاسترجاع) مع الحفاظ على نفس المرجع
function replace(obj) {
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, obj);
  clearTimeout(t); fs.writeFileSync(FILE, JSON.stringify(data, null, 1));
}
function guild(id) {
  const g = (data[id] ||= {});
  g.voice ||= {}; g.voice.rooms ||= {}; g.voice.bans ||= {};
  g.logs ||= {}; g.logs.threads ||= {};
  g.social ||= [];
  g.apply ||= {}; g.apply.forms ||= {};
  g.settings ||= {};
  g.reports ||= {};
  g.sticky ||= {};
  g.map ||= {}; g.map.entries ||= {}; g.map.msgs ||= [];
  return g;
}
module.exports = { guild, save, replace, all: () => data };
