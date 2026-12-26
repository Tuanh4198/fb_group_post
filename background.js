/* Service worker: điều phối hàng đợi đăng bài.
 * Trạng thái lưu trong chrome.storage.local["runState"] để sống sót khi worker bị tắt. */
importScripts('lib/common.js', 'lib/db.js', 'lib/ai.js', 'lib/finder.js', 'lib/pacing.js', 'lib/cleanup.js',
  'lib/bds.js', 'lib/bds-sched.js', 'lib/bds-store.js', 'lib/qrcode.js', 'lib/bds-build.js');

const C = self.FBGPCommon;
const P = self.FBGPPacing;
const AI = self.FBGPAI;
const CL = self.FBGPCleanup;
const BDS = self.FBGPBds;
const STATE_KEY = 'runState';
const HISTORY_KEY = 'history';
const HISTORY_MAX = 300;
const ALARM_NEXT = 'fbgp-next';
const ALARM_WATCHDOG = 'fbgp-watchdog';
const SHORT_DELAY_MS = 30000;

// ---------------------------------------------------------------- tiện ích
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

class StepError extends Error {
  constructor(msg, stop) { super(msg); this.stop = !!stop; }
}

async function getState() {
  const r = await chrome.storage.local.get(STATE_KEY);
  return r[STATE_KEY] || null;
}

// ---------------------------------------------------------------- nhịp chạy như người (lib/pacing.js)
const PACING_KEY = 'pacing';     // cài đặt "Tốc độ & an toàn"
const PLOG_KEY = 'pacingLog';    // đếm thao tác theo ngày, thao tác cuối theo loại, thứ tự lượt trước
/** Cấu hình nhịp chạy hiệu lực. Chưa có cài đặt (chưa di trú) -> giữ khoảng chờ cũ của lượt (legacyCfg). */
async function pacingEff(legacyCfg) {
  const r = await chrome.storage.local.get(PACING_KEY);
  return r[PACING_KEY] ? P.effective(r[PACING_KEY], Date.now()) : P.legacy(legacyCfg);
}
/** Cấu hình cho lượt đang chạy: lượt bắt đầu theo cài đặt cũ giữ nguyên tới hết; còn lại đọc cài đặt mới nhất. */
async function runPacing(st) {
  if (!st || !st.pace || st.pace.legacy) return P.legacy(st && st.config);
  const r = await chrome.storage.local.get(PACING_KEY);
  return P.effective(r[PACING_KEY] || {}, Date.now());
}
async function getPlog() { return P.logFor((await chrome.storage.local.get(PLOG_KEY))[PLOG_KEY], Date.now()); }
let plogLock = Promise.resolve();
/** Cập nhật nhật ký nhịp chạy tuần tự: fn(log) -> log mới. */
function plogTx(fn) {
  const p = plogLock.then(async function () {
    const l = fn(await getPlog());
    await chrome.storage.local.set({ [PLOG_KEY]: l });
    return l;
  });
  plogLock = p.catch(function () {});
  return p;
}
/** Ghi 1 thao tác thật (counts=false: chỉ ghi thời điểm, không tính vào giới hạn ngày). */
function plogAction(type, counts) { return plogTx(function (l) { return P.recordAction(l, type, Date.now(), counts); }); }
function capText(type, eff, ci) {
  return 'Hôm nay đã đủ ' + ci.used + '/' + ci.cap + ' ' + P.TYPE_LABEL[type] + ' – giới hạn mỗi ngày của chế độ “' + eff.label + '”' +
    (eff.ramp && eff.ramp.factor < 1 ? ' (tài khoản mới: ngày ' + (eff.ramp.day + 1) + '/7)' : '');
}
/** Di trú: tạo cài đặt nhịp chạy (khoảng chờ cũ chuyển vào "Tuỳ chỉnh"). */
async function migratePacing() {
  const r = await chrome.storage.local.get([PACING_KEY, 'settings', 'finderSettings']);
  const m = P.migrate(r[PACING_KEY], r.settings, r.finderSettings);
  if (m.changed) await chrome.storage.local.set({ [PACING_KEY]: m.pacing });
  return m.pacing;
}
/** Đang chờ dài ngoài giờ hoạt động -> không cần giữ máy thức. */
function busyRunning(st) { return !!st && st.status === 'running' && !(st.phase === 'waiting' && st.waitKind === 'hours'); }
const WAIT_TITLES = { break: ['☕ Nghỉ giải lao đến ', 'purple'], hours: ['🌙 Ngoài giờ – tiếp tục ', 'purple'], cooldown: ['⏳ Giãn cách – bắt đầu ', 'cyan'] };
/** Tiêu đề nhóm tab khi đang nghỉ giải lao / ngoài giờ / giãn cách (null = không áp dụng). */
function waitIndicator(st, frac) {
  if (!st || st.status !== 'running' || st.phase !== 'waiting' || !st.nextAt || !WAIT_TITLES[st.waitKind]) return null;
  const w = WAIT_TITLES[st.waitKind];
  return { title: w[0] + P.fmtClock(st.nextAt) + ' · ' + frac, color: w[1] };
}

// ---------------------------------------------------------------- nhật ký chẩn đoán (vòng 200 dòng)
const DIAG_KEY = 'diagLog';
const DIAG_MAX = 200;
const DIAG_STR_MAX = 4000;     // chuỗi quá dài trong 1 dòng chẩn đoán -> cắt
let diagQueue = Promise.resolve();
let diagBuf = [];
let diagPending = false;
/** Ghi các sự kiện đang chờ trong 1 lần (sự kiện tới trong lúc đang ghi được gộp vào lần ghi sau). */
async function diagWrite() {
  diagPending = false;
  const batch = diagBuf; diagBuf = [];
  if (!batch.length) return;
  const r = await chrome.storage.local.get(DIAG_KEY);
  const a = (Array.isArray(r[DIAG_KEY]) ? r[DIAG_KEY] : []).concat(batch);
  if (a.length > DIAG_MAX) a.splice(0, a.length - DIAG_MAX);
  await chrome.storage.local.set({ [DIAG_KEY]: a });
}
/** Ghi 1 sự kiện vào chrome.storage.local["diagLog"] (giữ 200 dòng gần nhất). Trước đây mỗi sự kiện đọc + ghi lại cả 200 dòng;
 *  nay các sự kiện liên tiếp được gộp thành 1 lần ghi. Không bao giờ ném lỗi. */
function diag(type, data) {
  const e = Object.assign({ t: Date.now() }, data || {}, { type: type });
  Object.keys(e).forEach(function (k) { if (typeof e[k] === 'string' && e[k].length > DIAG_STR_MAX) e[k] = e[k].slice(0, DIAG_STR_MAX) + '…'; });
  diagBuf.push(e);
  if (!diagPending) {
    diagPending = true;
    diagQueue = diagQueue.then(diagWrite).catch(function () {});
  }
  return diagQueue;
}
function stateSig(s) {
  return s ? { status: s.status, phase: s.phase, tabId: s.tabId, windowId: s.windowId, groupId: s.groupId, current: s.current, note: s.note || '' } : null;
}
/** Ghi chuyển trạng thái chạy (status/phase/tab/cửa sổ/nhóm/ghi chú) nếu có thay đổi. */
function diagTransition(before, s) {
  const a = before || {};
  const b = stateSig(s);
  const keys = ['status', 'phase', 'tabId', 'windowId', 'groupId', 'current', 'note'];
  const ch = {};
  keys.forEach(function (k) { if (a[k] !== b[k]) ch[k] = k === 'note' ? String(b[k]).slice(-200) : b[k]; });
  if (Object.keys(ch).length) diag('state', ch);
}
/** Thêm ghi chú (có cấu trúc trong st.notes, tóm tắt ở st.note), không lặp lại ghi chú đã có. */
function addNote(st, note, code) {
  if (!note) return;
  C.addRunNote(st, note, code);
}

let lock = Promise.resolve();
/** Cập nhật trạng thái nguyên tử: fn(state) sửa trực tiếp; trả về false để bỏ qua ghi. */
function update(fn) {
  const p = lock.then(async function () {
    const s = await getState();
    if (!s) return null;
    const before = stateSig(s);
    const r = fn(s);
    if (r === false) return s;
    // ghi chú tạm dừng (cửa sổ bị đóng, khởi động lại…) chỉ còn hiệu lực khi đang Tạm dừng
    C.migrateRunNotes(s);
    diagTransition(before, s);
    s.updatedAt = Date.now();
    await chrome.storage.local.set({ [STATE_KEY]: s });
    scheduleIndicators();
    return s;
  });
  lock = p.catch(function () {});
  return p;
}

async function setState(s) {
  diagTransition(null, s);
  s.updatedAt = Date.now();
  await chrome.storage.local.set({ [STATE_KEY]: s });
  scheduleIndicators();
  return s;
}

// ---------------------------------------------------------------- dashboard
async function openDashboard() {
  const url = chrome.runtime.getURL('dashboard.html');
  const tabs = await chrome.tabs.query({ url: url + '*' });
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    try { await chrome.windows.update(tabs[0].windowId, { focused: true }); } catch (e) { /* */ }
  } else {
    await chrome.tabs.create({ url: url });
  }
}
chrome.action.onClicked.addListener(function () { openDashboard(); });

// ---------------------------------------------------------------- cửa sổ đăng bài
// Tab đăng bài chạy trong một CỬA SỔ RIÊNG (không lấy focus) để người dùng vẫn dùng Chrome bình thường.
const WIN_W = 1100;
const WIN_H = 850;

async function tabExists(tabId) {
  if (tabId == null) return false;
  try { await chrome.tabs.get(tabId); return true; } catch (e) { return false; }
}
async function windowExists(windowId) {
  if (windowId == null || !chrome.windows || !chrome.windows.get) return false;
  try { await chrome.windows.get(windowId); return true; } catch (e) { return false; }
}

/** Tạo cửa sổ đăng bài mới (mặc định KHÔNG lấy focus). Trả về { windowId, tabId }. */
async function openPostWindow(url, focus) {
  const w = await chrome.windows.create({
    url: url, focused: !!focus, state: 'normal', width: WIN_W, height: WIN_H, type: 'normal'
  });
  let tabId = w && w.tabs && w.tabs[0] ? w.tabs[0].id : null;
  if (tabId == null) {
    const ts = await chrome.tabs.query({ windowId: w.id });
    tabId = ts[0] ? ts[0].id : null;
  }
  if (tabId == null) throw new StepError('Không mở được cửa sổ đăng bài');
  diag('api.windows.create', { windowId: w.id, tabId: tabId, focused: !!focus });
  await rememberOwnedWindow(w.id);
  return { windowId: w.id, tabId: tabId };
}

/** Đưa cửa sổ đăng bài lên trước (chế độ bán tự động / người dùng bấm "Xem tab đăng bài"). */
async function focusPostWindow(windowId, tabId) {
  try {
    if (tabId != null) await chrome.tabs.update(tabId, { active: true });
    const w = await chrome.windows.get(windowId);
    const props = { focused: true };
    if (w.state === 'minimized') props.state = 'normal';
    await chrome.windows.update(windowId, props);
  } catch (e) { /* cửa sổ đã đóng */ }
}

/** Mở URL trong tab đăng bài (tái sử dụng cửa sổ riêng) và chờ tải xong. Trả về tabId.
 *  focus=true (bán tự động): đưa cửa sổ lên trước; tự động: không bao giờ lấy focus. */
async function navigate(url, focus) {
  const s = await getState();
  let tabId = s && s.tabId;
  let windowId = s && s.windowId;

  let resolveDone;
  const done = new Promise(function (r) { resolveDone = r; });
  let targetTab = null;
  let sawLoading = false;
  const listener = function (id, info) {
    if (targetTab === null || id !== targetTab) return;
    if (info.status === 'loading') sawLoading = true;
    if (info.status === 'complete' && sawLoading) resolveDone(true);
  };
  const removed = function (id) { if (targetTab !== null && id === targetTab) resolveDone(false); };
  chrome.tabs.onUpdated.addListener(listener);
  chrome.tabs.onRemoved.addListener(removed);
  try {
    if (await tabExists(tabId)) {
      targetTab = tabId;
      const t = await chrome.tabs.update(tabId, focus ? { url: url, active: true } : { url: url });
      if (t && t.windowId != null) windowId = t.windowId;
    } else {
      sawLoading = true; // trang mới: chỉ cần chờ "complete"
      if (await windowExists(windowId)) {
        // cửa sổ đăng bài vẫn còn (người dùng chỉ đóng tab): mở tab mới trong đó
        const tab = await chrome.tabs.create({ windowId: windowId, url: url, active: true });
        tabId = tab.id;
        diag('api.tabs.create', { windowId: windowId, tabId: tabId });
      } else {
        const r = await openPostWindow(url, focus);
        tabId = r.tabId; windowId = r.windowId;
      }
      targetTab = tabId;
      try { const t0 = await chrome.tabs.get(tabId); if (t0.status === 'complete' && t0.url && t0.url !== 'about:blank') resolveDone(true); } catch (e) { /* */ }
    }
    await update(function (st) {
      const owned = Array.isArray(st.ownedTabs) ? st.ownedTabs : [];
      const known = owned.indexOf(tabId) >= 0;
      if (st.tabId === tabId && st.windowId === windowId && known) return false;
      st.tabId = tabId; st.windowId = windowId;
      if (!known) st.ownedTabs = owned.concat([tabId]).slice(-20);
    });
    // tránh Chrome tự "ngủ đông" (discard) tab khi thiếu RAM
    try { await chrome.tabs.update(tabId, { autoDiscardable: false }); } catch (e) { /* bản Chrome cũ */ }
    if (focus) await focusPostWindow(windowId, tabId);
    await ensureTabGroup(tabId);
    checkPostWindow();
    const ok = await Promise.race([done, sleep(45000).then(function () { return false; })]);
    if (!ok) {
      const t = await chrome.tabs.get(tabId).catch(function () { return null; });
      if (!t) throw new StepError('Cửa sổ/tab đăng bài đã bị đóng');
      if (t.status !== 'complete') throw new StepError('Trang nhóm tải quá lâu (45 giây)');
    }
  } finally {
    chrome.tabs.onUpdated.removeListener(listener);
    if (chrome.tabs.onRemoved.removeListener) chrome.tabs.onRemoved.removeListener(removed);
  }
  return tabId;
}

/** Kiểm tra cửa sổ đăng bài có bị thu nhỏ không (Chrome làm chậm trang khi thu nhỏ). */
async function checkPostWindow() {
  try {
    const s = await getState();
    if (!s || s.windowId == null || !chrome.windows || !chrome.windows.get) return false;
    let w;
    try { w = await chrome.windows.get(s.windowId); } catch (e) { return false; }
    const min = w.state === 'minimized';
    if (!!s.windowMinimized !== min) {
      await update(function (st) { if (st.windowId !== s.windowId) return false; st.windowMinimized = min; });
    }
    return min;
  } catch (e) { return false; }
}

/** Tab đăng bài còn sống không? Nếu tab chỉ bị chuyển sang cửa sổ khác (kéo tab, gộp cửa sổ…)
 *  thì nhận cửa sổ mới thay vì tạm dừng. Chỉ tạm dừng khi tab đăng bài THỰC SỰ không còn. */
async function verifyPostTarget(reason, info) {
  const s = await getState();
  if (!s) return;
  let t = null;
  if (s.tabId != null) { try { t = await chrome.tabs.get(s.tabId); } catch (e) { t = null; } }
  if (t) {
    diag('verify.alive', Object.assign({ reason: reason, tabId: t.id, windowId: t.windowId, oldWindowId: s.windowId }, info || {}));
    if (t.windowId !== s.windowId) {
      await update(function (st) { if (st.tabId !== t.id || st.windowId === t.windowId) return false; st.windowId = t.windowId; });
    }
    return;
  }
  diag('verify.gone', Object.assign({ reason: reason, tabId: s.tabId, windowId: s.windowId }, info || {}));
  await onPostWindowGone(s.tabId, s.windowId);
}

/** Cửa sổ/tab đăng bài bị người dùng đóng: tạm dừng chiến dịch kèm thông báo.
 *  expectTab/expectWin: chỉ xử lý nếu trạng thái vẫn trỏ tới đúng tab/cửa sổ đó (tránh xử lý 2 lần). */
async function onPostWindowGone(expectTab, expectWin) {
  const s0 = await getState();
  if (!s0) return;
  if (arguments.length && s0.tabId !== expectTab && (expectWin == null || s0.windowId !== expectWin)) return;
  const active = s0.status === 'running' || s0.status === 'paused';
  if (active) {
    await chrome.alarms.clear(ALARM_NEXT);
    await chrome.alarms.clear(ALARM_WATCHDOG);
  }
  await update(function (st) {
    if (expectTab !== undefined && st.tabId !== expectTab && (expectWin == null || st.windowId !== expectWin)) return false;
    if (st.tabId != null && Array.isArray(st.ownedTabs)) st.ownedTabs = st.ownedTabs.filter(function (x) { return x !== st.tabId; });
    st.tabId = null; st.windowId = null; st.groupId = null; st.windowMinimized = false;
    if (st.status !== 'running' && st.status !== 'paused') return;
    const it = st.items[st.current];
    if (st.token && it && it.status === 'posting') {
      if (st.phase === 'posting') {
        // có thể đã bấm Đăng -> không tự đăng lại để tránh trùng
        it.status = 'error';
        it.error = 'Cửa sổ đăng bài bị đóng khi đang đăng – hãy kiểm tra lại nhóm này';
        it.time = Date.now();
      } else { it.status = 'pending'; it.error = ''; }
    }
    st.token = null;
    st.phase = 'idle';
    st.nextAt = null;
    if (st.status === 'running') { st.status = 'paused'; st.pausedAt = Date.now(); }
    addNote(st, WINDOW_CLOSED_NOTE, 'window_closed');
  });
}
const WINDOW_CLOSED_NOTE = 'Cửa sổ đăng bài đã bị đóng → đã tạm dừng. Bấm “Tiếp tục” để mở lại cửa sổ và chạy tiếp.';

// ---------------------------------------------------------------- chỉ báo: nhóm tab, huy hiệu icon, giữ máy thức
const FINAL_LINGER_MS = 6000; // "✅ Xong" hiện ~6 giây rồi mới gỡ nhóm tab / tự đóng cửa sổ
let indTimer = null;
let lastBadgeKey = '';
let lastGroupKey = '';
let keepAwake = null;   // null: chưa đồng bộ trong phiên worker này -> lần đầu luôn gọi API (worker khởi động lại vẫn nhả khoá cũ)
let lingerTimer = null;

function progressOf(s) {
  const total = s.items.length;
  const done = s.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'posting'; }).length;
  return { done: done, total: total };
}

/** Trạng thái chỉ báo cho runState (hàm thuần – dùng cho test). */
function indicatorFor(s) {
  if (!s || !s.items) return null;
  const p = progressOf(s);
  const frac = p.done + '/' + p.total;
  const badgeText = frac.length <= 5 ? frac : (s.status === 'paused' ? '⏸' : '▶');
  const wi = waitIndicator(s, frac);
  if (wi) {
    return { badge: badgeText, badgeColor: '#7c3aed', title: wi.title, color: wi.color, final: false,
      tooltip: 'BĐS Poster – ' + wi.title.slice(2) };
  }
  if (s.status === 'running') {
    return { badge: badgeText, badgeColor: '#1a73e8', title: '🤖 Đang đăng ' + frac, color: 'blue', final: false,
      tooltip: 'BĐS Poster – đang đăng ' + frac + ' nhóm' };
  }
  if (s.status === 'paused') {
    return { badge: badgeText, badgeColor: '#f59e0b', title: '⏸ Tạm dừng ' + frac, color: 'yellow', final: false,
      tooltip: 'BĐS Poster – tạm dừng (' + frac + ')' };
  }
  if (s.status === 'done') {
    return { badge: '✓', badgeColor: '#188038', title: '✅ Xong ' + frac, color: 'green', final: true,
      tooltip: 'BĐS Poster – đã đăng xong ' + frac };
  }
  return { badge: '', badgeColor: '#5f6368', title: '⏹ Đã dừng ' + frac, color: 'grey', final: true,
    tooltip: 'BĐS Poster' };
}

function scheduleIndicators() {
  clearTimeout(indTimer);
  indTimer = setTimeout(function () { syncIndicators().catch(function (e) { console.warn('[FBGP] indicators', e); }); }, 50);
}

async function setBadge(text, color, tooltip) {
  const key = text + '|' + color + '|' + tooltip;
  if (key === lastBadgeKey) return;
  lastBadgeKey = key;
  const a = chrome.action;
  if (!a || !a.setBadgeText) return;
  try {
    await a.setBadgeText({ text: text });
    if (text && a.setBadgeBackgroundColor) await a.setBadgeBackgroundColor({ color: color });
    if (a.setTitle) await a.setTitle({ title: tooltip || 'Mở bảng điều khiển BĐS Poster' });
  } catch (e) { /* bỏ qua */ }
}

function syncKeepAwake(s) {
  const want = !!(s && s.status === 'running');
  if (want === keepAwake) return;
  keepAwake = want;
  if (!chrome.power) return;
  try {
    if (want) chrome.power.requestKeepAwake('system');
    else chrome.power.releaseKeepAwake();
  } catch (e) { /* bỏ qua */ }
}

async function syncIndicators() {
  const s = await getState();
  // "Tìm & tham gia nhóm" (bg-finder.js) dùng chung huy hiệu/nhóm tab khi chiến dịch đăng bài không chạy
  const f = typeof getFinder === 'function' ? await getFinder() : null;
  const fr = typeof getFriend === 'function' ? await getFriend() : null;
  const ff = typeof getFF === 'function' ? await getFF() : null;
  syncKeepAwake({ status: busyRunning(s) || busyRunning(f) || busyRunning(fr) || busyRunning(ff) ? 'running' : 'idle' });
  // "Lọc bạn bè" (bg-ffilter.js): tải dữ liệu / huỷ kết bạn đang chạy hoặc vừa xong
  if (ff && typeof ffIndicatorSync === 'function' && await ffIndicatorSync(ff, s, f, fr)) return;
  // "Kết bạn hàng loạt" (bg-friends.js): lượt đang chạy hoặc vừa xong (chưa gỡ chỉ báo) và không có lượt khác chạy
  if (fr && typeof friendIndicatorSync === 'function') {
    const finderNewer = f && !finderActive(f) && !f.indCleared && (f.endedAt || 0) > (fr.endedAt || 0) && !friendActive(fr);
    if (!finderNewer && await friendIndicatorSync(fr, s, f)) return;
  }
  if (f && typeof finderIndicatorSync === 'function' && await finderIndicatorSync(f, s)) return;
  const ind = indicatorFor(s);
  if (!ind) { await setBadge('', '', ''); return; }
  await setBadge(ind.badge, ind.badgeColor, ind.tooltip);
  if (s.groupId != null && chrome.tabGroups && chrome.tabGroups.update) {
    const key = s.groupId + '|' + ind.title + '|' + ind.color;
    if (key !== lastGroupKey) {
      try {
        await chrome.tabGroups.update(s.groupId, { title: ind.title, color: ind.color, collapsed: false });
        lastGroupKey = key;
      } catch (e) {
        lastGroupKey = '';
        await update(function (st) { if (st.groupId !== s.groupId) return false; st.groupId = null; });
      }
    }
  }
  clearTimeout(lingerTimer);
  if (ind.final) {
    // hiện "✅ Xong" vài giây rồi gỡ nhóm tab & xoá huy hiệu
    const runId = s.runId;
    lingerTimer = setTimeout(function () { clearFinalIndicators(runId).catch(function () {}); }, FINAL_LINGER_MS);
  }
}

async function clearFinalIndicators(runId) {
  const s = await getState();
  if (s && (s.runId !== runId || (s.status !== 'done' && s.status !== 'stopped'))) return;
  await setBadge('', '', '');
  if (s && s.groupId != null && s.tabId != null && chrome.tabs.ungroup) {
    try { await chrome.tabs.ungroup(s.tabId); } catch (e) { /* tab đã đóng */ }
  }
  if (s && s.groupId != null) {
    lastGroupKey = '';
    await update(function (st) { if (st.runId !== runId) return false; st.groupId = null; });
  }
  await maybeAutoClose('post');
}

// ---------------------------------------------------------------- tự đóng cửa sổ chạy nền khi xong
const OWNED_WIN_KEY = 'ownedWindows';   // cửa sổ do tiện ích tạo (chỉ những cửa sổ này mới được tự đóng)
const ALARM_AUTOCLOSE = 'fbgp-autoclose';
const AUTOCLOSE_FOCUS_MS = 30000;       // người dùng vừa xem/thao tác cửa sổ trong 30 giây -> hoãn 30 giây
const USER_STOP_NOTE = 'Người dùng bấm Dừng';
const lastUserFocus = {};               // windowId -> thời điểm người dùng focus gần nhất
let autoCloseTimer = null;

async function rememberOwnedWindow(wid) {
  if (wid == null) return;
  const list = (await chrome.storage.local.get(OWNED_WIN_KEY))[OWNED_WIN_KEY] || [];
  if (list.indexOf(wid) >= 0) return;
  await chrome.storage.local.set({ [OWNED_WIN_KEY]: list.concat([wid]).slice(-20) });
}
async function forgetOwnedWindow(wid) {
  const list = (await chrome.storage.local.get(OWNED_WIN_KEY))[OWNED_WIN_KEY] || [];
  if (list.indexOf(wid) < 0) return;
  await chrome.storage.local.set({ [OWNED_WIN_KEY]: list.filter(function (x) { return x !== wid; }) });
}

/** Lượt chạy kết thúc có được tự đóng cửa sổ không (hàm thuần).
 *  Đóng: xong bình thường, người dùng bấm Dừng, hết giới hạn trong ngày của tiện ích.
 *  Giữ lại: Facebook chặn/giới hạn, cần đăng nhập/xác minh ("Tự dừng: …"), nhóm cuối cùng bị lỗi (để người dùng xem trang). */
function autoCloseVerdict(kind, note, st) {
  const n = String(note || '');
  if (kind !== 'done') {
    if (/^Tự dừng/.test(n)) return false;
    if (n === USER_STOP_NOTE) return true;
    return /giới hạn/i.test(n);
  }
  const last = st && st.items && st.current >= 0 ? st.items[st.current] : null;
  return !(last && last.status === 'error');
}

function scheduleAutoClose(ms) {
  clearTimeout(autoCloseTimer);
  autoCloseTimer = setTimeout(function () { autoCloseAll().catch(function () {}); }, ms);
  // lưới an toàn nếu service worker bị tắt giữa chừng (alarm tối thiểu ~30 giây)
  chrome.alarms.create(ALARM_AUTOCLOSE, { when: Date.now() + Math.max(ms, SHORT_DELAY_MS) + 1000 });
}
async function autoCloseAll() {
  await maybeAutoClose('post');
  if (typeof getFinder === 'function') await maybeAutoClose('find');
  if (typeof getFriend === 'function') await maybeAutoClose('friend');
  if (typeof getFF === 'function') await maybeAutoClose('ffilter');
}

/** Đóng cửa sổ chạy nền của lượt vừa xong (kind 'post' | 'find') nếu đủ điều kiện.
 *  Chỉ đóng cửa sổ do tiện ích tạo; nếu người dùng đã mở thêm tab của họ trong đó thì chỉ đóng tab của tiện ích. */
async function maybeAutoClose(kind) {
  const s = await getState();
  const f = typeof getFinder === 'function' ? await getFinder() : null;
  const fr = typeof getFriend === 'function' ? await getFriend() : null;
  const ff = typeof getFF === 'function' ? await getFF() : null;
  const st = kind === 'post' ? s : (kind === 'friend' ? fr : (kind === 'ffilter' ? ff : f));
  if (!st || !st.closeOk || !st.endedAt || (st.status !== 'done' && st.status !== 'stopped')) return false;
  if (st.chaining) return false;                                   // còn bước nối tiếp (tìm -> đánh giá -> tham gia)
  const active = function (x) { return !!x && (x.status === 'running' || x.status === 'paused'); };
  if (active(s) || active(f) || active(fr) || active(ff)) return false;          // cửa sổ đang được lượt khác dùng / tạm dừng
  const wid = st.windowId;
  if (wid == null) return false;
  const pc = P.normalize((await chrome.storage.local.get(PACING_KEY))[PACING_KEY]);
  if (!pc.autoCloseWindow) return false;
  const owned = (await chrome.storage.local.get(OWNED_WIN_KEY))[OWNED_WIN_KEY] || [];
  if (owned.indexOf(wid) < 0) { diag('autoclose.skip', { kind: kind, windowId: wid, why: 'not_owned' }); return false; }
  if (!(await windowExists(wid))) { await forgetOwnedWindow(wid); return false; }
  const seen = lastUserFocus[wid];
  if (seen && Date.now() - seen < AUTOCLOSE_FOCUS_MS) {
    diag('autoclose.postpone', { kind: kind, windowId: wid });
    scheduleAutoClose(AUTOCLOSE_FOCUS_MS - (Date.now() - seen) + 50);
    return false;
  }
  const ours = [];
  [s, f, fr, ff].forEach(function (x) {
    if (!x) return;
    if (x.tabId != null) ours.push(x.tabId);
    (Array.isArray(x.ownedTabs) ? x.ownedTabs : []).forEach(function (t) { ours.push(t); });
  });
  let inWin = [];
  try { inWin = await chrome.tabs.query({ windowId: wid }); } catch (e) { /* */ }
  const mine = inWin.filter(function (t) { return ours.indexOf(t.id) >= 0; }).map(function (t) { return t.id; });
  const others = inWin.filter(function (t) { return ours.indexOf(t.id) < 0; });
  // chỉ báo "✅ Xong" chưa kịp gỡ (bộ hẹn giờ chỉ báo bị đặt lại) -> gỡ nhóm tab & huy hiệu trước khi đóng
  if (st.groupId != null && st.tabId != null && chrome.tabs.ungroup) { try { await chrome.tabs.ungroup(st.tabId); } catch (e) { /* */ } await setBadge('', '', ''); }
  // xoá id đã lưu trước khi đóng (để các sự kiện onRemoved không coi là "người dùng đóng cửa sổ")
  await update(function (x) {
    if (x.windowId !== wid && mine.indexOf(x.tabId) < 0) return false;
    if (Array.isArray(x.ownedTabs)) x.ownedTabs = x.ownedTabs.filter(function (t) { return mine.indexOf(t) < 0; });
    x.tabId = null; x.windowId = null; x.groupId = null; x.windowMinimized = false;
  });
  if (typeof fUpdate === 'function') {
    await fUpdate(function (x) {
      if (x.windowId !== wid && mine.indexOf(x.tabId) < 0) return false;
      x.tabId = null; x.windowId = null; x.groupId = null;
    });
  }
  if (typeof frUpdate === 'function') {
    await frUpdate(function (x) {
      if (x.windowId !== wid && mine.indexOf(x.tabId) < 0) return false;
      x.tabId = null; x.windowId = null; x.groupId = null;
    });
  }
  if (typeof ffUpdate === 'function') {
    await ffUpdate(function (x) {
      if (x.windowId !== wid && mine.indexOf(x.tabId) < 0) return false;
      x.tabId = null; x.windowId = null; x.groupId = null;
    });
  }
  await forgetOwnedWindow(wid);
  delete lastUserFocus[wid];
  syncKeepAwake({ status: 'idle' });
  try {
    if (others.length) { if (mine.length) await chrome.tabs.remove(mine); }
    else if (chrome.windows && chrome.windows.remove) await chrome.windows.remove(wid);
    else if (mine.length) await chrome.tabs.remove(mine);
  } catch (e) { diag('autoclose.error', { error: String(e && e.message || e) }); }
  diag('autoclose.done', { kind: kind, windowId: wid, tabsClosed: mine.length, keptUserTabs: others.length });
  return true;
}

/** Đưa tab đăng bài vào nhóm tab "🤖 Đang đăng…" (tạo lại nếu người dùng đã gỡ/di chuyển).
 *  Không có API tabGroups -> bỏ qua im lặng. */
async function ensureTabGroup(tabId) {
  if (!chrome.tabGroups || !chrome.tabs.group) return null;
  try {
    const s = await getState();
    const tab = await chrome.tabs.get(tabId);
    if (s && s.groupId != null && tab.groupId === s.groupId) return s.groupId;
    // QUAN TRỌNG: luôn chỉ rõ cửa sổ của tab. Thiếu createProperties.windowId, Chrome tạo nhóm ở
    // "cửa sổ hiện tại" (với service worker = cửa sổ hoạt động gần nhất, tức cửa sổ chính của người dùng)
    // và KÉO tab sang đó -> cửa sổ đăng bài rỗng, tự đóng -> chiến dịch bị tạm dừng (lỗi v1.2.1).
    const gid = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
    rememberGroup(gid, "background").catch(function () {});
    diag('api.tabs.group', { tabId: tabId, windowId: tab.windowId, groupId: gid });
    lastGroupKey = '';
    await update(function (st) { if (st.tabId !== tabId) return false; st.groupId = gid; });
    return gid;
  } catch (e) {
    diag('api.tabs.group.error', { tabId: tabId, error: String(e && e.message || e) });
    return null;
  }
}

function sendToTab(tabId, msg) {
  return new Promise(function (resolve) {
    try {
      chrome.tabs.sendMessage(tabId, msg, function (resp) {
        if (chrome.runtime.lastError) resolve(null); else resolve(resp || null);
      });
    } catch (e) { resolve(null); }
  });
}

async function ensureContentScript(tabId) {
  for (let i = 0; i < 3; i++) {
    const r = await sendToTab(tabId, { type: 'FBGP_PING' });
    if (r && r.ok) return true;
    await sleep(1000);
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['content/selectors.js', 'content/poster.js'] });
  } catch (e) {
    throw new StepError('Không chạy được script trên trang: ' + e.message);
  }
  await sleep(500);
  const r = await sendToTab(tabId, { type: 'FBGP_PING' });
  if (!r || !r.ok) throw new StepError('Script trên trang Facebook không phản hồi');
  return true;
}

// ---------------------------------------------------------------- nội dung từng nhóm
const POSTLOG_KEY = 'groupPostLog'; // { [groupId]: [{ t, text }] } – 14 ngày gần nhất, để tránh đăng bài gần trùng

/** Chọn nội dung đăng cho item theo nguồn: { text, source, note }.
 *  - spintax: giải spintax ngẫu nhiên
 *  - variants: biến thể đã lưu (xoay vòng) + giải spintax bên trong
 *  - ai: bài đã tạo & duyệt TRƯỚC khi chạy (it.preText) – không gọi AI trong lúc đăng.
 *        Không có bài (AI lỗi/không đạt kiểm tra) -> bài gốc spintax, ghi chú lại. */
function contentFor(s, idx) {
  const cfg = s.config;
  const item = s.items[idx];
  if (cfg.contentSource === 'variants' && cfg.variants && cfg.variants.length) {
    const vi = (item.variantIdx != null ? item.variantIdx : 0) % cfg.variants.length;
    return { text: C.resolveSpintax(cfg.variants[vi]), source: 'Biến thể #' + (vi + 1), note: '' };
  }
  if (cfg.contentSource === 'ai') {
    if (item.preText) return { text: C.resolveSpintax(item.preText), source: item.preSource || 'AI tạo mới', note: item.preNote || '' };
    return {
      text: C.resolveSpintax(cfg.content), source: 'Bài gốc (spintax)',
      note: 'AI lỗi → dùng bài gốc' + (item.preNote ? ': ' + item.preNote : '')
    };
  }
  return { text: C.resolveSpintax(cfg.content), source: 'Bài gốc (spintax)', note: '' };
}

const CYCLE_KEY = 'postCycles';      // nhóm đã đăng trong chu kỳ theo từng danh sách
const LASTPOST_KEY = 'groupLastPost'; // { [groupKey]: { status, time } } – hiện trong bảng danh sách nhóm

async function recordCycle(item, status, mode) {
  if (['success', 'pending_approval', 'error'].indexOf(status) < 0) return;
  const gk = String(item.id).toLowerCase();
  const now = Date.now();
  const r = await chrome.storage.local.get([CYCLE_KEY, LASTPOST_KEY]);
  const upd = {};
  const last = Object.assign({}, r[LASTPOST_KEY] || {});
  last[gk] = { status: status, time: now };
  upd[LASTPOST_KEY] = last;
  if (item.listIds && item.listIds.length) upd[CYCLE_KEY] = C.cycleRecord(r[CYCLE_KEY] || {}, item.listIds, gk, status, now, mode);
  await chrome.storage.local.set(upd);
}

async function recordPosted(groupId, text) {
  if (!text) return;
  const r = await chrome.storage.local.get(POSTLOG_KEY);
  let log = AI.prunePostLog(r[POSTLOG_KEY] || {}, Date.now());
  log = AI.recordPost(log, groupId, text, Date.now());
  await chrome.storage.local.set({ [POSTLOG_KEY]: log });
}

// ---------------------------------------------------------------- BĐS: bình luận đầu kèm link UTM
/** Thông tin BĐS gắn với bài mẫu tạo từ tin nhadathd.com (null nếu là bài thường). */
function bdsMeta(tpl) {
  const b = tpl && tpl.bds;
  if (!b || !b.path || !b.siteUrl || b.firstComment === false) return null;
  return { kind: b.kind === 'article' ? 'article' : 'listing', siteUrl: String(b.siteUrl), path: String(b.path),
    slug: String(b.slug || ''), comment: String(b.comment || BDS.commentSpin(b.kind)) };
}

/** Bình luận cho từng nhóm: link có utm_campaign = nhóm, utm_content = tin. */
function commentFor(s, item) {
  const b = s.config && s.config.bds;
  if (!b) return '';
  try {
    const url = BDS.utmUrl(b.siteUrl, b.path, { campaign: BDS.groupCampaign(item), content: b.slug });
    return BDS.fillLink(C.resolveSpintax(b.comment), url);
  } catch (e) { return ''; }
}

// ---------------------------------------------------------------- vòng đời chiến dịch
async function startCampaign(cfg) {
  const cur = await getState();
  if (cur && (cur.status === 'running' || cur.status === 'paused')) {
    throw new Error('Đang có chiến dịch chạy/tạm dừng. Hãy dừng nó trước.');
  }
  const frz = typeof getFriend === 'function' ? await getFriend() : null;
  if (frz && (frz.status === 'running' || frz.status === 'paused')) throw new Error('Đang có lượt kết bạn chạy/tạm dừng – hãy dừng nó trước.');
  if (typeof getFF === 'function' && ffActive(await getFF())) throw new Error('Đang có lượt “Lọc bạn bè” chạy – hãy dừng nó trước.');
  const fz = typeof getFinder === 'function' ? await getFinder() : null;
  if (fz && (fz.status === 'running' || fz.status === 'paused')) {
    throw new Error('Đang có lượt tìm/tham gia nhóm chạy – hãy dừng nó ở mục "Tìm & tham gia nhóm" trước.');
  }
  let tpl;
  if (cfg.postKind === 'daily') {
    // "Bài theo ngày": bản nháp theo ngày, không nằm trong thư viện bài mẫu
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.dailyDate || '')) ? cfg.dailyDate : C.localDate();
    const dp = (await chrome.storage.local.get('dailyPosts')).dailyPosts || {};
    const d = dp[date];
    if (!d) throw new Error('Chưa có bài cho ngày ' + C.formatDateVi(date));
    tpl = { id: 'daily:' + date, name: 'Bài ngày ' + C.formatDateVi(date), content: d.content || '', imageIds: d.imageIds || [], variants: d.variants || [] };
  } else {
    const data = await chrome.storage.local.get('templates');
    tpl = (data.templates || []).find(function (t) { return t.id === cfg.templateId; });
    if (!tpl) throw new Error('Không tìm thấy bài viết mẫu');
  }
  if (!String(tpl.content || '').trim() && !(tpl.imageIds || []).length) throw new Error('Bài viết mẫu đang trống');

  const seen = Object.create(null);
  let groups = (cfg.groups || []).filter(function (g) {
    const k = String(g.id).toLowerCase();
    if (!g.url || seen[k]) return false;
    seen[k] = true;
    return true;
  });
  if (!groups.length) throw new Error('Chưa chọn nhóm nào');

  let delayMin = Math.max(5, Number(cfg.delayMin) || 60);
  let delayMax = Math.max(delayMin, Number(cfg.delayMax) || 150);
  const eff = await pacingEff({ delayMin: delayMin, delayMax: delayMax });
  const plog = await getPlog();
  const ci = P.capInfo(eff, plog, 'post', Date.now());
  if (ci.left <= 0) throw new Error(capText('post', eff, ci) + '. Hãy để mai đăng tiếp hoặc đổi chế độ ở mục “Tốc độ & an toàn”.');

  // thứ tự ngẫu nhiên mỗi lượt, tránh lặp lại đúng thứ tự lượt trước
  if (cfg.shuffle) groups = eff.legacy ? C.shuffle(groups) : P.shuffleAvoid(groups, plog.order.post);
  const maxGroups = Math.max(1, Number(cfg.maxGroups) || 20);
  const truncated = groups.length > maxGroups ? groups.length - maxGroups : 0;
  groups = groups.slice(0, maxGroups);
  const notes = [];
  if (truncated) notes.push('Đã cắt bớt ' + truncated + ' nhóm do giới hạn ' + maxGroups + ' nhóm/lượt');
  if (ci.cap != null && groups.length > ci.left) notes.push('Hôm nay chỉ còn ' + ci.left + '/' + ci.cap + ' bài theo chế độ “' + eff.label + '” – các nhóm còn lại để mai đăng tiếp');
  const gate = P.gateStart({ type: 'post', eff: eff, log: plog, now: Date.now() });

  const SOURCES = ['spintax', 'variants', 'ai'];
  const contentSource = SOURCES.indexOf(cfg.contentSource) >= 0 ? cfg.contentSource : 'spintax';
  const variants = (tpl.variants || []).filter(function (v) { return typeof v === 'string' && v.trim(); });
  if (contentSource === 'variants' && !variants.length) {
    throw new Error('Bài mẫu chưa có biến thể đã lưu – hãy tạo bằng "✨ AI tạo biến thể" hoặc chọn nguồn "Bài gốc (spintax)"');
  }
  const assign = contentSource === 'variants' ? AI.assignVariants(groups.length, variants.length) : [];
  const pre = (cfg.assigned && typeof cfg.assigned === 'object') ? cfg.assigned : {};

  const prevTab = cur && cur.tabId;
  const state = {
    runId: C.uid('run_'),
    status: 'running',
    phase: 'idle',
    startedAt: Date.now(),
    endedAt: null,
    note: notes.join(' | '),
    config: {
      templateId: tpl.id,
      templateName: tpl.name,
      content: tpl.content || '',
      imageIds: (tpl.imageIds || []).slice(),
      mode: cfg.mode === 'semi' ? 'semi' : 'auto',
      delayMin: delayMin,
      delayMax: delayMax,
      shuffle: !!cfg.shuffle,
      maxGroups: maxGroups,
      contentSource: contentSource,
      postKind: cfg.postKind === 'daily' ? 'daily' : 'template',
      cycleMode: cfg.cycleMode === 'all' ? 'all' : 'day',
      variants: contentSource === 'variants' ? variants : [],
      aiStats: cfg.aiStats || null,
      bds: bdsMeta(tpl),
      scheduled: cfg.scheduled ? String(cfg.scheduled) : ''
    },
    items: groups.map(function (g, i) {
      const it = { id: g.id, url: g.url, note: g.note || '', list: g.list || '',
        listIds: Array.isArray(g.listIds) ? g.listIds.slice(0, 50) : (g.listId ? [g.listId] : []), status: 'pending', time: null, error: '', source: '', sourceNote: '' };
      if (contentSource === 'variants') it.variantIdx = assign[i];
      if (contentSource === 'ai') {
        const a = pre[String(g.id).toLowerCase()] || {};
        it.preText = typeof a.text === 'string' ? a.text : '';
        it.preSource = a.source === 'pool' ? 'Kho biến thể' : (a.edited ? 'AI (đã sửa tay)' : 'AI tạo mới');
        it.preNote = String(a.note || '').slice(0, 300);
      }
      return it;
    }),
    current: -1,
    token: null,
    nextAt: null,
    tabId: prevTab || null,
    windowId: (cur && cur.windowId) || null,
    groupId: cur && cur.groupId != null ? cur.groupId : null,
    windowMinimized: false,
    pace: P.initPace(eff),
    pacing: eff.legacy ? null : { preset: eff.preset, label: eff.label }
  };
  if (gate.waitUntil) {
    // ngoài giờ hoạt động / vừa chạy lượt khác: bắt đầu bằng một khoảng chờ, tự chạy khi tới giờ
    state.phase = 'waiting'; state.nextAt = gate.waitUntil; state.waitTotal = gate.waitUntil - Date.now();
    state.waitKind = gate.waitKind; state.waitReason = gate.reason;
  }
  await setState(state);
  if (!eff.legacy && cfg.shuffle) await plogTx(function (l) { return P.recordOrder(l, 'post', groups.map(function (g) { return String(g.id).toLowerCase(); }), Date.now()); });
  await chrome.alarms.clear(ALARM_NEXT);
  await chrome.alarms.clear(ALARM_WATCHDOG);
  if (gate.waitUntil) await chrome.alarms.create(ALARM_NEXT, { when: Math.max(gate.waitUntil, Date.now() + SHORT_DELAY_MS) });
  else step();
  return state;
}

async function scheduleNext(ms, totalMs, kind, pace) {
  const when = Date.now() + ms;
  const s = await update(function (st) {
    st.phase = 'waiting'; st.nextAt = when; st.waitTotal = totalMs || ms; st.waitKind = kind || 'gap';
    if (pace) st.pace = pace;
    if (kind !== 'cooldown') st.waitReason = '';
  });
  notifyTabWait(s);
  // alarm làm "lưới an toàn" (Chrome làm tròn tối thiểu 30 giây)
  await chrome.alarms.create(ALARM_NEXT, { when: Math.max(when, Date.now() + SHORT_DELAY_MS) });
  if (ms <= SHORT_DELAY_MS) setTimeout(step, ms);
}

let stepping = false;
async function step() {
  if (stepping) return;
  stepping = true;
  let token = null;
  try {
    let s = await getState();
    if (!s || s.status !== 'running') return;
    if (s.phase === 'navigating' || s.phase === 'posting') return;
    if (s.phase === 'waiting' && s.nextAt && Date.now() < s.nextAt - 500) {
      // chưa tới giờ: hẹn lại
      const remain = s.nextAt - Date.now();
      await chrome.alarms.create(ALARM_NEXT, { when: Math.max(s.nextAt, Date.now() + SHORT_DELAY_MS) });
      if (remain <= SHORT_DELAY_MS) setTimeout(step, remain);
      return;
    }
    await chrome.alarms.clear(ALARM_NEXT);
    const idx = s.items.findIndex(function (i) { return i.status === 'pending'; });
    if (idx < 0) { await finishRun('done'); return; }
    const eff = await runPacing(s);
    if (!eff.legacy) {
      const now = Date.now();
      // ngoài giờ hoạt động (máy vừa thức dậy, khoảng chờ trôi qua giờ đóng…) -> chờ tới khung giờ sau
      if (eff.hoursOn && !P.inWindow(now, eff.hours)) {
        const at = P.nextWindowStart(now, eff.hours);
        await scheduleNext(at - now, at - now, 'hours');
        return;
      }
      const ci = P.capInfo(eff, await getPlog(), 'post', now);
      if (ci.left <= 0) { await finishRun('stopped', capText('post', eff, ci) + ' – các nhóm còn lại để mai đăng tiếp'); return; }
    }

    token = C.uid('job_');
    const tk = token;
    s = await update(function (st) {
      st.phase = 'navigating';
      st.current = idx;
      st.token = tk;
      st.nextAt = null;
      st.items[idx].status = 'posting';
      st.items[idx].time = Date.now();
      st.items[idx].error = '';
    });
    const cfg = s.config;
    const item = s.items[idx];
    const content = contentFor(s, idx);
    // thao tác trong trang như người: cuộn & đọc trước khi đăng, nghỉ giữa các bước, gõ phím từng cụm
    const human = P.humanFor(eff);
    if (human && eff.typing && content.text) {
      const plan = P.planTyping(content.text, { maxChars: eff.typingMaxChars });
      if (plan.mode === 'type') human.typing = plan;
    }
    const budget = (cfg.mode === 'semi' ? 7 : 4) * 60000 + (cfg.imageIds || []).length * 20000 +
      (human ? 15000 + (human.typing ? human.typing.totalMs : 0) : 0) +
      (cfg.bds ? 90000 : 0);  // BĐS: tìm bài vừa đăng + bình luận link
    await chrome.alarms.create(ALARM_WATCHDOG, { when: Date.now() + budget });

    const s1 = await update(function (st) {
      if (st.token !== tk) return false;
      st.items[idx].source = content.source;
      st.items[idx].sourceNote = content.note;
    });
    if (!s1 || s1.token !== tk || s1.status === 'stopped') return;

    const tabId = await navigate(item.url, cfg.mode === 'semi');
    await sleep(C.randInt(2500, 4500));
    const fresh = await getState();
    if (!fresh || fresh.token !== tk || fresh.status === 'stopped') return;

    const tab = await chrome.tabs.get(tabId);
    const url = tab.url || '';
    if (/facebook\.com\/(login|checkpoint)/i.test(url)) {
      throw new StepError('Facebook yêu cầu đăng nhập / xác minh tài khoản', true);
    }
    if (!/facebook\.com\/groups\//i.test(url)) {
      throw new StepError('Không mở được trang nhóm (bị chuyển tới ' + url.slice(0, 80) + ')');
    }
    await ensureContentScript(tabId);

    const text = content.text;
    const st2 = await update(function (st) {
      if (st.token !== tk) return false;
      st.phase = 'posting';
      st.items[idx].text = text;
    });
    if (!st2 || st2.token !== tk) return; // đã dừng trong lúc tải trang
    const resp = await sendToTab(tabId, {
      type: 'FBGP_POST',
      token: tk,
      text: text,
      imageIds: cfg.imageIds,
      comment: commentFor(st2, item),
      mode: cfg.mode,
      human: human,
      progress: { index: idx + 1, total: st2.items.length }
    });
    if (!resp || !resp.accepted) throw new StepError((resp && resp.error) || 'Script trên trang không nhận lệnh đăng');
    // kết quả sẽ tới qua tin nhắn FBGP_RESULT
  } catch (e) {
    if (token) await handleResult({ token: token, status: 'error', error: e.message || String(e), stop: !!e.stop });
    else console.error('[FBGP] step', e);
  } finally {
    stepping = false;
  }
}

async function handleResult(msg) {
  const s0 = await getState();
  if (!s0 || !msg.token || s0.token !== msg.token) return; // kết quả cũ / không khớp
  await chrome.alarms.clear(ALARM_WATCHDOG);
  const allowed = ['success', 'error', 'pending_approval', 'skipped', 'cancelled'];
  const status = allowed.indexOf(msg.status) >= 0 ? msg.status : 'error';
  const s = await update(function (st) {
    if (st.token !== msg.token) return false;
    const it = st.items[st.current];
    if (it) {
      it.status = status;
      it.error = msg.error || '';
      if (msg.comment) it.sourceNote = (it.sourceNote ? it.sourceNote + ' · ' : '') + String(msg.comment).slice(0, 200);
      it.time = Date.now();
    }
    st.token = null;
    st.phase = 'idle';
    CL.slimProcessed(st);   // bài AI tạo sẵn của nhóm đã xử lý không cần nữa (bài đã đăng nằm ở it.text)
  });
  if (!s) return;
  const done = s.items[s.current];
  if (done && (status === 'success' || status === 'pending_approval')) {
    try { await recordPosted(done.id, done.text); } catch (e) { console.warn('[FBGP] postlog', e); }
  }
  if (done) {
    try { await recordCycle(done, status, s.config.cycleMode); } catch (e) { console.warn('[FBGP] cycle', e); }
    try { if (self.bdsOnItemDone) await self.bdsOnItemDone(s, done, status); } catch (e) { console.warn('[BDS] posted', e); }
  }
  // có mở trang & thao tác thật (không phải bỏ qua/huỷ) -> tính nhịp; chỉ bài đã đăng mới tính vào giới hạn ngày
  const counted = status !== 'skipped' && status !== 'cancelled';
  if (counted && s.pace && !s.pace.legacy) {
    try { await plogAction('post', status === 'success' || status === 'pending_approval'); } catch (e) { console.warn('[FBGP] pacing', e); }
  }
  if (msg.stop) {
    await finishRun('stopped', 'Tự dừng: ' + (msg.error || 'Facebook chặn/giới hạn'));
    return;
  }
  if (s.status !== 'running') return; // tạm dừng hoặc đã dừng
  if (!s.items.some(function (i) { return i.status === 'pending'; })) {
    await finishRun('done');
    return;
  }
  const eff = await runPacing(s);
  const plan = P.planNext({
    type: 'post', eff: eff, pace: s.pace || P.initPace(eff), now: Date.now(), counted: counted,
    pending: s.items.filter(function (i) { return i.status === 'pending'; }).length, log: await getPlog()
  });
  plan.pace.legacy = !!eff.legacy;
  await scheduleNext(plan.ms, plan.ms, plan.kind, plan.pace);
}

async function finishRun(kind, note) {
  await chrome.alarms.clear(ALARM_NEXT);
  await chrome.alarms.clear(ALARM_WATCHDOG);
  const s = await update(function (st) {
    if (st.status === 'done' || (st.status === 'stopped' && st.endedAt)) return false;
    st.status = kind === 'done' ? 'done' : 'stopped';
    st.phase = 'idle';
    st.endedAt = Date.now();
    st.nextAt = null;
    st.token = null;
    st.closeOk = autoCloseVerdict(kind, note, st);
    addNote(st, note);
    st.items.forEach(function (it) {
      if (it.status === 'pending' || it.status === 'posting') {
        it.status = 'cancelled';
        if (!it.error) it.error = 'Chưa đăng (chiến dịch đã dừng)';
      }
    });
    CL.slimRun(st);
  });
  if (!s || !s.endedAt) return;
  if (s.tabId != null) sendToTab(s.tabId, { type: 'FBGP_IDLE' });
  await appendHistory(s);
  notify(s);
  if (s.closeOk) scheduleAutoClose(FINAL_LINGER_MS + 500); // dự phòng nếu chỉ báo nhóm tab không chạy
}

async function appendHistory(s) {
  const r = await chrome.storage.local.get(HISTORY_KEY);
  const hist = (r[HISTORY_KEY] || []).filter(function (h) { return h.runId !== s.runId; });
  hist.unshift({
    runId: s.runId,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    status: s.status,
    note: s.note || '',
    templateName: s.config.templateName,
    mode: s.config.mode,
    contentSource: s.config.contentSource || 'spintax',
    postKind: s.config.postKind || 'template',
    aiStats: s.config.aiStats || null,
    items: s.items.map(function (it) {
      return {
        id: it.id, url: it.url, note: it.note, list: it.list, listIds: it.listIds || [], status: it.status, time: it.time, error: it.error,
        source: it.source || '', sourceNote: it.sourceNote || '', text: it.text || ''
      };
    })
  });
  await chrome.storage.local.set({ [HISTORY_KEY]: hist.slice(0, HISTORY_MAX) });
  if (typeof tlScheduleTrack === 'function') { try { await tlScheduleTrack(s); } catch (e) { /* */ } }
}

function notify(s) {
  try {
    const ok = s.items.filter(function (i) { return i.status === 'success' || i.status === 'pending_approval'; }).length;
    const err = s.items.filter(function (i) { return i.status === 'error'; }).length;
    const pend = C.pendingGroups(s.items);
    chrome.notifications.create('fbgp-' + s.runId, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: s.status === 'done' ? 'Đăng bài xong' : 'Chiến dịch đã dừng',
      message: 'Đã đăng: ' + ok + ' / ' + s.items.length + ' nhóm. Lỗi: ' + err +
        (pend.length ? '\nChờ duyệt (' + pend.length + '): ' + pend.slice(0, 5).map(function (g) { return g.note || g.id; }).join(', ') + (pend.length > 5 ? '…' : '') : '') +
        (s.note ? '\n' + s.note : '')
    });
  } catch (e) { /* bỏ qua */ }
}

async function pauseCampaign() {
  await chrome.alarms.clear(ALARM_NEXT);
  const s = await update(function (st) {
    if (st.status !== 'running') return false;
    st.status = 'paused';
    st.pausedAt = Date.now();
  });
  notifyTabWait(s);
  return s;
}

/** Báo cho tab đăng bài hiển thị đếm ngược / tạm dừng trên lớp phủ trong lúc chờ nhóm tiếp theo. */
function notifyTabWait(s) {
  if (!s || s.tabId == null || s.phase !== 'waiting' || !s.nextAt) return;
  const p = progressOf(s);
  sendToTab(s.tabId, {
    type: 'FBGP_WAIT', nextAt: s.nextAt, total: s.waitTotal || 0, paused: s.status === 'paused', pausedAt: s.pausedAt || null, kind: s.waitKind || 'gap',
    now: Date.now(), progress: { index: p.done, total: p.total }
  });
}

/** Trước khi chạy tiếp: tái sử dụng tab đăng bài còn sống (kể cả tab "lạc" do lỗi cũ),
 *  đóng các tab đăng bài mồ côi khác (nhóm tab rỗng tự biến mất), và đưa tab về cửa sổ riêng. */
async function reconcilePostTab() {
  const s = await getState();
  if (!s) return;
  const cand = [];
  if (s.tabId != null) cand.push(s.tabId);
  (Array.isArray(s.ownedTabs) ? s.ownedTabs : []).slice().reverse().forEach(function (x) { if (cand.indexOf(x) < 0) cand.push(x); });
  const alive = [];
  for (const id of cand) {
    try { alive.push(await chrome.tabs.get(id)); } catch (e) { /* đã đóng */ }
  }
  const keep = alive[0] || null;
  const orphans = alive.slice(1);
  diag('resume.reconcile', { keep: keep && keep.id, keepWindow: keep && keep.windowId, orphans: orphans.map(function (t) { return t.id; }) });
  await update(function (st) {
    st.ownedTabs = keep ? [keep.id] : [];
    st.tabId = keep ? keep.id : null;
    st.windowId = keep ? keep.windowId : null;
    if (!keep || keep.groupId !== st.groupId) st.groupId = null;
  });
  if (orphans.length) {
    try { await chrome.tabs.remove(orphans.map(function (t) { return t.id; })); } catch (e) { /* */ }
  }
  if (!keep) return;
  // tab đang nằm chung cửa sổ với tab khác của người dùng -> chuyển sang cửa sổ đăng bài riêng
  try {
    const others = (await chrome.tabs.query({ windowId: keep.windowId })).filter(function (t) { return t.id !== keep.id; });
    if (others.length && chrome.windows && chrome.windows.create) {
      const w = await chrome.windows.create({ tabId: keep.id, focused: false, state: 'normal', width: WIN_W, height: WIN_H, type: 'normal' });
      diag('api.windows.create', { windowId: w.id, tabId: keep.id, movedFrom: keep.windowId });
      await rememberOwnedWindow(w.id);
      await update(function (st) { if (st.tabId !== keep.id) return false; st.windowId = w.id; st.groupId = null; });
    }
  } catch (e) { diag('resume.move.error', { error: String(e && e.message || e) }); }
}

async function resumeCampaign() {
  const s0 = await getState();
  if (s0 && s0.status === 'paused') {
    try { await reconcilePostTab(); } catch (e) { diag('resume.reconcile.error', { error: String(e && e.message || e) }); }
  }
  const s = await update(function (st) {
    if (st.status !== 'paused') return false;
    st.status = 'running';
    // giữ nguyên thời gian chờ còn lại nếu có
    if (st.phase === 'waiting' && st.nextAt && st.pausedAt) {
      st.nextAt = Date.now() + Math.max(0, st.nextAt - st.pausedAt);
    }
    st.pausedAt = null;
  });
  if (s && s.status === 'running') {
    if (s.phase === 'waiting' && s.nextAt) {
      await scheduleNext(Math.max(0, s.nextAt - Date.now()), s.waitTotal, s.waitKind);
    } else {
      step();
    }
  }
  return s;
}

async function stopCampaign() {
  const s = await getState();
  if (!s || (s.status !== 'running' && s.status !== 'paused')) return s;
  if (s.tabId != null && s.phase === 'posting') await sendToTab(s.tabId, { type: 'FBGP_CANCEL' });
  await finishRun('stopped', USER_STOP_NOTE);
  return getState();
}

async function skipCurrent() {
  const s = await getState();
  if (!s || !s.token) return;
  if (s.tabId != null) await sendToTab(s.tabId, { type: 'FBGP_CANCEL' });
  await handleResult({ token: s.token, status: 'skipped', error: 'Bỏ qua thủ công' });
}

// ---------------------------------------------------------------- sự kiện
chrome.alarms.onAlarm.addListener(async function (alarm) {
  if (alarm.name === ALARM_NEXT) {
    step();
  } else if (alarm.name === ALARM_AUTOCLOSE) {
    await autoCloseAll();
  } else if (alarm.name === ALARM_WATCHDOG) {
    const s = await getState();
    if (s && s.token) {
      if (s.tabId != null) await sendToTab(s.tabId, { type: 'FBGP_CANCEL' });
      await handleResult({ token: s.token, status: 'error', error: 'Quá thời gian xử lý nhóm này (watchdog)' });
    }
  }
});

/** Bù chu kỳ "đăng tiếp phần còn lại" cho các lượt chạy trên bản cũ (trước v1.2.0). */
async function backfillCycles() {
  const r = await chrome.storage.local.get([CYCLE_KEY, LASTPOST_KEY, 'groupLists', HISTORY_KEY, STATE_KEY, 'settings']);
  const runs = (r[HISTORY_KEY] || []).slice();
  if (r[STATE_KEY]) runs.unshift(r[STATE_KEY]);
  const mode = r.settings && r.settings.cycleMode === 'all' ? 'all' : 'day';
  const res = C.cycleBackfill(r[CYCLE_KEY] || {}, r.groupLists || [], runs, mode, Date.now());
  const lp = C.lastPostBackfill(r[LASTPOST_KEY] || {}, runs);
  const upd = {};
  if (res.changed) upd[CYCLE_KEY] = res.cycles;
  if (lp.changed) upd[LASTPOST_KEY] = lp.last;
  if (Object.keys(upd).length) await chrome.storage.local.set(upd);
  return res;
}
/** Di trú ghi chú của lượt chạy lưu từ bản cũ (chuỗi nối ' | ', lặp lại, ghi chú tạm dừng còn sót khi đang chạy). */
function migrateStoredNotes() {
  return update(function (st) { if (!C.migrateRunNotes(st)) return false; });
}
if (chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(function () {
    backfillCycles().catch(function (e) { console.warn('[FBGP] backfill', e); });
    migrateStoredNotes().catch(function (e) { console.warn('[FBGP] notes', e); });
    migratePacing().catch(function (e) { console.warn('[FBGP] pacing', e); });
  });
}

chrome.runtime.onStartup.addListener(async function () {
  // Trình duyệt vừa mở lại: không tự chạy tiếp, chuyển sang Tạm dừng
  await update(function (st) {
    if (st.status !== 'running' && st.status !== 'paused') return false;
    if (st.phase === 'navigating' || st.phase === 'posting') {
      const it = st.items[st.current];
      if (it && it.status === 'posting') { it.status = 'pending'; it.error = ''; }
    }
    st.status = 'paused';
    st.phase = 'idle';
    st.token = null;
    st.nextAt = null;
    st.tabId = null;
    st.windowId = null;
    st.groupId = null;
    st.windowMinimized = false;
    st.pausedAt = Date.now();
    addNote(st, 'Trình duyệt khởi động lại – bấm "Tiếp tục" để chạy tiếp', 'browser_restart');
  });
});

function isTrackedTab(s, tabId) {
  return !!s && (s.tabId === tabId || (Array.isArray(s.ownedTabs) && s.ownedTabs.indexOf(tabId) >= 0));
}

chrome.tabs.onRemoved.addListener(async function (tabId, info) {
  const s = await getState();
  if (!isTrackedTab(s, tabId)) return;
  diag('tabs.onRemoved', { tabId: tabId, windowId: info && info.windowId, isWindowClosing: !!(info && info.isWindowClosing), postTab: s.tabId === tabId });
  if (s.tabId !== tabId) {
    await update(function (st) { if (!Array.isArray(st.ownedTabs)) return false; st.ownedTabs = st.ownedTabs.filter(function (x) { return x !== tabId; }); });
    return;
  }
  // tabs.onRemoved = tab THỰC SỰ bị đóng (chuyển cửa sổ chỉ phát onDetached/onAttached)
  await onPostWindowGone(tabId, s.windowId);
});
if (chrome.tabs.onAttached) {
  chrome.tabs.onAttached.addListener(async function (tabId, info) {
    const s = await getState();
    if (!isTrackedTab(s, tabId)) return;
    diag('tabs.onAttached', { tabId: tabId, windowId: info && info.newWindowId });
    if (s.tabId === tabId && info && info.newWindowId != null && s.windowId !== info.newWindowId) {
      await update(function (st) { if (st.tabId !== tabId) return false; st.windowId = info.newWindowId; st.windowMinimized = false; });
    }
  });
}
if (chrome.tabs.onDetached) {
  chrome.tabs.onDetached.addListener(async function (tabId, info) {
    const s = await getState();
    if (!isTrackedTab(s, tabId)) return;
    diag('tabs.onDetached', { tabId: tabId, windowId: info && info.oldWindowId });
  });
}
if (chrome.tabs.onReplaced) {
  chrome.tabs.onReplaced.addListener(async function (added, removed) {
    const s = await getState();
    if (!isTrackedTab(s, removed)) return;
    diag('tabs.onReplaced', { added: added, removed: removed });
    await update(function (st) {
      if (st.tabId === removed) st.tabId = added;
      if (Array.isArray(st.ownedTabs)) st.ownedTabs = st.ownedTabs.map(function (x) { return x === removed ? added : x; });
    });
  });
}
if (chrome.tabGroups) {
  if (chrome.tabGroups.onCreated) chrome.tabGroups.onCreated.addListener(function (g) { diag('tabGroups.onCreated', { groupId: g.id, windowId: g.windowId, title: g.title, color: g.color }); });
  if (chrome.tabGroups.onRemoved) chrome.tabGroups.onRemoved.addListener(function (g) { diag('tabGroups.onRemoved', { groupId: g.id, windowId: g.windowId, title: g.title }); });
}

if (chrome.windows) {
  if (chrome.windows.onCreated) chrome.windows.onCreated.addListener(function (w) { diag('windows.onCreated', { windowId: w.id, winType: w.type, focused: !!w.focused }); });
  if (chrome.windows.onRemoved) {
    chrome.windows.onRemoved.addListener(async function (windowId) {
      const s = await getState();
      const mine = !!s && s.windowId != null && s.windowId === windowId;
      diag('windows.onRemoved', { windowId: windowId, postWindow: mine });
      if (!mine) return;
      // Cửa sổ đăng bài đóng: chỉ tạm dừng nếu tab đăng bài cũng không còn (tab có thể đã sang cửa sổ khác)
      await verifyPostTarget('windows.onRemoved', { windowId: windowId });
    });
  }
  const recheck = function () { setTimeout(checkPostWindow, 300); };
  if (chrome.windows.onFocusChanged) {
    chrome.windows.onFocusChanged.addListener(recheck);
    // người dùng xem cửa sổ chạy nền -> hoãn tự đóng 30 giây
    chrome.windows.onFocusChanged.addListener(function (wid) { if (wid != null && wid >= 0) lastUserFocus[wid] = Date.now(); });
  }
  if (chrome.windows.onBoundsChanged) chrome.windows.onBoundsChanged.addListener(recheck);
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string') return;
  const reply = function (p) {
    Promise.resolve(p).then(
      function (r) { sendResponse({ ok: true, result: r }); },
      function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e) }); }
    );
    return true;
  };
  switch (msg.type) {
    case 'FBGP_RESULT':
      handleResult(msg);
      sendResponse({ ok: true });
      return;
    case 'FBGP_GET_IMAGE':
      self.FBGPDB.getImage(msg.id).then(
        function (img) { sendResponse({ image: img ? { name: img.name, type: img.type, dataUrl: img.dataUrl } : null }); },
        function () { sendResponse({ image: null }); }
      );
      return true;
    case 'START': return reply(startCampaign(msg.config || {}));
    case 'PAUSE': return reply(pauseCampaign());
    case 'RESUME': return reply(resumeCampaign());
    case 'STOP': return reply(stopCampaign());
    case 'SKIP': return reply(skipCurrent());
    case 'CLEAR_RUN':
      return reply(getState().then(async function (s) {
        if (s && (s.status === 'running' || s.status === 'paused')) throw new Error('Chiến dịch đang chạy');
        await chrome.storage.local.remove(STATE_KEY);
        scheduleIndicators();
      }));
    case 'OPEN_POST_TAB':
      return reply(getState().then(async function (s) {
        if (!s || !(await tabExists(s.tabId))) throw new Error('Chưa có cửa sổ đăng bài đang mở');
        const t = await chrome.tabs.get(s.tabId);
        await focusPostWindow(t.windowId, s.tabId);
        await checkPostWindow();
      }));
    case 'CHECK_WINDOW':
      return reply(checkPostWindow());
    default:
      return;
  }
});

// Worker vừa thức dậy: nếu đang chạy & đã quá giờ chờ thì chạy tiếp
(async function resumeOnWake() {
  try {
    await migrateStoredNotes();
    const s = await getState();
    scheduleIndicators();
    if (s && s.status === 'running' && (s.phase === 'idle' || (s.phase === 'waiting' && s.nextAt && Date.now() >= s.nextAt))) {
      step();
    }
  } catch (e) { /* */ }
})();

// "Tìm & tham gia nhóm" – nạp sau cùng để dùng chung các hàm ở trên
importScripts('bg-finder.js');
// "Kết bạn hàng loạt"
importScripts('bg-friends.js');
// ---------------------------------------------------------------- lọc bạn bè / huỷ kết bạn
importScripts('bg-ffilter.js');
// công cụ v1.7.0: dọn nhóm, theo dõi bài, yêu cầu chờ duyệt, ứng viên, lời mời kết bạn
importScripts('bg-tools.js');

// ---------------------------------------------------------------- dọn nhóm tab của các lượt đã xong (v1.8.3)
// Chỉ báo nhóm tab chỉ đồng bộ cho MỘT lượt ưu tiên, nên nhóm của lượt khác (kết bạn, tải bạn bè, huỷ kết bạn…)
// có thể bị "đóng băng" sau khi xong. Định kỳ + khi lượt kết thúc: nhóm nào của tiện ích mà không còn lượt
// đang chạy/tạm dừng dùng -> đóng các tab trong nhóm (giữ tab nếu lượt dừng vì Facebook chặn, chỉ gỡ nhóm).
const OWNED_GROUPS_KEY = 'ownedGroups';
const ALARM_GROUP_SWEEP = 'fbgp-groupsweep';
const GROUP_SWEEP_GRACE_MS = 15000;   // để chỉ báo "✅ Xong" kịp hiện vài giây
async function rememberGroup(gid, kind) {
  if (gid == null) return;
  const list = (await chrome.storage.local.get(OWNED_GROUPS_KEY))[OWNED_GROUPS_KEY] || [];
  if (list.some(function (g) { return g.id === gid; })) return;
  await chrome.storage.local.set({ [OWNED_GROUPS_KEY]: list.concat([{ id: gid, kind: kind || '' }]).slice(-50) });
  armGroupSweep();
}
if (chrome.tabGroups && chrome.tabGroups.onUpdated) {
  // nhóm do tiện ích tạo luôn được đặt tên bằng chỉ báo -> ghi nhận khi id trùng với nhóm của một lượt chạy
  chrome.tabGroups.onUpdated.addListener(function (g) {
    sweepStates().then(function (sts) {
      const own = sts.find(function (x) { return x.st && x.st.groupId === g.id; });
      if (own) rememberGroup(g.id, own.kind);
    }).catch(function () {});
  });
}
async function sweepStates() {
  const out = [{ kind: 'post', st: await getState() }];
  if (typeof getFinder === 'function') out.push({ kind: 'find', st: await getFinder() });
  if (typeof getFriend === 'function') out.push({ kind: 'friend', st: await getFriend() });
  if (typeof getFF === 'function') out.push({ kind: 'ffilter', st: await getFF() });
  return out;
}
// tiêu đề chỉ báo của tiện ích luôn bắt đầu bằng một trong các biểu tượng này + dấu cách
const OUR_TITLE_RE = /^(🤖|⏸|✅|⏹|☕|🌙|⏳|🤝|🔎|✂|🧪|➕|📊|↩|🗑|🚪)\uFE0F?\s/u;
async function sweepTabGroups() {
  if (!chrome.tabGroups || !chrome.tabGroups.query) return 0;
  const sts = await sweepStates();
  const now = Date.now();
  const busy = function (x) { return !!x && (x.status === 'running' || x.status === 'paused'); };
  const protect = new Set(); const busyTabs = new Set();
  sts.forEach(function (o) {
    const x = o.st; if (!x) return;
    const fresh = (x.status === 'done' || x.status === 'stopped') && x.endedAt && now - x.endedAt < GROUP_SWEEP_GRACE_MS;
    if (busy(x) || fresh) {
      if (x.groupId != null) protect.add(x.groupId);
      if (x.tabId != null) busyTabs.add(x.tabId);
    }
  });
  const owned = (await chrome.storage.local.get(OWNED_GROUPS_KEY))[OWNED_GROUPS_KEY] || [];
  const ownedIds = owned.map(function (g) { return g.id; });
  const ownedWins = (await chrome.storage.local.get(OWNED_WIN_KEY))[OWNED_WIN_KEY] || [];
  let groups = [];
  try { groups = await chrome.tabGroups.query({}); } catch (e) { return 0; }
  let n = 0;
  const removed = [];
  for (const g of groups) {
    if (protect.has(g.id)) continue;
    let tabs = [];
    try { tabs = await chrome.tabs.query({ groupId: g.id }); } catch (e) { continue; }
    if (!tabs.length || tabs.some(function (t) { return busyTabs.has(t.id); })) continue;
    const fbOnly = tabs.every(function (t) { return /^https?:\/\/([a-z0-9-]+\.)*facebook\.com\//i.test(t.url || t.pendingUrl || ''); });
    const ours = ownedIds.indexOf(g.id) >= 0 || (fbOnly && OUR_TITLE_RE.test(g.title || ''));
    if (!ours) continue;
    const ids = tabs.map(function (t) { return t.id; });
    const rec = sts.find(function (o) { return o.st && o.st.groupId === g.id; });
    const keep = rec && rec.st.closeOk === false;                     // dừng vì Facebook chặn/cần xác minh: để người dùng xem
    let winTabs = [];
    try { winTabs = await chrome.tabs.query({ windowId: tabs[0].windowId }); } catch (e) { /* */ }
    const wouldEmpty = winTabs.length <= ids.length && ownedWins.indexOf(tabs[0].windowId) < 0;  // không đóng cửa sổ của người dùng
    try {
      if (keep || wouldEmpty || !fbOnly) await chrome.tabs.ungroup(ids);
      else { await chrome.tabs.remove(ids); removed.push.apply(removed, ids); }
      n++;
      diag('groupsweep', { groupId: g.id, title: g.title, tabs: ids.length, closed: !(keep || wouldEmpty || !fbOnly) });
    } catch (e) { diag('groupsweep.error', { groupId: g.id, error: String(e && e.message || e) }); }
  }
  // gỡ id đã cũ khỏi trạng thái để sự kiện đóng tab không bị hiểu nhầm
  const clr = function (x) {
    if (busy(x)) return false;
    let ch = false;
    if (x.groupId != null && groups.some(function (g) { return g.id === x.groupId && !protect.has(g.id); })) { x.groupId = null; ch = true; }
    if (x.tabId != null && removed.indexOf(x.tabId) >= 0) { x.tabId = null; ch = true; }
    if (!ch) return false;
  };
  if (n) {
    await update(clr);
    if (typeof fUpdate === 'function') await fUpdate(clr);
    if (typeof frUpdate === 'function') await frUpdate(clr);
    if (typeof ffUpdate === 'function') await ffUpdate(clr);
  }
  // danh sách nhóm đã ghi nhận chỉ giữ nhóm còn tồn tại
  let live = groups.map(function (g) { return g.id; });
  if (n) { try { live = (await chrome.tabGroups.query({})).map(function (g) { return g.id; }); } catch (e) { /* */ } }
  const ownedLive = owned.filter(function (g) { return live.indexOf(g.id) >= 0; });
  if (ownedLive.length !== owned.length) await chrome.storage.local.set({ [OWNED_GROUPS_KEY]: ownedLive });
  // v1.8.4: chỉ hẹn quét định kỳ khi còn việc (lượt đang chạy/tạm dừng/vừa xong hoặc còn nhóm tab của tiện ích) -> rảnh thì tự huỷ
  const pending = sts.some(function (o) { return busy(o.st) || (o.st && o.st.groupId != null && live.indexOf(o.st.groupId) >= 0); }) || ownedLive.length > 0 || protect.size > 0;
  if (pending) armGroupSweep(); else disarmGroupSweep();
  return n;
}
let sweepArmed = null;   // null: chưa biết (worker vừa thức) -> lần đầu luôn đặt/huỷ thật
function armGroupSweep() {
  if (sweepArmed === true || !chrome.alarms) return;
  sweepArmed = true;
  try { chrome.alarms.create(ALARM_GROUP_SWEEP, { periodInMinutes: 1 }); } catch (e) { /* */ }
}
function disarmGroupSweep() {
  if (sweepArmed === false || !chrome.alarms) return;
  sweepArmed = false;
  try { chrome.alarms.clear(ALARM_GROUP_SWEEP); } catch (e) { /* */ }
}
if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener(function (a) { if (a.name === ALARM_GROUP_SWEEP) sweepTabGroups().catch(function () {}); });
}
const RUN_STATE_KEYS = ['runState', 'finderState', 'friendState', 'ffRun'];
chrome.storage.onChanged.addListener(function (ch, area) {
  if (area !== 'local') return;
  let ended = false; let started = false;
  RUN_STATE_KEYS.forEach(function (k) {
    if (!ch[k]) return;
    const v = ch[k].newValue, o = ch[k].oldValue;
    if (!v || typeof v !== 'object') return;
    if ((v.status === 'done' || v.status === 'stopped') && (!o || o.status !== v.status)) ended = true;
    if ((v.status === 'running' || v.status === 'paused') && (!o || (o.status !== 'running' && o.status !== 'paused'))) started = true;
  });
  if (started) armGroupSweep();
  if (ended) setTimeout(function () { sweepTabGroups().catch(function () {}); }, GROUP_SWEEP_GRACE_MS + 1000);
});
sweepTabGroups().catch(function () {});

// ---------------------------------------------------------------- dọn dẹp dữ liệu (v1.8.4)
// Chạy khi trình duyệt khởi động / cập nhật tiện ích / worker thức dậy (tối đa 1 lần mỗi 20 giờ) và khi bấm "Dọn dẹp".
// Không chạy khi có lượt đang chạy. Chỉ ghi khoá đã đổi, và chỉ khi khoá đó không bị ghi trong lúc đang dọn.
const CLEANUP_AT_KEY = 'cleanupAt';
const IMG_SEEN_KEY = 'imgGcSeen';
const CLEANUP_EVERY_MS = 20 * 3600e3;
let cleanupRun = null;
function anyRunning(sts) { return sts.some(function (o) { return !!o.st && o.st.status === 'running'; }); }
async function storageBytes() {
  try { if (chrome.storage.local.getBytesInUse) return await chrome.storage.local.getBytesInUse(null); } catch (e) { /* */ }
  try { const all = await chrome.storage.local.get(null); return JSON.stringify(all || {}).length; } catch (e) { return null; }
}
/** Xoá ảnh trong IndexedDB không còn bài mẫu / bài theo ngày / lượt đang chạy nào dùng. deep: đọc cả thời điểm tạo ảnh (bấm tay). */
async function gcImages(data, deep) {
  const DB = self.FBGPDB;
  if (!DB || typeof indexedDB === 'undefined' || !indexedDB) return { removed: 0 };
  let recs;
  try { recs = deep ? (await DB.getAllImages()).map(function (r) { return { id: r.id, createdAt: r.createdAt }; }) : await DB.getAllIds(); }
  catch (e) { return { removed: 0, error: String(e && e.message || e) }; }
  const fresh = await chrome.storage.local.get(['templates', 'dailyPosts', STATE_KEY, IMG_SEEN_KEY]);   // đọc lại ngay trước khi xoá
  const g = CL.imageGc(recs, CL.imageRefs(fresh), fresh[IMG_SEEN_KEY] || data[IMG_SEEN_KEY], Date.now());
  if (g.del.length) { try { await DB.deleteImages(g.del); } catch (e) { return { removed: 0, error: String(e && e.message || e) }; } }
  if (Object.keys(g.seen).length || fresh[IMG_SEEN_KEY]) await chrome.storage.local.set({ [IMG_SEEN_KEY]: g.seen });
  return { removed: g.del.length };
}
/** Bỏ cửa sổ đã đóng khỏi danh sách cửa sổ do tiện ích tạo. */
async function pruneOwnedWindows() {
  const list = (await chrome.storage.local.get(OWNED_WIN_KEY))[OWNED_WIN_KEY] || [];
  const keep = [];
  for (const w of list) { if (await windowExists(w)) keep.push(w); }
  if (keep.length !== list.length) await chrome.storage.local.set({ [OWNED_WIN_KEY]: keep });
  return list.length - keep.length;
}
function runCleanup(reason, opts) {
  if (cleanupRun) return cleanupRun;
  opts = opts || {};
  cleanupRun = (async function () {
    const sts = await sweepStates();
    if (anyRunning(sts) && !opts.force) return { skipped: 'running' };
    const before = await storageBytes();
    await diagQueue;
    const snap = await chrome.storage.local.get(null);
    const data = CL.clone(snap);
    const res = CL.prune(data, Date.now(), { C: C, AI: AI });
    // lượt chạy: sửa trong khoá của từng loại (không ghi đè lượt mới bắt đầu)
    const runUpd = { runState: update, finderState: typeof fUpdate === 'function' ? fUpdate : null,
      friendState: typeof frUpdate === 'function' ? frUpdate : null, ffRun: typeof ffUpdate === 'function' ? ffUpdate : null };
    // nhật ký chẩn đoán: cắt trong hàng đợi ghi của nó
    if ('diagLog' in res.set) {
      delete res.set.diagLog;
      diagQueue = diagQueue.then(async function () {
        const p = CL.pruneDiag((await chrome.storage.local.get(DIAG_KEY))[DIAG_KEY], Date.now());
        if (p.ch) await chrome.storage.local.set({ [DIAG_KEY]: p.v });
      }).catch(function () {});
      await diagQueue;
    }
    for (const k of Object.keys(runUpd)) {
      if (!(k in res.set)) continue;
      delete res.set[k];
      if (runUpd[k]) await runUpd[k](function (st) { if (!CL.slimRun(st)) return false; });
    }
    // dữ liệu khác: chỉ ghi khi giá trị không đổi kể từ lúc đọc (tránh ghi đè nhật ký vừa ghi thêm)
    const keys = Object.keys(res.set).concat(res.remove);
    const now2 = keys.length ? await chrome.storage.local.get(keys) : {};
    const upd = {}; const rm = [];
    Object.keys(res.set).forEach(function (k) { if (JSON.stringify(now2[k]) === JSON.stringify(snap[k])) upd[k] = res.set[k]; });
    res.remove.forEach(function (k) { if (JSON.stringify(now2[k]) === JSON.stringify(snap[k])) rm.push(k); });
    upd[CLEANUP_AT_KEY] = Date.now();
    await chrome.storage.local.set(upd);
    for (const k of rm) { try { await chrome.storage.local.remove(k); } catch (e) { /* */ } }
    if (res.removedImageIds.length && self.FBGPDB && typeof indexedDB !== 'undefined' && indexedDB) {
      try { await self.FBGPDB.deleteImages(res.removedImageIds); } catch (e) { /* */ }
    }
    const img = await gcImages(data, !!opts.deep);
    const wins = await pruneOwnedWindows();
    await sweepTabGroups().catch(function () {});
    const after = await storageBytes();
    const out = { reason: reason, before: before, after: after, keys: Object.keys(upd).filter(function (k) { return k !== CLEANUP_AT_KEY; }).concat(rm), images: img.removed, windows: wins };
    diag('cleanup', out);
    return out;
  })().finally(function () { cleanupRun = null; });
  return cleanupRun;
}
async function maybeCleanup(reason) {
  try {
    const at = (await chrome.storage.local.get(CLEANUP_AT_KEY))[CLEANUP_AT_KEY] || 0;
    if (Date.now() - at < CLEANUP_EVERY_MS) return null;
    return await runCleanup(reason);
  } catch (e) { console.warn('[FBGP] cleanup', e); return null; }
}
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== 'FBGP_CLEANUP') return;
  runCleanup('manual', { deep: true }).then(
    function (r) { sendResponse({ ok: true, result: r }); },
    function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e) }); });
  return true;
});
if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(function () { runCleanup('installed').catch(function () {}); });
if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(function () { setTimeout(function () { maybeCleanup('startup'); }, 5000); });
setTimeout(function () { maybeCleanup('wake'); }, 3000);

// Bản BĐS: lịch tự đăng hằng ngày (dùng startCampaign/getState/resumeCampaign ở trên) – nạp sau cùng
importScripts('bds-scheduler.js');
