// يصدّر كل الأيقونات كملفات SVG و PNG داخل مجلد icons/ عشان تعدلها أو تستخدمها خارج البوت
const fs = require('fs');
const path = require('path');
const { DEFS, render } = require('../src/icons');
const dir = path.join(__dirname, '..', 'icons');
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, svg] of Object.entries(DEFS)) {
    fs.writeFileSync(path.join(dir, name + '.svg'), svg);
    const png = path.join(dir, name + '.png');
    if (!fs.existsSync(png)) { try { fs.writeFileSync(png, await render(name)); } catch { /* PNG يحتاج npm install */ } }
  }
  console.log('تم تصدير', Object.keys(DEFS).length, 'أيقونة إلى icons/');
})();
