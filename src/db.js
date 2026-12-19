const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'data.json');
let data = {};
try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
let t;
function save() { clearTimeout(t); t = setTimeout(() => fs.writeFileSync(FILE, JSON.stringify(data, null, 1)), 300); }
function guild(id) {
  const g = (data[id] ||= {});
  g.voice ||= {}; g.voice.rooms ||= {}; g.voice.bans ||= {};
  g.logs ||= {}; g.logs.threads ||= {};
  g.social ||= [];
  g.apply ||= {}; g.apply.forms ||= {};
  g.settings ||= {};
  g.reports ||= {};
  return g;
}
module.exports = { guild, save, all: () => data };
