// أوامر الاستضافة تشغّل كود، فهي لمالك التطبيق (أو أعضاء الفريق) + OWNER_IDS فقط
let owners = new Set((process.env.OWNER_IDS || '').split(',').map(s => s.trim()).filter(Boolean));

async function load(client) {
  try {
    const app = await client.application.fetch();
    const o = app.owner;
    if (o?.members) for (const id of o.members.keys()) owners.add(id);
    if (o?.ownerId) owners.add(o.ownerId);
    else if (o?.id) owners.add(o.id);
  } catch (e) { console.error('[owner]', e.message); }
  console.log('[owner] allowed:', [...owners].join(', ') || 'none');
}
const isOwner = u => owners.has(u.id);
module.exports = { load, isOwner };
