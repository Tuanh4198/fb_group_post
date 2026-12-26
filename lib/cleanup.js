/* Dọn dẹp dữ liệu (v1.8.4) – hàm thuần, không gọi chrome.*.
 * prune(data, now) nhận ảnh chụp chrome.storage.local, trả về { set, remove, changed } chỉ gồm các khoá cần ghi lại.
 * KHÔNG xoá dữ liệu người dùng cần: bài mẫu, danh sách nhóm/Sheet, trạng thái gửi lời mời theo người (chống gửi trùng),
 * chu kỳ đăng/lần đăng gần nhất, cài đặt. Chỉ cắt/xoay vòng nhật ký, bỏ trường tạm của lượt đã xong, xoá mục mồ côi. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const LIMITS = {
    historyMax: 300,          // lượt đăng bài giữ lại
    historyFullDays: 14,      // sau 14 ngày (như nhật ký chống trùng bài): nội dung bài trong lịch sử chỉ giữ đoạn đầu (đủ để theo dõi bài)
    snippet: 200,             // độ dài đoạn đầu giữ lại
    noteMax: 300,             // ghi chú / lỗi từng mục
    logDays: 365,             // nhật ký tham gia / kết bạn / lọc bạn bè / công cụ
    diagDays: 14,             // nhật ký chẩn đoán
    diagMax: 200,
    diagStr: 300,             // chuỗi dài trong dòng chẩn đoán cũ hơn 1 ngày
    trackedDays: 120,         // bài đã theo dõi
    resultDays: 90,           // kết quả tìm nhóm chưa tham gia, không thấy lại trong 90 ngày
    resultMax: 3000,          // tối đa mỗi cụm
    dailyDays: 30,            // bài theo ngày
    blockStaleDays: 7,        // bản ghi "tạm nghỉ vì bị chặn" đã hết hạn lâu
    imageGraceMs: DAY         // ảnh mồ côi phải "mồ côi" ít nhất 1 ngày mới xoá
  };
  const LOGS = { joinLog: 2000, friendLog: 5000, ffLog: 3000, tlLog: 3000 };
  const RUN_KEYS = ['runState', 'finderState', 'friendState', 'ffRun'];
  const HEAVY_ITEM_FIELDS = ['html', 'raw', 'debug', 'textHead', 'skeleton'];
  const LEGACY_KEYS = ['aiApiKey'];

  function cut(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function cutFields(o, fields, n) {
    let ch = false;
    fields.forEach(function (f) { if (typeof o[f] === 'string' && o[f].length > n) { o[f] = cut(o[f], n); ch = true; } });
    return ch;
  }
  function ended(r) { return !!r && (r.status === 'done' || r.status === 'stopped'); }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  /** Lượt đã xong: bỏ trường chỉ cần khi đang chạy (bài AI tạo sẵn, biến thể), cắt ghi chú dài. Trả về true nếu có đổi. */
  function slimRun(r) {
    if (!ended(r)) return false;
    let ch = false;
    if (r.config && Array.isArray(r.config.variants) && r.config.variants.length) { r.config.variants = []; ch = true; }
    (r.items || []).forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      if ('preText' in it || 'preNote' in it) {
        // giữ nhãn nguồn như bảng đang hiện (srcHtml) rồi bỏ bài tạo sẵn
        if (!it.source && it.preSource) it.source = it.preText ? it.preSource : 'Bài gốc (spintax)';
        delete it.preText; delete it.preNote; delete it.preSource; ch = true;
      }
      HEAVY_ITEM_FIELDS.forEach(function (f) { if (f in it) { delete it[f]; ch = true; } });
      if (cutFields(it, ['error', 'note', 'sourceNote'], LIMITS.noteMax)) ch = true;
    });
    return ch;
  }
  /** Đang chạy: bỏ bài AI tạo sẵn của các nhóm đã xử lý xong (bài đã đăng nằm ở it.text) -> mỗi lần ghi trạng thái nhẹ hơn. */
  function slimProcessed(r) {
    let ch = false;
    (r && r.items || []).forEach(function (it) {
      if (it && it.status !== 'pending' && it.status !== 'posting' && 'preText' in it) {
        if (!it.source && it.preSource) it.source = it.preText ? it.preSource : 'Bài gốc (spintax)';
        delete it.preText; delete it.preNote; delete it.preSource; ch = true;
      }
    });
    return ch;
  }
  function pruneHistory(hist, now) {
    if (!Array.isArray(hist)) return { v: hist, ch: false };
    let ch = hist.length > LIMITS.historyMax;
    const out = hist.slice(0, LIMITS.historyMax);
    const old = now - LIMITS.historyFullDays * DAY;
    out.forEach(function (h) {
      if (!h) return;
      const isOld = (h.endedAt || h.startedAt || now) < old;
      (h.items || []).forEach(function (it) {
        if (!it) return;
        if (isOld && typeof it.text === 'string' && it.text.length > LIMITS.snippet) { it.text = cut(it.text, LIMITS.snippet); ch = true; }
        if (cutFields(it, ['error', 'sourceNote', 'note'], LIMITS.noteMax)) ch = true;
      });
    });
    return { v: out, ch: ch };
  }
  function pruneLog(arr, now, max) {
    if (!Array.isArray(arr)) return { v: arr, ch: false };
    const lim = now - LIMITS.logDays * DAY;
    let out = arr.filter(function (e) { return e && !(e.t && e.t < lim); });
    if (out.length > max) out = out.slice(-max);
    let ch = out.length !== arr.length;
    out.forEach(function (e) { if (cutFields(e, ['note', 'error'], LIMITS.noteMax)) ch = true; });
    return { v: out, ch: ch };
  }
  function pruneDiag(arr, now) {
    if (!Array.isArray(arr)) return { v: arr, ch: false };
    const lim = now - LIMITS.diagDays * DAY;
    let out = arr.filter(function (e) { return e && e.t >= lim; });
    if (out.length > LIMITS.diagMax) out = out.slice(-LIMITS.diagMax);
    let ch = out.length !== arr.length;
    out.forEach(function (e) {
      if (now - e.t < DAY) return;          // dòng mới: giữ đủ để báo lỗi
      Object.keys(e).forEach(function (k) {
        const v = e[k];
        if (typeof v === 'string' && v.length > LIMITS.diagStr) { e[k] = cut(v, LIMITS.diagStr); ch = true; }
        else if (v && typeof v === 'object') {
          const s = JSON.stringify(v);
          if (s.length > LIMITS.diagStr * 4) { e[k] = cut(s, LIMITS.diagStr); ch = true; }
        }
      });
    });
    return { v: out, ch: ch };
  }
  function pruneTracked(t, now) {
    if (!t || typeof t !== 'object') return { v: t, ch: false };
    const lim = now - LIMITS.trackedDays * DAY;
    let ch = false; const out = {};
    Object.keys(t).forEach(function (k) {
      const g = t[k] || {};
      const posts = (g.posts || []).filter(function (p) { return p && !(p.postedAt && p.postedAt < lim); });
      if (posts.length !== (g.posts || []).length) ch = true;
      if (posts.length) out[k] = Object.assign({}, g, { posts: posts }); else ch = true;
    });
    return { v: out, ch: ch };
  }
  /** Nhóm đã tham gia / chờ duyệt / có kết quả tham gia: luôn giữ. */
  function keepResult(x) { return !!x && (!!x.joinStatus || (x.state && x.state !== 'none')); }
  function touched(x) { return Math.max(x.seenAt || 0, x.reviewedAt || 0, x.joinAt || 0); }
  function pruneResults(res, clusters, now) {
    if (!res || typeof res !== 'object') return { v: res, ch: false };
    const ids = {}; (Array.isArray(clusters) ? clusters : []).forEach(function (c) { if (c && c.id) ids[c.id] = 1; });
    const lim = now - LIMITS.resultDays * DAY;
    let ch = false; const out = {};
    Object.keys(res).forEach(function (k) {
      if (Array.isArray(clusters) && !ids[k]) { ch = true; return; }     // cụm đã xoá
      const b = res[k];
      if (!b || !Array.isArray(b.items)) { out[k] = b; return; }
      let items = b.items.filter(function (x) { return keepResult(x) || !touched(x) || touched(x) >= lim; });
      if (items.length > LIMITS.resultMax) {
        const drop = items.filter(function (x) { return !keepResult(x); }).sort(function (a, c) { return touched(a) - touched(c); })
          .slice(0, items.length - LIMITS.resultMax);
        const gone = new Set(drop);
        items = items.filter(function (x) { return !gone.has(x); });
      }
      if (items.length !== b.items.length) { ch = true; out[k] = Object.assign({}, b, { items: items }); } else out[k] = b;
    });
    return { v: out, ch: ch };
  }
  function pruneFriendStatus(map) {
    if (!map || typeof map !== 'object') return { v: map, ch: false };
    let ch = false;
    Object.keys(map).forEach(function (k) { if (map[k] && cutFields(map[k], ['note', 'error'], 200)) ch = true; });
    return { v: map, ch: ch };
  }

  /**
   * data: ảnh chụp storage (đã clone hoặc sẽ bị sửa tại chỗ). deps: { C, AI } (lib/common.js, lib/ai.js).
   * Trả về { set: {khoá: giá trị mới}, remove: [khoá], removedImageIds: [ảnh của bài theo ngày đã xoá] }.
   */
  function prune(data, now, deps) {
    data = data || {}; now = now || Date.now(); deps = deps || {};
    const set = {}; const remove = []; let removedImageIds = [];
    const put = function (k, r) { if (r.ch) set[k] = r.v; };

    RUN_KEYS.forEach(function (k) { const r = data[k]; if (r && slimRun(r)) set[k] = r; });
    put('history', pruneHistory(data.history, now));
    Object.keys(LOGS).forEach(function (k) { put(k, pruneLog(data[k], now, LOGS[k])); });
    put('diagLog', pruneDiag(data.diagLog, now));
    put('tlTracked', pruneTracked(data.tlTracked, now));
    put('finderResults', pruneResults(data.finderResults, data.finderClusters, now));
    put('friendStatus', pruneFriendStatus(data.friendStatus));
    if (Array.isArray(data.friendRuns) && data.friendRuns.length > 100) set.friendRuns = data.friendRuns.slice(0, 100);
    if (Array.isArray(data.ffHistory) && data.ffHistory.length > 200) set.ffHistory = data.ffHistory.slice(0, 200);
    if (deps.AI && data.groupPostLog && typeof data.groupPostLog === 'object') {
      const pl = deps.AI.prunePostLog(data.groupPostLog, now);
      if (JSON.stringify(pl) !== JSON.stringify(data.groupPostLog)) set.groupPostLog = pl;
    }
    if (deps.C && data.dailyPosts && typeof data.dailyPosts === 'object') {
      const dp = deps.C.pruneDailyPosts(data.dailyPosts, deps.C.localDate(now), LIMITS.dailyDays);
      if (dp.removedDates.length) { set.dailyPosts = dp.posts; removedImageIds = dp.removedImageIds; }
    }
    if (data.ffBlock && data.ffBlock.until && data.ffBlock.until < now - LIMITS.blockStaleDays * DAY) remove.push('ffBlock');
    ['ownedWindows', 'ownedGroups'].forEach(function (k) {
      const a = data[k];
      if (!Array.isArray(a)) return;
      const seen = {}; const out = a.filter(function (x) { const id = x && typeof x === 'object' ? x.id : x; if (id == null || seen[id]) return false; seen[id] = 1; return true; });
      if (out.length !== a.length) set[k] = out;
    });
    LEGACY_KEYS.forEach(function (k) { if (k in data) remove.push(k); });
    return { set: set, remove: remove, removedImageIds: removedImageIds, changed: Object.keys(set).length + remove.length };
  }

  /** Ảnh được dùng: bài mẫu, bài theo ngày, lượt đăng đang chạy/tạm dừng. */
  function imageRefs(data) {
    const ids = {};
    const add = function (a) { (a || []).forEach(function (id) { if (id) ids[id] = 1; }); };
    (data.templates || []).forEach(function (t) { add(t && t.imageIds); });
    Object.keys(data.dailyPosts || {}).forEach(function (d) { add(data.dailyPosts[d] && data.dailyPosts[d].imageIds); });
    const s = data.runState;
    if (s && (s.status === 'running' || s.status === 'paused') && s.config) add(s.config.imageIds);
    return ids;
  }
  /**
   * Chọn ảnh mồ côi để xoá. records: [{ id, createdAt? }] (không cần dataUrl). seen: { id: lần đầu thấy mồ côi }.
   * Xoá khi: không ai dùng VÀ (tạo hơn 1 ngày trước HOẶC đã mồ côi từ 1 ngày trước). Trả về { del, seen }.
   */
  function imageGc(records, refs, seen, now) {
    now = now || Date.now(); seen = seen || {};
    const del = []; const next = {};
    (records || []).forEach(function (r) {
      const id = r && (r.id || r);
      if (!id || refs[id]) return;
      const created = r && r.createdAt;
      const first = seen[id] || now;
      if ((created && now - created >= LIMITS.imageGraceMs) || now - first >= LIMITS.imageGraceMs) del.push(id);
      else next[id] = first;
    });
    return { del: del, seen: next };
  }
  function bytesOf(v) { try { return v === undefined ? 0 : JSON.stringify(v).length; } catch (e) { return 0; } }

  const api = { LIMITS: LIMITS, prune: prune, slimRun: slimRun, slimProcessed: slimProcessed, pruneHistory: pruneHistory, pruneLog: pruneLog,
    pruneDiag: pruneDiag, imageRefs: imageRefs, imageGc: imageGc, bytesOf: bytesOf, clone: clone };
  root.FBGPCleanup = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
