/* Hàm dùng chung: spintax, chuẩn hoá URL nhóm, tiện ích.
 * Dùng được trong service worker (importScripts), trang dashboard và Node (test). */
(function (root) {
  'use strict';

  const LB = '\u0000LB\u0000';
  const RB = '\u0000RB\u0000';

  /** Giải spintax {a|b|c}, hỗ trợ lồng nhau {a|{b|c}}.
   *  Ngoặc không chứa "|" (vd {ten}) được giữ nguyên. */
  function resolveSpintax(text, rng) {
    rng = rng || Math.random;
    if (typeof text !== 'string' || text.indexOf('{') < 0) return text || '';
    const re = /\{([^{}]*)\}/;
    let out = text;
    let guard = 0;
    while (re.test(out) && guard++ < 100000) {
      out = out.replace(re, function (_m, inner) {
        if (inner.indexOf('|') < 0) return LB + inner + RB;
        const opts = inner.split('|');
        return opts[Math.floor(rng() * opts.length)];
      });
    }
    return out.split(LB).join('{').split(RB).join('}');
  }

  /** Đếm số biến thể (xấp xỉ, giới hạn 1e9) để hiển thị cho người dùng. */
  function countSpintaxVariants(text) {
    if (!text) return 1;
    let s = text;
    const re = /\{([^{}]*)\}/;
    const counts = [];
    let guard = 0;
    while (re.test(s) && guard++ < 100000) {
      s = s.replace(re, function (_m, inner) {
        if (inner.indexOf('|') < 0) return LB + inner + RB;
        // các lựa chọn có thể chứa token \u0001<n>\u0001 của nhóm con
        const opts = inner.split('|');
        let total = 0;
        opts.forEach(function (o) {
          let c = 1;
          o.replace(/\u0001(\d+)\u0001/g, function (_x, n) { c *= counts[+n]; return ''; });
          total += c;
        });
        counts.push(Math.min(total, 1e9));
        return '\u0001' + (counts.length - 1) + '\u0001';
      });
    }
    let result = 1;
    s.replace(/\u0001(\d+)\u0001/g, function (_x, n) { result *= counts[+n]; return ''; });
    return Math.min(result, 1e9);
  }

  /** Chuẩn hoá URL / ID nhóm -> { id, url } hoặc null nếu không hợp lệ. */
  function normalizeGroupUrl(input) {
    if (input == null) return null;
    let s = String(input).trim();
    if (!s) return null;
    s = s.replace(/^["'<\s]+|["'>\s]+$/g, '');
    if (/^\d{5,}$/.test(s)) return mk(s);
    if (/^(www\.|m\.|web\.|mbasic\.)?(facebook|fb)\.com\//i.test(s)) s = 'https://' + s;
    if (/^https?:\/\//i.test(s)) {
      let u;
      try { u = new URL(s); } catch (e) { return null; }
      if (!/(^|\.)(facebook\.com|fb\.com)$/i.test(u.hostname)) return null;
      const m = u.pathname.match(/^\/groups\/([^\/?#]+)/i);
      if (!m) return null;
      const id = decodeURIComponent(m[1]);
      if (!/^[A-Za-z0-9._-]+$/.test(id)) return null;
      if (/^(feed|discover|joins|create|notifications|search)$/i.test(id)) return null;
      return mk(id);
    }
    // tên rút gọn (vanity) của nhóm, vd "batdongsanhanoi"
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{2,}$/.test(s) && !/\./.test(s.slice(-4))) return mk(s);
    return null;

    function mk(id) { return { id: id, url: 'https://www.facebook.com/groups/' + id + '/' }; }
  }

  /** Phân tích textarea danh sách nhóm: mỗi dòng "url hoặc id | ghi chú".
   *  Bỏ dòng trống và dòng bắt đầu bằng #. Loại trùng theo id. */
  function parseGroupLines(text) {
    const groups = [];
    const invalid = [];
    const seen = Object.create(null);
    let duplicates = 0;
    String(text || '').split(/\r?\n/).forEach(function (line, i) {
      const raw = line.trim();
      if (!raw || raw.charAt(0) === '#') return;
      const pipe = raw.indexOf('|');
      const left = pipe >= 0 ? raw.slice(0, pipe).trim() : raw;
      const note = pipe >= 0 ? raw.slice(pipe + 1).trim() : '';
      const g = normalizeGroupUrl(left);
      if (!g) { invalid.push({ lineNo: i + 1, line: raw }); return; }
      const key = g.id.toLowerCase();
      if (seen[key]) { duplicates++; return; }
      seen[key] = true;
      groups.push({ id: g.id, url: g.url, note: note });
    });
    return { groups: groups, invalid: invalid, duplicates: duplicates };
  }

  // ------------------------------------------------------------ quản lý danh sách nhóm
  /** Khoá so khớp nhóm: id/vanity đã chuẩn hoá, không phân biệt hoa thường.
   *  www/m/web/fb.com, đường dẫn phụ, query… đều quy về cùng một khoá. */
  function groupKey(g) {
    if (g == null) return '';
    if (typeof g === 'string') { const n = normalizeGroupUrl(g); return n ? n.id.toLowerCase() : ''; }
    if (g.id != null && String(g.id)) return String(g.id).toLowerCase();
    const n = normalizeGroupUrl(g.url);
    return n ? n.id.toLowerCase() : '';
  }

  /** Danh sách nhóm -> văn bản "url | ghi chú" (trường raw, giữ tương thích bản cũ/sao lưu). */
  function groupsToRaw(groups) {
    return (groups || []).map(function (g) {
      const note = String(g.note || '').replace(/[\r\n]+/g, ' ').trim();
      return g.url + (note ? ' | ' + note : '');
    }).join('\n');
  }

  /** Bản đồ khoá nhóm -> các danh sách KHÁC chứa nhóm đó: { key: [{ id, name }] }. */
  function groupListIndex(lists, excludeListId) {
    const idx = Object.create(null);
    (lists || []).forEach(function (l) {
      if (!l || l.id === excludeListId) return;
      const seen = Object.create(null);
      (l.groups || []).forEach(function (g) {
        const k = groupKey(g);
        if (!k || seen[k]) return;
        seen[k] = true;
        (idx[k] = idx[k] || []).push({ id: l.id, name: l.name || '' });
      });
    });
    return idx;
  }

  /** Lập kế hoạch thêm nhóm từ văn bản dán vào một danh sách.
   *  - bỏ dòng trùng trong chính nội dung dán (skippedInput)
   *  - bỏ nhóm đã có trong danh sách hiện tại (skippedExisting)
   *  - nhóm có trong danh sách KHÁC vẫn được thêm, kèm crossLists để hiện nhãn
   *  Trả về { added, skippedInput, skippedExisting, invalid, crossCount }. */
  function planGroupAdd(text, existingGroups, otherLists, excludeListId) {
    const parsedSeen = Object.create(null);
    const existing = Object.create(null);
    (existingGroups || []).forEach(function (g, i) {
      const k = groupKey(g);
      if (k && !(k in existing)) existing[k] = i;
    });
    const cross = groupListIndex(otherLists, excludeListId);
    const out = { added: [], skippedInput: [], skippedExisting: [], invalid: [], crossCount: 0 };
    String(text || '').split(/\r?\n/).forEach(function (line, i) {
      const raw = line.trim();
      if (!raw || raw.charAt(0) === '#') return;
      const pipe = raw.indexOf('|');
      const left = pipe >= 0 ? raw.slice(0, pipe).trim() : raw;
      const note = pipe >= 0 ? raw.slice(pipe + 1).trim() : '';
      const g = normalizeGroupUrl(left);
      if (!g) { out.invalid.push({ lineNo: i + 1, line: raw }); return; }
      const k = g.id.toLowerCase();
      if (k in existing) {
        const ex = existingGroups[existing[k]] || {};
        out.skippedExisting.push({ lineNo: i + 1, line: raw, id: g.id, existingNote: ex.note || '' });
        return;
      }
      if (parsedSeen[k]) { out.skippedInput.push({ lineNo: i + 1, line: raw, id: g.id }); return; }
      parsedSeen[k] = true;
      const item = { id: g.id, url: g.url, note: note, lineNo: i + 1, line: raw, crossLists: cross[k] || [] };
      if (item.crossLists.length) out.crossCount++;
      out.added.push(item);
    });
    return out;
  }

  /** Chỉ số các dòng trong `groups` nên chọn sẵn khi người dùng bấm
   *  "Xóa các nhóm trùng giữa các danh sách": nhóm có trong danh sách khác,
   *  và các bản lặp (từ lần xuất hiện thứ 2) trong chính danh sách. KHÔNG xoá gì. */
  function duplicateRowIndexes(groups, otherLists, excludeListId) {
    const cross = groupListIndex(otherLists, excludeListId);
    const seen = Object.create(null);
    const out = [];
    (groups || []).forEach(function (g, i) {
      const k = groupKey(g);
      if (!k) return;
      if (seen[k] || cross[k]) out.push(i);
      seen[k] = true;
    });
    return out;
  }

  /** Chuẩn hoá dữ liệu danh sách nhóm đã lưu (bản cũ chỉ có raw, thiếu url…).
   *  Không bao giờ xoá nhóm hợp lệ. Trả về { lists, changed }. */
  function migrateGroupLists(lists) {
    let changed = false;
    const out = (Array.isArray(lists) ? lists : []).filter(function (l) {
      if (l && typeof l === 'object') return true;
      changed = true;
      return false;
    }).map(function (l) {
      const nl = Object.assign({}, l);
      if (!nl.id) { nl.id = uid('gl_'); changed = true; }
      if (typeof nl.name !== 'string') { nl.name = String(nl.name || 'Danh sách'); changed = true; }
      if (!Array.isArray(nl.groups)) {
        nl.groups = parseGroupLines(nl.raw || '').groups;
        changed = true;
      }
      nl.groups = nl.groups.map(function (g) {
        if (typeof g === 'string') g = { url: g };
        if (!g || typeof g !== 'object') { changed = true; return null; }
        const n = normalizeGroupUrl(g.url || g.id);
        if (!n) {
          if (g.id && g.url) return g; // giữ nguyên nếu không nhận ra
          changed = true; return null;
        }
        const ng = Object.assign({}, g, { id: g.id ? String(g.id) : n.id, url: g.url || n.url, note: typeof g.note === 'string' ? g.note : String(g.note || '') });
        if (ng.id !== g.id || ng.url !== g.url || ng.note !== g.note) changed = true;
        return ng;
      }).filter(Boolean);
      if (typeof nl.raw !== 'string') { nl.raw = groupsToRaw(nl.groups); changed = true; }
      return nl;
    });
    return { lists: out, changed: changed };
  }

  // ------------------------------------------------------------ ngày, chờ, chờ duyệt
  /** Ngày theo giờ máy: "YYYY-MM-DD". */
  function localDate(ts) {
    const d = new Date(ts == null ? Date.now() : ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function addDays(dateStr, n) {
    const p = String(dateStr).split('-').map(Number);
    const d = new Date(p[0], p[1] - 1, p[2] + n, 12);
    return localDate(d.getTime());
  }
  function formatDateVi(dateStr) {
    const p = String(dateStr || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(dateStr || '');
  }

  /** Tiến độ khoảng chờ giữa 2 nhóm (tôn trọng trạng thái tạm dừng).
   *  -> null hoặc { remainSec, totalSec, elapsedSec, frac (0..1), paused } */
  function waitProgress(s, now) {
    if (!s || s.phase !== 'waiting' || !s.nextAt) return null;
    if (s.status !== 'running' && s.status !== 'paused') return null;
    now = now == null ? Date.now() : now;
    const paused = s.status === 'paused';
    const ref = paused && s.pausedAt ? s.pausedAt : now;
    const remain = Math.max(0, s.nextAt - ref);
    const total = Math.max(remain, Number(s.waitTotal) || remain, 1);
    return {
      remainSec: Math.ceil(remain / 1000), totalSec: Math.round(total / 1000),
      elapsedSec: Math.round((total - remain) / 1000), frac: Math.min(1, Math.max(0, (total - remain) / total)), paused: paused,
      kind: s.waitKind || 'gap', nextAt: s.nextAt, reason: s.waitReason || ''
    };
  }
  /** Nhãn khoảng chờ. Nghỉ giải lao / ngoài giờ / giãn cách (lib/pacing.js) có nhãn riêng:
   *  "Đang nghỉ giải lao 12:34", "Ngoài giờ hoạt động – tiếp tục lúc 7:42"… noun: "nhóm tiếp theo" | "mục tiếp theo". */
  function waitLabel(w, noun) {
    if (!w) return '';
    noun = noun || 'nhóm tiếp theo';
    const mmss = Math.floor(w.remainSec / 60) + ':' + pad(w.remainSec % 60);
    const at = w.nextAt ? new Date(w.nextAt) : null;
    const clock = at ? at.getHours() + ':' + pad(at.getMinutes()) : '';
    let special = '';
    if (w.kind === 'break') special = 'Đang nghỉ giải lao ' + mmss;
    else if (w.kind === 'hours') special = 'Ngoài giờ hoạt động – tiếp tục lúc ' + clock;
    else if (w.kind === 'cooldown') special = 'Giãn cách giữa các lượt – bắt đầu lúc ' + clock + (w.reason ? ' (' + w.reason + ')' : '');
    else if (w.kind === 'spread') special = 'Giãn nhịp vì sắp chạm giới hạn ngày – còn ' + mmss;
    if (special) return (w.paused ? '⏸ Tạm dừng – ' : '') + special;
    return (w.paused ? '⏸ Tạm dừng – còn ' : 'Chờ ') + w.remainSec + 's / ' + w.totalSec + 's trước ' + noun;
  }

  /** Các nhóm "chờ duyệt" trong 1 lượt. */
  function pendingGroups(items) {
    return (items || []).filter(function (i) { return i && i.status === 'pending_approval'; })
      .map(function (i) { return { id: i.id, url: i.url, note: i.note || '', list: i.list || '', time: i.time || null }; });
  }
  function pendingSummaryText(list) {
    return (list || []).map(function (g) {
      return (g.note ? g.note + ' – ' : '') + g.url + (g.time ? ' (' + formatTime(g.time) + ')' : '');
    }).join('\n');
  }

  // ------------------------------------------------------------ chu kỳ đăng (đăng tiếp phần còn lại)
  // postCycles: { [listId]: { mode: 'day'|'all', key, startedAt, posted: { [groupKey]: { status, time } } } }
  // mode "day": mỗi ngày là 1 chu kỳ; "all": đến khi người dùng bấm "Bắt đầu lại chu kỳ".
  function cycleKeyFor(mode, entry, now) {
    if (mode === 'all') return entry && entry.mode === 'all' && entry.key ? entry.key : 'all-' + localDate(now);
    return localDate(now);
  }
  function cycleEntry(cycles, listId, mode, now) {
    const e = cycles && cycles[listId];
    const key = cycleKeyFor(mode, e, now);
    if (e && e.key === key && e.mode === (mode === 'all' ? 'all' : 'day')) return e;
    return { mode: mode === 'all' ? 'all' : 'day', key: key, startedAt: now == null ? Date.now() : now, posted: {} };
  }
  /** Ghi nhận kết quả: thành công/chờ duyệt = đã đăng; lỗi/bỏ qua = chưa đăng (lượt sau thử lại). */
  function cycleRecord(cycles, listIds, gkey, status, time, mode) {
    const out = Object.assign({}, cycles || {});
    const posted = status === 'success' || status === 'pending_approval';
    (listIds || []).forEach(function (lid) {
      if (!lid) return;
      const e = cycleEntry(out, lid, mode, time);
      const ne = Object.assign({}, e, { posted: Object.assign({}, e.posted) });
      if (posted) ne.posted[gkey] = { status: status, time: time };
      else delete ne.posted[gkey];
      out[lid] = ne;
    });
    return out;
  }
  function cyclePostedSet(cycles, listId, mode, now) {
    return cycleEntry(cycles, listId, mode, now).posted || {};
  }
  /** Bắt đầu lại chu kỳ cho các danh sách. */
  function cycleReset(cycles, listIds, mode, now) {
    const out = Object.assign({}, cycles || {});
    now = now == null ? Date.now() : now;
    (listIds || []).forEach(function (lid) {
      out[lid] = { mode: mode === 'all' ? 'all' : 'day', key: mode === 'all' ? 'all-' + now : localDate(now), startedAt: now, resetAt: now, posted: {} };
    });
    return out;
  }

  function startOfDay(ts) {
    const d = new Date(ts == null ? Date.now() : ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  /** Bù dữ liệu chu kỳ cho các lượt chạy trước v1.2.0 (chưa ghi postCycles):
   *  đọc kết quả HÔM NAY trong lịch sử + lượt gần nhất, lấy kết quả mới nhất của từng nhóm:
   *  Thành công / Chờ duyệt = đã đăng; Lỗi = chưa đăng. Không ghi đè dữ liệu đã có,
   *  bỏ qua kết quả trước lần "Bắt đầu lại chu kỳ". Gọi nhiều lần vẫn cho cùng kết quả.
   *  runs: [{ runId, items: [{ id, listIds?, status, time }] }] -> { cycles, changed, added } */
  function cycleBackfill(cycles, lists, runs, mode, now) {
    now = now == null ? Date.now() : now;
    mode = mode === 'all' ? 'all' : 'day';
    const day0 = startOfDay(now);
    const byGroup = Object.create(null);
    const listIds = Object.create(null);
    (lists || []).forEach(function (l) {
      if (!l || !l.id) return;
      listIds[l.id] = true;
      (l.groups || []).forEach(function (g) {
        const k = groupKey(g);
        if (!k) return;
        const arr = byGroup[k] || (byGroup[k] = []);
        if (arr.indexOf(l.id) < 0) arr.push(l.id);
      });
    });
    const latest = Object.create(null);
    const seenRun = Object.create(null);
    (runs || []).forEach(function (r) {
      if (!r || !Array.isArray(r.items)) return;
      if (r.runId) { if (seenRun[r.runId]) return; seenRun[r.runId] = true; }
      r.items.forEach(function (it) {
        if (!it || !it.time || it.time < day0 || it.time > now + 60000) return;
        if (['success', 'pending_approval', 'error'].indexOf(it.status) < 0) return;
        const k = String(it.id || '').toLowerCase();
        if (!k) return;
        const ids = (byGroup[k] || []).slice();
        (it.listIds || []).forEach(function (lid) { if (listIds[lid] && ids.indexOf(lid) < 0) ids.push(lid); });
        const prev = latest[k];
        if (prev && prev.time > it.time) { ids.forEach(function (lid) { if (prev.lists.indexOf(lid) < 0) prev.lists.push(lid); }); return; }
        if (prev) prev.lists.forEach(function (lid) { if (ids.indexOf(lid) < 0) ids.push(lid); });
        latest[k] = { status: it.status, time: it.time, lists: ids };
      });
    });
    const out = Object.assign({}, cycles || {});
    let added = 0;
    Object.keys(latest).forEach(function (k) {
      const ev = latest[k];
      if (ev.status !== 'success' && ev.status !== 'pending_approval') return;
      ev.lists.forEach(function (lid) {
        const e = cycleEntry(out, lid, mode, now);
        const bound = Math.max(day0, Number(e.resetAt) || 0);
        if (ev.time < bound || (e.posted && e.posted[k])) return;
        const ne = Object.assign({}, e, { posted: Object.assign({}, e.posted) });
        ne.posted[k] = { status: ev.status, time: ev.time, backfill: true };
        out[lid] = ne;
        added++;
      });
    });
    return { cycles: added ? out : (cycles || {}), changed: added > 0, added: added };
  }
  /** Bù "lần đăng cuối" theo nhóm từ lịch sử (lượt chạy trên bản cũ). -> { last, changed } */
  function lastPostBackfill(last, runs) {
    const out = Object.assign({}, last || {});
    let changed = false;
    (runs || []).forEach(function (r) {
      ((r && r.items) || []).forEach(function (it) {
        if (!it || !it.time || ['success', 'pending_approval', 'error'].indexOf(it.status) < 0) return;
        const k = String(it.id || '').toLowerCase();
        if (!k || (out[k] && out[k].time >= it.time)) return;
        out[k] = { status: it.status, time: it.time };
        changed = true;
      });
    });
    return { last: changed ? out : (last || {}), changed: changed };
  }

  // ------------------------------------------------------------ bài theo ngày
  /** Xoá bản nháp "bài theo ngày" cũ hơn `days` ngày. -> { posts, removedImageIds, removedDates } */
  function pruneDailyPosts(posts, today, days) {
    const cutoff = addDays(today || localDate(), -(days == null ? 30 : days));
    const out = {};
    const removedImageIds = [];
    const removedDates = [];
    Object.keys(posts || {}).forEach(function (d) {
      const p = posts[d];
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= cutoff) out[d] = p;
      else { removedDates.push(d); ((p && p.imageIds) || []).forEach(function (id) { removedImageIds.push(id); }); }
    });
    return { posts: out, removedImageIds: removedImageIds, removedDates: removedDates };
  }

  function randInt(min, max, rng) {
    rng = rng || Math.random;
    min = Math.ceil(Number(min)); max = Math.floor(Number(max));
    if (!isFinite(min)) min = 0;
    if (!isFinite(max) || max < min) max = min;
    return min + Math.floor(rng() * (max - min + 1));
  }

  function shuffle(arr, rng) {
    rng = rng || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function uid(prefix) {
    return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function csvCell(v) {
    const s = v == null ? '' : String(v);
    return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** rows: mảng mảng. Có BOM để Excel đọc đúng tiếng Việt. */
  function toCSV(rows) {
    return '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + ' ' +
      pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  // ---------------------------------------------------------------- ghi chú của lượt chạy (runState.notes)
  // Mỗi ghi chú: { code, text, kind, at }. kind 'pause' = ghi chú tạm thời gắn với trạng thái Tạm dừng
  // (cửa sổ bị đóng, trình duyệt khởi động lại…) – chỉ hiển thị/giữ lại khi lượt chạy đang Tạm dừng.
  // runState.note (chuỗi nối bằng ' | ') vẫn được giữ làm bản tóm tắt cho lịch sử/thông báo, luôn suy ra từ notes.
  const NOTE_SEP = ' | ';
  const RUN_NOTE_DEFS = {
    window_closed: { kind: 'pause', prefix: 'Cửa sổ đăng bài đã bị đóng' },
    browser_restart: { kind: 'pause', prefix: 'Trình duyệt khởi động lại' }
  };
  function noteCodeFromText(text) {
    const t = String(text || '');
    for (const code in RUN_NOTE_DEFS) if (t.indexOf(RUN_NOTE_DEFS[code].prefix) === 0) return code;
    return '';
  }
  function noteActiveFor(n, status) { return n.kind !== 'pause' || status === 'paused'; }
  /** Chuẩn hoá ghi chú của runState (hàm thuần, không sửa s): đọc s.notes hoặc tách chuỗi cũ s.note (' | '),
   *  bỏ trùng, gán code/kind, và bỏ ghi chú tạm dừng nếu lượt chạy không còn Tạm dừng. */
  function runNotes(s) {
    if (!s) return [];
    let src;
    if (Array.isArray(s.notes)) src = s.notes;
    else src = String(s.note || '').split(NOTE_SEP).map(function (t) { return { text: t }; });
    const out = [];
    const seen = {};
    src.forEach(function (n) {
      if (!n) return;
      const text = String(n.text || '').trim();
      if (!text) return;
      const code = n.code || noteCodeFromText(text);
      const def = RUN_NOTE_DEFS[code];
      const kind = n.kind || (def ? def.kind : 'error');
      const key = code || ('t:' + text);
      if (seen[key]) return;
      seen[key] = true;
      const at = n.at || (kind === 'pause' && !Array.isArray(s.notes) ? (s.pausedAt || null) : null);
      out.push({ code: code, text: text, kind: kind, at: at });
    });
    return out.filter(function (n) { return noteActiveFor(n, s.status); });
  }
  function notesSummary(notes) { return notes.map(function (n) { return n.text; }).join(NOTE_SEP); }
  /** Di trú/làm sạch ghi chú ngay trên s (s.notes có cấu trúc + s.note tóm tắt). Trả về true nếu có thay đổi. */
  function migrateRunNotes(s) {
    if (!s) return false;
    const notes = runNotes(s);
    const note = notesSummary(notes);
    const changed = !Array.isArray(s.notes) || JSON.stringify(s.notes) !== JSON.stringify(notes) || (s.note || '') !== note;
    s.notes = notes;
    s.note = note;
    return changed;
  }
  /** Thêm ghi chú (không lặp: cùng code hoặc cùng nội dung thì chỉ cập nhật thời gian). */
  function addRunNote(s, text, code, now) {
    if (!s || !text) return;
    const notes = runNotes(s);
    code = code || noteCodeFromText(text);
    const def = RUN_NOTE_DEFS[code];
    const ex = notes.filter(function (n) { return code ? n.code === code : n.text === text; })[0];
    if (ex) { ex.text = text; ex.at = now || Date.now(); }
    else notes.push({ code: code, text: String(text), kind: def ? def.kind : 'error', at: now || Date.now() });
    s.notes = notes.filter(function (n) { return noteActiveFor(n, s.status); });
    s.note = notesSummary(s.notes);
  }

  const STATUS_LABELS = {
    pending: 'Chờ',
    posting: 'Đang đăng',
    success: 'Thành công',
    error: 'Lỗi',
    pending_approval: 'Chờ duyệt',
    skipped: 'Bỏ qua',
    cancelled: 'Đã hủy'
  };

  const api = {
    resolveSpintax: resolveSpintax,
    countSpintaxVariants: countSpintaxVariants,
    normalizeGroupUrl: normalizeGroupUrl,
    parseGroupLines: parseGroupLines,
    groupKey: groupKey,
    groupsToRaw: groupsToRaw,
    groupListIndex: groupListIndex,
    planGroupAdd: planGroupAdd,
    duplicateRowIndexes: duplicateRowIndexes,
    migrateGroupLists: migrateGroupLists,
    localDate: localDate,
    addDays: addDays,
    formatDateVi: formatDateVi,
    waitProgress: waitProgress,
    waitLabel: waitLabel,
    pendingGroups: pendingGroups,
    pendingSummaryText: pendingSummaryText,
    cycleKeyFor: cycleKeyFor,
    cycleEntry: cycleEntry,
    cycleRecord: cycleRecord,
    cyclePostedSet: cyclePostedSet,
    cycleReset: cycleReset,
    cycleBackfill: cycleBackfill,
    lastPostBackfill: lastPostBackfill,
    startOfDay: startOfDay,
    pruneDailyPosts: pruneDailyPosts,
    randInt: randInt,
    shuffle: shuffle,
    uid: uid,
    toCSV: toCSV,
    formatTime: formatTime,
    runNotes: runNotes,
    migrateRunNotes: migrateRunNotes,
    addRunNote: addRunNote,
    RUN_NOTE_DEFS: RUN_NOTE_DEFS,
    STATUS_LABELS: STATUS_LABELS
  };

  root.FBGPCommon = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
