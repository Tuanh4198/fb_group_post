/* Bảng điều khiển – "Lịch chạy" (v1.9.0).
 *  - Nút đồng hồ gắn cạnh nút bắt đầu của từng mục: bấm -> chạy đúng luồng của nút đó (kiểm tra, chọn nhóm/người…) nhưng
 *    thay vì bắt đầu ngay thì mở hộp "Hẹn giờ chạy" (FBGPSched.take() cho mã của mục biết là đang hẹn giờ).
 *  - Hộp hẹn giờ: Một lần / Hằng ngày (chọn thứ) / Lặp mỗi N giờ; cảnh báo khi giờ hẹn ngoài giờ hoạt động.
 *  - Mục "Lịch chạy": danh sách lịch, bật/tắt, Chạy ngay, Sửa, Xoá; huy hiệu số lịch đang bật ở thanh bên.
 * Nạp sau ui-common.js + lib/schedule.js, trước dashboard.js. */
(function () {
  'use strict';
  const SC = window.FBGPSchedule;
  if (!SC) return;
  const doc = document;
  const $ = function (s, r) { return (r || doc).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || doc).querySelectorAll(s)); };
  const UI = function () { return window.FBGPUI || null; };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m, isErr) { if (UI()) UI().toast(m, isErr); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function send(type, extra) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(Object.assign({ type: type }, extra || {}), function (resp) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!resp || !resp.ok) return reject(new Error((resp && resp.error) || 'Không có phản hồi'));
        resolve(resp.result);
      });
    });
  }
  function withLoading(btn, fn, label) {
    if (UI()) return UI().withLoading(btn, fn, label);
    return Promise.resolve().then(fn).catch(function (e) { toast(e.message, true); });
  }
  const V = { list: [], pacing: null };

  // ============================================================ nút đồng hồ cạnh nút bắt đầu
  let armed = false;
  /** Gọi ĐỒNG BỘ ở đầu trình xử lý nút bắt đầu: true = người dùng bấm nút hẹn giờ (không bắt đầu ngay). */
  function take() { const a = armed; armed = false; return a; }
  function trigger(b) {
    if (UI() && UI().isLoading(b)) return;
    const wasDis = b.hasAttribute('disabled');
    if (wasDis) b.removeAttribute('disabled');
    armed = true;
    try { b.click(); } finally {
      armed = false;
      if (wasDis) b.disabled = true;   // nút đang "chạy" (withLoading) nhận giá trị này để trả lại khi xong
    }
  }
  function attach(sel) {
    const b = typeof sel === 'string' ? $(sel) : sel;
    if (!b || b.dataset.schAttached) return null;
    b.dataset.schAttached = '1';
    const wrap = doc.createElement('span');
    wrap.className = 'sch-split' + (b.classList.contains('big') ? ' sch-split--big' : '');
    b.parentNode.insertBefore(wrap, b);
    wrap.appendChild(b);
    const c = doc.createElement('button');
    c.type = 'button';
    c.className = 'btn sch-btn' + (b.classList.contains('primary') ? ' primary' : '') + (b.classList.contains('small') ? ' small' : '');
    const name = (b.textContent || '').trim();
    c.title = 'Hẹn giờ chạy' + (name ? ': ' + name : '');
    c.setAttribute('aria-label', c.title);
    c.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-clock"/></svg>';
    wrap.appendChild(c);
    c.addEventListener('click', function () { trigger(b); });
    const sync = function () { wrap.classList.toggle('hidden', b.classList.contains('hidden') || !!b.hidden); };
    if (window.MutationObserver) new MutationObserver(sync).observe(b, { attributes: true, attributeFilter: ['class', 'hidden'] });
    sync();
    return c;
  }

  // ============================================================ hộp "Hẹn giờ chạy"
  const D = { job: null, edit: null, type: 'once', days: [0, 1, 2, 3, 4, 5, 6], resolve: null };
  function dlg() { return $('#schDlg'); }
  function dateVal(ts) { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function timeVal(ts) { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function parseLocal(date, time) {
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || '')); const tm = /^(\d{1,2}):(\d{2})/.exec(String(time || ''));
    if (!dm || !tm) return NaN;
    return new Date(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2], 0, 0).getTime();
  }
  function renderDays() {
    $('#schDays').innerHTML = SC.DAY_ORDER.map(function (d) {
      const on = D.days.indexOf(d) >= 0;
      return '<button type="button" class="chip' + (on ? ' is-active' : '') + '" data-sch-day="' + d + '" aria-pressed="' + on + '">' + SC.DAY_SHORT[d] + '</button>';
    }).join('');
  }
  function setType(t) {
    D.type = t;
    $$('[data-sch-type]', dlg()).forEach(function (b) { const on = b.dataset.schType === t; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
    $$('[data-sch-for]', dlg()).forEach(function (el) { el.classList.toggle('hidden', el.dataset.schFor.split(' ').indexOf(t) < 0); });
    preview();
  }
  function readWhen() {
    if (D.type === 'daily') return { type: 'daily', time: $('#schDailyTime').value, days: D.days.slice() };
    const t = parseLocal($('#schDate').value, $('#schTime').value);
    if (D.type === 'interval') return { type: 'interval', everyH: Number($('#schEvery').value), at: t };
    return { type: 'once', at: t };
  }
  function hoursOf(ts) {
    const P = window.FBGPPacing;
    if (!P || !V.pacing) return null;
    const eff = P.effective(V.pacing, ts);
    return eff.hoursOn && !P.inWindow(ts, eff.hours) ? eff.hours : null;
  }
  /** Xem trước lần chạy tới + cảnh báo ngoài giờ hoạt động -> when hợp lệ hoặc null. */
  function preview() {
    const now = Date.now();
    const r = SC.normWhen(readWhen(), now);
    const nx = $('#schNext'); const warn = $('#schWarn');
    warn.classList.add('hidden');
    if (!r.ok) { nx.textContent = r.error; nx.className = 'sch-next is-bad'; $('#schSave').disabled = true; return null; }
    const next = SC.nextRun(r.when, now);
    if (next == null) { nx.textContent = 'Không còn lần chạy nào'; nx.className = 'sch-next is-bad'; $('#schSave').disabled = true; return null; }
    nx.innerHTML = 'Lần chạy tới: <b>' + esc(SC.fmtWhen(next, now)) + '</b>' + (r.when.type !== 'once' ? ' · ' + esc(SC.describe(r.when, now)) : '');
    nx.className = 'sch-next';
    const h = hoursOf(next);
    if (h) {
      warn.textContent = '⚠ Giờ này ngoài giờ hoạt động (' + h.start + '–' + h.end + ', mục “Tốc độ & an toàn”) – tới giờ lượt sẽ chờ đến khi mở giờ mới chạy.';
      warn.classList.remove('hidden');
    }
    $('#schSave').disabled = false;
    return r.when;
  }
  function fill(w) {
    const now = Date.now();
    const def = Math.ceil((now + 3600e3) / 300000) * 300000;   // 1 giờ nữa, tròn 5 phút
    const at = w && w.at ? w.at : def;
    $('#schDate').value = dateVal(at); $('#schTime').value = timeVal(at);
    $('#schDailyTime').value = w && w.type === 'daily' ? w.time : timeVal(at);
    $('#schEvery').value = String(w && w.type === 'interval' ? w.everyH : 6);
    D.days = w && w.type === 'daily' ? w.days.slice() : [0, 1, 2, 3, 4, 5, 6];
    renderDays();
    setType(w ? w.type : 'once');
  }
  async function loadPacing() { try { V.pacing = (await chrome.storage.local.get('pacing')).pacing || null; } catch (e) { V.pacing = null; } }
  function openDlg(o) {
    D.job = o.job || null; D.edit = o.edit || null;
    const src = D.edit || D.job;
    const ti = SC.info(src);
    $('#schTitle').textContent = D.edit ? 'Sửa lịch chạy' : 'Hẹn giờ chạy';
    $('#schWhat').innerHTML = '<span class="sch-ico" aria-hidden="true">' + esc(ti.icon) + '</span><span>' + esc(ti.name) + (D.edit ? ' – thiết lập lượt chạy giữ nguyên như lúc hẹn' : ' – dùng đúng thiết lập bạn vừa chọn') + '</span>';
    $('#schLabel').value = src.label || ti.name;
    // bài AI đã duyệt: chỉ "Một lần" (lặp lại sẽ đăng lại đúng các bài đó) – cả khi tạo lẫn khi sửa
    const onceOnly = !!(D.job && D.job.onceOnly) || SC.onceOnly(src.msg);
    $$('[data-sch-type]', dlg()).forEach(function (b) { b.classList.toggle('hidden', onceOnly && b.dataset.schType !== 'once'); });
    const hint = $('#schOnceHint'); if (hint) hint.classList.toggle('hidden', !onceOnly);
    fill(D.edit ? D.edit.when : null);
    if (onceOnly && D.type !== 'once') setType('once');
    const d = dlg();
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    loadPacing().then(preview);
    return new Promise(function (res) { D.resolve = res; });
  }
  function closeDlg(v) {
    // lấy resolve TRƯỚC khi đóng: sự kiện "close" (có thể chạy ngay) không được trả false thay cho kết quả thật
    const r = D.resolve; D.resolve = null;
    const d = dlg();
    if (d.open && d.close) d.close(); else d.removeAttribute('open');
    if (r) r(v);
  }
  function bindDlg() {
    const d = dlg(); if (!d) return;
    d.addEventListener('click', function (e) {
      const t = e.target.closest('[data-sch-type]'); if (t) { setType(t.dataset.schType); return; }
      const day = e.target.closest('[data-sch-day]');
      if (day) {
        const n = +day.dataset.schDay; const i = D.days.indexOf(n);
        if (i >= 0) D.days.splice(i, 1); else D.days.push(n);
        renderDays(); preview(); return;
      }
      if (e.target.closest('[data-sch-close]')) closeDlg(false);
    });
    d.addEventListener('close', function () { if (D.resolve) { const r = D.resolve; D.resolve = null; r(false); } });
    ['#schDate', '#schTime', '#schDailyTime', '#schEvery'].forEach(function (s) { $(s).addEventListener('input', preview); $(s).addEventListener('change', preview); });
    $('#schSave').addEventListener('click', function () {
      const b = this;
      withLoading(b, async function () {
        const w = preview(); if (!w) return;
        const input = { label: $('#schLabel').value, when: w };
        if (D.edit) input.id = D.edit.id; else input.msg = D.job.msg;
        const s = await send('SCHED_SAVE', { schedule: input });
        closeDlg(true);
        toast('Đã hẹn giờ “' + s.label + '” – lần chạy tới: ' + SC.fmtWhen(s.nextAt, Date.now()) + '. Xem ở mục “Lịch chạy”.');
      }, 'Đang lưu lịch…');
    });
  }
  /** Mở hộp hẹn giờ cho một lượt chạy. job: { label, msg: { type, ... } (tin nhắn bắt đầu), onceOnly? } -> Promise<boolean> */
  function create(job) {
    if (!job || !job.msg || !SC.TYPES[job.msg.type]) { toast('Lượt chạy này chưa hỗ trợ hẹn giờ', true); return Promise.resolve(false); }
    return openDlg({ job: job });
  }

  // ============================================================ mục "Lịch chạy"
  const RES_CLASS = { started: 'is-ok', error: 'is-bad', missed: 'is-warn', busy: 'is-warn', waiting: 'is-wait', imported: '' };
  function rowHtml(s, now) {
    const ti = SC.info(s);
    const lr = s.lastResult;
    const next = s.enabled ? (s.pending ? (s.pending.wait === 'hours' ? 'Chờ tới giờ hoạt động' : 'Đang chờ lượt khác xong') : (s.nextAt ? SC.fmtWhen(s.nextAt, now) : '—')) : 'Đang tắt';
    return '<div class="sch-item' + (s.enabled ? '' : ' is-off') + '" data-sch-id="' + esc(s.id) + '">' +
      '<span class="sch-ico" aria-hidden="true">' + esc(ti.icon) + '</span>' +
      '<div class="sch-main">' +
        '<div class="sch-name"><b title="' + esc(s.label) + '">' + esc(s.label) + '</b><span class="pill">' + esc(ti.name) + '</span></div>' +
        '<div class="sch-meta"><span>' + esc(SC.describe(s.when, now)) + '</span><span class="sch-dot">·</span><span>Lần tới: <b>' + esc(next) + '</b></span></div>' +
        (lr ? '<div class="sch-last ' + (RES_CLASS[lr.code] || '') + '">Lần trước: ' + esc(lr.text) + (lr.at ? ' <span class="muted">· ' + esc(SC.fmtWhen(lr.at, now)) + '</span>' : '') + '</div>' : '') +
      '</div>' +
      '<div class="sch-ctl">' +
        '<label class="sch-switch" title="' + (s.enabled ? 'Đang bật – bấm để tắt' : 'Đang tắt – bấm để bật') + '"><input type="checkbox" data-sch-toggle' + (s.enabled ? ' checked' : '') + ' aria-label="Bật lịch"><span aria-hidden="true"></span></label>' +
        '<button type="button" class="btn small" data-sch-run><svg class="i" aria-hidden="true"><use href="#i-play"/></svg>Chạy ngay</button>' +
        '<button type="button" class="icon-btn" data-sch-edit title="Sửa giờ / tên" aria-label="Sửa"><svg class="i" aria-hidden="true"><use href="#i-edit"/></svg></button>' +
        '<button type="button" class="icon-btn" data-sch-del title="Xoá lịch" aria-label="Xoá"><svg class="i" aria-hidden="true"><use href="#i-trash"/></svg></button>' +
      '</div></div>';
  }
  function render() {
    const now = Date.now();
    const list = V.list.slice().sort(function (a, b) { return (b.enabled - a.enabled) || ((a.nextAt || Infinity) - (b.nextAt || Infinity)); });
    const box = $('#schList');
    if (box) {
      if (!list.length) {
        box.innerHTML = '';
        const e = UI() ? UI().emptyState({ title: 'Chưa có lịch nào', text: 'Bấm nút đồng hồ cạnh nút bắt đầu (đăng bài, tìm nhóm, kết bạn…) để hẹn giờ tự chạy.' }) : null;
        if (e) box.appendChild(e); else box.innerHTML = '<div class="empty">Chưa có lịch nào.</div>';
      } else box.innerHTML = list.map(function (s) { return rowHtml(s, now); }).join('');
    }
    const on = list.filter(function (s) { return s.enabled; }).length;
    const up = SC.nextUp(list);
    const nb = $('#navSchedBadge');
    if (nb) {
      nb.textContent = on ? String(on) : '';
      nb.classList.toggle('hidden', !on);
      nb.title = on ? on + ' lịch đang bật' + (up ? ' · lần tới ' + SC.fmtWhen(up.nextAt, now) : '') : '';
    }
    const nu = $('#schNextUp');
    if (nu) nu.innerHTML = up ? 'Lần chạy tới: <b>' + esc(SC.fmtWhen(up.nextAt, now)) + '</b>' : '';
    const tip = $('#schTip'); if (tip) tip.classList.toggle('is-on', on > 0);
  }
  function find(id) { return V.list.find(function (s) { return s.id === id; }) || null; }
  function bindList() {
    const box = $('#schList'); if (!box) return;
    box.addEventListener('change', function (e) {
      const t = e.target.closest('[data-sch-toggle]'); if (!t) return;
      const id = t.closest('[data-sch-id]').dataset.schId;
      const on = t.checked;
      send('SCHED_TOGGLE', { id: id, enabled: on }).then(function (s) { toast(on ? 'Đã bật lịch – lần chạy tới: ' + SC.fmtWhen(s.nextAt, Date.now()) : 'Đã tắt lịch'); })
        .catch(function (err) { t.checked = !on; toast(err.message, true); });
    });
    box.addEventListener('click', function (e) {
      const row = e.target.closest('[data-sch-id]'); if (!row) return;
      const s = find(row.dataset.schId); if (!s) return;
      const run = e.target.closest('[data-sch-run]');
      if (run) {
        withLoading(run, async function () {
          if (!confirm('Chạy “' + s.label + '” ngay bây giờ? (lịch hẹn giờ vẫn giữ nguyên)')) return;
          await send('SCHED_RUN_NOW', { id: s.id });
          toast('Đã bắt đầu “' + s.label + '” – xem tiến trình ở thanh dưới');
        }, 'Đang bắt đầu…');
        return;
      }
      if (e.target.closest('[data-sch-edit]')) { openDlg({ edit: s }); return; }
      const del = e.target.closest('[data-sch-del]');
      if (del) {
        if (!confirm('Xoá lịch “' + s.label + '”?')) return;
        withLoading(del, async function () { await send('SCHED_DELETE', { id: s.id }); toast('Đã xoá lịch'); }, 'Đang xoá…');
      }
    });
    const os = $('#schOpenSettings');
    if (os) os.addEventListener('click', function () { try { chrome.tabs.create({ url: 'chrome://settings/system' }); } catch (err) { toast('Mở chrome://settings/system trên thanh địa chỉ', true); } });
  }
  function load() {
    if (!(window.chrome && chrome.storage && chrome.storage.local)) return;
    Promise.resolve(chrome.storage.local.get('schedules')).then(function (r) { V.list = Array.isArray(r && r.schedules) ? r.schedules : []; render(); }).catch(function () {});
    if (chrome.storage.onChanged) chrome.storage.onChanged.addListener(function (ch, area) {
      if (area && area !== 'local') return;
      if (ch.schedules) { V.list = Array.isArray(ch.schedules.newValue) ? ch.schedules.newValue : []; render(); }
      if (ch.pacing) V.pacing = ch.pacing.newValue || null;
    });
  }

  // nút bắt đầu có nút đồng hồ (mã của từng mục gọi FBGPSched.take() để biết là đang hẹn giờ)
  const ATTACH = ['#cpStart', '#fcSearch', '#fdJoin', '#ffStart', '#ffReload', '#gcStart', '#gcReload', '#gcTrack', '#jrLoad', '#srLoad', '#rrLoad', '#ldLoad'];
  function boot() {
    ATTACH.forEach(function (s) { attach(s); });
    bindDlg(); bindList(); load();
    if (UI() && UI().every) UI().every(render, 30000);
  }
  window.FBGPSched = { take: take, attach: attach, create: create, edit: function (s) { return openDlg({ edit: s }); }, render: render, _state: V };
  if (doc.readyState !== 'loading') boot(); else doc.addEventListener('DOMContentLoaded', boot);
})();
