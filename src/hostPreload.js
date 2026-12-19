// يتحمّل تلقائياً داخل البوتات المستضافة (node --require) عشان نقدر نتحكم بحالة البوت
try {
  const dpath = require.resolve('discord.js', { paths: [process.cwd()] });
  const d = require(dpath);
  const apply = p => {
    const c = global.__hostClient;
    if (!c || !c.user || !p) return;
    try {
      c.user.setPresence({
        status: p.status || 'online',
        activities: p.text ? [{ name: p.text, type: p.type ?? 0, ...(p.type === 1 && p.url ? { url: p.url } : {}) }] : [],
      });
    } catch {}
  };
  const orig = d.Client.prototype.login;
  d.Client.prototype.login = function (...a) {
    global.__hostClient = this;
    this.once((d.Events && d.Events.ClientReady) || 'ready', () => {
      try { apply(JSON.parse(process.env.HOST_PRESENCE || 'null')); } catch {}
    });
    return orig.apply(this, a);
  };
  process.on('message', m => { if (m && m.type === 'presence') apply(m.data); });
} catch {}
