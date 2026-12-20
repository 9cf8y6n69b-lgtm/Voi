// كل الواجهات: Components V2 + لون رمادي + أزرار Secondary فقط
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MediaGalleryBuilder, MediaGalleryItemBuilder,
  SectionBuilder, ThumbnailBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const { X } = require('./icons');

const GRAY = 0x6b7280;
const V2 = MessageFlags.IsComponentsV2;
const EPH = MessageFlags.Ephemeral;
const text = t => new TextDisplayBuilder().setContent(t);

function box({ title, body, thumb, image, images = [], rows = [], footer }) {
  const c = new ContainerBuilder().setAccentColor(GRAY);
  const head = [title && `## ${title}`, body].filter(Boolean).join('\n');
  if (head && thumb) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(text(head)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  else if (head) c.addTextDisplayComponents(text(head));
  const imgs = [...(image ? [image] : []), ...images];
  if (imgs.length) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(...imgs.map(u => new MediaGalleryItemBuilder().setURL(u))));
  if (rows.length) {
    c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    rows.forEach(r => c.addActionRowComponents(r));
  }
  if (footer) c.addTextDisplayComponents(text(`-# ${footer}`));
  return c;
}

// pre = نص خارج الكونتينر (مثلاً منشن). eph = رسالة مخفية (للرد الأول فقط)
const msg = (c, { eph = false, files, pre } = {}) => ({
  components: [...(pre ? [text(pre)] : []), c],
  flags: V2 | (eph ? EPH : 0),
  ...(files ? { files } : {}),
});

const btn = (id, label, icon) => {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
  if (icon && X(icon)) b.setEmoji(X(icon));
  return b;
};
const linkBtn = (url, label, icon) => {
  const b = new ButtonBuilder().setURL(url).setLabel(label).setStyle(ButtonStyle.Link);
  if (icon && X(icon)) b.setEmoji(X(icon));
  return b;
};
const row = (...c) => new ActionRowBuilder().addComponents(...c);

module.exports = { GRAY, V2, EPH, text, box, msg, btn, linkBtn, row };
