/* Service worker – "Kết bạn hàng loạt" (nạp từ background.js bằng importScripts, sau bg-finder.js).
 *  - Danh sách nguồn: Google Sheet (tải CSV bằng cookie Google của người dùng) hoặc CSV dán / nhập.
 *  - Mỗi lượt: mở trang cá nhân trong cửa sổ chạy nền riêng, lướt đọc 2–6 giây, bấm "Thêm bạn bè" ở phần đầu trang, xác nhận.
 *  - Nhịp chạy dùng chung lib/pacing.js (loại "friend"): 10–15 người/lượt, chờ không đều, nghỉ giải lao, giới hạn ngày / tuần,
 *    giãn cách với lượt đăng bài / tham gia nhóm, khung giờ, tài khoản mới tăng dần.
 *  - Chạy thử: làm mọi bước trừ cú bấm cuối, báo nút sẽ bấm và trạng thái từng người (không ghi kết quả, không tính giới hạn).
 *  - Bị chặn / giới hạn / cần xác minh -> dừng ngay, tạm nghỉ lịch tự chạy 48 giờ.
 *  - Tuỳ chọn: tự chạy mỗi ngày vào các khung giờ (± 15 phút), ghi kết quả lại vào Sheet qua Apps Script. */
'use strict';
importScripts('lib/friends.js');
const FR = self.FBGPFriends;
const FR_KEY = 'friendState';
const FR_LISTS = 'friendLists';
const FR_STATUS = 'friendStatus';
const FR_LOG = 'friendLog';
const FR_RUNS = 'friendRuns';
const FR_SCHED = 'friendSchedule';
const FR_LOG_MAX = 5000;
const ALARM_FR_NEXT = 'fbgp-friend-next';
const ALARM_FR_WATCHDOG = 'fbgp-friend-watchdog';
const ALARM_FR_SCHED = 'fbgp-friend-sched';
const FR_FILES = ['content/selectors.js', 'content/friend.js'];
const FR_SAFETY_PAUSE_MS = 48 * 3600 * 1000;
const FR_SCHED_LATE_MS = 45 * 60000;    // trình duyệt đóng lúc tới giờ (trễ > 45 phút) -> bỏ lượt đó
const FR_SCHED_RETRY_MS = 20 * 60000;   // đang có lượt khác chạy -> thử lại sau 20 phút
const FR_CLOSED_NOTE = 'Cửa sổ chạy nền đã bị đóng → đã tạm dừng. Bấm “Tiếp tục” để mở lại.';
const FR_DEFAULT_SCHED = { on: false, slots: ['09:00', '12:00', '15:00'], listId: null, pausedUntil: null, pauseReason: '', nextAt: null, lastRunAt: null };

async function getFriend() { return (await chrome.storage.local.get(FR_KEY))[FR_KEY] || null; }
function friendActive(r) { return !!r && (r.status === 'running' || r.status === 'paused'); }
async function frEff() { return P.effective((await chrome.storage.local.get(PACING_KEY))[PACING_KEY] || {}, Date.now()); }
/** Nhịp riêng của kết bạn: nghỉ giải lao theo cấu hình "friend" của chế độ. */
function frPlanEff(eff, gapOverride) {
  const out = Object.assign({}, eff, { breakEvery: eff.friend.breakEvery, breakLen: eff.friend.breakLen });
  const g = gapOverride;
  if (Array.isArray(g) && g.length === 2 && g[0] >= 20 && g[1] >= g[0]) out.gaps = Object.assign({}, eff.gaps, { friend: [g[0], Math.min(g[1], 3600)] });
  return out;
}
function frGapOverride(g) {
  if (!Array.isArray(g) || g.length !== 2) return null;
  const a = Math.round(Number(g[0])), b = Math.round(Number(g[1]));
  if (!(a >= 20) || !(b >= a)) return null;
  return [a, Math.min(b, 3600)];
}
async function frSchedule() { return Object.assign({}, FR_DEFAULT_SCHED, (await chrome.storage.local.get(FR_SCHED))[FR_SCHED] || {}); }

let rLock = Promise.resolve();
function frUpdate(fn) {
  const p = rLock.then(async function () {
    const r = await getFriend();
    if (!r) return null;
    const before = { status: r.status, phase: r.phase, current: r.current };
    if (fn(r) === false) return r;
    const ch = {};
    Object.keys(before).forEach(function (k) { if (before[k] !== r[k]) ch[k] = r[k]; });
    if (Object.keys(ch).length) diag('friend.state', ch);
    r.updatedAt = Date.now();
    await chrome.storage.local.set({ [FR_KEY]: r });
    scheduleIndicators();
    return r;
  });
  rLock = p.catch(function () {});
  return p;
}
let rData = Promise.resolve();
/** Ghi dữ liệu kết bạn tuần tự: fn(values) -> object để set (null = bỏ qua). */
function frDataTx(keys, fn) {
  const p = rData.then(async function () {
    const v = await chrome.storage.local.get(keys);
    const upd = fn(v);
    if (upd && Object.keys(upd).length) await chrome.storage.local.set(upd);
    return upd;
  });
  rData = p.catch(function () {});
  return p;
}

// ---------------------------------------------------------------- tải danh sách từ Google Sheet
async function frLoadSheet(listId) {
  const lists = (await chrome.storage.local.get(FR_LISTS))[FR_LISTS] || [];
  const list = lists.find(function (l) { return l.id === listId; });
  if (!list) throw new Error('Không tìm thấy danh sách');
  if (!list.source || list.source.type !== 'sheet') throw new Error('Danh sách này nhập từ CSV – hãy dán / nhập lại CSV để cập nhật');
  const sh = FR.parseSheetUrl(list.source.url);
  if (!sh) throw new Error('Đường liên kết Google Sheet không đúng');
  let resp; let text = '';
  try {
    try {
      resp = await fetch(FR.exportUrl(sh.id, list.source.gid || sh.gid, Date.now()), { credentials: 'include', redirect: 'follow', cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
    } catch (e1) {
      resp = await fetch(FR.legacyExportUrl(sh.id, list.source.gid || sh.gid, Date.now()), { credentials: 'include', redirect: 'follow', cache: 'no-store' });
    }
    text = await resp.text();
  } catch (e) { throw new Error('Không tải được Google Sheet (mạng?): ' + (e && e.message || e)); }
  const err = FR.sheetFetchError(resp.status, resp.url, resp.headers && resp.headers.get ? resp.headers.get('content-type') : '', text);
  if (err) { diag('friend.sheet.error', { status: resp.status, url: String(resp.url || '').slice(0, 120) }); throw new Error(err); }
  const built = FR.buildPeople(FR.parseCsv(text), { headerRow: list.headerRow == null ? 'auto' : list.headerRow, map: list.map || null });
  let out = null;
  await frDataTx([FR_LISTS], function (v) {
    const ls = v[FR_LISTS] || [];
    const i = ls.findIndex(function (l) { return l.id === listId; });
    if (i < 0) return null;
    out = Object.assign({}, ls[i], { people: built.people, hasHeader: built.hasHeader, header: built.header, detected: built.map, lastRow: built.lastRow,
      invalid: built.invalid, dupes: built.dupes, loadedAt: Date.now(), loadError: '' });
    ls[i] = out;
    return { [FR_LISTS]: ls };
  });
  diag('friend.sheet.loaded', { list: listId, people: built.people.length, invalid: built.invalid });
  return out;
}

// ---------------------------------------------------------------- ghi kết quả lại vào Sheet
function frSheetGid(list) {
  const sh = FR.parseSheetUrl(list && list.source && list.source.url) || {};
  return (list && list.source && list.source.gid) || sh.gid || '0';
}
async function frWriteBack(list, rows, notes) {
  const wb = list && list.wb;
  if (!wb || !wb.on || !wb.url || !rows.length) return null;
  const payload = FR.writeBackPayload({ gid: frSheetGid(list), rows: rows, column: wb.column || 'G', noteColumn: wb.noteColumn || '', notes: notes, token: wb.token || '' });
  const r = await FR.writeBack(fetch, wb.url, payload);
  diag('friend.writeback', { ok: r.ok, rows: rows.length, error: r.error || '' });
  return r;
}
async function frTestWriteBack(listId, wbOverride) {
  const lists = (await chrome.storage.local.get(FR_LISTS))[FR_LISTS] || [];
  const list = lists.find(function (l) { return l.id === listId; }) || {};
  const wb = Object.assign({}, list.wb || {}, wbOverride || {});
  return FR.writeBack(fetch, wb.url, FR.writeBackPayload({ gid: frSheetGid(list), ping: true, token: wb.token || '' }));
}

// ---------------------------------------------------------------- tab (dùng chung cửa sổ chạy nền)
async function frNavigate(url) {
  const r0 = await getFriend();
  let tabId = r0 && r0.tabId;
  let windowId = r0 && r0.windowId;
  let resolveDone;
  const done = new Promise(function (res) { resolveDone = res; });
  let target = null; let sawLoading = false;
  const onUpd = function (id, info) {
    if (id !== target) return;
    if (info.status === 'loading') sawLoading = true;
    if (info.status === 'complete' && sawLoading) resolveDone(true);
  };
  const onRem = function (id) { if (id === target) resolveDone(false); };
  chrome.tabs.onUpdated.addListener(onUpd);
  chrome.tabs.onRemoved.addListener(onRem);
  try {
    if (!(await tabExists(tabId))) {
      tabId = null;
      // dùng lại tab/cửa sổ của lượt đăng bài / tìm nhóm đã xong (không đang chạy)
      const s = await getState(); const f = await getFinder();
      for (const o of [f, s]) {
        if (!o || o.status === 'running' || o.status === 'paused') continue;
        if (await tabExists(o.tabId)) { tabId = o.tabId; windowId = (await chrome.tabs.get(tabId)).windowId; break; }
        if (await windowExists(o.windowId)) { windowId = o.windowId; break; }
      }
    }
    if (tabId != null) {
      target = tabId;
      const t = await chrome.tabs.update(tabId, { url: url });
      if (t && t.windowId != null) windowId = t.windowId;
    } else {
      sawLoading = true;
      if (await windowExists(windowId)) {
        const tab = await chrome.tabs.create({ windowId: windowId, url: url, active: true });
        tabId = tab.id;
      } else {
        const w = await openPostWindow(url, false);
        tabId = w.tabId; windowId = w.windowId;
      }
      target = tabId;
      try { const t0 = await chrome.tabs.get(tabId); if (t0.status === 'complete' && t0.url && t0.url !== 'about:blank') resolveDone(true); } catch (e) { /* */ }
    }
    await frUpdate(function (st) {
      if (st.tabId === tabId && st.windowId === windowId) return false;
      st.tabId = tabId; st.windowId = windowId;
    });
    try { await chrome.tabs.update(tabId, { autoDiscardable: false }); } catch (e) { /* */ }
    await frEnsureGroup(tabId);
    const ok = await Promise.race([done, sleep(45000).then(function () { return false; })]);
    if (!ok) {
      const t = await chrome.tabs.get(tabId).catch(function () { return null; });
      if (!t) throw new StepError('Cửa sổ/tab chạy nền đã bị đóng');
      if (t.status !== 'complete') throw new StepError('Trang Facebook tải quá lâu (45 giây)');
    }
  } finally {
    chrome.tabs.onUpdated.removeListener(onUpd);
    if (chrome.tabs.onRemoved.removeListener) chrome.tabs.onRemoved.removeListener(onRem);
  }
  return tabId;
}
async function frEnsureGroup(tabId) {
  if (!chrome.tabGroups || !chrome.tabs.group) return null;
  try {
    const r = await getFriend();
    const tab = await chrome.tabs.get(tabId);
    if (r && r.groupId != null && tab.groupId === r.groupId) return r.groupId;
    const gid = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
    rememberGroup(gid, "bg-friends").catch(function () {});
    rLastGroupKey = '';
    await frUpdate(function (st) { if (st.tabId !== tabId) return false; st.groupId = gid; st.indCleared = false; });
    return gid;
  } catch (e) { diag('friend.tabs.group.error', { error: String(e && e.message || e) }); return null; }
}
async function injectFriend(tabId) {
  const r = await sendToTab(tabId, { type: 'FBGP_FRIEND_PING' });
  if (r && r.ok && r.friend) return;
  try { await chrome.scripting.executeScript({ target: { tabId: tabId }, files: FR_FILES }); }
  catch (e) { throw new StepError('Không chạy được script trên trang: ' + e.message); }
  await sleep(300);
  const r2 = await sendToTab(tabId, { type: 'FBGP_FRIEND_PING' });
  if (!r2 || !r2.ok) throw new StepError('Script kết bạn trên trang Facebook không phản hồi');
}

// ---------------------------------------------------------------- chỉ báo (gọi từ syncIndicators)
let rLastGroupKey = '';
let rLingerTimer = null;
function friendIndicatorFor(r) {
  if (!r || !r.items) return null;
  const total = r.items.length;
  const done = r.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
  const cur = Math.min(total, done + (r.phase === 'working' ? 1 : 0)) || Math.min(total, 1);
  const frac = cur + '/' + total;
  const wi = waitIndicator(r, done + '/' + total);
  if (wi) return { badge: frac.length <= 5 ? frac : '☕', color: wi.color, badgeColor: '#7c3aed', title: wi.title, final: false, tooltip: 'Tiện ích FB – ' + wi.title.slice(2) };
  const verb = r.dryRun ? '🧪 Chạy thử ' : '🤝 Kết bạn ';
  if (r.status === 'running') return { badge: frac.length <= 5 ? frac : '🤝', color: 'pink', badgeColor: '#be185d', title: verb + frac, final: false, tooltip: 'Tiện ích FB – ' + verb.slice(2).trim().toLowerCase() + ' ' + frac };
  if (r.status === 'paused') return { badge: '⏸', color: 'yellow', badgeColor: '#f59e0b', title: '⏸ Tạm dừng ' + done + '/' + total, final: false, tooltip: 'Tiện ích FB – tạm dừng kết bạn' };
  if (r.status === 'done') return { badge: '✓', color: 'green', badgeColor: '#188038', title: '✅ Xong ' + done + '/' + total, final: true, tooltip: 'Tiện ích FB – kết bạn xong' };
  return { badge: '', color: 'grey', badgeColor: '#5f6368', title: '⏹ Đã dừng ' + done + '/' + total, final: true, tooltip: 'Tiện ích FB' };
}
/** true = đã hiển thị chỉ báo kết bạn (bỏ qua chỉ báo đăng bài / tìm nhóm). */
async function friendIndicatorSync(r, s, f) {
  if (s && (s.status === 'running' || s.status === 'paused')) return false;
  if (f && finderActive(f)) return false;
  if (!r || (!friendActive(r) && r.indCleared)) return false;
  const ind = friendIndicatorFor(r);
  if (!ind) return false;
  await setBadge(ind.badge, ind.badgeColor, ind.tooltip);
  if (r.groupId != null && chrome.tabGroups && chrome.tabGroups.update) {
    const key = r.groupId + '|' + ind.title + '|' + ind.color;
    if (key !== rLastGroupKey) {
      try { await chrome.tabGroups.update(r.groupId, { title: ind.title, color: ind.color, collapsed: false }); rLastGroupKey = key; }
      catch (e) { rLastGroupKey = ''; await frUpdate(function (st) { if (st.groupId !== r.groupId) return false; st.groupId = null; }); }
    }
  }
  clearTimeout(rLingerTimer);
  if (ind.final) {
    const runId = r.runId;
    rLingerTimer = setTimeout(function () { friendClearIndicators(runId).catch(function () {}); }, FINAL_LINGER_MS);
  }
  return true;
}
async function friendClearIndicators(runId) {
  const r = await getFriend();
  if (!r || r.runId !== runId || friendActive(r)) return;
  await setBadge('', '', '');
  if (r.groupId != null && r.tabId != null && chrome.tabs.ungroup) { try { await chrome.tabs.ungroup(r.tabId); } catch (e) { /* */ } }
  rLastGroupKey = '';
  await frUpdate(function (st) { if (st.runId !== runId) return false; st.groupId = null; st.indCleared = true; });
  await maybeAutoClose('friend');
}

// ---------------------------------------------------------------- vòng đời
/** Kiểm tra trước khi bắt đầu (cũng dùng để ước tính ở bảng điều khiển) -> { n, eff, ci, week, weekLeft, cand, gate } */
async function frPlanRun(list, opts, now) {
  const d = await chrome.storage.local.get([FR_STATUS, FR_LOG]);
  const eff = await frEff();
  const plog = await getPlog();
  const ci = P.capInfo(eff, plog, 'friend', now);
  const week = FR.weekCount(d[FR_LOG] || [], now);
  const weekLeft = Math.max(0, eff.friend.weekCap - week);
  const statusMap = d[FR_STATUS] || {};
  const cand = (list.people || []).filter(function (p) { return FR.needsSend(p, statusMap); });
  const perRun = C.randInt(eff.friend.perRun[0], eff.friend.perRun[1]);
  const cnt = Math.round(Number(opts.count));
  const want = cnt > 0 ? Math.min(cnt, 200) : Math.max(1, Math.min(perRun, Number(opts.max) > 0 ? Number(opts.max) : perRun));
  const n = opts.dryRun ? Math.min(want, cand.length) : Math.min(want, ci.left, weekLeft, cand.length);
  return { eff: eff, plog: plog, ci: ci, week: week, weekLeft: weekLeft, cand: cand, want: want, n: n };
}
/** Bắt đầu 1 lượt kết bạn cho danh sách listId. opts: { listId, max?, auto? (lịch tự chạy), dryRun? (chạy thử – không bấm) } */
async function friendStart(opts) {
  opts = opts || {};
  const s = await getState();
  if (s && (s.status === 'running' || s.status === 'paused')) throw new Error('Đang có chiến dịch đăng bài chạy/tạm dừng – hãy dừng nó trước.');
  const f = await getFinder();
  if (finderActive(f)) throw new Error('Đang có lượt tìm/tham gia nhóm chạy – hãy dừng nó trước.');
  const cur = await getFriend();
  if (friendActive(cur)) throw new Error('Đang có lượt kết bạn chạy – hãy dừng nó trước.');
  if (typeof getFF === 'function' && ffActive(await getFF())) throw new Error('Đang có lượt “Lọc bạn bè” chạy – hãy dừng nó trước.');
  const list = ((await chrome.storage.local.get(FR_LISTS))[FR_LISTS] || []).find(function (l) { return l.id === opts.listId; });
  if (!list) throw new Error('Chưa chọn danh sách');
  const now = Date.now();
  const dry = !!opts.dryRun;
  const sched = await frSchedule();
  if (!dry && sched.pausedUntil && sched.pausedUntil > now) {
    throw new Error('Đang tạm nghỉ cho an toàn tới ' + C.formatTime(sched.pausedUntil) + ' (Facebook vừa chặn/giới hạn). Bấm “Tiếp tục lịch” nếu chắc chắn muốn chạy.');
  }
  const pl = await frPlanRun(list, opts, now);
  const eff = pl.eff;
  if (!dry && pl.ci.left <= 0) throw new Error(capText('friend', eff, pl.ci) + '. Hãy để mai gửi tiếp.');
  if (!dry && pl.weekLeft <= 0) throw new Error('7 ngày qua đã gửi ' + pl.week + '/' + eff.friend.weekCap + ' lời mời (giới hạn tuần) – hãy nghỉ vài ngày.');
  if (!pl.cand.length) throw new Error('Danh sách không còn ai cần gửi lời mời');
  let cand = pl.cand.slice(0, pl.n);
  if (eff.shuffle && !dry) cand = P.shuffleAvoid(cand, pl.plog.order.friend, function (x) { return x.key; });
  const gate = dry ? {} : P.gateStart({ type: 'friend', eff: eff, log: pl.plog, now: now });
  const prev = cur && !friendActive(cur) ? cur : null;
  const state = {
    runId: C.uid('fr_'), status: 'running', phase: 'idle', startedAt: now, endedAt: null, note: '',
    listId: list.id, listName: list.name || '', auto: !!opts.auto, dryRun: dry,
    items: cand.map(function (p) { return { key: p.key, url: p.url, name: p.name || '', row: p.row, status: 'pending', error: '', note: '', time: null }; }),
    current: -1, token: null, nextAt: null, waitTotal: 0, waitKind: null,
    tabId: prev && prev.tabId != null ? prev.tabId : null, windowId: prev ? prev.windowId : null, groupId: prev ? prev.groupId : null, indCleared: false,
    gapOverride: frGapOverride(opts.gaps), pace: P.initPace(frPlanEff(eff, frGapOverride(opts.gaps))), pacing: { preset: eff.preset, label: eff.label },
    caps: { day: pl.ci.cap, dayUsed: pl.ci.used, week: eff.friend.weekCap, weekUsed: pl.week },
    estimateMs: FR.estimateRunMs(frPlanEff(eff, frGapOverride(opts.gaps)), cand.length)
  };
  if (!dry && pl.n < pl.want && pl.n < pl.cand.length) state.note = 'Lượt này ' + pl.n + ' người (hôm nay còn ' + pl.ci.left + ', tuần còn ' + pl.weekLeft + ' lời mời)';
  if (gate.waitUntil) {
    state.phase = 'waiting'; state.nextAt = gate.waitUntil; state.waitTotal = gate.waitUntil - now;
    state.waitKind = gate.waitKind; state.waitReason = gate.reason;
  }
  await chrome.storage.local.set({ [FR_KEY]: state });
  diag('friend.start', { list: list.id, n: cand.length, auto: !!opts.auto, dry: dry, wait: gate.waitUntil ? gate.waitKind : null });
  scheduleIndicators();
  if (eff.shuffle && !dry) await plogTx(function (l) { return P.recordOrder(l, 'friend', cand.map(function (x) { return x.key; }), Date.now()); });
  await chrome.alarms.clear(ALARM_FR_NEXT);
  await chrome.alarms.clear(ALARM_FR_WATCHDOG);
  if (gate.waitUntil) await chrome.alarms.create(ALARM_FR_NEXT, { when: Math.max(gate.waitUntil, Date.now() + SHORT_DELAY_MS) });
  else friendStep();
  return state;
}
/** Ước tính cho bảng điều khiển (không bắt đầu): số người lượt này, thời gian, giới hạn ngày/tuần còn lại. */
async function friendEstimate(listId) {
  const list = ((await chrome.storage.local.get(FR_LISTS))[FR_LISTS] || []).find(function (l) { return l.id === listId; });
  if (!list) return null;
  const pl = await frPlanRun(list, {}, Date.now());
  const n = Math.min(Math.round((pl.eff.friend.perRun[0] + pl.eff.friend.perRun[1]) / 2), pl.ci.left, pl.weekLeft, pl.cand.length);
  return { n: n, ms: FR.estimateRunMs(pl.eff, n), dayLeft: pl.ci.left, dayCap: pl.ci.cap, weekLeft: pl.weekLeft, weekCap: pl.eff.friend.weekCap, left: pl.cand.length, label: pl.eff.label };
}

async function frScheduleNext(ms, kind, pace) {
  const when = Date.now() + ms;
  const r = await frUpdate(function (st) {
    st.phase = 'waiting'; st.nextAt = when; st.waitTotal = ms; st.waitKind = kind || 'gap';
    if (pace) st.pace = pace;
    if (kind !== 'cooldown') st.waitReason = '';
  });
  fNotifyWait(r);
  await chrome.alarms.create(ALARM_FR_NEXT, { when: Math.max(when, Date.now() + SHORT_DELAY_MS) });
  if (ms <= SHORT_DELAY_MS) setTimeout(friendStep, ms);
}

let rStepping = false;
let rKick = false;
async function friendStep() {
  if (rStepping) { rKick = true; return; }
  rKick = false;
  rStepping = true;
  let token = null;
  try {
    const r = await getFriend();
    if (!r || r.status !== 'running') return;
    if (r.phase === 'working') return;
    if (r.phase === 'waiting' && r.nextAt && Date.now() < r.nextAt - 500) {
      const remain = r.nextAt - Date.now();
      await chrome.alarms.create(ALARM_FR_NEXT, { when: Math.max(r.nextAt, Date.now() + SHORT_DELAY_MS) });
      if (remain <= SHORT_DELAY_MS) setTimeout(friendStep, remain);
      return;
    }
    await chrome.alarms.clear(ALARM_FR_NEXT);
    const idx = r.items.findIndex(function (i) { return i.status === 'pending'; });
    if (idx < 0) { await friendFinish('done'); return; }
    const eff = await frEff();
    const now = Date.now();
    if (!r.dryRun) {
      if (eff.hoursOn && !P.inWindow(now, eff.hours)) {
        const at = P.nextWindowStart(now, eff.hours);
        await frScheduleNext(at - now, 'hours');
        return;
      }
      const ci = P.capInfo(eff, await getPlog(), 'friend', now);
      if (ci.left <= 0) { await friendFinish('stopped', 'Đã đạt giới hạn: ' + capText('friend', eff, ci) + ' – phần còn lại để mai'); return; }
      const week = FR.weekCount((await chrome.storage.local.get(FR_LOG))[FR_LOG] || [], now);
      if (week >= eff.friend.weekCap) { await friendFinish('stopped', 'Đã đạt giới hạn tuần ' + week + '/' + eff.friend.weekCap + ' lời mời – phần còn lại để tuần sau'); return; }
    }
    if (r.tabId != null && WAIT_TITLES[r.waitKind]) sendToTab(r.tabId, { type: 'FBGP_IDLE' });
    token = C.uid('frj_');
    const tk = token;
    const r1 = await frUpdate(function (st) {
      st.phase = 'working'; st.current = idx; st.token = tk; st.nextAt = null;
      st.items[idx].status = 'working'; st.items[idx].time = Date.now(); st.items[idx].error = '';
    });
    const item = r1.items[idx];
    await chrome.alarms.create(ALARM_FR_WATCHDOG, { when: Date.now() + 3 * 60000 });
    const tabId = await frNavigate(item.url);
    await sleep(C.randInt(1500, 3500));
    const fresh = await getFriend();
    if (!fresh || fresh.token !== tk || fresh.status === 'stopped') return;
    const tab = await chrome.tabs.get(tabId);
    if (/facebook\.com\/(login|checkpoint)/i.test(tab.url || '')) throw new StepError('Facebook yêu cầu đăng nhập / xác minh tài khoản', true);
    await injectFriend(tabId);
    const done = r1.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
    const read = eff.friend.read.map(function (x) { return Math.round(x * 1000); });
    const resp = await sendToTab(tabId, { type: 'FBGP_FRIEND_ADD', token: tk, url: item.url, dryRun: !!r1.dryRun,
      human: { read: eff.readPause ? read : [800, 1500], step: P.STEP_PAUSE.slice() }, progress: { index: done + 1, total: r1.items.length } });
    if (!resp) throw new StepError('Script kết bạn trên trang không phản hồi');
    await friendHandle(tk, resp);
  } catch (e) {
    if (token) await friendHandle(token, { ok: false, status: 'error', error: e.message || String(e), stop: !!e.stop });
    else console.error('[FBGP] friendStep', e);
  } finally {
    rStepping = false;
    if (rKick) { rKick = false; setTimeout(friendStep, 0); }
  }
}

async function friendHandle(token, resp) {
  const r0 = await getFriend();
  if (!r0 || r0.token !== token) return;
  await chrome.alarms.clear(ALARM_FR_WATCHDOG);
  const idx = r0.current;
  const item = r0.items[idx];
  const now = Date.now();
  const dry = !!r0.dryRun;
  const allowed = ['sent', 'friends', 'no_button', 'skipped', 'cancelled', 'error'].concat(dry ? ['would_send'] : []);
  const status = resp.ok ? (allowed.indexOf(resp.status) >= 0 ? resp.status : 'error') : (resp.status === 'skipped' || resp.status === 'cancelled' ? resp.status : 'error');
  const clicked = !dry && resp.ok && status === 'sent' && !resp.already;
  const note = resp.note || '';
  const error = resp.error || '';
  // trạng thái từng người theo UID (không bao giờ gửi 2 lần), nhật ký gửi – chạy thử không ghi gì
  if (!dry && status !== 'cancelled' && status !== 'skipped' && !(status === 'error' && resp.stop)) {
    await frDataTx([FR_STATUS, FR_LOG], function (v) {
      const map = v[FR_STATUS] || {};
      const prev = map[item.key] || {};
      map[item.key] = { status: status, t: clicked || prev.status !== 'sent' ? now : (prev.t || now), listId: r0.listId,
        name: resp.name || item.name || prev.name || '', note: note, error: error, url: item.url };
      const log = (v[FR_LOG] || []).concat([{ t: now, key: item.key, listId: r0.listId, runId: r0.runId, status: clicked ? 'sent' : status, already: !!resp.already,
        name: resp.name || item.name || '', url: item.url, note: note || error }]);
      return { [FR_STATUS]: map, [FR_LOG]: log.slice(-FR_LOG_MAX) };
    });
  }
  const r = await frUpdate(function (st) {
    if (st.token !== token) return false;
    const it = st.items[idx];
    it.status = status; it.error = error; it.note = note; it.time = now;
    if (resp.button) it.button = resp.button;
    if (resp.name && !it.name) it.name = resp.name;
    st.token = null; st.phase = 'idle';
  });
  if (!r) return;
  if (clicked) { try { await plogAction('friend', true); } catch (e) { /* */ } }
  // ghi lại vào Sheet (tuỳ chọn): đã gửi / đã là bạn -> TRUE ở cột "đã gửi"
  if (!dry && (status === 'sent' || status === 'friends') && item.row) {
    const list = ((await chrome.storage.local.get(FR_LISTS))[FR_LISTS] || []).find(function (l) { return l.id === r.listId; });
    if (list && list.wb && list.wb.on) {
      try {
        const w = await frWriteBack(list, [item.row], { [item.row]: status === 'friends' ? 'Đã là bạn' : 'Đã gửi ' + C.formatTime(now) });
        if (w && !w.ok) await frUpdate(function (st) { if (st.runId !== r.runId || String(st.note || '').indexOf('Ghi Sheet') >= 0) return false; st.note = (st.note ? st.note + ' | ' : '') + 'Ghi Sheet lỗi: ' + w.error; });
      } catch (e) { /* */ }
    }
  }
  if (resp.stop) {
    if (!dry) await frSafetyPause(error || 'Facebook chặn/giới hạn');
    await friendFinish('stopped', 'Tự dừng: ' + (error || 'Facebook chặn/giới hạn') + (dry ? '' : ' – tạm nghỉ 2 ngày cho an toàn'));
    return;
  }
  const r2 = await getFriend();
  if (!r2 || r2.runId !== r.runId || r2.status !== 'running') return;
  if (!r2.items.some(function (i) { return i.status === 'pending'; })) { await friendFinish('done'); return; }
  const eff = frPlanEff(await frEff(), r2.gapOverride);
  const plan = P.planNext({ type: 'friend', eff: eff, pace: r2.pace || P.initPace(eff), now: Date.now(), counted: clicked,
    pending: r2.items.filter(function (i) { return i.status === 'pending'; }).length, log: await getPlog() });
  await frScheduleNext(plan.ms, plan.kind, plan.pace);
}

/** Bị chặn / giới hạn: tạm nghỉ 48 giờ (lịch tự chạy và nút Bắt đầu). */
async function frSafetyPause(reason) {
  const sc = await frSchedule();
  sc.pausedUntil = Date.now() + FR_SAFETY_PAUSE_MS;
  sc.pauseReason = String(reason || '').slice(0, 200);
  await chrome.storage.local.set({ [FR_SCHED]: sc });
  if (sc.on) await frArmSchedule(sc);
}

async function friendFinish(kind, note) {
  await chrome.alarms.clear(ALARM_FR_NEXT);
  await chrome.alarms.clear(ALARM_FR_WATCHDOG);
  const r = await frUpdate(function (st) {
    if (st.endedAt && (st.status === 'done' || st.status === 'stopped')) return false;
    st.status = kind === 'done' ? 'done' : 'stopped';
    st.phase = 'idle'; st.endedAt = Date.now(); st.nextAt = null; st.token = null;
    st.closeOk = autoCloseVerdict(kind, note, st);
    if (note) st.note = st.note ? st.note + ' | ' + note : note;
    st.items.forEach(function (it) { if (it.status === 'pending' || it.status === 'working') { it.status = 'cancelled'; if (!it.error) it.error = 'Chưa chạy (lượt đã dừng)'; } });
    CL.slimRun(st);
  });
  if (!r || !r.endedAt) return;
  if (r.tabId != null) sendToTab(r.tabId, { type: 'FBGP_IDLE' });
  const cnt = {};
  r.items.forEach(function (i) { cnt[i.status] = (cnt[i.status] || 0) + 1; });
  await frDataTx([FR_RUNS], function (v) {
    const runs = (v[FR_RUNS] || []).filter(function (x) { return x.runId !== r.runId; });
    runs.unshift({ runId: r.runId, listId: r.listId, listName: r.listName, auto: r.auto, dryRun: !!r.dryRun, startedAt: r.startedAt, endedAt: r.endedAt, status: r.status, note: r.note || '', counts: cnt });
    return { [FR_RUNS]: runs.slice(0, 100) };
  });
  diag('friend.finish', { status: r.status, counts: cnt, note: r.note, dry: !!r.dryRun });
  try {
    chrome.notifications.create('fbgp-' + r.runId, {
      type: 'basic', iconUrl: 'icons/icon128.png',
      title: (r.dryRun ? 'Chạy thử kết bạn: ' : 'Kết bạn: ') + (r.status === 'done' ? 'xong' : 'đã dừng'),
      message: (r.dryRun ? 'Sẽ gửi ' + (cnt.would_send || 0) : 'Đã gửi ' + (cnt.sent || 0)) + '/' + r.items.length + ' lời mời' + (r.note ? '\n' + r.note : '')
    });
  } catch (e) { /* */ }
  if (r.closeOk) scheduleAutoClose(FINAL_LINGER_MS + 500);
}

async function friendPause() {
  await chrome.alarms.clear(ALARM_FR_NEXT);
  const r = await frUpdate(function (st) { if (st.status !== 'running') return false; st.status = 'paused'; st.pausedAt = Date.now(); });
  fNotifyWait(r);
  return r;
}
async function friendResume() {
  const r = await frUpdate(function (st) {
    if (st.status !== 'paused') return false;
    st.status = 'running';
    if (st.phase === 'waiting' && st.nextAt && st.pausedAt) st.nextAt = Date.now() + Math.max(0, st.nextAt - st.pausedAt);
    st.pausedAt = null; st.note = String(st.note || '').split(' | ').filter(function (n) { return n.indexOf(FR_CLOSED_NOTE) < 0; }).join(' | ');
  });
  if (r && r.status === 'running') {
    if (r.phase === 'waiting' && r.nextAt) await frScheduleNext(Math.max(0, r.nextAt - Date.now()), r.waitKind);
    else friendStep();
  }
  return r;
}
async function friendStop() {
  const r = await getFriend();
  if (!friendActive(r)) return r;
  if (r.tabId != null && r.token) await sendToTab(r.tabId, { type: 'FBGP_FRIEND_CANCEL' });
  await friendFinish('stopped', USER_STOP_NOTE);
  return getFriend();
}
async function friendSkip() {
  const r = await getFriend();
  if (!r || !r.token) return;
  if (r.tabId != null) await sendToTab(r.tabId, { type: 'FBGP_FRIEND_CANCEL' });
  await friendHandle(r.token, { ok: false, status: 'skipped', error: 'Bỏ qua thủ công' });
}

// ---------------------------------------------------------------- lịch tự chạy mỗi ngày
async function frArmSchedule(sc) {
  sc = sc || await frSchedule();
  await chrome.alarms.clear(ALARM_FR_SCHED);
  if (!sc.on || !sc.slots || !sc.slots.length) {
    if (sc.nextAt) { sc.nextAt = null; await chrome.storage.local.set({ [FR_SCHED]: sc }); }
    return null;
  }
  const from = Math.max(Date.now(), sc.pausedUntil || 0);
  const at = FR.nextSlot(sc.slots, from);
  sc.nextAt = at;
  await chrome.storage.local.set({ [FR_SCHED]: sc });
  if (at) await chrome.alarms.create(ALARM_FR_SCHED, { when: at });
  diag('friend.sched.arm', { at: at });
  return at;
}
async function frScheduleFire() {
  const sc = await frSchedule();
  if (!sc.on) return;
  const now = Date.now();
  const due = sc.nextAt || now;
  if (now - due > FR_SCHED_LATE_MS) { diag('friend.sched.skip', { why: 'late', due: due }); await frArmSchedule(sc); return; }
  if (sc.pausedUntil && sc.pausedUntil > now) { diag('friend.sched.skip', { why: 'paused' }); await frArmSchedule(sc); return; }
  const s = await getState(); const f = await getFinder(); const r = await getFriend();
  const busy = (s && (s.status === 'running' || s.status === 'paused')) || finderActive(f) || friendActive(r) || (typeof getFF === 'function' && ffActive(await getFF()));
  if (busy) {
    if (now - due < 2 * 3600 * 1000) { await chrome.alarms.create(ALARM_FR_SCHED, { when: now + FR_SCHED_RETRY_MS }); diag('friend.sched.retry', {}); return; }
    await frArmSchedule(sc); return;
  }
  const lists = (await chrome.storage.local.get(FR_LISTS))[FR_LISTS] || [];
  const list = lists.find(function (l) { return l.id === sc.listId; }) || lists[0];
  let started = false; let err = '';
  if (list) {
    if (list.source && list.source.type === 'sheet') { try { await frLoadSheet(list.id); } catch (e) { err = e.message; } }
    if (!err) { try { await friendStart({ listId: list.id, auto: true }); started = true; } catch (e) { err = e.message; } }
  } else err = 'Chưa có danh sách';
  const sc2 = await frSchedule();
  sc2.lastRunAt = now; sc2.lastResult = started ? 'started' : err;
  await chrome.storage.local.set({ [FR_SCHED]: sc2 });
  diag('friend.sched.fire', { started: started, error: err });
  await frArmSchedule(sc2);
}
async function frSetSchedule(input) {
  const sc = await frSchedule();
  if (input.on != null) sc.on = !!input.on;
  if (input.slots != null) sc.slots = FR.parseSlots(Array.isArray(input.slots) ? input.slots.join(',') : input.slots);
  if (input.listId !== undefined) sc.listId = input.listId;
  if (input.resume) { sc.pausedUntil = null; sc.pauseReason = ''; }
  await chrome.storage.local.set({ [FR_SCHED]: sc });
  await frArmSchedule(sc);
  return frSchedule();
}

// ---------------------------------------------------------------- sự kiện
chrome.alarms.onAlarm.addListener(async function (alarm) {
  if (alarm.name === ALARM_FR_NEXT) friendStep();
  else if (alarm.name === ALARM_FR_SCHED) frScheduleFire().catch(function (e) { diag('friend.sched.error', { error: String(e && e.message || e) }); });
  else if (alarm.name === ALARM_FR_WATCHDOG) {
    const r = await getFriend();
    if (r && r.token) {
      if (r.tabId != null) await sendToTab(r.tabId, { type: 'FBGP_FRIEND_CANCEL' });
      await friendHandle(r.token, { ok: false, status: 'error', error: 'Quá thời gian xử lý (watchdog)' });
    }
  }
});
chrome.tabs.onRemoved.addListener(async function (tabId) {
  const r = await getFriend();
  if (!r || r.tabId !== tabId) return;
  if (friendActive(r)) { await chrome.alarms.clear(ALARM_FR_NEXT); await chrome.alarms.clear(ALARM_FR_WATCHDOG); }
  await frUpdate(function (st) {
    if (st.tabId !== tabId) return false;
    st.tabId = null; st.windowId = null; st.groupId = null;
    if (!friendActive(st)) return;
    const it = st.items[st.current];
    // có thể đã bấm Thêm bạn bè -> không tự gửi lại, đánh dấu lỗi để người dùng kiểm tra
    if (st.token && it && it.status === 'working') { it.status = 'error'; it.error = 'Cửa sổ bị đóng khi đang gửi – hãy mở trang kiểm tra lại'; it.time = Date.now(); }
    st.token = null; st.phase = 'idle'; st.nextAt = null;
    if (st.status === 'running') { st.status = 'paused'; st.pausedAt = Date.now(); }
    if (String(st.note || '').indexOf(FR_CLOSED_NOTE) < 0) st.note = st.note ? st.note + ' | ' + FR_CLOSED_NOTE : FR_CLOSED_NOTE;
  });
});
chrome.runtime.onStartup.addListener(async function () {
  await frUpdate(function (st) {
    if (!friendActive(st)) return false;
    const it = st.items[st.current];
    if (it && it.status === 'working') { it.status = 'error'; it.error = 'Trình duyệt đóng khi đang gửi – hãy kiểm tra lại'; }
    st.status = 'paused'; st.phase = 'idle'; st.token = null; st.nextAt = null; st.tabId = null; st.windowId = null; st.groupId = null; st.pausedAt = Date.now();
  });
});

chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('FRIEND_') !== 0) return;
  const reply = function (p) {
    Promise.resolve(p).then(function (x) { sendResponse({ ok: true, result: x }); },
      function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e) }); });
    return true;
  };
  switch (msg.type) {
    case 'FRIEND_LOAD': return reply(frLoadSheet(msg.listId));
    case 'FRIEND_START': return reply(friendStart({ listId: msg.listId, max: msg.max, count: msg.count, gaps: msg.gaps, dryRun: !!msg.dryRun }));
    case 'FRIEND_ESTIMATE': return reply(friendEstimate(msg.listId));
    case 'FRIEND_PAUSE': return reply(friendPause());
    case 'FRIEND_RESUME': return reply(friendResume());
    case 'FRIEND_STOP': return reply(friendStop());
    case 'FRIEND_SKIP': return reply(friendSkip());
    case 'FRIEND_WB_TEST': return reply(frTestWriteBack(msg.listId, msg.wb));
    case 'FRIEND_SCHEDULE': return reply(frSetSchedule(msg.schedule || {}));
    case 'FRIEND_CLEAR':
      return reply(getFriend().then(async function (r) {
        if (friendActive(r)) throw new Error('Lượt kết bạn đang chạy');
        await chrome.storage.local.remove(FR_KEY);
        scheduleIndicators();
      }));
    case 'FRIEND_OPEN_TAB':
      return reply(getFriend().then(async function (r) {
        if (!r || !(await tabExists(r.tabId))) throw new Error('Chưa có cửa sổ chạy nền đang mở');
        const t = await chrome.tabs.get(r.tabId);
        await focusPostWindow(t.windowId, r.tabId);
      }));
    default: return;
  }
});

(async function friendWake() {
  try {
    const r = await getFriend();
    if (r && r.status === 'running' && (r.phase === 'idle' || (r.phase === 'waiting' && r.nextAt && Date.now() >= r.nextAt))) friendStep();
    const sc = await frSchedule();
    if (sc.on && (!sc.nextAt || sc.nextAt < Date.now() - FR_SCHED_LATE_MS)) await frArmSchedule(sc);
  } catch (e) { /* */ }
})();
