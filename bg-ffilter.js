/* Service worker – "Lọc bạn bè" (nạp từ background.js bằng importScripts, sau bg-friends.js).
 *  - Tải danh sách bạn bè & dữ liệu tương tác qua API GraphQL nội bộ của Facebook, gọi từ content script trong tab facebook.com
 *    của cửa sổ chạy nền (cùng nguồn gốc, phiên đăng nhập sẵn có, không sửa header, không access token).
 *  - Nghỉ ngẫu nhiên giữa các trang (600–1500 ms trang bạn bè, 1–3 giây mỗi trang cảm xúc / bình luận), giới hạn số bài quét,
 *    lưu kết quả kèm thời điểm; dừng ngay khi Facebook báo giới hạn / checkpoint / cần đăng nhập.
 *  - Huỷ kết bạn đã chọn: hàng đợi theo nhịp lib/pacing.js (loại "unfriend"), chạy thử, giới hạn ngày, nghỉ giải lao,
 *    giãn cách với các lượt khác, ghi từng kết quả vào lịch sử, CHỈ huỷ những người đã chọn và còn trong danh sách bạn bè đã tải.
 *  - "Kiểm tra API": tải 1 trang bạn bè + 1 trang bài viết, báo trường nào đọc được. */
'use strict';
importScripts('lib/fbapi-config.js', 'lib/fbapi.js', 'lib/fbapi-discover.js', 'lib/ffilter.js');
const FFD = self.FBGPDiscover;
const FFA = self.FBGPFbApi;
const FFL = self.FBGPFFilter;
const FFC = self.FBGPFbApiConfig;
const FF_RUN = 'ffRun';
const FF_DATA = 'ffData';
const FF_LOG = 'ffLog';
const FF_HIST = 'ffHistory';
const FF_BLOCK = 'ffBlock';
const FF_SET = 'ffSettings';
const FF_OVERRIDE = 'fbApiOverride';
const FF_LOG_MAX = 3000;
const FF_FILES = ['lib/fbapi-config.js', 'lib/fbapi.js', 'lib/tools.js', 'content/tools.js', 'content/ffilter.js'];
const FF_BLOCK_MS = 24 * 3600 * 1000;
const ALARM_FF_NEXT = 'fbgp-ff-next';
const ALARM_FF_WATCHDOG = 'fbgp-ff-watchdog';
const FF_CLOSED_NOTE = 'Cửa sổ chạy nền đã bị đóng → đã tạm dừng. Bấm “Tiếp tục” để mở lại.';
const FF_KIND_LABEL = { friends: 'Tải danh sách bạn bè', interactions: 'Tải dữ liệu tương tác', unfriend: 'Huỷ kết bạn', diag: 'Kiểm tra API',
  tl_groups: 'Tải nhóm đã tham gia', tl_review: 'Đánh giá hoạt động nhóm', tl_track: 'Theo dõi bài đã đăng', tl_leads: 'Gom người bình luận',
  tl_sent: 'Tải lời mời đã gửi', tl_incoming: 'Tải lời mời nhận được', tl_pending: 'Kiểm tra yêu cầu tham gia',
  leave_group: 'Rời nhóm', cancel_join: 'Huỷ yêu cầu tham gia', cancel_request: 'Huỷ lời mời kết bạn', accept_request: 'Chấp nhận lời mời', decline_request: 'Xoá lời mời' };

async function getFF() { return (await chrome.storage.local.get(FF_RUN))[FF_RUN] || null; }
function ffActive(r) { return !!r && (r.status === 'running' || r.status === 'paused'); }
async function ffEff() { return P.effective((await chrome.storage.local.get(PACING_KEY))[PACING_KEY] || {}, Date.now()); }
async function ffData() { return (await chrome.storage.local.get(FF_DATA))[FF_DATA] || { profile: null, friends: [], friendsAt: null, inter: null }; }
async function ffBlocked() { const b = (await chrome.storage.local.get(FF_BLOCK))[FF_BLOCK]; return b && b.until > Date.now() ? b : null; }
function ffRand(r) { return C.randInt(r[0], r[1]); }

let ffLock = Promise.resolve();
function ffUpdate(fn) {
  const p = ffLock.then(async function () {
    const r = await getFF();
    if (!r) return null;
    const before = { status: r.status, phase: r.phase, current: r.current };
    if (fn(r) === false) return r;
    const ch = {};
    Object.keys(before).forEach(function (k) { if (before[k] !== r[k]) ch[k] = r[k]; });
    if (Object.keys(ch).length) diag('ff.state', Object.assign({ kind: r.kind }, ch));
    r.updatedAt = Date.now();
    await chrome.storage.local.set({ [FF_RUN]: r });
    scheduleIndicators();
    return r;
  });
  ffLock = p.catch(function () {});
  return p;
}
let ffDataLock = Promise.resolve();
function ffDataTx(keys, fn) {
  const p = ffDataLock.then(async function () {
    const v = await chrome.storage.local.get(keys);
    const upd = fn(v);
    if (upd && Object.keys(upd).length) await chrome.storage.local.set(upd);
    return upd;
  });
  ffDataLock = p.catch(function () {});
  return p;
}
function ffAddHistory(entry) {
  return ffDataTx([FF_HIST], function (v) { return { [FF_HIST]: [Object.assign({ t: Date.now() }, entry)].concat(v[FF_HIST] || []).slice(0, 200) }; });
}

// ---------------------------------------------------------------- tab (dùng chung cửa sổ chạy nền)
async function ffNavigate(url) {
  const r0 = await getFF();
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
      const s = await getState(); const f = await getFinder(); const fr = await getFriend();
      for (const o of [fr, f, s]) {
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
    await ffUpdate(function (st) {
      if (st.tabId === tabId && st.windowId === windowId) return false;
      st.tabId = tabId; st.windowId = windowId;
    });
    try { await chrome.tabs.update(tabId, { autoDiscardable: false }); } catch (e) { /* */ }
    await ffEnsureGroup(tabId);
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
  const tab = await chrome.tabs.get(tabId);
  if (/facebook\.com\/(login|checkpoint)/i.test(tab.url || '')) {
    const cp = /checkpoint/i.test(tab.url);
    throw Object.assign(new StepError(cp ? FFA.MSG.checkpoint : FFA.MSG.login, true), { code: cp ? 'checkpoint' : 'login' });
  }
  return tabId;
}
async function ffEnsureGroup(tabId) {
  if (!chrome.tabGroups || !chrome.tabs.group) return null;
  try {
    const r = await getFF();
    const tab = await chrome.tabs.get(tabId);
    if (r && r.groupId != null && tab.groupId === r.groupId) return r.groupId;
    const gid = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
    rememberGroup(gid, "bg-ffilter").catch(function () {});
    ffLastGroupKey = '';
    await ffUpdate(function (st) { if (st.tabId !== tabId) return false; st.groupId = gid; st.indCleared = false; });
    return gid;
  } catch (e) { diag('ff.tabs.group.error', { error: String(e && e.message || e) }); return null; }
}
async function ffInject(tabId) {
  const r = await sendToTab(tabId, { type: 'FBGP_FF_PING' });
  if (r && r.ok && r.ff) return;
  try { await chrome.scripting.executeScript({ target: { tabId: tabId }, files: FF_FILES }); }
  catch (e) { throw new StepError('Không chạy được script trên trang: ' + e.message); }
  await sleep(300);
  const r2 = await sendToTab(tabId, { type: 'FBGP_FF_PING' });
  if (!r2 || !r2.ok) throw new StepError('Script “Lọc bạn bè” trên trang Facebook không phản hồi');
}
/** Mở (hoặc dùng lại) tab facebook.com/me/friends của lượt hiện tại và nạp script. */
async function ffTab(fresh) {
  const r = await getFF();
  let tabId = r && r.tabId;
  if (fresh || !(await tabExists(tabId))) tabId = await ffNavigate(FFC.bootstrapUrl);
  await ffInject(tabId);
  return tabId;
}
// ---------------------------------------------------------------- tự dò doc_id (MAIN world)
async function ffDisc() { return (await chrome.storage.local.get(FFD.STORE_KEY))[FFD.STORE_KEY] || {}; }
/** Chạy probeMain trong trang (MAIN world) cho các truy vấn keys; lưu kết quả. Không bao giờ ném lỗi. */
async function ffProbe(tabId, keys, action, waitMs) {
  const names = {};
  keys.forEach(function (k) { if (FFC.queries[k]) names[k] = FFC.queries[k].friendlyName; });
  let probe = null;
  try {
    const res = await chrome.scripting.executeScript({ target: { tabId: tabId }, world: 'MAIN', func: FFD.probeMain, args: [{ names: names, action: action, waitMs: waitMs == null ? 6000 : waitMs }] });
    probe = res && res[0] && res[0].result || null;
  } catch (e) { diag('ff.discover.error', { keys: keys, error: String(e && e.message || e) }); }
  const found = {};
  await ffDataTx([FFD.STORE_KEY], function (v) {
    const prev = v[FFD.STORE_KEY] || {};
    const rec = probe ? FFD.record(prev, probe, FFC, Date.now()) : { store: Object.assign({}, prev), found: {} };
    Object.assign(found, rec.found);
    keys.forEach(function (k) { if (!rec.found[k]) rec.store[k] = Object.assign({}, rec.store[k] || {}, { failedAt: Date.now(), failNote: probe ? (probe.action === 'not_found' ? 'không thấy nút cần bấm trên trang' : 'trang chưa nạp truy vấn') : 'không chạy được script' }); else if (rec.store[k]) { delete rec.store[k].failedAt; delete rec.store[k].failNote; } });
    return { [FFD.STORE_KEY]: rec.store };
  });
  diag('ff.discover', { keys: keys, action: action, url: probe && probe.url, act: probe && probe.action, ids: probe && probe.ids,
    captured: probe ? Object.keys(probe.captured || {}) : [], found: found });
  return found;
}
/** Mở đúng trang cho từng truy vấn rồi dò. opts.friendUrl cho "unfriend". Trả về { key: {docId,…} } đã dò được. */
async function ffDiscover(keys, opts) {
  opts = opts || {};
  const groups = [];
  keys.forEach(function (k) {
    const pl = FFD.PLAN[k]; if (!pl) return;
    let g = groups.find(function (x) { return x.page === pl.page; });
    if (!g) { g = { page: pl.page, items: [] }; groups.push(g); }
    g.items.push(k);
  });
  const found = {};
  for (const g of groups) {
    let url = g.page === 'friends' ? FFD.FRIENDS_URL : g.page === 'profile' ? FFD.PROFILE_URL : opts.friendUrl;
    if (!url && g.page === 'friend') { const d = await ffData(); const f = (d.friends || []).find(function (x) { return x.url && !x.removedAt; }); url = f && f.url; }
    if (!url) continue;
    let tabId;
    try {
      const r = await getFF();
      const cur = r && (await tabExists(r.tabId)) ? await chrome.tabs.get(r.tabId) : null;
      const same = cur && cur.url && opts.here && FFD.PLAN[g.items[0]].page === 'friends' && /\/friends/.test(cur.url);
      tabId = same ? cur.id : await ffNavigate(url);
      if (!same) await sleep(1500);
    } catch (e) { if (e && e.code) throw e; diag('ff.discover.nav', { error: String(e && e.message || e) }); continue; }
    // mỗi thao tác chạy riêng (vd cảm xúc rồi bình luận)
    const byAct = {};
    g.items.forEach(function (k) { (byAct[FFD.PLAN[k].action] = byAct[FFD.PLAN[k].action] || []).push(k); });
    for (const a of Object.keys(byAct)) Object.assign(found, await ffProbe(tabId, byAct[a], a, opts.waitMs));
  }
  return found;
}
async function ffDiscoverSafe(keys, opts) { try { return await ffDiscover(keys, opts); } catch (e) { if (e && e.code) throw e; diag('ff.discover.error', { keys: keys, error: String(e && e.message || e) }); return {}; } }

/** Gọi 1 lệnh API trong tab. Lỗi tạm (mạng / phản hồi lạ) -> thử lại tối đa `retries` lần. Lỗi dừng -> ném lỗi có code. */
async function ffCallOnce(op, args, retries, ov) {
  let last = null;
  for (let i = 0; i <= (retries == null ? 2 : retries); i++) {
    const r0 = await getFF();
    if (!r0 || r0.status === 'stopped' || r0.status === 'done') throw Object.assign(new Error('Đã dừng'), { code: 'cancelled' });
    let tabId = r0.tabId;
    if (!(await tabExists(tabId))) tabId = await ffTab(true);
    let resp = await sendToTab(tabId, { type: 'FBGP_FF_CALL', op: op, args: args || {}, override: ov });
    if (!resp) { await ffInject(tabId); resp = await sendToTab(tabId, { type: 'FBGP_FF_CALL', op: op, args: args || {}, override: ov }); }
    if (!resp) last = { ok: false, code: 'no_response', error: 'Script trên trang không phản hồi' };
    else if (resp.ok) return resp;
    else last = resp;
    if (last.stop || last.code === 'bad_input' || last.code === 'unfriend_failed') break;
    await sleep(2500 + i * 2500);
  }
  throw Object.assign(new Error(last.error || 'Lỗi không rõ'), { code: last.code, stop: !!last.stop });
}
/** ffCallOnce + tự phục hồi: Facebook báo doc_id hết hạn / thiếu biến -> dò lại trên trang dùng truy vấn đó, thử lại 1 lần,
 *  rồi thử các doc_id dự phòng; vẫn lỗi -> lỗi api_changed với thông báo tiếng Việt rõ ràng. */
async function ffCall(op, args, retries) {
  const userOv = (await chrome.storage.local.get(FF_OVERRIDE))[FF_OVERRIDE] || null;
  let disc = await ffDisc();
  try { return await ffCallOnce(op, args, retries, FFD.mergeOverride(userOv, disc)); }
  catch (e) {
    if (e.code !== 'api_changed' || !FFD.PLAN[op]) throw e;
    const tried = [FFD.candidates(FFC, op, disc, userOv)[0]];
    diag('ff.api.stale', { op: op, docId: tried[0], error: String(e.message).slice(0, 200) });
    let lastErr = e;
    // 1. dò lại rồi thử lại 1 lần
    const found = await ffDiscoverSafe([op], { friendUrl: op === 'unfriend' && args && args.friendId ? 'https://www.facebook.com/profile.php?id=' + encodeURIComponent(args.friendId) : null });
    const r1 = await getFF(); if (r1 && r1.tabId != null && (await tabExists(r1.tabId))) { try { await ffInject(r1.tabId); } catch (x) { /* */ } }
    disc = await ffDisc();
    if (found[op]) {
      try { const r = await ffCallOnce(op, args, 0, FFD.mergeOverride(userOv, disc)); diag('ff.api.healed', { op: op, docId: found[op].docId }); return r; }
      catch (e2) { if (e2.code !== 'api_changed') throw e2; lastErr = e2; tried.push(found[op].docId); }
    }
    // 2. doc_id dự phòng (mặc định / cũ)
    const nodisc = Object.assign({}, disc); delete nodisc[op];
    for (const id of FFD.candidates(FFC, op, nodisc, userOv)) {
      if (tried.indexOf(id) >= 0) continue;
      tried.push(id);
      try { return await ffCallOnce(op, args, 0, FFD.mergeOverride(userOv, nodisc, { [op]: id })); }
      catch (e3) { if (e3.code !== 'api_changed') throw e3; lastErr = e3; }
    }
    throw Object.assign(new Error(FFD.failMsg(op, String(lastErr.message || '').replace(/^Facebook đã đổi API – /, '').slice(0, 160))), { code: 'api_changed', stop: true });
  }
}

// ---------------------------------------------------------------- chỉ báo
let ffLastGroupKey = '';
let ffLingerTimer = null;
function ffIndicatorFor(r) {
  if (!r) return null;
  if (!r.items) {
    const p = r.progress || {};
    const lbl = r.kind === 'friends' ? '🔎 Tải bạn bè ' + (p.friends || 0) : r.kind === 'interactions' ? '🔎 Tương tác ' + (p.done || 0) + '/' + (p.total || '?') + ' bài' :
      r.kind === 'diag' ? '🔎 Kiểm tra API' : '🔎 ' + (FF_KIND_LABEL[r.kind] || '') + (p.done != null ? ' ' + p.done + (p.total ? '/' + p.total : '') : '');
    if (r.status === 'running') return { badge: '…', color: 'cyan', badgeColor: '#0e7490', title: lbl, final: false, tooltip: 'Tiện ích FB – ' + FF_KIND_LABEL[r.kind] };
    if (r.status === 'done') return { badge: '✓', color: 'green', badgeColor: '#188038', title: '✅ ' + FF_KIND_LABEL[r.kind] + ' xong', final: true, tooltip: 'Tiện ích FB' };
    return { badge: '', color: 'grey', badgeColor: '#5f6368', title: '⏹ ' + FF_KIND_LABEL[r.kind] + ' đã dừng', final: true, tooltip: 'Tiện ích FB' };
  }
  const total = (r.items || []).length;
  const done = r.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
  const cur = Math.min(total, done + (r.phase === 'working' ? 1 : 0)) || Math.min(total, 1);
  const frac = cur + '/' + total;
  const wi = waitIndicator(r, done + '/' + total);
  if (wi) return { badge: frac.length <= 5 ? frac : '☕', color: wi.color, badgeColor: '#7c3aed', title: wi.title, final: false, tooltip: 'Tiện ích FB – ' + wi.title.slice(2) };
  const qv = typeof TA_ACTIONS !== 'undefined' && TA_ACTIONS[r.kind];
  const verb = qv ? (r.dryRun ? '🧪 Chạy thử ' + qv.short.toLowerCase() + ' ' : qv.emoji + ' ' + qv.short + ' ') : (r.dryRun ? '🧪 Chạy thử huỷ ' : '✂️ Huỷ kết bạn ');
  if (r.status === 'running') return { badge: frac.length <= 5 ? frac : '✂', color: 'red', badgeColor: '#b91c1c', title: verb + frac, final: false, tooltip: 'Tiện ích FB – ' + verb.slice(2).trim().toLowerCase() + ' ' + frac };
  if (r.status === 'paused') return { badge: '⏸', color: 'yellow', badgeColor: '#f59e0b', title: '⏸ Tạm dừng ' + done + '/' + total, final: false, tooltip: 'Tiện ích FB – tạm dừng huỷ kết bạn' };
  if (r.status === 'done') return { badge: '✓', color: 'green', badgeColor: '#188038', title: '✅ Xong ' + done + '/' + total, final: true, tooltip: 'Tiện ích FB – huỷ kết bạn xong' };
  return { badge: '', color: 'grey', badgeColor: '#5f6368', title: '⏹ Đã dừng ' + done + '/' + total, final: true, tooltip: 'Tiện ích FB' };
}
/** true = đã hiển thị chỉ báo của "Lọc bạn bè" (bỏ qua chỉ báo khác). */
async function ffIndicatorSync(r, s, f, fr) {
  const act = function (x) { return !!x && (x.status === 'running' || x.status === 'paused'); };
  if (act(s) || act(f) || act(fr)) return false;
  if (!r || (!ffActive(r) && r.indCleared)) return false;
  if (!ffActive(r)) {
    const newer = [f, fr].some(function (x) { return x && !x.indCleared && (x.endedAt || 0) > (r.endedAt || 0); });
    if (newer) return false;
  }
  const ind = ffIndicatorFor(r);
  if (!ind) return false;
  await setBadge(ind.badge, ind.badgeColor, ind.tooltip);
  if (r.groupId != null && chrome.tabGroups && chrome.tabGroups.update) {
    const key = r.groupId + '|' + ind.title + '|' + ind.color;
    if (key !== ffLastGroupKey) {
      try { await chrome.tabGroups.update(r.groupId, { title: ind.title, color: ind.color, collapsed: false }); ffLastGroupKey = key; }
      catch (e) { ffLastGroupKey = ''; await ffUpdate(function (st) { if (st.groupId !== r.groupId) return false; st.groupId = null; }); }
    }
  }
  clearTimeout(ffLingerTimer);
  if (ind.final) {
    const runId = r.runId;
    ffLingerTimer = setTimeout(function () { ffClearIndicators(runId).catch(function () {}); }, FINAL_LINGER_MS);
  }
  return true;
}
async function ffClearIndicators(runId) {
  const r = await getFF();
  if (!r || r.runId !== runId || ffActive(r)) return;
  await setBadge('', '', '');
  if (r.groupId != null && r.tabId != null && chrome.tabs.ungroup) { try { await chrome.tabs.ungroup(r.tabId); } catch (e) { /* */ } }
  ffLastGroupKey = '';
  await ffUpdate(function (st) { if (st.runId !== runId) return false; st.groupId = null; st.indCleared = true; });
  await maybeAutoClose('ffilter');
}

// ---------------------------------------------------------------- bắt đầu / kết thúc (dùng chung)
async function ffAssertFree() {
  const s = await getState();
  if (s && (s.status === 'running' || s.status === 'paused')) throw new Error('Đang có chiến dịch đăng bài chạy/tạm dừng – hãy dừng nó trước.');
  if (finderActive(await getFinder())) throw new Error('Đang có lượt tìm/tham gia nhóm chạy – hãy dừng nó trước.');
  if (friendActive(await getFriend())) throw new Error('Đang có lượt kết bạn chạy/tạm dừng – hãy dừng nó trước.');
  const cur = await getFF();
  if (ffActive(cur)) throw new Error('Đang có lượt “' + FF_KIND_LABEL[cur.kind] + '” chạy – hãy dừng nó trước.');
  return cur;
}
async function ffBegin(kind, extra) {
  const cur = await ffAssertFree();
  const prev = cur && !ffActive(cur) ? cur : null;
  const st = Object.assign({
    runId: C.uid('ff_'), kind: kind, status: 'running', phase: 'working', startedAt: Date.now(), endedAt: null, note: '', progress: {},
    tabId: prev && prev.tabId != null ? prev.tabId : null, windowId: prev ? prev.windowId : null, groupId: prev ? prev.groupId : null, indCleared: false
  }, extra || {});
  await chrome.storage.local.set({ [FF_RUN]: st });
  scheduleIndicators();
  diag('ff.start', { kind: kind, dry: !!st.dryRun, n: st.items ? st.items.length : null });
  return st;
}
const FF_STOP_CODES = { login: 1, checkpoint: 1, blocked: 1 };
async function ffFinish(kind, note, stopErr) {
  await chrome.alarms.clear(ALARM_FF_NEXT);
  await chrome.alarms.clear(ALARM_FF_WATCHDOG);
  const r = await ffUpdate(function (st) {
    if (st.endedAt && (st.status === 'done' || st.status === 'stopped')) return false;
    st.status = kind === 'done' ? 'done' : 'stopped';
    st.phase = 'idle'; st.endedAt = Date.now(); st.nextAt = null; st.token = null;
    if (stopErr) st.errorCode = stopErr.code || 'error';
    st.closeOk = autoCloseVerdict(kind, note, st);
    if (note) st.note = st.note ? st.note + ' | ' + note : note;
    (st.items || []).forEach(function (it) { if (it.status === 'pending' || it.status === 'working') { it.status = 'cancelled'; if (!it.error) it.error = 'Chưa chạy (lượt đã dừng)'; } });
    CL.slimRun(st);
  });
  if (!r || !r.endedAt) return r;
  if (stopErr && FF_STOP_CODES[stopErr.code] && !r.dryRun) {
    await chrome.storage.local.set({ [FF_BLOCK]: { until: Date.now() + FF_BLOCK_MS, reason: String(stopErr.message || '').slice(0, 240), code: stopErr.code, at: Date.now() } });
  }
  if (r.kind === 'unfriend') {
    const cnt = {};
    r.items.forEach(function (i) { cnt[i.status] = (cnt[i.status] || 0) + 1; });
    await ffAddHistory({ type: 'unfriend', runId: r.runId, dry: !!r.dryRun, status: r.status, counts: cnt, total: r.items.length, note: r.note || '' });
    try {
      chrome.notifications.create('fbgp-' + r.runId, { type: 'basic', iconUrl: 'icons/icon128.png',
        title: (r.dryRun ? 'Chạy thử huỷ kết bạn: ' : 'Huỷ kết bạn: ') + (r.status === 'done' ? 'xong' : 'đã dừng'),
        message: (r.dryRun ? 'Sẽ huỷ ' + (cnt.would_unfriend || 0) : 'Đã huỷ ' + (cnt.removed || 0)) + '/' + r.items.length + ' bạn' + (r.note ? '\n' + r.note : '') });
    } catch (e) { /* */ }
  }
  diag('ff.finish', { kind: r.kind, status: r.status, note: r.note });
  if (r.closeOk) scheduleAutoClose(FINAL_LINGER_MS + 500);
  return r;
}
function ffStopNote(e) { return 'Tự dừng: ' + (e && e.message || e) + (e && FF_STOP_CODES[e.code] ? ' – tạm nghỉ 24 giờ cho an toàn' : ''); }

// ---------------------------------------------------------------- tải danh sách bạn bè
async function ffLoadFriends(opts) {
  opts = opts || {};
  const blk = await ffBlocked();
  if (blk && !opts.ignoreBlock) throw new Error('Đang tạm nghỉ tới ' + C.formatTime(blk.until) + ' vì Facebook vừa giới hạn (' + blk.reason + ').');
  const d = await ffData();
  const hrs = FFC.reloadWarnHours;
  if (d.friendsAt && Date.now() - d.friendsAt < hrs * 3600e3 && !opts.force) {
    throw Object.assign(new Error('Danh sách đã tải lúc ' + C.formatTime(d.friendsAt) + '. Tải lại nhiều lần có thể bị Facebook chặn tính năng.'), { code: 'recent' });
  }
  const st = await ffBegin('friends', { progress: { friends: 0, pages: 0 } });
  ffRunFriends(st.runId).catch(function (e) { diag('ff.friends.error', { error: String(e && e.message || e) }); });
  return st;
}
async function ffRunFriends(runId) {
  const list = []; const seen = {};
  let fields = null;
  try {
    await ffTab(true);
    await ffDiscoverSafe(['friends'], { here: true });
    const b = (await ffCall('boot', { fresh: true })).data;
    await ffUpdate(function (st) { if (st.runId !== runId) return false; st.progress.expected = b.friendCount || null; st.profile = { userId: b.userId, name: b.name, avatar: b.avatar }; });
    let cursor = null; let pages = 0;
    do {
      const r = await ffCall('friends', { cursor: cursor });
      fields = r.fields;
      (r.data.friends || []).forEach(function (f) { if (!seen[f.id]) { seen[f.id] = 1; list.push(f); } });
      cursor = r.data.hasNext ? r.data.cursor : null;
      pages++;
      const cur = await ffUpdate(function (st) { if (st.runId !== runId) return false; st.progress.friends = list.length; st.progress.pages = pages; });
      if (!cur || cur.runId !== runId || cur.status !== 'running') return;
      if (cursor) await sleep(ffRand(FFC.pacing.friendsPage));
    } while (cursor && pages < FFC.pacing.maxFriendPages);
    const old = await ffData();
    const removed = {};
    (old.friends || []).forEach(function (f) { if (f.removedAt) removed[f.id] = f.removedAt; });
    await ffDataTx([FF_DATA], function (v) {
      const dd = v[FF_DATA] || {};
      return { [FF_DATA]: Object.assign({}, dd, { profile: { userId: b.userId, name: b.name, avatar: b.avatar, friendCount: b.friendCount }, friends: list, friendsAt: Date.now(), fields: fields }) };
    });
    await ffAddHistory({ type: 'load', what: 'friends', count: list.length });
    await ffFinish('done', 'Đã tải ' + list.length + ' bạn bè');
  } catch (e) {
    if (e && e.code === 'cancelled') return;
    await ffFinish('stopped', ffStopNote(e), e);
  }
}

// ---------------------------------------------------------------- tải dữ liệu tương tác
async function ffLoadInteractions(opts) {
  opts = opts || {};
  const blk = await ffBlocked();
  if (blk && !opts.ignoreBlock) throw new Error('Đang tạm nghỉ tới ' + C.formatTime(blk.until) + ' vì Facebook vừa giới hạn (' + blk.reason + ').');
  const d = await ffData();
  if (!(d.friends || []).length) throw new Error('Hãy tải danh sách bạn bè trước');
  if (d.inter && d.inter.at && Date.now() - d.inter.at < FFC.reloadWarnHours * 3600e3 && !opts.force) {
    throw Object.assign(new Error('Dữ liệu tương tác đã tải lúc ' + C.formatTime(d.inter.at) + '. Tải lại nhiều lần có thể bị Facebook chặn tính năng.'), { code: 'recent' });
  }
  const set = (await chrome.storage.local.get(FF_SET))[FF_SET] || {};
  const maxPosts = Math.max(1, Math.min(500, Math.round(Number(opts.posts || set.posts) || FFC.defaults.posts)));
  const sinceDays = Math.max(0, Math.round(Number(opts.sinceDays != null ? opts.sinceDays : set.sinceDays) || 0));
  const st = await ffBegin('interactions', { progress: { done: 0, total: 0, phase: 'posts', maxPosts: maxPosts, sinceDays: sinceDays, failed: 0 } });
  ffRunInteractions(st.runId, maxPosts, sinceDays).catch(function (e) { diag('ff.inter.error', { error: String(e && e.message || e) }); });
  return st;
}
async function ffPaged(op, feedbackId) {
  const ids = []; let cursor = null; let pages = 0;
  do {
    const r = await ffCall(op, { feedbackId: feedbackId, cursor: cursor });
    (r.data.ids || []).forEach(function (x) { ids.push(x); });
    cursor = r.data.hasNext ? r.data.cursor : null;
    pages++;
    await sleep(ffRand(FFC.pacing.postPage));
  } while (cursor && pages < FFC.pacing.maxPagesPerPost);
  return ids;
}
async function ffRunInteractions(runId, maxPosts, sinceDays) {
  const alive = async function () { const r = await getFF(); return r && r.runId === runId && r.status === 'running'; };
  const since = sinceDays ? Date.now() - sinceDays * 864e5 : 0;
  try {
    await ffTab(true);
    // dò doc_id hiện hành trên trang cá nhân: dòng thời gian (cuộn), cảm xúc (mở hộp thoại rồi Esc), bình luận (“Xem thêm bình luận”)
    await ffUpdate(function (st) { if (st.runId !== runId) return false; st.progress.phase = 'discover'; });
    await ffDiscoverSafe(['timeline', 'reactors', 'comments']);
    { const r = await getFF(); if (r && (await tabExists(r.tabId))) await ffInject(r.tabId); }
    await ffCall('boot', { fresh: true });
    // 1. bài viết trên trang cá nhân (mới nhất trước)
    const posts = []; const seen = {}; let cursor = null; let pages = 0; let old = false;
    do {
      const r = await ffCall('timeline', { cursor: cursor });
      (r.data.posts || []).forEach(function (p) {
        if (seen[p.id] || posts.length >= maxPosts) return;
        if (since && p.time && p.time < since) { old = true; return; }
        seen[p.id] = 1; posts.push(p);
      });
      cursor = r.data.hasNext ? r.data.cursor : null;
      pages++;
      await ffUpdate(function (st) { if (st.runId !== runId) return false; st.progress.found = posts.length; });
      if (!(await alive())) return;
      if (cursor && posts.length < maxPosts && !old) await sleep(ffRand(FFC.pacing.postsPage));
    } while (cursor && posts.length < maxPosts && !old && pages < 200);
    await ffUpdate(function (st) { if (st.runId !== runId) return false; st.progress.total = posts.length; st.progress.phase = 'reactions'; });
    // 2. cảm xúc + bình luận từng bài
    const inter = FFL.emptyInter();
    let failed = 0;
    for (let i = 0; i < posts.length; i++) {
      if (!(await alive())) return;
      try {
        const rs = await ffPaged('reactors', posts[i].id);
        const cs = await ffPaged('comments', posts[i].id);
        FFL.addPost(inter, rs, cs);
      } catch (e) {
        if (e.stop || e.code === 'cancelled') throw e;
        failed++;
        diag('ff.inter.post.error', { error: String(e.message || e) });
      }
      await ffUpdate(function (st) { if (st.runId !== runId) return false; st.progress.done = i + 1; st.progress.failed = failed; });
    }
    // 3. tin nhắn 1–1
    let msgNote = '';
    await ffUpdate(function (st) { if (st.runId !== runId) return false; st.progress.phase = 'messages'; });
    try {
      await sleep(ffRand(FFC.pacing.messages));
      const m = await ffCall('messages', {}, 1);
      FFL.setMessages(inter, m.data.counts);
    } catch (e) {
      if (e.stop) throw e;
      msgNote = 'Không đọc được tin nhắn (' + e.message + ') – bộ lọc “Ít nhắn tin” coi như 0';
    }
    inter.at = Date.now(); inter.maxPosts = maxPosts; inter.sinceDays = sinceDays; inter.failed = failed;
    await ffDataTx([FF_DATA], function (v) { return { [FF_DATA]: Object.assign({}, v[FF_DATA] || {}, { inter: inter }) }; });
    await ffAddHistory({ type: 'load', what: 'interactions', count: posts.length, failed: failed });
    const note = 'Đã quét ' + inter.posts + ' bài' + (failed ? ', ' + failed + ' bài lỗi' : '') + (msgNote ? ' | ' + msgNote : '');
    await ffFinish('done', note);
  } catch (e) {
    if (e && e.code === 'cancelled') return;
    await ffFinish('stopped', ffStopNote(e), e);
  }
}

// ---------------------------------------------------------------- kiểm tra API
/** Bảng doc_id đang dùng cho từng truy vấn: nguồn (dò được / mặc định), thời điểm dò, có mẫu biến không. */
function ffDiscSummary(disc) {
  return Object.keys(FFD.PLAN).map(function (k) {
    const d = disc[k] || {};
    return { key: k, label: FFD.PLAN[k].label, docId: d.docId || FFC.queries[k].docId, source: d.docId ? 'discovered' : 'default', at: d.at || null,
      vars: !!d.variablesTemplate, how: d.source || '', failedAt: d.failedAt || null, failNote: d.failNote || '' };
  });
}
async function ffDiagnose() {
  const st = await ffBegin('diag', { progress: {} });
  const out = { at: Date.now(), steps: [] };
  const step = function (name, ok, info) { out.steps.push({ name: name, ok: ok, info: info }); };
  try {
    await ffTab(true);
    await ffDiscoverSafe(['friends'], { here: true });
    try {
      const b = (await ffCall('boot', { fresh: true }, 0)).data;
      step('boot', true, 'userId ' + (b.userId ? '✓' : '✗') + ', tên “' + (b.name || '?') + '”, mã danh sách bạn bè ' + (b.collectionId ? '✓' : '✗') + ' (đọc từ ' + (b.source === 'page' ? 'trang' : 'tải lại /me/friends') + ')');
    } catch (e) { step('boot', false, e.message); throw e; }
    try {
      const f = await ffCall('friends', {}, 0);
      const x = f.fields || {}; const n = (f.data.friends || []).length;
      step('friends', true, n + ' bạn · danh sách: ' + (x.list === 'exact' ? 'đúng đường dẫn' : 'tự tìm') + ' · tên ' + x.name + '/' + n + ', link ' + x.url + '/' + n + ', ảnh ' + x.image + '/' + n +
        ', giới tính ' + x.gender + '/' + n + ', bạn chung ' + x.mutual + '/' + n + ' · trang sau: ' + (f.data.hasNext ? 'có' : 'không'));
    } catch (e) { step('friends', false, e.message); if (e.stop) throw e; }
    await sleep(ffRand(FFC.pacing.friendsPage));
    let post = null;
    try {
      const t = await ffCall('timeline', {}, 0);
      post = (t.data.posts || [])[0] || null;
      step('timeline', true, (t.data.posts || []).length + ' bài (' + (t.fields.how === 'tree' ? 'đọc cây JSON' : 'đọc bằng regex') + ', có ngày: ' + t.fields.dated + ') · trang sau: ' + (t.data.hasNext ? 'có' : 'không'));
    } catch (e) { step('timeline', false, e.message); if (e.stop) throw e; }
    if (post) {
      for (const op of ['reactors', 'comments']) {
        await sleep(ffRand(FFC.pacing.postPage));
        try { const r = await ffCall(op, { feedbackId: post.id }, 0); step(op, true, (r.data.ids || []).length + ' người · danh sách: ' + (r.fields.list === 'exact' ? 'đúng đường dẫn' : r.fields.list)); }
        catch (e) { step(op, false, e.message); if (e.stop) throw e; }
      }
    }
    await ffFinish('done', out.steps.every(function (s) { return s.ok; }) ? 'API hoạt động bình thường' : 'Một số truy vấn lỗi – xem chi tiết');
  } catch (e) {
    await ffFinish('stopped', ffStopNote(e), e);
  }
  out.discovered = ffDiscSummary(await ffDisc());
  diag('ff.diag', { steps: out.steps.map(function (x) { return x.name + ':' + (x.ok ? 'ok' : 'x'); }), discovered: out.discovered });
  await chrome.storage.local.set({ ffDiag: out });
  return out;
}

// ---------------------------------------------------------------- huỷ kết bạn
/** Kiểm tra & lập danh sách (cũng dùng để ước tính ở bảng điều khiển). */
async function ufPlan(ids, dry) {
  const d = await ffData();
  const byId = {};
  (d.friends || []).forEach(function (f) { if (!f.removedAt) byId[String(f.id)] = f; });
  const seen = {}; const chosen = []; let unknown = 0;
  (ids || []).forEach(function (raw) {
    const id = String(raw);
    if (seen[id]) return; seen[id] = 1;
    if (byId[id]) chosen.push(byId[id]); else unknown++;
  });
  const eff = await ffEff();
  const plog = await getPlog();
  const ci = P.capInfo(eff, plog, 'unfriend', Date.now());
  const n = dry ? chosen.length : Math.min(chosen.length, ci.left);
  return { eff: eff, plog: plog, ci: ci, chosen: chosen, unknown: unknown, n: n, ms: FFL.estimateMs(eff, n) };
}
async function ufStart(opts) {
  opts = opts || {};
  const dry = !!opts.dryRun;
  await ffAssertFree();
  const blk = await ffBlocked();
  if (blk && !dry) throw new Error('Đang tạm nghỉ cho an toàn tới ' + C.formatTime(blk.until) + ' (' + blk.reason + '). Có thể chạy thử.');
  const pl = await ufPlan(opts.ids, dry);
  if (!pl.chosen.length) throw new Error('Chưa chọn ai (hoặc người đã chọn không còn trong danh sách bạn bè đã tải)');
  if (!dry && pl.ci.left <= 0) throw new Error(capText('unfriend', pl.eff, pl.ci) + '. Hãy để mai làm tiếp.');
  let chosen = pl.chosen.slice(0, pl.n);
  if (pl.eff.shuffle && !dry) chosen = P.shuffle(chosen);
  const now = Date.now();
  const gate = dry ? {} : P.gateStart({ type: 'unfriend', eff: pl.eff, log: pl.plog, now: now });
  const extra = {
    dryRun: dry, phase: 'idle', current: -1, token: null, nextAt: null, waitTotal: 0, waitKind: null,
    items: chosen.map(function (f) { return { id: String(f.id), name: f.name || '', url: FFL.profileUrl(f), status: 'pending', error: '', time: null }; }),
    pace: P.initPace(pl.eff), pacing: { preset: pl.eff.preset, label: pl.eff.label }, caps: { day: pl.ci.cap, dayUsed: pl.ci.used },
    estimateMs: FFL.estimateMs(pl.eff, chosen.length)
  };
  const st = await ffBegin('unfriend', extra);
  const notes = [];
  if (!dry && pl.n < pl.chosen.length) notes.push('Lượt này ' + pl.n + '/' + pl.chosen.length + ' người (hôm nay còn ' + pl.ci.left + ' lượt huỷ)');
  if (pl.unknown) notes.push(pl.unknown + ' người không còn trong danh sách bạn bè – bỏ qua');
  if (notes.length || gate.waitUntil) {
    await ffUpdate(function (x) {
      if (x.runId !== st.runId) return false;
      x.note = notes.join(' | ');
      if (gate.waitUntil) { x.phase = 'waiting'; x.nextAt = gate.waitUntil; x.waitTotal = gate.waitUntil - now; x.waitKind = gate.waitKind; x.waitReason = gate.reason; }
    });
  }
  await chrome.alarms.clear(ALARM_FF_NEXT);
  if (gate.waitUntil) await chrome.alarms.create(ALARM_FF_NEXT, { when: Math.max(gate.waitUntil, Date.now() + SHORT_DELAY_MS) });
  else ufStep();
  return getFF();
}
async function ufScheduleNext(ms, kind, pace) {
  const when = Date.now() + ms;
  await ffUpdate(function (st) {
    st.phase = 'waiting'; st.nextAt = when; st.waitTotal = ms; st.waitKind = kind || 'gap';
    if (pace) st.pace = pace;
    if (kind !== 'cooldown') st.waitReason = '';
  });
  await chrome.alarms.create(ALARM_FF_NEXT, { when: Math.max(when, Date.now() + SHORT_DELAY_MS) });
  if (ms <= SHORT_DELAY_MS) setTimeout(ffStepAny, ms);
}
/** Bước tiếp theo của hàng đợi đang chạy (huỷ kết bạn hoặc công cụ v1.7.0). */
function ffStepAny() {
  return getFF().then(function (r) { if (r && r.kind && r.kind !== 'unfriend' && typeof taStep === 'function') return taStep(); return ufStep(); });
}
function ffHandleAny(r, resp) { return r.kind === 'unfriend' || typeof taHandle !== 'function' ? ufHandle(r.token, resp) : taHandle(r.token, resp); }
let ufStepping = false;
let ufKick = false;
async function ufStep() {
  if (ufStepping) { ufKick = true; return; }
  ufKick = false; ufStepping = true;
  let token = null;
  try {
    const r = await getFF();
    if (!r || r.kind !== 'unfriend' || r.status !== 'running' || r.phase === 'working') return;
    if (r.phase === 'waiting' && r.nextAt && Date.now() < r.nextAt - 500) {
      const remain = r.nextAt - Date.now();
      await chrome.alarms.create(ALARM_FF_NEXT, { when: Math.max(r.nextAt, Date.now() + SHORT_DELAY_MS) });
      if (remain <= SHORT_DELAY_MS) setTimeout(ufStep, remain);
      return;
    }
    await chrome.alarms.clear(ALARM_FF_NEXT);
    const idx = r.items.findIndex(function (i) { return i.status === 'pending'; });
    if (idx < 0) { await ffFinish('done'); return; }
    const eff = await ffEff();
    const now = Date.now();
    if (!r.dryRun) {
      if (eff.hoursOn && !P.inWindow(now, eff.hours)) { await ufScheduleNext(P.nextWindowStart(now, eff.hours) - now, 'hours'); return; }
      const ci = P.capInfo(eff, await getPlog(), 'unfriend', now);
      if (ci.left <= 0) { await ffFinish('stopped', 'Đã đạt giới hạn: ' + capText('unfriend', eff, ci) + ' – phần còn lại để mai'); return; }
    }
    token = C.uid('ufj_');
    const tk = token;
    const r1 = await ffUpdate(function (st) {
      st.phase = 'working'; st.current = idx; st.token = tk; st.nextAt = null;
      st.items[idx].status = 'working'; st.items[idx].time = Date.now(); st.items[idx].error = '';
    });
    await chrome.alarms.create(ALARM_FF_WATCHDOG, { when: Date.now() + 3 * 60000 });
    if (!r1.discovered) {
      // lần đầu của lượt: mở trang cá nhân người này, mở menu “Bạn bè” (KHÔNG bấm Huỷ kết bạn) rồi Esc để dò doc_id hiện hành
      await ffDiscoverSafe(['unfriend'], { friendUrl: r1.items[idx].url });
      await ffUpdate(function (st) { if (st.token !== tk) return false; st.discovered = true; });
    }
    if (!(await tabExists((await getFF()).tabId))) await ffTab(true);
    else await ffInject((await getFF()).tabId);
    await sleep(C.randInt(800, 2200));
    const fresh = await getFF();
    if (!fresh || fresh.token !== tk || fresh.status === 'stopped') return;
    const item = r1.items[idx];
    // xác nhận lần cuối: chỉ huỷ người còn trong danh sách bạn bè đã tải
    const d = await ffData();
    if (!(d.friends || []).some(function (f) { return String(f.id) === item.id && !f.removedAt; })) {
      await ufHandle(tk, { ok: false, code: 'bad_input', error: 'Không còn trong danh sách bạn bè' });
      return;
    }
    let resp;
    try { resp = await ffCall('unfriend', { friendId: item.id, dryRun: !!r1.dryRun }, 1); }
    catch (e) { resp = { ok: false, code: e.code, error: e.message, stop: !!e.stop }; }
    await ufHandle(tk, resp);
  } catch (e) {
    if (token) await ufHandle(token, { ok: false, code: e.code || 'error', error: e.message || String(e), stop: !!e.stop });
    else console.error('[FBGP] ufStep', e);
  } finally {
    ufStepping = false;
    if (ufKick) { ufKick = false; setTimeout(ufStep, 0); }
  }
}
async function ufHandle(token, resp) {
  const r0 = await getFF();
  if (!r0 || r0.token !== token) return;
  await chrome.alarms.clear(ALARM_FF_WATCHDOG);
  const idx = r0.current; const item = r0.items[idx]; const dry = !!r0.dryRun; const now = Date.now();
  let status;
  if (resp.ok) status = dry ? 'would_unfriend' : 'removed';
  else status = resp.code === 'skipped' ? 'skipped' : (resp.code === 'bad_input' ? 'skipped' : 'error');
  const error = resp.ok ? '' : (resp.error || 'Lỗi');
  const note = resp.ok ? (dry ? 'Sẽ huỷ kết bạn (chạy thử – không gửi)' : 'Đã huỷ kết bạn') : '';
  // lịch sử từng người (cả chạy thử, có đánh dấu)
  await ffDataTx([FF_LOG, FF_DATA], function (v) {
    const upd = { [FF_LOG]: (v[FF_LOG] || []).concat([{ t: now, id: item.id, name: item.name, url: item.url, status: status, dry: dry, runId: r0.runId, note: note || error }]).slice(-FF_LOG_MAX) };
    if (status === 'removed') {
      const dd = Object.assign({}, v[FF_DATA] || {});
      dd.friends = (dd.friends || []).map(function (f) { return String(f.id) === item.id ? Object.assign({}, f, { removedAt: now }) : f; });
      upd[FF_DATA] = dd;
    }
    return upd;
  });
  const r = await ffUpdate(function (st) {
    if (st.token !== token) return false;
    const it = st.items[idx];
    it.status = status; it.error = error; it.note = note; it.time = now;
    st.token = null; st.phase = 'idle';
  });
  if (!r) return;
  if (status === 'removed') { try { await plogAction('unfriend', true); } catch (e) { /* */ } }
  if (resp.stop) { await ffFinish('stopped', ffStopNote({ message: error, code: resp.code }), { code: resp.code, message: error }); return; }
  const r2 = await getFF();
  if (!r2 || r2.runId !== r.runId || r2.status !== 'running') return;
  const pending = r2.items.filter(function (i) { return i.status === 'pending'; }).length;
  if (!pending) { await ffFinish('done'); return; }
  const eff = await ffEff();
  const plan = dry ? { ms: C.randInt(1500, 3500), kind: 'gap', pace: r2.pace } :
    P.planNext({ type: 'unfriend', eff: eff, pace: r2.pace || P.initPace(eff), now: Date.now(), counted: status === 'removed', pending: pending, log: await getPlog() });
  await ufScheduleNext(plan.ms, plan.kind, plan.pace);
}
async function ufPause() {
  await chrome.alarms.clear(ALARM_FF_NEXT);
  return ffUpdate(function (st) { if (!st.items || st.status !== 'running') return false; st.status = 'paused'; st.pausedAt = Date.now(); });
}
async function ufResume() {
  const r = await ffUpdate(function (st) {
    if (st.status !== 'paused') return false;
    st.status = 'running';
    if (st.phase === 'waiting' && st.nextAt && st.pausedAt) st.nextAt = Date.now() + Math.max(0, st.nextAt - st.pausedAt);
    st.pausedAt = null; st.note = String(st.note || '').split(' | ').filter(function (n) { return n && n.indexOf(FF_CLOSED_NOTE) < 0; }).join(' | ');
  });
  if (r && r.status === 'running') {
    if (r.phase === 'waiting' && r.nextAt) await ufScheduleNext(Math.max(0, r.nextAt - Date.now()), r.waitKind);
    else ffStepAny();
  }
  return r;
}
async function ffStop() {
  const r = await getFF();
  if (!ffActive(r)) return r;
  await ffFinish('stopped', USER_STOP_NOTE);
  return getFF();
}
async function ufSkip() {
  const r = await getFF();
  if (!r || !r.token) return;
  await ffHandleAny(r, { ok: false, code: 'skipped', error: 'Bỏ qua thủ công' });
}

// ---------------------------------------------------------------- sự kiện
chrome.alarms.onAlarm.addListener(async function (alarm) {
  if (alarm.name === ALARM_FF_NEXT) ffStepAny();
  else if (alarm.name === ALARM_FF_WATCHDOG) {
    const r = await getFF();
    if (r && r.token) await ffHandleAny(r, { ok: false, code: 'error', error: 'Quá thời gian xử lý (watchdog) – hãy kiểm tra lại trên Facebook' });
  }
});
chrome.tabs.onRemoved.addListener(async function (tabId) {
  const r = await getFF();
  if (!r || r.tabId !== tabId) return;
  if (ffActive(r) && !r.items) {
    await ffUpdate(function (st) { if (st.tabId !== tabId) return false; st.tabId = null; st.windowId = null; st.groupId = null; });
    await ffFinish('stopped', 'Cửa sổ chạy nền đã bị đóng – hãy tải lại');
    return;
  }
  if (ffActive(r)) { await chrome.alarms.clear(ALARM_FF_NEXT); await chrome.alarms.clear(ALARM_FF_WATCHDOG); }
  await ffUpdate(function (st) {
    if (st.tabId !== tabId) return false;
    st.tabId = null; st.windowId = null; st.groupId = null;
    if (!ffActive(st)) return;
    const it = st.items[st.current];
    if (st.token && it && it.status === 'working') { it.status = 'error'; it.error = 'Cửa sổ bị đóng khi đang huỷ – hãy mở trang kiểm tra lại'; it.time = Date.now(); }
    st.token = null; st.phase = 'idle'; st.nextAt = null;
    if (st.status === 'running') { st.status = 'paused'; st.pausedAt = Date.now(); }
    if (String(st.note || '').indexOf(FF_CLOSED_NOTE) < 0) st.note = st.note ? st.note + ' | ' + FF_CLOSED_NOTE : FF_CLOSED_NOTE;
  });
});
chrome.runtime.onStartup.addListener(async function () {
  const r = await getFF();
  if (!ffActive(r)) return;
  if (!r.items) { await ffFinish('stopped', 'Trình duyệt đã đóng giữa chừng – hãy tải lại'); return; }
  await ffUpdate(function (st) {
    const it = st.items[st.current];
    if (it && it.status === 'working') { it.status = 'error'; it.error = 'Trình duyệt đóng khi đang huỷ – hãy kiểm tra lại'; }
    st.status = 'paused'; st.phase = 'idle'; st.token = null; st.nextAt = null; st.tabId = null; st.windowId = null; st.groupId = null; st.pausedAt = Date.now();
  });
});

chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('FF_') !== 0) return;
  const reply = function (p) {
    Promise.resolve(p).then(function (x) { sendResponse({ ok: true, result: x }); },
      function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e), code: e && e.code || '' }); });
    return true;
  };
  switch (msg.type) {
    case 'FF_LOAD_FRIENDS': return reply(ffLoadFriends({ force: !!msg.force }));
    case 'FF_LOAD_INTER': return reply(ffLoadInteractions({ force: !!msg.force, posts: msg.posts, sinceDays: msg.sinceDays }));
    case 'FF_DIAG': return reply(ffDiagnose());
    case 'FF_UNFRIEND_PLAN': return reply(ufPlan(msg.ids, !!msg.dryRun).then(function (p) { return { n: p.n, total: p.chosen.length, unknown: p.unknown, ms: p.ms, dayLeft: p.ci.left, dayCap: p.ci.cap, label: p.eff.label, gaps: p.eff.gaps.unfriend }; }));
    case 'FF_UNFRIEND_START': return reply(ufStart({ ids: msg.ids, dryRun: !!msg.dryRun }));
    case 'FF_PAUSE': return reply(ufPause());
    case 'FF_RESUME': return reply(ufResume());
    case 'FF_STOP': return reply(ffStop());
    case 'FF_SKIP': return reply(ufSkip());
    case 'FF_UNBLOCK': return reply(chrome.storage.local.remove(FF_BLOCK));
    case 'FF_CLEAR':
      return reply(getFF().then(async function (r) {
        if (ffActive(r)) throw new Error('Lượt đang chạy');
        await chrome.storage.local.remove(FF_RUN);
        scheduleIndicators();
      }));
    case 'FF_OPEN_TAB':
      return reply(getFF().then(async function (r) {
        if (!r || !(await tabExists(r.tabId))) throw new Error('Chưa có cửa sổ chạy nền đang mở');
        const t = await chrome.tabs.get(r.tabId);
        await focusPostWindow(t.windowId, r.tabId);
      }));
    default: return;
  }
});

(async function ffWake() {
  try {
    const r = await getFF();
    if (!ffActive(r)) return;
    // lượt tải dữ liệu chạy trong bộ nhớ service worker – bị tắt giữa chừng thì báo để tải lại
    if (!r.items) { await ffFinish('stopped', 'Bị gián đoạn – hãy tải lại'); return; }
    if (r.status === 'running' && (r.phase === 'idle' || (r.phase === 'waiting' && r.nextAt && Date.now() >= r.nextAt))) ffStepAny();
  } catch (e) { /* */ }
})();
