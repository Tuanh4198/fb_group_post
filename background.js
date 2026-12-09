/* Service worker: điều phối hàng đợi đăng bài.
 * Trạng thái lưu trong chrome.storage.local["runState"] để sống sót khi worker bị tắt. */
importScripts('lib/common.js', 'lib/db.js', 'lib/ai.js', 'lib/bds.js', 'lib/qrcode.js', 'lib/bds-build.js');

const C = self.FBGPCommon;
const AI = self.FBGPAI;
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

// ---------------------------------------------------------------- nhật ký chẩn đoán (vòng 200 dòng)
const DIAG_KEY = 'diagLog';
const DIAG_MAX = 200;
let diagQueue = Promise.resolve();
/** Ghi 1 sự kiện vào chrome.storage.local["diagLog"] (giữ 200 dòng gần nhất). Không bao giờ ném lỗi. */
function diag(type, data) {
  const e = Object.assign({ t: Date.now() }, data || {}, { type: type });
  diagQueue = diagQueue.then(async function () {
    const r = await chrome.storage.local.get(DIAG_KEY);
    const a = Array.isArray(r[DIAG_KEY]) ? r[DIAG_KEY] : [];
    a.push(e);
    if (a.length > DIAG_MAX) a.splice(0, a.length - DIAG_MAX);
    await chrome.storage.local.set({ [DIAG_KEY]: a });
  }).catch(function () {});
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
const FINAL_LINGER_MS = 5000;
let indTimer = null;
let lastBadgeKey = '';
let lastGroupKey = '';
let keepAwake = false;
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
  if (s.status === 'running') {
    return { badge: badgeText, badgeColor: '#1a73e8', title: '🤖 Đang đăng ' + frac, color: 'blue', final: false,
      tooltip: 'FB Group Poster – đang đăng ' + frac + ' nhóm' };
  }
  if (s.status === 'paused') {
    return { badge: badgeText, badgeColor: '#f59e0b', title: '⏸ Tạm dừng ' + frac, color: 'yellow', final: false,
      tooltip: 'FB Group Poster – tạm dừng (' + frac + ')' };
  }
  if (s.status === 'done') {
    return { badge: '✓', badgeColor: '#188038', title: '✅ Xong ' + frac, color: 'green', final: true,
      tooltip: 'FB Group Poster – đã đăng xong ' + frac };
  }
  return { badge: '', badgeColor: '#5f6368', title: '⏹ Đã dừng ' + frac, color: 'grey', final: true,
    tooltip: 'FB Group Poster' };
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
    if (a.setTitle) await a.setTitle({ title: tooltip || 'Mở bảng điều khiển FB Group Poster' });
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
  syncKeepAwake(s);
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
  if (cfg.shuffle) groups = C.shuffle(groups);
  const maxGroups = Math.max(1, Number(cfg.maxGroups) || 20);
  const truncated = groups.length > maxGroups ? groups.length - maxGroups : 0;
  groups = groups.slice(0, maxGroups);

  let delayMin = Math.max(5, Number(cfg.delayMin) || 60);
  let delayMax = Math.max(delayMin, Number(cfg.delayMax) || 150);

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
    note: truncated ? ('Đã cắt bớt ' + truncated + ' nhóm do giới hạn ' + maxGroups + ' nhóm/lượt') : '',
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
    windowMinimized: false
  };
  await setState(state);
  await chrome.alarms.clear(ALARM_NEXT);
  await chrome.alarms.clear(ALARM_WATCHDOG);
  step();
  return state;
}

async function scheduleNext(ms, totalMs) {
  const when = Date.now() + ms;
  const s = await update(function (st) { st.phase = 'waiting'; st.nextAt = when; st.waitTotal = totalMs || ms; });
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
    const budget = (cfg.mode === 'semi' ? 7 : 4) * 60000 + (cfg.imageIds || []).length * 20000 + (cfg.bds ? 90000 : 0);
    await chrome.alarms.create(ALARM_WATCHDOG, { when: Date.now() + budget });

    const content = contentFor(s, idx);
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
  if (msg.stop) {
    await finishRun('stopped', 'Tự dừng: ' + (msg.error || 'Facebook chặn/giới hạn'));
    return;
  }
  if (s.status !== 'running') return; // tạm dừng hoặc đã dừng
  if (!s.items.some(function (i) { return i.status === 'pending'; })) {
    await finishRun('done');
    return;
  }
  const delay = C.randInt(s.config.delayMin, s.config.delayMax) * 1000;
  await scheduleNext(delay, delay);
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
    addNote(st, note);
    st.items.forEach(function (it) {
      if (it.status === 'pending' || it.status === 'posting') {
        it.status = 'cancelled';
        if (!it.error) it.error = 'Chưa đăng (chiến dịch đã dừng)';
      }
    });
  });
  if (!s || !s.endedAt) return;
  if (s.tabId != null) sendToTab(s.tabId, { type: 'FBGP_IDLE' });
  await appendHistory(s);
  notify(s);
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
    type: 'FBGP_WAIT', nextAt: s.nextAt, total: s.waitTotal || 0, paused: s.status === 'paused', pausedAt: s.pausedAt || null,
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
      await scheduleNext(Math.max(0, s.nextAt - Date.now()), s.waitTotal);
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
  await finishRun('stopped', 'Người dùng bấm Dừng');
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
  if (chrome.windows.onFocusChanged) chrome.windows.onFocusChanged.addListener(recheck);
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

// Bản BĐS: lịch tự đăng hằng ngày (dùng startCampaign/getState/resumeCampaign ở trên)
importScripts('bds-scheduler.js');
