/* Service worker – "Lịch chạy" (v1.9.0; nạp sau cùng từ background.js, dùng chung các hàm bắt đầu của mọi mục).
 *  - Lưu ở chrome.storage.local["schedules"]. MỘT báo thức chủ "fbgp-sched" đặt vào lần cần thức dậy sớm nhất
 *    (lần chạy tới hoặc lần thử lại); không có lịch bật -> không có báo thức nào.
 *  - Tới giờ: gọi ĐÚNG hàm bắt đầu như khi người dùng bấm nút (startCampaign, finderStart, friendStart, ufStart, taStart, tlLoad…).
 *  - Khôi phục khi trình duyệt khởi động, tiện ích cài/cập nhật, service worker thức dậy.
 *  - Bỏ lỡ > 60 phút (máy ngủ / Chrome đóng) -> bỏ lần đó; đang có lượt khác chạy/tạm dừng -> thử lại mỗi phút tối đa 2 giờ;
 *    ngoài giờ hoạt động ("Tốc độ & an toàn") -> chờ tới giờ mở. Giới hạn ngày do chính hàm bắt đầu kiểm tra.
 *  - Có lịch bật -> giữ máy thức (chrome.power, đồng bộ trong syncIndicators của background.js). */
'use strict';
importScripts('lib/schedule.js');
const SCH = self.FBGPSchedule;
const SCH_KEY = 'schedules';
const ALARM_SCHED = 'fbgp-sched';
const SCH_STARTUP_DELAY_MS = 10000;   // chờ các mục khác xử lý "trình duyệt khởi động lại" trước khi chạy lịch

async function schedList() { const v = (await chrome.storage.local.get(SCH_KEY))[SCH_KEY]; return Array.isArray(v) ? v : []; }
/** Có lịch đang bật? (giữ máy thức) */
async function schedWantAwake() { try { return SCH.hasEnabled(await schedList()); } catch (e) { return false; } }

let schLock = Promise.resolve();
/** Sửa danh sách lịch tuần tự: fn(list) -> list mới (hoặc kết quả có .list). Sau đó đặt lại báo thức & giữ máy thức. */
function schedTx(fn) {
  const p = schLock.then(async function () {
    const list = await schedList();
    const r = await fn(list);
    const out = Array.isArray(r) ? r : (r && Array.isArray(r.list) ? r.list : null);
    if (out) await chrome.storage.local.set({ [SCH_KEY]: out });
    await schedArm(out || list);
    return r;
  });
  schLock = p.catch(function () {});
  return p;
}
let schArmedAt;   // undefined: chưa biết (worker vừa thức) -> lần đầu luôn đặt/huỷ thật
async function schedArm(list) {
  const t = SCH.nextWake(list);
  scheduleIndicators();
  if (t == null) {
    if (schArmedAt !== null) { schArmedAt = null; try { await chrome.alarms.clear(ALARM_SCHED); } catch (e) { /* */ } }
    return null;
  }
  const when = Math.max(t, Date.now() + 1000);
  if (schArmedAt !== when) { schArmedAt = when; await chrome.alarms.create(ALARM_SCHED, { when: when }); }
  return when;
}

/** Đang có lượt nào chạy / tạm dừng? (mọi mục loại trừ lẫn nhau – các hàm bắt đầu đều từ chối khi có lượt khác) */
async function schedBusy() {
  const s = await getState();
  if (s && (s.status === 'running' || s.status === 'paused')) return true;
  if (typeof getFinder === 'function' && finderActive(await getFinder())) return true;
  if (typeof getFriend === 'function' && friendActive(await getFriend())) return true;
  if (typeof getFF === 'function' && ffActive(await getFF())) return true;
  return false;
}
/** Khung giờ hoạt động hiện tại (chỉ khi đã có cài đặt "Tốc độ & an toàn"). */
async function schedHours(now) {
  const pr = (await chrome.storage.local.get(PACING_KEY))[PACING_KEY];
  if (!pr) return { hoursOn: false, inWindow: true };
  const eff = P.effective(pr, now);
  if (!eff.hoursOn) return { hoursOn: false, inWindow: true };
  const inW = P.inWindow(now, eff.hours);
  return { hoursOn: true, inWindow: inW, nextOpen: inW ? null : P.nextWindowStart(now, eff.hours, null, 5), hoursText: eff.hours.start + '–' + eff.hours.end };
}

/** Gọi đúng hàm bắt đầu như khi bấm nút (không bao giờ chạy thử). */
const SCH_RUNNERS = {
  START: function (m, s) {
    const cfg = Object.assign({}, m.config || {});
    // "Bài theo ngày" lặp lại: dùng bài của ngày chạy
    if (cfg.postKind === 'daily' && s.when && s.when.type !== 'once') delete cfg.dailyDate;
    return startCampaign(cfg);
  },
  FINDER_SEARCH: function (m) { return finderStart('search', { clusterId: m.clusterId, autoJoin: m.autoJoin, autoJoinMax: m.autoJoinMax, keywords: m.keywords }); },
  FINDER_JOIN: function (m) { return finderStart('join', { clusterId: m.clusterId, groups: m.groups || [] }); },
  FRIEND_START: async function (m) {
    // danh sách từ Google Sheet: tải lại trước như lịch tự chạy cũ (lỗi tải -> dùng bản đã có)
    const list = ((await chrome.storage.local.get(FR_LISTS))[FR_LISTS] || []).find(function (l) { return l.id === m.listId; });
    if (list && list.source && list.source.type === 'sheet') { try { await frLoadSheet(list.id); } catch (e) { diag('sched.sheet.error', { error: String(e && e.message || e) }); } }
    return friendStart({ listId: m.listId, max: m.max, count: m.count, gaps: m.gaps, auto: true });
  },
  FF_LOAD_FRIENDS: function () { return ffLoadFriends({ force: true }); },
  FF_LOAD_INTER: function (m) { return ffLoadInteractions({ force: true, posts: m.posts, sinceDays: m.sinceDays }); },
  FF_UNFRIEND_START: function (m) { return ufStart({ ids: m.ids || [] }); },
  TL_LOAD_GROUPS: function () { return tlLoadGroups({}); },
  TL_REVIEW: function (m) { return tlReview({ ids: m.ids || null }); },
  TL_TRACK: function () { return tlTrack({}); },
  TL_LEADS: function () { return tlLeads({}); },
  TL_LOAD_SENT: function () { return tlLoadSent({}); },
  TL_LOAD_INCOMING: function () { return tlLoadIncoming({}); },
  TL_START: function (m) { return taStart({ kind: m.kind, keys: m.keys || [] }); }
};
async function schedRun(s) {
  const fn = SCH_RUNNERS[s.msg && s.msg.type];
  if (!fn) return 'Lượt chạy này không còn hỗ trợ';
  try { await fn(s.msg, s); return ''; } catch (e) { return String(e && e.message || e); }
}
function schedNotify(s, text) {
  try {
    chrome.notifications.create('fbgp-sch-' + s.id + '-' + Date.now(), {
      type: 'basic', iconUrl: 'icons/icon128.png', title: '⏰ Lịch chạy: ' + String(s.label || '').slice(0, 80), message: text
    });
  } catch (e) { /* */ }
}
function schedNextText(s, now) { return s.enabled && s.nextAt ? '\nLần tới: ' + SCH.fmtWhen(s.nextAt, now) : ''; }

/** Kiểm tra mọi lịch: tới giờ -> chạy / chờ / bỏ lỡ. */
function schedTick(reason) {
  return schedTx(async function (list) {
    if (!list.length) return null;
    let changed = SCH.restore(list, Date.now());
    for (const s of list) {
      if (!s.enabled) continue;
      const now = Date.now();
      const hrs = await schedHours(now);
      const busy = await schedBusy();
      const before = JSON.stringify(s);
      const r = SCH.plan(s, now, { busy: busy, hoursOn: hrs.hoursOn, inWindow: hrs.inWindow, nextOpen: hrs.nextOpen, hoursText: hrs.hoursText });
      if (JSON.stringify(s) !== before) changed = true;
      if (!r.action) continue;
      diag('sched.' + r.action, { id: s.id, kind: s.kind, label: s.label, reason: reason || '', due: r.due || (s.pending && s.pending.due) || null, retryAt: s.pending ? s.pending.retryAt : null });
      if (r.action === 'missed') schedNotify(s, s.lastResult.text + schedNextText(s, now));
      else if (r.action === 'busy-skip') schedNotify(s, s.lastResult.text + schedNextText(s, now));
      else if (r.action === 'run') {
        const err = await schedRun(s);
        SCH.finish(s, Date.now(), err);
        changed = true;
        diag('sched.fire', { id: s.id, kind: s.kind, label: s.label, ok: !err, error: err || undefined });
        schedNotify(s, (err ? s.lastResult.text : 'Đã bắt đầu đúng giờ hẹn – xem tiến trình ở thanh dưới bảng điều khiển.') + schedNextText(s, Date.now()));
      }
    }
    return changed ? list : null;
  });
}

// ---------------------------------------------------------------- tin nhắn từ bảng điều khiển
chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('SCHED_') !== 0) return;
  const reply = function (p) {
    Promise.resolve(p).then(function (x) { sendResponse({ ok: true, result: x }); },
      function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e) }); });
    return true;
  };
  const must = function (r) { if (!r.ok) throw new Error(r.error); return r; };
  switch (msg.type) {
    case 'SCHED_SAVE':
      return reply(schedTx(function (list) {
        const r = must(SCH.upsert(list, msg.schedule || {}, Date.now()));
        diag('sched.save', { id: r.schedule.id, kind: r.schedule.kind, when: r.schedule.when, nextAt: r.schedule.nextAt });
        return r;
      }).then(function (r) { return r.schedule; }));
    case 'SCHED_TOGGLE':
      return reply(schedTx(function (list) { return must(SCH.toggle(list, msg.id, !!msg.enabled, Date.now())); }).then(function (r) { diag('sched.toggle', { id: msg.id, on: !!msg.enabled }); return r.schedule; }));
    case 'SCHED_DELETE':
      return reply(schedTx(function (list) { diag('sched.delete', { id: msg.id }); return list.filter(function (s) { return s.id !== msg.id; }); }).then(function () { return true; }));
    case 'SCHED_RUN_NOW':
      return reply(schedTx(async function (list) {
        const s = list.find(function (x) { return x.id === msg.id; });
        if (!s) throw new Error('Không tìm thấy lịch');
        if (await schedBusy()) throw new Error('Đang có lượt khác chạy/tạm dừng – hãy dừng nó trước.');
        const err = await schedRun(s);
        SCH.finish(s, Date.now(), err, true);
        diag('sched.fire', { id: s.id, kind: s.kind, manual: true, ok: !err, error: err || undefined });
        if (err) { await chrome.storage.local.set({ [SCH_KEY]: list }); throw new Error(err); }
        return list;
      }).then(function () { return true; }));
    case 'SCHED_IMPORT':
      return reply(schedTx(function () {
        const out = SCH.importList(msg.list, Date.now());
        diag('sched.import', { n: out.length });
        return out;
      }).then(function (l) { return l.length; }));
    case 'SCHED_TICK':
      return reply(schedTick('manual').then(function () { return true; }));
    default: return;
  }
});

chrome.alarms.onAlarm.addListener(function (a) {
  if (a && a.name === ALARM_SCHED) { schArmedAt = undefined; schedTick('alarm').catch(function (e) { diag('sched.error', { error: String(e && e.message || e) }); }); }
});
// trình duyệt mở lại: báo thức có thể đã mất -> tính lại; chờ các mục khác chuyển lượt cũ sang "Tạm dừng" trước
chrome.runtime.onStartup.addListener(function () { setTimeout(function () { schedTick('startup').catch(function () {}); }, SCH_STARTUP_DELAY_MS); });
if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(function () { setTimeout(function () { schedTick('installed').catch(function () {}); }, 3000); });
// worker vừa thức dậy (sau khi bị Chrome tắt vì rảnh): kiểm tra lịch quá hạn, đặt lại báo thức
setTimeout(function () { schedTick('wake').catch(function () {}); }, 4000);
