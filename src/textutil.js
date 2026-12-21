// تطبيع النص العربي/الإنجليزي للمطابقة: يشيل التشكيل والتطويل ويوحّد الألف والياء ويشيل الرموز
const norm = s => String(s || '').normalize('NFKC').toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي')
  .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

module.exports = { norm };
