/*
 * Tests, run with macOS JavaScriptCore (same engine as Safari) from the project root:
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/run-tests.js
 * Covers: slot calculation, validation, chat/calendar texts, and the Apps Script
 * backend (Code.gs) with stubbed Google services (Calendar, Chat webhook, Cache, Lock).
 */
/* global load, print, KIOSK_CONFIG, KIOSK_I18N, KioskLogic, CHAT_TEXT, doPost, doGet */

var console = { log: function () {}, error: function () {}, info: function () {}, warn: function () {} };
load('config.js');
load('i18n.js');
load('logic.js');
load('icons.js');

var passed = 0, failed = 0;
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; } else { failed++; print('FAIL ' + label + '\n  expected ' + e + '\n  actual   ' + a); }
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }

var L = KioskLogic;
var cfg = KIOSK_CONFIG;
var insole = L.findService(cfg, 'insole');
var studio = L.findService(cfg, 'studio');
var m = L.parseHHMM;

/** slot helper: "HH:MM-HH:MM" strings */
function slots(service, persons, now, busy, extra) {
  var opts = {
    blocks: service.openingBlocks,
    busy: (busy || []).map(function (b) { var p = b.split('-'); return { start: m(p[0]), end: m(p[1]) }; }),
    nowMinutes: m(now),
    leadMinutes: cfg.slotLeadMinutes,
    stepMinutes: cfg.slotStepMinutes,
    durationMinutes: L.durationFor(service, persons),
    maxSlots: 8   // the algorithm tests below were written for 8 slots
  };
  for (var k in (extra || {})) opts[k] = extra[k];
  return L.computeFreeSlots(opts).map(function (s) { return s.start + '-' + s.end; });
}

/* =================== durations =================== */
eq([1, 2, 3, 4, 5].map(function (n) { return L.durationFor(insole, n); }), [45, 60, 75, 90, 105], 'insole duration = 45 + 15 x (n-1)');
eq([1, 3, 5].map(function (n) { return L.durationFor(studio, n); }), [30, 30, 30], 'studio duration stays 30');

/* =================== slots: basics, lunch break, end of day =================== */
eq(slots(insole, 1, '08:00'),
  ['09:00-09:45', '09:45-10:30', '10:30-11:15', '11:15-12:00', '13:00-13:45', '13:45-14:30', '14:30-15:15', '15:15-16:00'],
  'before opening: 8 slots, back to back, last morning slot ends exactly at 12:00');
eq(slots(insole, 2, '08:00'),
  ['09:00-10:00', '10:00-11:00', '11:00-12:00', '13:00-14:00', '14:00-15:00', '15:00-16:00', '16:00-17:00', '17:00-18:00'],
  '2 persons (60 min)');
eq(slots(insole, 3, '08:00'),
  ['09:00-10:15', '10:15-11:30', '13:00-14:15', '14:15-15:30', '15:30-16:45', '16:45-18:00'],
  '3 persons (75 min): no 11:30 slot (would cross lunch), last slot ends exactly at 18:00');
eq(slots(insole, 1, '10:50')[0], '11:15-12:00', 'lunch: 10:50 + 15 = 11:05 -> 11:15, ends exactly at 12:00');
eq(slots(insole, 1, '11:00'), ['11:15-12:00', '13:00-13:45', '13:45-14:30', '14:30-15:15', '15:15-16:00', '16:00-16:45', '16:45-17:30'],
  'at 11:00 the 11:15-12:00 slot is still offered');
eq(slots(insole, 1, '11:01'), ['13:00-13:45', '13:45-14:30', '14:30-15:15', '15:15-16:00', '16:00-16:45', '16:45-17:30'],
  'at 11:01 no morning slot (11:30 + 45 would cross lunch)');
eq(slots(insole, 1, '12:30'), ['13:00-13:45', '13:45-14:30', '14:30-15:15', '15:15-16:00', '16:00-16:45', '16:45-17:30'],
  'during lunch: afternoon from 13:00');
eq(slots(insole, 1, '16:20'), ['16:45-17:30'], 'day end: only one more slot');
eq(slots(insole, 2, '16:20'), ['16:45-17:45'], 'day end: 60 min still fits once');
eq(slots(insole, 4, '16:20'), [], 'day end: 90 min no longer fits after 16:45');
eq(slots(insole, 5, '15:00'), ['15:15-17:00'], '5 persons (105 min) late afternoon');
eq(slots(insole, 1, '17:30'), [], 'after the last possible start');
eq(slots(insole, 1, '19:00'), [], 'after closing');

/* =================== slots: lead time and grid =================== */
eq(slots(insole, 1, '09:00')[0], '09:15-10:00', 'lead 15 min: at 09:00 first slot 09:15');
eq(slots(insole, 1, '09:01')[0], '09:30-10:15', '09:01 + 15 = 09:16 -> rounded up to 09:30');
eq(slots(insole, 1, '08:44')[0], '09:00-09:45', 'before opening, block start wins');
eq(slots(studio, 1, '09:10'), ['09:30-10:00', '10:00-10:30', '10:30-11:00', '11:00-11:30', '11:30-12:00', '13:00-13:30', '13:30-14:00', '14:00-14:30'],
  'studio 30 min slots, max 8');

/* =================== slots: existing bookings =================== */
eq(slots(insole, 1, '08:00', ['10:00-10:45']),
  ['09:00-09:45', '10:45-11:30', '13:00-13:45', '13:45-14:30', '14:30-15:15', '15:15-16:00', '16:00-16:45', '16:45-17:30'],
  'booking 10:00-10:45: 09:45 no longer fits, slots continue after the booking');
eq(slots(insole, 1, '12:30', ['13:00-14:00']).slice(0, 3), ['14:00-14:45', '14:45-15:30', '15:30-16:15'],
  'longer booking (60 min) shifts the following slots');
eq(slots(insole, 1, '12:30', ['13:00-13:50']).slice(0, 2), ['14:00-14:45', '14:45-15:30'],
  'booking ending off-grid (13:50): next slot rounded up to 14:00');
eq(slots(insole, 1, '12:30', ['13:45-14:30']).slice(0, 3), ['13:00-13:45', '14:30-15:15', '15:15-16:00'],
  'booking in the middle: gap before and slots after');
eq(slots(insole, 1, '12:30', ['13:30-14:30']).slice(0, 2), ['14:30-15:15', '15:15-16:00'],
  'gap 13:00-13:30 too short for 45 min');
eq(slots(insole, 1, '08:00', ['10:00-11:00', '10:30-11:30']).slice(0, 3), ['09:00-09:45', '13:00-13:45', '13:45-14:30'],
  'overlapping bookings; 11:30 + 45 would cross lunch');
eq(slots(insole, 1, '08:00', ['11:30-13:30']).slice(3, 5), ['13:30-14:15', '14:15-15:00'],
  'booking across lunch break blocks end of morning and start of afternoon');
eq(slots(insole, 1, '08:00', ['00:00-24:00']), [], 'all-day event blocks the whole day');
eq(slots(insole, 1, '08:00', ['07:00-08:30', '19:00-20:00']).length, 8, 'bookings outside opening blocks are ignored');
eq(slots(insole, 1, '08:00', ['10:00-10:00']).length, 8, 'zero-length events are ignored');
eq(slots(insole, 2, '08:00', ['09:00-12:00', '13:00-16:30']), ['16:30-17:30'], '2 persons, only one gap left');
eq(slots(insole, 1, '08:00', [], { maxSlots: 3 }), ['09:00-09:45', '09:45-10:30', '10:30-11:15'], 'maxSlots respected');

/* =================== booking check =================== */
function free(start, persons, now, busy) {
  return L.isIntervalFree({
    blocks: insole.openingBlocks,
    busy: (busy || []).map(function (b) { var p = b.split('-'); return { start: m(p[0]), end: m(p[1]) }; }),
    nowMinutes: m(now),
    durationMinutes: L.durationFor(insole, persons)
  }, m(start));
}
eq(free('11:15', 1, '08:00'), true, 'free: 11:15-12:00');
eq(free('11:30', 1, '08:00'), false, 'not free: crosses lunch');
eq(free('17:15', 1, '08:00'), true, 'free: 17:15-18:00');
eq(free('17:30', 1, '08:00'), false, 'not free: crosses day end');
eq(free('10:00', 1, '08:00', ['10:30-11:00']), false, 'not free: overlaps booking');
eq(free('10:00', 1, '08:00', ['10:45-11:00']), true, 'free: booking starts exactly at slot end');
eq(free('09:00', 1, '09:30'), false, 'not free: in the past');
eq(free('08:30', 1, '08:00'), false, 'not free: before opening');

/* =================== names =================== */
function v(name) { return L.validateName(name, 30); }
eq(v('  Müller  '), { ok: true, value: 'Müller' }, 'trim');
eq(v('山田').ok && v('やまだ').ok && v('ヤマダ・ハナコ').ok && v('ｻﾄｳ').ok && v('Yamada').ok && v('김').ok, true, 'kanji / kana / romaji / hangul');
eq(v("O'Brien-Smith").ok, true, 'apostrophe + hyphen');
eq(v('van  der　Berg').value, 'van der Berg', 'collapse whitespace incl. full-width space');
eq(v('Müller').value, 'Müller', 'NFC normalization');
eq(v('   ').error, 'empty', 'only spaces');
eq(v('A'.repeat(31)).error, 'too_long', '31 chars too long');
eq(v('𠮷'.repeat(30)).ok, true, '30 astral kanji counted as 30');
eq([v('<users/all>').error, v('*x*').error, v('Test1').error, v('😀').error, v('-Smith').error],
  ['invalid_chars', 'invalid_chars', 'invalid_chars', 'invalid_chars', 'invalid_chars'], 'mentions, formatting, digits, emoji blocked');

/* =================== texts =================== */
var T = cfg.chatTextPreview;
var footcare = L.findService(cfg, 'footcare');
eq(L.buildChatMessage({ lang: 'ja', type: 'now', name: '山田', persons: 2 }, insole, T),
  '*🔔 お客様がいらっしゃいました｜👟 ZEPHI インソール*\n山田様（2名）', 'ja now: bold headline, no extra line');
eq(L.buildChatMessage({ lang: 'de', type: 'now', name: 'Müller', persons: 1 }, studio, T),
  '*🔔 お客様がいらっしゃいました｜📸 フォトスタジオ*\nMüller様（1名）\n🇩🇪 ドイツ語の同行が必要です', 'de now studio: escort');
eq(L.buildChatMessage({ lang: 'en', type: 'later', name: 'Smith', persons: 3, start: '14:00', end: '15:15' }, insole, T),
  '*🕒 ご予約が入りました｜👟 ZEPHI インソール｜本日 14:00–15:15*\nSmith様（3名）\n🇬🇧 英語の同行が必要です', 'en later: range + escort');
eq(L.buildChatMessage({ lang: 'ko', type: 'now', name: '김', persons: 1 }, footcare, T),
  '*🔔 お客様がいらっしゃいました｜🦶 ZEPHI フットケア*\n김様（1名）\n🇰🇷 韓国語のお客様（対応可能）', 'ko foot care: info line, no escort');
var noEscort = clone(insole); noEscort.escortLanguages = [];
eq(L.buildChatMessage({ lang: 'en', type: 'now', name: 'Smith', persons: 1 }, noEscort, T).split('\n')[2], '🇬🇧 英語のお客様',
  'escortLanguages decides: en without escort -> info line');
eq(L.buildEventTitle({ lang: 'de', type: 'later', name: 'Müller', persons: 2 }, insole, T), '👟 ZEPHI インソール｜Müller様（2名）DE', 'event title shows the service');
eq(L.buildEventTitle({ lang: 'ja', type: 'later', name: '山田', persons: 1 }, footcare, T), '🦶 ZEPHI フットケア｜山田様（1名）JA', 'foot care event title');
eq(L.buildEventTitle({ lang: 'ja', type: 'now', mode: 'now', name: '山田', persons: 1 }, insole, T), '【当日】👟 ZEPHI インソール｜山田様（1名）JA', 'same-day "now" event is tagged');
eq(L.buildEventTitle({ lang: 'ja', type: 'now', mode: 'wait', name: '山田', persons: 1 }, insole, T), '【待合室】👟 ZEPHI インソール｜山田様（1名）JA', 'waiting-area event is tagged');
eq(L.buildChatMessage({ lang: 'de', type: 'now', mode: 'now', name: 'Müller', persons: 1, start: '10:07', end: '10:52' }, insole, T),
  '*🔔 お客様がいらっしゃいました｜👟 ZEPHI インソール*\nMüller様（1名）\n🇩🇪 ドイツ語の同行が必要です\n🗓 10:07–10:52 でカレンダーに登録しました', 'ZEPHI now message with calendar line');
eq(L.buildChatMessage({ lang: 'ja', type: 'now', mode: 'wait', name: '山田', persons: 1, start: '10:45', end: '11:45' }, footcare, T),
  '*⏳ 待合室でお待ちいただいています｜🦶 ZEPHI フットケア*\n山田様（1名）\n→ 2階の待合室にご案内しました。次の枠 10:45–11:45 をカレンダーに登録済みです。', 'waiting-area message');

/* =================== "now" decision (ZEPHI) =================== */
function decide(service, persons, now, busy) {
  var d = L.decideNow({
    blocks: service.openingBlocks,
    busy: (busy || []).map(function (b) { var p = b.split('-'); return { start: m(p[0]), end: m(p[1]) }; }),
    nowMinutes: m(now),
    durationMinutes: L.durationFor(service, persons)
  });
  return d.mode === 'full' ? 'full' : d.mode + ' ' + L.formatHHMM(d.start) + '-' + L.formatHHMM(d.end);
}
eq(decide(insole, 1, '10:07'), 'now 10:07-10:52', 'room free, 45 min fit -> now');
eq(decide(insole, 1, '10:07', ['10:30-11:15']), 'full', 'room free, but next booking in 23 min (< 45) -> book another time');
eq(decide(insole, 1, '10:07', ['10:52-11:30']), 'now 10:07-10:52', 'next booking exactly after 45 min -> now');
eq(decide(insole, 1, '10:07', ['09:45-10:30']), 'wait 10:30-11:15', 'someone is being served, next slot free -> waiting area');
eq(decide(insole, 1, '10:07', ['09:45-10:30', '10:30-11:15']), 'full', 'someone is being served and the next slot is booked -> book another time');
eq(decide(insole, 1, '10:07', ['09:45-10:30', '11:00-11:30']), 'full', 'after the current appointment less than 45 min until the next -> book another time');
eq(decide(footcare, 1, '10:07', ['09:45-10:30']), 'wait 10:30-11:30', 'foot care: same rules with 60 min');
eq(decide(footcare, 1, '10:07', ['09:45-10:30', '11:15-12:00']), 'full', 'foot care: 45 min gap is too short for 60 min');
eq(decide(footcare, 1, '10:07', ['10:45-11:00']), 'full', 'foot care: room free but only 38 min -> book another time');
eq(decide(insole, 2, '10:07', ['10:52-11:30']), 'full', '2 persons need 60 min');
eq(decide(insole, 1, '11:30'), 'full', 'would run into the lunch break -> book another time');
eq(decide(insole, 1, '11:40', ['11:00-11:45']), 'full', 'appointment ends 11:45, next slot would cross lunch -> book another time');
eq(decide(insole, 1, '12:30'), 'full', 'during lunch break -> book another time');
eq(decide(insole, 1, '08:30'), 'full', 'before opening -> book another time');
eq(decide(insole, 1, '17:20'), 'full', 'too late for 45 min before 18:00');
eq(decide(insole, 1, '10:07', ['10:00-10:07']), 'now 10:07-10:52', 'appointment ended exactly now -> room is free');
eq(decide(insole, 1, '10:07', ['00:00-24:00']), 'full', 'closed all day');
eq(L.buildEventDescription({ lang: 'ko' }, insole, T), '言語: 韓国語（KO）\n同行: 不要', 'event description ko');
eq(L.buildEventDescription({ lang: 'de' }, insole, T), '言語: ドイツ語（DE）\n同行: 必要', 'event description de');

/* =================== mentions =================== */
eq([L.mentionTag('users/all'), L.mentionTag(' users/123456 '), L.mentionTag('Alice'), L.mentionTag('users/12a'), L.mentionTag(null)],
  ['<users/all>', '<users/123456>', '', '', ''], 'mentionTag accepts only users/all and users/<digits>');
eq(L.withMentions('body', ['<users/all>', '', '<users/1>', '<users/all>']), '<users/all> <users/1>\nbody', 'withMentions: first line, no duplicates');
eq(L.withMentions('body', ['', null]), 'body', 'withMentions: nothing to mention');

/* =================== menu config =================== */
eq(L.activeCompanies(cfg).map(function (c) { return c.id; }), ['yoko', 'wys'], 'companies: Yoko first, then WYS Relation');
eq(L.activeDepartments(L.findCompany(cfg, 'yoko')).map(function (d) { return d.id; }), ['rd', 'media', 'distribution', 'ec', 'other'], 'Yoko departments');
eq(L.activeDepartments(L.findCompany(cfg, 'wys')).map(function (d) { return d.id; }), ['management', 'casting', 'other'], 'WYS departments');
eq(L.activeServices(cfg).filter(function (s) { return s.group === 'zephi'; }).map(function (s) { return s.id; }), ['insole', 'footcare'], 'ZEPHI group: insoles + foot care');
eq([insole.calendarProperty, footcare.calendarProperty, studio.calendarProperty], ['CAL_ID_INSOLE', 'CAL_ID_INSOLE', 'CAL_ID_STUDIO'], 'insoles and foot care share one calendar');
eq([1, 2, 3].map(function (n) { return L.durationFor(footcare, n); }), [60, 120, 180], 'foot care: 1 hour per person');
eq(slots(footcare, 1, '08:00').slice(0, 4), ['09:00-10:00', '10:00-11:00', '11:00-12:00', '13:00-14:00'], 'foot care slots (60 min)');
cfg.companies.concat([cfg.serviceGroups[0]]).forEach(function (c) {
  if (typeof c.name === 'object') eq(L.LANGS.every(function (l) { return !!c.name[l]; }), true, 'names complete: ' + c.id);
});
cfg.companies.forEach(function (c) {
  c.departments.forEach(function (d) { eq(L.LANGS.every(function (l) { return !!d.name[l]; }), true, 'department names complete: ' + c.id + '/' + d.id); });
});

/* =================== translations complete =================== */
var keys = Object.keys(KIOSK_I18N.ja).sort();
['en', 'ko', 'de'].forEach(function (lang) { eq(Object.keys(KIOSK_I18N[lang]).sort(), keys, 'i18n keys complete: ' + lang); });
eq(KIOSK_I18N.de.errTaken, 'Dieser Termin wurde gerade vergeben. Bitte wählen Sie eine andere Uhrzeit.', 'de taken text');
eq(KIOSK_I18N.de.confirmVisit(3), 'Bitte kommen Sie in den 3. Stock (3F). Wir haben die zuständige Person informiert.', 'de: 3rd floor');
eq([KIOSK_I18N.ja.confirmVisit(3).indexOf('3階') === 0, KIOSK_I18N.en.confirmVisit(3).indexOf('3rd floor (3F)') !== -1, KIOSK_I18N.ko.confirmVisit(3).indexOf('3층') === 0],
  [true, true, true], 'floor text in ja / en / ko');
eq([KIOSK_I18N.de.welcome, KIOSK_I18N.de.servicesTitle], ['Willkommen', 'Bitte wählen Sie Ihren gewünschten Service'], 'menu heading (de)');
eq([KIOSK_I18N.ko.deliveryGreeting, KIOSK_I18N.ja.deliveryGreeting, KIOSK_I18N.en.deliveryGreeting, KIOSK_I18N.de.deliveryGreeting],
  ['수고하셨습니다!', 'お疲れ様です！', 'Thank you for your hard work!', 'Vielen Dank für Ihre Mühe!'], 'delivery greeting in the chosen language');
eq(/kommt jemand|Someone will|잠시만|少々お待ち/.test([KIOSK_I18N.de.confirmDelivery, KIOSK_I18N.en.confirmDelivery, KIOSK_I18N.ko.confirmDelivery, KIOSK_I18N.ja.confirmDelivery].join(' ')), false,
  'delivery: nobody comes down (no "please wait" text)');
eq(cfg.submitLockSeconds, 10, 'lock between requests: 10 s');
cfg.services.forEach(function (s) {
  eq(L.LANGS.every(function (l) { return typeof s.name[l] === 'string' && s.name[l].length > 0; }), true, 'service names complete: ' + s.id);
});

/* =================== German only when available (weekdays not 12:30–17:00) =================== */
function at(dayOfMonth, hhmm) { var p = hhmm.split(':'); return new Date(2026, 10, dayOfMonth, +p[0], +p[1]); } // Nov 2026: 23 = Monday
eq(['12:29', '12:30', '14:00', '16:59', '17:00'].map(function (t) { return L.isLanguageAvailable(cfg, 'de', at(23, t)); }),
  [true, false, false, false, true], 'German: Monday unavailable 12:30–16:59');
eq([24, 25, 26, 27].map(function (d) { return L.isLanguageAvailable(cfg, 'de', at(d, '13:00')); }), [false, false, false, false], 'German: Tue–Fri 13:00 unavailable');
eq([28, 29].map(function (d) { return L.isLanguageAvailable(cfg, 'de', at(d, '13:00')); }), [true, true], 'German: Saturday / Sunday available');
eq(['ja', 'en', 'ko'].map(function (l) { return L.isLanguageAvailable(cfg, l, at(23, '13:00')); }), [true, true, true], 'other languages always available');
eq(L.isLanguageAvailable({}, 'de', at(23, '13:00')), true, 'no rules -> available');
eq(typeof cfg.languageAvailability.de.note === 'string' && cfg.languageAvailability.de.note.length > 0, true, 'German note text configured');

/* =================== icons and logos =================== */
cfg.services.forEach(function (sv) { eq(!!KIOSK_ICONS[sv.icon], true, 'SVG icon exists for service ' + sv.id); });
eq(!!KIOSK_ICONS[cfg.delivery.icon], true, 'SVG icon exists for delivery');
eq(['ja', 'en', 'ko', 'de'].every(function (l) { return KIOSK_FLAGS[l].indexOf('<svg') === 0; }), true, 'round SVG flags for all languages');
eq(/[\u{1F300}-\u{1FAFF}]/u.test(JSON.stringify([cfg.services, cfg.serviceGroups, cfg.delivery.icon])), false, 'no emoji icons in the UI config');
eq(L.buildChatMessage({ lang: 'ja', type: 'now', name: 'A', persons: 1 }, { id: 'x', name: { ja: 'テスト' }, escortLanguages: [] }, { now: '{service}', escortNote: {}, infoNote: {} }),
  'テスト', 'chat fallback label uses the Japanese name (no icon key)');

/* =================== week: days and dates =================== */
eq([L.addDays('2026-11-30', 1), L.addDays('2026-12-31', 1), L.addDays('2028-02-28', 1), L.daysBetween('2026-11-30', '2026-12-06')],
  ['2026-12-01', '2027-01-01', '2028-02-29', 6], 'date maths (month / year end, leap year)');
eq([L.weekdayOf('2026-11-30'), L.weekdayOf('2026-12-05'), L.weekdayOf('2026-12-06')], [1, 6, 0], 'weekday of a date');
eq([L.isValidYmd('2026-12-01'), L.isValidYmd('2026-02-30'), L.isValidYmd('2026-1-5'), L.isValidYmd(20261201)], [true, false, false, false], 'date validation');
eq([L.chatDateLabel('2026-11-30', '2026-11-30', T), L.chatDateLabel('2026-12-02', '2026-11-30', T), L.chatDateLabel(undefined, '2026-11-30', T)],
  ['本日', '12/2（水）', '本日'], 'chat date label');
var wk = L.computeWeek({ service: insole, persons: 1, today: '2026-11-30', days: 7, nowMinutes: m('16:20'),
  busyByDate: { '2026-12-01': [{ start: m('09:00'), end: m('12:00') }] }, closedDates: { '2026-12-03': true },
  leadMinutes: 15, stepMinutes: 15, maxSlots: 16 });
eq(wk.map(function (d) { return d.date + ' ' + (d.closed ? 'closed' : d.slots.length); }),
  ['2026-11-30 1', '2026-12-01 6', '2026-12-02 10', '2026-12-03 closed', '2026-12-04 10', '2026-12-05 closed', '2026-12-06 closed'],
  'week: today with lead time, booked morning, holiday, weekend closed');
eq(wk[2].slots.map(function (x) { return x.start; }), ['09:00', '09:45', '10:30', '11:15', '13:00', '13:45', '14:30', '15:15', '16:00', '16:45'],
  'future day: whole day from opening, all slots (max 16)');
eq(L.dayOptions({ service: insole, persons: 1, date: '2026-12-05', dayIndex: 5, nowMinutes: 600, busy: [] }).blocks, [], 'Saturday: no opening blocks');
eq(L.validateRequest({ lang: 'ja', service: 'insole', type: 'later', name: 'A', persons: 1, start: '10:00', date: '2026-13-01' }, cfg).error, 'bad_date', 'invalid date rejected');

/* =================== backend (Code.gs) with stubs =================== */
var TOKYO_OFFSET = 9 * 3600 * 1000;
function tokyo(hhmm) { // 16 Nov 2026 in Tokyo
  var p = hhmm.split(':');
  return new Date(Date.UTC(2026, 10, 16, parseInt(p[0], 10), parseInt(p[1], 10)) - TOKYO_OFFSET);
}
function pad(n) { return (n < 10 ? '0' : '') + n; }

var props = {};
var cacheStore = {};
var fetchCalls = [];
var webhookStatus = 200;
var calendars = {};
var currentTime = tokyo('08:00');

function makeCalendar() {
  return {
    events: [],
    getEvents: function (start, end) {
      return this.events.filter(function (ev) { return ev.s < end && ev.e > start; });
    },
    createEvent: function (title, s, e, opts) {
      var ev = makeEvent(s, e, false);
      ev.title = title; ev.description = opts.description;
      this.events.push(ev);
      return ev;
    }
  };
}
function makeEvent(s, e, allDay) {
  return { s: s, e: e, isAllDayEvent: function () { return allDay; },
           getStartTime: function () { return this.s; }, getEndTime: function () { return this.e; } };
}
function resetBackend() {
  props = { WEBHOOK_URL: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t',
            CAL_ID_INSOLE: 'cal-insole', CAL_ID_STUDIO: 'cal-studio' };
  calendars = { 'cal-insole': makeCalendar(), 'cal-studio': makeCalendar() };
  cacheStore = {}; fetchCalls = []; webhookStatus = 200; currentTime = tokyo('08:00');
}
resetBackend();

var PropertiesService = { getScriptProperties: function () { return { getProperty: function (k) { return props.hasOwnProperty(k) ? props[k] : null; } }; } };
var CacheService = { getScriptCache: function () { return {
  get: function (k) { return cacheStore.hasOwnProperty(k) ? cacheStore[k] : null; },
  put: function (k, val) { cacheStore[k] = val; }
}; } };
var LockService = { getScriptLock: function () { return { tryLock: function () { return true; }, releaseLock: function () {} }; } };
var CalendarApp = { getCalendarById: function (id) { return calendars[id] || null; } };
var UrlFetchApp = { fetch: function (url, opts) {
  fetchCalls.push({ url: url, text: JSON.parse(opts.payload).text });
  return { getResponseCode: function () { return webhookStatus; } };
} };
var ContentService = {
  MimeType: { JSON: 'json', JAVASCRIPT: 'javascript' },
  createTextOutput: function (s) { return { content: s, mime: 'text', setMimeType: function (mt) { this.mime = mt; return this; }, getContent: function () { return this.content; } }; }
};
var Utilities = {
  DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
  computeDigest: function (alg, text) { // deterministic fake digest (signed bytes like Apps Script)
    var out = [], h = 7;
    for (var i = 0; i < 32; i++) {
      for (var j = 0; j < text.length; j++) h = (h * 31 + text.charCodeAt(j) + i) | 0;
      out.push((h & 255) - 128);
    }
    return out;
  },
  formatDate: function (date, tz, fmt) { // Asia/Tokyo only (UTC+9, no DST)
    var d = new Date(date.getTime() + TOKYO_OFFSET);
    if (fmt === 'yyyy-MM-dd') return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    if (fmt === 'H') return String(d.getUTCHours());
    if (fmt === 'm') return String(d.getUTCMinutes());
    throw new Error('unsupported format ' + fmt);
  },
  parseDate: function (str, tz, fmt) {
    var p = str.split(/[- :]/).map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4]) - TOKYO_OFFSET);
  }
};
load('apps-script/Code.gs');
nowDate_ = function () { return currentTime; }; // eslint-disable-line no-global-assign

function get(params) { return JSON.parse(doGet({ parameter: params }).getContent()); }
function post(obj) {
  var body = typeof obj === 'string' ? obj : JSON.stringify(obj);
  return JSON.parse(doPost({ postData: { contents: body } }).getContent());
}
function addBusy(calId, from, to) { calendars[calId].events.push(makeEvent(tokyo(from), tokyo(to), false)); }
function slotList(res) { return res.slots.map(function (s) { return s.start + '-' + s.end; }); }

eq(CHAT_TEXT, cfg.chatTextPreview, 'Code.gs CHAT_TEXT equals config.js chatTextPreview');
eq(doGet({ parameter: {} }).getContent(), 'OK', 'doGet health check');

// --- slots endpoint
addBusy('cal-insole', '10:00', '10:45');
var res = get({ action: 'slots', service: 'insole', persons: '1' });
eq(res.ok && res.date === '2026-11-16' && res.duration === 45, true, 'slots: ok, date in Tokyo, duration');
eq(slotList(res), ['09:00-09:45', '10:45-11:30', '13:00-13:45', '13:45-14:30', '14:30-15:15', '15:15-16:00', '16:00-16:45', '16:45-17:30'],
  'slots endpoint respects calendar events');
eq(get({ action: 'slots', service: 'insole', persons: '3' }).duration, 75, 'slots: duration for 3 persons');
eq(slotList(get({ action: 'slots', service: 'studio', persons: '1' }))[0], '09:00-09:30', 'studio uses its own calendar');
eq(get({ action: 'slots', service: 'spa', persons: '1' }).reason, 'invalid', 'slots: unknown service');
eq(get({ action: 'slots', service: 'insole', persons: '6' }).reason, 'invalid', 'slots: too many persons');
var jsonpOut = doGet({ parameter: { action: 'slots', service: 'insole', persons: '1', callback: 'cb_1' } });
eq([jsonpOut.getContent().indexOf('cb_1({"ok":true'), jsonpOut.mime], [0, 'javascript'], 'slots via JSONP');
eq(doGet({ parameter: { action: 'slots', callback: 'alert(1)//' } }).getContent(), 'invalid callback', 'JSONP callback validated');

calendars['cal-insole'].events.push(makeEvent(tokyo('00:00'), tokyo('23:59'), true));
eq(get({ action: 'slots', service: 'insole', persons: '1' }).slots, [], 'all-day event (e.g. closed) -> no slots');
calendars['cal-insole'].events.pop();
var longEvent = makeEvent(new Date(tokyo('00:00').getTime() - 3600000), tokyo('09:30'), false);
calendars['cal-insole'].events.push(longEvent);
eq(slotList(get({ action: 'slots', service: 'insole', persons: '1' }))[0], '10:45-11:30', 'event starting yesterday (until 09:30) blocks the morning start');
calendars['cal-insole'].events.pop();

currentTime = tokyo('16:20');
eq(slotList(get({ action: 'slots', service: 'insole', persons: '1' })), ['16:45-17:30'], 'slots use current Tokyo time + lead');
currentTime = tokyo('08:00');

delete props.CAL_ID_STUDIO;
eq(get({ action: 'slots', service: 'studio', persons: '1' }).reason, 'server', 'missing calendar property -> server error');
props.CAL_ID_STUDIO = 'cal-studio';

// --- booking ("later")
resetBackend();
res = post({ requestId: 'req-00000001', lang: 'de', service: 'insole', type: 'later', name: ' Müller ', persons: 2, start: '13:00' });
eq(res, { ok: true, date: '2026-11-16', start: '13:00', end: '14:00', notified: true }, 'booking ok');
var ev = calendars['cal-insole'].events[0];
eq([ev.title, ev.description, ev.s.getTime() === tokyo('13:00').getTime(), ev.e.getTime() === tokyo('14:00').getTime()],
  ['👟 ZEPHI インソール｜Müller様（2名）DE', '言語: ドイツ語（DE）\n同行: 必要', true, true], 'calendar event title, description, times');
eq(fetchCalls[0].text, '<users/all>\n*🕒 ご予約が入りました｜👟 ZEPHI インソール｜本日 13:00–14:00*\nMüller様（2名）\n🇩🇪 ドイツ語の同行が必要です', 'booking chat message (@all first)');
eq(calendars['cal-studio'].events.length, 0, 'other room untouched');

eq(slotList(get({ action: 'slots', service: 'insole', persons: '1' })).slice(4, 6), ['14:00-14:45', '14:45-15:30'],
  'after booking, following slots shift');

res = post({ lang: 'en', service: 'insole', type: 'later', name: 'Smith', persons: 1, start: '13:30' });
eq(res, { ok: false, reason: 'taken' }, 'overlapping booking -> taken');
eq([calendars['cal-insole'].events.length, fetchCalls.length], [1, 1], 'taken: no event, no webhook');
eq(post({ lang: 'en', service: 'insole', type: 'later', name: 'Smith', persons: 1, start: '11:30' }).reason, 'taken', 'crossing lunch -> taken');
eq(post({ lang: 'en', service: 'insole', type: 'later', name: 'Smith', persons: 2, start: '17:15' }).reason, 'taken', 'crossing day end -> taken');
currentTime = tokyo('10:00');
eq(post({ lang: 'en', service: 'insole', type: 'later', name: 'Smith', persons: 1, start: '09:30' }).reason, 'taken', 'past slot -> taken');
currentTime = tokyo('08:00');
eq(post({ lang: 'en', service: 'studio', type: 'later', name: 'Smith', persons: 1, start: '13:30' }).ok, true, 'same time in the other room is free');

// deleting the event frees the slot
calendars['cal-insole'].events = [];
eq(slotList(get({ action: 'slots', service: 'insole', persons: '1' }))[4], '13:00-13:45', 'deleted event frees the slot');
eq(post({ lang: 'ko', service: 'insole', type: 'later', name: '김', persons: 1, start: '13:00' }).ok, true, 'slot bookable again');
eq(calendars['cal-insole'].events[0].description, '言語: 韓国語（KO）\n同行: 不要', 'ko event: no escort');

// --- "now": ZEPHI checks the calendar, photo studio does not
resetBackend();
currentTime = tokyo('10:07');
eq(post({ lang: 'ko', service: 'insole', type: 'now', name: '김', persons: 1 }), { ok: true, mode: 'now', start: '10:07', end: '10:52', notified: true }, 'ZEPHI now: room free -> served now');
eq(fetchCalls[0].text, '<users/all>\n*🔔 お客様がいらっしゃいました｜👟 ZEPHI インソール*\n김様（1名）\n🇰🇷 韓国語のお客様（対応可能）\n🗓 10:07–10:52 でカレンダーに登録しました', 'now ko message');
eq([calendars['cal-insole'].events.length, calendars['cal-insole'].events[0].title], [1, '【当日】👟 ZEPHI インソール｜김様（1名）KO'], 'now: entered in the calendar so the next request knows');
currentTime = tokyo('10:20');
eq(post({ lang: 'ja', service: 'footcare', type: 'now', name: '山田', persons: 1 }), { ok: true, mode: 'wait', start: '10:52', end: '11:52', notified: true }, 'someone is being served -> waiting area, next slot');
eq(fetchCalls[1].text.split('\n')[1], '*⏳ 待合室でお待ちいただいています｜🦶 ZEPHI フットケア*', 'waiting-area chat headline');
eq(calendars['cal-insole'].events[1].title, '【待合室】🦶 ZEPHI フットケア｜山田様（1名）JA', 'waiting-area calendar entry');
eq(post({ lang: 'ja', service: 'insole', type: 'now', name: '佐藤', persons: 1 }), { ok: false, reason: 'full' }, 'served now and next slot booked -> full (book another time)');
eq([calendars['cal-insole'].events.length, fetchCalls.length], [2, 2], 'full: no event, no chat message');
eq(slotList(get({ action: 'slots', service: 'insole', persons: '1' }))[0], '13:00-13:45', 'slots skip the now / waiting entries');
currentTime = tokyo('08:00');
addBusy('cal-studio', '00:00', '23:59');
eq(post({ lang: 'ja', service: 'studio', type: 'now', name: '山田', persons: 3 }).ok, true, 'now ignores slots (team decides)');
eq(fetchCalls[fetchCalls.length - 1].text, '<users/all>\n*🔔 お客様がいらっしゃいました｜📸 フォトスタジオ*\n山田様（3名）', 'photo studio now: chat only, as before');
eq(calendars['cal-studio'].events.length, 1, 'photo studio now: no new calendar entry (only the all-day test event)');

// --- validation: nothing is sent or booked
resetBackend();
[
  ['not json', 'bad json'],
  [[1, 2], 'array'],
  [{ lang: 'de', service: 'spa', type: 'now', name: 'X', persons: 1 }, 'unknown service'],
  [{ lang: 'de', type: 'now', name: 'X', persons: 1 }, 'missing service'],
  [{ lang: 'fr', service: 'insole', type: 'now', name: 'X', persons: 1 }, 'unknown language'],
  [{ lang: 'de', service: 'insole', type: 'soon', name: 'X', persons: 1 }, 'unknown type'],
  [{ lang: 'de', service: 'insole', type: 'now', name: '', persons: 1 }, 'empty name'],
  [{ lang: 'de', service: 'insole', type: 'now', name: '<users/all>', persons: 1 }, 'mention'],
  [{ lang: 'de', service: 'insole', type: 'now', name: 'X', persons: 6 }, 'too many persons'],
  [{ lang: 'de', service: 'insole', type: 'now', name: 'X', persons: '2' }, 'persons as string'],
  [{ lang: 'de', service: 'insole', type: 'later', name: 'X', persons: 1 }, 'later without start'],
  [{ lang: 'de', service: 'insole', type: 'later', name: 'X', persons: 1, start: '9:00' }, 'bad time'],
  [{ requestId: 'x', lang: 'de', service: 'insole', type: 'now', name: 'X', persons: 1 }, 'bad requestId']
].forEach(function (c) { eq(post(c[0]).reason, 'invalid', 'rejected: ' + c[1]); });
eq(doPost({}).getContent().indexOf('"reason":"invalid"') !== -1, true, 'rejected: missing body');
studio.active = false;
eq(post({ lang: 'de', service: 'studio', type: 'now', name: 'X', persons: 1 }).reason, 'invalid', 'rejected: inactive service');
eq(get({ action: 'slots', service: 'studio', persons: '1' }).reason, 'invalid', 'slots: inactive service');
studio.active = true;
insole.types = ['later'];
eq(post({ lang: 'de', service: 'insole', type: 'now', name: 'X', persons: 1 }).reason, 'invalid', 'rejected: type not allowed for service');
insole.types = ['now', 'later'];
eq(post({ lang: 'de', service: 'footcare', type: 'now', name: 'X', persons: 4 }).reason, 'invalid', 'rejected: foot care max 3 persons');
eq([fetchCalls.length, calendars['cal-insole'].events.length], [0, 0], 'no webhook call and no event for invalid requests');

// --- duplicates and idempotency
resetBackend();
eq(post({ lang: 'de', service: 'studio', type: 'now', name: 'Müller', persons: 1 }).ok, true, 'first request');
eq(post({ lang: 'de', service: 'studio', type: 'later', name: 'müller', persons: 1, start: '13:00' }), { ok: true, duplicate: true },
  'same name + service within 30 s ignored (case-insensitive, any type)');
eq([fetchCalls.length, calendars['cal-studio'].events.length], [1, 0], 'duplicate: no webhook, no event');
eq(post({ lang: 'de', service: 'insole', type: 'later', name: 'Müller', persons: 1, start: '13:00' }).ok, true, 'same name, other service is fine');
cacheStore = {}; // window expired
eq(post({ lang: 'de', service: 'studio', type: 'now', name: 'Müller', persons: 1 }), { ok: true }, 'after the window: sent again');

resetBackend();
var payload = { requestId: 'abcdef12-3456', lang: 'en', service: 'insole', type: 'later', name: 'Brown', persons: 1, start: '09:00' };
var first = post(payload);
cacheStore = Object.keys(cacheStore).reduce(function (o, k) { if (k.indexOf('dup_') !== 0) o[k] = cacheStore[k]; return o; }, {});
eq(post(payload), first, 'retry with same requestId returns the first answer');
var viaJsonp = doGet({ parameter: { action: 'book', data: JSON.stringify(payload), callback: 'cb' } }).getContent();
eq(viaJsonp, 'cb(' + JSON.stringify(first) + ');', 'JSONP booking fallback with same requestId returns the first answer');
eq([calendars['cal-insole'].events.length, fetchCalls.length], [1, 1], 'retries do not book or notify twice');

// --- webhooks
resetBackend();
props.WEBHOOK_URL_STUDIO = 'https://chat.googleapis.com/v1/spaces/STUDIO/messages?key=k&token=t'; // old setting is ignored
post({ lang: 'ja', service: 'studio', type: 'now', name: 'A', persons: 1 });
post({ kind: 'visit', lang: 'ja', host: 'wys', department: 'casting', name: 'A' });
post({ kind: 'delivery', lang: 'ja', carrier: 'dhl' });
eq(fetchCalls.map(function (c) { return c.url.indexOf('/AAA/') !== -1; }), [true, true, true], 'everything goes to the one WEBHOOK_URL space');

resetBackend();
delete props.WEBHOOK_URL;
eq(post({ lang: 'ja', service: 'studio', type: 'now', name: 'A', persons: 1 }).reason, 'notify_failed', 'now without webhook -> notify_failed');
eq(post({ lang: 'ja', service: 'insole', type: 'later', name: 'B', persons: 1, start: '09:00' }), { ok: true, date: '2026-11-16', start: '09:00', end: '09:45', notified: false },
  'later: booking stays even if the chat message fails');
props.WEBHOOK_URL = 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t';
webhookStatus = 500;
eq(post({ lang: 'ja', service: 'studio', type: 'now', name: 'C', persons: 1 }).reason, 'notify_failed', 'webhook HTTP 500 -> notify_failed');
webhookStatus = 200;
eq(post({ lang: 'ja', service: 'studio', type: 'now', name: 'C', persons: 1 }).ok, true, 'failed send is not marked as duplicate');

// --- rate limit
resetBackend();
var limited = 0;
for (var i = 0; i < 35; i++) {
  var nm = 'Rate' + 'abcdefg'.charAt(i % 7) + 'abcde'.charAt(Math.floor(i / 7));
  if (post({ lang: 'ja', service: 'studio', type: 'now', name: nm, persons: 1 }).reason === 'rate_limited') limited++;
}
eq(limited, 5, 'rate limit: 30 per window');

/* =================== ZEPHI: insoles + foot care share one calendar =================== */
resetBackend();
res = post({ lang: 'ja', service: 'footcare', type: 'later', name: '山田', persons: 1, start: '13:00' });
eq(res, { ok: true, date: '2026-11-16', start: '13:00', end: '14:00', notified: true }, 'foot care booking: 1 hour');
eq([calendars['cal-insole'].events.length, calendars['cal-studio'].events.length], [1, 0], 'foot care lands in the insole calendar');
eq(calendars['cal-insole'].events[0].title, '🦶 ZEPHI フットケア｜山田様（1名）JA', 'foot care event title');
eq(fetchCalls[0].text.split('\n')[1], '*🕒 ご予約が入りました｜🦶 ZEPHI フットケア｜本日 13:00–14:00*', 'foot care chat headline');
eq(slotList(get({ action: 'slots', service: 'insole', persons: '1' })).slice(4, 6), ['14:00-14:45', '14:45-15:30'], 'insole slots skip the foot care appointment');
eq(post({ lang: 'ja', service: 'insole', type: 'later', name: '佐藤', persons: 1, start: '13:15' }).reason, 'taken', 'insole cannot overlap foot care');
eq(post({ lang: 'ja', service: 'insole', type: 'later', name: '佐藤', persons: 1, start: '14:00' }).ok, true, 'insole right after foot care');
eq(slotList(get({ action: 'slots', service: 'footcare', persons: '1' })).slice(3, 5), ['14:45-15:45', '15:45-16:45'], 'foot care slots skip the insole appointment');
eq(post({ lang: 'ja', service: 'footcare', type: 'later', name: '鈴木', persons: 2, start: '15:00' }), { ok: true, date: '2026-11-16', start: '15:00', end: '17:00', notified: true }, 'foot care 2 persons = 2 hours');

/* =================== mentions in the chat =================== */
resetBackend();
props.MENTION_ZEPHI = 'users/111';
props.MENTION_STUDIO = 'not-a-user';
currentTime = tokyo('10:00');
post({ lang: 'ja', service: 'insole', type: 'now', name: 'A', persons: 1 });
post({ lang: 'ja', service: 'footcare', type: 'now', name: 'B', persons: 1 });
post({ lang: 'ja', service: 'studio', type: 'now', name: 'C', persons: 1 });
eq(fetchCalls.map(function (c) { return c.text.split('\n')[0]; }), ['<users/all> <users/111>', '<users/all> <users/111>', '<users/all>'],
  '@all always, person in charge if MENTION_... is a valid users/<id>');
CHAT_TEXT.everyone = '';
post({ lang: 'ja', service: 'studio', type: 'now', name: 'D', persons: 1 });
eq(fetchCalls[3].text.indexOf('*🔔') === 0, true, '@all can be switched off (CHAT_TEXT.everyone = "")');
CHAT_TEXT.everyone = '<users/all>';
currentTime = tokyo('08:00');

/* =================== visitors (Yoko / WYS Relation) =================== */
function vr(d) { return L.validateRequest(d, cfg); }
eq(vr({ kind: 'visit', lang: 'en', host: 'yoko', department: 'rd', name: ' John  Smith ' }).value,
  { kind: 'visit', lang: 'en', host: 'yoko', department: 'rd', name: 'John Smith', company: '' }, 'visit request normalized');
eq(vr({ kind: 'visit', lang: 'ja', host: 'wys', department: 'casting', name: '山田 太郎', company: '株式会社サンプル' }).value.company, '株式会社サンプル', 'visitor company');
eq([vr({ kind: 'visit', lang: 'en', host: 'acme', department: 'rd', name: 'A' }).error,
    vr({ kind: 'visit', lang: 'en', host: 'yoko', department: 'casting', name: 'A' }).error,
    vr({ kind: 'visit', lang: 'en', host: 'wys', department: 'management', name: '' }).error,
    vr({ kind: 'visit', lang: 'en', host: 'wys', department: 'management', name: 'A', company: '<users/all>' }).error,
    vr({ kind: 'visit', lang: 'en', host: 'wys', department: 'management', name: 'A', company: 5 }).error,
    vr({ kind: 'visit', lang: 'en', host: 'wys', department: 'management', name: 'A'.repeat(51) }).error,
    vr({ kind: 'contact', lang: 'en' }).error],
  ['bad_host', 'bad_department', 'bad_name', 'bad_company', 'bad_body', 'bad_name', 'bad_kind'], 'visit validation errors (old "contact" kind is gone)');

var yoko = L.findCompany(cfg, 'yoko'), wys = L.findCompany(cfg, 'wys');
eq(L.buildVisitMessage({ lang: 'ja', name: '山田 太郎', company: '株式会社サンプル' }, yoko, L.findDepartment(yoko, 'rd'), T),
  '*🏢 来客です｜YOKO｜研究開発部（R&D）*\n山田 太郎様（株式会社サンプル）\n→ 3階へご案内しました。担当の方は対応をお願いします。', 'visit message (ja, with company)');
eq(L.buildVisitMessage({ lang: 'en', name: 'John Smith', company: '' }, wys, L.findDepartment(wys, 'other'), T),
  '*🏢 来客です｜WYS Relation｜その他*\nJohn Smith様\n🇬🇧 英語のお客様\n⚠️ 担当部署が未定です。どなたか対応をお願いします。\n→ 3階へご案内しました。担当の方は対応をお願いします。',
  'visit message (en, "other": everybody is asked to help)');

resetBackend();
props.MENTION_YOKO_EC = 'users/222';
res = post({ requestId: 'visit-00001', kind: 'visit', lang: 'de', host: 'yoko', department: 'ec', name: 'Max Müller', company: 'Muster GmbH' });
eq(res, { ok: true }, 'visit ok');
eq(fetchCalls[0].text,
  '<users/all> <users/222>\n*🏢 来客です｜YOKO｜EC事業部*\nMax Müller様（Muster GmbH）\n🇩🇪 ドイツ語のお客様\n→ 3階へご案内しました。担当の方は対応をお願いします。',
  'visit chat message with @all + person in charge');
eq([calendars['cal-insole'].events.length, calendars['cal-studio'].events.length], [0, 0], 'visit: no calendar entry');
eq(post({ kind: 'visit', lang: 'de', host: 'yoko', department: 'ec', name: 'max müller' }), { ok: true, duplicate: true }, 'same visitor + department within 30 s ignored');
eq(post({ kind: 'visit', lang: 'de', host: 'yoko', department: 'media', name: 'Max Müller' }).ok, true, 'same visitor, other department is sent');
eq(post({ kind: 'visit', lang: 'de', host: 'wys', department: 'management', name: 'Max Müller' }).ok, true, 'same visitor, other company is sent');
eq(fetchCalls.length, 3, 'three visit messages');
cfg.companies[1].active = false;
eq(post({ kind: 'visit', lang: 'ja', host: 'wys', department: 'casting', name: 'B' }).reason, 'invalid', 'rejected: inactive company');
cfg.companies[1].active = true;

/* =================== deliveries =================== */
eq(vr({ kind: 'delivery', lang: 'en', carrier: 'dhl' }).value, { kind: 'delivery', lang: 'en', carrier: 'dhl', company: 'DHL' }, 'delivery with known carrier');
eq(vr({ kind: 'delivery', lang: 'ja', carrier: 'other', company: ' 山田運送 ' }).value.company, '山田運送', 'delivery other company');
eq([vr({ kind: 'delivery', lang: 'ja', carrier: 'dpd' }).error, vr({ kind: 'delivery', lang: 'ja', carrier: 'other' }).error,
    vr({ kind: 'delivery', lang: 'ja', carrier: 'other', company: '<users/all>' }).error],
  ['bad_carrier', 'bad_company', 'bad_company'], 'delivery validation errors');
eq(L.validateCompany('Muster GmbH & Co. KG', 60, false).ok && L.validateCompany('7-Eleven', 60, false).ok, true, 'company names with & . -');

resetBackend();
props.MENTION_DELIVERY = 'users/333';
eq(post({ requestId: 'delivery-0001', kind: 'delivery', lang: 'en', carrier: 'yamato' }), { ok: true }, 'delivery ok');
eq(fetchCalls[0].text, '<users/all> <users/333>\n*📦 配達業者が到着しました｜ヤマト運輸*', 'delivery message (information only)');
eq(post({ kind: 'delivery', lang: 'ja', carrier: 'yamato' }), { ok: true, duplicate: true }, 'same carrier within 30 s ignored');
eq(post({ kind: 'delivery', lang: 'ja', carrier: 'other', company: 'Spedition Muster' }).ok, true, 'other company');
eq(fetchCalls[1].text.split('\n')[1], '*📦 配達業者が到着しました｜Spedition Muster*', 'other company message');
eq([calendars['cal-insole'].events.length, calendars['cal-studio'].events.length], [0, 0], 'delivery: no calendar entry');
cfg.delivery.active = false;
eq(post({ kind: 'delivery', lang: 'en', carrier: 'dhl' }).reason, 'invalid', 'rejected: delivery disabled');
cfg.delivery.active = true;
delete props.WEBHOOK_URL;
eq(post({ kind: 'delivery', lang: 'en', carrier: 'ups' }).reason, 'notify_failed', 'delivery without webhook -> notify_failed');

/* =================== week endpoint and bookings on other days =================== */
resetBackend();   // "today" in the stubs: Monday 2026-11-16, 08:00 Tokyo
function tokyoOn(ymd, hhmm) { var p = ymd.split('-'), q = hhmm.split(':'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], +q[0], +q[1]) - TOKYO_OFFSET); }
calendars['cal-insole'].events.push(makeEvent(tokyoOn('2026-11-17', '09:00'), tokyoOn('2026-11-17', '12:00'), false));
var week = get({ action: 'week', service: 'insole', persons: '1' });
eq([week.ok, week.today, week.duration, week.days.length], [true, '2026-11-16', 45, 7], 'week endpoint: 7 days from today');
eq(week.days.map(function (d) { return d.date.slice(5) + (d.closed ? ' closed' : ' ' + d.slots.length); }),
  ['11-16 10', '11-17 6', '11-18 10', '11-19 10', '11-20 10', '11-21 closed', '11-22 closed'], 'week: bookings per day, weekend closed');
eq(week.days[1].slots[0].start, '13:00', 'next day: morning booked, afternoon free');
var jsonpWeek = doGet({ parameter: { action: 'week', service: 'footcare', persons: '1', callback: 'cbw' } }).getContent();
eq(jsonpWeek.indexOf('cbw({"ok":true') === 0, true, 'week via JSONP');

res = post({ lang: 'de', service: 'insole', type: 'later', name: 'Weber', persons: 1, start: '10:30', date: '2026-11-18' });
eq(res, { ok: true, date: '2026-11-18', start: '10:30', end: '11:15', notified: true }, 'booking on another day');
var evFuture = calendars['cal-insole'].events[calendars['cal-insole'].events.length - 1];
eq([evFuture.s.getTime() === tokyoOn('2026-11-18', '10:30').getTime(), evFuture.e.getTime() === tokyoOn('2026-11-18', '11:15').getTime()], [true, true],
  'calendar event on the chosen day');
eq(fetchCalls[0].text.split('\n')[1], '*🕒 ご予約が入りました｜👟 ZEPHI インソール｜11/18（水） 10:30–11:15*', 'chat shows the date');
eq(get({ action: 'week', service: 'insole', persons: '1' }).days[2].slots.map(function (x) { return x.start; }).indexOf('10:30'), -1, 'booked time disappears from that day');
eq(post({ lang: 'de', service: 'insole', type: 'later', name: 'Koch', persons: 1, start: '09:00', date: '2026-11-17' }).reason, 'taken', 'booked morning on another day -> taken');
eq(post({ lang: 'de', service: 'insole', type: 'later', name: 'Koch', persons: 1, start: '10:00', date: '2026-11-21' }).reason, 'taken', 'Saturday -> taken');
eq(post({ lang: 'de', service: 'insole', type: 'later', name: 'Koch', persons: 1, start: '10:00', date: '2026-11-23' }).reason, 'taken', 'day 8 (outside the week) -> taken');
eq(post({ lang: 'de', service: 'insole', type: 'later', name: 'Koch', persons: 1, start: '10:00', date: '2026-11-15' }).reason, 'taken', 'yesterday -> taken');
eq(post({ lang: 'de', service: 'insole', type: 'later', name: 'Koch', persons: 1, start: '09:00', date: '2026-11-20' }).ok, true, 'early slot on a future day (no lead time)');

// holidays
resetBackend();
props.HOLIDAY_CALENDAR_ID = 'cal-holidays';
calendars['cal-holidays'] = makeCalendar();
calendars['cal-holidays'].events.push(makeEvent(tokyoOn('2026-11-18', '00:00'), tokyoOn('2026-11-19', '00:00'), true));
week = get({ action: 'week', service: 'studio', persons: '1' });
eq(week.days[2].closed, true, 'holiday from HOLIDAY_CALENDAR_ID is closed');
eq(post({ lang: 'ja', service: 'studio', type: 'later', name: 'A', persons: 1, start: '10:00', date: '2026-11-18' }).reason, 'taken', 'no booking on a holiday');
delete props.HOLIDAY_CALENDAR_ID;

// "now" on a closed day
resetBackend();
currentTime = tokyoOn('2026-11-21', '10:00');   // Saturday
eq(post({ lang: 'ja', service: 'insole', type: 'now', name: 'A', persons: 1 }).reason, 'full', 'ZEPHI now on Saturday -> book another time');
currentTime = tokyo('08:00');

print('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) throw new Error(failed + ' test(s) failed');
