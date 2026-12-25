/* Service worker – "Tìm & tham gia nhóm": hàng đợi tìm kiếm theo từ khoá và hàng đợi tham gia nhóm.
 * Nạp ở CUỐI background.js (dùng chung sleep, diag, openPostWindow, sendToTab, setBadge, scheduleIndicators…).
 * Trạng thái: chrome.storage.local["finderState"]. Chạy trong cửa sổ đăng bài riêng, không lấy focus.
 * Không bao giờ chạy cùng lúc với chiến dịch đăng bài. */
const FD = self.FBGPFinder;
const FIND_KEY = 'finderState';
const FIND_CLUSTERS = 'finderClusters';
const FIND_RESULTS = 'finderResults';
const FIND_SETTINGS = 'finderSettings';
const JOIN_LOG = 'joinLog';
const JOIN_LOG_MAX = 2000;
const ALARM_F_NEXT = 'fbgp-find-next';
const ALARM_F_WATCHDOG = 'fbgp-find-watchdog';
const FINDER_DEFAULTS = {
  perKeyword: 20, kwDelayMin: 8, kwDelayMax: 20, joinDelayMin: 60, joinDelayMax: 150, dailyCap: 15,
  minMembers: 1000, privacy: '', hideMember: true, nameHasKeyword: false, exclude: '', sort: 'members',
  testKeyword: 'tuyển sale bất động sản', sampleAnswerOn: false, sampleAnswer: '',
  reviewCap: 30, reviewAgeDays: 14, reviewFeed: true, autoReview: true, minScore: 0, weights: null,
  autoAgreeRules: false, joinAsProfile: true
};
const REVIEW_DELAY = [5, 12];
const FINDER_FILES = ['lib/common.js', 'lib/finder.js', 'content/selectors.js', 'content/finder.js'];

async function getFinder() { return (await chrome.storage.local.get(FIND_KEY))[FIND_KEY] || null; }
/** Nhịp chạy cho lượt tìm/đánh giá/tham gia đang chạy (lượt bắt đầu theo cài đặt cũ giữ nguyên tới hết). */
async function fRunPacing(f) {
  if (!f || !f.pace || f.pace.legacy) return P.legacy(f && f.config);
  const r = await chrome.storage.local.get(PACING_KEY);
  return P.effective(r[PACING_KEY] || {}, Date.now());
}
/** Lớp phủ trên tab chạy nền khi nghỉ giải lao / ngoài giờ / giãn cách (tiêm script lớp phủ nếu trang chưa có). Không chờ. */
function fNotifyWait(f) {
  if (!f || f.tabId == null || f.phase !== 'waiting' || !f.nextAt || !WAIT_TITLES[f.waitKind]) return;
  const total = f.items.length;
  const done = f.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
  const msg = { type: 'FBGP_WAIT', nextAt: f.nextAt, total: f.waitTotal || 0, paused: f.status === 'paused', pausedAt: f.pausedAt || null,
    kind: f.waitKind, now: Date.now(), progress: { index: done, total: total } };
  (async function () {
    const r = await sendToTab(f.tabId, msg);
    if (r) return;
    try { await chrome.scripting.executeScript({ target: { tabId: f.tabId }, files: ['content/selectors.js', 'content/poster.js'] }); } catch (e) { return; }
    await sleep(300);
    await sendToTab(f.tabId, Object.assign({}, msg, { now: Date.now() }));
  })().catch(function () {});
}
function finderActive(f) { return !!f && (f.status === 'running' || f.status === 'paused'); }
async function finderSettings() {
  return Object.assign({}, FINDER_DEFAULTS, (await chrome.storage.local.get(FIND_SETTINGS))[FIND_SETTINGS] || {});
}

let fLock = Promise.resolve();
function fUpdate(fn) {
  const p = fLock.then(async function () {
    const f = await getFinder();
    if (!f) return null;
    const before = { status: f.status, phase: f.phase, current: f.current, tabId: f.tabId };
    if (fn(f) === false) return f;
    const ch = {};
    Object.keys(before).forEach(function (k) { if (before[k] !== f[k]) ch[k] = f[k]; });
    if (Object.keys(ch).length) diag('finder.state', ch);
    f.updatedAt = Date.now();
    await chrome.storage.local.set({ [FIND_KEY]: f });
    scheduleIndicators();
    return f;
  });
  fLock = p.catch(function () {});
  return p;
}
let fData = Promise.resolve();
/** Ghi dữ liệu (kết quả, danh sách nhóm, nhật ký tham gia) tuần tự để không ghi đè nhau. */
function fDataTx(keys, fn) {
  const p = fData.then(async function () {
    const r = await chrome.storage.local.get(keys);
    const upd = await fn(r);
    if (upd && Object.keys(upd).length) await chrome.storage.local.set(upd);
    return upd;
  });
  fData = p.catch(function () {});
  return p;
}

// ---------------------------------------------------------------- tab (dùng chung cửa sổ đăng bài)
async function fNavigate(url) {
  const f = await getFinder();
  let tabId = f && f.tabId;
  let windowId = f && f.windowId;
  let resolveDone;
  const done = new Promise(function (r) { resolveDone = r; });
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
      // dùng lại tab/cửa sổ đăng bài nếu còn (chiến dịch đăng bài không chạy)
      const s = await getState();
      if (s && !(s.status === 'running' || s.status === 'paused')) {
        if (await tabExists(s.tabId)) { tabId = s.tabId; windowId = (await chrome.tabs.get(tabId)).windowId; }
        else if (await windowExists(s.windowId)) windowId = s.windowId;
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
        diag('finder.tabs.create', { windowId: windowId, tabId: tabId });
      } else {
        const r = await openPostWindow(url, false);
        tabId = r.tabId; windowId = r.windowId;
      }
      target = tabId;
      try { const t0 = await chrome.tabs.get(tabId); if (t0.status === 'complete' && t0.url && t0.url !== 'about:blank') resolveDone(true); } catch (e) { /* */ }
    }
    await fUpdate(function (st) {
      if (st.tabId === tabId && st.windowId === windowId) return false;
      st.tabId = tabId; st.windowId = windowId;
    });
    try { await chrome.tabs.update(tabId, { autoDiscardable: false }); } catch (e) { /* */ }
    await fEnsureGroup(tabId);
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

async function fEnsureGroup(tabId) {
  if (!chrome.tabGroups || !chrome.tabs.group) return null;
  try {
    const f = await getFinder();
    const tab = await chrome.tabs.get(tabId);
    if (f && f.groupId != null && tab.groupId === f.groupId) return f.groupId;
    const gid = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
    rememberGroup(gid, "bg-finder").catch(function () {});
    diag('finder.tabs.group', { tabId: tabId, windowId: tab.windowId, groupId: gid });
    fLastGroupKey = '';
    await fUpdate(function (st) { if (st.tabId !== tabId) return false; st.groupId = gid; st.indCleared = false; });
    return gid;
  } catch (e) {
    diag('finder.tabs.group.error', { error: String(e && e.message || e) });
    return null;
  }
}

async function injectFinder(tabId) {
  const r = await sendToTab(tabId, { type: 'FBGP_FIND_PING' });
  if (r && r.ok && r.finder) return;
  try { await chrome.scripting.executeScript({ target: { tabId: tabId }, files: FINDER_FILES }); }
  catch (e) { throw new StepError('Không chạy được script trên trang: ' + e.message); }
  await sleep(300);
  const r2 = await sendToTab(tabId, { type: 'FBGP_FIND_PING' });
  if (!r2 || !r2.ok) throw new StepError('Script tìm nhóm trên trang Facebook không phản hồi');
}

// ---------------------------------------------------------------- chỉ báo (gọi từ syncIndicators)
let fLastGroupKey = '';
let fLingerTimer = null;
function finderIndicatorFor(f) {
  if (!f || !f.items) return null;
  const total = f.items.length;
  const done = f.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
  const cur = Math.min(total, done + (f.phase === 'working' ? 1 : 0)) || Math.min(total, 1);
  const verb = f.kind === 'join' && f.config && f.config.dryRun ? '🧪 Chạy thử ' : f.kind === 'join' ? '➕ Đang tham gia ' : f.kind === 'review' ? '📊 Đang đánh giá ' : '🔎 Đang tìm ';
  const frac = cur + '/' + total;
  const wi = waitIndicator(f, done + '/' + total);
  if (wi) return { badge: frac.length <= 5 ? frac : '☕', color: wi.color, badgeColor: '#7c3aed', title: wi.title, final: false, tooltip: 'Tiện ích FB – ' + wi.title.slice(2) };
  if (f.status === 'running') return { badge: frac.length <= 5 ? frac : '🔎', color: 'cyan', badgeColor: '#0e7490', title: verb + frac, final: false, tooltip: 'Tiện ích FB – ' + verb.slice(2).trim().toLowerCase() + ' ' + frac };
  if (f.status === 'paused') return { badge: '⏸', color: 'yellow', badgeColor: '#f59e0b', title: '⏸ Tạm dừng ' + done + '/' + total, final: false, tooltip: 'Tiện ích FB – tạm dừng' };
  if (f.status === 'done') return { badge: '✓', color: 'green', badgeColor: '#188038', title: '✅ Xong ' + done + '/' + total, final: true, tooltip: 'Tiện ích FB – xong' };
  return { badge: '', color: 'grey', badgeColor: '#5f6368', title: '⏹ Đã dừng ' + done + '/' + total, final: true, tooltip: 'Tiện ích FB' };
}
/** true = đã hiển thị chỉ báo của "Tìm & tham gia" (bỏ qua chỉ báo đăng bài). */
async function finderIndicatorSync(f, s) {
  if (s && (s.status === 'running' || s.status === 'paused')) return false;
  if (!f || (!finderActive(f) && f.indCleared)) return false;
  const ind = finderIndicatorFor(f);
  if (!ind) return false;
  await setBadge(ind.badge, ind.badgeColor, ind.tooltip);
  if (f.groupId != null && chrome.tabGroups && chrome.tabGroups.update) {
    const key = f.groupId + '|' + ind.title + '|' + ind.color;
    if (key !== fLastGroupKey) {
      try { await chrome.tabGroups.update(f.groupId, { title: ind.title, color: ind.color, collapsed: false }); fLastGroupKey = key; }
      catch (e) { fLastGroupKey = ''; await fUpdate(function (st) { if (st.groupId !== f.groupId) return false; st.groupId = null; }); }
    }
  }
  clearTimeout(fLingerTimer);
  if (ind.final) {
    const runId = f.runId;
    fLingerTimer = setTimeout(function () { finderClearIndicators(runId).catch(function () {}); }, FINAL_LINGER_MS);
  }
  return true;
}
async function finderClearIndicators(runId) {
  const f = await getFinder();
  if (!f || f.runId !== runId || finderActive(f)) return;
  await setBadge('', '', '');
  if (f.groupId != null && f.tabId != null && chrome.tabs.ungroup) { try { await chrome.tabs.ungroup(f.tabId); } catch (e) { /* */ } }
  fLastGroupKey = '';
  await fUpdate(function (st) { if (st.runId !== runId) return false; st.groupId = null; st.indCleared = true; });
  await maybeAutoClose('find');
}

// ---------------------------------------------------------------- vòng đời
async function finderStart(kind, opts) {
  const s = await getState();
  if (s && (s.status === 'running' || s.status === 'paused')) throw new Error('Đang có chiến dịch đăng bài chạy/tạm dừng – hãy dừng nó trước.');
  const cur = await getFinder();
  if (finderActive(cur)) throw new Error('Đang có lượt tìm/tham gia nhóm chạy – hãy dừng nó trước.');
  if (typeof getFriend === 'function' && friendActive(await getFriend())) throw new Error('Đang có lượt kết bạn chạy/tạm dừng – hãy dừng nó trước.');
  if (typeof getFF === 'function' && ffActive(await getFF())) throw new Error('Đang có lượt “Lọc bạn bè” chạy – hãy dừng nó trước.');
  const set = await finderSettings();
  const d = await chrome.storage.local.get([FIND_CLUSTERS, JOIN_LOG]);
  const clusters = d[FIND_CLUSTERS] || [];
  const cluster = clusters.find(function (c) { return c.id === opts.clusterId; }) || null;
  let items;
  const cfg = {
    perKeyword: Math.max(1, Math.min(100, Number(set.perKeyword) || 20)),
    kwDelayMin: Math.max(3, Number(set.kwDelayMin) || 8),
    kwDelayMax: 0,
    joinDelayMin: Math.max(20, Number(set.joinDelayMin) || 60),
    joinDelayMax: 0,
    dailyCap: Math.max(1, Math.min(100, Number(set.dailyCap) || 15)),
    reviewFeed: set.reviewFeed !== false,
    autoReview: set.autoReview !== false,
    autoAgreeRules: !!set.autoAgreeRules,
    reviewCap: Math.max(1, Math.min(100, Number(set.reviewCap) || 30)),
    reviewAgeDays: Math.max(1, Number(set.reviewAgeDays) || 14)
  };
  cfg.kwDelayMax = Math.max(cfg.kwDelayMin, Number(set.kwDelayMax) || 20);
  cfg.joinDelayMax = Math.max(cfg.joinDelayMin, Number(set.joinDelayMax) || 150);
  cfg.dryRun = kind === 'join' && !!opts.dryRun; // chạy thử: không bấm Tham gia, không tính giới hạn
  // chế độ khi tìm: "Tìm & đề xuất" (mặc định) hoặc "Tìm & tham gia luôn" (lưu theo cụm)
  if (kind === 'search' || kind === 'review') {
    const aj = opts.autoJoin != null ? !!opts.autoJoin : (kind === 'search' && !!(cluster && cluster.autoJoin));
    cfg.autoJoin = aj;
    const mx = opts.autoJoinMax != null ? opts.autoJoinMax : (cluster && cluster.autoJoinMax);
    cfg.autoJoinMax = aj ? Math.max(0, Math.min(100, Math.floor(Number(mx) || 0))) : 0;
  }
  // nhịp chạy: "Kiểm tra trang tìm nhóm" (probe) là 1 thao tác chẩn đoán -> không áp dụng
  const eff = kind === 'probe' ? P.legacy(cfg) : await pacingEff(cfg);
  const plog = await getPlog();
  const ci = kind === 'probe' ? { left: Infinity, cap: null } : P.capInfo(eff, plog, kind, Date.now());
  if (ci.left <= 0) throw new Error(capText(kind, eff, ci) + '. Hãy để mai chạy tiếp hoặc đổi chế độ ở mục “Tốc độ & an toàn”.');
  if (kind === 'probe') {
    const kw = String(opts.keyword || set.testKeyword || '').trim();
    if (!kw) throw new Error('Nhập từ khoá thử');
    items = [{ kw: kw, status: 'pending', count: 0, added: 0, error: '', time: null }];
  } else if (kind === 'search') {
    if (!cluster) throw new Error('Không tìm thấy cụm từ khoá');
    let kws = (Array.isArray(opts.keywords) && opts.keywords.length ? opts.keywords : cluster.keywords || []).filter(function (k) { return String(k || '').trim(); });
    if (!kws.length) throw new Error('Cụm chưa có từ khoá nào');
    items = kws.slice(0, 100).map(function (k) { return { kw: String(k).trim(), status: 'pending', count: 0, added: 0, error: '', time: null }; });
  } else if (kind === 'review') {
    if (!cluster) throw new Error('Không tìm thấy cụm từ khoá');
    const res = ((await chrome.storage.local.get(FIND_RESULTS))[FIND_RESULTS] || {})[cluster.id] || { items: [] };
    const byKey = Object.create(null);
    res.items.forEach(function (x) { byKey[x.key] = x; });
    const seen = Object.create(null);
    let skippedFresh = 0;
    items = (opts.groups || []).map(function (g) {
      const n = C.normalizeGroupUrl(g.url || g.id);
      if (!n) return null;
      const k = n.id.toLowerCase();
      if (seen[k]) return null;
      seen[k] = true;
      if (!opts.force && !FD.needsReview(byKey[k], Date.now(), cfg.reviewAgeDays)) { skippedFresh++; return null; }
      return { id: n.id, url: n.url, name: String(g.name || (byKey[k] && byKey[k].name) || '').slice(0, 200), status: 'pending', error: '', time: null };
    }).filter(Boolean).slice(0, cfg.reviewCap);
    if (!items.length) throw new Error(skippedFresh ? 'Các nhóm đã chọn vừa được đánh giá trong ' + cfg.reviewAgeDays + ' ngày qua' : 'Chưa chọn nhóm nào để đánh giá');
  } else {
    if (!cluster) throw new Error('Không tìm thấy cụm từ khoá');
    const seen = Object.create(null);
    items = (opts.groups || []).map(function (g) {
      const n = C.normalizeGroupUrl(g.url || g.id);
      if (!n || seen[n.id.toLowerCase()]) return null;
      seen[n.id.toLowerCase()] = true;
      return { id: n.id, url: n.url, name: String(g.name || '').slice(0, 200), status: 'pending', error: '', time: null };
    }).filter(Boolean);
    if (!items.length) throw new Error('Chưa chọn nhóm nào để tham gia');
    const used = FD.joinsToday(d[JOIN_LOG] || [], Date.now());
    if (used >= cfg.dailyCap && !cfg.dryRun) throw new Error('Hôm nay đã bấm tham gia ' + used + '/' + cfg.dailyCap + ' nhóm (giới hạn/ngày). Hãy để mai làm tiếp hoặc tăng giới hạn ở Cài đặt.');
  }
  // thứ tự ngẫu nhiên khi tham gia / đánh giá, tránh lặp lại đúng thứ tự lượt trước
  if (!eff.legacy && eff.shuffle && (kind === 'join' || kind === 'review')) items = P.shuffleAvoid(items, plog.order[kind]);
  const gate = kind === 'probe' || cfg.dryRun ? {} : P.gateStart({ type: kind, eff: eff, log: plog, now: Date.now() });
  const capNote = ci.cap != null && items.length > ci.left
    ? 'Hôm nay chỉ còn ' + ci.left + '/' + ci.cap + ' ' + P.TYPE_LABEL[kind] + ' theo chế độ “' + eff.label + '” – phần còn lại để mai' : '';
  const state = {
    runId: C.uid('find_'), kind: kind, status: 'running', phase: 'idle', startedAt: Date.now(), endedAt: null, note: capNote,
    clusterId: cluster ? cluster.id : null, clusterName: cluster ? cluster.name : '', config: cfg, items: items,
    current: -1, token: null, nextAt: null, waitTotal: 0,
    auto: kind === 'join' && !!opts.auto, summary: kind === 'join' && opts.summary ? String(opts.summary).slice(0, 300) : '',
    tabId: cur && cur.tabId != null ? cur.tabId : null, windowId: cur ? cur.windowId : null, groupId: cur ? cur.groupId : null, indCleared: false,
    pace: P.initPace(eff), pacing: eff.legacy ? null : { preset: eff.preset, label: eff.label }
  };
  if (gate.waitUntil) {
    state.phase = 'waiting'; state.nextAt = gate.waitUntil; state.waitTotal = gate.waitUntil - Date.now();
    state.waitKind = gate.waitKind; state.waitReason = gate.reason;
  }
  await chrome.storage.local.set({ [FIND_KEY]: state });
  if (!eff.legacy && eff.shuffle && (kind === 'join' || kind === 'review')) {
    await plogTx(function (l) { return P.recordOrder(l, kind, items.map(function (i) { return String(i.id).toLowerCase(); }), Date.now()); });
  }
  diag('finder.start', { kind: kind, items: items.length, cluster: state.clusterName, pacing: state.pacing ? state.pacing.preset : 'legacy', wait: gate.waitKind || '' });
  scheduleIndicators();
  await chrome.alarms.clear(ALARM_F_NEXT);
  await chrome.alarms.clear(ALARM_F_WATCHDOG);
  if (gate.waitUntil) { await chrome.alarms.create(ALARM_F_NEXT, { when: Math.max(gate.waitUntil, Date.now() + SHORT_DELAY_MS) }); fNotifyWait(state); }
  else finderStep();
  return state;
}

async function fScheduleNext(ms, kind, pace) {
  const when = Date.now() + ms;
  const f = await fUpdate(function (st) {
    st.phase = 'waiting'; st.nextAt = when; st.waitTotal = ms; st.waitKind = kind || 'gap';
    if (pace) st.pace = pace;
    if (kind !== 'cooldown') st.waitReason = '';
  });
  await chrome.alarms.create(ALARM_F_NEXT, { when: Math.max(when, Date.now() + SHORT_DELAY_MS) });
  if (ms <= SHORT_DELAY_MS) setTimeout(finderStep, ms);
  fNotifyWait(f);
}

let fStepping = false;
let fKick = false; // finderStep được gọi trong lúc bước trước còn chạy -> chạy lại khi xong
async function finderStep() {
  if (fStepping) { fKick = true; return; }
  fKick = false;
  fStepping = true;
  let token = null;
  try {
    const f = await getFinder();
    if (!f || f.status !== 'running') return;
    if (f.phase === 'working') return;
    if (f.phase === 'waiting' && f.nextAt && Date.now() < f.nextAt - 500) {
      const remain = f.nextAt - Date.now();
      await chrome.alarms.create(ALARM_F_NEXT, { when: Math.max(f.nextAt, Date.now() + SHORT_DELAY_MS) });
      if (remain <= SHORT_DELAY_MS) setTimeout(finderStep, remain);
      return;
    }
    await chrome.alarms.clear(ALARM_F_NEXT);
    const idx = f.items.findIndex(function (i) { return i.status === 'pending'; });
    if (idx < 0) { await finderFinish('done'); return; }
    if (f.kind === 'join' && !(f.config && f.config.dryRun)) {
      const log = (await chrome.storage.local.get(JOIN_LOG))[JOIN_LOG] || [];
      const used = FD.joinsToday(log, Date.now());
      if (used >= f.config.dailyCap) {
        await finderFinish('stopped', 'Đã đạt giới hạn ' + f.config.dailyCap + ' lượt tham gia hôm nay – các nhóm còn lại để mai tham gia tiếp');
        return;
      }
    }
    const eff = await fRunPacing(f);
    if (!eff.legacy && f.kind !== 'probe' && !(f.config && f.config.dryRun)) {
      const now = Date.now();
      if (eff.hoursOn && !P.inWindow(now, eff.hours)) {
        const at = P.nextWindowStart(now, eff.hours);
        await fScheduleNext(at - now, 'hours');
        return;
      }
      const ci = P.capInfo(eff, await getPlog(), f.kind, now);
      if (ci.left <= 0) {
        await finderFinish('stopped', 'Đã đạt giới hạn: ' + capText(f.kind, eff, ci) + ' – phần còn lại để mai');
        return;
      }
    }
    // vừa nghỉ giải lao / ngoài giờ: gỡ lớp phủ chờ trên tab trước khi thao tác tiếp
    if (f.tabId != null && WAIT_TITLES[f.waitKind]) sendToTab(f.tabId, { type: 'FBGP_IDLE' });
    token = C.uid('fj_');
    const tk = token;
    const f1 = await fUpdate(function (st) {
      st.phase = 'working'; st.current = idx; st.token = tk; st.nextAt = null;
      st.items[idx].status = 'working'; st.items[idx].time = Date.now(); st.items[idx].error = '';
    });
    const item = f1.items[idx];
    await chrome.alarms.create(ALARM_F_WATCHDOG, { when: Date.now() + (f1.kind === 'join' ? 2 : 4) * 60000 });
    let resp;
    if (f1.kind === 'review') {
      resp = await reviewOne(f1, item, tk);
    } else {
      const url = f1.kind === 'join' ? item.url : FD.searchUrl(item.kw);
      const msg = f1.kind === 'join'
        ? { type: 'FBGP_FIND_JOIN', token: tk, url: item.url, id: item.id, name: item.name, autoAgreeRules: !!f1.config.autoAgreeRules, human: P.humanFor(eff), dryRun: !!f1.config.dryRun }
        : { type: 'FBGP_FIND_SEARCH', token: tk, keyword: item.kw, max: f1.config.perKeyword, probe: f1.kind === 'probe', human: P.humanFor(eff) };
      // tìm kiếm: khoảng một nửa số lần gõ từ khoá vào ô tìm kiếm của Facebook như người dùng (lỗi -> mở link tìm kiếm)
      if (f1.kind === 'search' && !eff.legacy && eff.searchTyping && Math.random() < eff.searchTypingChance) resp = await searchByTyping(f1, item, msg, tk, eff);
      else resp = await fOpenAndSend(url, msg, tk);
      if (resp && resp.ok && f1.kind === 'probe' && resp.results && resp.results[0]) {
        // thử luôn trang Giới thiệu của nhóm đầu tiên
        await sleep(C.randInt(3000, 6000));
        const r0 = resp.results[0];
        const ab = await fOpenAndSend(aboutUrl(r0.url), { type: 'FBGP_FIND_ABOUT', token: tk, probe: true }, tk);
        if (ab) {
          const m = ab.ok && !ab.unavailable ? FD.parseAbout(ab.text || '', Date.now()) : null;
          diag('finder.probe.about', { group: r0.url, ok: !!ab.ok, error: ab.error || '', parsed: m ? m.parsed : [], metrics: m ? { privacy: m.privacy, members: m.members, postsToday: m.postsToday, postsMonth: m.postsMonth, newMembersWeek: m.newMembersWeek, ageDays: m.ageDays, selling: m.selling } : null,
            textHead: String(ab.text || '').slice(0, 1500), skeleton: ab.skeleton || '' });
          resp.aboutParsed = m ? m.parsed : [];
        }
      }
    }
    if (!resp) return;
    await finderHandle(tk, resp);
  } catch (e) {
    if (token) await finderHandle(token, { ok: false, status: 'error', error: e.message || String(e), stop: !!e.stop });
    else console.error('[FBGP] finderStep', e);
  } finally {
    fStepping = false;
    if (fKick) { fKick = false; setTimeout(finderStep, 0); }
  }
}

function aboutUrl(url) { return String(url).replace(/\/?$/, '/') + 'about/'; }
const FB_HOME = 'https://www.facebook.com/';
/** Tìm nhóm bằng cách gõ từ khoá vào ô tìm kiếm của Facebook (từ trang đang mở, hoặc trang chủ), Enter, chọn bộ lọc "Nhóm".
 *  Không được (không thấy ô tìm kiếm, trang không chuyển…) -> mở thẳng link tìm kiếm như cũ. null = lượt đã bị dừng. */
async function searchByTyping(f, item, msg, tk, eff) {
  let why = '';
  try {
    let tabId = null;
    if (await tabExists(f.tabId)) {
      const t = await chrome.tabs.get(f.tabId);
      if (/^https:\/\/(www|web)\.facebook\.com\//i.test(t.url || '') && !/facebook\.com\/(login|checkpoint)/i.test(t.url || '')) tabId = f.tabId;
    }
    if (tabId == null) { tabId = await fNavigate(FB_HOME); await sleep(C.randInt(2000, 4000)); }
    const fresh = await getFinder();
    if (!fresh || fresh.token !== tk || fresh.status === 'stopped') return null;
    const tab = await chrome.tabs.get(tabId);
    if (/facebook\.com\/(login|checkpoint)/i.test(tab.url || '')) throw new StepError('Facebook yêu cầu đăng nhập / xác minh tài khoản', true);
    await injectFinder(tabId);
    const plan = P.planTyping(item.kw, { maxMs: C.randInt(2500, 7000), maxChars: 200 });
    const r = await sendToTab(tabId, { type: 'FBGP_FIND_TYPE_SEARCH', token: tk, keyword: item.kw, chunks: plan.mode === 'type' ? plan.chunks : null });
    if (r && r.ok && r.onGroups) {
      await sleep(C.randInt(1500, 3000));
      const f2 = await getFinder();
      if (!f2 || f2.token !== tk || f2.status === 'stopped') return null;
      const t2 = await chrome.tabs.get(tabId);
      if (/\/search\/groups\//i.test(t2.url || '')) {
        await injectFinder(tabId);
        const resp = await sendToTab(tabId, msg);
        if (resp) { resp.typed = true; diag('finder.typeSearch', { kw: item.kw, ok: true }); return resp; }
        why = 'không phản hồi sau khi gõ';
      } else why = 'tab không ở trang kết quả nhóm';
    } else why = (r && r.error) || 'script gõ tìm kiếm không phản hồi';
  } catch (e) {
    if (e && e.stop) throw e;
    why = e && e.message || String(e);
  }
  diag('finder.typeSearch.fallback', { kw: item.kw, error: String(why).slice(0, 200) });
  return fOpenAndSend(FD.searchUrl(item.kw), msg, tk);
}
/** Mở URL trong tab chạy nền, tiêm script, gửi lệnh. null = lượt đã bị dừng/đổi trong lúc chờ. */
async function fOpenAndSend(url, msg, tk) {
  const tabId = await fNavigate(url);
  await sleep(C.randInt(2500, 4500));
  const fresh = await getFinder();
  if (!fresh || fresh.token !== tk || fresh.status === 'stopped') return null;
  const tab = await chrome.tabs.get(tabId);
  if (/facebook\.com\/(login|checkpoint)/i.test(tab.url || '')) throw new StepError('Facebook yêu cầu đăng nhập / xác minh tài khoản', true);
  await injectFinder(tabId);
  const resp = await sendToTab(tabId, msg);
  if (!resp) throw new StepError('Script trên trang không phản hồi (trang bị tải lại hoặc đóng?)');
  return resp;
}
/** Đánh giá 1 nhóm: đọc /about (+ mẫu ~8 bài nếu bật) -> { ok, metrics } */
async function reviewOne(f, item, tk) {
  const ab = await fOpenAndSend(aboutUrl(item.url), { type: 'FBGP_FIND_ABOUT', token: tk }, tk);
  if (!ab) return null;
  if (!ab.ok) return ab;
  if (ab.unavailable) return { ok: true, metrics: { unavailable: true, name: item.name, parsed: [] }, note: ab.error };
  const m = FD.parseAbout(ab.text || '', Date.now());
  m.name = item.name || ab.title || '';
  if (f.config.reviewFeed) {
    await sleep(C.randInt(2000, 4000));
    try {
      const fr = await fOpenAndSend(item.url, { type: 'FBGP_FIND_FEED', token: tk, max: 8 }, tk);
      if (!fr) return null;
      if (fr.ok) Object.assign(m, FD.feedStats(fr.posts));
      else if (fr.stop) return fr;
    } catch (e) { if (e.stop) throw e; m.feedError = e.message; }
  }
  if (!m.parsed.length) diag('finder.review.unparsed', { group: item.url, textHead: String(ab.text || '').slice(0, 1200) });
  return { ok: true, metrics: m };
}

async function finderHandle(token, resp) {
  const f0 = await getFinder();
  if (!f0 || f0.token !== token) return;
  await chrome.alarms.clear(ALARM_F_WATCHDOG);
  const idx = f0.current;
  const item = f0.items[idx];
  const now = Date.now();
  let status; let error = resp.error || ''; let clicked = false;
  if (f0.kind === 'join') {
    const dry = !!(f0.config && f0.config.dryRun);
    const allowed = ['joined', 'pending_approval', 'questions', 'already_joined', 'already_pending', 'skipped', 'cancelled'].concat(dry ? ['would_join'] : []);
    status = resp.ok ? (allowed.indexOf(resp.status) >= 0 ? resp.status : 'error') : (resp.status === 'skipped' || resp.status === 'cancelled' ? resp.status : 'error');
    clicked = !dry && FD.countsTowardCap(status) && !resp.noClick;
    const name = item.name || resp.title || '';
    if (!dry && status !== 'skipped' && status !== 'cancelled') {
      await fDataTx([JOIN_LOG, 'groupLists', FIND_CLUSTERS, FIND_RESULTS], function (r) {
        const upd = {};
        const log = (r[JOIN_LOG] || []).concat([{ t: now, runId: f0.runId, clusterId: f0.clusterId, clusterName: f0.clusterName, id: item.id, url: item.url, name: name, status: status, error: error, requestPending: !!resp.requestPending, noClick: !!resp.noClick }]);
        upd[JOIN_LOG] = log.slice(-JOIN_LOG_MAX);
        const cl = (r[FIND_CLUSTERS] || []).find(function (c) { return c.id === f0.clusterId; }) || { id: f0.clusterId, name: f0.clusterName };
        if (FD.addsToList(status) || resp.requestPending) {
          const sv = FD.saveToClusterList(r.groupLists || [], cl, [{ url: item.url, name: name }], now);
          upd.groupLists = sv.lists;
          if (cl.listId !== sv.listId && r[FIND_CLUSTERS]) {
            upd[FIND_CLUSTERS] = r[FIND_CLUSTERS].map(function (c) { return c.id === cl.id ? Object.assign({}, c, { listId: sv.listId }) : c; });
          }
        }
        const res = r[FIND_RESULTS] || {};
        const bucket = res[f0.clusterId];
        if (bucket && Array.isArray(bucket.items)) {
          const k = String(item.id).toLowerCase();
          const nb = Object.assign({}, bucket, { items: bucket.items.map(function (x) {
            if (x.key !== k) return x;
            const st = status === 'joined' || status === 'already_joined' ? 'joined' : (status === 'pending_approval' || status === 'already_pending' || resp.requestPending ? 'pending' : x.state);
            return Object.assign({}, x, { state: st, joinStatus: status, joinAt: now });
          }) });
          upd[FIND_RESULTS] = Object.assign({}, res, { [f0.clusterId]: nb });
        }
        return upd;
      });
    }
  } else if (f0.kind === 'review') {
    status = resp.ok ? 'reviewed' : (resp.status === 'skipped' || resp.status === 'cancelled' ? resp.status : 'error');
    if (resp.ok) {
      await fDataTx([FIND_RESULTS, 'groupLists', FIND_CLUSTERS, FIND_SETTINGS, 'history'], function (r) {
        const set = Object.assign({}, FINDER_DEFAULTS, r[FIND_SETTINGS] || {});
        const cl = (r[FIND_CLUSTERS] || []).find(function (c) { return c.id === f0.clusterId; }) || {};
        const k = String(item.id).toLowerCase();
        const q = FD.scoreGroup(resp.metrics, { keywords: cl.keywords || [], history: FD.postHistoryFor(r.history || [], k) }, set.weights || {});
        item.scoreText = q.score + ' – ' + q.labelText;
        if (resp.note) error = resp.note;
        const upd = {};
        const metrics = Object.assign({}, resp.metrics);
        const quality = { score: q.score, label: q.label, reviewedAt: now };
        const res = r[FIND_RESULTS] || {};
        const bucket = res[f0.clusterId];
        if (bucket && Array.isArray(bucket.items)) {
          upd[FIND_RESULTS] = Object.assign({}, res, { [f0.clusterId]: Object.assign({}, bucket, { items: bucket.items.map(function (x) {
            if (x.key !== k) return x;
            const nx = Object.assign({}, x, { metrics: metrics, quality: quality, reviewedAt: now });
            if (metrics.members != null) nx.members = metrics.members;
            if (!nx.privacy && metrics.privacy) nx.privacy = metrics.privacy;
            return nx;
          }) }) });
        }
        let changed = false;
        const lists = (r.groupLists || []).map(function (l) {
          if (!(l.groups || []).some(function (g) { return C.groupKey(g) === k; })) return l;
          changed = true;
          return Object.assign({}, l, { groups: l.groups.map(function (g) { return C.groupKey(g) === k ? Object.assign({}, g, { quality: quality }) : g; }) });
        });
        if (changed) upd.groupLists = lists;
        return upd;
      });
    }
  } else {
    status = resp.ok ? 'done' : (resp.status === 'skipped' || resp.status === 'cancelled' ? resp.status : 'error');
    if (resp.diag) diag(f0.kind === 'probe' ? 'finder.probe' : 'finder.search.empty', Object.assign({ kw: item.kw, scrolls: resp.scrolls || 0, results: (resp.results || []).length }, resp.diag));
    if (resp.ok && f0.kind === 'search') {
      let added = 0;
      await fDataTx([FIND_RESULTS], function (r) {
        const res = r[FIND_RESULTS] || {};
        const b = res[f0.clusterId] || { items: [] };
        const m = FD.mergeResults(b.items, resp.results || [], item.kw, now);
        added = m.added;
        return { [FIND_RESULTS]: Object.assign({}, res, { [f0.clusterId]: { updatedAt: now, items: m.items } }) };
      });
      item.added = added;
    }
    if (resp.ok && f0.kind === 'probe') item.sample = (resp.results || []).slice(0, 3);
  }
  const f = await fUpdate(function (st) {
    if (st.token !== token) return false;
    const it = st.items[idx];
    it.status = status; it.error = error; it.time = now;
    if (st.kind === 'review') { if (item.scoreText) it.scoreText = item.scoreText; }
    else if (st.kind !== 'join') { it.count = (resp.results || []).length; it.added = item.added || 0; if (item.sample) it.sample = item.sample; }
    st.token = null; st.phase = 'idle';
  });
  if (!f) return;
  // nhịp chạy: tham gia chỉ tính khi thật sự bấm; tìm/đánh giá tính khi đã mở trang (lỗi vẫn tính nhịp, không tính giới hạn)
  const counted = f.kind === 'join' ? clicked : (status !== 'skipped' && status !== 'cancelled');
  if (counted && f.pace && !f.pace.legacy && f.kind !== 'probe') {
    try { await plogAction(f.kind, f.kind === 'join' ? true : (status === 'done' || status === 'reviewed')); } catch (e) { /* */ }
  }
  if (resp.stop) { await finderFinish('stopped', 'Tự dừng: ' + (error || 'Facebook chặn/giới hạn')); return; }
  if (f.status !== 'running') return;
  if (!f.items.some(function (i) { return i.status === 'pending'; })) { await finderFinish('done'); return; }
  const eff = await fRunPacing(f);
  const plan = P.planNext({
    type: f.kind === 'probe' ? 'search' : f.kind, eff: eff, pace: f.pace || P.initPace(eff), now: Date.now(), counted: counted,
    pending: f.items.filter(function (i) { return i.status === 'pending'; }).length, log: await getPlog()
  });
  plan.pace.legacy = !!eff.legacy;
  await fScheduleNext(plan.ms, plan.kind, plan.pace);
}

async function finderFinish(kind, note) {
  await chrome.alarms.clear(ALARM_F_NEXT);
  await chrome.alarms.clear(ALARM_F_WATCHDOG);
  const f = await fUpdate(function (st) {
    if (st.endedAt && (st.status === 'done' || st.status === 'stopped')) return false;
    st.status = kind === 'done' ? 'done' : 'stopped';
    st.phase = 'idle'; st.endedAt = Date.now(); st.nextAt = null; st.token = null;
    st.closeOk = autoCloseVerdict(kind, note, st);
    // tìm -> tự đánh giá -> tự tham gia: chỉ đóng cửa sổ sau bước cuối
    st.chaining = st.status === 'done' && ((st.kind === 'search' && !!st.config.autoReview) || ((st.kind === 'search' || st.kind === 'review') && !!st.config.autoJoin));
    if (note) st.note = st.note ? st.note + ' | ' + note : note;
    st.items.forEach(function (it) {
      if (it.status === 'pending' || it.status === 'working') { it.status = 'cancelled'; if (!it.error) it.error = 'Chưa chạy (lượt đã dừng)'; }
    });
    CL.slimRun(st);
  });
  if (!f || !f.endedAt) return;
  if (f.tabId != null) sendToTab(f.tabId, { type: 'FBGP_IDLE' });
  diag('finder.finish', { kind: f.kind, status: f.status, note: f.note });
  if (f.closeOk && !f.chaining) scheduleAutoClose(FINAL_LINGER_MS + 500);
  if (f.kind === 'search' && f.status === 'done' && f.config.autoReview) {
    let started = false;
    try { started = await autoReviewAfterSearch(f); } catch (e) { diag('finder.autoReview.skip', { error: String(e && e.message || e) }); }
    if (started) return;
    if (!f.config.autoJoin) { await fChainEnded(f); return; }
  }
  if (f.kind === 'join' && f.auto && f.status === 'stopped') {
    try { await markAutoJoinLeftovers(f); } catch (e) { /* */ }
  }
  if ((f.kind === 'search' || f.kind === 'review') && f.status === 'done' && f.config.autoJoin) {
    let aj = null;
    try { aj = await autoJoinAfter(f); } catch (e) { aj = { started: false, summary: 'Không tự tham gia được: ' + (e && e.message || e) }; diag('finder.autoJoin.skip', { error: String(e && e.message || e) }); }
    if (aj && aj.started) return;
    if (aj && aj.summary) {
      await fUpdate(function (st) { if (st.runId !== f.runId) return false; st.note = st.note ? st.note + ' | ' + aj.summary : aj.summary; });
      f.note = f.note ? f.note + ' | ' + aj.summary : aj.summary;
    }
  }
  if (f.chaining) await fChainEnded(f);
  try {
    const okN = f.items.filter(function (i) { return i.status === 'done' || i.status === 'joined' || i.status === 'pending_approval'; }).length;
    chrome.notifications.create('fbgp-' + f.runId, {
      type: 'basic', iconUrl: 'icons/icon128.png',
      title: f.kind === 'join' ? 'Tham gia nhóm: ' + (f.status === 'done' ? 'xong' : 'đã dừng') : 'Tìm nhóm: ' + (f.status === 'done' ? 'xong' : 'đã dừng'),
      message: (f.kind === 'join' ? 'Đã tham gia/gửi yêu cầu: ' : 'Từ khoá xong: ') + okN + '/' + f.items.length + (f.note ? '\n' + f.note : '')
    });
  } catch (e) { /* */ }
}

/** Không có bước nối tiếp nào được bắt đầu: bỏ cờ chờ rồi cho phép tự đóng cửa sổ (sau khi hiện "✅ Xong"). */
async function fChainEnded(f) {
  await fUpdate(function (st) { if (st.runId !== f.runId || !st.chaining) return false; st.chaining = false; });
  scheduleAutoClose(FINAL_LINGER_MS);
}

/** Sau khi tìm xong: tự đánh giá các nhóm chưa tham gia, đủ số thành viên tối thiểu, chưa đánh giá gần đây.
 *  true = đã bắt đầu lượt đánh giá (chế độ "tham gia luôn" được chuyển tiếp sang lượt đó). */
async function autoReviewAfterSearch(f) {
  const set = await finderSettings();
  const res = ((await chrome.storage.local.get(FIND_RESULTS))[FIND_RESULTS] || {})[f.clusterId];
  if (!res || !res.items || !res.items.length) return false;
  const cand = FD.sortResults(FD.filterResults(res.items, { minMembers: set.minMembers, hideMember: true }), 'members')
    .filter(function (x) { return FD.needsReview(x, Date.now(), set.reviewAgeDays); });
  if (!cand.length) return false;
  await sleep(C.randInt(REVIEW_DELAY[0], REVIEW_DELAY[1]) * 1000);
  await finderStart('review', { clusterId: f.clusterId, groups: cand.map(function (x) { return { url: x.url, name: x.name }; }), auto: true,
    autoJoin: !!f.config.autoJoin, autoJoinMax: f.config.autoJoinMax || 0 });
  return true;
}

/** Ghi lý do "không tự tham gia" vào kết quả của cụm (reasons: khoá nhóm -> lý do; null = xoá lý do). */
function setAutoSkip(clusterId, reasons) {
  return fDataTx([FIND_RESULTS], function (r) {
    const res = r[FIND_RESULTS] || {};
    const b = res[clusterId];
    if (!b || !Array.isArray(b.items)) return null;
    let changed = false;
    const items = b.items.map(function (x) {
      if (!(x.key in reasons)) return x;
      const why = reasons[x.key];
      if ((x.autoSkip || null) === (why || null)) return x;
      changed = true;
      const nx = Object.assign({}, x);
      if (why) nx.autoSkip = why; else delete nx.autoSkip;
      return nx;
    });
    return changed ? { [FIND_RESULTS]: Object.assign({}, res, { [clusterId]: Object.assign({}, b, { items: items }) }) } : null;
  });
}
/** Chế độ "Tìm & tham gia luôn": chọn nhóm đạt bộ lọc hiện tại (điểm cao trước, trong giới hạn ngày / lượt)
 *  rồi bắt đầu lượt tham gia. Không hỏi xác nhận; tóm tắt hiện ở khung Tiến trình. -> { started, summary } */
async function autoJoinAfter(f) {
  const set = await finderSettings();
  const d = await chrome.storage.local.get([FIND_RESULTS, FIND_CLUSTERS, JOIN_LOG, 'history']);
  const bucket = (d[FIND_RESULTS] || {})[f.clusterId];
  if (!bucket || !Array.isArray(bucket.items) || !bucket.items.length) return { started: false, summary: 'Không có nhóm nào để tự tham gia' };
  const cl = (d[FIND_CLUSTERS] || []).find(function (c) { return c.id === f.clusterId; }) || {};
  const cap = Math.max(1, Math.min(100, Number(set.dailyCap) || 15));
  const used = FD.joinsToday(d[JOIN_LOG] || [], Date.now());
  // giới hạn theo chế độ "Tốc độ & an toàn" (nếu chặt hơn)
  const pci = P.capInfo(await pacingEff(f.config), await getPlog(), 'join', Date.now());
  const sel = FD.selectAutoJoin(bucket.items, {
    filters: { minMembers: set.minMembers, privacy: set.privacy, exclude: set.exclude, nameHasKeyword: set.nameHasKeyword },
    minScore: set.minScore, remaining: Math.min(cap - used, pci.left), maxPerRun: f.config.autoJoinMax,
    scoreOf: function (x) { const q = FD.qualityFor(x, cl.keywords, FD.postHistoryFor(d.history || [], x.key), set.weights); return q ? q.score : null; }
  });
  const summary = FD.autoJoinSummary(sel);
  const reasons = {};
  sel.join.forEach(function (x) { reasons[x.key] = null; });
  sel.skipped.forEach(function (s) { reasons[s.item.key] = s.item.state === 'joined' || s.item.state === 'pending' ? null : s.reason; });
  await setAutoSkip(f.clusterId, reasons);
  diag('finder.autoJoin', { cluster: f.clusterName, join: sel.join.length, skipped: sel.skipped.length, used: used, cap: cap, max: f.config.autoJoinMax || 0 });
  if (!sel.join.length) return { started: false, summary: summary };
  await sleep(C.randInt(3, 6) * 1000);
  await finderStart('join', { clusterId: f.clusterId, groups: sel.join.map(function (x) { return { url: x.url, name: x.name }; }), auto: true, summary: summary });
  return { started: true, summary: summary };
}
/** Lượt tự tham gia bị dừng: nhóm chưa chạy vẫn ở danh sách đề xuất, kèm lý do. */
async function markAutoJoinLeftovers(f) {
  const capHit = /Đã đạt giới hạn/.test(f.note || '');
  const reasons = {};
  f.items.forEach(function (it) {
    if (it.status === 'cancelled') reasons[String(it.id).toLowerCase()] = capHit ? 'Vượt giới hạn hôm nay' : 'Chưa tham gia (lượt đã dừng)';
  });
  if (Object.keys(reasons).length) await setAutoSkip(f.clusterId, reasons);
}

async function finderPause() {
  await chrome.alarms.clear(ALARM_F_NEXT);
  return fUpdate(function (st) { if (st.status !== 'running') return false; st.status = 'paused'; st.pausedAt = Date.now(); });
}
async function finderResume() {
  const f = await fUpdate(function (st) {
    if (st.status !== 'paused') return false;
    st.status = 'running';
    if (st.phase === 'waiting' && st.nextAt && st.pausedAt) st.nextAt = Date.now() + Math.max(0, st.nextAt - st.pausedAt);
    st.pausedAt = null; st.note = String(st.note || '').split(' | ').filter(function (n) { return n.indexOf(FIND_CLOSED_NOTE) < 0 && n.indexOf(FIND_RESTART_NOTE) < 0; }).join(' | ');
  });
  if (f && f.status === 'running') {
    if (f.phase === 'waiting' && f.nextAt) await fScheduleNext(Math.max(0, f.nextAt - Date.now()), f.waitKind);
    else finderStep();
  }
  return f;
}
async function finderStop() {
  const f = await getFinder();
  if (!finderActive(f)) return f;
  if (f.tabId != null && f.token) await sendToTab(f.tabId, { type: 'FBGP_FIND_CANCEL' });
  await finderFinish('stopped', USER_STOP_NOTE);
  return getFinder();
}
async function finderSkip() {
  const f = await getFinder();
  if (!f || !f.token) return;
  if (f.tabId != null) await sendToTab(f.tabId, { type: 'FBGP_FIND_CANCEL' });
  await finderHandle(f.token, { ok: false, status: 'skipped', error: 'Bỏ qua thủ công' });
}

// ---------------------------------------------------------------- sự kiện
const FIND_CLOSED_NOTE = 'Cửa sổ chạy nền đã bị đóng → đã tạm dừng. Bấm “Tiếp tục” để mở lại.';
const FIND_RESTART_NOTE = 'Trình duyệt khởi động lại → đã tạm dừng.';
chrome.alarms.onAlarm.addListener(async function (alarm) {
  if (alarm.name === ALARM_F_NEXT) finderStep();
  else if (alarm.name === ALARM_F_WATCHDOG) {
    const f = await getFinder();
    if (f && f.token) {
      if (f.tabId != null) await sendToTab(f.tabId, { type: 'FBGP_FIND_CANCEL' });
      await finderHandle(f.token, { ok: false, status: 'error', error: 'Quá thời gian xử lý (watchdog)' });
    }
  }
});
chrome.tabs.onRemoved.addListener(async function (tabId) {
  const f = await getFinder();
  if (!f || f.tabId !== tabId) return;
  diag('finder.tab.removed', { tabId: tabId, status: f.status });
  if (finderActive(f)) { await chrome.alarms.clear(ALARM_F_NEXT); await chrome.alarms.clear(ALARM_F_WATCHDOG); }
  await fUpdate(function (st) {
    if (st.tabId !== tabId) return false;
    st.tabId = null; st.windowId = null; st.groupId = null;
    if (!finderActive(st)) return;
    const it = st.items[st.current];
    if (st.token && it && it.status === 'working') {
      if (st.kind === 'join') { it.status = 'error'; it.error = 'Cửa sổ bị đóng khi đang tham gia – hãy mở nhóm kiểm tra lại'; it.time = Date.now(); }
      else { it.status = 'pending'; it.error = ''; }
    }
    st.token = null; st.phase = 'idle'; st.nextAt = null;
    if (st.status === 'running') { st.status = 'paused'; st.pausedAt = Date.now(); }
    if (String(st.note || '').indexOf(FIND_CLOSED_NOTE) < 0) st.note = st.note ? st.note + ' | ' + FIND_CLOSED_NOTE : FIND_CLOSED_NOTE;
  });
});
chrome.runtime.onStartup.addListener(async function () {
  await fUpdate(function (st) {
    if (!finderActive(st)) return false;
    const it = st.items[st.current];
    if (it && it.status === 'working') { it.status = st.kind === 'join' ? 'error' : 'pending'; if (st.kind === 'join') it.error = 'Trình duyệt đóng khi đang tham gia – hãy kiểm tra lại'; }
    st.status = 'paused'; st.phase = 'idle'; st.token = null; st.nextAt = null; st.tabId = null; st.windowId = null; st.groupId = null; st.pausedAt = Date.now();
    if (String(st.note || '').indexOf(FIND_RESTART_NOTE) < 0) st.note = st.note ? st.note + ' | ' + FIND_RESTART_NOTE : FIND_RESTART_NOTE;
  });
});

chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('FINDER_') !== 0) return;
  const reply = function (p) {
    Promise.resolve(p).then(function (r) { sendResponse({ ok: true, result: r }); },
      function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e) }); });
    return true;
  };
  switch (msg.type) {
    case 'FINDER_SEARCH': return reply(finderStart('search', msg));
    case 'FINDER_PROBE': return reply(finderStart('probe', msg));
    case 'FINDER_JOIN': return reply(finderStart('join', msg)); // msg.dryRun = chạy thử
    case 'FINDER_REVIEW': return reply(finderStart('review', msg));
    case 'FINDER_PAUSE': return reply(finderPause());
    case 'FINDER_RESUME': return reply(finderResume());
    case 'FINDER_STOP': return reply(finderStop());
    case 'FINDER_SKIP': return reply(finderSkip());
    case 'FINDER_CLEAR':
      return reply(getFinder().then(async function (f) {
        if (finderActive(f)) throw new Error('Lượt tìm/tham gia đang chạy');
        await chrome.storage.local.remove(FIND_KEY);
        scheduleIndicators();
      }));
    case 'FINDER_OPEN_TAB':
      return reply(getFinder().then(async function (f) {
        if (!f || !(await tabExists(f.tabId))) throw new Error('Chưa có cửa sổ chạy nền đang mở');
        const t = await chrome.tabs.get(f.tabId);
        await focusPostWindow(t.windowId, f.tabId);
      }));
    default: return;
  }
});

(async function finderWake() {
  try {
    const f = await getFinder();
    if (f && f.status === 'running' && (f.phase === 'idle' || (f.phase === 'waiting' && f.nextAt && Date.now() >= f.nextAt))) finderStep();
  } catch (e) { /* */ }
})();
