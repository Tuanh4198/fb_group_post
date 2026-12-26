/* Bảng điều khiển – tiện ích dùng chung (v1.8.1): trạng thái "đang chạy" cho nút, thanh tiến trình, hàng khung xương,
 * trạng thái trống/lỗi, và THANH TRẠNG THÁI CỐ ĐỊNH Ở ĐÁY (#dock) – nơi duy nhất hiển thị mọi tiến trình:
 *  - việc ngắn (tải, lưu, kiểm tra, AI tạo bài): hàng có vòng xoay + nhãn + thanh (xác định / không xác định)
 *  - lượt chạy dài (đăng bài, tìm/tham gia, kết bạn, huỷ kết bạn, rời nhóm, lời mời…): các .runbar đặt sẵn trong #dock
 *  - không có gì: "Sẵn sàng". Nhiều việc cùng lúc: xếp chồng tối đa 3 hàng, còn lại gom vào nút "+N".
 * Nạp TRƯỚC dashboard.js. Không phụ thuộc file khác. */
(function () {
  'use strict';
  const doc = document;
  const $ = function (s, r) { return (r || doc).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || doc).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  const SPIN = '<span class="spin" aria-hidden="true"></span>';
  const MAX_ROWS = 3;

  let toastTimer = null;
  function toast(msg, isErr) {
    const t = doc.getElementById('toast'); if (!t) return;
    const host = doc.querySelector('dialog[open]') || doc.body;
    if (t.parentNode !== host) host.appendChild(t);
    t.textContent = msg; t.className = 'toast' + (isErr ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, isErr ? 6000 : 3000);
  }

  /** "còn ~3 phút" từ thời điểm bắt đầu và tỉ lệ đã xong. */
  function etaText(startedAt, frac, now) {
    if (!(frac > 0.02) || frac >= 1 || !startedAt) return '';
    const left = ((now || Date.now()) - startedAt) * (1 - frac) / frac;
    if (!isFinite(left) || left < 1000) return '';
    const s = Math.round(left / 1000);
    if (s < 60) return 'còn ~' + s + ' giây';
    const m = Math.round(s / 60);
    return m < 60 ? 'còn ~' + m + ' phút' : 'còn ~' + Math.floor(m / 60) + ' giờ ' + (m % 60) + ' phút';
  }

  // ============================================================ thanh tiến trình
  /**
   * Thanh tiến trình gắn vào container. o: { label, compact (hàng ngang trong thanh đáy), onStop, stopLabel }.
   * -> { el, set({done,total,label,detail}), busy(label, detail), setLabel, finish(msg, isErr), remove() }
   */
  function progressBar(container, o) {
    o = o || {};
    const el = doc.createElement('div');
    el.className = 'pg' + (o.compact ? ' pg--row' : '') + ' is-indeterminate';
    el.setAttribute('role', 'progressbar');
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    el.innerHTML = (o.compact ? SPIN : '') +
      '<div class="pg-main"><div class="pg-head"><span class="pg-label"></span><span class="pg-detail"></span></div>' +
      '<div class="pg-track"><div class="pg-bar"></div></div></div>' +
      '<span class="pg-count"></span><span class="pg-eta"></span>' +
      (o.onStop ? '<button type="button" class="pg-stop">' + esc(o.stopLabel || 'Dừng') + '</button>' : '');
    if (container) container.appendChild(el);
    const started = Date.now();
    const q = function (c) { return el.querySelector(c); };
    if (o.onStop) q('.pg-stop').addEventListener('click', function () { q('.pg-stop').disabled = true; q('.pg-stop').textContent = 'Đang dừng…'; o.onStop(); });
    const api = {
      el: el,
      setLabel: function (label, detail) {
        if (label != null) { q('.pg-label').textContent = label; el.setAttribute('aria-label', label); }
        if (detail != null) q('.pg-detail').textContent = detail;
        return api;
      },
      /** chế độ xác định: done/total -> "x/y · %" + ETA */
      set: function (s) {
        s = s || {};
        api.setLabel(s.label, s.detail);
        const total = Number(s.total) || 0;
        if (!total) return api.busy(s.label, s.detail);
        const done = Math.max(0, Math.min(total, Number(s.done) || 0));
        const pct = Math.round(done * 100 / total);
        el.classList.remove('is-indeterminate');
        q('.pg-bar').style.width = pct + '%';
        q('.pg-count').textContent = done + '/' + total + ' · ' + pct + '%';
        q('.pg-eta').textContent = s.eta != null ? s.eta : etaText(s.startedAt || started, done / total);
        el.setAttribute('aria-valuenow', String(pct));
        el.setAttribute('aria-valuetext', done + '/' + total);
        return api;
      },
      /** chế độ không xác định (chưa biết tổng) */
      busy: function (label, detail) {
        api.setLabel(label, detail);
        el.classList.add('is-indeterminate');
        q('.pg-bar').style.width = '';
        q('.pg-count').textContent = ''; q('.pg-eta').textContent = '';
        el.removeAttribute('aria-valuenow'); el.removeAttribute('aria-valuetext');
        return api;
      },
      finish: function (msg, isErr) {
        el.classList.remove('is-indeterminate');
        el.classList.add(isErr ? 'is-error' : 'is-done');
        q('.pg-bar').style.width = '100%';
        if (msg) q('.pg-label').textContent = msg;
        q('.pg-detail').textContent = ''; q('.pg-eta').textContent = '';
        const st = q('.pg-stop'); if (st) st.remove();
        return api;
      },
      remove: function () { el.remove(); }
    };
    api.setLabel(o.label || 'Đang tải…', '');
    return api;
  }

  // ============================================================ thanh trạng thái đáy
  const tasks = new Map();
  let seq = 0;
  function dock() { return doc.getElementById('dock'); }
  /** Thêm/cập nhật một việc ngắn ở thanh đáy. o: { label, detail, done, total, onStop } -> progressBar */
  function task(id, o) {
    o = o || {};
    const d = dock();
    let t = tasks.get(id);
    if (!t) {
      const row = doc.createElement('div');
      row.className = 'dock-row dock-task';
      row.dataset.task = id;
      const host = d ? $('#dockTasks', d) : null;
      if (host) host.insertBefore(row, host.firstChild); // mới nhất ở trên
      t = { row: row, pb: progressBar(row, { compact: true, onStop: o.onStop, label: o.label }), started: Date.now() };
      tasks.set(id, t);
    }
    if (o.total) t.pb.set({ done: o.done, total: o.total, label: o.label, detail: o.detail, startedAt: t.started });
    else t.pb.busy(o.label, o.detail);
    refresh();
    return t.pb;
  }
  /** Kết thúc việc: có msg -> hiện "xong" thoáng qua rồi ẩn. */
  function endTask(id, msg, isErr) {
    const t = tasks.get(id); if (!t) return;
    tasks.delete(id);
    if (msg) {
      t.pb.finish(msg, isErr);
      t.row.classList.add(isErr ? 'is-error' : 'is-done');
      setTimeout(function () { t.row.remove(); refresh(); }, isErr ? 4000 : 1600);
    } else t.row.remove();
    refresh();
  }
  function tasksCount() { return tasks.size; }

  let refreshTimer = null;
  function refresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(function () { refreshTimer = null; layout(); }, 0);
  }
  /** Hàng đang hiện, ẩn bớt khi quá MAX_ROWS, "Sẵn sàng" khi trống, % cho từng .runbar, đệm đáy cho nội dung. */
  function layout() {
    const d = dock(); if (!d) return;
    // lượt của mục đang mở lên đầu (các lượt khác giữ thứ tự), việc ngắn luôn ở trên cùng
    const act = doc.querySelector('.tab.active');
    const curTab = act ? act.id.replace(/^tab-/, '') : '';
    $$('#dockRuns > .runbar', d).forEach(syncFinished);
    const runs = $$('#dockRuns > .runbar', d).filter(function (r) { return !r.classList.contains('hidden') && !r.classList.contains('dock-dismissed'); });
    runs.sort(function (a, b) { return (b.dataset.dockTab === curTab) - (a.dataset.dockTab === curTab); });
    runs.forEach(function (r, i) { if (r.style.order !== String(i)) r.style.order = String(i); });
    const rows = $$('#dockTasks > .dock-row', d).concat(runs);
    const showAll = d.classList.contains('show-all');
    rows.forEach(function (r, i) { r.classList.toggle('dock-over', !showAll && i >= MAX_ROWS); });
    const over = Math.max(0, rows.length - MAX_ROWS);
    const more = $('#dockMore', d);
    if (more) {
      more.classList.toggle('hidden', !over);
      setText(more, showAll ? 'Thu gọn' : '+' + over + ' việc khác');
      if (more.getAttribute('aria-expanded') !== String(showAll)) more.setAttribute('aria-expanded', String(showAll));
    }
    $('#dockIdle', d).classList.toggle('hidden', rows.length > 0);
    d.classList.toggle('is-busy', rows.length > 0);
    // % cho thanh .runbar (đọc từ độ rộng thanh mà từng mục đã đặt)
    rows.forEach(function (r) {
      if (!r.classList.contains('runbar')) return;
      const bar = $('.progress .bar', r); if (!bar) return;
      const meter = $('.runbar-meter', r); if (!meter) return;
      let pct = $('.rb-pct', meter);
      if (!pct) { pct = doc.createElement('span'); pct.className = 'rb-pct'; meter.insertBefore(pct, meter.children[1] || null); }
      const w = parseInt(bar.style.width, 10);
      setText(pct, isFinite(w) ? w + '%' : '');
    });
    // đệm đáy = chiều cao các hàng (không tính bảng chi tiết đang mở phía trên)
    let h = d.offsetHeight || 0;
    $$('.runbar-detail:not(.hidden)', d).forEach(function (x) { h -= x.offsetHeight || 0; });
    doc.documentElement.style.setProperty('--dock-h', Math.max(0, h) + 'px');
  }

  // ---------------------------------------------- lượt đã xong: ẩn nút điều khiển, có nút ✕ để đóng khỏi thanh đáy
  const FINISHED = ['done', 'stopped'];
  const DISMISS_KEY = 'fbgp.dockDismissed';
  let dismissed = {};
  try { dismissed = JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}') || {}; } catch (e) { dismissed = {}; }
  const mismatchSince = {};
  function saveDismissed() { try { localStorage.setItem(DISMISS_KEY, JSON.stringify(dismissed)); } catch (e) { /* bỏ qua */ } }
  function runKey(r) { return (r.dataset.dockTab || '') + '|' + (r.dataset.tlRunbar || r.id || ''); }
  function runStatus(r) {
    if (r.dataset.status) return r.dataset.status;
    const pill = $('.status-pill', r);
    if (!pill) return '';
    const m = pill.className.split(/\s+/).filter(function (c) { return c && c !== 'status-pill'; });
    return m[0] || '';
  }
  function runSig(r) { const t = $('.runbar-title', r); return t ? t.textContent.trim() : ''; }
  function syncFinished(r) {
    const fin = FINISHED.indexOf(runStatus(r)) >= 0;
    r.classList.toggle('is-finished', fin);
    const ctl = $('.runbar-ctl', r);
    if (ctl && !$('.rb-dismiss', ctl)) {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'rb-btn rb-dismiss'; b.title = 'Đóng khỏi thanh tiến trình'; b.setAttribute('aria-label', 'Đóng');
      b.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-close"/></svg>';
      b.addEventListener('click', function () {
        dismissed[runKey(r)] = runSig(r) || '1'; saveDismissed();
        const det = $('.runbar-detail:not(.hidden)', r); const exp = $('[aria-expanded="true"]', r);
        if (det && exp) exp.click();
        r.classList.add('dock-dismissed'); refresh();
      });
      ctl.appendChild(b);
    }
    const k = runKey(r);
    if (!fin) {
      // chỉ hiện lại khi có lượt MỚI đang chạy; lúc trang vừa mở trạng thái còn trống -> giữ nguyên đã đóng
      const st = runStatus(r);
      if (st === 'running' || st === 'paused') { if (k in dismissed) { delete dismissed[k]; saveDismissed(); } r.classList.remove('dock-dismissed'); }
      else r.classList.toggle('dock-dismissed', k in dismissed);
      return;
    }
    // lượt mới đã xong khi bảng điều khiển đóng: chữ khác hẳn -> hiện lại. Lúc mới mở trang chữ còn đang tải
    // (chưa đúng nội dung) nên chỉ coi là lượt khác khi chữ khác liên tục trên 5 giây.
    if (k in dismissed && dismissed[k] !== '1') {
      const sig = runSig(r);
      if (sig && dismissed[k] !== sig) {
        if (!mismatchSince[k]) mismatchSince[k] = Date.now();
        else if (Date.now() - mismatchSince[k] > 5000) { delete dismissed[k]; delete mismatchSince[k]; saveDismissed(); }
      } else delete mismatchSince[k];
    }
    r.classList.toggle('dock-dismissed', k in dismissed);
  }

  /**
   * Hẹn giờ lặp chỉ chạy khi trang đang hiện (tab nền / cửa sổ thu nhỏ: dừng hẳn, hiện lại: chạy ngay 1 lần rồi tiếp tục).
   * Trả về hàm huỷ. fn lỗi không làm dừng hẹn giờ.
   */
  function every(fn, ms) {
    let t = null;
    const visible = function () { return doc.visibilityState !== 'hidden'; };
    const run = function () { try { fn(); } catch (e) { console.warn('[FBGP] every', e); } };
    const start = function () { if (t == null) t = setInterval(run, ms); };
    const stop = function () { if (t != null) { clearInterval(t); t = null; } };
    const onVis = function () { if (visible()) { run(); start(); } else stop(); };
    doc.addEventListener('visibilitychange', onVis);
    if (visible()) start();
    return function cancel() { stop(); doc.removeEventListener('visibilitychange', onVis); };
  }

  /** chỉ ghi khi khác (tránh vòng lặp MutationObserver) */
  function setText(el, t) { if (el.textContent !== t) el.textContent = t; }
  function initDock() {
    const d = dock(); if (!d || d.dataset.ready) return;
    d.dataset.ready = '1';
    const more = $('#dockMore', d);
    if (more) more.addEventListener('click', function () { d.classList.toggle('show-all'); layout(); });
    // bấm vào phần chữ/thanh của hàng chạy dài -> mở/đóng bảng chi tiết (mở lên trên)
    d.addEventListener('click', function (e) {
      if (e.target.closest('button, a, input, select, summary, .runbar-detail')) return;
      const rb = e.target.closest('.runbar'); if (!rb) return;
      const exp = $('[aria-expanded]', rb);
      if (exp && !exp.classList.contains('hidden')) exp.click();
      else if (rb.dataset.dockTab) doc.dispatchEvent(new CustomEvent('fbgp:goto', { detail: rb.dataset.dockTab }));
    });
    doc.addEventListener('fbgp:tab', refresh);
    if (typeof MutationObserver === 'function') {
      new MutationObserver(refresh).observe(d, { subtree: true, attributes: true, attributeFilter: ['class', 'style'], childList: true });
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(refresh).observe(d);
    // lưới an toàn (các thay đổi thường đã được MutationObserver/ResizeObserver bắt): chỉ khi trang đang hiện
    every(layout, 3000);
    layout();
  }

  // ============================================================ nút đang chạy
  // chặn bấm lặp vào nút đang chạy (kể cả khi mã khác bật lại nút)
  doc.addEventListener('click', function (e) {
    const b = e.target && e.target.closest && e.target.closest('[data-loading="1"]');
    if (b) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  /**
   * Chạy fn trong lúc nút hiện vòng xoay + nhãn, bị khoá (không bấm lặp), thêm một hàng ở thanh đáy nếu lâu hơn 250ms.
   * Lỗi -> thông báo đỏ. o: chuỗi nhãn hoặc { label, short (chữ trên nút), dock (false: không thêm hàng đáy), dockDelay,
   * toastError (mặc định true), rethrow }. fn được gọi đồng bộ (giữ "cử chỉ người dùng" cho chrome.permissions).
   */
  async function withLoading(btn, fn, o) {
    o = typeof o === 'string' ? { label: o } : (o || {});
    if (btn && btn.dataset && btn.dataset.loading === '1') return undefined;
    const label = o.label || 'Đang tải…';
    let saved = null; let want = false; let spinHtml = '';
    if (btn) {
      saved = btn.innerHTML;
      want = !!btn.disabled;
      const iconOnly = o.iconOnly != null ? o.iconOnly : (btn.classList.contains('rb-btn') || btn.classList.contains('icon-btn')) && !btn.querySelector('span');
      if (btn.offsetWidth) btn.style.minWidth = btn.offsetWidth + 'px';
      spinHtml = SPIN + (iconOnly ? '' : '<span>' + esc(o.short || label) + '</span>');
      btn.innerHTML = spinHtml;
      btn.dataset.loading = '1';
      btn.classList.add('is-loading');
      btn.setAttribute('aria-busy', 'true');
      btn.setAttribute('disabled', '');
      // giữ khoá trong lúc chạy; ghi nhớ trạng thái mà mã khác muốn đặt để trả lại sau
      try {
        Object.defineProperty(btn, 'disabled', { configurable: true, get: function () { return true; }, set: function (v) { want = !!v; } });
      } catch (e) { /* bỏ qua */ }
    }
    const tid = 'act' + (++seq);
    let shown = false;
    const timer = o.dock === false ? null : setTimeout(function () { shown = true; task(tid, { label: label }); }, o.dockDelay != null ? o.dockDelay : 250);
    try {
      return await fn();
    } catch (err) {
      if (o.toastError !== false) toast((o.errPrefix || '') + (err && err.message || String(err)), true);
      if (o.rethrow) throw err;
      return undefined;
    } finally {
      if (timer) clearTimeout(timer);
      if (shown) endTask(tid);
      if (btn) {
        try { delete btn.disabled; } catch (e) { /* bỏ qua */ }
        btn.disabled = want;
        if (btn.innerHTML === spinHtml) btn.innerHTML = saved;
        delete btn.dataset.loading;
        btn.classList.remove('is-loading');
        btn.removeAttribute('aria-busy');
        btn.style.minWidth = '';
      }
    }
  }
  /** Đang chạy? */
  function isLoading(btn) { return !!(btn && btn.dataset && btn.dataset.loading === '1'); }

  // ============================================================ khung xương & trạng thái trống/lỗi
  function skeletonRows(n, cols) {
    let h = '';
    for (let i = 0; i < (n || 5); i++) {
      h += '<tr class="sk-row" aria-hidden="true">';
      for (let c = 0; c < (cols || 4); c++) h += '<td><span class="sk" style="width:' + (c === 1 ? 60 + ((i * 17) % 30) : 40 + ((i * 11 + c * 7) % 40)) + '%"></span></td>';
      h += '</tr>';
    }
    return h;
  }
  function skeletonList(n) {
    let h = '';
    for (let i = 0; i < (n || 4); i++) h += '<div class="sk-item" aria-hidden="true"><span class="sk" style="width:' + (50 + (i * 13) % 35) + '%"></span><span class="sk sk--sub" style="width:' + (70 + (i * 7) % 25) + '%"></span></div>';
    return h;
  }
  /** Trạng thái trống: { title, text, action: { label, onClick } } -> phần tử */
  function emptyState(o) {
    o = o || {};
    const el = doc.createElement('div');
    el.className = 'state-box';
    el.innerHTML = '<div class="state-title">' + esc(o.title || 'Chưa có dữ liệu') + '</div>' + (o.text ? '<div class="state-text">' + esc(o.text) + '</div>' : '');
    if (o.action) {
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = o.action.label;
      b.addEventListener('click', o.action.onClick); el.appendChild(b);
    }
    return el;
  }
  /** Trạng thái lỗi có nút "Thử lại" (bấm -> withLoading(onRetry)). */
  function errorState(msg, onRetry) {
    const el = doc.createElement('div');
    el.className = 'state-box state-box--error';
    el.setAttribute('role', 'alert');
    el.innerHTML = '<div class="state-title">Không tải được</div><div class="state-text">' + esc(msg) + '</div>';
    if (onRetry) {
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = 'Thử lại';
      b.addEventListener('click', function () { withLoading(b, onRetry, { label: 'Đang thử lại…' }); });
      el.appendChild(b);
    }
    return el;
  }

  // ============================================================ huy hiệu ở thanh bên: vòng xoay + x/y
  const BADGES = { runState: ['#navRunBadge'], finderState: ['#navFindBadge'], friendState: ['#navFriendBadge'], ffRun: ['#navFFBadge', '[data-tl-badge]'] };
  /** Số đã xong / tổng của một lượt chạy (null nếu chưa biết). */
  function runCount(r) {
    if (!r) return null;
    if (Array.isArray(r.items) && r.items.length) {
      const done = r.items.filter(function (i) { return ['pending', 'working', 'posting'].indexOf(i.status) < 0; }).length;
      return { done: done, total: r.items.length };
    }
    const p = r.progress || {};
    if (p.total) return { done: p.done || 0, total: p.total };
    if (p.expected) return { done: Math.min(p.friends || 0, p.expected), total: p.expected };
    if (p.friends != null) return { done: p.friends, total: 0 };
    if (p.done != null) return { done: p.done, total: 0 };
    return null;
  }
  function badgeHtml(r) {
    const c = runCount(r);
    return SPIN + (c ? '<span class="nb-n">' + c.done + (c.total ? '/' + c.total : '') + '</span>' : '');
  }
  function paintBadges(key, r) {
    (BADGES[key] || []).forEach(function (sel) {
      $$(sel).forEach(function (b) {
        b.innerHTML = badgeHtml(r);
        const c = runCount(r);
        b.title = 'Đang chạy' + (c ? ': ' + c.done + (c.total ? '/' + c.total : '') : '');
      });
    });
  }
  function initBadges() {
    if (!(window.chrome && chrome.storage && chrome.storage.local)) return;
    const keys = Object.keys(BADGES);
    Promise.resolve(chrome.storage.local.get(keys)).then(function (r) { keys.forEach(function (k) { paintBadges(k, r && r[k]); }); }).catch(function () {});
    if (chrome.storage.onChanged) chrome.storage.onChanged.addListener(function (ch, area) {
      if (area && area !== 'local') return;
      keys.forEach(function (k) { if (ch[k]) paintBadges(k, ch[k].newValue); });
    });
  }

  const UI = {
    SPIN: SPIN, toast: toast, withLoading: withLoading, isLoading: isLoading, progressBar: progressBar, etaText: etaText,
    task: task, endTask: endTask, tasksCount: tasksCount, refreshDock: refresh, layoutDock: layout, every: every,
    skeletonRows: skeletonRows, skeletonList: skeletonList, emptyState: emptyState, errorState: errorState,
    runCount: runCount, badgeHtml: badgeHtml
  };
  window.FBGPUI = UI;
  function boot() { initDock(); initBadges(); }
  // nạp ở cuối trang (sau #dock) -> khởi động ngay; nạp sớm hơn -> chờ DOM
  if (dock() || doc.readyState !== 'loading') boot(); else doc.addEventListener('DOMContentLoaded', boot);
})();
