/* Service worker – công cụ v1.7.0 (nạp sau bg-ffilter.js, dùng chung lượt chạy "ffRun": loại trừ lẫn nhau, chỉ báo nhóm tab,
 * thanh tiến trình, tự đóng cửa sổ, dừng & tạm nghỉ 24 giờ khi Facebook chặn / checkpoint / cần đăng nhập).
 *  - Tải danh sách: nhóm đã tham gia, lời mời kết bạn đã gửi / nhận được. Mở đúng trang, chép MỌI truy vấn GraphQL khớp tên
 *    (ghi tên vào diagLog), chọn truy vấn phân trang (có cursor + danh sách đúng loại) rồi gọi lại theo cursor; không có -> đọc giao diện.
 *  - Đánh giá hoạt động nhóm (trang Giới thiệu), theo dõi bài đã đăng (tự kiểm tra ~6 giờ & ~24 giờ sau mỗi chiến dịch), gom người bình luận.
 *  - Hàng đợi thao tác: rời nhóm, huỷ yêu cầu tham gia, huỷ lời mời đã gửi, chấp nhận / xoá lời mời nhận được – theo nhịp lib/pacing.js,
 *    giới hạn ngày, chạy thử, CHỈ những mục người dùng đã chọn và còn trong danh sách đã tải. */
'use strict';
importScripts('lib/tools.js');
const TL = self.FBGPTools;
const TL_GROUPS = 'tlGroups';
const TL_TRACKED = 'tlTracked';
const TL_LEADS = 'tlLeads';
const TL_SENT = 'tlSentLive';
const TL_INCOMING = 'tlIncoming';
const TL_PENDING = 'tlPendingJoins';
const TL_STATE = 'tlState';
const TL_LOG = 'tlLog';
const TL_LOG_MAX = 3000;
const TL_URL = {
  groups: 'https://www.facebook.com/groups/joins/?nav_source=tab',
  requests: 'https://www.facebook.com/friends/requests/'
};
const TL_MATCH = { groups: 'group', incoming: 'friend', sent: 'friend|outgoing|sent' };
const TA_ACTIONS = {
  leave_group: { type: 'leave_group', flow: 'leaveGroup', short: 'Rời nhóm', emoji: '🚪', state: 'groups', source: 'groups' },
  cancel_join: { type: 'cancel_join', flow: 'cancelJoin', short: 'Huỷ yêu cầu', emoji: '↩️', state: 'joins', source: 'joins' },
  cancel_request: { type: 'cancel_request', flow: 'cancelRequest', short: 'Huỷ lời mời', emoji: '↩️', state: 'sent', source: 'sent' },
  accept_request: { type: 'accept_request', flow: 'acceptRequest', short: 'Chấp nhận', emoji: '✅', state: 'incoming', source: 'incoming' },
  decline_request: { type: 'accept_request', flow: 'declineRequest', short: 'Xoá lời mời', emoji: '🗑', state: 'incoming', source: 'incoming' }
};
const TA_DONE = { leave_group: 'left', cancel_join: 'cancelled', cancel_request: 'cancelled', accept_request: 'accepted', decline_request: 'declined' };
const TL_TRACK_ALARM = 'fbgp-track:';

async function tlGet(keys) { return chrome.storage.local.get(keys); }
async function tlState() { return (await tlGet(TL_STATE))[TL_STATE] || {}; }
function tlAlive(runId) { return getFF().then(function (r) { return !!r && r.runId === runId && r.status === 'running'; }); }
function tlProgress(runId, fn) { return ffUpdate(function (st) { if (st.runId !== runId) return false; fn(st.progress || (st.progress = {})); }); }
async function tlBlockedCheck(opts) {
  const blk = await ffBlocked();
  if (blk && !(opts && opts.ignoreBlock)) throw new Error('Đang tạm nghỉ tới ' + C.formatTime(blk.until) + ' vì Facebook vừa giới hạn (' + blk.reason + ').');
}

// ---------------------------------------------------------------- dò truy vấn danh sách (chép mọi truy vấn khớp tên)
/** Trên tab hiện tại: cuộn, chép các truy vấn GraphQL có tên khớp `match` kèm phản hồi; ghi tên vào diagLog; lưu truy vấn phân trang. */
async function tlDiscoverList(tabId, key, kind, match) {
  let probe = null;
  try {
    const res = await chrome.scripting.executeScript({ target: { tabId: tabId }, world: 'MAIN', func: FFD.probeMain, args: [{ names: {}, action: 'scroll', waitMs: 5000, match: match, responses: true, scrolls: 5 }] });
    probe = res && res[0] && res[0].result || null;
  } catch (e) { diag('tl.discover.error', { key: key, error: String(e && e.message || e) }); }
  const all = (probe && probe.all) || [];
  const names = all.map(function (c) { const p = FFD.parseBody(c.body); return p.friendlyName + '=' + p.docId; });
  const best = TL.pickPaginationQuery(all, kind, FFA.parseText);
  let first = null;
  if (best) {
    const cap = all.find(function (c) { return FFD.parseBody(c.body).docId === best.docId && c.response; });
    first = cap ? TL.extractNodes(FFA.parseText(cap.response), kind) : null;
    await ffDataTx([FFD.STORE_KEY], function (v) {
      const d = Object.assign({}, v[FFD.STORE_KEY] || {});
      d[key] = { docId: best.docId, friendlyName: best.friendlyName, variablesTemplate: best.variablesTemplate, at: Date.now(), source: 'capture' };
      return { [FFD.STORE_KEY]: d };
    });
  }
  diag('tl.discover', { key: key, url: probe && probe.url, names: names.slice(0, 30), picked: best ? best.friendlyName + '=' + best.docId : null });
  return { query: best ? { friendlyName: best.friendlyName, docId: best.docId, variablesTemplate: best.variablesTemplate } : ((await ffDisc())[key] || null), first: first };
}
/** Đọc trọn danh sách: giao diện (trang đầu) + gọi lại truy vấn phân trang theo cursor. */
async function tlHarvest(runId, url, key, kind, what, match) {
  const tabId = await ffNavigate(url);
  await sleep(1500);
  const disc = await tlDiscoverList(tabId, key, kind, match);
  await ffInject(tabId);
  const by = {}; const add = function (list) { (list || []).forEach(function (x) { if (x && x.id && !by[x.id]) by[x.id] = x; else if (x && x.id) by[x.id] = Object.assign({}, x, by[x.id]); }); };
  if (disc.first) add(disc.first.items);
  let how = 'dom';
  const dom = await ffCall('readDom', { what: what, scrolls: disc.query ? 4 : 40 }, 1);
  add(dom.data.items);
  await tlProgress(runId, function (p) { p.done = Object.keys(by).length; });
  // trang không lộ truy vấn phân trang -> dùng truy vấn mặc định trong lib/fbapi-config.js (vd. nhóm đã tham gia)
  const q = disc.query && disc.query.docId && disc.query.variablesTemplate ? disc.query : (FFC.lists && FFC.lists[key]) || null;
  if (q) {
    let cursor = disc.first && disc.query === q ? disc.first.cursor : null; let pages = 0; let more = disc.first && disc.query === q ? disc.first.hasNext : true;
    try {
      while (more && pages < 150) {
        if (!(await tlAlive(runId))) return null;
        await sleep(ffRand(FFC.pacing.friendsPage));
        const r = await ffCall('gqlRaw', { friendlyName: q.friendlyName, docId: q.docId, variables: q.variablesTemplate, cursor: cursor, kind: kind }, 1);
        add(r.data.items); pages++; how = 'graphql';
        more = r.data.hasNext && r.data.cursor && r.data.cursor !== cursor; cursor = r.data.cursor;
        await tlProgress(runId, function (p) { p.done = Object.keys(by).length; });
      }
    } catch (e) { if (e.stop && e.code !== 'api_changed') throw e; diag('tl.harvest.gql.error', { key: key, error: String(e.message || e) }); }
  }
  return { items: Object.keys(by).map(function (k) { return by[k]; }), how: how };
}

// ---------------------------------------------------------------- tải danh sách
function tlLoad(kind, fn) {
  return async function (opts) {
    opts = opts || {};
    await tlBlockedCheck(opts);
    const st = await ffBegin(kind, { progress: { done: 0 } });
    (async function () {
      try { const note = await fn(st.runId, opts); if (note === null) return; await ffFinish('done', note); }
      catch (e) { if (e && e.code === 'cancelled') return; await ffFinish('stopped', ffStopNote(e), e); }
    })().catch(function (e) { diag('tl.' + kind + '.error', { error: String(e && e.message || e) }); });
    return st;
  };
}
const tlLoadGroups = tlLoad('tl_groups', async function (runId) {
  const r = await tlHarvest(runId, TL_URL.groups, 'tl_groups', 'group', 'groups', TL_MATCH.groups);
  if (!r) return null;
  const now = Date.now();
  // mục "Yêu cầu tham gia đang chờ" trên cùng trang: không phải nhóm đã tham gia
  const pending = r.items.filter(function (g) { return g.pending || (g.joinState && g.joinState !== 'MEMBER'); });
  const joined = r.items.filter(function (g) { return pending.indexOf(g) < 0; });
  let n = 0;
  await ffDataTx([TL_GROUPS], function (v) {
    const old = {}; ((v[TL_GROUPS] || {}).items || []).forEach(function (g) { old[g.id] = g; });
    const items = joined.map(function (g) { const o = old[g.id] || {}; return Object.assign({}, o, { id: g.id, name: g.name || o.name, url: g.url && /\/groups\//.test(g.url) ? g.url : 'https://www.facebook.com/groups/' + g.id + '/', image: g.image || o.image || '', lastActiveText: g.lastActiveText || o.lastActiveText || '',
      lastVisitedAt: g.lastVisitedAt || o.lastVisitedAt || null, leftAt: null }); });
    n = items.length;
    return { [TL_GROUPS]: { items: items, at: now, how: r.how } };
  });
  await chrome.storage.local.set({ [TL_PENDING]: { at: now, items: pending.map(function (g) { return { id: g.id, name: g.name, url: 'https://www.facebook.com/groups/' + g.id + '/', image: g.image || '', ageText: g.ageText || '', at: now }; }) } });
  return 'Đã tải ' + n + ' nhóm (' + (r.how === 'graphql' ? 'API' : 'đọc giao diện') + ')' + (pending.length ? ' và ' + pending.length + ' yêu cầu tham gia đang chờ' : '');
});
const tlLoadIncoming = tlLoad('tl_incoming', async function (runId) {
  const r = await tlHarvest(runId, TL_URL.requests, 'tl_incoming', 'person', 'incoming', TL_MATCH.incoming);
  if (!r) return null;
  const items = r.items.map(function (p) { return { id: p.id, name: p.name, url: p.url || FFL.profileUrl(p), image: p.image || '', mutual: p.mutual != null ? p.mutual : TL.mutualOf(p.text), gender: p.gender || null }; });
  await chrome.storage.local.set({ [TL_INCOMING]: { items: items, at: Date.now(), how: r.how } });
  return 'Đã tải ' + items.length + ' lời mời nhận được';
});
const tlLoadSent = tlLoad('tl_sent', async function (runId) {
  const tabId = await ffNavigate(TL_URL.requests);
  await sleep(1500);
  await tlDiscoverList(tabId, 'tl_sent', 'person', TL_MATCH.sent);
  await ffInject(tabId);
  const r = await ffCall('readDom', { what: 'sent', scrolls: 40 }, 1);
  const items = (r.data.items || []);
  await tlProgress(runId, function (p) { p.done = items.length; });
  await chrome.storage.local.set({ [TL_SENT]: { items: items, at: Date.now() } });
  return 'Đã tải ' + items.length + ' lời mời đã gửi';
});

// ---------------------------------------------------------------- đánh giá hoạt động nhóm
const tlReview = tlLoad('tl_review', async function (runId, opts) {
  const d = (await tlGet(TL_GROUPS))[TL_GROUPS] || { items: [] };
  const want = {}; (opts.ids || []).forEach(function (id) { want[String(id)] = 1; });
  let list = d.items.filter(function (g) { return !g.leftAt && (opts.ids ? want[String(g.id)] : !g.reviewedAt); });
  const eff = await ffEff();
  const ci = P.capInfo(eff, await getPlog(), 'review', Date.now());
  const n = Math.min(list.length, Math.max(0, ci.left), 60);
  list = list.slice(0, n);
  if (!list.length) return ci.left <= 0 ? 'Hôm nay đã đủ lượt đánh giá nhóm (' + ci.cap + ') – để mai làm tiếp' : 'Không có nhóm cần đánh giá';
  await tlProgress(runId, function (p) { p.total = list.length; p.done = 0; });
  let ok = 0;
  for (let i = 0; i < list.length; i++) {
    if (!(await tlAlive(runId))) return null;
    const g = list[i];
    let metrics = null;
    try {
      await ffNavigate('https://www.facebook.com/groups/' + encodeURIComponent(g.id) + '/about');
      await sleep(C.randInt(2500, 5000));
      const t = await ffCall('pageText', {}, 1);
      const text = t.data.text || '';
      metrics = FD.parseAbout(text, Date.now());
      if (/(this content isn't available|nội dung này hiện không hiển thị|không xem được nội dung này)/i.test(text) && !metrics.parsed.length) metrics = { unavailable: true, parsed: [] };
      ok++;
      try { await plogAction('review', true); } catch (e) { /* */ }
    } catch (e) { if (e.stop || e.code === 'cancelled') throw e; diag('tl.review.error', { id: g.id, error: String(e.message || e) }); }
    if (metrics) {
      await ffDataTx([TL_GROUPS], function (v) {
        const dd = v[TL_GROUPS] || { items: [] };
        dd.items = dd.items.map(function (x) { return String(x.id) === String(g.id) ? Object.assign({}, x, { metrics: metrics, reviewedAt: Date.now() }) : x; });
        return { [TL_GROUPS]: dd };
      });
    }
    await tlProgress(runId, function (p) { p.done = i + 1; });
    if (i < list.length - 1) await sleep(P.sampleDelay(eff.light || [8, 20], { longChance: 0 }).ms);
  }
  return 'Đã đánh giá ' + ok + '/' + list.length + ' nhóm' + (n < d.items.filter(function (g) { return !g.reviewedAt; }).length ? ' (giới hạn ngày: phần còn lại để mai)' : '');
});

// ---------------------------------------------------------------- theo dõi bài đã đăng
async function tlTrackRun(runId, opts) {
  const v = await tlGet([HISTORY_KEY, TL_TRACKED]);
  const items = TL.postsToTrack(v[HISTORY_KEY] || [], v[TL_TRACKED] || {}, { runId: opts.postRunId || null, maxDays: opts.maxDays || 30 });
  const byGroup = {};
  items.forEach(function (it) { (byGroup[it.key] = byGroup[it.key] || []).push(it); });
  const keys = Object.keys(byGroup).slice(0, opts.maxGroups || 40);
  if (!keys.length) return 'Không có bài nào cần kiểm tra (chỉ bài thành công / chờ duyệt trong 30 ngày, có nội dung)';
  await tlProgress(runId, function (p) { p.total = keys.length; p.done = 0; });
  await ffTab(true);
  const cnt = { live: 0, pending: 0, removed: 0, unknown: 0 };
  for (let i = 0; i < keys.length; i++) {
    if (!(await tlAlive(runId))) return null;
    const list = byGroup[keys[i]];
    try {
      const r = await ffCall('trackGroup', { groupId: list[0].groupId, items: list.map(function (it) { return { pid: it.pid, snippet: it.snippet, was: it.prev ? it.prev.status : it.postStatus }; }) }, 1);
      await ffDataTx([TL_TRACKED], function (vv) {
        let t = vv[TL_TRACKED] || {};
        (r.data.results || []).forEach(function (res) { const it = list.find(function (x) { return x.pid === res.pid; }); if (it) { t = TL.mergeTracked(t, it, res, Date.now()); cnt[res.status] = (cnt[res.status] || 0) + 1; } });
        return { [TL_TRACKED]: t };
      });
    } catch (e) { if (e.stop || e.code === 'cancelled') throw e; diag('tl.track.error', { group: keys[i], error: String(e.message || e) }); }
    await tlProgress(runId, function (p) { p.done = i + 1; });
    if (i < keys.length - 1) await sleep(C.randInt(2500, 6000));
  }
  return 'Đã kiểm tra ' + keys.length + ' nhóm: ' + cnt.live + ' còn hiển thị, ' + cnt.pending + ' chờ duyệt, ' + cnt.removed + ' đã bị gỡ' + (cnt.unknown ? ', ' + cnt.unknown + ' chưa rõ' : '');
}
const tlTrack = tlLoad('tl_track', tlTrackRun);
/** Gọi khi chiến dịch đăng bài kết thúc: hẹn kiểm tra ~6 giờ và ~24 giờ sau. */
async function tlScheduleTrack(s) {
  if (!s || !s.runId || !(s.items || []).some(function (i) { return i.status === 'success' || i.status === 'pending_approval'; })) return;
  const base = s.endedAt || Date.now();
  for (const h of [6, 24]) {
    try { await chrome.alarms.create(TL_TRACK_ALARM + s.runId + ':' + h, { when: base + h * 3600e3 + C.randInt(0, 20) * 60000 }); } catch (e) { /* */ }
  }
  diag('tl.track.scheduled', { runId: s.runId });
}
chrome.alarms.onAlarm.addListener(async function (alarm) {
  if (!alarm || String(alarm.name).indexOf(TL_TRACK_ALARM) !== 0) return;
  const postRunId = String(alarm.name).slice(TL_TRACK_ALARM.length).split(':')[0];
  try {
    if (await ffBlocked()) return;
    await tlTrack({ postRunId: postRunId, maxGroups: 30 });
  } catch (e) {
    // đang có lượt khác -> thử lại sau 30 phút
    // tối đa 6 lần thử lại (~3 giờ) – không để chuỗi báo thức kéo dài mãi khi luôn có lượt khác chạy
    const tries = (/r*$/.exec(String(alarm.name)) || [''])[0].length;
    diag('tl.track.deferred', { runId: postRunId, tries: tries, error: String(e && e.message || e) });
    if (tries < 6) { try { await chrome.alarms.create(alarm.name + 'r', { when: Date.now() + 30 * 60000 }); } catch (x) { /* */ } }
  }
});

// ---------------------------------------------------------------- gom người bình luận
const tlLeads = tlLoad('tl_leads', async function (runId, opts) {
  const v = await tlGet([TL_TRACKED, HISTORY_KEY]);
  const tracked = v[TL_TRACKED] || {};
  const names = {};
  (v[HISTORY_KEY] || []).forEach(function (r) { (r.items || []).forEach(function (it) { if (it.note) names[String(it.id).toLowerCase()] = it.note; }); });
  const posts = [];
  Object.keys(tracked).forEach(function (k) { (tracked[k].posts || []).forEach(function (p) { if (p.feedbackId && p.status === 'live') posts.push(Object.assign({ key: k }, p)); }); });
  posts.sort(function (a, b) { return b.postedAt - a.postedAt; });
  const list = posts.slice(0, opts.maxPosts || 30);
  if (!list.length) return 'Chưa có bài nào để gom bình luận – hãy bấm “Kiểm tra bài đã đăng” trước (cần bài còn hiển thị)';
  await tlProgress(runId, function (p) { p.total = list.length; p.done = 0; });
  await ffTab(true);
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    if (!(await tlAlive(runId))) return null;
    const p = list[i]; const got = [];
    try {
      let cursor = null; let pages = 0;
      do {
        const r = await ffCall('leadComments', { feedbackId: p.feedbackId, cursor: cursor }, 1);
        (r.data.comments || []).forEach(function (c) { got.push(Object.assign({}, c, { group: p.groupId, groupName: names[p.key] || p.groupId, postUrl: p.postUrl || '' })); });
        cursor = r.data.hasNext ? r.data.cursor : null; pages++;
        await sleep(ffRand(FFC.pacing.postPage));
      } while (cursor && pages < 10);
    } catch (e) { if (e.stop || e.code === 'cancelled') throw e; diag('tl.leads.error', { error: String(e.message || e) }); }
    const self = (await ffData()).profile; const me = self && self.userId;
    total += got.length;
    await ffDataTx([TL_LEADS], function (vv) { return { [TL_LEADS]: TL.mergeLeads(vv[TL_LEADS] || {}, got.filter(function (c) { return c.uid !== me; }), Date.now()) }; });
    await tlProgress(runId, function (pp) { pp.done = i + 1; });
  }
  return 'Đã đọc ' + total + ' bình luận từ ' + list.length + ' bài';
});

// ---------------------------------------------------------------- hàng đợi thao tác
/** Danh sách nguồn (đã tải) cho từng loại thao tác -> { key: mục } */
async function taSource(name) {
  const v = await tlGet([TL_GROUPS, JOIN_LOG, TL_STATE, FR_STATUS, TL_SENT, TL_INCOMING, TL_PENDING]);
  const st = v[TL_STATE] || {};
  const out = {};
  if (name === 'groups') ((v[TL_GROUPS] || {}).items || []).forEach(function (g) { if (!g.leftAt) out[String(g.id)] = { key: String(g.id), id: g.id, name: g.name, url: 'https://www.facebook.com/groups/' + encodeURIComponent(g.id) + '/' }; });
  if (name === 'joins') TL.pendingJoins(v[JOIN_LOG] || [], st.joins, Date.now(), (v[TL_PENDING] || {}).items).forEach(function (j) { out[j.key] = { key: j.key, id: j.id, name: j.name, url: j.url }; });
  if (name === 'sent') TL.sentRequests(v[FR_STATUS] || {}, (v[TL_SENT] || {}).items, st.sent, Date.now()).forEach(function (p) { out[p.key] = { key: p.key, id: p.id, name: p.name, url: p.url }; });
  if (name === 'incoming') ((v[TL_INCOMING] || {}).items || []).forEach(function (p) { if (!(st.incoming && st.incoming[p.id])) out[String(p.id)] = { key: String(p.id), id: p.id, name: p.name, url: p.url }; });
  return out;
}
async function taPlan(kind, keys, dry) {
  const A = TA_ACTIONS[kind];
  if (!A) throw new Error('Thao tác lạ');
  const src = await taSource(A.source);
  const seen = {}; const chosen = []; let unknown = 0;
  (keys || []).forEach(function (k) { k = String(k); if (seen[k]) return; seen[k] = 1; if (src[k]) chosen.push(src[k]); else unknown++; });
  const eff = await ffEff(); const plog = await getPlog();
  const ci = P.capInfo(eff, plog, A.type, Date.now());
  const n = dry ? chosen.length : Math.min(chosen.length, ci.left);
  const g = eff.gaps[A.type] || [60, 180];
  return { A: A, eff: eff, plog: plog, ci: ci, chosen: chosen, unknown: unknown, n: n, ms: FFL.estimateMs({ gaps: { unfriend: g }, longChance: eff.longChance, breaksOn: eff.breaksOn, breakEvery: eff.breakEvery, breakLen: eff.breakLen }, n) };
}
async function taStart(opts) {
  opts = opts || {};
  const dry = !!opts.dryRun; const kind = opts.kind;
  await ffAssertFree();
  const blk = await ffBlocked();
  if (blk && !dry) throw new Error('Đang tạm nghỉ cho an toàn tới ' + C.formatTime(blk.until) + ' (' + blk.reason + '). Có thể chạy thử.');
  const pl = await taPlan(kind, opts.keys, dry);
  if (!pl.chosen.length) throw new Error('Chưa chọn mục nào (hoặc mục đã chọn không còn trong danh sách đã tải)');
  if (!dry && pl.ci.left <= 0) throw new Error(capText(pl.A.type, pl.eff, pl.ci) + '. Hãy để mai làm tiếp.');
  let chosen = pl.chosen.slice(0, pl.n);
  if (pl.eff.shuffle && !dry) chosen = P.shuffle(chosen);
  const now = Date.now();
  const gate = dry ? {} : P.gateStart({ type: pl.A.type, eff: pl.eff, log: pl.plog, now: now });
  const st = await ffBegin(kind, {
    dryRun: dry, phase: 'idle', current: -1, token: null, nextAt: null, waitTotal: 0, waitKind: null,
    items: chosen.map(function (x) { return { id: String(x.key), name: x.name || x.id, url: x.url, status: 'pending', error: '', time: null }; }),
    pace: P.initPace(pl.eff), pacing: { preset: pl.eff.preset, label: pl.eff.label }, caps: { day: pl.ci.cap, dayUsed: pl.ci.used }, estimateMs: pl.ms
  });
  const notes = [];
  if (!dry && pl.n < pl.chosen.length) notes.push('Lượt này ' + pl.n + '/' + pl.chosen.length + ' (hôm nay còn ' + pl.ci.left + ' lượt)');
  if (pl.unknown) notes.push(pl.unknown + ' mục không còn trong danh sách – bỏ qua');
  if (notes.length || gate.waitUntil) {
    await ffUpdate(function (x) {
      if (x.runId !== st.runId) return false;
      x.note = notes.join(' | ');
      if (gate.waitUntil) { x.phase = 'waiting'; x.nextAt = gate.waitUntil; x.waitTotal = gate.waitUntil - now; x.waitKind = gate.waitKind; x.waitReason = gate.reason; }
    });
  }
  await chrome.alarms.clear(ALARM_FF_NEXT);
  if (gate.waitUntil) await chrome.alarms.create(ALARM_FF_NEXT, { when: Math.max(gate.waitUntil, Date.now() + SHORT_DELAY_MS) });
  else taStep();
  return getFF();
}
let taStepping = false;
async function taStep() {
  if (taStepping) return;
  taStepping = true;
  let token = null;
  try {
    const r = await getFF();
    if (!r || !TA_ACTIONS[r.kind] || r.status !== 'running' || r.phase === 'working') return;
    if (r.phase === 'waiting' && r.nextAt && Date.now() < r.nextAt - 500) {
      const remain = r.nextAt - Date.now();
      await chrome.alarms.create(ALARM_FF_NEXT, { when: Math.max(r.nextAt, Date.now() + SHORT_DELAY_MS) });
      if (remain <= SHORT_DELAY_MS) setTimeout(taStep, remain);
      return;
    }
    await chrome.alarms.clear(ALARM_FF_NEXT);
    const A = TA_ACTIONS[r.kind];
    const idx = r.items.findIndex(function (i) { return i.status === 'pending'; });
    if (idx < 0) { await ffFinish('done'); return; }
    const eff = await ffEff(); const now = Date.now();
    if (!r.dryRun) {
      if (eff.hoursOn && !P.inWindow(now, eff.hours)) { await ufScheduleNext(P.nextWindowStart(now, eff.hours) - now, 'hours'); return; }
      const ci = P.capInfo(eff, await getPlog(), A.type, now);
      if (ci.left <= 0) { await ffFinish('stopped', 'Đã đạt giới hạn: ' + capText(A.type, eff, ci) + ' – phần còn lại để mai'); return; }
    }
    token = C.uid('taj_'); const tk = token;
    const r1 = await ffUpdate(function (st) { st.phase = 'working'; st.current = idx; st.token = tk; st.nextAt = null; st.items[idx].status = 'working'; st.items[idx].time = Date.now(); st.items[idx].error = ''; });
    await chrome.alarms.create(ALARM_FF_WATCHDOG, { when: Date.now() + 3 * 60000 });
    const item = r1.items[idx];
    // xác nhận lần cuối: mục vẫn còn trong danh sách nguồn
    if (!(await taSource(A.source))[item.id]) { await taHandle(tk, { ok: false, code: 'bad_input', error: 'Không còn trong danh sách' }); return; }
    const tabId = await ffNavigate(item.url);
    await ffInject(tabId);
    await sleep(eff.readPause ? C.randInt(2500, 6000) : C.randInt(800, 1600));
    const fresh = await getFF();
    if (!fresh || fresh.token !== tk || fresh.status === 'stopped') return;
    let resp;
    try { resp = await ffCall('flow', { flow: A.flow, dryRun: !!r1.dryRun }, 0); resp = Object.assign({ ok: true }, resp.data); }
    catch (e) { resp = { ok: false, code: e.code, error: e.message, stop: !!e.stop }; }
    await taHandle(tk, resp);
  } catch (e) {
    if (token) await taHandle(token, { ok: false, code: e.code || 'error', error: e.message || String(e), stop: !!e.stop });
    else console.error('[FBGP] taStep', e);
  } finally { taStepping = false; }
}
async function taHandle(token, resp) {
  const r0 = await getFF();
  if (!r0 || r0.token !== token) return;
  await chrome.alarms.clear(ALARM_FF_WATCHDOG);
  const A = TA_ACTIONS[r0.kind];
  const idx = r0.current; const item = r0.items[idx]; const dry = !!r0.dryRun; const now = Date.now();
  let status;
  if (resp.ok) status = dry ? 'would' : (resp.status === 'already' ? 'already' : 'done');
  else status = resp.code === 'skipped' || resp.code === 'bad_input' ? 'skipped' : (resp.code === 'no_button' ? 'no_button' : 'error');
  const error = resp.ok ? '' : (resp.error || 'Lỗi');
  const note = resp.ok ? (resp.note || (dry ? 'Chạy thử – không bấm' : A.short + ' xong')) : '';
  await ffDataTx([TL_LOG, TL_STATE, TL_GROUPS], function (v) {
    const upd = { [TL_LOG]: (v[TL_LOG] || []).concat([{ t: now, kind: r0.kind, id: item.id, name: item.name, url: item.url, status: status, dry: dry, runId: r0.runId, note: note || error }]).slice(-TL_LOG_MAX) };
    if (!dry && (status === 'done' || status === 'already')) {
      const st = Object.assign({}, v[TL_STATE] || {});
      st[A.state] = Object.assign({}, st[A.state] || {}, { [item.id]: { status: TA_DONE[r0.kind], t: now } });
      upd[TL_STATE] = st;
      if (r0.kind === 'leave_group') {
        const g = v[TL_GROUPS] || { items: [] };
        upd[TL_GROUPS] = Object.assign({}, g, { items: g.items.map(function (x) { return String(x.id) === item.id ? Object.assign({}, x, { leftAt: now }) : x; }) });
      }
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
  if (status === 'done') { try { await plogAction(A.type, true); } catch (e) { /* */ } }
  if (resp.stop) { await ffFinish('stopped', ffStopNote({ message: error, code: resp.code }), { code: resp.code, message: error }); return; }
  const r2 = await getFF();
  if (!r2 || r2.runId !== r.runId || r2.status !== 'running') return;
  const pending = r2.items.filter(function (i) { return i.status === 'pending'; }).length;
  if (!pending) { await ffFinish('done'); return; }
  const eff = await ffEff();
  const plan = dry ? { ms: C.randInt(1500, 3500), kind: 'gap', pace: r2.pace } :
    P.planNext({ type: A.type, eff: eff, pace: r2.pace || P.initPace(eff), now: Date.now(), counted: status === 'done', pending: pending, log: await getPlog() });
  await ufScheduleNext(plan.ms, plan.kind, plan.pace);
}

// ---------------------------------------------------------------- tiện ích dữ liệu
async function tlRemoveFromLists(keys) {
  let removed = 0;
  await ffDataTx(['groupLists'], function (v) { const r = TL.removeFromLists(v.groupLists || [], keys); removed = r.removed; return { groupLists: r.lists }; });
  diag('tl.lists.remove', { keys: (keys || []).length, removed: removed });
  return { removed: removed };
}
/** Gửi người đã chọn (Ứng viên) sang danh sách Kết bạn hàng loạt (tạo mới hoặc thêm vào), bỏ người đã là bạn / đã có. */
async function tlLeadsToFriends(uids, listId, newName) {
  const v = await tlGet([TL_LEADS, FR_LISTS, FF_DATA]);
  const leads = v[TL_LEADS] || {};
  const chosen = (uids || []).map(function (u) { return leads[String(u)]; }).filter(Boolean);
  if (!chosen.length) throw new Error('Chưa chọn ai');
  const friendIds = ((v[FF_DATA] || {}).friends || []).filter(function (f) { return !f.removedAt; }).map(function (f) { return f.id; });
  let out = null;
  await ffDataTx([FR_LISTS], function (vv) {
    const ls = (vv[FR_LISTS] || []).slice();
    let i = listId ? ls.findIndex(function (l) { return l.id === listId; }) : -1;
    if (i < 0) { ls.push({ id: C.uid('fl_'), name: String(newName || 'Ứng viên ' + C.localDate()).slice(0, 80), source: { type: 'leads' }, people: [], createdAt: Date.now(), loadedAt: Date.now() }); i = ls.length - 1; }
    const l = Object.assign({}, ls[i]);
    const r = TL.leadsToPeople(chosen, l.people || [], friendIds);
    l.people = (l.people || []).concat(r.people); l.loadedAt = Date.now();
    ls[i] = l; out = { listId: l.id, name: l.name, added: r.people.length, skipped: r.skipped };
    return { [FR_LISTS]: ls };
  });
  return out;
}

chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('TL_') !== 0) return;
  const reply = function (p) {
    Promise.resolve(p).then(function (x) { sendResponse({ ok: true, result: x }); },
      function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e), code: e && e.code || '' }); });
    return true;
  };
  switch (msg.type) {
    case 'TL_LOAD_GROUPS': return reply(tlLoadGroups(msg));
    case 'TL_REVIEW': return reply(tlReview({ ids: msg.ids || null }));
    case 'TL_TRACK': return reply(tlTrack({ postRunId: msg.postRunId || null }));
    case 'TL_LEADS': return reply(tlLeads({}));
    case 'TL_LOAD_SENT': return reply(tlLoadSent(msg));
    case 'TL_LOAD_INCOMING': return reply(tlLoadIncoming(msg));
    case 'TL_PLAN': return reply(taPlan(msg.kind, msg.keys, !!msg.dryRun).then(function (p) { return { n: p.n, total: p.chosen.length, unknown: p.unknown, ms: p.ms, dayLeft: p.ci.left, dayCap: p.ci.cap, label: p.eff.label, gaps: p.eff.gaps[p.A.type] }; }));
    case 'TL_START': return reply(taStart({ kind: msg.kind, keys: msg.keys, dryRun: !!msg.dryRun }));
    case 'TL_REMOVE_FROM_LISTS': return reply(tlRemoveFromLists(msg.keys));
    case 'TL_LEADS_TO_FRIENDS': return reply(tlLeadsToFriends(msg.uids, msg.listId, msg.name));
    default: return;
  }
});
