/*
 * Kiosk configuration – shared by frontend AND backend.
 *
 * This file is used twice:
 *   1. on GitHub Pages by the kiosk page,
 *   2. in the Apps Script project as "Config.gs" (copy the whole file).
 * After changing companies, services, opening blocks or durations, update BOTH
 * places (and create a new Apps Script deployment version).
 */
var KIOSK_CONFIG = {
  /* ---------- frontend ---------- */

  // The /exec URL of your Google Apps Script web app deployment.
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbzxjKWYb3OdZ38zxDIfHoY9lDvgDMGeZZFBdCv2Hn7xbwIcyCdRTUH37KR1IfNwkfJOlQ/exec',

  // true  = nothing is sent; slots are simulated locally with sample bookings,
  //         the chat message is printed to the console and the confirmation screen.
  // false = live mode (Apps Script backend + Google Calendar).
  dryRun: false,

  // Dry run only: simulate the time of day, e.g. '10:20' (null = real clock).
  dryRunClock: null,

  // How the kiosk talks to Apps Script:
  // 'auto'  = normal CORS fetch, falls back to JSONP if the response cannot be read
  // 'fetch' = CORS fetch only, 'jsonp' = JSONP only (see README)
  transport: 'auto',

  submitLockSeconds: 10,         // submit buttons stay locked after a successful request
  inactivityTimeoutSeconds: 45,  // back to the home screen after inactivity
  confirmationSeconds: 10,       // confirmation screen duration
  requestTimeoutSeconds: 15,     // network timeout
  reloadAfterHours: 12,          // reload while idle to pick up new versions (0 = off)

  // Languages that are not offered at certain times (iPad clock). The button is greyed out.
  // days: 0 = Sunday ... 6 = Saturday. German: the only German speaker is in on weekdays
  // 10:00–12:30 and 17:00–18:00 (leaves at 18:00, not in on Saturdays). en / ja / ko: always.
  languageAvailability: {
    de: {
      unavailable: [
        { days: [1, 2, 3, 4, 5], start: '12:30', end: '17:00' },
        { days: [1, 2, 3, 4, 5], start: '18:00', end: '24:00' },
        { days: [6], start: '00:00', end: '24:00' }
      ],
      note: 'Zurzeit nicht verfügbar · bitte English wählen'
    }
  },

  // Menu tiles that are not offered at certain times (iPad clock): the tile is greyed out
  // with the text tileClosed (i18n.js). After 18:00 on weekdays and on Saturdays only ZEPHI
  // (insoles + foot care) is in, so Yoko, WYS, the photo studio and deliveries are closed.
  // except: tile ids that stay open (company, group or service id, or 'delivery').
  tileAvailability: {
    unavailable: [
      { days: [1, 2, 3, 4, 5], start: '18:00', end: '24:00' },
      { days: [6], start: '00:00', end: '24:00' }
    ],
    except: ['zephi']
  },

  /* ---------- shared (frontend + backend) ---------- */

  timeZone: 'Asia/Tokyo',  // must match appsscript.json
  slotStepMinutes: 15,     // first slot of a free interval starts on this grid (rounded up)
  slotLeadMinutes: 15,     // slots start at least this many minutes from now
  maxSlots: 20,            // max. number of slots offered per day (30-min care on a free day: 17)
  bookingDays: 7,          // "later" bookings: today + the next 6 days
  nameMaxLength: 30,       // last name for service requests
  duplicateWindowSeconds: 30,  // the same request within this window is ignored

  /*
   * Official website (ZEPHI_WEBSITE/): online reservations for services with web: true.
   * Same calendar and same slot rules as the kiosk, but bookable further ahead and with
   * contact details. A copy of this file lives in ZEPHI_WEBSITE/js/shared/ (sync-shared.sh).
   */
  web: {
    active: true,
    bookingDays: 61,                 // today + 60 days ("two months in advance"); the kiosk keeps bookingDays
    slotLeadMinutes: 60,             // online bookings for today start at least 60 min from now
    siteUrl: 'https://zephi.jp',     // needed for the cancel link in the e-mail
    replyTo: 'info@yoko.co.jp',      // address customers reach when they reply to the confirmation e-mail (for now: Yoko)
    confirmationEmail: true,         // confirmation e-mail (Apps Script MailApp) in the site language
    respectLanguageAvailability: true, // German visits only when a German speaker is in (languageAvailability)
    siteLangs: ['ja', 'en', 'ko'],   // languages of the website itself (visit languages: ja/en/ko/de)
    nameMaxLength: 50,               // full name
    emailMaxLength: 254,
    noteMaxLength: 300,
    phoneRequiredFor: ['ja'],        // visit or site language that makes the phone number required
    ageRanges: ['minor', '20-40', '40-60', '60+'],   // labels: CHAT_TEXT.ageLabel and the website texts
    shoeSizeFor: ['insole'],         // services that ask for the shoe size (foot care does not)
    shoeSizeMin: 13,                 // shoe size in cm (Japanese sizes), 0.5 steps, or 'unknown'
    shoeSizeMax: 32
  },

  /*
   * Menu after the language selection (tiles in this order):
   *   companies (top row) -> service groups / services (middle) -> delivery (bottom, wide)
   *
   * Every request ends up in ONE Google Chat space (Script Property WEBHOOK_URL).
   * mentionProperty (optional) = Script Property with "users/<id>" of the person
   * in charge, who is then @mentioned in addition to @all.
   */

  // Our companies: visitors usually have an appointment. They choose the
  // department and enter their name; the team gets a chat message (no calendar).
  companies: [
    {
      id: 'yoko',
      active: true,
      name: 'Yoko Co., Ltd.',
      logo: 'icons/yoko-logo.png',
      floor: 3,                                  // "please come to the 3rd floor"
      // Clients usually have an appointment: just a check-in with the name, no department choice
      // (with only one entry the department screen is skipped).
      departments: [
        { id: 'general', general: true, name: { ja: '受付', en: 'Check-in', ko: '방문 접수', de: 'Anmeldung' }, mentionProperty: 'MENTION_YOKO' }
      ]
    },
    {
      id: 'wys',
      active: true,
      name: 'WYS Relation Co., Ltd.',
      logo: 'icons/wys-logo.png',
      floor: 3,
      departments: [
        { id: 'management', name: { ja: 'マネジメント事業部', en: 'Management Business Department', ko: '매니지먼트 사업부', de: 'Management' }, mentionProperty: 'MENTION_WYS_MANAGEMENT' },
        { id: 'casting', name: { ja: 'キャスティング事業部', en: 'Casting Business Department', ko: '캐스팅 사업부', de: 'Casting' }, mentionProperty: 'MENTION_WYS_CASTING' },
        { id: 'other', other: true, name: { ja: 'その他', en: 'Other', ko: '기타', de: 'Sonstiges' }, mentionProperty: 'MENTION_WYS_OTHER' }
      ]
    }
  ],
  visitNameMaxLength: 50,     // full name of a visitor
  visitCompanyMaxLength: 60,  // visitor's company (optional)

  // Groups combine several services into one tile (e.g. ZEPHI = insoles + foot care).
  serviceGroups: [
    {
      id: 'zephi',
      logo: 'icons/zephi-logo.png',           // wordmark from the ZEPHI logo proposal (PDF)
      title: 'ZEPHI',
      name: { ja: 'カスタムインソール / フットケア', en: 'Custom Insoles / Foot Care', ko: '맞춤 인솔 / 풋케어', de: 'Custom Einlegesohlen / Fußpflege' }
    }
  ],

  // Bookable services. Services with the same calendarProperty share one calendar
  // (insoles and foot care: one person is in charge of both).
  services: [
    {
      id: 'insole',
      active: true,
      group: 'zephi',
      icon: 'insole',                         // key in icons.js (an emoji also works)
      logo: 'icons/zephi-logo.png',           // shown on the ZEPHI choice and booking screen
      name: { ja: 'カスタムインソール', en: 'Custom Insoles', ko: '맞춤 인솔', de: 'Custom Einlegesohlen' },
      calendarProperty: 'CAL_ID_INSOLE',      // Script Property holding the calendar ID
      mentionProperty: 'MENTION_ZEPHI',
      baseMinutes: 45,
      extraMinutesPerPerson: 15,              // duration = base + extra * (persons - 1)
      peopleMax: 5,
      // ZEPHI is open 10:00–20:00 without a lunch break. lastStart: the last appointment
      // starts at 19:00 at the latest (not 19:15) and may run until 20:00.
      // With a lunch break: two blocks, e.g. { start: '10:00', end: '12:00' } and
      // { start: '13:00', end: '20:00', lastStart: '19:00' }.
      openingBlocks: [
        { start: '10:00', end: '20:00', lastStart: '19:00' }
      ],
      openWeekdays: [1, 2, 3, 4, 5, 6],       // 0 = Sunday ... 6 = Saturday (Mon–Sat)
      // Japanese public holidays are closed (worked out in logic.js, nothing to enter each year).
      // The booking screens show them in red with their name. To open on a holiday anyway,
      // add its date, e.g. holidayOpenDates: ['2027-05-03'].
      closedOnHolidays: true,
      holidayOpenDates: [],
      // allowed request types: now = staff come right away, later = book a time,
      // arrival = "I have a reservation" (booked online or earlier on the kiosk)
      types: ['now', 'later', 'arrival'],
      web: true,                              // bookable on the official website
      escortLanguages: ['en', 'de'],          // languages that need an interpreter escort
      // "Request now" checks the calendar: free -> served right away; someone is being
      // served and the next slot is free -> waiting area on waitFloor; otherwise -> book
      // another time. The time is entered in the calendar.
      nowCheck: true,
      waitFloor: 2
    },
    {
      id: 'footcare',
      active: true,
      group: 'zephi',
      icon: 'footcare',
      logo: 'icons/zephi-care-logo.png',      // "ZEPHI | Care"
      name: { ja: 'フットケア', en: 'Foot Care', ko: '풋케어', de: 'Fußpflege' },
      calendarProperty: 'CAL_ID_INSOLE',      // same calendar as the insoles
      mentionProperty: 'MENTION_ZEPHI',
      baseMinutes: 60,                        // without a menu choice (e.g. "next free times"): 1 hour
      extraMinutesPerPerson: 60,              // each further person +1 hour (set 0 for a fixed hour)
      peopleMax: 3,
      openingBlocks: [                        // same hours as the insoles
        { start: '10:00', end: '20:00', lastStart: '19:00' }
      ],
      openWeekdays: [1, 2, 3, 4, 5, 6],       // 0 = Sunday ... 6 = Saturday (Mon–Sat)
      closedOnHolidays: true,                 // like the insoles
      holidayOpenDates: [],
      types: ['now', 'later', 'arrival'],
      web: true,
      escortLanguages: ['en', 'de'],
      nowCheck: true,
      waitFloor: 2,
      /*
       * Menus, chosen per person on the iPad and on the website (one or more each). They set the
       * length of "now" and "later" (instead of baseMinutes/extraMinutesPerPerson):
       * minutes = time blocked in the calendar, price = yen incl. tax (from: "from" price).
       * withMenu: other minutes/price when booked together with that menu.
       * alone: cannot be combined.
       * variantOf: the same treatment at another price (first visit / from the 2nd visit);
       * a person picks one of the two, and ticking one unticks the other.
       * Labels: CHAT_TEXT.menuLabel, WEB_MAIL[lang].menuLabel, i18n.js (careMenus)
       * and the website texts (menus, careNotes in ZEPHI_WEBSITE/js/i18n.js).
       */
      menus: [
        { id: 'ingrown', minutes: 60, price: 15000 },   // first visit, per toe (fixed price)
        { id: 'ingrownRepeat', minutes: 60, price: 8000, variantOf: 'ingrown' },   // from the 2nd visit, per toe (fixed price)
        { id: 'hardskin', minutes: 60, price: 7400, from: true },
        { id: 'callus', minutes: 60, price: 5800,
          withMenu: { hardskin: { minutes: 15, price: 1650 } } },   // added to hard-skin care: +15 min / 1,650 yen
        { id: 'toenail', minutes: 30, price: 4500, from: true },
        { id: 'undecided', minutes: 60, price: 0, alone: true }     // advice first, price on the day
      ]
    },
    {
      id: 'studio',
      active: true,
      icon: 'studio',
      wordmark: 'PHOTO STUDIO',               // shown next to the logo on the menu tile
      name: { ja: 'フォトスタジオ', en: 'Photo Studio', ko: '포토 스튜디오', de: 'Fotostudio' },
      calendarProperty: 'CAL_ID_STUDIO',
      mentionProperty: 'MENTION_STUDIO',
      baseMinutes: 30,
      extraMinutesPerPerson: 0,
      peopleMax: 5,
      openingBlocks: [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '18:00' }
      ],
      openWeekdays: [1, 2, 3, 4, 5],          // 0 = Sunday ... 6 = Saturday (Mon–Fri)
      types: ['now', 'later'],
      escortLanguages: ['en', 'de']
    }
  ],

  // Parcel / delivery services: tap the company on arrival -> greeting on the screen
  // (deliveryGreeting in i18n.js) and an information message in the chat. Nobody comes down.
  delivery: {
    active: true,
    icon: 'parcel',
    mentionProperty: 'MENTION_DELIVERY',
    allowOther: true,             // "other company" with free text
    companyMaxLength: 40,
    carriers: [
      { id: 'yamato', label: 'ヤマト運輸', sub: 'Yamato Transport' },
      { id: 'sagawa', label: '佐川急便', sub: 'Sagawa Express' },
      { id: 'japanpost', label: '日本郵便', sub: 'Japan Post' },
      { id: 'seino', label: '西濃運輸', sub: 'Seino' },
      { id: 'fukuyama', label: '福山通運', sub: 'Fukuyama' },
      { id: 'amazon', label: 'Amazon', sub: '' },
      { id: 'dhl', label: 'DHL', sub: '' },
      { id: 'fedex', label: 'FedEx', sub: '' },
      { id: 'ups', label: 'UPS', sub: '' }
    ]
  },

  // Dry run only: sample bookings per calendar (busy intervals, HH:MM).
  dryRunBookings: {
    CAL_ID_INSOLE: [{ start: '10:00', end: '10:45' }, { start: '14:00', end: '15:15' }],
    CAL_ID_STUDIO: [{ start: '09:30', end: '10:00' }, { start: '13:00', end: '14:30' }, { start: '16:00', end: '16:30' }]
  },

  // Chat texts for the DRY-RUN PREVIEW ONLY. The real texts are CHAT_TEXT in
  // apps-script/Code.gs – keep both identical (a test checks this).
  chatTextPreview: {
    everyone: '<users/all>',
    now: '*🔔 お客様がいらっしゃいました｜{service}*\n{name}様（{persons}名）',
    later: '*🕒 ご予約が入りました｜{service}｜{date} {start}–{end}*\n{name}様（{persons}名）',
    dateToday: '本日',
    dateFormat: '{m}/{d}（{w}）',
    weekdays: ['日', '月', '火', '水', '木', '金', '土'],
    nowBooked: '🗓 {start}–{end} でカレンダーに登録しました',
    wait: '*⏳ 待合室でお待ちいただいています｜{service}*\n{name}様（{persons}名）',
    waitBooked: '→ {floor}階の待合室にご案内しました。次の枠 {start}–{end} をカレンダーに登録済みです。',
    serviceLabel: { insole: '👟 ZEPHI インソール', footcare: '🦶 ZEPHI フットケア', studio: '📸 フォトスタジオ' },
    escortNote: {
      en: '🇬🇧 英語の同行が必要です',
      de: '🇩🇪 ドイツ語の同行が必要です',
      ko: '🇰🇷 韓国語の同行が必要です'
    },
    infoNote: {
      en: '🇬🇧 英語のお客様',
      de: '🇩🇪 ドイツ語のお客様',
      ko: '🇰🇷 韓国語のお客様（対応可能）'
    },
    eventTitle: '{tag}{service}｜{name}様（{persons}名）{langCode}',
    eventTag: { later: '', now: '【当日】', wait: '【待合室】', web: '【WEB】' },
    eventDescription: '言語: {langName}（{langCode}）\n同行: {escort}',
    escortYes: '必要',
    escortNo: '不要',
    langName: { ja: '日本語', en: '英語', ko: '韓国語', de: 'ドイツ語' },
    visit: '*🏢 来客です｜{company}｜{department}*',
    visitGeneral: '*🏢 来客です｜{company}*',
    visitor: '{name}様',
    visitorWithCompany: '{name}様（{company}）',
    visitOther: '⚠️ 担当部署が未定です。どなたか対応をお願いします。',
    visitFooter: '→ {floor}階へご案内しました。担当の方は対応をお願いします。',
    companyLabel: { yoko: 'YOKO', wys: 'WYS Relation' },
    delivery: '*📦 配達業者が到着しました｜{company}*',
    arrival: '*📅 ご予約のお客様が到着しました｜{service}*\n{name}様（{persons}名）',
    arrivalFooter: '→ {floor}階の待合室にご案内しました。',
    web: '*🌐 Webからご予約が入りました｜{service}｜{date} {start}–{end}*\n{name}様（{persons}名）',
    webDetails: '年代: {age}／靴のサイズ: {shoe}',
    webDetailsNoShoe: '年代: {age}',
    webMenu: '希望メニュー: {menu}',
    menuJoin: '＋',
    menuPerson: '{n}人目 {menus}',
    menuPersonSep: '／',
    menuPrice: '（目安 {price}）',
    yen: '{yen}円',
    yenFrom: '{yen}円〜',
    yenOpen: '料金は当日',
    webContact: '✉️ {email}',
    webPhone: '☎️ {phone}',
    webNote: '📝 {note}',
    webCancel: '*❌ Webのご予約がキャンセルされました｜{date} {start}–{end}*\n{title}',
    webEventDescription: '言語: {langName}（{langCode}）\n同行: {escort}\n年代: {age}\n靴のサイズ: {shoe}\nメール: {email}\n電話: {phone}\n希望メニュー: {menu}\nメモ: {note}\n— Webサイトからのご予約',
    shoeUnknown: '不明',
    none: '—',
    ageLabel: { minor: '19歳以下', '20-40': '20〜39歳', '40-60': '40〜59歳', '60+': '60歳以上' },
    menuLabel: { ingrown: '巻き爪ケア（初回）', ingrownRepeat: '巻き爪ケア（2回目以降）', hardskin: '角質ケア', callus: 'たこ・魚の目ケア', toenail: '足爪ケア', heel: '体験角質ケア', undecided: '未定・相談したい' }
  }
};
