// ناقل أحداث بسيط: أي تغيير في الإعدادات/البوتات المستضافة ينبه نظام النسخ الاحتياطي
const { EventEmitter } = require('events');
module.exports = new EventEmitter();
