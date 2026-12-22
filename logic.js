/*
 * Pure, DOM-free logic shared by frontend AND backend.
 *
 * Used by the kiosk page, by the tests, and in the Apps Script project as
 * "Logic.gs" (copy the whole file). Keep it free of browser/Apps Script APIs.
 * All times are minutes since midnight (local time of the room).
 */
var KioskLogic = (function () {
  'use strict';

  var LANGS = ['ja', 'en', 'ko', 'de'];
  // now = staff come right away, later = book a time, arrival = customer with a reservation checks in
  var TYPES = ['now', 'later', 'arrival'];
  var DAY_MINUTES = 24 * 60;
  var TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
  // Letters of any script (Latin, Kanji, Kana, Hangul, ...), combining marks,
  // spaces, apostrophes, dots, hyphens and the Japanese middle dot.
  var NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M} '’.\-・]*$/u;
  // Company names may also contain digits and a few punctuation marks,
  // but nothing that formats or mentions in Google Chat (< > * _ ~ ` @).
  var COMPANY_PATTERN = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} &'’.,\-・()（）\/]*$/u;
  var MENTION_PATTERN = /^users\/(all|\d+)$/;
  // Website: e-mail (no characters that format or mention in Google Chat), phone, shoe size
  var EMAIL_PATTERN = /^[^\s@<>()\[\]\\,;:"`*~]+@[^\s@<>()\[\]\\,;:"`*~_]+\.[A-Za-z]{2,}$/;
  var PHONE_PATTERN = /^\+?[0-9][0-9 ()\-]{5,22}[0-9]$/;
  var SHOE_PATTERN = /^\d{1,2}(\.[05])?$/;
  var TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
  var EVENT_REF_PATTERN = /^[A-Za-z0-9_-]{8,400}$/;

  /* ---------- time helpers ---------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /** "HH:MM" -> minutes since midnight, or NaN. "24:00" is accepted as end of day. */
  function parseHHMM(value) {
    if (value === '24:00') return DAY_MINUTES;
    if (typeof value !== 'string' || !TIME_PATTERN.test(value)) return NaN;
    return parseInt(value.slice(0, 2), 10) * 60 + parseInt(value.slice(3, 5), 10);
  }

  function formatHHMM(minutes) {
    return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
  }

  function isValidTime(value) {
    return typeof value === 'string' && TIME_PATTERN.test(value);
  }

  function ceilToStep(minutes, step) {
    return Math.ceil(minutes / step) * step;
  }

  /* ---------- calendar dates 'YYYY-MM-DD' (pure date maths, no time zone involved) ---------- */

  var YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

  function ymdToUtc(ymd) {
    var m = YMD_PATTERN.exec(ymd || '');
    if (!m) return NaN;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var d = new Date(t);
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t : NaN; // rejects 2026-02-30
  }

  function isValidYmd(ymd) { return typeof ymd === 'string' && !isNaN(ymdToUtc(ymd)); }

  function utcToYmd(t) {
    var d = new Date(t);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function addDays(ymd, n) { return utcToYmd(ymdToUtc(ymd) + n * 86400000); }
  function daysBetween(fromYmd, toYmd) { return Math.round((ymdToUtc(toYmd) - ymdToUtc(fromYmd)) / 86400000); }
  function weekdayOf(ymd) { return new Date(ymdToUtc(ymd)).getUTCDay(); }   // 0 = Sunday

  /** {y, m, d, w} of a date, e.g. for labels */
  function dateParts(ymd) {
    var d = new Date(ymdToUtc(ymd));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay() };
  }

  /* ---------- Japanese public holidays (国民の祝日), worked out for any year ---------- */

  // Names shown in the booking screens. Keys are what holidayOf() returns.
  var HOLIDAY_NAMES = {
    newYear:      { ja: '元日',         en: 'New Year’s Day',           ko: '새해 첫날',   de: 'Neujahr' },
    comingOfAge:  { ja: '成人の日',     en: 'Coming of Age Day',        ko: '성인의 날',   de: 'Tag der Volljährigkeit' },
    foundation:   { ja: '建国記念の日', en: 'National Foundation Day',  ko: '건국기념일',  de: 'Staatsgründungstag' },
    emperor:      { ja: '天皇誕生日',   en: 'Emperor’s Birthday',       ko: '천황탄생일',  de: 'Geburtstag des Kaisers' },
    vernal:       { ja: '春分の日',     en: 'Vernal Equinox Day',       ko: '춘분의 날',   de: 'Frühlingsanfang' },
    showa:        { ja: '昭和の日',     en: 'Showa Day',                ko: '쇼와의 날',   de: 'Shōwa-Tag' },
    constitution: { ja: '憲法記念日',   en: 'Constitution Day',         ko: '헌법기념일',  de: 'Verfassungstag' },
    greenery:     { ja: 'みどりの日',   en: 'Greenery Day',             ko: '녹색의 날',   de: 'Tag des Grüns' },
    children:     { ja: 'こどもの日',   en: 'Children’s Day',           ko: '어린이날',    de: 'Kindertag' },
    marine:       { ja: '海の日',       en: 'Marine Day',               ko: '바다의 날',   de: 'Tag des Meeres' },
    mountain:     { ja: '山の日',       en: 'Mountain Day',             ko: '산의 날',     de: 'Tag der Berge' },
    aged:         { ja: '敬老の日',     en: 'Respect for the Aged Day', ko: '경로의 날',   de: 'Seniorentag' },
    autumnal:     { ja: '秋分の日',     en: 'Autumnal Equinox Day',     ko: '추분의 날',   de: 'Herbstanfang' },
    sports:       { ja: 'スポーツの日', en: 'Sports Day',               ko: '스포츠의 날', de: 'Tag des Sports' },
    culture:      { ja: '文化の日',     en: 'Culture Day',              ko: '문화의 날',   de: 'Kulturtag' },
    labour:       { ja: '勤労感謝の日', en: 'Labour Thanksgiving Day',  ko: '근로감사의 날', de: 'Tag des Dankes für die Arbeit' },
    substitute:   { ja: '振替休日',     en: 'Substitute holiday',       ko: '대체 휴일',   de: 'Ersatzfeiertag' },
    bridge:       { ja: '国民の休日',   en: 'National holiday',         ko: '국민의 휴일', de: 'Brückenfeiertag' }
  };
  var holidayCache = {};

  /**
   * {ymd: key} of one year: fixed days, "Happy Monday" days, the equinoxes (astronomical
   * formula, valid 1980–2099; the government confirms them each February), substitute
   * holidays (a holiday on a Sunday moves to the next day that is not a holiday) and the
   * day between two holidays (国民の休日, e.g. 2026-09-22).
   */
  function holidaysOfYear(y) {
    if (holidayCache[y]) return holidayCache[y];
    var list = {};
    function on(m, d, key) { list[y + '-' + pad2(m) + '-' + pad2(d)] = key; }
    function monday(m, n, key) {        // n-th Monday of month m
      var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
      on(m, 1 + (8 - first) % 7 + (n - 1) * 7, key);
    }
    var k = y - 1980, leap = Math.floor(k / 4);
    on(1, 1, 'newYear');       monday(1, 2, 'comingOfAge');
    on(2, 11, 'foundation');   on(2, 23, 'emperor');
    on(3, Math.floor(20.8431 + 0.242194 * k - leap), 'vernal');
    on(4, 29, 'showa');        on(5, 3, 'constitution');  on(5, 4, 'greenery');  on(5, 5, 'children');
    monday(7, 3, 'marine');    on(8, 11, 'mountain');     monday(9, 3, 'aged');
    on(9, Math.floor(23.2488 + 0.242194 * k - leap), 'autumnal');
    monday(10, 2, 'sports');   on(11, 3, 'culture');      on(11, 23, 'labour');
    var base = Object.keys(list);
    base.forEach(function (ymd) {
      var mid = addDays(ymd, 1);
      if (!list[mid] && list[addDays(ymd, 2)] && weekdayOf(mid) !== 0) list[mid] = 'bridge';
    });
    base.forEach(function (ymd) {
      if (weekdayOf(ymd) !== 0) return;
      var next = addDays(ymd, 1);
      while (list[next]) next = addDays(next, 1);
      list[next] = 'substitute';
    });
    holidayCache[y] = list;
    return list;
  }

  /** Key of the Japanese public holiday on this date ('newYear', 'substitute', ...) or ''. */
  function holidayOf(ymd) {
    if (!isValidYmd(ymd)) return '';
    return holidaysOfYear(+ymd.slice(0, 4))[ymd] || '';
  }

  /** Name of the holiday on this date in lang (ja, en, ko, de; else Japanese) or ''. */
  function holidayName(ymd, lang) {
    var names = HOLIDAY_NAMES[holidayOf(ymd)];
    return names ? (names[lang] || names.ja) : '';
  }

  /** Closed because of a holiday? service.closedOnHolidays, except the dates in service.holidayOpenDates. */
  function isHolidayClosed(service, ymd) {
    return !!(service && service.closedOnHolidays) && !!holidayOf(ymd) &&
      (service.holidayOpenDates || []).indexOf(ymd) === -1;
  }

  /** Local date of a Date object as 'YYYY-MM-DD' (kiosk clock). */
  function localYmd(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  /* ---------- config lookups ---------- */

  function isActive(item) { return !!item && item.active !== false; }

  function findById(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function activeServices(config) {
    return (config.services || []).filter(isActive);
  }

  /** Known and active service with this id, or null. */
  function findService(config, id) {
    return findById(activeServices(config), id);
  }

  function findGroup(config, id) {
    return findById(config.serviceGroups, id);
  }

  function activeCompanies(config) {
    return (config.companies || []).filter(function (c) { return isActive(c) && activeDepartments(c).length > 0; });
  }

  function findCompany(config, id) {
    return findById(activeCompanies(config), id);
  }

  function activeDepartments(company) {
    return ((company && company.departments) || []).filter(isActive);
  }

  function findDepartment(company, id) {
    return findById(activeDepartments(company), id);
  }

  function deliveryActive(config) {
    return isActive(config.delivery);
  }

  function findCarrier(config, id) {
    return findById(config.delivery && config.delivery.carriers, id);
  }

  /**
   * false if the language is switched off at this moment (config.languageAvailability),
   * e.g. German on weekdays 12:30–17:00. date: local time of the kiosk.
   */
  function isLanguageAvailable(config, lang, date) {
    var rules = config.languageAvailability && config.languageAvailability[lang];
    return !rules || !inWindows(rules.unavailable, date);
  }

  /**
   * false if the menu tile is closed at this moment (config.tileAvailability), e.g. Yoko
   * after 18:00 on weekdays. id: company, group or service id, or 'delivery'.
   * Tiles listed in except (ZEPHI) are always open. date: local time of the kiosk.
   */
  function isTileAvailable(config, id, date) {
    var rules = config.tileAvailability;
    if (!rules || (rules.except || []).indexOf(id) !== -1) return true;
    return !inWindows(rules.unavailable, date);
  }

  /** true if date (local time) lies in one of the windows {days, start, end}. */
  function inWindows(windows, date) {
    var day = date.getDay();
    var minutes = date.getHours() * 60 + date.getMinutes();
    return (windows || []).some(function (w) {
      return (!w.days || w.days.indexOf(day) !== -1) && minutes >= parseHHMM(w.start) && minutes < parseHHMM(w.end);
    });
  }

  /**
   * Website: can a visit in this language take place in [startMinutes, endMinutes) on this
   * weekday? Uses config.languageAvailability (e.g. no German speaker on weekdays 12:30–17:00).
   */
  function slotFitsLanguage(config, lang, weekday, startMinutes, endMinutes) {
    var rules = config.languageAvailability && config.languageAvailability[lang];
    if (!rules) return true;
    return !(rules.unavailable || []).some(function (w) {
      return (!w.days || w.days.indexOf(weekday) !== -1) &&
        startMinutes < parseHHMM(w.end) && endMinutes > parseHHMM(w.start);
    });
  }

  /**
   * Website: the windows in which a visit in this language cannot take place, in the
   * format of languageAvailability (e.g. German: [{days:[1..5], start:'12:30', end:'17:00'}]).
   * computeWeek treats them as busy time, so the free time after such a window starts its own
   * slot grid (German: 17:00). Empty when the language has no rules or the web check is off.
   */
  function languageWindows(config, lang) {
    if (!(config.web && config.web.respectLanguageAvailability)) return [];
    var rules = config.languageAvailability && config.languageAvailability[lang];
    return (rules && rules.unavailable) || [];
  }

  /** Website: removes the slots a visit in this language cannot take (see slotFitsLanguage). */
  function filterDaysForLanguage(config, lang, days) {
    if (!(config.web && config.web.respectLanguageAvailability)) return days;
    return (days || []).map(function (day) {
      var weekday = weekdayOf(day.date);
      var slots = (day.slots || []).filter(function (s) {
        return slotFitsLanguage(config, lang, weekday, parseHHMM(s.start), parseHHMM(s.end));
      });
      return { date: day.date, weekday: day.weekday, closed: day.closed, slots: slots, taken: day.taken || [] };
    });
  }

  /** Services that can be booked on the website. */
  function webServices(config) {
    if (!(config.web && config.web.active)) return [];
    return activeServices(config).filter(function (s) { return s.web && s.types.indexOf('later') !== -1; });
  }

  function durationFor(service, persons) {
    return service.baseMinutes + (service.extraMinutesPerPerson || 0) * (persons - 1);
  }

  /* ---------- menus (chosen per person on the iPad and the website, e.g. foot care) ---------- */

  /** Menus of a service ([] = no menu choice). */
  function menusFor(config, serviceId) {
    var service = findById(config.services, serviceId);
    return (service && service.menus) || [];
  }

  /** Does the website ask for the shoe size for this service? */
  function asksShoeSize(config, serviceId) {
    var list = config.web && config.web.shoeSizeFor;
    return !list || list.indexOf(serviceId) !== -1;
  }

  /** [['hardskin','callus'], ['toenail']] <-> 'hardskin,callus|toenail' (week request) */
  function formatMenuChoice(choice) {
    return (choice || []).map(function (ids) { return ids.join(','); }).join('|');
  }
  function parseMenuChoice(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > 400) return null;
    return raw.split('|').map(function (part) { return part ? part.split(',') : []; });
  }

  /** A menu and its variants (variantOf: first visit / from the 2nd visit) share one family. */
  function menuFamily(menu) { return menu.variantOf || menu.id; }

  /**
   * Menus per person: an array with one non-empty list of menu ids for each person,
   * no duplicates, 'alone' menus on their own, one variant per treatment.
   * -> {ok, value: [[ids in config order], ...]}
   */
  function validateMenuChoice(choice, menus, persons) {
    if (!Array.isArray(choice) || choice.length !== persons) return { ok: false };
    var value = [];
    for (var p = 0; p < choice.length; p++) {
      var ids = choice[p];
      if (!Array.isArray(ids) || !ids.length || ids.length > menus.length) return { ok: false };
      var seen = {}, families = {};
      for (var i = 0; i < ids.length; i++) {
        var m = typeof ids[i] === 'string' ? findById(menus, ids[i]) : null;
        if (!m || seen[m.id] || families[menuFamily(m)]) return { ok: false };
        if (m.alone && ids.length > 1) return { ok: false };
        seen[m.id] = true;
        families[menuFamily(m)] = true;
      }
      value.push(menus.filter(function (x) { return seen[x.id]; }).map(function (x) { return x.id; }));
    }
    return { ok: true, value: value };
  }

  /**
   * One person's menus after ticking (on) or unticking a menu, in config order:
   * an 'alone' menu (not sure yet) replaces the others, and a variant replaces its
   * other variant (first visit <-> from the 2nd visit). Used on the iPad and the website.
   */
  function pickMenu(ids, id, on, menus) {
    var item = findById(menus, id);
    var keep = (ids || []).filter(function (x) {
      if (x === id) return false;
      if (!on || !item) return true;
      var m = findById(menus, x);
      return !!m && !m.alone && !item.alone && menuFamily(m) !== menuFamily(item);
    });
    if (on && item) keep.push(id);
    return menus.filter(function (m) { return keep.indexOf(m.id) !== -1; }).map(function (m) { return m.id; });
  }

  /** Minutes and price of one person's menus (withMenu applied). -> {minutes, price, from} */
  function menuTotals(ids, menus) {
    var out = { minutes: 0, price: 0, from: false };
    (ids || []).forEach(function (id) {
      var m = findById(menus, id);
      if (!m) return;
      var minutes = m.minutes, price = m.price || 0;
      Object.keys(m.withMenu || {}).forEach(function (other) {
        if (ids.indexOf(other) !== -1) { minutes = m.withMenu[other].minutes; price = m.withMenu[other].price; }
      });
      out.minutes += minutes;
      out.price += price;
      if (m.from || !m.price) out.from = true;
    });
    return out;
  }

  /** Totals of the whole booking (all persons). -> {minutes, price, from} */
  function choiceTotals(choice, menus) {
    var out = { minutes: 0, price: 0, from: false };
    (choice || []).forEach(function (ids) {
      var t = menuTotals(ids, menus);
      out.minutes += t.minutes; out.price += t.price; out.from = out.from || t.from;
    });
    return out;
  }

  /**
   * Length of a booking: the chosen menus when the service has menus,
   * otherwise (or without a choice, e.g. "next free times") durationFor().
   */
  function bookingMinutes(config, service, persons, choice) {
    var menus = menusFor(config, service.id);
    if (!menus.length || !choice || !choice.length) return durationFor(service, persons);
    return choiceTotals(choice, menus).minutes;
  }

  /**
   * Menu text, e.g. "角質ケア＋たこ・魚の目ケア" or "1人目 角質ケア／2人目 足爪ケア".
   * t: {menuLabel, menuJoin, menuPerson ('{n}…{menus}'), menuPersonSep}
   */
  function menuChoiceText(choice, t) {
    var parts = (choice || []).map(function (ids) {
      return ids.map(function (id) { return (t.menuLabel && t.menuLabel[id]) || id; }).join(t.menuJoin);
    });
    if (parts.length === 1) return parts[0];
    return parts.map(function (p, i) { return fill(t.menuPerson, { n: i + 1, menus: p }); }).join(t.menuPersonSep);
  }

  /** "9,050円〜" with t: {yen, yenFrom, yenOpen} ('{yen}' = 9,050). */
  function priceText(totals, t) {
    if (!totals.price) return t.yenOpen;
    var yen = String(totals.price).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return fill(totals.from ? t.yenFrom : t.yen, { yen: yen });
  }

  /** Service open on this weekday (0 = Sunday)? No openWeekdays = every day. */
  function isOpenWeekday(service, weekday) {
    return !service.openWeekdays || service.openWeekdays.indexOf(weekday) !== -1;
  }

  /* ---------- slots ---------- */

  /** base interval minus busy intervals -> list of free intervals */
  function subtractIntervals(base, busy) {
    var free = [base];
    busy.forEach(function (b) {
      var next = [];
      free.forEach(function (f) {
        if (b.end <= f.start || b.start >= f.end) { next.push(f); return; }
        if (b.start > f.start) next.push({ start: f.start, end: b.start });
        if (b.end < f.end) next.push({ start: b.end, end: f.end });
      });
      free = next;
    });
    return free;
  }

  /**
   * Free slots of one day.
   * opts: {
   *   blocks:      [{start:'09:00', end:'12:00'}, ...]  opening blocks; lastStart:'19:00' (optional):
   *                the last slot starts at that time at the latest (it may still run until end)
   *   busy:        [{start:600, end:645}, ...]          existing bookings (minutes)
   *   nowMinutes:  current time of day (minutes)
   *   leadMinutes, stepMinutes, durationMinutes, maxSlots
   * }
   * Per block: free intervals = block minus bookings minus (now + lead).
   * In each interval, slots of the duration are laid out back to back, starting
   * at the first grid point (rounded up); a slot must fit completely.
   * Returns up to maxSlots {start:'HH:MM', end:'HH:MM'} sorted by start.
   */
  function computeFreeSlots(opts) {
    var duration = opts.durationMinutes;
    var step = opts.stepMinutes || 15;
    var earliest = opts.nowMinutes + (opts.leadMinutes || 0);
    var busy = (opts.busy || []).filter(function (b) { return b.end > b.start; });
    var slots = [];
    if (!(duration > 0)) return slots;

    (opts.blocks || []).forEach(function (block) {
      var start = Math.max(parseHHMM(block.start), earliest);
      var end = parseHHMM(block.end);
      var startLimit = lastStartOf(block);
      if (isNaN(start) || isNaN(end) || start >= end) return;
      subtractIntervals({ start: start, end: end }, busy).forEach(function (free) {
        for (var t = ceilToStep(free.start, step); t + duration <= free.end && t <= startLimit; t += duration) {
          slots.push({ start: t, end: t + duration });
        }
      });
    });

    slots.sort(function (a, b) { return a.start - b.start; });
    return slots.slice(0, opts.maxSlots || 8).map(function (s) {
      return { start: formatHHMM(s.start), end: formatHHMM(s.end) };
    });
  }

  /**
   * Booked times of one day, for display only: the iPad and the website show them greyed out
   * between the free times, so visitors see that the studio is busy. Every booking inside an
   * opening block is cut into pieces of the slot length, starting at its own start time
   * (a 14:00–15:15 booking with 45-min slots shows 14:00 and 14:45; a further piece needs at
   * least half a slot of the booking, so 13:00–14:00 shows only 13:00). Same rules as the free
   * slots: not before now + lead, no start after lastStart. All-day events (closures) are left
   * out; the day then simply has no free time. Pieces never start inside a free slot.
   * opts: {blocks, busy, nowMinutes, leadMinutes, durationMinutes} -> [{start, end}] ('HH:MM')
   */
  function computeTakenSlots(opts) {
    var duration = opts.durationMinutes;
    var earliest = opts.nowMinutes + (opts.leadMinutes || 0);
    var taken = [];
    if (!(duration > 0)) return taken;
    var busy = mergeIntervals((opts.busy || []).filter(function (b) {
      return b.end > b.start && !(b.start <= 0 && b.end >= DAY_MINUTES);
    }));
    (opts.blocks || []).forEach(function (block) {
      var start = parseHHMM(block.start);
      var end = parseHHMM(block.end);
      var limit = lastStartOf(block);
      if (isNaN(start) || isNaN(end) || start >= end) return;
      busy.forEach(function (b) {
        var first = Math.max(b.start, start);
        // a further piece only when at least half of it is booked (no "13:45 booked" right before "14:00 free")
        for (var t = first; t < b.end && t < end && t <= limit && (t === first || b.end - t >= duration / 2); t += duration) {
          if (t >= earliest) taken.push({ start: t, end: Math.min(t + duration, end) });
        }
      });
    });
    taken.sort(function (a, b) { return a.start - b.start; });
    return taken.map(function (s) { return { start: formatHHMM(s.start), end: formatHHMM(s.end) }; });
  }

  /** Overlapping or touching intervals joined, sorted by start. */
  function mergeIntervals(list) {
    var sorted = list.slice().sort(function (a, b) { return a.start - b.start; });
    var out = [];
    sorted.forEach(function (b) {
      var last = out[out.length - 1];
      if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
      else out.push({ start: b.start, end: b.end });
    });
    return out;
  }

  /**
   * Booking options of one day. dayIndex 0 = today (lead time and "now" apply),
   * later days start at the opening time. Closed days (weekday, holiday: closedOnHolidays or
   * opts.closed, e.g. the backend's holiday calendar) have no blocks.
   * opts: {service, persons, date, dayIndex, nowMinutes, busy, closed, leadMinutes, stepMinutes, maxSlots,
   *        durationMinutes (optional, e.g. the website's menu choice; default durationFor)}
   */
  function dayOptions(opts) {
    var closed = !!opts.closed || !isOpenWeekday(opts.service, weekdayOf(opts.date)) ||
      isHolidayClosed(opts.service, opts.date);
    return {
      blocks: closed ? [] : opts.service.openingBlocks,
      busy: opts.busy || [],
      nowMinutes: opts.dayIndex === 0 ? opts.nowMinutes : -1,
      leadMinutes: opts.dayIndex === 0 ? (opts.leadMinutes || 0) : 0,
      stepMinutes: opts.stepMinutes,
      durationMinutes: opts.durationMinutes || durationFor(opts.service, opts.persons),
      maxSlots: opts.maxSlots,
      closed: closed
    };
  }

  /**
   * Free slots for today and the following days.
   * opts: {service, persons, today, days, nowMinutes, busyByDate: {ymd: [...]}, closedDates: {ymd: true},
   *        leadMinutes, stepMinutes, maxSlots, durationMinutes (optional),
   *        blockedWindows: [{days, start:'HH:MM', end:'HH:MM'}]  optional, counted as busy
   *                        (website: languageWindows for the visit language)}
   * -> [{date, weekday, closed, slots: [{start, end}], taken: [{start, end}]}]
   *    closed: weekday, public holiday, closedDates or an entry over the whole day (all-day event)
   *    taken: booked times for display (computeTakenSlots; only real bookings, not blockedWindows)
   */
  function computeWeek(opts) {
    var week = [];
    for (var i = 0; i < opts.days; i++) {
      var date = addDays(opts.today, i);
      var weekday = weekdayOf(date);
      var bookings = (opts.busyByDate || {})[date] || [];
      // an entry over the whole day (all-day event, e.g. 年末年始) closes the day: 休業日, not 満席
      var allDay = bookings.some(function (b) { return b.start <= 0 && b.end >= DAY_MINUTES; });
      var busy = bookings.slice();
      (opts.blockedWindows || []).forEach(function (w) {
        if (!w.days || w.days.indexOf(weekday) !== -1) busy.push({ start: parseHHMM(w.start), end: parseHHMM(w.end) });
      });
      var o = dayOptions({
        service: opts.service, persons: opts.persons, durationMinutes: opts.durationMinutes,
        date: date, dayIndex: i, nowMinutes: opts.nowMinutes,
        busy: busy, closed: !!(opts.closedDates || {})[date] || allDay,
        leadMinutes: opts.leadMinutes, stepMinutes: opts.stepMinutes, maxSlots: opts.maxSlots
      });
      week.push({
        date: date, weekday: weekday, closed: o.closed,
        slots: o.closed ? [] : computeFreeSlots(o),
        taken: o.closed ? [] : computeTakenSlots({
          blocks: o.blocks, busy: bookings, nowMinutes: o.nowMinutes,
          leadMinutes: o.leadMinutes, durationMinutes: o.durationMinutes
        })
      });
    }
    return week;
  }

  /** Latest start in this block, inclusive (lastStart, else the end of the block). */
  function lastStartOf(block) {
    var limit = block.lastStart ? parseHHMM(block.lastStart) : NaN;
    return isNaN(limit) ? parseHHMM(block.end) : limit;
  }

  /**
   * Booking check: [start, start+duration) lies inside one opening block and starts
   * no later than its lastStart, does not overlap a booking and has not started yet.
   */
  function isIntervalFree(opts, startMinutes) {
    var end = startMinutes + opts.durationMinutes;
    if (startMinutes < opts.nowMinutes) return false;
    var inBlock = (opts.blocks || []).some(function (b) {
      return startMinutes >= parseHHMM(b.start) && end <= parseHHMM(b.end) && startMinutes <= lastStartOf(b);
    });
    if (!inBlock) return false;
    return !(opts.busy || []).some(function (b) { return b.start < end && b.end > startMinutes; });
  }

  /**
   * "Request now" for services with nowCheck (ZEPHI). opts: {blocks, busy, nowMinutes, durationMinutes}
   * - room free now and [now, now+duration) fits (opening block, no booking) -> {mode:'now', start, end}
   * - someone is being served now and the time right after that appointment
   *   [end, end+duration) is free                                           -> {mode:'wait', start, end}
   * - otherwise (next appointment also booked, or not enough time)          -> {mode:'full'}
   * start/end in minutes.
   */
  function decideNow(opts) {
    var t = opts.nowMinutes;
    var duration = opts.durationMinutes;
    var current = (opts.busy || []).filter(function (b) { return b.start <= t && b.end > t; });
    var start = t;
    var mode = 'now';
    if (current.length) {
      mode = 'wait';
      start = Math.max.apply(null, current.map(function (b) { return b.end; }));
    }
    var check = { blocks: opts.blocks, busy: opts.busy, nowMinutes: t, durationMinutes: duration };
    if (!isIntervalFree(check, start)) return { mode: 'full' };
    return { mode: mode, start: start, end: start + duration };
  }

  /* ---------- names ---------- */

  /** NFC, collapse all whitespace (incl. full-width space) and trim. */
  function normalizeName(raw) {
    var s = String(raw == null ? '' : raw);
    if (s.normalize) s = s.normalize('NFC');
    return s.replace(/\s+/g, ' ').trim();
  }

  /** -> { ok: true, value } or { ok: false, error: 'empty'|'too_long'|'invalid_chars' } */
  function validateName(raw, maxLength) {
    var name = normalizeName(raw);
    if (!name) return { ok: false, error: 'empty' };
    if (Array.from(name).length > maxLength) return { ok: false, error: 'too_long' };
    if (!NAME_PATTERN.test(name)) return { ok: false, error: 'invalid_chars' };
    return { ok: true, value: name };
  }

  /** Company name; optional unless required is true. */
  function validateCompany(raw, maxLength, required) {
    var company = normalizeName(raw);
    if (!company) return required ? { ok: false, error: 'empty' } : { ok: true, value: '' };
    if (Array.from(company).length > maxLength) return { ok: false, error: 'too_long' };
    if (!COMPANY_PATTERN.test(company)) return { ok: false, error: 'invalid_chars' };
    return { ok: true, value: company };
  }

  function isValidPersons(n, max) {
    return typeof n === 'number' && n % 1 === 0 && n >= 1 && n <= max;
  }

  /* ---------- request validation (used by the backend) ---------- */

  function checkRequestId(data, req) {
    if (data.requestId === undefined) return null;
    if (typeof data.requestId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(data.requestId)) return { ok: false, error: 'bad_request_id' };
    req.requestId = data.requestId;
    return null;
  }

  /**
   * Validates any kiosk request. kind: 'service' (default), 'visit' or 'delivery'.
   * -> { ok: true, value: {...normalized request, kind} } or { ok: false, error }
   */
  function validateRequest(data, config) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'bad_body' };
    if (LANGS.indexOf(data.lang) === -1) return { ok: false, error: 'bad_lang' };
    var kind = data.kind === undefined ? 'service' : data.kind;
    if (kind === 'visit') return validateVisitRequest(data, config);
    if (kind === 'delivery') return validateDeliveryRequest(data, config);
    if (kind === 'service') return validateServiceRequest(data, config);
    if (kind === 'web') return validateWebRequest(data, config);
    if (kind === 'webCancel') return validateWebCancel(data, config);
    return { ok: false, error: 'bad_kind' };
  }

  /* ---------- website reservations ---------- */

  /** Free text for the chat: one line, nothing that formats or mentions (< > * _ ~ `). */
  function cleanNote(raw) {
    var s = String(raw == null ? '' : raw);
    if (s.normalize) s = s.normalize('NFC');
    return s.replace(/[\u0000-\u001F\u007F<>*_~`]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** Full-width digits and dashes -> ASCII ("０９０ー１２３４" -> "090-1234"). */
  function normalizePhone(raw) {
    var s = String(raw == null ? '' : raw);
    if (s.normalize) s = s.normalize('NFKC');
    return s.replace(/[ー‐‑‒–—―−]/g, '-').replace(/\s+/g, ' ').trim();
  }

  function normalizeEmail(raw) {
    var s = String(raw == null ? '' : raw);
    if (s.normalize) s = s.normalize('NFKC');
    return s.trim();
  }

  /** -> { ok, value } ; value '' when empty */
  function validateEmail(raw, maxLength) {
    var email = normalizeEmail(raw);
    if (!email) return { ok: false, error: 'empty' };
    if (email.length > maxLength || !EMAIL_PATTERN.test(email)) return { ok: false, error: 'invalid' };
    return { ok: true, value: email };
  }

  function validatePhone(raw, required) {
    var phone = normalizePhone(raw);
    if (!phone) return required ? { ok: false, error: 'empty' } : { ok: true, value: '' };
    var digits = phone.replace(/\D/g, '').length;
    if (!PHONE_PATTERN.test(phone) || digits < 7 || digits > 15) return { ok: false, error: 'invalid' };
    return { ok: true, value: phone };
  }

  /** 'unknown' or a size in cm in 0.5 steps -> '26.5' */
  function validateShoeSize(raw, web) {
    var s = String(raw == null ? '' : raw).trim();
    if (s === 'unknown') return { ok: true, value: 'unknown' };
    if (!SHOE_PATTERN.test(s)) return { ok: false, error: 'invalid' };
    var n = parseFloat(s);
    if (n < web.shoeSizeMin || n > web.shoeSizeMax) return { ok: false, error: 'invalid' };
    return { ok: true, value: n.toFixed(1) };
  }

  /** Phone number required? Yes when the visit language or the website language is in phoneRequiredFor. */
  function phoneRequired(config, lang, siteLang) {
    var list = (config.web && config.web.phoneRequiredFor) || [];
    return list.indexOf(lang) !== -1 || (siteLang !== undefined && list.indexOf(siteLang) !== -1);
  }

  /**
   * Website reservation:
   * {requestId, kind:'web', lang (visit language ja/en/ko/de), siteLang (ja/en/ko), service, persons,
   *  date, start, name, age, shoe (services in shoeSizeFor), email, phone?,
   *  menus ([[ids], ...] one list per person, services with menus), note?, consent: true, website: '' (honeypot)}
   */
  function validateWebRequest(data, config) {
    var web = config.web;
    if (!(web && web.active)) return { ok: false, error: 'bad_kind' };
    var service = findById(webServices(config), data.service);
    if (!service) return { ok: false, error: 'bad_service' };
    var siteLang = data.siteLang === undefined ? data.lang : data.siteLang;
    if ((web.siteLangs || LANGS).indexOf(siteLang) === -1) siteLang = 'en';
    if (data.consent !== true) return { ok: false, error: 'no_consent' };
    var persons = data.persons === undefined ? 1 : data.persons;
    if (!isValidPersons(persons, service.peopleMax)) return { ok: false, error: 'bad_persons' };
    if (!isValidYmd(data.date)) return { ok: false, error: 'bad_date' };
    if (!isValidTime(data.start)) return { ok: false, error: 'bad_time' };
    if (typeof data.name !== 'string') return { ok: false, error: 'bad_name' };
    var name = validateName(data.name, web.nameMaxLength);
    if (!name.ok) return { ok: false, error: 'bad_name' };
    if ((web.ageRanges || []).indexOf(data.age) === -1) return { ok: false, error: 'bad_age' };
    var shoe = { ok: true, value: '' };
    if (asksShoeSize(config, service.id)) {
      shoe = validateShoeSize(data.shoe, web);
      if (!shoe.ok) return { ok: false, error: 'bad_shoe' };
    }
    var email = validateEmail(data.email, web.emailMaxLength);
    if (!email.ok) return { ok: false, error: 'bad_email' };
    var phone = validatePhone(data.phone, phoneRequired(config, data.lang, siteLang));
    if (!phone.ok) return { ok: false, error: 'bad_phone' };
    var menus = menusFor(config, service.id);
    var choice = [];
    if (menus.length) {
      var raw = data.menus;
      if (raw === undefined && typeof data.menu === 'string' && data.menu) {   // older page: one menu for everyone
        raw = []; for (var i = 0; i < persons; i++) raw.push([data.menu]);
      }
      var checked = validateMenuChoice(raw, menus, persons);
      if (!checked.ok) return { ok: false, error: 'bad_menu' };
      choice = checked.value;
    } else if ((data.menus !== undefined && !(Array.isArray(data.menus) && !data.menus.length)) || (data.menu !== undefined && data.menu !== '')) {
      return { ok: false, error: 'bad_menu' };
    }
    var note = cleanNote(data.note);
    if (Array.from(note).length > web.noteMaxLength) return { ok: false, error: 'bad_note' };
    var req = {
      kind: 'web', lang: data.lang, siteLang: siteLang, service: service.id, persons: persons,
      date: data.date, start: data.start, name: name.value, age: data.age, shoe: shoe.value,
      email: email.value, phone: phone.value, menus: choice, note: note,
      bot: typeof data.website === 'string' && data.website !== ''   // honeypot field filled in
    };
    return checkRequestId(data, req) || { ok: true, value: req };
  }

  /** Cancel link from the confirmation e-mail: {lang, kind:'webCancel', ref, token, confirm?} */
  function validateWebCancel(data, config) {
    if (!(config.web && config.web.active)) return { ok: false, error: 'bad_kind' };
    if (typeof data.ref !== 'string' || !EVENT_REF_PATTERN.test(data.ref)) return { ok: false, error: 'bad_ref' };
    if (typeof data.token !== 'string' || !TOKEN_PATTERN.test(data.token)) return { ok: false, error: 'bad_token' };
    var req = { kind: 'webCancel', lang: data.lang, ref: data.ref, token: data.token, confirm: data.confirm === true };
    return checkRequestId(data, req) || { ok: true, value: req };
  }

  /** Visitor of one of our companies: {lang, host, department, name, company?} */
  function validateVisitRequest(data, config) {
    var host = findCompany(config, data.host);
    if (!host) return { ok: false, error: 'bad_host' };
    var department = findDepartment(host, data.department);
    if (!department) return { ok: false, error: 'bad_department' };
    var companyRaw = data.company === undefined ? '' : data.company;
    if (typeof data.name !== 'string' || typeof companyRaw !== 'string') return { ok: false, error: 'bad_body' };
    var name = validateName(data.name, config.visitNameMaxLength);
    if (!name.ok) return { ok: false, error: 'bad_name' };
    var company = validateCompany(companyRaw, config.visitCompanyMaxLength, false);
    if (!company.ok) return { ok: false, error: 'bad_company' };
    var req = { kind: 'visit', lang: data.lang, host: host.id, department: department.id, name: name.value, company: company.value };
    return checkRequestId(data, req) || { ok: true, value: req };
  }

  /** {lang, carrier} or {lang, carrier: 'other', company} */
  function validateDeliveryRequest(data, config) {
    if (!deliveryActive(config)) return { ok: false, error: 'bad_kind' };
    var company;
    if (data.carrier === 'other') {
      if (!config.delivery.allowOther || typeof data.company !== 'string') return { ok: false, error: 'bad_company' };
      var c = validateCompany(data.company, config.delivery.companyMaxLength, true);
      if (!c.ok) return { ok: false, error: 'bad_company' };
      company = c.value;
    } else {
      var carrier = findCarrier(config, data.carrier);
      if (!carrier) return { ok: false, error: 'bad_carrier' };
      company = carrier.label;
    }
    var req = { kind: 'delivery', lang: data.lang, carrier: data.carrier, company: company };
    return checkRequestId(data, req) || { ok: true, value: req };
  }

  /**
   * {lang, service, type, name, persons, start?, date?, menus?}
   * menus: [[ids], ...] one list per person for services with menus ("now" / "later");
   * missing = the service's default length (older iPad versions).
   */
  function validateServiceRequest(data, config) {
    var service = findService(config, data.service);
    if (!service) return { ok: false, error: 'bad_service' };
    if (TYPES.indexOf(data.type) === -1 || service.types.indexOf(data.type) === -1) return { ok: false, error: 'bad_type' };

    if (typeof data.name !== 'string') return { ok: false, error: 'bad_name' };
    var name = validateName(data.name, config.nameMaxLength);
    if (!name.ok) return { ok: false, error: 'bad_name' };

    var persons = data.persons === undefined ? 1 : data.persons;
    if (!isValidPersons(persons, service.peopleMax)) return { ok: false, error: 'bad_persons' };

    var req = { kind: 'service', lang: data.lang, service: service.id, type: data.type, name: name.value, persons: persons };
    var menus = menusFor(config, service.id);
    if (data.menus !== undefined && data.type !== 'arrival' && !(Array.isArray(data.menus) && !data.menus.length)) {
      if (!menus.length) return { ok: false, error: 'bad_menu' };
      var choice = validateMenuChoice(data.menus, menus, persons);
      if (!choice.ok) return { ok: false, error: 'bad_menu' };
      req.menus = choice.value;
    }
    if (data.type === 'later') {
      if (!isValidTime(data.start)) return { ok: false, error: 'bad_time' };
      req.start = data.start;
      // optional booking day (default: today); the allowed range is checked by the backend
      if (data.date !== undefined) {
        if (!isValidYmd(data.date)) return { ok: false, error: 'bad_date' };
        req.date = data.date;
      }
    }
    return checkRequestId(data, req) || { ok: true, value: req };
  }

  /* ---------- texts for chat and calendar ---------- */

  function fill(template, values) {
    return template.replace(/\{(\w+)\}/g, function (m, key) {
      return values[key] === undefined ? m : String(values[key]);
    });
  }

  function serviceLabel(service, text) {
    return (text.serviceLabel && text.serviceLabel[service.id]) || service.name.ja;
  }

  function needsEscort(service, lang) {
    return (service.escortLanguages || []).indexOf(lang) !== -1;
  }

  /** "users/123" / "users/all" -> "<users/123>", anything else -> '' (never trust free text). */
  function mentionTag(value) {
    var v = typeof value === 'string' ? value.trim() : '';
    return MENTION_PATTERN.test(v) ? '<' + v + '>' : '';
  }

  /** Puts the @mentions (e.g. "<users/all>", "<users/123>") in the first line. */
  function withMentions(body, mentions) {
    var tags = [];
    (mentions || []).forEach(function (m) { if (m && tags.indexOf(m) === -1) tags.push(m); });
    return tags.length ? tags.join(' ') + '\n' + body : body;
  }

  /**
   * Service request. req: {lang, type, name, persons, start?, end?, mode?}
   * mode (only "now" with calendar check): 'now' = served right away, 'wait' = waiting area.
   */
  /** Japanese date for the chat: "本日" for today, otherwise e.g. "12/2（水）". */
  function chatDateLabel(date, today, text) {
    if (!date || date === today || !text.dateFormat) return text.dateToday || '';
    var p = dateParts(date);
    return fill(text.dateFormat, { m: p.m, d: p.d, w: (text.weekdays || [])[p.w] || '' });
  }

  function buildChatMessage(req, service, text, config) {
    var values = {
      service: serviceLabel(service, text),
      name: req.name,
      persons: req.persons,
      start: req.start,
      end: req.end,
      date: chatDateLabel(req.date, req.today, text),
      floor: service.waitFloor
    };
    var template = req.type === 'later' ? text.later
      : req.type === 'arrival' ? text.arrival
      : (req.mode === 'wait' && text.wait ? text.wait : text.now);
    var lines = [fill(template, values)];
    if (req.menus && req.menus.length && config) {
      lines.push(fill(text.webMenu, { menu: webMenuText(req, menusFor(config, service.id), text) }));
    }
    var note = needsEscort(service, req.lang) ? text.escortNote[req.lang] : text.infoNote[req.lang];
    if (note) lines.push(note);
    if (req.type === 'arrival') {
      if (text.arrivalFooter && service.waitFloor) lines.push(fill(text.arrivalFooter, values));
    } else if (req.type !== 'later' && req.start && req.end) {
      var booked = req.mode === 'wait' ? text.waitBooked : text.nowBooked;
      if (booked) lines.push(fill(booked, values));
    }
    return lines.join('\n');
  }

  /** Visitor. req: {lang, host, department, name, company} */
  function buildVisitMessage(req, host, department, text) {
    // general check-in (no department choice, e.g. YOKO): headline without department
    var company = (text.companyLabel && text.companyLabel[host.id]) || host.name;
    var lines = [department.general && text.visitGeneral
      ? fill(text.visitGeneral, { company: company })
      : fill(text.visit, { company: company, department: department.name.ja })];
    lines.push(fill(req.company ? text.visitorWithCompany : text.visitor, { name: req.name, company: req.company }));
    if (text.infoNote[req.lang]) lines.push(text.infoNote[req.lang]);
    if (department.other && text.visitOther) lines.push(text.visitOther);
    lines.push(fill(text.visitFooter, { floor: host.floor }));
    return lines.join('\n');
  }

  /** Delivery. req: {company} */
  function buildDeliveryMessage(req, text) {
    return fill(text.delivery, { company: req.company });
  }

  /** Menu text with the price estimate, e.g. "角質ケア＋たこ・魚の目ケア（目安 9,050円〜）". */
  function webMenuText(req, menus, text) {
    if (!req.menus || !req.menus.length) return text.none;
    return menuChoiceText(req.menus, text) + fill(text.menuPrice, { price: priceText(choiceTotals(req.menus, menus), text) });
  }

  /** Placeholder values of a website reservation (chat + calendar). */
  function webValues(req, service, text, config) {
    var menus = config ? menusFor(config, service.id) : [];
    return {
      service: serviceLabel(service, text),
      name: req.name,
      persons: req.persons,
      start: req.start,
      end: req.end,
      date: chatDateLabel(req.date, req.today, text),
      age: (text.ageLabel && text.ageLabel[req.age]) || req.age,
      shoe: !req.shoe ? text.none : req.shoe === 'unknown' ? text.shoeUnknown : req.shoe + 'cm',
      email: req.email,
      phone: req.phone || text.none,
      menu: webMenuText(req, menus, text),
      note: req.note || text.none,
      langName: text.langName[req.lang],
      langCode: req.lang.toUpperCase(),
      escort: needsEscort(service, req.lang) ? text.escortYes : text.escortNo
    };
  }

  /** Website reservation. req: validated web request + {end, today} */
  function buildWebMessage(req, service, text, config) {
    var v = webValues(req, service, text, config);
    var lines = [fill(text.web, v)];
    var note = needsEscort(service, req.lang) ? text.escortNote[req.lang] : text.infoNote[req.lang];
    if (note) lines.push(note);
    lines.push(fill(req.shoe ? text.webDetails : text.webDetailsNoShoe, v));
    if (req.menus && req.menus.length) lines.push(fill(text.webMenu, v));
    lines.push(fill(text.webContact, v));
    if (req.phone) lines.push(fill(text.webPhone, v));
    if (req.note) lines.push(fill(text.webNote, v));
    return lines.join('\n');
  }

  function buildWebEventDescription(req, service, text, config) {
    return fill(text.webEventDescription, webValues(req, service, text, config));
  }

  /** Cancellation via the e-mail link. info: {date, today, start, end, title} */
  function buildWebCancelMessage(info, text) {
    return fill(text.webCancel, {
      date: chatDateLabel(info.date, info.today, text), start: info.start, end: info.end, title: info.title
    });
  }

  /** Chat text for any validated request (without @mentions). */
  function buildRequestMessage(req, config, text) {
    if (req.kind === 'web') return buildWebMessage(req, findService(config, req.service), text, config);
    if (req.kind === 'visit') {
      var host = findCompany(config, req.host);
      return buildVisitMessage(req, host, findDepartment(host, req.department), text);
    }
    if (req.kind === 'delivery') return buildDeliveryMessage(req, text);
    return buildChatMessage(req, findService(config, req.service), text, config);
  }

  /** Script Property name whose value (users/<id>) is @mentioned for this request, or null. */
  function mentionPropertyFor(req, config) {
    if (req.kind === 'visit') {
      var d = findDepartment(findCompany(config, req.host), req.department);
      return (d && d.mentionProperty) || null;
    }
    if (req.kind === 'delivery') return (config.delivery && config.delivery.mentionProperty) || null;
    var s = findService(config, req.service);
    return (s && s.mentionProperty) || null;
  }

  /** Calendar title; {tag} marks same-day "now" / waiting-area entries. */
  function buildEventTitle(req, service, text) {
    var tagKey = req.kind === 'web' ? 'web' : req.type === 'later' ? 'later' : (req.mode || 'now');
    return fill(text.eventTitle, {
      tag: (text.eventTag && text.eventTag[tagKey]) || '',
      service: serviceLabel(service, text),
      name: req.name,
      persons: req.persons,
      langCode: req.lang.toUpperCase()
    });
  }

  function buildEventDescription(req, service, text, config) {
    var out = fill(text.eventDescription, {
      langName: text.langName[req.lang],
      langCode: req.lang.toUpperCase(),
      escort: needsEscort(service, req.lang) ? text.escortYes : text.escortNo
    });
    if (req.menus && req.menus.length && config) {
      out += '\n' + fill(text.webMenu, { menu: webMenuText(req, menusFor(config, service.id), text) });
    }
    return out;
  }

  return {
    LANGS: LANGS,
    TYPES: TYPES,
    DAY_MINUTES: DAY_MINUTES,
    parseHHMM: parseHHMM,
    formatHHMM: formatHHMM,
    isValidTime: isValidTime,
    ceilToStep: ceilToStep,
    isValidYmd: isValidYmd,
    addDays: addDays,
    daysBetween: daysBetween,
    weekdayOf: weekdayOf,
    dateParts: dateParts,
    holidayOf: holidayOf,
    holidayName: holidayName,
    isHolidayClosed: isHolidayClosed,
    localYmd: localYmd,
    isOpenWeekday: isOpenWeekday,
    dayOptions: dayOptions,
    computeWeek: computeWeek,
    chatDateLabel: chatDateLabel,
    activeServices: activeServices,
    findService: findService,
    findGroup: findGroup,
    activeCompanies: activeCompanies,
    findCompany: findCompany,
    activeDepartments: activeDepartments,
    findDepartment: findDepartment,
    deliveryActive: deliveryActive,
    findCarrier: findCarrier,
    isLanguageAvailable: isLanguageAvailable,
    isTileAvailable: isTileAvailable,
    fillTemplate: fill,
    slotFitsLanguage: slotFitsLanguage,
    languageWindows: languageWindows,
    filterDaysForLanguage: filterDaysForLanguage,
    webServices: webServices,
    cleanNote: cleanNote,
    normalizePhone: normalizePhone,
    validateEmail: validateEmail,
    validatePhone: validatePhone,
    validateShoeSize: validateShoeSize,
    phoneRequired: phoneRequired,
    buildWebMessage: buildWebMessage,
    buildWebEventDescription: buildWebEventDescription,
    menusFor: menusFor,
    asksShoeSize: asksShoeSize,
    formatMenuChoice: formatMenuChoice,
    parseMenuChoice: parseMenuChoice,
    validateMenuChoice: validateMenuChoice,
    pickMenu: pickMenu,
    menuTotals: menuTotals,
    choiceTotals: choiceTotals,
    bookingMinutes: bookingMinutes,
    menuChoiceText: menuChoiceText,
    priceText: priceText,
    buildWebCancelMessage: buildWebCancelMessage,
    durationFor: durationFor,
    subtractIntervals: subtractIntervals,
    computeFreeSlots: computeFreeSlots,
    computeTakenSlots: computeTakenSlots,
    isIntervalFree: isIntervalFree,
    decideNow: decideNow,
    normalizeName: normalizeName,
    validateName: validateName,
    validateCompany: validateCompany,
    isValidPersons: isValidPersons,
    validateRequest: validateRequest,
    needsEscort: needsEscort,
    mentionTag: mentionTag,
    withMentions: withMentions,
    mentionPropertyFor: mentionPropertyFor,
    buildChatMessage: buildChatMessage,
    buildVisitMessage: buildVisitMessage,
    buildDeliveryMessage: buildDeliveryMessage,
    buildRequestMessage: buildRequestMessage,
    buildEventTitle: buildEventTitle,
    buildEventDescription: buildEventDescription
  };
})();
