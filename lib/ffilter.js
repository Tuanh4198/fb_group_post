/* "Lọc bạn bè" – hàm thuần: điều kiện lọc, gộp dữ liệu tương tác, tên lạ, ảnh mặc định, ước tính thời gian huỷ kết bạn, CSV.
 * Dùng chung cho service worker (importScripts), bảng điều khiển và Node test. */
(function (root) {
  'use strict';
  const CFG = root.FBGPFbApiConfig || (typeof require === 'function' ? require('./fbapi-config.js') : null);

  const GENDERS = ['MALE', 'FEMALE', 'NEUTER', 'UNKNOWN'];
  const GENDER_LABEL = { MALE: 'Nam', FEMALE: 'Nữ', NEUTER: 'Khác', UNKNOWN: 'Không rõ' };
  // thứ tự hiển thị; n = ngưỡng "nhỏ hơn"
  const FILTERS = [
    { key: 'noInteraction', label: 'Không tương tác', hint: 'cảm xúc + bình luận + tin nhắn = 0', inter: true },
    { key: 'fewReactions', label: 'Ít cảm xúc', n: 2, inter: true },
    { key: 'fewComments', label: 'Ít bình luận', n: 1, inter: true },
    { key: 'fewMessages', label: 'Ít nhắn tin', n: 5, inter: true },
    { key: 'fewTotal', label: 'Tổng tương tác', n: 3, inter: true },
    { key: 'locked', label: 'Bị khoá / vô hiệu hoá' },
    { key: 'strangeName', label: 'Tên có ký tự đặc biệt' },
    { key: 'noAvatar', label: 'Không có ảnh đại diện' },
    { key: 'gender', label: 'Giới tính', set: true },
    { key: 'fewMutual', label: 'Bạn chung', n: 3 }
  ];
  function defaults() {
    const o = {};
    FILTERS.forEach(function (f) { o[f.key] = { on: false }; if (f.n != null) o[f.key].n = f.n; if (f.set) o[f.key].values = ['UNKNOWN']; });
    o.noInteraction.on = true;
    return o;
  }
  function normalize(fl) {
    const d = defaults(); fl = fl && typeof fl === 'object' ? fl : {};
    FILTERS.forEach(function (f) {
      const x = fl[f.key] || {};
      d[f.key].on = x.on == null ? d[f.key].on : !!x.on;
      if (f.n != null) { const n = Math.round(Number(x.n)); d[f.key].n = n >= 1 && n <= 100000 ? n : f.n; }
      if (f.set && Array.isArray(x.values)) d[f.key].values = x.values.filter(function (g) { return GENDERS.indexOf(g) >= 0; });
    });
    return d;
  }
  function anyOn(fl) { return FILTERS.some(function (f) { return fl[f.key] && fl[f.key].on; }); }
  function needsInteractions(fl) { return FILTERS.some(function (f) { return f.inter && fl[f.key] && fl[f.key].on; }); }

  // ------------------------------------------------------------ thuộc tính bạn bè
  /** Tài khoản còn hoạt động: không phải restrictedUserNode (dấu hiệu chính), có link trang cá nhân và có dòng phụ (bạn chung…) – tài khoản khoá/vô hiệu hoá thiếu cả hai. */
  function isActive(f) { return !!f && !f.restricted && uidOf(f) === String(f.id) && f.url != null && !!f.hasSubtitle; }
  function hasAvatar(f, markers) {
    const u = String(f && f.image || '');
    if (!u) return false;
    return !(markers || (CFG && CFG.defaultAvatarMarkers) || []).some(function (m) { return u.indexOf(m) >= 0; });
  }
  const MATH = /[\u{1D400}-\u{1D7FF}\u{FF01}-\u{FF5E}\u24B6-\u24E9\u{1F130}-\u{1F189}\u{1F1E6}-\u{1F1FF}]/u;
  /** Tên có ký tự đặc biệt: biểu tượng, emoji, chữ số, chữ "kiểu" (𝓝𝓰𝓾𝔂𝓮𝓷, Ｆｕｌｌ), chồng dấu (zalgo). */
  function strangeName(name) {
    const s = String(name || '').normalize('NFC').trim();
    if (!s) return false;
    if (/[^\p{L}\p{M}\s'’.\-]/u.test(s)) return true;
    if (MATH.test(s)) return true;
    if ((s.match(/\p{M}/gu) || []).length >= 3) return true;
    return false;
  }
  function genderOf(f) { return GENDERS.indexOf(f && f.gender) >= 0 ? f.gender : 'UNKNOWN'; }

  // ------------------------------------------------------------ tương tác
  /** inter: { at, posts, messagesOk, map: { id: { r, c, m } } } */
  function emptyInter() { return { at: null, posts: 0, messagesOk: false, map: {} }; }
  function bump(inter, id, k, n) {
    id = String(id);
    const e = inter.map[id] || (inter.map[id] = { r: 0, c: 0, m: 0 });
    e[k] += n == null ? 1 : n;
  }
  /** Cảm xúc: mỗi người tối đa 1 lần / bài. Bình luận: đếm từng bình luận. */
  function addPost(inter, reactorIds, commenterIds) {
    const seen = {};
    (reactorIds || []).forEach(function (id) { if (!seen[id]) { seen[id] = 1; bump(inter, id, 'r'); } });
    (commenterIds || []).forEach(function (id) { bump(inter, id, 'c'); });
    inter.posts++;
  }
  function setMessages(inter, counts) {
    Object.keys(inter.map).forEach(function (id) { inter.map[id].m = 0; });
    Object.keys(counts || {}).forEach(function (id) { bump(inter, id, 'm', Number(counts[id]) || 0); });
    inter.messagesOk = true;
  }
  function interOf(inter, id) {
    if (!inter || !inter.at) return null;
    const e = inter.map && inter.map[String(id)] || { r: 0, c: 0, m: 0 };
    return { r: e.r, c: e.c, m: e.m, total: e.r + e.c + e.m };
  }

  // ------------------------------------------------------------ lọc
  /** Bạn bè thoả MỌI điều kiện đang bật. Điều kiện tương tác chỉ áp dụng cho tài khoản còn hoạt động. */
  function matches(f, fl, inter, markers) {
    if (!f || f.removedAt) return false;
    const on = function (k) { return fl[k] && fl[k].on; };
    if (needsInteractions(fl)) {
      if (!isActive(f)) return false;
      const x = interOf(inter, f.id);
      if (!x) return false;
      if (on('noInteraction') && x.total !== 0) return false;
      if (on('fewReactions') && !(x.r < fl.fewReactions.n)) return false;
      if (on('fewComments') && !(x.c < fl.fewComments.n)) return false;
      if (on('fewMessages') && !(x.m < fl.fewMessages.n)) return false;
      if (on('fewTotal') && !(x.total < fl.fewTotal.n)) return false;
    }
    if (on('locked') && isActive(f)) return false;
    if (on('strangeName') && !strangeName(f.name)) return false;
    if (on('noAvatar') && hasAvatar(f, markers)) return false;
    if (on('gender') && (fl.gender.values || []).indexOf(genderOf(f)) < 0) return false;
    if (on('fewMutual') && !(f.mutual != null && f.mutual < fl.fewMutual.n)) return false;
    return true;
  }
  function apply(friends, fl, inter, markers) {
    fl = normalize(fl);
    if (!anyOn(fl)) return [];
    return (friends || []).filter(function (f) { return matches(f, fl, inter, markers); });
  }
  function summary(fl) {
    fl = normalize(fl);
    const parts = [];
    FILTERS.forEach(function (f) {
      const x = fl[f.key];
      if (!x.on) return;
      if (f.key === 'noInteraction') parts.push('không tương tác');
      else if (f.set) parts.push('giới tính ' + (x.values.length ? x.values.map(function (g) { return GENDER_LABEL[g]; }).join('/') : '—'));
      else if (f.n != null) parts.push(f.label.toLowerCase() + ' < ' + x.n);
      else parts.push(f.label.toLowerCase());
    });
    return parts.join(', ') || 'không có điều kiện';
  }
  function search(list, q) {
    q = String(q || '').trim().toLowerCase().normalize('NFC');
    if (!q) return list;
    return list.filter(function (f) { return String(f.name || '').toLowerCase().normalize('NFC').indexOf(q) >= 0 || String(f.id).indexOf(q) >= 0; });
  }
  function flags(f, inter, markers) {
    const out = [];
    if (!isActive(f)) out.push('Bị khoá');
    if (!hasAvatar(f, markers)) out.push('Không ảnh');
    if (strangeName(f.name)) out.push('Tên lạ');
    return out;
  }

  // ------------------------------------------------------------ huỷ kết bạn: ước tính
  function estimateMs(eff, n) {
    if (!n) return 0;
    const g = (eff && eff.gaps && eff.gaps.unfriend) || [60, 180];
    const avg = Math.sqrt(g[0] * g[1]) * 1000 * (1 + (eff.longChance || 0) * 1);
    let ms = avg * Math.max(0, n - 1) + n * 4000;
    if (eff.breaksOn && eff.breakEvery) {
      const every = (eff.breakEvery[0] + eff.breakEvery[1]) / 2;
      const len = (eff.breakLen[0] + eff.breakLen[1]) / 2 * 1000;
      ms += Math.floor(Math.max(0, n - 1) / every) * (len - avg);
    }
    return Math.round(ms);
  }
  function fmtDuration(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    if (m < 60) return m + ' phút';
    const h = Math.floor(m / 60); const r = m % 60;
    return h + ' giờ' + (r ? ' ' + r + ' phút' : '');
  }
  function toCsv(rows) {
    return '\ufeff' + rows.map(function (r) {
      return r.map(function (v) { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    }).join('\r\n');
  }
  /** id số của bạn bè (giải mã id base64 "restrictedUserNode<uid>" của tài khoản bị khoá trong dữ liệu cũ). */
  function uidOf(f) {
    const id = String(f && f.id != null ? f.id : (f || ''));
    if (/^\d+$/.test(id) || id.length < 16) return id;
    let d = '';
    try { d = typeof atob === 'function' ? atob(id) : Buffer.from(id, 'base64').toString('binary'); } catch (e) { return id; }
    const m = /^restrictedUserNode\D*(\d{5,})/.exec(d);
    return m ? m[1] : id;
  }
  function profileUrl(f) { return f && f.url ? f.url : 'https://www.facebook.com/profile.php?id=' + encodeURIComponent(uidOf(f)); }
  function weekCount(log, now) {
    return (log || []).filter(function (e) { return e.status === 'removed' && !e.dry && now - e.t < 7 * 864e5; }).length;
  }

  const api = { GENDERS: GENDERS, GENDER_LABEL: GENDER_LABEL, FILTERS: FILTERS, defaults: defaults, normalize: normalize, anyOn: anyOn, needsInteractions: needsInteractions,
    isActive: isActive, hasAvatar: hasAvatar, strangeName: strangeName, genderOf: genderOf,
    emptyInter: emptyInter, addPost: addPost, setMessages: setMessages, interOf: interOf,
    matches: matches, apply: apply, summary: summary, search: search, flags: flags,
    estimateMs: estimateMs, fmtDuration: fmtDuration, toCsv: toCsv, profileUrl: profileUrl, uidOf: uidOf, weekCount: weekCount };
  root.FBGPFFilter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
