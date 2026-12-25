/* v1.7.0 – hàm thuần cho các công cụ mới (service worker, content script, bảng điều khiển, Node test):
 *  Dọn nhóm (điểm sức khoẻ + lý do), theo dõi bài đã đăng, yêu cầu tham gia đang chờ, gom người bình luận (SĐT/email/ý định),
 *  lời mời kết bạn đã gửi / nhận được, bạn tương tác nhiều; đọc danh sách từ phản hồi GraphQL bất kỳ (edges/page_info). */
(function (root) {
  'use strict';
  const DAY = 864e5;
  const C = root.FBGPCommon || (typeof require === 'function' ? (function () { try { return require('./common.js'); } catch (e) { return null; } })() : null);
  const FD = root.FBGPFinder || (typeof require === 'function' ? (function () { try { return require('./finder.js'); } catch (e) { return null; } })() : null);

  function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase(); }
  function ageDays(t, now) { return t ? Math.max(0, Math.floor(((now == null ? Date.now() : now) - t) / DAY)) : null; }

  // ------------------------------------------------------------ đọc danh sách từ JSON bất kỳ
  /** Duyệt mọi mảng "edges" -> node có id; trả { items: [{id,name,url,image,text}], cursor, hasNext }. kind: 'group' | 'person'. */
  function extractNodes(objs, kind) {
    const items = []; const seen = {};
    let pi = null;
    const textOf = function (n) {
      const out = [];
      const walk = function (x, d) {
        if (!x || d > 6 || out.length > 30) return;
        if (typeof x === 'string') return;
        if (Array.isArray(x)) { x.forEach(function (y) { walk(y, d + 1); }); return; }
        if (typeof x === 'object') Object.keys(x).forEach(function (k) { const v = x[k]; if (k === 'text' && typeof v === 'string') out.push(v); else if (v && typeof v === 'object') walk(v, d + 1); });
      };
      walk(n, 0);
      return out.join(' · ');
    };
    const pick = function (n) {
      if (!n || typeof n !== 'object') return null;
      const inner = n.node && typeof n.node === 'object' && n.node.id ? n.node : (n.group && n.group.id ? n.group : (n.profile && n.profile.id ? n.profile : null));
      const base = inner || n;
      const id = base.id != null ? String(base.id) : null;
      if (!id) return null;
      const name = typeof base.name === 'string' ? base.name : (n.title && typeof n.title.text === 'string' ? n.title.text : (base.title && base.title.text) || '');
      const url = typeof base.url === 'string' ? base.url : (typeof n.url === 'string' ? n.url : (base.profile_url || ''));
      const imgO = base.profile_picture || base.profilePicture || n.image_v2 || n.image || base.cover_photo && base.cover_photo.photo && base.cover_photo.photo.image || null;
      const image = imgO && typeof imgO.uri === 'string' ? imgO.uri : '';
      const it = { id: id, name: String(name || ''), url: url || '', image: image, text: textOf(n).slice(0, 300), typename: base.__typename || n.__typename || '' };
      // nhóm đã tham gia (GroupsCometAllJoinedGroupsSectionPaginationQuery): lần cuối bạn vào nhóm (giây unix), trạng thái thành viên
      if (typeof base.viewer_last_visited_time === 'number' && base.viewer_last_visited_time > 0) it.lastVisitedAt = base.viewer_last_visited_time * 1000;
      if (typeof base.viewer_join_state === 'string') it.joinState = base.viewer_join_state;
      if (it.joinState === 'MEMBER' && !it.typename) it.typename = 'Group';
      return it;
    };
    const visit = function (x, d) {
      if (!x || typeof x !== 'object' || d > 60) return;
      if (Array.isArray(x)) { x.forEach(function (y) { visit(y, d + 1); }); return; }
      if (Array.isArray(x.edges)) {
        if (x.page_info && typeof x.page_info === 'object') pi = x.page_info;
        x.edges.forEach(function (e) {
          const it = pick(e && e.node);
          if (!it) return;
          const isGroup = /\/groups\//.test(it.url) || /^Group$/.test(it.typename);
          if (kind === 'group' && !isGroup) return;
          if (kind === 'person' && (isGroup || !/^\d{3,}$/.test(it.id) && !/facebook\.com/.test(it.url))) return;
          if (seen[it.id]) return;
          seen[it.id] = 1; items.push(it);
        });
      }
      Object.keys(x).forEach(function (k) { const v = x[k]; if (v && typeof v === 'object') visit(v, d + 1); });
    };
    (objs || []).forEach(function (o) { visit(o, 0); });
    return { items: items, cursor: pi && pi.has_next_page && pi.end_cursor ? String(pi.end_cursor) : null, hasNext: !!(pi && pi.has_next_page && pi.end_cursor) };
  }
  /** Biến của 1 yêu cầu chép được -> mẫu: mọi khoá tên *cursor* thành "{{cursor}}". */
  function cursorTemplate(vars) {
    const out = JSON.parse(JSON.stringify(vars || {}));
    let found = false;
    const walk = function (x) {
      if (!x || typeof x !== 'object') return;
      Object.keys(x).forEach(function (k) {
        if (/cursor$/i.test(k) && (x[k] == null || typeof x[k] === 'string')) { x[k] = '{{cursor}}'; found = true; }
        else if (x[k] && typeof x[k] === 'object' && !Array.isArray(x[k])) walk(x[k]);
      });
    };
    walk(out);
    return found ? out : null;
  }
  /** Chọn truy vấn phân trang trong các yêu cầu chép được: có biến cursor và phản hồi có danh sách đúng loại. */
  function pickPaginationQuery(caps, kind, parseText) {
    let best = null;
    (caps || []).forEach(function (c) {
      if (!c || !c.body) return;
      const p = new URLSearchParams(c.body);
      let vars = null; try { vars = JSON.parse(p.get('variables') || 'null'); } catch (e) { vars = null; }
      const tpl = cursorTemplate(vars);
      if (!tpl || !p.get('doc_id')) return;
      const n = c.response ? extractNodes(parseText(c.response), kind).items.length : 0;
      if (!n) return;
      if (!best || n > best.n) best = { n: n, friendlyName: p.get('fb_api_req_friendly_name'), docId: p.get('doc_id'), variablesTemplate: tpl };
    });
    return best;
  }

  // ------------------------------------------------------------ Dọn nhóm: sức khoẻ nhóm
  /** Kết quả bài đăng của bạn ở 1 nhóm: lịch sử đăng + theo dõi bài (đã gỡ). */
  function ownResults(history, tracked, key) {
    const h = FD ? FD.postHistoryFor(history, key) : { success: 0, pending: 0, error: 0 };
    const t = (tracked || {})[String(key || '').toLowerCase()] || {};
    const posts = t.posts || [];
    h.removed = posts.filter(function (p) { return p.status === 'removed'; }).length;
    h.live = posts.filter(function (p) { return p.status === 'live'; }).length;
    h.stillPending = posts.filter(function (p) { return p.status === 'pending'; }).length;
    h.reactions = posts.reduce(function (a, p) { return a + (Number(p.reactions) || 0); }, 0);
    h.comments = posts.reduce(function (a, p) { return a + (Number(p.comments) || 0); }, 0);
    return h;
  }
  /** Điểm 0–100 + nhãn + lý do (Nhóm chết, Spam, Không bao giờ duyệt bài của bạn…). g: { name, metrics, lastPostAt }, own: ownResults. */
  function groupHealth(g, own, now) {
    now = now == null ? Date.now() : now;
    const m = Object.assign({ name: g && g.name }, (g && g.metrics) || {});
    const base = FD ? FD.scoreGroup(m, { history: own || null }) : { score: 50, reasons: [] };
    let score = base.score;
    const tags = []; const reasons = (base.reasons || []).slice();
    const R = function (t, kind) { reasons.unshift({ t: t, kind: kind || 'bad' }); };
    const reviewed = !!(g && g.reviewedAt);
    if (m.unavailable) { tags.push('gone'); }
    const perMonth = m.postsMonth != null ? m.postsMonth : (m.postsToday != null ? m.postsToday * 30 : null);
    if (reviewed && ((perMonth != null && perMonth < 3) || (m.newestDays != null && m.newestDays > 60))) { tags.push('dead'); score = Math.min(score, 20); R('Nhóm chết: ' + (perMonth != null ? perMonth + ' bài/tháng' : 'lâu không có bài mới')); }
    if (FD && FD.spamName(m.name)) { tags.push('spam'); R('Tên nhóm có dấu hiệu spam'); }
    if (perMonth != null && m.members && perMonth / m.members > 0.3 && (m.avgEngagement == null || m.avgEngagement < 2)) { if (tags.indexOf('spam') < 0) tags.push('spam'); R('Spam: quá nhiều bài, ít tương tác'); }
    own = own || {};
    const tries = (own.success || 0) + (own.pending || 0) + (own.error || 0);
    if (tries >= 3 && !own.success && (own.pending || 0) >= tries - (own.error || 0) && (own.live || 0) === 0) { tags.push('never_approves'); score = Math.min(score, 25); R('Không bao giờ duyệt bài của bạn (' + own.pending + '/' + tries + ' lần chờ duyệt)'); }
    if ((own.removed || 0) >= 2) { tags.push('removes'); score -= 15; R('Quản trị viên đã gỡ ' + own.removed + ' bài của bạn'); }
    if (tries >= 3 && (own.error || 0) / tries >= 0.7) { tags.push('errors'); R('Đăng bài hay lỗi ở nhóm này (' + own.error + '/' + tries + ')'); }
    if ((own.live || 0) && (own.reactions + own.comments) / own.live >= 5) reasons.push({ t: 'Bài của bạn được tương tác tốt (' + (own.reactions + own.comments) + ' lượt)', kind: 'good' });
    if (!reviewed) reasons.push({ t: 'Chưa đánh giá hoạt động', kind: 'info' });
    score = Math.max(0, Math.min(100, Math.round(score)));
    if (m.unavailable) score = 0;
    const label = score >= 70 ? 'good' : score >= 45 ? 'medium' : 'poor';
    return { score: score, label: label, labelText: { good: 'Tốt', medium: 'Trung bình', poor: 'Kém' }[label], tags: tags, reasons: reasons };
  }
  const GROUP_TAGS = { dead: 'Nhóm chết', spam: 'Spam', never_approves: 'Không duyệt bài của bạn', removes: 'Hay gỡ bài', errors: 'Hay lỗi', gone: 'Không truy cập được' };
  /** Lọc nhóm: { q, maxScore, tags: [..], notReviewed, inLists: true/false/null } */
  function filterGroups(list, f, healthOf, listed) {
    f = f || {};
    const q = fold(f.q || '').trim();
    return (list || []).filter(function (g) {
      if (g.leftAt) return false;
      const h = healthOf(g);
      if (q && fold(g.name).indexOf(q) < 0 && String(g.id).indexOf(q) < 0) return false;
      if (f.maxScore != null && f.maxScore !== '' && !(h.score <= Number(f.maxScore))) return false;
      if (f.tags && f.tags.length && !f.tags.some(function (t) { return h.tags.indexOf(t) >= 0; })) return false;
      if (f.notReviewed && g.reviewedAt) return false;
      if (f.inLists === true && !(listed && listed[String(g.id).toLowerCase()])) return false;
      if (f.inLists === false && listed && listed[String(g.id).toLowerCase()]) return false;
      return true;
    });
  }
  /** Bỏ các nhóm (theo khoá) khỏi mọi danh sách đăng (groupLists) -> { lists, removed } */
  function removeFromLists(lists, keys) {
    const k = {}; (keys || []).forEach(function (x) { k[String(x).toLowerCase()] = 1; });
    let removed = 0;
    const out = (lists || []).map(function (l) {
      const gs = (l.groups || []).filter(function (g) { const key = C ? C.groupKey(g) : String(g.id || '').toLowerCase(); if (k[key]) { removed++; return false; } return true; });
      return Object.assign({}, l, { groups: gs });
    });
    return { lists: out, removed: removed };
  }
  function listedKeys(lists) {
    const o = {};
    (lists || []).forEach(function (l) { (l.groups || []).forEach(function (g) { const key = C ? C.groupKey(g) : String(g.id || '').toLowerCase(); if (key) o[key] = (o[key] || []).concat([l.name]); }); });
    return o;
  }

  // ------------------------------------------------------------ Theo dõi bài đã đăng
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  /** Đoạn nhận diện bài: 60 ký tự đầu (bỏ khoảng trắng thừa). */
  function snippetOf(text) { const t = norm(text); return t.length < 12 ? '' : t.slice(0, 60); }
  function jsonEsc(s) { return JSON.stringify(s).slice(1, -1); }
  /** Tìm bài trong HTML trang "Nội dung của bạn" của nhóm -> null | { postId, reactions, comments } */
  function findPostInHtml(html, snippet) {
    if (!snippet) return null;
    const h = String(html || '');
    const variants = [snippet, jsonEsc(snippet), jsonEsc(snippet).replace(/\//g, '\\/')];
    let at = -1;
    for (const v of variants) { at = h.indexOf(v); if (at >= 0) break; }
    if (at < 0) {
      // so khớp lỏng: 30 ký tự đầu
      const s2 = jsonEsc(snippet.slice(0, 30)); at = h.indexOf(s2);
      if (at < 0) return null;
    }
    const before = h.slice(Math.max(0, at - 20000), at);
    const after = h.slice(at, at + 20000);
    const last = function (re, s) { let m; let x = null; re.lastIndex = 0; while ((m = re.exec(s))) x = m[1]; return x; };
    const first = function (re, s) { const m = re.exec(s); return m ? m[1] : null; };
    const postId = last(/"post_id":"(\d+)"/g, before) || first(/"post_id":"(\d+)"/, after) || last(/\/posts\/(\d+)/g, before) || first(/\/posts\/(\d+)/, after);
    const reactions = first(/"reaction_count":\{"count":(\d+)/, after) || first(/"i18n_reaction_count":"(\d+)"/, after);
    const comments = first(/"total_comment_count":(\d+)/, after) || first(/"comment_count":\{"total_count":(\d+)/, after) || first(/"comments":\{"total_count":(\d+)/, after);
    const feedbackId = last(/"feedback":\{"id":"([^"]+)"/g, before) || first(/"feedback":\{"id":"([^"]+)"/, after);
    return { postId: postId, reactions: reactions == null ? null : Number(reactions), comments: comments == null ? null : Number(comments), feedbackId: feedbackId || null };
  }
  /** Trạng thái 1 bài: posted/pending/declined HTML -> { status: live|pending|removed|unknown, … } */
  function trackStatus(pages, snippet, wasStatus) {
    const live = findPostInHtml(pages.posted, snippet);
    if (live) return Object.assign({ status: 'live' }, live);
    if (findPostInHtml(pages.pending, snippet)) return { status: 'pending' };
    if (pages.declined && findPostInHtml(pages.declined, snippet)) return { status: 'removed', how: 'declined' };
    if (!pages.posted && !pages.pending) return { status: 'unknown' };
    // đã đăng thành công / đã từng thấy mà nay không còn -> đã bị gỡ
    if (wasStatus === 'success' || wasStatus === 'live' || wasStatus === 'pending_approval' || wasStatus === 'pending') return { status: 'removed' };
    return { status: 'unknown' };
  }
  const TRACK_LABEL = { live: 'Còn hiển thị', pending: 'Chờ duyệt', removed: 'Đã bị gỡ', unknown: 'Chưa rõ' };
  /** Bài cần kiểm tra từ lịch sử đăng (thành công / chờ duyệt, có nội dung), mới nhất trước. */
  function postsToTrack(history, tracked, o) {
    o = o || {};
    const now = o.now == null ? Date.now() : o.now;
    const maxAge = (o.maxDays || 30) * DAY;
    const out = []; const seen = {};
    (history || []).forEach(function (r) {
      (r.items || []).forEach(function (it) {
        if (!it || (it.status !== 'success' && it.status !== 'pending_approval') || !it.time || now - it.time > maxAge) return;
        if (o.runId && r.runId !== o.runId) return;
        const sn = snippetOf(it.text);
        if (!sn) return;
        const key = String(it.id || '').toLowerCase();
        const pid = r.runId + ':' + key;
        if (seen[pid]) return; seen[pid] = 1;
        const prev = ((tracked || {})[key] || { posts: [] }).posts.find(function (p) { return p.pid === pid; });
        out.push({ pid: pid, key: key, groupId: it.id, url: it.url, snippet: sn, postedAt: it.time, postStatus: it.status, prev: prev || null, runId: r.runId });
      });
    });
    return out.sort(function (a, b) { return b.postedAt - a.postedAt; });
  }
  function mergeTracked(tracked, item, res, now) {
    const t = JSON.parse(JSON.stringify(tracked || {}));
    const g = t[item.key] || (t[item.key] = { posts: [] });
    const i = g.posts.findIndex(function (p) { return p.pid === item.pid; });
    const prev = i >= 0 ? g.posts[i] : {};
    const p = Object.assign({}, prev, { pid: item.pid, runId: item.runId, groupId: item.groupId, url: item.url, snippet: item.snippet, postedAt: item.postedAt,
      status: res.status, checkedAt: now, checks: (prev.checks || 0) + 1 });
    ['postId', 'reactions', 'comments', 'feedbackId'].forEach(function (k) { if (res[k] != null) p[k] = res[k]; });
    if (p.postId && !p.postUrl) p.postUrl = 'https://www.facebook.com/groups/' + encodeURIComponent(item.groupId) + '/posts/' + p.postId + '/';
    if (i >= 0) g.posts[i] = p; else g.posts.unshift(p);
    g.posts = g.posts.slice(0, 50);
    g.at = now;
    return t;
  }

  // ------------------------------------------------------------ Yêu cầu tham gia nhóm đang chờ
  /** Từ nhật ký tham gia nhóm (joinLog): nhóm có yêu cầu chờ duyệt mới nhất, chưa tham gia / chưa huỷ. */
  /** "7 years ago" / "3 tuần trước" / "a month ago" -> mili-giây (ước tính), không đọc được -> null. */
  function agoMs(text) {
    const m = /(\d+|an?|một)\s+(years?|months?|weeks?|days?|hours?|năm|tháng|tuần|ngày|giờ)/i.exec(String(text || ''));
    if (!m) return null;
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    const u = m[2].toLowerCase();
    const unit = /^(year|năm)/.test(u) ? 365 * DAY : /^(month|tháng)/.test(u) ? 30 * DAY : /^(week|tuần)/.test(u) ? 7 * DAY : /^(day|ngày)/.test(u) ? DAY : 3600e3;
    return n * unit;
  }
  /** Yêu cầu tham gia đang chờ: nhật ký tham gia của tiện ích + mục "Yêu cầu tham gia đang chờ" đọc từ trang /groups/joins (live). */
  function pendingJoins(joinLog, state, now, live) {
    now = now == null ? Date.now() : now;
    const last = {};
    (joinLog || []).forEach(function (e) { if (e && e.id) last[String(e.id).toLowerCase()] = e; });
    const st = state || {};
    const out = {};
    Object.keys(last).forEach(function (k) {
      const e = last[k];
      const pend = e.status === 'pending_approval' || e.status === 'already_pending' || e.status === 'questions' || e.requestPending;
      if (!pend) return;
      out[k] = { key: k, id: e.id, name: e.name || (st[k] || {}).name || e.id, url: e.url || ('https://www.facebook.com/groups/' + e.id + '/'), t: e.t, age: ageDays(e.t, now), questions: e.status === 'questions', checked: (st[k] || {}).status || '', image: '' };
    });
    (live || []).forEach(function (g) {
      if (!g || !g.id) return;
      const k = String(g.id).toLowerCase();
      const ms = agoMs(g.ageText);
      const t = g.t || (ms != null && g.at ? g.at - ms : null);
      const o = out[k] || { key: k, id: g.id, name: g.name || g.id, url: g.url || ('https://www.facebook.com/groups/' + g.id + '/'), t: t, age: ageDays(t, now), questions: false, checked: (st[k] || {}).status || '' };
      o.onFb = true; o.image = o.image || g.image || ''; o.ageText = g.ageText || o.ageText || '';
      if (!o.t && t) { o.t = t; o.age = ageDays(t, now); }
      out[k] = o;
    });
    return Object.keys(out).map(function (k) { return out[k]; }).filter(function (j) {
      const s = st[j.key] || {};
      return !(s.status === 'cancelled' || s.status === 'joined' || s.status === 'gone');
    }).sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
  }

  // ------------------------------------------------------------ Lời mời kết bạn đã gửi / nhận được
  /** Lời mời đã gửi từ "Kết bạn hàng loạt" (friendStatus: sent) + danh sách đọc từ Facebook. */
  function sentRequests(statusMap, live, state, now) {
    now = now == null ? Date.now() : now;
    const by = {};
    Object.keys(statusMap || {}).forEach(function (k) {
      const r = statusMap[k];
      if (!r || r.status !== 'sent') return;
      by[k] = { key: k, id: /^\d+$/.test(k) ? k : '', name: r.name || k, url: r.url || ('https://www.facebook.com/' + (/^\d+$/.test(k) ? 'profile.php?id=' + k : k)), t: r.t || null, source: 'tool' };
    });
    (live || []).forEach(function (p) {
      const k = String(p.id || p.key);
      by[k] = Object.assign({ key: k, source: 'facebook' }, by[k] || {}, { id: p.id, name: p.name || (by[k] && by[k].name) || k, url: p.url || (by[k] && by[k].url), image: p.image || '', mutual: p.mutual, onFb: true });
    });
    const st = state || {};
    return Object.keys(by).map(function (k) { const x = by[k]; x.age = ageDays(x.t, now); x.done = st[k] && st[k].status; return x; })
      .filter(function (x) { return x.done !== 'cancelled'; }).sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
  }
  function outstandingCount(statusMap, now) { return sentRequests(statusMap, null, null, now).length; }
  function mutualOf(text) {
    const m = /(\d[\d.,]*)\s*(?:mutual friends?|bạn chung)/i.exec(String(text || ''));
    return m ? Number(m[1].replace(/[.,]/g, '')) : null;
  }
  /** Lọc lời mời nhận được: { minMutual, hasAvatar, normalName, gender: [] } */
  function filterIncoming(list, f, FF) {
    f = f || {};
    return (list || []).filter(function (p) {
      if (p.done) return false;
      if (f.minMutual && !((p.mutual || 0) >= Number(f.minMutual))) return false;
      if (f.hasAvatar && FF && !FF.hasAvatar(p)) return false;
      if (f.normalName && FF && FF.strangeName(p.name)) return false;
      if (f.gender && f.gender.length && f.gender.indexOf(p.gender || 'UNKNOWN') < 0) return false;
      return true;
    });
  }

  // ------------------------------------------------------------ Ứng viên (người bình luận)
  const INTENT = [
    { re: /\b(quan tam|quan tâm)\b/, w: 3, k: 'quan tâm' }, { re: /\b(ib|inbox|ibx|in box|nhan tin|nhắn tin|check ib|check inbox)\b/, w: 3, k: 'inbox' },
    { re: /\b(ung tuyen|ứng tuyển|xin viec|xin việc|apply|cv)\b/, w: 4, k: 'ứng tuyển' }, { re: /\b(gia|giá|bao nhieu|bao nhiêu|price|bn)\b/, w: 2, k: 'hỏi giá' },
    { re: /\b(con khong|còn không|con ko|còn ko|con k|còn k|con hang|còn hàng)\b/, w: 2, k: 'còn không' }, { re: /\b(dat|đặt|mua|order|chot|chốt|lay|lấy)\b/, w: 3, k: 'muốn mua' },
    { re: /\b(tu van|tư vấn|thong tin|thông tin|chi tiet|chi tiết|info)\b/, w: 2, k: 'tư vấn' }, { re: /\b(lam|làm|can|cần)\b.{0,12}\b(viec|việc|job)\b/, w: 3, k: 'cần việc' }
  ];
  const PHONE_RE = /(?:\+?84|0)(?:[\s.\-]?\d){8,10}/g;
  const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;
  function analyzeComment(text) {
    const t = String(text || '');
    const f = ' ' + fold(t) + ' ';
    const phones = (t.match(PHONE_RE) || []).map(function (p) { return p.replace(/[^\d+]/g, '').replace(/^\+84/, '0').replace(/^84(?=\d{9}$)/, '0'); }).filter(function (p, i, a) { return p.length >= 10 && p.length <= 11 && a.indexOf(p) === i; });
    const emails = (t.match(EMAIL_RE) || []).map(function (e) { return e.toLowerCase(); }).filter(function (e, i, a) { return a.indexOf(e) === i; });
    const keys = []; let score = 0;
    INTENT.forEach(function (x) { if (x.re.test(f) || x.re.test(' ' + t.toLowerCase() + ' ')) { keys.push(x.k); score += x.w; } });
    if (phones.length) score += 5;
    if (emails.length) score += 4;
    if (t.trim().length <= 3 && /^[.+1]+$/.test(t.trim())) { keys.push('chấm'); score += 1; }
    return { phones: phones, emails: emails, keywords: keys, score: score };
  }
  /** Gộp bình luận vào danh sách ứng viên (khoá theo UID). c: { uid, name, url, text, time, group, groupName, postUrl } */
  function mergeLeads(leads, comments, now) {
    const out = JSON.parse(JSON.stringify(leads || {}));
    (comments || []).forEach(function (c) {
      if (!c || !c.uid) return;
      const a = analyzeComment(c.text);
      const L = out[c.uid] || (out[c.uid] = { uid: c.uid, name: c.name || '', url: c.url || 'https://www.facebook.com/profile.php?id=' + c.uid, comments: [], phones: [], emails: [], keywords: [], score: 0, firstAt: now });
      const ck = (c.postUrl || c.group || '') + '|' + String(c.text || '').slice(0, 80);
      if (L.comments.some(function (x) { return x.k === ck; })) return;
      L.comments.push({ k: ck, text: String(c.text || '').slice(0, 500), time: c.time || null, group: c.group || '', groupName: c.groupName || '', postUrl: c.postUrl || '' });
      L.comments = L.comments.slice(-20);
      if (c.name) L.name = c.name;
      a.phones.forEach(function (p) { if (L.phones.indexOf(p) < 0) L.phones.push(p); });
      a.emails.forEach(function (p) { if (L.emails.indexOf(p) < 0) L.emails.push(p); });
      a.keywords.forEach(function (p) { if (L.keywords.indexOf(p) < 0) L.keywords.push(p); });
      L.score = Math.min(100, L.score + a.score + 1);
      L.lastAt = Math.max(L.lastAt || 0, c.time || now);
    });
    return out;
  }
  function filterLeads(map, f) {
    f = f || {};
    const q = fold(f.q || '').trim();
    return Object.keys(map || {}).map(function (k) { return map[k]; }).filter(function (L) {
      if (f.minScore && L.score < Number(f.minScore)) return false;
      if (f.contact && !(L.phones.length || L.emails.length)) return false;
      if (q && fold(L.name + ' ' + L.comments.map(function (c) { return c.text; }).join(' ')).indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return b.score - a.score || (b.lastAt || 0) - (a.lastAt || 0); });
  }
  function leadsCsv(list, toCsv) {
    return toCsv([['UID', 'Tên', 'Trang cá nhân', 'Điểm', 'SĐT', 'Email', 'Ý định', 'Bình luận gần nhất', 'Nhóm', 'Thời gian']].concat((list || []).map(function (L) {
      const c = L.comments[L.comments.length - 1] || {};
      return [L.uid, L.name, L.url, L.score, L.phones.join(' '), L.emails.join(' '), L.keywords.join(', '), c.text || '', c.groupName || c.group || '', c.time ? new Date(c.time).toISOString() : ''];
    })));
  }
  /** Người được chọn -> người cho danh sách Kết bạn hàng loạt (bỏ người đã là bạn / đã có trong danh sách). */
  function leadsToPeople(list, existing, friendIds) {
    const have = {}; (existing || []).forEach(function (p) { have[p.key] = 1; });
    const fr = {}; (friendIds || []).forEach(function (id) { fr[String(id)] = 1; });
    const people = []; let skipped = 0;
    (list || []).forEach(function (L, i) {
      if (have[L.uid] || fr[L.uid]) { skipped++; return; }
      have[L.uid] = 1;
      people.push({ row: (existing || []).length + people.length + 1, name: L.name, key: String(L.uid), url: L.url, done: false });
    });
    return { people: people, skipped: skipped };
  }

  // ------------------------------------------------------------ Bạn tương tác nhiều
  function topFriends(friends, inter, interOf, n) {
    if (!inter || !inter.at) return [];
    return (friends || []).filter(function (f) { return !f.removedAt; }).map(function (f) { return { f: f, x: interOf(inter, f.id) }; })
      .filter(function (r) { return r.x && r.x.total > 0; }).sort(function (a, b) { return b.x.total - a.x.total || b.x.c - a.x.c; }).slice(0, n || 200);
  }

  const api = { DAY: DAY, fold: fold, ageDays: ageDays, extractNodes: extractNodes, cursorTemplate: cursorTemplate, pickPaginationQuery: pickPaginationQuery,
    ownResults: ownResults, groupHealth: groupHealth, GROUP_TAGS: GROUP_TAGS, filterGroups: filterGroups, removeFromLists: removeFromLists, listedKeys: listedKeys,
    snippetOf: snippetOf, findPostInHtml: findPostInHtml, trackStatus: trackStatus, TRACK_LABEL: TRACK_LABEL, postsToTrack: postsToTrack, mergeTracked: mergeTracked,
    pendingJoins: pendingJoins, agoMs: agoMs, sentRequests: sentRequests, outstandingCount: outstandingCount, mutualOf: mutualOf, filterIncoming: filterIncoming,
    analyzeComment: analyzeComment, mergeLeads: mergeLeads, filterLeads: filterLeads, leadsCsv: leadsCsv, leadsToPeople: leadsToPeople, topFriends: topFriends };
  root.FBGPTools = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
