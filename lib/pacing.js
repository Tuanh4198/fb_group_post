/* Nhịp chạy "như người thật" dùng chung cho MỌI lượt tự động: đăng bài, tìm nhóm, đánh giá nhóm, tham gia nhóm.
 *  - Chế độ có sẵn: An toàn (mặc định), Vừa, Nhanh, Tuỳ chỉnh.
 *  - Khoảng chờ không đều (log-normal lệch phải + thỉnh thoảng nghỉ lâu hơn), không bao giờ lặp lại y hệt.
 *  - Nghỉ giải lao sau mỗi 3–6 thao tác, chỉ chạy trong khung giờ, giới hạn theo ngày (tăng dần cho tài khoản mới),
 *    giãn cách giữa các lượt cùng loại và giữa lượt đăng bài <-> lượt tham gia nhóm.
 *  - Kế hoạch gõ phím "như người" (chia 1–6 ký tự, giới hạn tổng thời gian) cho content script.
 * Dùng được trong service worker (importScripts), dashboard và Node (test). Mọi hàm nhận rng/now để test được. */
(function (root) {
  'use strict';

  const SEC = 1000;
  const MIN = 60 * SEC;
  const DAY = 24 * 60 * MIN;
  const TYPES = ['post', 'join', 'search', 'review', 'friend', 'unfriend', 'leave_group', 'cancel_join', 'cancel_request', 'accept_request'];
  const TYPE_LABEL = { post: 'bài đăng', join: 'nhóm tham gia', search: 'lượt tìm', review: 'nhóm đánh giá', friend: 'lời mời kết bạn', unfriend: 'lượt huỷ kết bạn', leave_group: 'nhóm rời', cancel_join: 'yêu cầu tham gia huỷ', cancel_request: 'lời mời đã gửi huỷ', accept_request: 'lời mời nhận được xử lý' };
  const TYPE_UNIT = { post: 'bài', join: 'nhóm', search: 'từ khoá', review: 'nhóm', friend: 'người', unfriend: 'người', leave_group: 'nhóm', cancel_join: 'nhóm', cancel_request: 'người', accept_request: 'người' };

  // ------------------------------------------------------------ chế độ có sẵn
  // gaps: giây giữa 2 thao tác cùng loại; light: giây khi không có thao tác thật (vd nhóm đã tham gia từ trước)
  // breakEvery: nghỉ giải lao sau N thao tác (ngẫu nhiên trong khoảng); breakLen: giây nghỉ giải lao
  // runGap: phút tối thiểu từ thao tác cuối của cùng loại tới lượt mới; crossCool: phút giãn cách đăng bài <-> tham gia nhóm
  const PRESETS = {
    safe: {
      label: 'An toàn', icon: 'lock',
      gaps: { post: [120, 300], join: [120, 300], search: [45, 120], review: [30, 90], friend: [90, 240], unfriend: [60, 180], leave_group: [60, 180], cancel_join: [45, 150], cancel_request: [30, 90], accept_request: [30, 90] }, light: [8, 20],
      breaksOn: true, breakEvery: [3, 5], breakLen: [600, 1500], longChance: 0.15, longMult: [1.5, 2.5],
      hoursOn: true, hours: { start: '07:30', end: '22:00' },
      caps: { post: 20, join: 10, search: 30, review: 40, friend: 40, unfriend: 30, leave_group: 20, cancel_join: 20, cancel_request: 40, accept_request: 40 },
      runGap: { post: 30, join: 45, search: 10, review: 10, friend: 90, unfriend: 60, leave_group: 60, cancel_join: 30, cancel_request: 30, accept_request: 30 }, crossCool: [20, 40],
      // kết bạn: số lời mời mỗi lượt, nghỉ giải lao riêng, giới hạn tuần, đọc trang 2–6 giây, tài khoản mới bắt đầu ~15/ngày
      friend: { perRun: [10, 15], breakEvery: [4, 6], breakLen: [480, 900], weekCap: 200, read: [2, 6], rampMin: 15 }
    },
    medium: {
      label: 'Vừa', icon: 'gauge',
      gaps: { post: [60, 180], join: [60, 180], search: [25, 70], review: [15, 45], friend: [60, 150], unfriend: [45, 120], leave_group: [45, 120], cancel_join: [30, 90], cancel_request: [20, 60], accept_request: [20, 60] }, light: [6, 15],
      breaksOn: true, breakEvery: [4, 6], breakLen: [300, 900], longChance: 0.15, longMult: [1.5, 2.5],
      hoursOn: true, hours: { start: '07:00', end: '23:00' },
      caps: { post: 35, join: 20, search: 60, review: 80, friend: 60, unfriend: 50, leave_group: 35, cancel_join: 35, cancel_request: 60, accept_request: 60 },
      runGap: { post: 15, join: 30, search: 5, review: 5, friend: 60, unfriend: 45, leave_group: 45, cancel_join: 20, cancel_request: 20, accept_request: 20 }, crossCool: [15, 30],
      friend: { perRun: [15, 20], breakEvery: [5, 7], breakLen: [300, 600], weekCap: 300, read: [2, 5], rampMin: 20 }
    },
    fast: {
      label: 'Nhanh', icon: 'forward', warn: 'Dễ bị Facebook giới hạn tính năng đăng bài / tham gia nhóm – chỉ dùng cho tài khoản lâu năm, hoạt động đều.',
      gaps: { post: [30, 90], join: [30, 90], search: [10, 30], review: [8, 20], friend: [40, 100], unfriend: [30, 90], leave_group: [30, 90], cancel_join: [20, 60], cancel_request: [15, 45], accept_request: [15, 45] }, light: [5, 12],
      breaksOn: true, breakEvery: [5, 6], breakLen: [180, 480], longChance: 0.12, longMult: [1.5, 2.5],
      hoursOn: true, hours: { start: '06:00', end: '24:00' },
      caps: { post: 50, join: 30, search: 100, review: 120, friend: 80, unfriend: 80, leave_group: 50, cancel_join: 50, cancel_request: 80, accept_request: 80 },
      runGap: { post: 5, join: 15, search: 0, review: 0, friend: 30, unfriend: 30, leave_group: 30, cancel_join: 10, cancel_request: 10, accept_request: 10 }, crossCool: [10, 20],
      friend: { perRun: [20, 25], breakEvery: [5, 8], breakLen: [240, 480], weekCap: 400, read: [2, 4], rampMin: 25 }
    }
  };
  const CUSTOM_DEFAULT = JSON.parse(JSON.stringify(Object.assign({}, PRESETS.medium, { label: 'Tuỳ chỉnh', icon: 'reset' })));
  const PRESET_ORDER = ['safe', 'medium', 'fast', 'custom'];

  const DEFAULTS = {
    v: 1,
    preset: 'safe',
    custom: CUSTOM_DEFAULT,
    typing: true,             // "Gõ như người" cho bài đăng
    typingMaxChars: 800,      // bài dài hơn -> dán
    searchTyping: true,       // đôi khi gõ từ khoá vào ô tìm kiếm thay vì mở thẳng link tìm kiếm
    searchTypingChance: 0.5,
    shuffle: true,            // xáo trộn thứ tự nhóm khi tham gia / đánh giá
    readPause: true,          // cuộn & dừng đọc 3–10 giây trước khi thao tác trên trang nhóm
    rampUp: false,            // "Tài khoản mới/ít hoạt động": giới hạn tăng dần trong 7 ngày
    autoCloseWindow: true,    // tự đóng cửa sổ chạy nền (do tiện ích mở) khi lượt chạy xong
    rampStart: null
  };
  const READ_PAUSE = [3000, 10000];
  const STEP_PAUSE = [300, 1500];
  // cài đặt chờ cũ (trước v1.4.0) và giá trị mặc định cũ – dùng để di trú
  const OLD_DEFAULTS = { delayMin: 60, delayMax: 150, joinDelayMin: 60, joinDelayMax: 150, kwDelayMin: 8, kwDelayMax: 20 };

  // ------------------------------------------------------------ tiện ích
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { const n = Number(v); return isFinite(n) ? n : d; }
  function clampN(v, lo, hi, d) { return Math.min(hi, Math.max(lo, num(v, d))); }
  function uniform(a, b, rng) { return a + (rng || Math.random)() * (b - a); }
  function randInt(a, b, rng) { a = Math.ceil(a); b = Math.floor(b); if (b < a) b = a; return a + Math.floor((rng || Math.random)() * (b - a + 1)); }
  function normal(rng) {
    rng = rng || Math.random;
    let u = 0;
    while (u <= 1e-12) u = rng();
    const v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function pair(v, d, lo, hi) {
    const a = Array.isArray(v) ? v : d;
    const x = clampN(a[0], lo, hi, d[0]);
    const y = clampN(a[1], lo, hi, d[1]);
    return [Math.min(x, y), Math.max(x, y)];
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ------------------------------------------------------------ khoảng chờ không đều
  /** Lấy 1 khoảng chờ (ms) quanh khoảng [min,max] giây: phân phối log-normal (lệch phải, đỉnh gần trung bình nhân),
   *  thỉnh thoảng (longChance) nghỉ lâu hơn x longMult, luôn có lệch mili-giây, và khác khoảng chờ trước (last) ít nhất ~1,5 giây.
   *  -> { ms, long } */
  function sampleDelay(range, o) {
    o = o || {};
    const rng = o.rng || Math.random;
    let lo = Math.max(1, num(range && range[0], 1)) * SEC;
    let hi = Math.max(lo / SEC, num(range && range[1], lo / SEC)) * SEC;
    if (hi < lo) { const t = lo; lo = hi; hi = t; }
    let x;
    if (hi - lo < 1) x = lo;
    else {
      const mu = (Math.log(lo) + Math.log(hi)) / 2;
      const sigma = Math.max(0.05, (Math.log(hi) - Math.log(lo)) / 3.3);
      for (let i = 0; i < 6; i++) {
        x = Math.exp(mu + sigma * normal(rng));
        if (x >= lo && x <= hi) break;
      }
      if (!(x >= lo && x <= hi)) x = lo + rng() * (hi - lo); // hiếm: lấy đều trong khoảng
    }
    const longChance = o.longChance == null ? 0 : o.longChance;
    const lm = o.longMult || [1.5, 2.5];
    const long = longChance > 0 && rng() < longChance;
    if (long) x *= uniform(lm[0], lm[1], rng);
    const top = long ? hi * lm[1] : hi;
    // lệch mili-giây: không bao giờ là số giây tròn
    x += (rng() - 0.5) * Math.min(2 * SEC, 0.04 * x);
    x = Math.min(top, Math.max(lo, x));
    // khác khoảng chờ trước ít nhất ~1,5 giây (khi khoảng cho phép)
    const last = o.last;
    if (last != null && Math.abs(x - last) < 1500 && top - lo > 3000) {
      const step = 1500 + rng() * 1500;
      const up = last + step; const down = last - step;
      if (x >= last) x = up <= top ? up : (down >= lo ? down : x);
      else x = down >= lo ? down : (up <= top ? up : x);
    }
    return { ms: Math.round(x), long: long };
  }

  // ------------------------------------------------------------ khung giờ hoạt động
  function parseHM(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m) return null;
    const h = +m[1]; const mi = +m[2];
    if (h > 24 || mi > 59 || (h === 24 && mi)) return null;
    return h * 60 + mi;
  }
  function fmtHM(mins) { return Math.floor(mins / 60) + ':' + pad(mins % 60); }
  function minutesOf(ts) { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; }
  function atMinutes(ts, mins, addDays) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    if (addDays) d.setDate(d.getDate() + addDays);
    d.setMinutes(mins);
    return d.getTime();
  }
  /** Đang trong khung giờ? hours = { start: 'HH:MM', end: 'HH:MM' } (end có thể qua nửa đêm; start = end -> luôn mở). */
  function inWindow(ts, hours) {
    const s = parseHM(hours && hours.start); const e = parseHM(hours && hours.end);
    if (s == null || e == null || s === e || (s === 0 && e === 1440)) return true;
    const m = minutesOf(ts);
    return s < e ? (m >= s && m < e) : (m >= s || m < e);
  }
  /** Lần mở khung giờ tiếp theo SAU ts, cộng ngẫu nhiên 0–jitterMin phút (mặc định 15) để không bắt đầu đúng giờ tròn. */
  function nextWindowStart(ts, hours, rng, jitterMin) {
    const s = parseHM(hours && hours.start);
    if (s == null) return ts;
    let t = atMinutes(ts, s, 0);
    if (t <= ts) t = atMinutes(ts, s, 1);
    const j = (jitterMin == null ? 15 : jitterMin) * MIN;
    return t + Math.floor((rng || Math.random)() * j);
  }
  /** Thời điểm đóng khung giờ hiện tại (ts phải nằm trong khung) – null nếu luôn mở. */
  function windowEnd(ts, hours) {
    const s = parseHM(hours && hours.start); const e = parseHM(hours && hours.end);
    if (s == null || e == null || s === e || (s === 0 && e === 1440)) return null;
    let t = atMinutes(ts, e, 0);
    if (t <= ts) t = atMinutes(ts, e, 1);
    return t;
  }

  // ------------------------------------------------------------ cài đặt
  function normalizePreset(p, base) {
    p = p && typeof p === 'object' ? p : {};
    base = base || CUSTOM_DEFAULT;
    const out = { label: 'Tuỳ chỉnh', icon: 'reset', gaps: {}, caps: {}, runGap: {} };
    const M = PRESETS.medium;
    TYPES.forEach(function (t) {
      const bg = base.gaps && base.gaps[t] || M.gaps[t];
      const bc = base.caps && base.caps[t] != null ? base.caps[t] : M.caps[t];
      const br = base.runGap && base.runGap[t] != null ? base.runGap[t] : M.runGap[t];
      out.gaps[t] = pair(p.gaps && p.gaps[t], bg, 3, 6 * 3600);
      out.caps[t] = Math.round(clampN(p.caps && p.caps[t], 1, 1000, bc));
      out.runGap[t] = Math.round(clampN(p.runGap && p.runGap[t], 0, 24 * 60, br));
    });
    out.light = pair(p.light, base.light, 2, 600);
    out.breaksOn = p.breaksOn == null ? base.breaksOn : !!p.breaksOn;
    out.breakEvery = pair(p.breakEvery, base.breakEvery, 1, 50).map(Math.round);
    out.breakLen = pair(p.breakLen, base.breakLen, 30, 4 * 3600);
    out.longChance = clampN(p.longChance, 0, 0.5, base.longChance);
    out.longMult = pair(p.longMult, base.longMult, 1, 5);
    out.hoursOn = p.hoursOn == null ? base.hoursOn : !!p.hoursOn;
    const hs = p.hours && parseHM(p.hours.start) != null ? p.hours.start : base.hours.start;
    const he = p.hours && parseHM(p.hours.end) != null ? p.hours.end : base.hours.end;
    out.hours = { start: hs, end: he };
    out.crossCool = pair(p.crossCool, base.crossCool, 0, 24 * 60);
    const pf = p.friend || {}; const bf = base.friend || PRESETS.medium.friend;
    out.friend = {
      perRun: pair(pf.perRun, bf.perRun, 1, 100).map(Math.round),
      breakEvery: pair(pf.breakEvery, bf.breakEvery, 1, 50).map(Math.round),
      breakLen: pair(pf.breakLen, bf.breakLen, 30, 4 * 3600),
      weekCap: Math.round(clampN(pf.weekCap, 1, 5000, bf.weekCap)),
      read: pair(pf.read, bf.read, 1, 60),
      rampMin: Math.round(clampN(pf.rampMin, 1, 1000, bf.rampMin))
    };
    return out;
  }
  /** Chuẩn hoá cài đặt đã lưu (chrome.storage.local["pacing"]). */
  function normalize(s) {
    s = s && typeof s === 'object' ? s : {};
    const out = Object.assign({}, DEFAULTS, s);
    out.v = 1;
    out.preset = PRESET_ORDER.indexOf(s.preset) >= 0 ? s.preset : 'safe';
    out.custom = normalizePreset(s.custom, CUSTOM_DEFAULT);
    out.typing = s.typing == null ? DEFAULTS.typing : !!s.typing;
    out.typingMaxChars = Math.round(clampN(s.typingMaxChars, 50, 5000, DEFAULTS.typingMaxChars));
    out.searchTyping = s.searchTyping == null ? DEFAULTS.searchTyping : !!s.searchTyping;
    out.searchTypingChance = clampN(s.searchTypingChance, 0, 1, DEFAULTS.searchTypingChance);
    out.shuffle = s.shuffle == null ? DEFAULTS.shuffle : !!s.shuffle;
    out.readPause = s.readPause == null ? DEFAULTS.readPause : !!s.readPause;
    out.rampUp = !!s.rampUp;
    out.autoCloseWindow = s.autoCloseWindow == null ? DEFAULTS.autoCloseWindow : !!s.autoCloseWindow;
    out.rampStart = out.rampUp && isFinite(Number(s.rampStart)) && Number(s.rampStart) > 0 ? Number(s.rampStart) : (out.rampUp ? Date.now() : null);
    return out;
  }

  /** Di trú: chưa có cài đặt nhịp chạy -> tạo mới. Khoảng chờ cũ (đăng bài, tìm, tham gia) được chuyển vào "Tuỳ chỉnh";
   *  nếu người dùng từng đổi khỏi mặc định cũ thì chọn sẵn "Tuỳ chỉnh", ngược lại dùng "An toàn".
   *  -> { pacing, changed } */
  function migrate(stored, settings, finderSettings) {
    if (stored && typeof stored === 'object' && stored.v) {
      const n = normalize(stored);
      return { pacing: n, changed: JSON.stringify(n) !== JSON.stringify(stored) };
    }
    const st = settings || {};
    const fs = finderSettings || {};
    const has = function (o, k) { return o[k] != null && isFinite(Number(o[k])); };
    const old = {
      post: [has(st, 'delayMin') ? +st.delayMin : OLD_DEFAULTS.delayMin, has(st, 'delayMax') ? +st.delayMax : OLD_DEFAULTS.delayMax],
      join: [has(fs, 'joinDelayMin') ? +fs.joinDelayMin : OLD_DEFAULTS.joinDelayMin, has(fs, 'joinDelayMax') ? +fs.joinDelayMax : OLD_DEFAULTS.joinDelayMax],
      search: [has(fs, 'kwDelayMin') ? +fs.kwDelayMin : OLD_DEFAULTS.kwDelayMin, has(fs, 'kwDelayMax') ? +fs.kwDelayMax : OLD_DEFAULTS.kwDelayMax]
    };
    const customized = old.post[0] !== OLD_DEFAULTS.delayMin || old.post[1] !== OLD_DEFAULTS.delayMax ||
      old.join[0] !== OLD_DEFAULTS.joinDelayMin || old.join[1] !== OLD_DEFAULTS.joinDelayMax ||
      old.search[0] !== OLD_DEFAULTS.kwDelayMin || old.search[1] !== OLD_DEFAULTS.kwDelayMax;
    const custom = clone(CUSTOM_DEFAULT);
    custom.gaps.post = old.post; custom.gaps.join = old.join; custom.gaps.search = old.search;
    if (has(fs, 'dailyCap')) custom.caps.join = Math.max(1, Math.round(+fs.dailyCap));
    const p = normalize({ v: 1, preset: customized ? 'custom' : 'safe', custom: custom });
    p.migratedFrom = { post: p.custom.gaps.post, join: p.custom.gaps.join, search: p.custom.gaps.search, customized: customized, at: Date.now() };
    return { pacing: p, changed: true };
  }

  /** Hệ số giới hạn khi bật "Tài khoản mới/ít hoạt động": ngày 1 = 30% … ngày 7 trở đi = 100%. */
  function rampFactor(s, now) {
    if (!s || !s.rampUp) return { factor: 1, day: null };
    const start = Number(s.rampStart) || now;
    const day = Math.max(0, Math.floor((now - start) / DAY));
    if (day >= 6) return { factor: 1, day: Math.min(day, 7), done: day >= 7 };
    return { factor: 0.3 + 0.7 * day / 6, day: day };
  }

  /** Cấu hình hiệu lực (đã áp dụng chế độ + tăng dần giới hạn). */
  function effective(s, now) {
    s = normalize(s);
    now = now == null ? Date.now() : now;
    const base = s.preset === 'custom' ? s.custom : normalizePreset(PRESETS[s.preset], PRESETS[s.preset]);
    const e = clone(base);
    e.preset = s.preset;
    e.label = s.preset === 'custom' ? 'Tuỳ chỉnh' : PRESETS[s.preset].label;
    e.warn = s.preset === 'fast' ? PRESETS.fast.warn : '';
    const r = rampFactor(s, now);
    e.ramp = r;
    e.baseCaps = clone(e.caps);
    if (r.factor < 1) TYPES.forEach(function (t) { e.caps[t] = Math.max(1, Math.round(e.caps[t] * r.factor)); });
    // kết bạn: tài khoản mới bắt đầu từ ~rampMin lời mời/ngày (không thấp hơn) rồi tăng dần
    if (r.factor < 1 && e.friend) e.caps.friend = Math.min(e.baseCaps.friend, Math.max(e.caps.friend, Math.round(e.friend.rampMin + (e.baseCaps.friend - e.friend.rampMin) * (r.factor - 0.3) / 0.7)));
    e.typing = s.typing; e.typingMaxChars = s.typingMaxChars;
    e.searchTyping = s.searchTyping; e.searchTypingChance = s.searchTypingChance;
    e.shuffle = s.shuffle; e.readPause = s.readPause;
    e.legacy = false;
    return e;
  }

  /** Lượt chạy bắt đầu khi CHƯA có cài đặt nhịp chạy (trước khi di trú): giữ nguyên khoảng chờ cũ,
   *  không nghỉ giải lao / khung giờ / giới hạn mới. Khoảng chờ vẫn được lấy không đều. */
  function legacy(o) {
    o = o || {};
    const g = function (a, b, da, db) { const x = Math.max(1, num(a, da)); return [x, Math.max(x, num(b, db))]; };
    return {
      legacy: true, preset: 'legacy', label: 'Theo cài đặt cũ', warn: '',
      gaps: { post: g(o.delayMin, o.delayMax, 60, 150), join: g(o.joinDelayMin, o.joinDelayMax, 60, 150),
        search: g(o.kwDelayMin, o.kwDelayMax, 8, 20), review: [5, 12], friend: [90, 240], unfriend: [60, 180], leave_group: [60, 180], cancel_join: [45, 150], cancel_request: [30, 90], accept_request: [30, 90] },
      friend: clone(PRESETS.safe.friend),
      light: [5, 12], breaksOn: false, breakEvery: [3, 5], breakLen: [600, 1500], longChance: 0, longMult: [1.5, 2.5],
      hoursOn: false, hours: { start: '00:00', end: '00:00' }, caps: null, baseCaps: null, runGap: {}, crossCool: null,
      ramp: { factor: 1, day: null }, typing: false, typingMaxChars: 0, searchTyping: false, searchTypingChance: 0, shuffle: false, readPause: false
    };
  }

  // ------------------------------------------------------------ nhật ký nhịp chạy (chrome.storage.local["pacingLog"])
  // { day: 'YYYY-MM-DD', counts: { post, join, search, review }, lastAction: { type: ts }, order: { type: [khoá…] } }
  function localDate(ts) { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function logFor(log, now) {
    const l = log && typeof log === 'object' ? clone(log) : {};
    const day = localDate(now == null ? Date.now() : now);
    if (l.day !== day) { l.day = day; l.counts = {}; }
    l.counts = l.counts || {};
    l.lastAction = l.lastAction || {};
    l.order = l.order || {};
    TYPES.forEach(function (t) { l.counts[t] = Math.max(0, Number(l.counts[t]) || 0); });
    return l;
  }
  function recordAction(log, type, now, counts) {
    const l = logFor(log, now);
    if (counts !== false) l.counts[type] = (l.counts[type] || 0) + 1;
    l.lastAction[type] = now;
    return l;
  }
  function recordOrder(log, type, keys, now) {
    const l = logFor(log, now);
    l.order[type] = (keys || []).slice(0, 60);
    return l;
  }
  function capInfo(eff, log, type, now) {
    const l = logFor(log, now);
    const used = l.counts[type] || 0;
    if (!eff || eff.legacy || !eff.caps) return { used: used, cap: null, left: Infinity };
    const cap = eff.caps[type];
    return { used: used, cap: cap, left: Math.max(0, cap - used) };
  }

  // ------------------------------------------------------------ nghỉ giải lao & lập lịch
  function breakAfter(eff, rng) { return randInt(eff.breakEvery[0], eff.breakEvery[1], rng); }
  function initPace(eff, rng) {
    return { legacy: !!(eff && eff.legacy), sinceBreak: 0, breakAfter: eff && !eff.legacy ? breakAfter(eff, rng) : 0, last: null, breaks: 0 };
  }

  /** Lên lịch chờ trước thao tác tiếp theo.
   *  o: { type, eff, pace, now, rng, counted (đã có thao tác thật), pending (số mục còn lại), log }
   *  -> { ms, kind: 'gap'|'break'|'spread'|'hours', long, pace } */
  function planNext(o) {
    const eff = o.eff; const rng = o.rng || Math.random; const now = o.now == null ? Date.now() : o.now;
    const pace = Object.assign({ sinceBreak: 0, breakAfter: 0, last: null, breaks: 0 }, o.pace || {});
    let ms; let kind = 'gap'; let long = false;
    if (!o.counted) {
      ms = sampleDelay(eff.light, { rng: rng, last: pace.last }).ms;
    } else {
      pace.sinceBreak = (pace.sinceBreak || 0) + 1;
      if (eff.breaksOn && !eff.legacy && pace.breakAfter > 0 && pace.sinceBreak >= pace.breakAfter) {
        ms = sampleDelay(eff.breakLen, { rng: rng }).ms;
        kind = 'break';
        pace.sinceBreak = 0;
        pace.breakAfter = breakAfter(eff, rng);
        pace.breaks = (pace.breaks || 0) + 1;
      } else {
        const r = sampleDelay(eff.gaps[o.type] || eff.gaps.post, { rng: rng, last: pace.last, longChance: eff.longChance, longMult: eff.longMult });
        ms = r.ms; long = r.long;
        // sắp chạm giới hạn ngày mà còn nhiều mục: giãn đều phần còn lại trong khung giờ, không dồn một lúc
        if (!eff.legacy && eff.caps && o.log) {
          const ci = capInfo(eff, o.log, o.type, now);
          const pending = o.pending == null ? 0 : o.pending;
          if (ci.left > 0 && ci.left <= 5 && pending > ci.left) {
            const end = eff.hoursOn ? windowEnd(now, eff.hours) : now + 6 * 3600 * SEC;
            if (end) {
              const target = (end - now) / (ci.left + 1) * uniform(0.6, 1, rng);
              const capped = Math.min(target, 3 * eff.gaps[o.type][1] * SEC);
              if (capped > ms) { ms = Math.round(capped); kind = 'spread'; }
            }
          }
        }
      }
    }
    if (eff.hoursOn && !eff.legacy && !inWindow(now + ms, eff.hours)) {
      ms = Math.max(ms, nextWindowStart(now + ms, eff.hours, rng) - now);
      kind = 'hours';
    }
    pace.last = kind === 'gap' || kind === 'spread' ? ms : pace.last;
    return { ms: ms, kind: kind, long: long, pace: pace };
  }

  /** Kiểm tra trước khi bắt đầu một lượt mới.
   *  -> { capHit, used, cap, waitUntil (null = chạy ngay), waitKind: 'cooldown'|'hours', reason } */
  function gateStart(o) {
    const eff = o.eff; const now = o.now == null ? Date.now() : o.now; const rng = o.rng || Math.random;
    const out = { capHit: false, used: 0, cap: null, waitUntil: null, waitKind: null, reason: '' };
    if (!eff || eff.legacy) return out;
    const log = logFor(o.log, now);
    const ci = capInfo(eff, log, o.type, now);
    out.used = ci.used; out.cap = ci.cap;
    if (ci.cap != null && ci.left <= 0) { out.capHit = true; return out; }
    let start = now; let kind = null; let reason = '';
    const lastSame = Number(log.lastAction[o.type]) || 0;
    const rg = (eff.runGap && eff.runGap[o.type]) || 0;
    if (lastSame && rg && lastSame + rg * MIN > start) {
      start = lastSame + rg * MIN + Math.floor(rng() * 3 * MIN); kind = 'cooldown';
      reason = 'Giãn cách ít nhất ' + rg + ' phút với lượt ' + TYPE_LABEL[o.type] + ' trước';
    }
    // giãn cách giữa các loại thao tác "nặng": đăng bài <-> tham gia nhóm <-> kết bạn <-> huỷ kết bạn
    const RUN_NAME = { post: 'đăng bài', join: 'tham gia nhóm', friend: 'kết bạn', unfriend: 'huỷ kết bạn', leave_group: 'rời nhóm', cancel_request: 'huỷ lời mời', accept_request: 'xử lý lời mời' };
    const others = RUN_NAME[o.type] ? Object.keys(RUN_NAME).filter(function (t) { return t !== o.type; }) : [];
    if (eff.crossCool) {
      others.forEach(function (other) {
        const lastOther = Number(log.lastAction[other]) || 0;
        const cool = uniform(eff.crossCool[0], eff.crossCool[1], rng) * MIN;
        if (lastOther && lastOther + cool > start) {
          start = Math.round(lastOther + cool); kind = 'cooldown';
          reason = 'Nghỉ ' + eff.crossCool[0] + '–' + eff.crossCool[1] + ' phút giữa lượt ' + RUN_NAME[other] + ' và lượt ' + RUN_NAME[o.type];
        }
      });
    }
    if (eff.hoursOn && !inWindow(start, eff.hours)) {
      start = nextWindowStart(start, eff.hours, rng); kind = 'hours';
      reason = 'Ngoài giờ hoạt động (' + eff.hours.start + '–' + eff.hours.end + ')';
    }
    if (start > now + 1000) { out.waitUntil = start; out.waitKind = kind; out.reason = reason; }
    return out;
  }

  // ------------------------------------------------------------ thứ tự ngẫu nhiên
  function shuffle(arr, rng) {
    rng = rng || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  /** Xáo trộn, tránh lặp lại đúng thứ tự của lượt trước (prevKeys). keyFn(item) -> khoá. */
  function shuffleAvoid(arr, prevKeys, keyFn, rng) {
    keyFn = keyFn || function (x) { return String(x && x.id != null ? x.id : x).toLowerCase(); };
    const prev = (prevKeys || []).join('\n');
    let out = shuffle(arr, rng);
    if (arr.length < 2) return out;
    for (let i = 0; i < 8 && out.map(keyFn).slice(0, 60).join('\n') === prev; i++) out = shuffle(arr, rng);
    if (out.map(keyFn).slice(0, 60).join('\n') === prev) { out = out.slice(1).concat(out.slice(0, 1)); }
    return out;
  }

  // ------------------------------------------------------------ gõ như người
  /** Tách chữ thành "ký tự người đọc thấy" (giữ dấu tổ hợp, emoji ZWJ / biến thể đi liền). */
  function graphemes(s) {
    const cps = Array.from(String(s || ''));
    const out = [];
    for (let i = 0; i < cps.length; i++) {
      const c = cps[i];
      const join = out.length && (/[\u0300-\u036f\u1ab0-\u1aff\u20d0-\u20ff\ufe00-\ufe0f\u200d]/.test(c) ||
        /\u200d$/.test(out[out.length - 1]) || /^[\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]$/u.test(c));
      if (join && c !== '\n') out[out.length - 1] += c; else out.push(c);
    }
    return out;
  }
  /** Kế hoạch gõ: chia 1–6 ký tự / lần với độ trễ thay đổi, xuống dòng là 1 bước riêng.
   *  Tổng thời gian không quá maxMs (mặc định ngẫu nhiên 60–90 giây); bài dài hơn maxChars -> dán.
   *  -> { mode: 'type'|'paste', reason, chunks: [{ t, d } | { nl: true, d }], totalMs } */
  function planTyping(text, o) {
    o = o || {};
    const rng = o.rng || Math.random;
    const s = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    const maxChars = o.maxChars == null ? DEFAULTS.typingMaxChars : o.maxChars;
    const maxMs = o.maxMs == null ? randInt(60000, 90000, rng) : o.maxMs;
    const minChunkMs = o.minChunkMs == null ? 12 : o.minChunkMs;
    if (!s.trim()) return { mode: 'paste', reason: 'empty', chunks: [], totalMs: 0 };
    const g = graphemes(s);
    if (g.length > maxChars) return { mode: 'paste', reason: 'long', chunks: [], totalMs: 0, chars: g.length };
    const chunks = [];
    let i = 0;
    while (i < g.length) {
      if (g[i] === '\n') { chunks.push({ nl: true, d: Math.round(uniform(250, 900, rng)) }); i++; continue; }
      const n = randInt(1, 6, rng);
      let t = '';
      let k = 0;
      while (k < n && i < g.length && g[i] !== '\n') { t += g[i]; i++; k++; }
      let d = k * uniform(55, 190, rng);
      if (/[.,!?;:…]\s*$/.test(t)) d += uniform(150, 600, rng);
      else if (/\s$/.test(t) && rng() < 0.3) d += uniform(60, 250, rng);
      if (rng() < 0.06) d += uniform(400, 1300, rng); // ngập ngừng
      chunks.push({ t: t, d: Math.round(d) });
    }
    let total = chunks.reduce(function (a, c) { return a + c.d; }, 0);
    if (total > maxMs) {
      if (chunks.length * minChunkMs > maxMs) return { mode: 'paste', reason: 'slow', chunks: [], totalMs: 0, chars: g.length };
      const f = (maxMs - chunks.length * minChunkMs) / Math.max(1, total - chunks.length * minChunkMs);
      chunks.forEach(function (c) { c.d = Math.max(minChunkMs, Math.floor(minChunkMs + (c.d - minChunkMs) * Math.max(0, f))); });
      total = chunks.reduce(function (a, c) { return a + c.d; }, 0);
    }
    return { mode: 'type', reason: '', chunks: chunks, totalMs: total, chars: g.length };
  }
  function typedText(plan) {
    return (plan && plan.chunks || []).map(function (c) { return c.nl ? '\n' : c.t; }).join('');
  }

  /** Thời gian chờ trong trang (content script) cho 1 thao tác. */
  function humanFor(eff) {
    if (!eff || eff.legacy) return null;
    return { read: eff.readPause ? READ_PAUSE.slice() : null, step: STEP_PAUSE.slice() };
  }

  // ------------------------------------------------------------ hiển thị
  function fmtDur(sec) {
    sec = Math.round(sec);
    if (sec < 90) return sec + ' giây';
    const m = Math.round(sec / 6) / 10;
    return (m % 1 ? String(m).replace('.', ',') : String(m)) + ' phút';
  }
  function fmtRange(a, b) {
    const ua = a < 90 ? 's' : 'm'; const ub = b < 90 ? 's' : 'm';
    if (ua === ub) {
      if (ua === 's') return Math.round(a) + '–' + Math.round(b) + ' giây';
      return fmtDur(a).replace(' phút', '') + '–' + fmtDur(b);
    }
    return fmtDur(a) + '–' + fmtDur(b);
  }
  function fmtClock(ts) { const d = new Date(ts); return d.getHours() + ':' + pad(d.getMinutes()); }
  /** Mô tả ngắn cho 1 chế độ (hiện trên thẻ chọn chế độ). */
  function describe(eff) {
    const parts = [];
    parts.push(fmtRange(eff.gaps.post[0], eff.gaps.post[1]) + ' giữa các thao tác');
    if (eff.breaksOn) parts.push('nghỉ ' + fmtRange(eff.breakLen[0], eff.breakLen[1]) + ' sau mỗi ' + eff.breakEvery[0] + '–' + eff.breakEvery[1] + ' thao tác');
    else parts.push('không nghỉ giải lao');
    if (eff.caps) parts.push('tối đa ' + eff.caps.post + ' bài/ngày, ' + eff.caps.join + ' nhóm tham gia/ngày');
    parts.push(eff.hoursOn ? 'chỉ chạy ' + eff.hours.start.replace(/^0/, '') + '–' + eff.hours.end.replace(/^0/, '') : 'chạy mọi giờ');
    return parts.join(', ');
  }
  /** Nhãn chờ theo loại: 'break' | 'hours' | 'cooldown' | 'spread' (null = chờ thường). */
  function waitText(kind, remainSec, nextAt) {
    const mmss = Math.floor(remainSec / 60) + ':' + pad(remainSec % 60);
    if (kind === 'break') return 'Đang nghỉ giải lao ' + mmss;
    if (kind === 'hours') return 'Ngoài giờ hoạt động – tiếp tục lúc ' + fmtClock(nextAt);
    if (kind === 'cooldown') return 'Giãn cách giữa các lượt – bắt đầu lúc ' + fmtClock(nextAt);
    if (kind === 'spread') return 'Giãn nhịp vì sắp chạm giới hạn ngày – còn ' + mmss;
    return null;
  }

  const api = {
    TYPES: TYPES, TYPE_LABEL: TYPE_LABEL, TYPE_UNIT: TYPE_UNIT, PRESETS: PRESETS, PRESET_ORDER: PRESET_ORDER, CUSTOM_DEFAULT: CUSTOM_DEFAULT,
    DEFAULTS: DEFAULTS, OLD_DEFAULTS: OLD_DEFAULTS, READ_PAUSE: READ_PAUSE, STEP_PAUSE: STEP_PAUSE,
    sampleDelay: sampleDelay, parseHM: parseHM, fmtHM: fmtHM, inWindow: inWindow, nextWindowStart: nextWindowStart, windowEnd: windowEnd,
    normalize: normalize, normalizePreset: normalizePreset, migrate: migrate, effective: effective, legacy: legacy, rampFactor: rampFactor,
    logFor: logFor, recordAction: recordAction, recordOrder: recordOrder, capInfo: capInfo,
    initPace: initPace, breakAfter: breakAfter, planNext: planNext, gateStart: gateStart,
    shuffle: shuffle, shuffleAvoid: shuffleAvoid, graphemes: graphemes, planTyping: planTyping, typedText: typedText, humanFor: humanFor,
    fmtDur: fmtDur, fmtRange: fmtRange, fmtClock: fmtClock, describe: describe, waitText: waitText
  };
  root.FBGPPacing = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
