/* "Tìm & tham gia nhóm": hàm thuần dùng chung (service worker, dashboard, content script, Node test).
 * Cần lib/common.js (FBGPCommon) được nạp trước. */
(function (root) {
  'use strict';
  const C = root.FBGPCommon || (typeof require === 'function' ? require('./common.js') : null);

  // ------------------------------------------------------------ số thành viên
  const SUFFIX = [
    { re: /^(k|n|nghìn|ngàn|nghin|ngan|thousand)$/i, mul: 1e3 },
    { re: /^(m|tr|tr\.|triệu|trieu|million)$/i, mul: 1e6 },
    { re: /^(b|tỷ|ty|billion)$/i, mul: 1e9 }
  ];
  /** "12K thành viên" -> 12000; "1,2 N thành viên" -> 1200; "3.4K members" -> 3400;
   *  "1,234 members" -> 1234; "1.234 thành viên" -> 1234; "2,5 Tr" -> 2500000. Không đọc được -> null. */
  function parseMemberCount(text) {
    if (text == null) return null;
    const s = String(text).replace(/\u00a0/g, ' ').trim();
    const m = s.match(/(\d[\d.,\s]*\d|\d)\s*(k|n|m|b|tr\.?|nghìn|ngàn|nghin|ngan|triệu|trieu|tỷ|thousand|million|billion)?(?![a-zà-ỹ])/i);
    if (!m) return null;
    let num = m[1].replace(/\s+/g, '');
    const suf = m[2] || '';
    let mul = 1;
    if (suf) SUFFIX.forEach(function (x) { if (x.re.test(suf)) mul = x.mul; });
    const seps = num.match(/[.,]/g) || [];
    let val;
    if (!seps.length) val = Number(num);
    else if (mul > 1) {
      // có hậu tố: dấu cuối cùng là dấu thập phân, các dấu khác là phân cách nghìn
      const last = Math.max(num.lastIndexOf('.'), num.lastIndexOf(','));
      val = Number(num.slice(0, last).replace(/[.,]/g, '') + '.' + num.slice(last + 1));
    } else {
      // không hậu tố: các nhóm 3 chữ số = phân cách nghìn; ngược lại là thập phân
      if (/^\d{1,3}([.,]\d{3})+$/.test(num)) val = Number(num.replace(/[.,]/g, ''));
      else { const last = Math.max(num.lastIndexOf('.'), num.lastIndexOf(',')); val = Number(num.slice(0, last).replace(/[.,]/g, '') + '.' + num.slice(last + 1)); }
    }
    if (!isFinite(val)) return null;
    return Math.round(val * mul);
  }
  function formatMembers(n) {
    if (n == null || !isFinite(n)) return '—';
    if (n >= 1e6) return (Math.round(n / 1e5) / 10).toString().replace('.', ',') + ' tr';
    if (n >= 1e4) return Math.round(n / 1e3) + 'K';
    if (n >= 1e3) return (Math.round(n / 100) / 10).toString().replace('.', ',') + 'K';
    return String(n);
  }

  // ------------------------------------------------------------ cụm từ khoá
  /** Văn bản (mỗi dòng 1 từ khoá, cũng chấp nhận dấu ;) -> mảng không trùng (không phân biệt hoa thường). */
  function parseKeywords(text) {
    const out = [];
    const seen = Object.create(null);
    String(text || '').split(/[\r\n;]+/).forEach(function (l) {
      const k = l.replace(/\s+/g, ' ').trim();
      if (!k || k.charAt(0) === '#') return;
      const key = k.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      out.push(k.slice(0, 120));
    });
    return out;
  }
  function searchUrl(keyword) {
    return 'https://www.facebook.com/search/groups/?q=' + encodeURIComponent(String(keyword || '').trim());
  }

  // ------------------------------------------------------------ kết quả tìm kiếm
  /** Gộp kết quả 1 từ khoá vào danh sách kết quả của cụm (khoá = id nhóm chuẩn hoá). */
  function mergeResults(prevItems, newItems, keyword, now) {
    const out = (prevItems || []).map(function (x) { return Object.assign({}, x, { keywords: (x.keywords || []).slice() }); });
    const idx = Object.create(null);
    out.forEach(function (x, i) { idx[x.key] = i; });
    let added = 0;
    (newItems || []).forEach(function (r) {
      const n = C.normalizeGroupUrl(r.url || r.id);
      if (!n) return;
      const key = n.id.toLowerCase();
      const fresh = {
        key: key, id: n.id, url: n.url, name: String(r.name || '').trim().slice(0, 200),
        privacy: r.privacy || '', members: r.members != null ? r.members : parseMemberCount(r.membersText),
        membersText: r.membersText || '', activity: r.activity || '', state: r.state || 'none', seenAt: now || Date.now()
      };
      if (key in idx) {
        const ex = out[idx[key]];
        Object.keys(fresh).forEach(function (k) { if (fresh[k] !== '' && fresh[k] != null) ex[k] = fresh[k]; });
        if (keyword && ex.keywords.indexOf(keyword) < 0) ex.keywords.push(keyword);
      } else {
        fresh.keywords = keyword ? [keyword] : [];
        idx[key] = out.length;
        out.push(fresh);
        added++;
      }
    });
    return { items: out, added: added };
  }

  function lower(s) { return String(s || '').toLowerCase(); }
  function noAccent(s) { return lower(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }

  /** Lọc kết quả. f: { minMembers, privacy ('public'|'private'|''), hideMember (ẩn đã tham gia/chờ duyệt),
   *  nameHasKeyword, exclude (chuỗi, phân cách dấu phẩy/xuống dòng) } */
  function filterResults(items, f) {
    f = f || {};
    const min = Number(f.minMembers) || 0;
    const ex = String(f.exclude || '').split(/[,\n;]+/).map(function (w) { return noAccent(w.trim()); }).filter(Boolean);
    return (items || []).filter(function (r) {
      if (min && (r.members == null || r.members < min)) return false;
      if (f.privacy && r.privacy !== f.privacy) return false;
      if (f.hideMember && (r.state === 'joined' || r.state === 'pending')) return false;
      const nm = noAccent(r.name);
      if (f.nameHasKeyword) {
        const ok = (r.keywords || []).some(function (k) {
          const words = noAccent(k).split(/\s+/).filter(function (w) { return w.length > 1; });
          return words.length && words.every(function (w) { return nm.indexOf(w) >= 0; });
        });
        if (!ok) return false;
      }
      if (ex.length && ex.some(function (w) { return nm.indexOf(w) >= 0; })) return false;
      return true;
    });
  }
  function sortResults(items, by) {
    const a = (items || []).slice();
    if (by === 'name') a.sort(function (x, y) { return String(x.name).localeCompare(String(y.name), 'vi'); });
    else if (by === 'members_asc') a.sort(function (x, y) { return (x.members || 0) - (y.members || 0); });
    else a.sort(function (x, y) { return (y.members || 0) - (x.members || 0); });
    return a;
  }

  // ------------------------------------------------------------ cụm <-> danh sách nhóm
  /** Danh sách nhóm gắn với cụm (theo listId, nếu mất thì theo tên). */
  function clusterList(lists, cluster) {
    if (!cluster) return null;
    const ls = lists || [];
    return ls.find(function (l) { return cluster.listId && l.id === cluster.listId; }) ||
      ls.find(function (l) { return lower(l.name).trim() === lower(cluster.name).trim(); }) || null;
  }
  /** Thêm nhóm vào danh sách của cụm (tạo danh sách nếu chưa có). Không sửa mảng đầu vào.
   *  groups: [{ id|url, name }] -> { lists, listId, created, added, skipped } */
  function saveToClusterList(lists, cluster, groups, now) {
    const out = (lists || []).slice();
    let l = clusterList(out, cluster);
    let created = false;
    if (!l) {
      l = { id: C.uid('gl_'), name: String(cluster.name || 'Cụm từ khóa').slice(0, 120), groups: [], raw: '', createdAt: now || Date.now(), fromCluster: cluster.id };
      out.unshift(l);
      created = true;
    } else {
      l = Object.assign({}, l, { groups: (l.groups || []).slice() });
      out[out.findIndex(function (x) { return x.id === l.id; })] = l;
    }
    const have = Object.create(null);
    l.groups.forEach(function (g) { const k = C.groupKey(g); if (k) have[k] = true; });
    let added = 0, skipped = 0;
    (groups || []).forEach(function (g) {
      const n = C.normalizeGroupUrl(g.url || g.id);
      if (!n) { skipped++; return; }
      const k = n.id.toLowerCase();
      if (have[k]) { skipped++; return; }
      have[k] = true;
      l.groups.push({ id: n.id, url: n.url, note: String(g.name || g.note || '').replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) });
      added++;
    });
    l.raw = C.groupsToRaw(l.groups);
    l.updatedAt = now || Date.now();
    return { lists: out, listId: l.id, created: created, added: added, skipped: skipped };
  }

  // ------------------------------------------------------------ tham gia
  const JOIN_LABELS = {
    pending: 'Chờ', working: 'Đang xử lý', joined: 'Đã tham gia', pending_approval: 'Chờ duyệt',
    questions: 'Cần trả lời câu hỏi', rules: 'Cần đồng ý quy tắc', join_as: 'Cần chọn tư cách tham gia',
    already_joined: 'Đã là thành viên', already_pending: 'Đã gửi yêu cầu trước', unavailable: 'Không thể tham gia',
    reviewed: 'Đã đánh giá', done: 'Xong', error: 'Lỗi', skipped: 'Bỏ qua', cancelled: 'Đã hủy', would_join: 'Sẽ tham gia (chạy thử)'
  };
  const STATE_LABELS = { none: 'Chưa tham gia', joined: 'Đã tham gia', pending: 'Chờ duyệt' };
  const PRIVACY_LABELS = { public: 'Công khai', private: 'Riêng tư' };
  /** Kết quả tính vào giới hạn ngày = những lần đã BẤM Tham gia. */
  function countsTowardCap(status) { return status === 'joined' || status === 'pending_approval' || status === 'questions' || status === 'rules'; }
  function joinsToday(log, now) {
    const d0 = C.startOfDay(now);
    return (log || []).filter(function (e) { return e && e.t >= d0 && countsTowardCap(e.status) && !e.noClick; }).length;
  }
  /** Nhóm được thêm vào danh sách của cụm sau khi tham gia. */
  function addsToList(status) { return status === 'joined' || status === 'pending_approval' || status === 'already_joined' || status === 'already_pending'; }
  function joinLogCsv(log) {
    const rows = [['Thời gian', 'Cụm', 'Nhóm', 'Link', 'Kết quả', 'Ghi chú']];
    (log || []).forEach(function (e) {
      rows.push([C.formatTime(e.t), e.clusterName || '', e.name || '', e.url || '', JOIN_LABELS[e.status] || e.status, e.error || '']);
    });
    return C.toCSV(rows);
  }

  // ------------------------------------------------------------ đánh giá nhóm (trang Giới thiệu /about)
  function num(t) { const n = parseMemberCount(t); return n == null ? null : n; }
  function grab(text, res) {
    for (const re of res) { const m = text.match(re); if (m) return m; }
    return null;
  }
  const MONTHS_EN = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
  /** Đọc chữ trang /groups/<id>/about (EN + VI) -> chỉ số. Trường không đọc được = null; parsed: tên các trường đọc được. */
  function parseAbout(text, now) {
    const t = String(text || '').replace(/\u00a0/g, ' ');
    const flat = t.replace(/\s*\|\s*/g, '\n');
    now = now == null ? Date.now() : now;
    const m = { privacy: '', members: null, postsToday: null, postsMonth: null, newMembersWeek: null, ageDays: null, description: '', selling: false, admins: null, parsed: [] };
    if (/(^|\n|\s)(public group|nhóm công khai)/i.test(flat)) m.privacy = 'public';
    else if (/(^|\n|\s)(private group|nhóm riêng tư)/i.test(flat)) m.privacy = 'private';
    let x = grab(flat, [/([\d.,]+)\s*total members/i, /tổng (?:cộng |số )?(?:thành viên[:\s]*)?([\d.,]+)(?:\s*thành viên)?/i, /([\d.,]+)\s*thành viên\s*(?:tổng cộng|tất cả)/i]);
    if (x) m.members = num(x[1]);
    if (m.members == null) { x = grab(flat, [/([\d.,]+\s*(?:k|m|n|tr)?)\s*(?:members|thành viên)/i]); if (x) m.members = num(x[1]); }
    x = grab(flat, [/([\d.,]+\s*(?:k|n)?)\s*(?:new )?posts? today/i, /([\d.,]+\s*(?:k|n)?)\s*bài viết mới hôm nay/i, /hôm nay có\s*([\d.,]+)\s*bài viết/i]);
    if (x) m.postsToday = num(x[1]);
    else if (/(^|\n)\s*(no (?:new )?posts? today|không có bài viết (?:mới )?(?:nào )?hôm nay|hôm nay không có bài viết)/i.test(flat)) m.postsToday = 0;
    x = grab(flat, [/([\d.,]+\s*(?:k|n)?)\s*in the last month/i, /([\d.,]+\s*(?:k|n)?)\s*(?:bài viết\s*)?trong (?:tháng trước|tháng qua|30 ngày qua)/i]);
    if (x) m.postsMonth = num(x[1]);
    x = grab(flat, [/\+\s*([\d.,]+\s*(?:k|n)?)\s*in the last week/i, /\+\s*([\d.,]+\s*(?:k|n)?)\s*(?:thành viên\s*)?trong (?:tuần trước|tuần qua|7 ngày qua)/i]);
    if (x) m.newMembersWeek = num(x[1]);
    x = grab(flat, [/created\s*\n?\s*(?:about\s*)?(\d+)\s*(year|month|week|day)s?\s*ago/i, /(?:được tạo|đã tạo)\s*\n?\s*(?:khoảng\s*)?(\d+)\s*(năm|tháng|tuần|ngày)\s*trước/i]);
    if (x) {
      const unit = { year: 365, 'năm': 365, month: 30, 'tháng': 30, week: 7, 'tuần': 7, day: 1, 'ngày': 1 }[x[2].toLowerCase()] || 1;
      m.ageDays = Number(x[1]) * unit;
    } else {
      x = grab(flat, [/created on (\w+) (\d{1,2}), (\d{4})/i, /tạo (?:vào )?(?:ngày )?(\d{1,2}) tháng (\d{1,2}),? (?:năm )?(\d{4})/i]);
      if (x) {
        let d;
        if (MONTHS_EN[String(x[1]).toLowerCase()]) d = new Date(+x[3], MONTHS_EN[x[1].toLowerCase()] - 1, +x[2]);
        else d = new Date(+x[3], +x[2] - 1, +x[1]);
        if (!isNaN(d)) m.ageDays = Math.max(0, Math.round((now - d.getTime()) / 86400000));
      }
    }
    x = flat.match(/(?:about this group|giới thiệu về nhóm này|giới thiệu)\s*\n([\s\S]{1,700}?)(?:\n\s*(?:private|public|riêng tư|công khai|visible|hiển thị|history|lịch sử|members|thành viên)\b|$)/i);
    if (x) m.description = x[1].replace(/\s+/g, ' ').trim().slice(0, 500);
    m.selling = /(^|\n)\s*(buy and sell|mua và bán|mua bán)\s*(\n|$)/i.test(flat);
    x = flat.match(/(\d+)\s*(?:admins?|quản trị viên)/i);
    if (x) m.admins = Number(x[1]);
    ['privacy', 'members', 'postsToday', 'postsMonth', 'newMembersWeek', 'ageDays', 'description'].forEach(function (k) {
      if (m[k] != null && m[k] !== '') m.parsed.push(k);
    });
    if (m.selling) m.parsed.push('selling');
    return m;
  }

  /** "3h", "2 ngày", "Yesterday", "1 tuần", "December 1" … -> số ngày (xấp xỉ) hoặc null */
  function parseRelAge(text, now) {
    const s = String(text || '').trim().toLowerCase();
    if (!s) return null;
    if (/^(just now|vừa xong|now)$/.test(s)) return 0;
    if (/^(yesterday|hôm qua)/.test(s)) return 1;
    let m = s.match(/^(\d+)\s*(s|m|min|mins|h|hr|hrs|d|w|y|giây|phút|giờ|ngày|tuần|tháng|năm)(?:\s*(?:trước|ago))?$/);
    if (m) {
      const n = Number(m[1]);
      const u = { s: 0, 'giây': 0, m: 0, min: 0, mins: 0, 'phút': 0, h: 1 / 24, hr: 1 / 24, hrs: 1 / 24, 'giờ': 1 / 24, d: 1, 'ngày': 1, w: 7, 'tuần': 7, 'tháng': 30, y: 365, 'năm': 365 }[m[2]];
      return u == null ? null : n * u;
    }
    m = s.match(/^(\w+) (\d{1,2})(?:, (\d{4}))?/);
    now = now == null ? Date.now() : now;
    if (m && MONTHS_EN[m[1]]) {
      const y = m[3] ? +m[3] : new Date(now).getFullYear();
      let d = new Date(y, MONTHS_EN[m[1]] - 1, +m[2]).getTime();
      if (d > now) d = new Date(y - 1, MONTHS_EN[m[1]] - 1, +m[2]).getTime();
      return Math.round((now - d) / 86400000);
    }
    m = s.match(/^(\d{1,2}) tháng (\d{1,2})(?:,? (\d{4}))?/);
    if (m) {
      const y = m[3] ? +m[3] : new Date(now).getFullYear();
      let d = new Date(y, +m[2] - 1, +m[1]).getTime();
      if (d > now) d = new Date(y - 1, +m[2] - 1, +m[1]).getTime();
      return Math.round((now - d) / 86400000);
    }
    return null;
  }
  /** Mẫu bài [{ reactions, comments, ageDays }] -> { sampled, avgEngagement, newestDays } */
  function feedStats(posts) {
    const p = (posts || []).filter(Boolean);
    if (!p.length) return { sampled: 0, avgEngagement: null, newestDays: null };
    const eng = p.map(function (x) { return (Number(x.reactions) || 0) + (Number(x.comments) || 0); });
    const ages = p.map(function (x) { return x.ageDays; }).filter(function (a) { return a != null && isFinite(a); });
    return {
      sampled: p.length,
      avgEngagement: Math.round(eng.reduce(function (a, b) { return a + b; }, 0) / p.length * 10) / 10,
      newestDays: ages.length ? Math.min.apply(null, ages) : null
    };
  }

  const DEFAULT_WEIGHTS = { size: 20, activity: 20, engagement: 20, relevance: 20, growth: 10, history: 10 };
  const STOP = { va: 1, cua: 1, cho: 1, the: 1, and: 1, nhom: 1, group: 1 };
  function fmtNum(n) { return n == null ? '?' : (n >= 1000 ? formatMembers(n) : String(Math.round(n * 10) / 10).replace('.', ',')); }
  function relevanceOf(keywords, hay) {
    const h = ' ' + noAccent(hay).replace(/[^a-z0-9]+/g, ' ') + ' ';
    let best = null;
    (keywords || []).forEach(function (k) {
      const words = noAccent(k).replace(/[^a-z0-9]+/g, ' ').split(' ').filter(function (w) { return w.length > 1 && !STOP[w]; });
      if (!words.length) return;
      const hit = words.filter(function (w) { return h.indexOf(' ' + w + ' ') >= 0; }).length / words.length;
      if (best == null || hit > best) best = hit;
    });
    return best;
  }
  function spamName(name) {
    const n = String(name || '');
    if (/(\d[\s.\-]?){9,}/.test(n)) return 'có số điện thoại';
    const letters = n.replace(/[^A-Za-zÀ-ỹ]/g, '');
    if (letters.length >= 12 && letters.replace(/[^A-ZÀ-Ỹ]/g, '').length / letters.length > 0.75) return 'viết hoa toàn bộ';
    if ((n.match(/[!$₫]/g) || []).length >= 3) return 'nhiều ký tự quảng cáo';
    return '';
  }
  /** Lịch sử đăng bài của bạn vào 1 nhóm (từ "Lịch sử") -> { success, pending, error } */
  function postHistoryFor(runs, key) {
    const k = String(key || '').toLowerCase();
    const out = { success: 0, pending: 0, error: 0 };
    (runs || []).forEach(function (r) {
      ((r && r.items) || []).forEach(function (it) {
        if (!it || String(it.id || '').toLowerCase() !== k) return;
        if (it.status === 'success') out.success++;
        else if (it.status === 'pending_approval') out.pending++;
        else if (it.status === 'error') out.error++;
      });
    });
    return out;
  }
  /** Chấm điểm 0–100. m: chỉ số (parseAbout + feedStats + tên); ctx: { keywords, history }; weights: trọng số.
   *  -> { score, label ('good'|'medium'|'poor'), labelText, reasons: [{ t, kind: 'good'|'bad'|'info' }], parts } */
  function scoreGroup(m, ctx, weights) {
    m = m || {}; ctx = ctx || {};
    const w = Object.assign({}, DEFAULT_WEIGHTS);
    Object.keys(weights || {}).forEach(function (k) { const v = Number(weights[k]); if (k in w && isFinite(v) && v >= 0) w[k] = v; });
    const reasons = [];
    const R = function (t, kind) { reasons.push({ t: t, kind: kind || 'info' }); };
    if (m.unavailable) return { score: 0, label: 'poor', labelText: 'Kém', reasons: [{ t: 'Nhóm không còn truy cập được', kind: 'bad' }], parts: {} };
    const parts = {};
    const mem = m.members;
    parts.size = mem == null ? 0.4 : mem < 500 ? 0.1 : mem < 1000 ? 0.25 : mem < 5000 ? 0.5 : mem < 20000 ? 0.75 : mem < 100000 ? 0.9 : 1;
    if (mem != null && mem >= 20000) R('Nhóm lớn: ' + formatMembers(mem) + ' thành viên', 'good');
    else if (mem != null && mem < 1000) R('Nhóm nhỏ: ' + mem + ' thành viên', 'bad');
    let perDay = m.postsToday;
    if (perDay == null && m.postsMonth != null) perDay = m.postsMonth / 30;
    parts.activity = perDay == null ? 0.4 : perDay === 0 ? 0 : perDay < 1 ? 0.3 : perDay < 5 ? 0.6 : perDay <= 300 ? 1 : 0.8;
    if (perDay != null && perDay >= 20) R('Hoạt động mạnh: ' + fmtNum(perDay) + ' bài/ngày', 'good');
    else if (perDay != null && perDay < 1) R('Ít hoạt động: ' + fmtNum(perDay) + ' bài/ngày', 'bad');
    const eng = m.avgEngagement;
    parts.engagement = eng == null ? 0.5 : eng < 1 ? 0.1 : eng < 3 ? 0.4 : eng < 10 ? 0.75 : 1;
    if (eng == null) R('Chưa đo được tương tác', 'info');
    else if (eng < 1) R('Tương tác thấp: TB ' + fmtNum(eng) + ' lượt/bài', 'bad');
    else if (eng >= 10) R('Tương tác tốt: TB ' + fmtNum(eng) + ' lượt/bài', 'good');
    const rel = relevanceOf(ctx.keywords, (m.name || '') + ' ' + (m.description || ''));
    parts.relevance = rel == null ? 0.5 : rel;
    if (rel != null && rel >= 0.7) R('Đúng chủ đề từ khoá', 'good');
    else if (rel != null && rel < 0.34) R('Ít liên quan tới từ khoá', 'bad');
    const nw = m.newMembersWeek;
    const gr = nw != null && mem ? nw / mem : null;
    parts.growth = gr == null ? 0.4 : gr >= 0.01 ? 1 : gr >= 0.003 ? 0.7 : gr > 0 ? 0.4 : 0.1;
    if (nw != null && gr != null && gr >= 0.003) R('Đang tăng: +' + fmtNum(nw) + ' thành viên/tuần', 'good');
    const h = ctx.history || { success: 0, pending: 0, error: 0 };
    const tot = (h.success || 0) + (h.pending || 0) + (h.error || 0);
    parts.history = tot ? ((h.success || 0) + 0.5 * (h.pending || 0)) / tot : 0.5;
    if (tot) {
      if (parts.history >= 0.7) R('Bạn đã đăng thành công ' + h.success + '/' + tot + ' lần', 'good');
      else R('Bài của bạn ở nhóm này hay bị chờ duyệt/lỗi (' + (h.pending + h.error) + '/' + tot + ')', 'bad');
    }
    if ((h.removed || 0) >= 1) { parts.history = Math.max(0, parts.history - 0.2 * h.removed); R('Quản trị viên đã gỡ ' + h.removed + ' bài của bạn', 'bad'); }
    let sumW = 0, sum = 0;
    Object.keys(w).forEach(function (k) { sumW += w[k]; sum += w[k] * (parts[k] || 0); });
    let score = sumW ? sum / sumW * 100 : 0;
    if (m.selling) { score -= 10; R('Nhóm mua bán (có mục “Mua và bán”)', 'bad'); }
    const sp = spamName(m.name);
    if (sp) { score -= 15; R('Tên nhóm có dấu hiệu spam (' + sp + ')', 'bad'); }
    const monthPosts = m.postsMonth != null ? m.postsMonth : (m.postsToday != null ? m.postsToday * 30 : null);
    if (monthPosts != null && mem && monthPosts / mem > 0.3 && (eng == null || eng < 2)) {
      score -= 15; R('Có thể là nhóm spam: quá nhiều bài, ít tương tác', 'bad');
    }
    if (m.newestDays != null && m.newestDays > 30) { score -= 20; R('Lâu không có bài mới (' + Math.round(m.newestDays) + ' ngày)', 'bad'); }
    if (m.privacy === 'private') R('Nhóm riêng tư – cần quản trị viên duyệt', 'info');
    score = Math.max(0, Math.min(100, Math.round(score)));
    const label = score >= 70 ? 'good' : score >= 45 ? 'medium' : 'poor';
    return { score: score, label: label, labelText: { good: 'Tốt', medium: 'Trung bình', poor: 'Kém' }[label], reasons: reasons, parts: parts };
  }
  function needsReview(item, now, days) {
    if (!item || !item.reviewedAt) return true;
    return (now == null ? Date.now() : now) - item.reviewedAt > (days || 14) * 86400000;
  }

  // ------------------------------------------------------------ tự tham gia (chế độ "Tìm & tham gia luôn")
  /** Điểm hiện tại của 1 kết quả (theo trọng số + lịch sử đăng) hoặc null nếu chưa đánh giá. */
  function qualityFor(item, keywords, history, weights) {
    if (!item || !item.metrics) return null;
    return scoreGroup(Object.assign({ name: item.name }, item.metrics), { keywords: keywords || [], history: history || null }, weights || {});
  }
  const RETRY_LATER = { questions: 1, rules: 1, join_as: 1, unavailable: 1 };
  /** Chọn nhóm để tự tham gia. o: { filters (như filterResults), minScore, remaining (lượt còn hôm nay),
   *  maxPerRun (0 = không giới hạn), scoreOf(item) -> số | null }.
   *  -> { join: [item…] (điểm cao trước), skipped: [{ item, reason }] } */
  function selectAutoJoin(items, o) {
    o = o || {};
    const f = Object.assign({}, o.filters || {});
    const min = Number(f.minMembers) || 0;
    const minScore = Number(o.minScore) || 0;
    const ex = String(f.exclude || '').split(/[,\n;]+/).map(function (w) { return noAccent(w.trim()); }).filter(Boolean);
    const scoreOf = typeof o.scoreOf === 'function' ? o.scoreOf : function () { return null; };
    const ok = []; const skipped = [];
    (items || []).forEach(function (r) {
      let reason = '';
      const sc = scoreOf(r);
      if (r.state === 'joined') reason = 'Đã tham gia';
      else if (r.state === 'pending') reason = 'Đang chờ duyệt';
      else if (r.joinStatus && RETRY_LATER[r.joinStatus]) reason = 'Đã thử tham gia: ' + (JOIN_LABELS[r.joinStatus] || r.joinStatus).toLowerCase();
      else if (min && (r.members == null || r.members < min)) reason = 'Dưới số thành viên tối thiểu';
      else if (f.privacy && r.privacy !== f.privacy) reason = 'Không đúng quyền riêng tư đã chọn';
      else if (ex.length && ex.some(function (w) { return noAccent(r.name).indexOf(w) >= 0; })) reason = 'Tên chứa từ bị loại';
      else if (f.nameHasKeyword && !filterResults([r], { nameHasKeyword: true }).length) reason = 'Tên không chứa từ khoá';
      else if (minScore && sc == null) reason = 'Chưa đánh giá';
      else if (minScore && sc < minScore) reason = 'Dưới điểm tối thiểu';
      if (reason) skipped.push({ item: r, reason: reason });
      else ok.push({ item: r, score: sc });
    });
    ok.sort(function (a, b) { return (b.score == null ? -1 : b.score) - (a.score == null ? -1 : a.score) || (b.item.members || 0) - (a.item.members || 0); });
    const remaining = o.remaining == null ? Infinity : Math.max(0, Number(o.remaining) || 0);
    const maxRun = Number(o.maxPerRun) > 0 ? Number(o.maxPerRun) : Infinity;
    const join = [];
    ok.forEach(function (x) {
      if (join.length >= remaining) skipped.push({ item: x.item, reason: 'Vượt giới hạn hôm nay' });
      else if (join.length >= maxRun) skipped.push({ item: x.item, reason: 'Vượt giới hạn mỗi lượt' });
      else join.push(x.item);
    });
    return { join: join, skipped: skipped };
  }
  /** "Sẽ tự tham gia 7 nhóm đạt yêu cầu (5 dưới điểm tối thiểu, 2 vượt giới hạn hôm nay)" */
  function autoJoinSummary(sel) {
    const n = sel && sel.join ? sel.join.length : 0;
    const cnt = {}; const order = [];
    ((sel && sel.skipped) || []).forEach(function (s) {
      if (s.reason === 'Đã tham gia' || s.reason === 'Đang chờ duyệt') return;
      const k = s.reason.indexOf('Đã thử tham gia') === 0 ? 'Đã thử tham gia trước đó' : s.reason;
      if (!cnt[k]) { cnt[k] = 0; order.push(k); }
      cnt[k]++;
    });
    const rest = order.map(function (k) { return cnt[k] + ' ' + k.charAt(0).toLowerCase() + k.slice(1); }).join(', ');
    return (n ? 'Sẽ tự tham gia ' + n + ' nhóm đạt yêu cầu' : 'Không có nhóm nào đạt yêu cầu để tự tham gia') + (rest ? ' (bỏ qua: ' + rest + ')' : '');
  }

  const api = {
    parseMemberCount: parseMemberCount, formatMembers: formatMembers, parseKeywords: parseKeywords, searchUrl: searchUrl,
    mergeResults: mergeResults, filterResults: filterResults, sortResults: sortResults, noAccent: noAccent,
    clusterList: clusterList, saveToClusterList: saveToClusterList,
    JOIN_LABELS: JOIN_LABELS, STATE_LABELS: STATE_LABELS, PRIVACY_LABELS: PRIVACY_LABELS,
    countsTowardCap: countsTowardCap, parseAbout: parseAbout, parseRelAge: parseRelAge, feedStats: feedStats,
    DEFAULT_WEIGHTS: DEFAULT_WEIGHTS, scoreGroup: scoreGroup, spamName: spamName, postHistoryFor: postHistoryFor, needsReview: needsReview, relevanceOf: relevanceOf, joinsToday: joinsToday, addsToList: addsToList, joinLogCsv: joinLogCsv,
    qualityFor: qualityFor, selectAutoJoin: selectAutoJoin, autoJoinSummary: autoJoinSummary
  };
  root.FBGPFinder = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
