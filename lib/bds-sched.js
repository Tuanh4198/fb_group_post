/* Bản BĐS: phần thuần (không gọi chrome.*) của lịch tự đăng hằng ngày – dùng trong service worker
 * (bds-scheduler.js), bảng điều khiển (bds-dashboard.js) và Node (test).
 *  - Khung giờ đẹp, bốc giờ ngẫu nhiên cho từng ngày, xếp lại khi đổi khung giữa ngày.
 *  - Ghép với "Giờ hoạt động" của mục Tốc độ & an toàn: chỉ bốc giờ nằm trong cả hai.
 *  - Chuẩn hoá / di trú cài đặt lịch của bản BĐS cũ (1.2.3.x). */
(function (root) {
  'use strict';

  const SCHEMA = 2;
  const GRACE_MIN = 90;   // trễ quá 90 phút (máy tắt, Chrome đóng, đang bận lượt khác) thì bỏ lượt
  const DEFAULT_WINDOWS = [
    { name: 'Sáng sớm', from: '06:45', to: '08:15', on: true },
    { name: 'Trưa', from: '11:15', to: '12:45', on: true },
    { name: 'Chiều', from: '16:45', to: '17:45', on: false },
    { name: 'Tối', from: '19:30', to: '21:30', on: true },
    { name: 'Khuya', from: '21:30', to: '22:30', on: false }
  ];
  const DEFAULT_SCHEDULE = {
    v: SCHEMA,
    enabled: false,
    windows: DEFAULT_WINDOWS,
    perDay: 2,          // số lượt/ngày (mỗi lượt 1 tin)
    listIds: [],
    maxGroups: 15,
    // chỉ dùng khi mục "Tốc độ & an toàn" chưa có cài đặt (chế độ cũ); có cài đặt thì nhịp chờ theo chế độ đã chọn
    delayMin: 60,
    delayMax: 150
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toMin(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m || +m[1] > 24 || +m[2] > 59) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }
  function fromMin(n) {
    const p = function (x) { return (x < 10 ? '0' : '') + x; };
    return p(Math.floor(n / 60)) + ':' + p(n % 60);
  }
  /** "6h45", "6.45", "06:45" -> "06:45"; sai -> null. */
  function hhmm(v) {
    const m = /^(\d{1,2})[:h.](\d{2})$/.exec(String(v || '').trim());
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return (m[1].length < 2 ? '0' : '') + m[1] + ':' + m[2];
  }
  function guessName(from) {
    const h = parseInt(from, 10);
    return h < 10 ? 'Sáng' : h < 14 ? 'Trưa' : h < 18 ? 'Chiều' : h < 21 ? 'Tối' : 'Khuya';
  }
  function int(v, lo, hi, d) { const n = parseInt(v, 10); return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; }

  /**
   * Chuẩn hoá cài đặt lịch (cũng là phần di trú từ bản BĐS 1.2.3.x: chưa có v, khung chưa có tên, số sai kiểu…).
   * Trả về { schedule, changed }.
   */
  function normalizeSchedule(s) {
    const src = s && typeof s === 'object' ? s : {};
    const out = Object.assign(clone(DEFAULT_SCHEDULE), clone(src));
    const wins = Array.isArray(src.windows) ? src.windows : clone(DEFAULT_WINDOWS);
    out.windows = wins.map(function (w) {
      w = w || {};
      const from = hhmm(w.from) || '09:00';
      let to = hhmm(w.to) || '10:00';
      if (toMin(to) <= toMin(from)) to = fromMin(Math.min(24 * 60 - 1, toMin(from) + 60));
      return { name: String(w.name || guessName(from)).slice(0, 30), from: from, to: to, on: !!w.on };
    }).slice(0, 12);
    out.enabled = !!src.enabled;
    out.perDay = int(src.perDay, 1, 5, DEFAULT_SCHEDULE.perDay);
    out.maxGroups = int(src.maxGroups, 1, 50, DEFAULT_SCHEDULE.maxGroups);
    out.delayMin = int(src.delayMin, 30, 3600, DEFAULT_SCHEDULE.delayMin);
    out.delayMax = Math.max(out.delayMin, int(src.delayMax, 30, 7200, DEFAULT_SCHEDULE.delayMax));
    out.listIds = (Array.isArray(src.listIds) ? src.listIds : []).map(String).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    out.v = SCHEMA;
    return { schedule: out, changed: JSON.stringify(out) !== JSON.stringify(src) };
  }

  /** Khung [from,to] (phút) cắt theo giờ hoạt động {start,end} của mục Tốc độ & an toàn; null nếu không giao nhau. */
  function clipWindow(a, b, hours) {
    if (!hours) return [a, b];
    const hs = toMin(hours.start), he = toMin(hours.end);
    if (hs == null || he == null || hs === he) return [a, b];
    if (he > hs) {
      const x = Math.max(a, hs), y = Math.min(b, he);
      return y > x ? [x, y] : null;
    }
    // giờ hoạt động qua nửa đêm (vd 22:00–06:00): lấy phần giao lớn hơn
    const p1 = [Math.max(a, hs), b], p2 = [a, Math.min(b, he)];
    const l1 = p1[1] - p1[0], l2 = p2[1] - p2[0];
    if (l1 <= 0 && l2 <= 0) return null;
    return l1 >= l2 ? p1 : p2;
  }

  function planSig(sched, hours) {
    return JSON.stringify([sched.perDay, (sched.windows || []).filter(function (w) { return w.on; }).map(function (w) { return w.from + w.to; }),
      hours ? [hours.start, hours.end] : null]);
  }

  /**
   * Bốc giờ cho một ngày: chọn ngẫu nhiên `perDay` khung trong các khung đang bật (mỗi khung tối đa 1 lượt).
   * afterMin: chỉ bốc giờ sau thời điểm này (bật lịch giữa ngày không chạy bù giờ đã qua).
   * hours: giờ hoạt động {start,end} của mục Tốc độ & an toàn (null: không giới hạn).
   */
  function makePlan(sched, date, afterMin, rng, hours) {
    rng = rng || Math.random;
    const after = afterMin == null ? -1 : afterMin;
    const wins = [];
    (sched.windows || []).forEach(function (w) {
      const a0 = toMin(w.from), b0 = toMin(w.to);
      if (!w.on || a0 == null || b0 == null || b0 <= a0) return;
      const c = clipWindow(a0, b0, hours);
      if (!c) return;
      const a = Math.max(c[0], after + 1), b = c[1];
      if (b <= a) return;
      wins.push({ w: w, a: a, b: b });
    });
    // xáo trộn Fisher–Yates
    for (let i = wins.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = wins[i]; wins[i] = wins[j]; wins[j] = t; }
    const n = Math.max(0, Math.min(Number(sched.perDay) || 0, wins.length));
    const slots = wins.slice(0, n).map(function (x) {
      return { time: fromMin(x.a + Math.floor(rng() * (x.b - x.a))), window: (x.w.name ? x.w.name + ' ' : '') + x.w.from + '–' + x.w.to, status: 'planned', note: '' };
    }).sort(function (x, y) { return toMin(x.time) - toMin(y.time); });
    return { date: date, slots: slots, sig: planSig(sched, hours) };
  }

  /** Xếp lại giữa ngày: giữ các lượt đã chạy/bỏ, bốc lại các lượt chưa tới (sau nowMin). */
  function replan(old, sched, date, nowMin, rng, hours) {
    const fresh = makePlan(sched, date, nowMin, rng, hours);
    if (!old || old.date !== date) return fresh;
    const kept = (old.slots || []).filter(function (s) { return s.status !== 'planned'; });
    const add = fresh.slots.filter(function (s) { return toMin(s.time) > nowMin; })
      .slice(0, Math.max(0, (Number(sched.perDay) || 0) - kept.length));
    return { date: date, slots: kept.concat(add).sort(function (x, y) { return toMin(x.time) - toMin(y.time); }), sig: fresh.sig };
  }

  /**
   * Việc cần làm lúc nowMin: { miss: [giờ các lượt trễ quá GRACE_MIN], due: lượt tới giờ (hoặc null) }.
   */
  function dueSlots(plan, nowMin, grace) {
    grace = grace == null ? GRACE_MIN : grace;
    const out = { miss: [], due: null };
    for (const s of (plan && plan.slots) || []) {
      if (s.status !== 'planned') continue;
      const t = toMin(s.time);
      if (nowMin < t) break;
      if (nowMin - t > grace) { out.miss.push(s.time); continue; }
      out.due = s;
      break;
    }
    return out;
  }

  /** Khung nào nằm (một phần) ngoài giờ hoạt động – để cảnh báo trên giao diện. */
  function outsideHours(windows, hours) {
    return (windows || []).filter(function (w) {
      const a = toMin(w.from), b = toMin(w.to);
      if (a == null || b == null) return false;
      const c = clipWindow(a, b, hours);
      return !c || c[0] > a || c[1] < b;
    }).map(function (w) { return { name: w.name, from: w.from, to: w.to, none: !clipWindow(toMin(w.from), toMin(w.to), hours) }; });
  }

  const api = { SCHEMA: SCHEMA, GRACE_MIN: GRACE_MIN, DEFAULT_WINDOWS: DEFAULT_WINDOWS, DEFAULT_SCHEDULE: DEFAULT_SCHEDULE,
    toMin: toMin, fromMin: fromMin, hhmm: hhmm, guessName: guessName, normalizeSchedule: normalizeSchedule, clipWindow: clipWindow,
    planSig: planSig, makePlan: makePlan, replan: replan, dueSlots: dueSlots, outsideHours: outsideHours };
  root.FBGPBdsSched = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
