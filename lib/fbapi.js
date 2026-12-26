/* Lớp gọi & đọc API GraphQL nội bộ của Facebook cho "Lọc bạn bè" (hàm thuần – chạy được trong content script và Node test).
 *  - extractBootstrap(html): userId, fb_dtsg, id bộ sưu tập "Tất cả bạn bè", tên, ảnh đại diện từ HTML trang /me/friends.
 *  - buildForm(query, vars, boot): thân POST application/x-www-form-urlencoded.
 *  - parseText(text): phản hồi có thể nhiều dòng JSON / có tiền tố "for (;;);" -> mảng đối tượng.
 *  - classify(text, status, url): login | checkpoint | blocked | api_changed | null.
 *  - parseFriends / parseTimeline / parseReactors / parseComments / parseMessages / parseUnfriend: đọc theo đường dẫn trong
 *    lib/fbapi-config.js; không thấy thì tự tìm khoá trong toàn bộ JSON ("search") và báo trường nào đọc được. */
(function (root) {
  'use strict';
  const CFG = root.FBGPFbApiConfig || (typeof require === 'function' ? require('./fbapi-config.js') : null);

  class ApiError extends Error {
    constructor(code, msg, extra) { super(msg); this.code = code; this.stop = code === 'login' || code === 'checkpoint' || code === 'blocked' || code === 'api_changed'; Object.assign(this, extra || {}); }
  }
  const MSG = {
    login: 'Facebook yêu cầu đăng nhập lại – hãy mở facebook.com, đăng nhập rồi thử lại',
    checkpoint: 'Facebook yêu cầu xác minh tài khoản (checkpoint) – hãy xác minh trên facebook.com rồi thử lại',
    blocked: 'Facebook đang tạm chặn / giới hạn tính năng này – hãy nghỉ ít nhất 24 giờ rồi thử lại',
    api_changed: 'Facebook đã đổi API – cần cập nhật doc_id / đường dẫn trong lib/fbapi-config.js'
  };
  function apiChangedMsg(q, detail) {
    return 'Facebook đã đổi API – cần cập nhật doc_id “' + (q && q.friendlyName || '?') + '” (' + (q && q.docId || '?') + ') trong lib/fbapi-config.js' + (detail ? ' – ' + detail : '');
  }

  // ------------------------------------------------------------ tiện ích JSON
  function get(o, path) {
    if (!path) return o;
    const parts = String(path).split('.');
    let x = o;
    for (let i = 0; i < parts.length; i++) {
      if (x == null) return undefined;
      x = x[parts[i]];
    }
    return x;
  }
  /** Tìm (theo chiều rộng) giá trị đầu tiên của khoá key thoả pred trong toàn bộ cây. */
  function findKey(o, key, pred, maxNodes) {
    const q = [o]; let n = 0; maxNodes = maxNodes || 200000;
    while (q.length && n++ < maxNodes) {
      const x = q.shift();
      if (!x || typeof x !== 'object') continue;
      if (!Array.isArray(x) && Object.prototype.hasOwnProperty.call(x, key) && (!pred || pred(x[key], x))) return x[key];
      const ks = Array.isArray(x) ? x : Object.keys(x).map(function (k) { return x[k]; });
      for (let i = 0; i < ks.length; i++) if (ks[i] && typeof ks[i] === 'object') q.push(ks[i]);
    }
    return undefined;
  }
  function isConn(v) { return v && typeof v === 'object' && Array.isArray(v.edges); }
  /** Danh sách phân trang: đường dẫn chính xác, hoặc tìm khoá cuối của đường dẫn, hoặc bất kỳ { edges, page_info }. */
  function connection(objs, path) {
    for (const o of objs) { const v = get(o, path); if (isConn(v)) return { conn: v, how: 'exact' }; }
    const last = String(path || '').split('.').pop();
    for (const o of objs) { const v = findKey(o, last, isConn); if (v) return { conn: v, how: 'search' }; }
    for (const o of objs) { const v = findKey(o, 'edges', function (e, parent) { return Array.isArray(e) && e.length && parent.page_info; }); if (v) return { conn: { edges: v, page_info: findKey(o, 'page_info') }, how: 'search' }; }
    return null;
  }
  function pageInfo(conn, objs) {
    let pi = conn && conn.page_info;
    if (!pi) for (const o of objs || []) { pi = findKey(o, 'page_info', function (v) { return v && typeof v === 'object' && 'has_next_page' in v; }); if (pi) break; }
    pi = pi || {};
    return { cursor: pi.has_next_page && pi.end_cursor ? String(pi.end_cursor) : null, hasNext: !!(pi.has_next_page && pi.end_cursor) };
  }
  function unescapeJson(s) {
    if (s == null) return s;
    try { return JSON.parse('"' + s + '"'); } catch (e) { return s.replace(/\\\//g, '/'); }
  }
  function firstMatch(text, res) {
    for (const re of res || []) { const m = re.exec(text); if (m && m[1]) return m[1]; }
    return null;
  }

  // ------------------------------------------------------------ khởi động
  function extractBootstrap(html, cfg) {
    cfg = cfg || CFG;
    const b = cfg.bootstrap;
    const t = String(html || '');
    const out = {
      userId: firstMatch(t, b.userId),
      dtsg: firstMatch(t, b.dtsg),
      collectionId: firstMatch(t, b.collectionId),
      name: firstMatch(t, b.name),
      avatar: firstMatch(t, b.avatar),
      friendCount: Number(firstMatch(t, b.friendCount)) || null
    };
    if (out.userId === '0') out.userId = null;
    if (out.name) out.name = unescapeJson(out.name);
    if (out.avatar) out.avatar = unescapeJson(out.avatar);
    if (out.collectionId) out.collectionId = unescapeJson(out.collectionId);
    out.missing = ['userId', 'dtsg', 'collectionId'].filter(function (k) { return !out[k]; });
    return out;
  }

  // ------------------------------------------------------------ dựng yêu cầu
  function fill(tpl, vals) {
    if (typeof tpl === 'string') {
      const m = /^\{\{(\w+)\}\}$/.exec(tpl);
      if (m) { const v = vals[m[1]]; return v == null || v === '' ? null : v; }
      return tpl;
    }
    if (Array.isArray(tpl)) return tpl.map(function (x) { return fill(x, vals); });
    if (tpl && typeof tpl === 'object') { const o = {}; Object.keys(tpl).forEach(function (k) { o[k] = fill(tpl[k], vals); }); return o; }
    return tpl;
  }
  function encode(obj) {
    return Object.keys(obj).filter(function (k) { return obj[k] != null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(String(obj[k])); }).join('&');
  }
  /** -> { url, body, headers } cho truy vấn GraphQL (Relay). */
  function buildRequest(q, vals, boot, cfg) {
    cfg = cfg || CFG;
    const variables = fill(q.variables, Object.assign({ userId: boot.userId, collectionId: boot.collectionId }, vals || {}));
    return {
      url: cfg.origin + cfg.graphqlPath,
      body: encode({ av: boot.userId, __user: boot.userId, __a: 1, fb_dtsg: boot.dtsg, fb_api_caller_class: 'RelayModern',
        fb_api_req_friendly_name: q.friendlyName, variables: JSON.stringify(variables), server_timestamps: 'true', doc_id: q.docId }),
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-fb-friendly-name': q.friendlyName },
      variables: variables
    };
  }
  function buildLegacy(qtext, boot, cfg) {
    cfg = cfg || CFG;
    return { url: cfg.origin + cfg.graphqlPath, body: encode({ fb_dtsg: boot.dtsg, __user: boot.userId, q: qtext }), headers: { 'content-type': 'application/x-www-form-urlencoded' } };
  }
  /** Ghép cấu hình ghi đè (chrome.storage.local["fbApiOverride"]) vào cấu hình gốc. */
  function withOverride(base, ov) {
    if (!ov || typeof ov !== 'object') return base;
    const out = JSON.parse(JSON.stringify(base, function (k, v) { return v instanceof RegExp ? { __re: v.source, f: v.flags } : v; }), function (k, v) { return v && v.__re ? new RegExp(v.__re, v.f) : v; });
    Object.keys(ov.queries || {}).forEach(function (k) { if (out.queries[k]) Object.assign(out.queries[k], ov.queries[k]); });
    if (ov.messages) Object.assign(out.messages, ov.messages);
    return out;
  }

  // ------------------------------------------------------------ đọc phản hồi
  function parseText(text) {
    let t = String(text == null ? '' : text).trim();
    if (t.indexOf('for (;;);') === 0) t = t.slice(9);
    const out = [];
    try { out.push(JSON.parse(t)); return out; } catch (e) { /* nhiều dòng */ }
    t.split('\n').forEach(function (line) { line = line.trim(); if (!line) return; try { out.push(JSON.parse(line)); } catch (e) { /* bỏ dòng hỏng */ } });
    return out;
  }
  function hasAny(s, list) { return (list || []).some(function (k) { return s.indexOf(k) >= 0; }); }
  /** Phân loại lỗi -> { code, message, detail } hoặc null. */
  function classify(text, status, url, cfg) {
    cfg = cfg || CFG;
    const E = cfg.errors;
    const u = String(url || '').toLowerCase();
    if (/\/login(\.php|\/)|\/login\?/.test(u)) return { code: 'login', message: MSG.login };
    if (/\/checkpoint\//.test(u)) return { code: 'checkpoint', message: MSG.checkpoint };
    const objs = parseText(text);
    let errText = '';
    if (!objs.length) {
      errText = String(text || '').slice(0, 20000).toLowerCase();
      if (status === 401 || status === 403) return { code: 'login', message: MSG.login };
      if (hasAny(errText, E.checkpoint)) return { code: 'checkpoint', message: MSG.checkpoint };
      if (hasAny(errText, E.login)) return { code: 'login', message: MSG.login };
      if (hasAny(errText, E.blocked)) return { code: 'blocked', message: MSG.blocked };
      if (status && status >= 500) return { code: 'http', message: 'Facebook trả lỗi máy chủ ' + status };
      return { code: 'bad_response', message: 'Phản hồi của Facebook không phải JSON (HTTP ' + (status || '?') + ')' };
    }
    const errs = [];
    objs.forEach(function (o) {
      if (Array.isArray(o.errors) && o.errors.length) errs.push(o.errors);
      if (o.error != null) errs.push({ error: o.error, summary: o.errorSummary, description: o.errorDescription });
    });
    if (!errs.length) return status && status >= 400 ? { code: status === 401 || status === 403 ? 'login' : 'http', message: status === 401 || status === 403 ? MSG.login : 'Facebook trả lỗi HTTP ' + status } : null;
    errText = JSON.stringify(errs).toLowerCase();
    const detail = (function () {
      const e = errs[0];
      const m = Array.isArray(e) ? (e[0] && (e[0].message || e[0].summary || e[0].description)) : ([e.summary, e.description].filter(Boolean).join(': ') || e.error);
      return String(m || '').slice(0, 200);
    })();
    // có dữ liệu kèm lỗi phụ (thường gặp với Relay) -> không coi là lỗi
    const hasData = objs.some(function (o) { return o.data && typeof o.data === 'object' && Object.keys(o.data).some(function (k) { return o.data[k] != null; }); });
    if (hasAny(errText, E.checkpoint)) return { code: 'checkpoint', message: MSG.checkpoint, detail: detail };
    if (hasAny(errText, E.login)) return { code: 'login', message: MSG.login, detail: detail };
    if (hasAny(errText, E.blocked)) return { code: 'blocked', message: MSG.blocked + (detail ? ' (Facebook: “' + detail + '”)' : ''), detail: detail };
    if (hasAny(errText, E.apiChanged)) return { code: 'api_changed', message: MSG.api_changed, detail: detail };
    if (hasData) return null;
    return { code: 'fb_error', message: 'Facebook báo lỗi: ' + (detail || 'không rõ'), detail: detail };
  }

  function strOrNull(v) { return v == null || v === '' ? null : String(v); }
  /** Bạn bè -> { friends: [{ id, name, url, image, gender, hasSubtitle, mutual }], cursor, hasNext, fields } */
  function parseFriends(objs, cfg) {
    cfg = cfg || CFG;
    const q = cfg.queries.friends; const P = q.paths;
    const c = connection(objs, P.list);
    if (!c) throw new ApiError('api_changed', apiChangedMsg(q, 'không thấy danh sách bạn bè trong phản hồi'));
    const fields = { list: c.how, id: 0, name: 0, url: 0, image: 0, gender: 0, mutual: 0, searched: 0 };
    const friends = [];
    c.conn.edges.forEach(function (e) {
      let id = strOrNull(get(e, P.edgeId)); let name = get(e, P.edgeName); let url = get(e, P.edgeUrl); let image = get(e, P.edgeImage);
      let gender = get(e, P.edgeGender); const sub = get(e, P.edgeSubtitle); let mutual = get(e, P.edgeMutual);
      let searched = false;
      if (!id) { const nn = findKey(e, 'node', function (v) { return v && v.id; }); id = strOrNull(nn && nn.id) || strOrNull(findKey(e, 'id', function (v) { return /^\d{5,}$/.test(String(v)); })); searched = true; }
      if (name == null) { const t = findKey(e, 'title', function (v) { return v && typeof v.text === 'string'; }); name = t ? t.text : findKey(e, 'name', function (v) { return typeof v === 'string'; }); searched = true; }
      if (image == null) { const im = findKey(e, 'image_v2') || findKey(e, 'image', function (v) { return v && v.uri; }) || findKey(e, 'profile_picture', function (v) { return v && v.uri; }); image = im && im.uri; }
      if (gender == null) gender = findKey(e, 'gender', function (v) { return typeof v === 'string'; });
      if (url === undefined) { const u = findKey(e, 'url', function (v) { return typeof v === 'string' && /facebook\.com/.test(v); }); url = u == null ? null : u; }
      if (mutual == null && sub) { const ar = findKey(sub, 'aggregated_ranges', Array.isArray); mutual = ar && ar[0] && ar[0].count; if (mutual == null) { const m = /(\d[\d.,]*)/.exec(String(sub.text || '')); mutual = m ? Number(m[1].replace(/[.,]/g, '')) : null; } }
      if (!id) return;
      // tài khoản bị khoá / vô hiệu hoá: id = base64("restrictedUserNode<uid>"), url null, không có dòng phụ
      const rid = restrictedUid(id);
      if (rid) id = rid;
      if (id) fields.id++; if (name) fields.name++; if (url) fields.url++; if (image) fields.image++; if (gender) fields.gender++; if (mutual != null) fields.mutual++; if (searched) fields.searched++;
      const g = String(gender || '').toUpperCase();
      const fr = { id: id, name: String(name || ''), url: url || null, image: image || '', gender: ['MALE', 'FEMALE', 'NEUTER'].indexOf(g) >= 0 ? g : (g ? 'UNKNOWN' : null),
        hasSubtitle: sub != null, mutual: sub ? (Number(mutual) || 0) : null };
      if (rid) { fr.restricted = true; fr.url = null; }
      friends.push(fr);
    });
    const pi = pageInfo(c.conn, objs);
    return { friends: friends, cursor: pi.cursor, hasNext: pi.hasNext, fields: fields };
  }

  /** "cmVzdHJpY3RlZFVzZXJOb2RlMTAwMDEyMzQ1Njc4OTAx" -> "100012345678901"; id thường -> null. */
  function restrictedUid(id) {
    id = String(id || '');
    if (!id || /^\d+$/.test(id) || !/^[A-Za-z0-9+/=_-]{16,}$/.test(id)) return null;
    const m = /^restrictedUserNode\D*(\d{5,})/.exec(b64(id.replace(/-/g, '+').replace(/_/g, '/')));
    return m ? m[1] : null;
  }
  function b64(s) {
    try { if (typeof atob === 'function') return atob(s); } catch (e) { return ''; }
    try { return Buffer.from(s, 'base64').toString('binary'); } catch (e) { return ''; }
  }
  /** id phản hồi của BÀI VIẾT (không phải bình luận): base64 "feedback:<số>" không chứa "_". */
  function isPostFeedbackId(id) {
    if (!id || /^\d+$/.test(id)) return false;
    const d = b64(id);
    return /^feedback:\d+$/.test(d);
  }
  /** Dòng thời gian -> { posts: [{ id, time }], cursor, hasNext, fields } (id = feedback id dùng cho cảm xúc / bình luận). */
  function parseTimeline(text) {
    const objs = parseText(text);
    const seen = {}; const posts = [];
    const add = function (id, time) {
      if (!isPostFeedbackId(id)) return;
      if (seen[id]) { if (time && !seen[id].time) seen[id].time = time; return; }
      seen[id] = { id: id, time: time || null }; posts.push(seen[id]);
    };
    // duyệt cây: ghi nhớ creation_time gần nhất phía trên để gắn ngày đăng
    const walk = function (x, t, depth) {
      if (!x || typeof x !== 'object' || depth > 80) return;
      if (Array.isArray(x)) { x.forEach(function (y) { walk(y, t, depth + 1); }); return; }
      const ct = typeof x.creation_time === 'number' ? x.creation_time * 1000 : t;
      if (typeof x.feedback_id === 'string') add(x.feedback_id, ct);
      if (x.feedback && typeof x.feedback === 'object' && typeof x.feedback.id === 'string') add(x.feedback.id, ct);
      Object.keys(x).forEach(function (k) { const v = x[k]; if (v && typeof v === 'object') walk(v, ct, depth + 1); });
    };
    objs.forEach(function (o) { walk(o, null, 0); });
    let how = 'tree';
    if (!posts.length) {
      const re = /"feedback_id":"([^"]+)"/g; let m;
      while ((m = re.exec(String(text || '')))) add(m[1], null);
      how = 'regex';
    }
    let pi = { cursor: null, hasNext: false };
    for (const o of objs) {
      const p = findKey(o, 'page_info', function (v) { return v && typeof v === 'object' && 'has_next_page' in v; });
      if (p) pi = { cursor: p.has_next_page && p.end_cursor ? String(p.end_cursor) : null, hasNext: !!(p.has_next_page && p.end_cursor) };
    }
    if (!pi.cursor) {
      const all = String(text || '').match(/"page_info":(\{[^}]+\})/g);
      if (all && all.length) { try { const p = JSON.parse(all[all.length - 1].slice(12)); pi = { cursor: p.has_next_page && p.end_cursor ? p.end_cursor : null, hasNext: !!(p.has_next_page && p.end_cursor) }; } catch (e) { /* */ } }
    }
    const pageInfoSeen = /"page_info"/.test(String(text || ''));
    return { posts: posts, cursor: pi.cursor, hasNext: pi.hasNext, fields: { how: how, posts: posts.length, dated: posts.filter(function (p) { return p.time; }).length, pageInfo: pageInfoSeen } };
  }
  function parseActors(objs, q, what) {
    const P = q.paths;
    const c = connection(objs, P.list);
    if (!c) {
      // bài không có ai tương tác: node có nhưng không có danh sách
      if (objs.some(function (o) { return o.data && o.data.node === null; })) return { ids: [], cursor: null, hasNext: false, fields: { list: 'empty', ids: 0 } };
      throw new ApiError('api_changed', apiChangedMsg(q, 'không thấy danh sách ' + what));
    }
    const ids = [];
    c.conn.edges.forEach(function (e) {
      let id = strOrNull(get(e, P.edgeId));
      if (!id) { const u = findKey(e, 'user', function (v) { return v && v.id; }) || findKey(e, 'author', function (v) { return v && v.id; }); id = strOrNull(u && u.id); }
      if (!id) { const n = e && e.node; id = strOrNull(n && n.id && /^\d+$/.test(n.id) ? n.id : null); }
      if (id) ids.push(id);
    });
    const pi = pageInfo(c.conn, objs);
    return { ids: ids, cursor: pi.cursor, hasNext: pi.hasNext, fields: { list: c.how, ids: ids.length } };
  }
  function parseReactors(objs, cfg) { return parseActors(objs, (cfg || CFG).queries.reactors, 'người bày tỏ cảm xúc'); }
  function parseComments(objs, cfg) { return parseActors(objs, (cfg || CFG).queries.comments, 'bình luận'); }
  /** Hộp thư -> { counts: { friendId: số tin nhắn }, threads } (chỉ cuộc trò chuyện 1–1). */
  function parseMessages(objs, selfId, cfg) {
    cfg = cfg || CFG;
    let nodes = null;
    for (const o of objs) { const v = get(o, cfg.messages.paths.list); if (Array.isArray(v)) { nodes = v; break; } }
    let how = 'exact';
    if (!nodes) { for (const o of objs) { const mt = findKey(o, 'message_threads'); if (mt && Array.isArray(mt.nodes)) { nodes = mt.nodes; how = 'search'; break; } } }
    if (!nodes) throw new ApiError('api_changed', 'Facebook đã đổi API hộp thư – cần cập nhật truy vấn “messages” trong lib/fbapi-config.js');
    const counts = {}; let threads = 0;
    nodes.forEach(function (n) {
      if (!n || String(n.thread_type || '').toUpperCase() !== 'ONE_TO_ONE') return;
      const parts = (n.all_participants && n.all_participants.nodes) || [];
      const other = parts.map(function (p) { return p && p.messaging_actor; }).find(function (a) { return a && String(a.id) !== String(selfId); });
      if (!other) return;
      threads++;
      counts[String(other.id)] = (counts[String(other.id)] || 0) + (Number(n.messages_count) || 0);
    });
    return { counts: counts, threads: threads, fields: { list: how, threads: threads } };
  }
  /** Huỷ kết bạn -> { ok, status } (ok = Facebook nhận yêu cầu, không có lỗi). */
  function parseUnfriend(objs) {
    if (!objs.length) return { ok: false, error: 'Phản hồi rỗng' };
    const fs = findKey(objs, 'friendship_status', function (v) { return typeof v === 'string'; });
    const data = objs.some(function (o) { return o.data && typeof o.data === 'object'; });
    if (!data) return { ok: false, error: 'Facebook không xác nhận đã huỷ kết bạn' };
    if (fs && fs === 'ARE_FRIENDS') return { ok: false, error: 'Facebook vẫn báo hai người là bạn bè', status: fs };
    return { ok: true, status: fs || null };
  }

  const api = { CFG: CFG, MSG: MSG, ApiError: ApiError, apiChangedMsg: apiChangedMsg, get: get, findKey: findKey, connection: connection,
    extractBootstrap: extractBootstrap, fill: fill, encode: encode, buildRequest: buildRequest, buildLegacy: buildLegacy, withOverride: withOverride,
    parseText: parseText, classify: classify, parseFriends: parseFriends, restrictedUid: restrictedUid, parseTimeline: parseTimeline, isPostFeedbackId: isPostFeedbackId,
    parseReactors: parseReactors, parseComments: parseComments, parseMessages: parseMessages, parseUnfriend: parseUnfriend };
  root.FBGPFbApi = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
