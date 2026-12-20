const ui = require('./ui');
const db = require('./db');
const { E } = require('./icons');
const { BRAND } = require('./config');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const txt = async (url, headers = {}) => {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', ...headers }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} من ${new URL(url).host}`);
  return r.text();
};
const dec = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
const RSSHUB = () => (process.env.RSSHUB_URL || '').replace(/\/$/, '');

function parseFeed(xml, max = 5) {
  const items = [...xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/g)].slice(0, max).map(m => m[0]);
  return items.map(it => {
    const title = dec((it.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || 'New post');
    const link = (it.match(/<link[^>]*href="([^"]+)"/) || it.match(/<link[^>]*>([\s\S]*?)<\/link>/) || [])[1];
    const guid = (it.match(/<(?:guid|id)[^>]*>([\s\S]*?)<\/(?:guid|id)>/) || [])[1];
    const img = (it.match(/<media:thumbnail[^>]*url="([^"]+)"/) || it.match(/<enclosure[^>]*url="([^"]+)"/) || it.match(/<img[^>]*src="([^"]+)"/) || [])[1];
    const url = dec(link || '');
    return { id: dec(guid || url || title), title: title.replace(/<[^>]+>/g, '').slice(0, 250), url, thumb: img && dec(img) };
  }).filter(x => x.url);
}

/* ---------- المزودات ---------- */
const providers = {
  async youtube(sub) {
    sub.meta ||= {};
    if (!sub.meta.cid) {
      const u = sub.username;
      if (/^UC[\w-]{22}$/.test(u)) sub.meta.cid = u;
      else {
        const t = await txt(`https://www.youtube.com/${u.startsWith('@') ? u : '@' + u}`, { Cookie: 'CONSENT=YES+1' });
        const m = t.match(/"channelId":"(UC[\w-]{22})"/) || t.match(/channel\/(UC[\w-]{22})/);
        if (!m) throw new Error('ما لقيت قناة اليوتيوب، تأكد من اليوزر (@handle) أو رابط القناة');
        sub.meta.cid = m[1];
      }
    }
    const out = { live: null, posts: null };
    const xml = await txt(`https://www.youtube.com/feeds/videos.xml?channel_id=${sub.meta.cid}`);
    const vids = [...xml.matchAll(/<entry>[\s\S]*?<\/entry>/g)].slice(0, 5).map(m => {
      const id = (m[0].match(/<yt:videoId>(.*?)<\/yt:videoId>/) || [])[1];
      return { id, title: dec((m[0].match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''), url: `https://www.youtube.com/watch?v=${id}`, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
    });
    if (sub.mode !== 'live') out.posts = vids;
    if (sub.mode !== 'posts') {
      try {
        const t = await txt(`https://www.youtube.com/channel/${sub.meta.cid}/live`, { Cookie: 'CONSENT=YES+1' });
        const vid = (t.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/) || [])[1];
        if (vid && /"isLive":true/.test(t)) out.live = { id: vid, title: dec((t.match(/<meta name="title" content="([^"]*)"/) || [])[1] || 'Live now'), url: `https://www.youtube.com/watch?v=${vid}`, thumb: `https://i.ytimg.com/vi/${vid}/maxresdefault_live.jpg?t=${Date.now()}` };
      } catch { /* نجرب الطريقة الثانية */ }
      if (!out.live) {
        for (const v of vids.slice(0, 3)) {
          try {
            const t = await txt(v.url, { Cookie: 'CONSENT=YES+1' });
            if (/"isLiveNow":true/.test(t)) { out.live = { id: v.id, title: v.title, url: v.url, thumb: `https://i.ytimg.com/vi/${v.id}/maxresdefault_live.jpg?t=${Date.now()}` }; break; }
          } catch { /* تخطي */ }
        }
      }
    }
    return out;
  },

  async twitch(sub) {
    const { TWITCH_CLIENT_ID: id, TWITCH_CLIENT_SECRET: sec } = process.env;
    if (!id || !sec) throw new Error('حط TWITCH_CLIENT_ID و TWITCH_CLIENT_SECRET في .env');
    if (!providers._tw || providers._tw.exp < Date.now()) {
      const r = await (await fetch(`https://id.twitch.tv/oauth2/token?client_id=${id}&client_secret=${sec}&grant_type=client_credentials`, { method: 'POST' })).json();
      providers._tw = { token: r.access_token, exp: Date.now() + (r.expires_in - 600) * 1000 };
    }
    const H = { 'Client-Id': id, Authorization: `Bearer ${providers._tw.token}` };
    const api = async p => (await fetch(`https://api.twitch.tv/helix/${p}`, { headers: H })).json();
    const login = sub.username.toLowerCase();
    sub.meta ||= {};
    if (!sub.meta.uid) { const u = await api(`users?login=${login}`); if (!u.data?.[0]) throw new Error('ما لقيت حساب تويتش'); sub.meta.uid = u.data[0].id; }
    const out = { live: null, posts: null };
    if (sub.mode !== 'posts') {
      const s = (await api(`streams?user_id=${sub.meta.uid}`)).data?.[0];
      if (s) out.live = { id: s.id, title: s.title, url: `https://twitch.tv/${login}`, thumb: s.thumbnail_url.replace('{width}', '1280').replace('{height}', '720') + `?t=${Date.now()}` };
    }
    if (sub.mode !== 'live') {
      const since = new Date(Date.now() - 3 * 864e5).toISOString();
      const c = await api(`clips?broadcaster_id=${sub.meta.uid}&first=5&started_at=${since}`);
      out.posts = (c.data || []).map(x => ({ id: x.id, title: x.title, url: x.url, thumb: x.thumbnail_url }));
    }
    return out;
  },

  async tiktok(sub) {
    const u = sub.username.replace(/^@/, '');
    const out = { live: null, posts: null };
    if (sub.mode !== 'posts') {
      let lib; try { lib = require('tiktok-live-connector'); } catch { throw new Error('ثبّت الحزمة: npm i tiktok-live-connector'); }
      const Conn = lib.TikTokLiveConnection || lib.WebcastPushConnection;
      const c = new Conn(u);
      let live = false;
      try {
        if (c.fetchIsLive) live = await c.fetchIsLive();
        else { const info = await c.getRoomInfo(); live = info?.status === 2; }
      } catch (e) { throw new Error('تيك توك: ' + (e?.message || e)); }
      if (live) out.live = { id: 'live', title: `@${u} is live on TikTok`, url: `https://www.tiktok.com/@${u}/live` };
    }
    if (sub.mode !== 'live') {
      if (RSSHUB()) out.posts = parseFeed(await txt(`${RSSHUB()}/tiktok/user/${u}`));
      else {
        const html = await txt(`https://www.tiktok.com/@${u}`);
        const ids = [...new Set([...html.matchAll(/\/video\/(\d{18,20})/g)].map(m => m[1]))].sort((a, b) => (BigInt(b) > BigInt(a) ? 1 : -1)).slice(0, 5);
        out.posts = ids.map(id => ({ id, title: `New TikTok from @${u}`, url: `https://www.tiktok.com/@${u}/video/${id}` }));
      }
    }
    return out;
  },

  async kick(sub) {
    const j = JSON.parse(await txt(`https://kick.com/api/v2/channels/${sub.username.toLowerCase()}`, { Accept: 'application/json' }));
    const ls = j.livestream;
    return { live: ls ? { id: String(ls.id), title: ls.session_title || 'Live now', url: `https://kick.com/${sub.username}`, thumb: ls.thumbnail?.url } : null, posts: null };
  },

  async instagram(sub) { return rss(sub, `/instagram/user/${sub.username.replace(/^@/, '')}`); },
  async x(sub) { return rss(sub, `/twitter/user/${sub.username.replace(/^@/, '')}`); },
  async rss(sub) { return { live: null, posts: parseFeed(await txt(sub.username)) }; },
};
async function rss(sub, route) {
  if (!RSSHUB()) throw new Error('هذي المنصة تحتاج RSSHUB_URL في .env');
  return { live: null, posts: parseFeed(await txt(RSSHUB() + route)) };
}

const NAMES = { youtube: 'YouTube', twitch: 'Twitch', tiktok: 'TikTok', kick: 'Kick', instagram: 'Instagram', x: 'X', rss: 'RSS' };
const COLORS = { youtube: 0xff0000, twitch: 0x9146ff, tiktok: 0x25f4ee, kick: 0x53fc18, instagram: 0xe1306c, x: 0x111111, rss: 0xf59e0b };

/* ---------- الإشعارات ---------- */
function mentionOf(m) {
  if (!m || m.type === 'none') return '';
  if (m.type === 'everyone') return '@everyone';
  if (m.type === 'here') return '@here';
  if (m.type === 'role') return `<@&${m.id}>`;
  return '';
}
async function notify(client, gid, sub, kind, item, isTest = false) {
  const ch = await client.channels.fetch(sub.channelId).catch(() => null);
  if (!ch) return;
  const live = kind === 'live';
  const tpl = sub.message || (live ? '{mention} {user} بدأ بث مباشر الحين!' : '{mention} {user} نزّل مقطع جديد!');
  const pre = tpl.replaceAll('{mention}', mentionOf(sub.mention)).replaceAll('{user}', sub.username).replaceAll('{title}', item.title || '').replaceAll('{url}', item.url).replaceAll('{platform}', NAMES[sub.platform]).trim();
  const c = ui.box({
    title: `${E(live ? 'live' : 'clip')} ${live ? 'LIVE NOW' : 'New post'}`,
    body: `${E('p_' + sub.platform)} **${sub.username}** • ${NAMES[sub.platform]}\n${item.title || ''}`,
    image: item.thumb,
    rows: [ui.row(ui.linkBtn(item.url, live ? 'Watch' : 'Open', live ? 'live' : 'link'))],
    footer: BRAND + (isTest ? ' • تجربة' : ''),
  });
  const parse = [];
  if (sub.mention?.type === 'everyone' || sub.mention?.type === 'here') parse.push('everyone');
  await ch.send({ ...ui.msg(c, { pre: pre || undefined }), allowedMentions: { parse, roles: sub.mention?.type === 'role' ? [sub.mention.id] : [] } });
}

async function pollOne(client, gid, sub) {
  const res = await providers[sub.platform](sub);
  const st = (sub.state ||= { seen: [], liveId: null, init: false });
  if (sub.mode !== 'posts') {
    if (res.live) {
      if (st.liveId !== res.live.id) { await notify(client, gid, sub, 'live', res.live); st.liveId = res.live.id; }
    } else st.liveId = null;
  }
  if (sub.mode !== 'live' && res.posts) {
    if (!st.init) st.seen = res.posts.map(x => x.id);
    else {
      const fresh = res.posts.filter(x => !st.seen.includes(x.id));
      for (const x of fresh.reverse()) { await notify(client, gid, sub, 'post', x); st.seen.unshift(x.id); } // يتسجل بعد نجاح الإرسال فقط
    }
    st.seen = st.seen.slice(0, 60);
  }
  st.init = true;
  sub.lastCheck = Date.now();
}

function start(client) {
  const every = (parseInt(process.env.POLL_SECONDS) || 120) * 1000;
  const loop = async () => {
    for (const [gid, g] of Object.entries(db.all())) {
      for (const sub of g.social || []) {
        try { await pollOne(client, gid, sub); sub.err = null; }
        catch (e) { if (sub.err !== e.message) console.error(`[social] ${sub.platform}/${sub.username}:`, e.message); sub.err = e.message; }
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    db.save();
  };
  client.once('ready', () => { setTimeout(loop, 10000); setInterval(loop, every); });
}

/* ---------- ربط / تجربة ---------- */
function normalize(platform, input) {
  let u = String(input || '').trim();
  if (platform === 'rss') return u;
  if (/^https?:\/\//i.test(u)) {
    try {
      const parts = new URL(u).pathname.split('/').filter(Boolean);
      if (platform === 'youtube') {
        if (parts[0] === 'channel' && parts[1]) return parts[1];
        if (parts[0]?.startsWith('@')) return parts[0];
        if ((parts[0] === 'c' || parts[0] === 'user') && parts[1]) return '@' + parts[1];
        u = parts[0] || u;
      } else u = parts[0] || u;
    } catch { /* نخليه كما هو */ }
  }
  u = u.split(/[/?#]/)[0];
  return platform === 'youtube' ? u : u.replace(/^@/, '');
}

async function addSub(client, guildId, o) {
  if (!providers[o.platform] || o.platform.startsWith('_')) throw new Error('منصة غير مدعومة');
  const username = normalize(o.platform, o.username);
  if (!username) throw new Error('اكتب اليوزر أو رابط الحساب');
  if (o.mention?.type === 'role' && !o.mention.id) throw new Error('حدد الرتبة للمنشن');
  const ch = await client.channels.fetch(o.channelId).catch(() => null);
  if (!ch?.permissionsFor?.(client.user)?.has(['ViewChannel', 'SendMessages'])) throw new Error('البوت ما عنده صلاحية الإرسال في هذا الروم');
  const sub = {
    id: Math.random().toString(36).slice(2, 8), platform: o.platform, username, channelId: o.channelId,
    mode: o.mode || 'all', mention: o.mention || { type: 'none' }, message: o.message || null,
  };
  let res;
  try { res = await providers[o.platform](sub); }
  catch (e) { throw new Error(`ما قدرت أوصل للحساب: ${e.message}`); }
  sub.state = { seen: (res.posts || []).map(x => x.id), liveId: res.live?.id || null, init: true };
  sub.lastCheck = Date.now();
  db.guild(guildId).social.push(sub); db.save();
  return { sub, found: { live: res.live?.title || null, latest: res.posts?.[0]?.title || null } };
}

async function sendTest(client, guildId, sub) {
  const res = await providers[sub.platform](sub);
  const item = res.live || res.posts?.[0];
  if (!item) throw new Error('ما فيه بث حالي ولا منشورات أرسلها للتجربة');
  await notify(client, guildId, sub, res.live ? 'live' : 'post', item, true);
  return res.live ? 'live' : 'post';
}

module.exports = { start, NAMES, addSub, sendTest, normalize };
