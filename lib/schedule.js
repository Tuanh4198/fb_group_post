/* Lịch chạy (v1.9.0): hẹn giờ cho mọi lượt chạy dài – đăng bài, tìm/tham gia nhóm, kết bạn, lọc bạn bè, dọn nhóm, lời mời…
 *  - Mỗi lịch lưu đúng tin nhắn "Bắt đầu" mà bảng điều khiển sẽ gửi (msg), tới giờ service worker gọi lại đúng hàm bắt đầu đó.
 *  - when: { type: 'once', at } | { type: 'daily', time: 'HH:MM', days: [0..6] (0 = CN) } | { type: 'interval', everyH, at (mốc bắt đầu) }
 *  - Bỏ lỡ (máy ngủ / Chrome đóng) quá GRACE -> bỏ lần đó, ghi "bỏ lỡ"; đang có lượt khác -> thử lại mỗi phút tối đa 2 giờ.
 * Hàm thuần (nhận now) – dùng chung cho service worker, bảng điều khiển và test. */
(function (root) {
  'use strict';
  const MIN = 60000;
  const HOUR = 60 * MIN;
  const GRACE_MS = 60 * MIN;       // dậy muộn hơn giờ hẹn tối đa 60 phút -> vẫn chạy 1 lần
  const RETRY_MS = MIN;            // đang bận -> thử lại sau 1 phút
  const BUSY_MAX_MS = 2 * HOUR;    // bận suốt 2 giờ -> bỏ qua lần này
  const MAX_SCHEDULES = 50;
  const MSG_MAX = 400000;          // giới hạn kích thước thiết lập lưu kèm (ký tự JSON)
  const DAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

  // loại lịch theo tin nhắn bắt đầu
  const TYPES = {
    START: { kind: 'post', icon: '📝', name: 'Đăng bài', tab: 'campaign' },
    FINDER_SEARCH: { kind: 'finder_search', icon: '🔎', name: 'Tìm nhóm', tab: 'finder' },
    FINDER_JOIN: { kind: 'finder_join', icon: '➕', name: 'Tham gia nhóm', tab: 'finder' },
    FRIEND_START: { kind: 'friend', icon: '🤝', name: 'Kết bạn', tab: 'friends' },
    FF_LOAD_FRIENDS: { kind: 'ff_friends', icon: '👥', name: 'Tải bạn bè', tab: 'ffilter' },
    FF_LOAD_INTER: { kind: 'ff_inter', icon: '📊', name: 'Tải tương tác', tab: 'ffilter' },
    FF_UNFRIEND_START: { kind: 'unfriend', icon: '✂️', name: 'Huỷ kết bạn', tab: 'ffilter' },
    TL_LOAD_GROUPS: { kind: 'tl_groups', icon: '🧹', name: 'Tải nhóm đã tham gia', tab: 'groupclean' },
    TL_REVIEW: { kind: 'tl_review', icon: '⭐', name: 'Đánh giá nhóm', tab: 'groupclean' },
    TL_TRACK: { kind: 'tl_track', icon: '👁', name: 'Kiểm tra bài đã đăng', tab: 'groupclean' },
    TL_LEADS: { kind: 'tl_leads', icon: '💬', name: 'Gom người bình luận', tab: 'leads' },
    TL_LOAD_SENT: { kind: 'tl_sent', icon: '📤', name: 'Tải lời mời đã gửi', tab: 'sentreq' },
    TL_LOAD_INCOMING: { kind: 'tl_incoming', icon: '📥', name: 'Tải lời mời nhận được', tab: 'recvreq' },
    TL_START: { kind: 'tl_action', icon: '⚙️', name: 'Thao tác hàng loạt', tab: 'groupclean' }
  };
  const TL_ACTION_TAB = { leave_group: 'groupclean', cancel_join: 'joinreq', cancel_request: 'sentreq', accept_request: 'recvreq', decline_request: 'recvreq' };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function parseHM(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s == null ? '' : s).trim());
    if (!m) return null;
    const h = +m[1]; const mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }
  function hm(mins) { return pad(Math.floor(mins / 60)) + ':' + pad(mins % 60); }
  function clock(ts) { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dm(ts) { const d = new Date(ts); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); }
  function dayStart(ts, add) { const d = new Date(ts); d.setHours(0, 0, 0, 0); if (add) d.setDate(d.getDate() + add); return d.getTime(); }
  function at(ts, mins, add) { const d = new Date(dayStart(ts, add)); d.setMinutes(mins); return d.getTime(); }
  function typeInfo(type) { return TYPES[type] || null; }
  function info(s) {
    const t = typeInfo(s && s.msg && s.msg.type) || { kind: 'other', icon: '⏰', name: 'Lượt chạy', tab: '' };
    if (s && s.msg && s.msg.type === 'TL_START' && TL_ACTION_TAB[s.msg.kind]) return Object.assign({}, t, { tab: TL_ACTION_TAB[s.msg.kind] });
    return t;
  }
  function normDays(days) {
    const out = [];
    (Array.isArray(days) ? days : []).forEach(function (d) { d = Math.floor(Number(d)); if (d >= 0 && d <= 6 && out.indexOf(d) < 0) out.push(d); });
    return out.sort(function (a, b) { return a - b; });
  }

  /** Chuẩn hoá & kiểm tra "khi nào chạy" -> { ok, when, error }. */
  function normWhen(w, now) {
    w = w || {};
    if (w.type === 'once') {
      const t = Math.round(Number(w.at));
      if (!(t > 0)) return { ok: false, error: 'Chưa chọn ngày giờ chạy' };
      if (now != null && t <= now + 30000) return { ok: false, error: 'Thời điểm đã qua – hãy chọn giờ sau bây giờ' };
      return { ok: true, when: { type: 'once', at: t } };
    }
    if (w.type === 'daily') {
      const m = parseHM(w.time);
      if (m == null) return { ok: false, error: 'Giờ chạy không hợp lệ' };
      const days = w.days == null ? [0, 1, 2, 3, 4, 5, 6] : normDays(w.days);
      if (!days.length) return { ok: false, error: 'Chọn ít nhất 1 ngày trong tuần' };
      return { ok: true, when: { type: 'daily', time: hm(m), days: days } };
    }
    if (w.type === 'interval') {
      const h = Math.floor(Number(w.everyH));
      if (!(h >= 1 && h <= 24)) return { ok: false, error: 'Lặp mỗi 1–24 giờ' };
      const t = Math.round(Number(w.at)) || now || 0;
      if (!(t > 0)) return { ok: false, error: 'Chưa chọn giờ bắt đầu' };
      return { ok: true, when: { type: 'interval', everyH: h, at: t } };
    }
    return { ok: false, error: 'Chưa chọn kiểu lặp' };
  }

  /** Lần chạy kế tiếp SAU from (ms) – null nếu không còn lần nào. */
  function nextRun(w, from) {
    if (!w) return null;
    if (w.type === 'once') return w.at > from ? w.at : null;
    if (w.type === 'daily') {
      const m = parseHM(w.time); if (m == null) return null;
      const days = normDays(w.days == null ? [0, 1, 2, 3, 4, 5, 6] : w.days); if (!days.length) return null;
      for (let i = 0; i <= 8; i++) {
        const t = at(from, m, i);
        if (t > from && days.indexOf(new Date(t).getDay()) >= 0) return t;
      }
      return null;
    }
    if (w.type === 'interval') {
      const step = Math.max(1, Math.floor(Number(w.everyH) || 0)) * HOUR;
      const a = Number(w.at) || 0;
      if (a > from) return a;
      return a + (Math.floor((from - a) / step) + 1) * step;
    }
    return null;
  }

  function daysText(days) {
    const d = normDays(days);
    if (d.length === 7) return 'Hằng ngày';
    if (d.join() === '1,2,3,4,5') return 'Thứ 2–6';
    if (d.join() === '0,6') return 'Cuối tuần';
    return DAY_ORDER.filter(function (x) { return d.indexOf(x) >= 0; }).map(function (x) { return DAY_SHORT[x]; }).join(', ');
  }
  /** "Hôm nay 08:00" / "Ngày mai 08:00" / "T2 29/12 08:00". */
  function fmtWhen(ts, now) {
    if (!ts) return '—';
    const d0 = dayStart(now); const d = dayStart(ts);
    const diff = Math.round((d - d0) / 86400000);
    const c = clock(ts);
    if (diff === 0) return 'Hôm nay ' + c;
    if (diff === 1) return 'Ngày mai ' + c;
    if (diff === -1) return 'Hôm qua ' + c;
    return DAY_SHORT[new Date(ts).getDay()] + ' ' + dm(ts) + ' ' + c;
  }
  /** Mô tả quy tắc lặp. */
  function describe(w, now) {
    if (!w) return '';
    if (w.type === 'once') return 'Một lần · ' + fmtWhen(w.at, now == null ? w.at : now);
    if (w.type === 'daily') return daysText(w.days) + ' lúc ' + w.time;
    if (w.type === 'interval') return 'Mỗi ' + w.everyH + ' giờ (từ ' + fmtWhen(w.at, now == null ? w.at : now) + ')';
    return '';
  }

  /** Bài AI đã duyệt (START + nguồn "ai" kèm đúng các bài đã duyệt): chỉ hẹn "Một lần" – lặp lại sẽ đăng lại y hệt các bài đó. */
  function onceOnly(msg) { return !!(msg && msg.type === 'START' && msg.config && msg.config.contentSource === 'ai'); }
  const ONCE_ONLY_ERR = 'Bài AI đã duyệt chỉ hẹn được “Một lần” (lặp lại sẽ đăng lại đúng các bài đó)';

  function uid() { return 'sch_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  /** Thiết lập lượt chạy: chỉ tin nhắn bắt đầu đã biết, không bao giờ chạy thử. */
  function normMsg(msg) {
    if (!msg || typeof msg !== 'object' || !TYPES[msg.type]) return { ok: false, error: 'Lượt chạy này chưa hỗ trợ hẹn giờ' };
    const m = JSON.parse(JSON.stringify(msg));
    delete m.dryRun;
    if (JSON.stringify(m).length > MSG_MAX) return { ok: false, error: 'Thiết lập quá lớn để lưu thành lịch' };
    return { ok: true, msg: m };
  }
  /**
   * Tạo / sửa lịch. input: { id?, label?, msg?, when, enabled? }; list: danh sách hiện có. -> { ok, schedule, list, error }
   * Sửa: giữ nguyên msg cũ (thiết lập lượt chạy), chỉ đổi tên / giờ / bật tắt.
   */
  function upsert(list, input, now) {
    list = Array.isArray(list) ? list.slice() : [];
    input = input || {};
    const idx = input.id ? list.findIndex(function (s) { return s.id === input.id; }) : -1;
    const old = idx >= 0 ? list[idx] : null;
    if (input.id && !old) return { ok: false, error: 'Không tìm thấy lịch (có thể đã bị xoá)' };
    if (!old && list.length >= MAX_SCHEDULES) return { ok: false, error: 'Tối đa ' + MAX_SCHEDULES + ' lịch – hãy xoá bớt lịch cũ' };
    const mm = old && !input.msg ? { ok: true, msg: old.msg } : normMsg(input.msg);
    if (!mm.ok) return mm;
    const ww = normWhen(input.when || (old && old.when), now);
    if (!ww.ok) return ww;
    if (onceOnly(mm.msg) && ww.when.type !== 'once') return { ok: false, error: ONCE_ONLY_ERR };
    const enabled = input.enabled == null ? (old ? old.enabled !== false : true) : !!input.enabled;
    const t = typeInfo(mm.msg.type);
    const s = Object.assign({}, old || {}, {
      id: old ? old.id : (input.newId || uid()),
      kind: t.kind,
      label: String(input.label != null ? input.label : (old ? old.label : t.name)).trim().slice(0, 120) || t.name,
      msg: mm.msg, when: ww.when, enabled: enabled,
      createdAt: old ? old.createdAt : now, updatedAt: now, pending: null
    });
    s.nextAt = enabled ? nextRun(s.when, now) : null;
    if (enabled && s.nextAt == null) return { ok: false, error: 'Lịch không còn lần chạy nào – hãy chọn giờ sau bây giờ' };
    if (idx >= 0) list[idx] = s; else list.push(s);
    return { ok: true, schedule: s, list: list };
  }
  /** Bật / tắt. Bật lại: tính lần chạy tới từ bây giờ. */
  function toggle(list, id, on, now) {
    list = (list || []).slice();
    const i = list.findIndex(function (s) { return s.id === id; });
    if (i < 0) return { ok: false, error: 'Không tìm thấy lịch' };
    const s = Object.assign({}, list[i], { enabled: !!on, pending: null, updatedAt: now });
    s.nextAt = on ? nextRun(s.when, now) : null;
    if (on && s.nextAt == null) return { ok: false, error: 'Giờ hẹn đã qua – bấm Sửa để chọn giờ mới' };
    list[i] = s;
    return { ok: true, schedule: s, list: list };
  }
  /** Nhập từ file sao lưu: mọi lịch về trạng thái TẮT (không tự chạy bất ngờ). */
  function importList(arr, now) {
    const out = []; const seen = {};
    (Array.isArray(arr) ? arr : []).forEach(function (x) {
      if (!x || out.length >= MAX_SCHEDULES) return;
      const r = upsert(out, { label: x.label, msg: x.msg, when: x.when, enabled: false, newId: x.id && !seen[x.id] && /^sch_[\w]+$/.test(x.id) ? x.id : null }, null);
      if (!r.ok) return;
      seen[r.schedule.id] = 1;
      const s = r.schedule;
      s.createdAt = Number(x.createdAt) || now; s.updatedAt = now;
      s.lastRunAt = Number(x.lastRunAt) || null;
      s.lastResult = { code: 'imported', text: 'Đã nhập từ bản sao lưu – đang tắt', at: now };
      out.splice(0, out.length, ...r.list);
    });
    return out;
  }
  function hasEnabled(list) { return (list || []).some(function (s) { return s && s.enabled; }); }
  /** Thời điểm cần thức dậy kế tiếp (lần chạy tới hoặc lần thử lại) – null nếu không có lịch bật. */
  function nextWake(list) {
    let t = null;
    (list || []).forEach(function (s) {
      if (!s || !s.enabled) return;
      const w = s.pending ? (s.pending.retryAt || s.pending.due || 0) : s.nextAt;
      if (w != null && (t == null || w < t)) t = w;
    });
    return t;
  }
  function nextUp(list) {
    let best = null;
    (list || []).forEach(function (s) { if (s && s.enabled && s.nextAt && (!best || s.nextAt < best.nextAt)) best = s; });
    return best;
  }
  function endOnce(s) { if (s.when && s.when.type === 'once' && s.nextAt == null && !s.pending) s.enabled = false; }

  /**
   * Một bước của máy trạng thái cho 1 lịch (sửa trực tiếp s).
   * o: { busy, hoursOn, inWindow, nextOpen, hoursText } -> action:
   *   null | 'missed' | 'wait-hours' | 'busy-wait' | 'busy-skip' | 'run'
   */
  function plan(s, now, o) {
    o = o || {};
    if (!s || !s.enabled) return { action: null };
    if (!s.pending && s.nextAt && now >= s.nextAt - 1000) {
      const due = s.nextAt;
      s.nextAt = nextRun(s.when, Math.max(due, now));
      if (now - due > GRACE_MS) {
        s.lastResult = { code: 'missed', text: 'Bỏ lỡ lần ' + fmtWhen(due, now) + ' (máy ngủ hoặc Chrome đóng)', at: now, due: due };
        endOnce(s);
        return { action: 'missed', due: due };
      }
      s.pending = { due: due, since: now, tries: 0, retryAt: now };
    } else if (s.pending && s.nextAt && now >= s.nextAt - 1000) {
      s.nextAt = nextRun(s.when, now);   // lần mới tới trong lúc vẫn đang chờ: gộp làm một
    }
    if (!s.pending) return { action: null };
    if (now < (s.pending.retryAt || 0) - 1000) return { action: null };
    if (o.hoursOn && !o.inWindow && o.nextOpen > now) {
      s.pending.retryAt = o.nextOpen; s.pending.since = o.nextOpen; s.pending.wait = 'hours';
      s.lastResult = { code: 'waiting', text: 'Ngoài giờ hoạt động' + (o.hoursText ? ' (' + o.hoursText + ')' : '') + ' – chờ tới ' + fmtWhen(o.nextOpen, now), at: now };
      return { action: 'wait-hours' };
    }
    if (o.busy) {
      if (now - s.pending.since >= BUSY_MAX_MS) {
        s.lastResult = { code: 'busy', text: 'Bỏ qua vì đang bận (có lượt khác chạy/tạm dừng suốt 2 giờ)', at: now, due: s.pending.due };
        s.pending = null;
        endOnce(s);
        return { action: 'busy-skip' };
      }
      const first = s.pending.wait !== 'busy';
      s.pending.retryAt = now + RETRY_MS; s.pending.tries = (s.pending.tries || 0) + 1; s.pending.wait = 'busy';
      if (first) s.lastResult = { code: 'waiting', text: 'Đang chờ lượt khác xong (tối đa 2 giờ)', at: now };
      return { action: 'busy-wait', first: first };
    }
    return { action: 'run' };
  }
  /** Ghi kết quả sau khi gọi hàm bắt đầu (error: chuỗi lỗi hoặc rỗng). */
  function finish(s, now, error, manual) {
    if (!manual) s.pending = null;
    s.lastRunAt = now;
    s.runs = (s.runs || 0) + 1;
    s.lastResult = error
      ? { code: 'error', text: 'Không chạy được: ' + String(error).slice(0, 300), at: now }
      : { code: 'started', text: manual ? 'Đã chạy ngay (bấm tay)' : 'Đã bắt đầu đúng giờ hẹn', at: now };
    if (!manual) endOnce(s);
    return s;
  }
  /** Khôi phục sau khi trình duyệt / tiện ích khởi động lại: lịch bật mà thiếu nextAt -> tính lại. */
  function restore(list, now) {
    let ch = false;
    (list || []).forEach(function (s) {
      if (!s || !s.enabled) return;
      if (s.nextAt == null && !s.pending) {
        s.nextAt = nextRun(s.when, now);
        if (s.nextAt == null) s.enabled = false;
        ch = true;
      }
    });
    return ch;
  }

  const api = {
    GRACE_MS: GRACE_MS, RETRY_MS: RETRY_MS, BUSY_MAX_MS: BUSY_MAX_MS, MAX_SCHEDULES: MAX_SCHEDULES, TYPES: TYPES, DAY_SHORT: DAY_SHORT, DAY_ORDER: DAY_ORDER,
    onceOnly: onceOnly, ONCE_ONLY_ERR: ONCE_ONLY_ERR,
    parseHM: parseHM, clock: clock, typeInfo: typeInfo, info: info, normWhen: normWhen, nextRun: nextRun, describe: describe, fmtWhen: fmtWhen, daysText: daysText,
    normMsg: normMsg, upsert: upsert, toggle: toggle, importList: importList, hasEnabled: hasEnabled, nextWake: nextWake, nextUp: nextUp,
    plan: plan, finish: finish, restore: restore
  };
  root.FBGPSchedule = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
