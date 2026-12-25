/* "Kết bạn hàng loạt" – hàm thuần dùng chung cho service worker, bảng điều khiển và test (Node).
 *  - Đọc Google Sheet qua link xuất CSV, tự nhận cột (tên, UID/link, đã gửi), bỏ dòng đã đánh dấu.
 *  - Chuẩn hoá UID / link trang cá nhân, trạng thái từng người (theo UID – không bao giờ gửi 2 lần).
 *  - Cột kết quả để dán lại vào Sheet, xuất CSV, ước tính thời gian lượt chạy, lịch tự chạy mỗi ngày.
 *  - Ghi kết quả lại vào Sheet qua Google Apps Script web app (tuỳ chọn). */
(function (root) {
  'use strict';

  const MIN = 60000;
  const DAY = 24 * 60 * MIN;
  const STATUS = ['pending', 'sent', 'friends', 'no_button', 'error', 'skipped'];
  const STATUS_LABEL = {
    pending: 'Chưa gửi', sent: 'Đã gửi', friends: 'Đã là bạn', no_button: 'Không có nút kết bạn', error: 'Lỗi', skipped: 'Bỏ qua',
    sheet_done: 'Đã gửi (theo Sheet)', working: 'Đang gửi', cancelled: 'Chưa chạy', would_send: 'Sẽ gửi (chạy thử)'
  };

  // ------------------------------------------------------------ Google Sheet
  /** Link Google Sheet -> { id, gid } (gid mặc định '0'); null nếu không phải link Sheet. */
  function parseSheetUrl(url) {
    const s = String(url || '').trim();
    const m = /docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/.exec(s);
    if (!m) return null;
    const g = /[#?&]gid=(\d+)/.exec(s);
    return { id: m[1], gid: g ? g[1] : '0' };
  }
  // gviz trả CSV ngay trên docs.google.com (đã kiểm tra trên Sheet thật); /export chuyển hướng sang googleusercontent.com nên chỉ dùng dự phòng.
  function exportUrl(id, gid, now) {
    return 'https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&gid=' + encodeURIComponent(gid || '0') + '&cb=' + (now || Date.now());
  }
  function legacyExportUrl(id, gid, now) {
    return 'https://docs.google.com/spreadsheets/d/' + id + '/export?format=csv&gid=' + encodeURIComponent(gid || '0') + '&cb=' + (now || Date.now());
  }
  function sheetUrl(id, gid) { return 'https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=' + (gid || '0'); }
  const NEED_ACCESS = 'Không đọc được Google Sheet. Hãy mở Sheet đó trong Chrome (đã đăng nhập đúng tài khoản Google) rồi bấm “Tải lại từ Sheet”, ' +
    'hoặc chia sẻ Sheet ở chế độ “Bất kỳ ai có đường liên kết đều có thể xem”.';
  /** Phản hồi khi tải CSV -> thông báo lỗi tiếng Việt ('' = đọc được). */
  function sheetFetchError(status, finalUrl, contentType, text) {
    if (status === 401 || status === 403) return NEED_ACCESS;
    if (status === 404) return 'Không tìm thấy Sheet hoặc trang tính (gid) – kiểm tra lại đường liên kết.';
    if (status && status >= 400) return 'Google Sheet trả lỗi ' + status + ' – thử lại sau ít phút.';
    if (/accounts\.google\.com|ServiceLogin/i.test(finalUrl || '')) return NEED_ACCESS;
    if (/text\/html/i.test(contentType || '') || /^\s*<(!doctype|html)/i.test(text || '')) return NEED_ACCESS;
    return '';
  }

  // ------------------------------------------------------------ CSV
  /** CSV (RFC 4180: ngoặc kép, xuống dòng trong ô, CRLF, BOM) -> mảng dòng. */
  function parseCsv(text) {
    const s = String(text || '').replace(/^\ufeff/, '');
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"' && cell === '') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }
  function colLetter(i) { let s = ''; i = Number(i); for (i = i + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }
  function colIndex(letter) {
    const s = String(letter || '').trim().toUpperCase();
    if (!/^[A-Z]{1,3}$/.test(s)) return -1;
    let n = 0; for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }
  function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim(); }

  // ------------------------------------------------------------ cột & dòng
  const DEFAULT_MAP = { name: 0, uid: 4, done: 6 }; // A = Tên Profile, E = UID Profile, G = đã gửi
  /** Tự nhận cột theo tên tiêu đề -> { name, uid, done } (chỉ số cột, -1 = không có); null nếu không nhận ra gì. */
  function detectColumns(header) {
    const h = (header || []).map(fold);
    const find = function (pats, skip) {
      for (const p of pats) { const i = h.findIndex(function (x, k) { return skip.indexOf(k) < 0 && x && p.test(x); }); if (i >= 0) return i; }
      return -1;
    };
    const uid = find([/^uid\b/, /\buid\b/, /^id\b/, /\bid profile|profile id|facebook id|\bfb id\b/, /link|url|profile|trang ca nhan|facebook/], []);
    const done = find([/da gui|da ket ban|sent|done|hoan thanh|xong/, /trang thai|status|ket ban|ket qua/], [uid]);
    const name = find([/^ten\b|ho ten|ho va ten|\bname\b|ten profile|ten nick/], [uid, done]);
    if (uid < 0 && name < 0 && done < 0) return null;
    return { name: name, uid: uid, done: done };
  }
  /** Giá trị ô "đã gửi" coi là xong (TRUE / x / ✓ / 1 / đã gửi …). */
  function isDone(v) {
    const s = fold(v);
    if (!s) return false;
    return /^(true|x|v|1|yes|y|ok|co|done|sent|da gui|da ket ban|da|roi|xong)$/.test(s) || /^[✓✔☑]/.test(String(v).trim());
  }
  const RESERVED = /^(groups?|pages?|events?|watch|marketplace|gaming|reel|reels|stories|story\.php|photo|photo\.php|photos|video|videos|hashtag|search|friends|messages|notifications|settings|help|login|recover|privacy|policies|business|ads|share|sharer|l\.php|permalink\.php|home\.php|bookmarks|saved|fundraisers|people)$/i;
  /** UID / link trang cá nhân / tên người dùng -> { key, url, uid?, vanity? }; null nếu không hợp lệ. */
  function normalizeProfile(v) {
    let s = String(v == null ? '' : v).trim();
    if (!s) return null;
    if (/^\d{5,20}$/.test(s)) return { key: 'id:' + s, uid: s, url: 'https://www.facebook.com/profile.php?id=' + s };
    if (!/^https?:\/\//i.test(s) && /^(www\.|m\.|mbasic\.|web\.)?(facebook|fb)\.com\//i.test(s)) s = 'https://' + s;
    if (/^https?:\/\//i.test(s)) {
      let u;
      try { u = new URL(s); } catch (e) { return null; }
      if (!/(^|\.)(facebook\.com|fb\.com)$/i.test(u.hostname)) return null;
      const id = u.searchParams.get('id');
      if (/^\/profile\.php$/i.test(u.pathname)) return id && /^\d{5,20}$/.test(id) ? normalizeProfile(id) : null;
      const pid = /^\/people\/[^/]+\/(\d{5,20})\/?$/i.exec(u.pathname);
      if (pid) return normalizeProfile(pid[1]);
      const seg = u.pathname.split('/').filter(Boolean);
      if (seg.length !== 1 && !(seg.length === 2 && /^(about|photos|friends)$/i.test(seg[1]))) return null;
      return vanity(seg[0]);
    }
    return /^[a-z0-9.]{5,50}$/i.test(s) && /[a-z]/i.test(s) ? vanity(s) : null;
    function vanity(name) {
      if (!name || RESERVED.test(name) || !/^[a-z0-9.\-]{2,60}$/i.test(name)) return null;
      if (/^\d{5,20}$/.test(name)) return normalizeProfile(name);
      return { key: 'u:' + name.toLowerCase(), vanity: name, url: 'https://www.facebook.com/' + name };
    }
  }
  /** Dòng CSV -> danh sách người. o: { headerRow: true|false|'auto', map: { name, uid, done } (chỉ số cột hoặc chữ cột) }
   *  -> { map, header, hasHeader, people: [{ row, name, key, url, done }], invalid, dupes } (row = số dòng trên Sheet, bắt đầu 1). */
  function buildPeople(rows, o) {
    o = o || {};
    rows = (rows || []).filter(function (r) { return Array.isArray(r); });
    const first = rows[0] || [];
    const det = detectColumns(first);
    let hasHeader = o.headerRow === true || o.headerRow === false ? o.headerRow : !!det && !(first.some(function (c) { return normalizeProfile(c); }));
    const toIdx = function (v) { return typeof v === 'number' ? v : (v == null || v === '' ? -1 : (/^\d+$/.test(String(v)) ? Number(v) : colIndex(v))); };
    let map;
    if (o.map && toIdx(o.map.uid) >= 0) map = { name: toIdx(o.map.name), uid: toIdx(o.map.uid), done: toIdx(o.map.done) };
    else if (hasHeader && det && det.uid >= 0) map = det;
    else map = Object.assign({}, DEFAULT_MAP);
    const people = []; const seen = {}; let invalid = 0; let dupes = 0;
    rows.forEach(function (r, i) {
      if (i === 0 && hasHeader) return;
      if (!r.some(function (c) { return String(c || '').trim(); })) return;
      const p = normalizeProfile(r[map.uid]);
      if (!p) { invalid++; return; }
      if (seen[p.key]) { dupes++; return; }
      seen[p.key] = true;
      people.push({ row: i + 1, name: String(r[map.name] || '').trim().slice(0, 120), key: p.key, url: p.url, done: map.done >= 0 && isDone(r[map.done]) });
    });
    return { map: map, header: hasHeader ? first : null, hasHeader: hasHeader, people: people, invalid: invalid, dupes: dupes, lastRow: rows.length };
  }

  // ------------------------------------------------------------ trạng thái & số liệu
  /** Trạng thái hiển thị của 1 người: ưu tiên kết quả tiện ích đã ghi (theo UID), sau đó cột "đã gửi" của Sheet. */
  function statusOf(person, statusMap) {
    const r = statusMap && statusMap[person.key];
    if (r && r.status && r.status !== 'pending') return r.status;
    return person.done ? 'sheet_done' : 'pending';
  }
  /** Người còn cần gửi (chưa có kết quả, không đánh dấu ở Sheet; lỗi thì thử lại). */
  function needsSend(person, statusMap) {
    const st = statusOf(person, statusMap);
    return st === 'pending' || st === 'error' || st === 'cancelled';
  }
  function kpis(people, statusMap) {
    const k = { total: people.length, sent: 0, friends: 0, failed: 0, left: 0 };
    people.forEach(function (p) {
      const st = statusOf(p, statusMap);
      if (st === 'sent' || st === 'sheet_done') k.sent++;
      else if (st === 'friends') k.friends++;
      else if (st === 'no_button' || st === 'skipped') k.failed++;
      else k.left++;
    });
    return k;
  }
  /** Cột kết quả để dán vào cột "đã gửi" của Sheet: mỗi dòng Sheet (từ dòng dữ liệu đầu tiên tới dòng cuối) một giá trị TRUE / trống. */
  function resultColumn(list, statusMap) {
    const byRow = {};
    (list.people || []).forEach(function (p) {
      const st = statusOf(p, statusMap);
      byRow[p.row] = st === 'sent' || st === 'friends' || st === 'sheet_done' ? 'TRUE' : '';
    });
    const from = list.hasHeader ? 2 : 1;
    const to = Math.max(from - 1, list.lastRow || 0, ...(list.people || []).map(function (p) { return p.row; }));
    const out = [];
    for (let r = from; r <= to; r++) out.push(byRow[r] || '');
    return out.join('\n');
  }
  function sendCountSince(log, since) { return (log || []).filter(function (x) { return x.t >= since && x.status === 'sent'; }).length; }
  function weekCount(log, now) { return sendCountSince(log, (now == null ? Date.now() : now) - 7 * DAY); }
  /** Số lời mời tiện ích đã gửi mà chưa thấy được chấp nhận (gửi > 3 ngày, lần mở sau vẫn còn "Huỷ lời mời" hoặc chưa kiểm tra). */
  function pendingSent(statusMap, now) {
    now = now == null ? Date.now() : now;
    return Object.keys(statusMap || {}).filter(function (k) { const r = statusMap[k]; return r && r.status === 'sent' && now - (r.t || 0) > 3 * DAY; }).length;
  }

  // ------------------------------------------------------------ thời gian
  /** Ước tính thời gian 1 lượt n người (ms): khoảng chờ trung bình nhân + nghỉ giải lao + mở trang/đọc ~ (read + 12) giây mỗi người. */
  function estimateRunMs(eff, n) {
    if (!n) return 0;
    const g = eff.gaps.friend; const f = eff.friend;
    const gap = Math.sqrt(g[0] * g[1]) * (1 + (eff.longChance || 0) * 1);
    const breaks = eff.breaksOn ? Math.floor((n - 1) / ((f.breakEvery[0] + f.breakEvery[1]) / 2)) : 0;
    const per = (f.read[0] + f.read[1]) / 2 + 12;
    return Math.round(((n - 1) * gap + breaks * (f.breakLen[0] + f.breakLen[1]) / 2 + n * per) * 1000);
  }
  function fmtMinutes(ms) {
    const m = Math.max(1, Math.round(ms / MIN));
    if (m < 60) return m + ' phút';
    const h = Math.floor(m / 60); const r = m % 60;
    return h + ' giờ' + (r ? ' ' + r + ' phút' : '');
  }
  function parseHM(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return +m[1] * 60 + +m[2];
  }
  /** Danh sách khung giờ "9:00, 12:00, 15:00" -> ['09:00','12:00','15:00'] (sắp xếp, bỏ trùng/sai). */
  function parseSlots(text) {
    const out = [];
    String(text || '').split(/[,;\s]+/).forEach(function (x) {
      const v = parseHM(x);
      if (v == null) return;
      const s = (v < 600 ? '0' : '') + Math.floor(v / 60) + ':' + (v % 60 < 10 ? '0' : '') + (v % 60);
      if (out.indexOf(s) < 0) out.push(s);
    });
    return out.sort();
  }
  /** Lần tự chạy tiếp theo sau now: khung giờ gần nhất ± jitter phút (mặc định 15), luôn sau now ít nhất 1 phút. */
  function nextSlot(slots, now, rng, jitterMin) {
    rng = rng || Math.random;
    const j = (jitterMin == null ? 15 : jitterMin) * MIN;
    const list = (slots || []).map(parseHM).filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
    if (!list.length) return null;
    for (let d = 0; d < 3; d++) {
      for (const m of list) {
        const t = new Date(now); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + d); t.setMinutes(m);
        const at = t.getTime() + Math.round((rng() * 2 - 1) * j);
        if (at > now + MIN) return at;
      }
    }
    return null;
  }

  // ------------------------------------------------------------ ghi lại vào Sheet (Google Apps Script)
  const APPS_SCRIPT = [
    '// Tiện ích FB – ghi kết quả "Kết bạn hàng loạt" vào Sheet này',
    '// Triển khai: Triển khai > Tuỳ chọn triển khai mới > Ứng dụng web; Thực thi dưới dạng: Tôi; Ai có quyền truy cập: Bất kỳ ai.',
    'var TOKEN = \'\'; // (tuỳ chọn) đặt mã bí mật và nhập cùng mã ở tiện ích',
    '',
    'function doPost(e) {',
    '  var data = JSON.parse(e.postData.contents || \'{}\');',
    '  if (TOKEN && data.token !== TOKEN) return out({ ok: false, error: \'token\' });',
    '  var ss = SpreadsheetApp.getActiveSpreadsheet();',
    '  var sh = null;',
    '  if (data.gid !== undefined && data.gid !== null) {',
    '    sh = ss.getSheets().filter(function (s) { return String(s.getSheetId()) === String(data.gid); })[0] || null;',
    '  }',
    '  if (!sh && data.sheetName) sh = ss.getSheetByName(data.sheetName);',
    '  if (!sh) sh = ss.getSheets()[0];',
    '  if (data.ping) return out({ ok: true, sheet: sh.getName() });',
    '  var rows = data.rows || [];',
    '  var value = data.value === undefined ? true : data.value;',
    '  rows.forEach(function (r) {',
    '    sh.getRange(data.column + r).setValue(value);',
    '    if (data.noteColumn && data.notes && data.notes[r]) sh.getRange(data.noteColumn + r).setValue(data.notes[r]);',
    '  });',
    '  return out({ ok: true, updated: rows.length, sheet: sh.getName() });',
    '}',
    '',
    'function out(o) {',
    '  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);',
    '}'
  ].join('\n');
  function isWebAppUrl(url) { return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(String(url || '').trim()); }
  /** Nội dung gửi tới web app: đánh dấu các dòng (row số Sheet) ở cột column (chữ cột, mặc định G). */
  function writeBackPayload(o) {
    const p = { gid: o.gid == null ? '0' : String(o.gid), column: String(o.column || 'G').toUpperCase(), rows: (o.rows || []).map(Number).filter(function (r) { return r > 0; }), value: o.value === undefined ? true : o.value };
    if (o.noteColumn) { p.noteColumn = String(o.noteColumn).toUpperCase(); p.notes = o.notes || {}; }
    if (o.token) p.token = String(o.token);
    if (o.ping) p.ping = true;
    return p;
  }
  /** Gửi tới web app (fetchFn = fetch). -> { ok, updated?, sheet?, error? } (không ném lỗi). */
  async function writeBack(fetchFn, url, payload) {
    if (!isWebAppUrl(url)) return { ok: false, error: 'Đường liên kết web app không đúng (phải có dạng https://script.google.com/macros/s/…/exec).' };
    let resp;
    try {
      // text/plain: không cần "preflight" CORS; Apps Script vẫn đọc được e.postData.contents
      resp = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), redirect: 'follow', credentials: 'omit' });
    } catch (e) { return { ok: false, error: 'Không kết nối được web app: ' + (e && e.message || e) }; }
    const text = await resp.text().catch(function () { return ''; });
    let j = null;
    try { j = JSON.parse(text); } catch (e) { /* */ }
    if (!j) {
      if (/<html|accounts\.google\.com/i.test(text) || resp.status === 401 || resp.status === 403) {
        return { ok: false, error: 'Web app yêu cầu đăng nhập – khi triển khai hãy chọn “Ai có quyền truy cập: Bất kỳ ai”.' };
      }
      return { ok: false, error: 'Web app trả về nội dung lạ (mã ' + resp.status + ').' };
    }
    if (!j.ok) return { ok: false, error: j.error === 'token' ? 'Sai mã bí mật (TOKEN).' : ('Web app báo lỗi: ' + (j.error || 'không rõ')) };
    return { ok: true, updated: j.updated || 0, sheet: j.sheet || '' };
  }

  const api = {
    STATUS: STATUS, STATUS_LABEL: STATUS_LABEL, DEFAULT_MAP: DEFAULT_MAP, NEED_ACCESS: NEED_ACCESS, APPS_SCRIPT: APPS_SCRIPT,
    parseSheetUrl: parseSheetUrl, exportUrl: exportUrl, legacyExportUrl: legacyExportUrl, sheetUrl: sheetUrl, sheetFetchError: sheetFetchError,
    parseCsv: parseCsv, toCsv: toCsv, colLetter: colLetter, colIndex: colIndex, detectColumns: detectColumns, isDone: isDone,
    normalizeProfile: normalizeProfile, buildPeople: buildPeople,
    statusOf: statusOf, needsSend: needsSend, kpis: kpis, resultColumn: resultColumn, weekCount: weekCount, sendCountSince: sendCountSince, pendingSent: pendingSent,
    estimateRunMs: estimateRunMs, fmtMinutes: fmtMinutes, parseSlots: parseSlots, nextSlot: nextSlot,
    isWebAppUrl: isWebAppUrl, writeBackPayload: writeBackPayload, writeBack: writeBack
  };
  root.FBGPFriends = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
