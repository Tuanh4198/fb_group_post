/* Bảng điều khiển – mục "Kết bạn hàng loạt": danh sách nguồn (Google Sheet / CSV), trạng thái từng người,
 * chạy thử / kết bạn, ước tính thời gian, lịch tự chạy, ghi kết quả lại vào Sheet, lịch sử, thanh tiến trình. */
(function () {
  'use strict';
  /** Hẹn giờ lặp chỉ chạy khi trang đang hiện (ui-common.js); thiếu ui-common -> setInterval thường. */
  function every(fn, ms) { return window.FBGPUI && window.FBGPUI.every ? window.FBGPUI.every(fn, ms) : setInterval(fn, ms); }
  const C = window.FBGPCommon;
  const P = window.FBGPPacing;
  const FR = window.FBGPFriends;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };
  if (!$('#tab-friends') || !FR) return;

  const U = { lists: [], status: {}, log: [], run: null, sched: {}, pacing: P.normalize({}), plog: null, viewId: null, sub: 'people', chip: '', runOpen: false, editId: null, src: 'sheet' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function ico(name) { return '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
  let toastTimer = null;
  function toast(msg, isErr) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (isErr ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, isErr ? 7000 : 3000);
  }
  /** Nút đang chạy (ui-common.js): vòng xoay + nhãn, khoá bấm lặp, hàng ở thanh trạng thái đáy. */
  function busy(btn, fn, o) {
    if (window.FBGPUI) return window.FBGPUI.withLoading(btn, fn, o);
    try { return Promise.resolve(fn()).catch(function (err) { toast(err.message, true); }); } catch (err) { toast(err.message, true); return Promise.resolve(); }
  }
  function send(type, extra) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(Object.assign({ type: type }, extra || {}), function (resp) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!resp || !resp.ok) return reject(new Error((resp && resp.error) || 'Không có phản hồi'));
        resolve(resp.result);
      });
    });
  }
  function download(filename, content, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function copyText(text, okMsg) {
    const done = function () { toast(okMsg); };
    const fallback = function () {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Không sao chép được', true); }
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }
  function saveLists() { return chrome.storage.local.set({ friendLists: U.lists }); }
  function isActive(r) { return !!r && (r.status === 'running' || r.status === 'paused'); }
  function list(id) { return U.lists.find(function (l) { return l.id === (id || U.viewId); }) || null; }
  function shortTime(ts) {
    if (!ts) return '—';
    const full = C.formatTime(ts);
    return C.localDate(ts) === C.localDate() ? full.slice(0, 5) : full.slice(0, 5) + ' ' + full.slice(9, 14);
  }
  const ST_CLASS = { pending: 'st-pending', working: 'st-posting', sent: 'st-sent', friends: 'st-friends', sheet_done: 'st-sheet_done', no_button: 'st-no_button',
    error: 'st-error', skipped: 'st-skipped', cancelled: 'st-cancelled', would_send: 'st-would_send' };
  function badge(st) { return '<span class="badge ' + (ST_CLASS[st] || 'st-pending') + '">' + esc(FR.STATUS_LABEL[st] || st) + '</span>'; }
  function eff() { return P.effective(U.pacing, Date.now()); }

  // ============================================================ ước tính & cảnh báo
  function estimate(l) {
    const e = eff();
    const ci = P.capInfo(e, U.plog, 'friend', Date.now());
    const week = FR.weekCount(U.log, Date.now());
    const weekLeft = Math.max(0, e.friend.weekCap - week);
    const left = (l.people || []).filter(function (p) { return FR.needsSend(p, U.status); }).length;
    const n = Math.min(Math.round((e.friend.perRun[0] + e.friend.perRun[1]) / 2), ci.left, weekLeft, left);
    return { e: e, ci: ci, week: week, weekLeft: weekLeft, left: left, n: n, ms: FR.estimateRunMs(e, n) };
  }
  function estimateText(x) {
    if (!x.left) return 'Đã gửi hết danh sách này.';
    if (!x.ci.left) return 'Hôm nay đã đủ ' + x.ci.used + '/' + x.ci.cap + ' lời mời – để mai gửi tiếp.';
    if (!x.weekLeft) return '7 ngày qua đã gửi ' + x.week + '/' + x.e.friend.weekCap + ' lời mời – nghỉ vài ngày.';
    return 'Lượt này ~<b>' + x.n + ' người, ~' + esc(FR.fmtMinutes(x.ms)) + '</b> · hôm nay còn ' + x.ci.left + '/' + x.ci.cap + ' · tuần còn ' + x.weekLeft + '/' + x.e.friend.weekCap + ' lời mời';
  }
  function renderSafeLine() {
    const e = eff(); const g = e.gaps.friend;
    $('#frSafeLine').textContent = 'Mỗi lượt ' + e.friend.perRun[0] + '–' + e.friend.perRun[1] + ' người, nghỉ ' + P.fmtRange(g[0], g[1]) + ' giữa 2 lời mời, tối đa ' + e.caps.friend + '/ngày';
  }

  // ============================================================ danh sách
  function render() {
    renderSafeLine();
    const has = U.lists.length > 0;
    $('#frEmpty').classList.toggle('hidden', has);
    $('#frWork').classList.toggle('hidden', !has);
    if (!has) { renderRun(); return; }
    if (!list()) U.viewId = U.lists[0].id;
    const l = list();
    $('#frTabs').innerHTML = U.lists.map(function (x) {
      const k = FR.kpis(x.people || [], U.status);
      return '<button type="button" class="fc-tab' + (x.id === l.id ? ' is-active' : '') + '" role="tab" aria-selected="' + (x.id === l.id) + '" data-fr-list="' + esc(x.id) + '">' +
        '<span class="fc-tab-name">' + esc(x.name || 'Danh sách') + '</span><span class="fc-tab-count">' + k.left + '</span></button>';
    }).join('');
    $('#frName').textContent = l.name || 'Danh sách';
    const src = $('#frSource');
    src.classList.toggle('is-error', !!l.loadError);
    if (l.loadError) src.innerHTML = ico('alert') + esc(l.loadError);
    else if (l.source && l.source.type === 'sheet') src.innerHTML = ico('doc') + 'Google Sheet' + (l.loadedAt ? ' · tải lúc ' + esc(shortTime(l.loadedAt)) : ' · chưa tải');
    else src.innerHTML = ico('paste') + 'CSV' + (l.loadedAt ? ' · ' + esc(shortTime(l.loadedAt)) : '');
    $('#frReload').classList.toggle('hidden', !(l.source && l.source.type === 'sheet'));
    const busy = isActive(U.run);
    const x = estimate(l);
    $('#frEstimate').innerHTML = estimateText(x);
    $('#frGo').disabled = busy || !x.left || !x.n || paused();
    $('#frDry').disabled = busy || !x.left;
    $('#frReload').disabled = busy;
    renderAlert(l);
    renderKpis(l);
    renderPeople(l);
    renderHistory();
    renderSchedule();
    renderRun();
  }
  function paused() { return !!(U.sched.pausedUntil && U.sched.pausedUntil > Date.now()); }
  function renderAlert(l) {
    const a = $('#frAlert');
    let html = ''; let bad = false;
    if (paused()) { bad = true; html = 'Đang tạm nghỉ cho an toàn tới <b>' + esc(C.formatTime(U.sched.pausedUntil)) + '</b>' + (U.sched.pauseReason ? ' – Facebook báo: “' + esc(U.sched.pauseReason) + '”' : '') + '.'; }
    else if (l.invalid) html = l.invalid + ' dòng không có UID / link trang cá nhân hợp lệ nên bị bỏ qua' + (l.dupes ? ', ' + l.dupes + ' dòng trùng' : '') + '.';
    a.innerHTML = html; a.classList.toggle('hidden', !html); a.classList.toggle('is-bad', bad);
  }
  function renderKpis(l) {
    const k = FR.kpis(l.people || [], U.status);
    const cell = function (n, lbl, cls, chip) { return '<button type="button" class="kpi' + (cls ? ' ' + cls : '') + '" data-fr-chip="' + chip + '"><b>' + n + '</b><span>' + lbl + '</span></button>'; };
    $('#frKpis').innerHTML = cell(k.total, 'Tổng', '', '') + cell(k.sent, 'Đã gửi', 'kpi--ok', 'sent') + cell(k.friends, 'Đã là bạn', '', 'friends') +
      cell(k.failed, 'Không gửi được', '', 'failed') + cell(k.left, 'Còn lại', 'kpi--accent', 'left');
    $('#frCntPeople').textContent = k.total || '';
  }
  function chipMatch(st, chip) {
    if (!chip) return true;
    if (chip === 'sent') return st === 'sent' || st === 'sheet_done';
    if (chip === 'failed') return st === 'no_button' || st === 'skipped';
    if (chip === 'left') return st === 'pending' || st === 'error' || st === 'cancelled';
    return st === chip;
  }
  function renderPeople(l) {
    const people = l.people || [];
    const counts = {};
    people.forEach(function (p) { const st = FR.statusOf(p, U.status); counts[st] = (counts[st] || 0) + 1; });
    const chips = [['', 'Tất cả', people.length]].concat(['pending', 'sent', 'sheet_done', 'friends', 'no_button', 'error', 'skipped'].filter(function (k) { return counts[k]; })
      .map(function (k) { return [k, FR.STATUS_LABEL[k], counts[k]]; }));
    $('#frChips').innerHTML = people.length ? chips.map(function (c) {
      return '<button type="button" class="chip' + (U.chip === c[0] ? ' is-active' : '') + '" data-fr-chip="' + c[0] + '">' + esc(c[1]) + ' <b>' + c[2] + '</b></button>';
    }).join('') : '';
    const rows = people.filter(function (p) { return chipMatch(FR.statusOf(p, U.status), U.chip); });
    $('#frPeopleEmpty').classList.toggle('hidden', people.length > 0);
    $('#frPeopleWrap').classList.toggle('hidden', !people.length);
    $('#frRows').innerHTML = rows.slice(0, 2000).map(function (p) {
      const st = FR.statusOf(p, U.status);
      const r = U.status[p.key] || {};
      const sub = r.note || r.error || '';
      return '<tr><td class="c-row">' + p.row + '</td><td>' + esc(p.name || r.name || '—') + '</td>' +
        '<td class="c-prof"><a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.url.replace(/^https:\/\/www\.facebook\.com\//, '')) + '</a></td>' +
        '<td class="c-state">' + badge(st) + (sub ? '<span class="fr-sub">' + esc(sub) + '</span>' : '') + '</td><td class="c-when">' + esc(r.t ? shortTime(r.t) : '—') + '</td></tr>';
    }).join('');
  }
  function histRows() {
    const scope = $('#frHistScope').value;
    return U.log.filter(function (e) { return scope === 'all' || e.listId === U.viewId; }).slice().reverse();
  }
  function renderHistory() {
    const rows = histRows();
    $('#frHistEmpty').classList.toggle('hidden', rows.length > 0);
    $('#frHistWrap').classList.toggle('hidden', !rows.length);
    $('#frHistRows').innerHTML = rows.slice(0, 500).map(function (e) {
      return '<tr><td class="c-when">' + esc(shortTime(e.t)) + '</td><td><a href="' + esc(e.url) + '" target="_blank" rel="noopener">' + esc(e.name || e.key) + '</a></td>' +
        '<td class="c-state">' + badge(e.status) + '</td><td>' + esc(e.note || '') + '</td></tr>';
    }).join('');
  }
  function renderSchedule() {
    const sc = U.sched;
    $('#frSchedOn').checked = !!sc.on;
    if (document.activeElement !== $('#frSlots')) $('#frSlots').value = (sc.slots || []).join(', ');
    $('#frSchedList').innerHTML = U.lists.map(function (l) { return '<option value="' + esc(l.id) + '"' + (l.id === (sc.listId || (U.lists[0] && U.lists[0].id)) ? ' selected' : '') + '>' + esc(l.name || 'Danh sách') + '</option>'; }).join('');
    $('#frSchedInfo').textContent = sc.on
      ? (sc.nextAt ? 'Lần chạy tới: ' + C.formatTime(sc.nextAt) + '.' : 'Chưa có khung giờ hợp lệ.') + (sc.lastRunAt ? ' Lần trước: ' + C.formatTime(sc.lastRunAt) + (sc.lastResult && sc.lastResult !== 'started' ? ' – ' + sc.lastResult : '') + '.' : '') +
        ' Lượt tự chạy tải lại Sheet trước khi gửi.'
      : 'Đang tắt – chỉ chạy khi bạn bấm Bắt đầu kết bạn.';
    $('#frSchedPill').textContent = sc.on ? (paused() ? 'tạm nghỉ' : 'bật') : '';
    const pb = $('#frPauseBox');
    pb.classList.toggle('hidden', !paused());
    pb.classList.add('is-bad');
    $('#frPauseText').textContent = paused() ? 'Tạm nghỉ 2 ngày cho an toàn tới ' + C.formatTime(sc.pausedUntil) + (sc.pauseReason ? ' (Facebook: “' + sc.pauseReason + '”).' : '.') : '';
    const pend = FR.pendingSent(U.status, Date.now());
    const w = $('#frPendingWarn');
    w.classList.toggle('hidden', pend < 50);
    w.innerHTML = pend >= 50 ? '<b>Lời mời chưa được chấp nhận:</b> ' + pend + ' lời mời gửi hơn 3 ngày vẫn chưa thấy đồng ý. Facebook tính cả lời mời đang chờ – hãy vào Bạn bè → Lời mời đã gửi và huỷ bớt lời mời cũ trước khi gửi thêm.' : '';
  }
  function showSub(name) {
    U.sub = name;
    $$('#frPanel .sub-tab').forEach(function (b) { b.classList.toggle('is-active', b.dataset.frsub === name); b.setAttribute('aria-selected', String(b.dataset.frsub === name)); });
    $$('#frPanel .sub-panel').forEach(function (p) { p.classList.toggle('hidden', p.dataset.frpanel !== name); });
  }

  // ============================================================ thanh tiến trình
  const RUN_STATUS = { running: 'Đang chạy', paused: 'Tạm dừng', done: 'Xong', stopped: 'Đã dừng' };
  function stepText(r, done) {
    const n = '<span class="runbar-n">' + done + '/' + r.items.length + '</span>';
    const kind = r.dryRun ? 'Chạy thử kết bạn' : (r.auto ? 'Tự kết bạn theo lịch' : 'Kết bạn');
    const where = r.listName ? '<span class="runbar-cluster">' + esc(r.listName) + '</span>' : '';
    if (r.status === 'done') return '<b>' + kind + '</b> xong ' + n + where;
    if (r.status === 'stopped') return '<b>' + kind + '</b> đã dừng ' + n + where;
    if (r.status === 'paused') return '<b>Tạm dừng</b> ' + kind.toLowerCase() + ' ' + n + where;
    const cur = r.items[r.current];
    if (r.phase === 'working' && cur) return '<b>' + (r.dryRun ? 'Đang xem' : 'Đang gửi lời mời') + '</b> “' + esc(cur.name || cur.key) + '” ' + n + where;
    const next = r.items.find(function (i) { return i.status === 'pending'; });
    return '<b>Nghỉ</b> trước ' + (next ? '“' + esc(next.name || next.key) + '”' : 'người tiếp theo') + ' ' + n + where;
  }
  function renderRun() {
    const r = U.run;
    const active = isActive(r);
    $('#navFriendBadge').classList.toggle('hidden', !(r && r.status === 'running'));
    $('#frPause').disabled = !(r && r.status === 'running');
    $('#frResume').disabled = !(r && r.status === 'paused');
    $('#frStop').disabled = !active;
    $('#frSkip').disabled = !(r && r.token);
    $('#frClear').disabled = !r || active;
    const bar = $('#friendRun');
    bar.classList.toggle('hidden', !r);
    if (!r) return;
    const pill = $('#frStatus');
    pill.textContent = (r.dryRun ? 'Chạy thử · ' : '') + (RUN_STATUS[r.status] || r.status);
    pill.className = 'status-pill ' + r.status;
    $('#frPause').classList.toggle('hidden', !active || r.status === 'paused');
    $('#frResume').classList.toggle('hidden', r.status !== 'paused');
    $('#frSkip').classList.toggle('hidden', !active);
    $('#frStop').classList.toggle('hidden', !active);
    $('#frClear').classList.toggle('hidden', active);
    const done = r.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
    $('#frBar').style.width = (r.items.length ? Math.round(done * 100 / r.items.length) : 0) + '%';
    $('#frStep').innerHTML = stepText(r, done);
    const counts = {};
    r.items.forEach(function (i) { counts[i.status] = (counts[i.status] || 0) + 1; });
    $('#frCounters').innerHTML = Object.keys(counts).map(function (k) { return '<span class="count-badge">' + badge(k) + '<b>' + counts[k] + '</b></span>'; }).join('');
    let info = '<b>' + (r.dryRun ? 'Chạy thử – không gửi lời mời' : 'Kết bạn') + '</b>' + (r.listName ? ' · “' + esc(r.listName) + '”' : '') + ' · ' + done + '/' + r.items.length;
    if (r.estimateMs && active) info += ' · dự kiến ~' + esc(FR.fmtMinutes(r.estimateMs));
    if (r.note) info += '<div class="err">' + esc(r.note) + '</div>';
    $('#frInfo').innerHTML = info;
    $('#frTable').innerHTML = r.items.map(function (it, i) {
      const res = it.note || it.error || '';
      return '<tr' + (i === r.current && r.phase === 'working' ? ' class="current"' : '') + '><td class="c-idx">' + (i + 1) + '</td><td class="c-group"><a href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.name || it.key) + '</a></td>' +
        '<td class="c-status">' + badge(it.status) + '</td><td class="c-time">' + esc(shortTime(it.time)) + '</td><td class="c-err">' + esc(res) + '</td></tr>';
    }).join('');
    renderWait();
  }
  function renderWait() {
    const r = U.run;
    const box = $('#frWait');
    const w = r ? C.waitProgress(r, Date.now()) : null;
    if (!w) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    box.classList.toggle('paused', w.paused);
    $('.run-wait-label', box).textContent = C.waitLabel(w, 'người tiếp theo');
    $('.run-wait-bar', box).style.width = Math.round(w.frac * 100) + '%';
    box.setAttribute('aria-valuenow', String(Math.round(w.frac * 100)));
  }
  every(function () { if (U.run && U.run.phase === 'waiting') renderWait(); }, 1000);
  function setRunOpen(open) {
    U.runOpen = open;
    $('#frDetail').classList.toggle('hidden', !open);
    $('#friendRun').classList.toggle('is-open', open);
    $('#frExpand').setAttribute('aria-expanded', String(open));
  }
  $('#frExpand').addEventListener('click', function () { setRunOpen(!U.runOpen); });
  [['#frPause', 'FRIEND_PAUSE'], ['#frResume', 'FRIEND_RESUME'], ['#frSkip', 'FRIEND_SKIP'], ['#frTab', 'FRIEND_OPEN_TAB'], ['#frClear', 'FRIEND_CLEAR'],
    ['#frStop', 'FRIEND_STOP', 'Dừng lượt kết bạn? Người chưa xử lý sẽ được để lại cho lượt sau.']].forEach(function (b) {
    $(b[0]).addEventListener('click', function () {
      if (b[2] && !confirm(b[2])) return;
      busy(this, function () { return send(b[1]); }, { label: 'Đang xử lý…' });
    });
  });

  // ============================================================ hộp thoại nguồn
  function setSrc(kind) {
    U.src = kind;
    $$('#frSrcDlg [data-source]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.source === kind)); });
    $$('#frSrcDlg [data-sourcebox]').forEach(function (b) { b.classList.toggle('hidden', b.dataset.sourcebox !== kind); });
    previewSrc();
  }
  function openSrc(id) {
    const l = id ? list(id) : null;
    U.editId = l ? l.id : null;
    $('#frSrcTitle').textContent = l ? 'Sửa nguồn & cột' : 'Thêm danh sách kết bạn';
    $('#frSrcName').value = l ? l.name || '' : '';
    $('#frSrcUrl').value = l && l.source && l.source.url || '';
    $('#frSrcCsv').value = '';
    $('#frSrcHeader').value = !l || l.headerRow == null || l.headerRow === 'auto' ? 'auto' : (l.headerRow ? 'yes' : 'no');
    const m = l && l.map || {};
    $('#frSrcColName').value = m.name || ''; $('#frSrcColUid').value = m.uid || ''; $('#frSrcColDone').value = m.done || '';
    setSrc(l && l.source && l.source.type === 'csv' ? 'csv' : 'sheet');
    const d = $('#frSrcDlg');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  function closeDlg(d) { if (d.close) d.close(); else d.removeAttribute('open'); }
  function srcOpts() {
    const h = $('#frSrcHeader').value;
    const col = function (sel) { const v = $(sel).value.trim().toUpperCase(); return /^[A-Z]{1,3}$/.test(v) ? v : ''; };
    const map = col('#frSrcColUid') ? { name: col('#frSrcColName'), uid: col('#frSrcColUid'), done: col('#frSrcColDone') } : null;
    return { headerRow: h === 'auto' ? 'auto' : h === 'yes', map: map };
  }
  function previewSrc() {
    const out = $('#frSrcPreview');
    if (U.src === 'sheet') {
      const v = $('#frSrcUrl').value.trim();
      const sh = FR.parseSheetUrl(v);
      out.innerHTML = !v ? '' : (sh ? 'Sheet <b>' + esc(sh.id.slice(0, 10)) + '…</b>, trang tính gid <b>' + esc(sh.gid) + '</b>' : '<span class="err">Không phải link Google Sheet</span>');
      return;
    }
    const txt = $('#frSrcCsv').value;
    if (!txt.trim()) { out.innerHTML = ''; return; }
    const o = srcOpts();
    const b = FR.buildPeople(FR.parseCsv(txt), o);
    out.innerHTML = 'Nhận <b>' + b.people.length + '</b> người (cột tên ' + esc(b.map.name >= 0 ? FR.colLetter(b.map.name) : '—') + ', UID ' + esc(FR.colLetter(b.map.uid)) +
      ', đã gửi ' + esc(b.map.done >= 0 ? FR.colLetter(b.map.done) : '—') + ')' + (b.invalid ? ', bỏ ' + b.invalid + ' dòng không hợp lệ' : '') + (b.dupes ? ', ' + b.dupes + ' trùng' : '') + '.';
  }
  ['#frSrcUrl', '#frSrcCsv', '#frSrcHeader', '#frSrcColName', '#frSrcColUid', '#frSrcColDone'].forEach(function (s) { $(s).addEventListener('input', previewSrc); });
  $$('#frSrcDlg [data-source]').forEach(function (b) { b.addEventListener('click', function () { setSrc(b.dataset.source); }); });
  $('#frSrcFile').addEventListener('change', function () {
    const f = this.files && this.files[0];
    if (!f) return;
    f.text().then(function (t) { $('#frSrcCsv').value = t; previewSrc(); });
  });
  $('#frSrcForm').addEventListener('submit', function (e) {
    const __b = $('#frSrcSave');
    busy(__b, async function () {
    e.preventDefault();
    const o = srcOpts();
    const name = $('#frSrcName').value.trim();
    let l = U.editId ? list(U.editId) : null;
    const isNew = !l;
    if (!l) l = { id: C.uid('fl_'), people: [], wb: { on: false, url: '', column: 'G', noteColumn: '', token: '' } };
    l.headerRow = o.headerRow; l.map = o.map;
    if (U.src === 'sheet') {
      const url = $('#frSrcUrl').value.trim();
      const sh = FR.parseSheetUrl(url);
      if (!sh) { toast('Hãy dán link Google Sheet (docs.google.com/spreadsheets/d/…)', true); return; }
      l.source = { type: 'sheet', url: url, gid: sh.gid };
      l.name = name || l.name || 'Google Sheet';
    } else {
      const txt = $('#frSrcCsv').value;
      if (!txt.trim() && isNew) { toast('Hãy dán nội dung CSV hoặc chọn file', true); return; }
      l.source = { type: 'csv' };
      l.name = name || l.name || 'Danh sách CSV';
      if (txt.trim()) {
        const b = FR.buildPeople(FR.parseCsv(txt), o);
        Object.assign(l, { people: b.people, hasHeader: b.hasHeader, lastRow: b.lastRow, invalid: b.invalid, dupes: b.dupes, detected: b.map, loadedAt: Date.now(), loadError: '' });
      }
    }
    if (isNew) U.lists.push(l); else U.lists = U.lists.map(function (x) { return x.id === l.id ? l : x; });
    U.viewId = l.id;
    await saveLists();
    closeDlg($('#frSrcDlg'));
    render();
    if (l.source.type === 'sheet') await reload(l.id);
    }, 'Đang lưu & tải danh sách…');
  });
  $$('[data-fr-close]').forEach(function (b) { b.addEventListener('click', function () { closeDlg(b.closest('dialog')); }); });

  function reload(id) {
    return busy($('#frReload'), function () { return reloadNow(id); }, 'Đang tải lại từ Google Sheet…');
  }
  async function reloadNow(id) {
    const btn = $('#frReload');
    btn.disabled = true;
    try {
      const l = await send('FRIEND_LOAD', { listId: id });
      toast('Đã tải ' + (l.people || []).length + ' người từ Sheet');
    } catch (err) {
      toast(err.message, true);
      U.lists = U.lists.map(function (x) { return x.id === id ? Object.assign({}, x, { loadError: err.message }) : x; });
      await saveLists();
      render();
    } finally { btn.disabled = false; }
  }

  // ============================================================ ghi lại vào Sheet
  function openWb() {
    const l = list(); if (!l) return;
    const wb = Object.assign({ on: false, url: '', column: 'G', noteColumn: '', token: '' }, l.wb || {});
    $('#frWbCode').value = FR.APPS_SCRIPT;
    $('#frWbUrl').value = wb.url; $('#frWbCol').value = wb.column || 'G'; $('#frWbNote').value = wb.noteColumn || ''; $('#frWbToken').value = wb.token || '';
    $('#frWbOn').checked = !!wb.on;
    $('#frWbOut').textContent = l.source && l.source.type === 'sheet' ? '' : 'Danh sách này nhập từ CSV – ghi lại vào Sheet chỉ dùng được với nguồn Google Sheet.';
    const d = $('#frWbDlg');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  function readWb() {
    const c = function (s, d) { const v = $(s).value.trim().toUpperCase(); return /^[A-Z]{1,3}$/.test(v) ? v : d; };
    return { url: $('#frWbUrl').value.trim(), column: c('#frWbCol', 'G'), noteColumn: c('#frWbNote', ''), token: $('#frWbToken').value.trim(), on: $('#frWbOn').checked };
  }
  $('#frWbCopy').addEventListener('click', function () { copyText(FR.APPS_SCRIPT, 'Đã sao chép mã Apps Script'); });
  $('#frWbTest').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const wb = readWb();
    const out = $('#frWbOut');
    out.textContent = 'Đang kiểm tra…';
    try {
      const r = await send('FRIEND_WB_TEST', { listId: U.viewId, wb: wb });
      out.textContent = r.ok ? '✓ Kết nối được – trang tính “' + (r.sheet || '') + '”.' : '✗ ' + r.error;
    } catch (err) { out.textContent = '✗ ' + err.message; }
    }, 'Đang kiểm tra ghi vào Sheet…');
  });
  $('#frWbSave').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const wb = readWb();
    if (wb.on && !FR.isWebAppUrl(wb.url)) { toast('URL ứng dụng web phải có dạng …/macros/s/…/exec', true); return; }
    U.lists = U.lists.map(function (x) { return x.id === U.viewId ? Object.assign({}, x, { wb: wb }) : x; });
    await saveLists();
    closeDlg($('#frWbDlg'));
    toast(wb.on ? 'Sẽ ghi kết quả vào Sheet sau mỗi lời mời' : 'Đã lưu (tắt ghi vào Sheet)');
    }, 'Đang lưu…');
  });

  // ============================================================ sự kiện
  $('#frStart').addEventListener('click', function () { openSrc(null); });
  $('#frNew').addEventListener('click', function () { openSrc(null); });
  $('#frEdit').addEventListener('click', function () { closeMenu(this); openSrc(U.viewId); });
  $('#frWbOpen').addEventListener('click', function () { closeMenu(this); openWb(); });
  function closeMenu(el) { const m = el.closest('details'); if (m) m.open = false; }
  $('#frTabs').addEventListener('click', function (e) {
    const b = e.target.closest('[data-fr-list]');
    if (!b) return;
    U.viewId = b.dataset.frList; U.chip = ''; render();
  });
  $('#frPanel').addEventListener('click', function (e) {
    const t = e.target.closest('.sub-tab');
    if (t) { showSub(t.dataset.frsub); return; }
    const c = e.target.closest('[data-fr-chip]');
    if (c) { U.chip = c.dataset.frChip; showSub('people'); render(); }
  });
  $('#frReload').addEventListener('click', function () { reload(U.viewId); });
  function goRefresh() {
    const l = list(); if (!l) return;
    const x = estimate(l);
    const max = Math.max(1, Math.min(x.ci.left, x.weekLeft, x.left));
    const cnt = Math.max(1, Math.min(max, Math.round(Number($('#frGoCount').value) || x.n)));
    const g0 = Math.max(20, Math.round(Number($('#frGoGap0').value) || x.e.gaps.friend[0]));
    const g1 = Math.max(g0, Math.round(Number($('#frGoGap1').value) || x.e.gaps.friend[1]));
    const e2 = Object.assign({}, x.e, { gaps: Object.assign({}, x.e.gaps, { friend: [g0, g1] }) });
    $('#frGoCount').max = String(max);
    $('#frGoLimits').textContent = 'Tối đa lượt này: ' + max + ' người (hôm nay còn ' + x.ci.left + '/' + x.ci.cap + ', tuần còn ' + x.weekLeft + ', danh sách còn ' + x.left + '). Muốn cao hơn: tăng giới hạn ngày/tuần trong Tốc độ & an toàn.';
    $('#frGoEst').innerHTML = 'Ước tính: <b>' + cnt + ' người, ~' + esc(FR.fmtMinutes(FR.estimateRunMs(e2, cnt))) + '</b> (chế độ “' + esc(x.e.label) + '”)' +
      (g0 < 60 ? '<br><span class="err">Nghỉ dưới 60 giây giữa các lời mời dễ bị Facebook giới hạn.</span>' : '');
    return { l: l, cnt: cnt, max: max, gaps: [g0, g1], x: x };
  }
  $('#frGo').addEventListener('click', function () {
    const l = list(); if (!l) return;
    const x = estimate(l);
    if (!x.n) { toast(estimateText(x).replace(/<[^>]+>/g, ''), true); return; }
    $('#frGoList').textContent = 'Danh sách: “' + (l.name || 'danh sách') + '”';
    $('#frGoCount').value = String(x.n);
    $('#frGoGap0').value = String(x.e.gaps.friend[0]);
    $('#frGoGap1').value = String(x.e.gaps.friend[1]);
    goRefresh();
    $('#frGoDlg').showModal();
  });
  ['#frGoCount', '#frGoGap0', '#frGoGap1'].forEach(function (id) { $(id).addEventListener('input', goRefresh); });
  $('#frGoOk').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const r = goRefresh(); if (!r) return;
    $('#frGoDlg').close();
    try { await send('FRIEND_START', { listId: r.l.id, count: r.cnt, gaps: r.gaps }); toast('Bắt đầu kết bạn: ' + r.cnt + ' người'); } catch (err) { toast(err.message, true); }
    }, 'Đang bắt đầu kết bạn…');
  });
  // "Hẹn giờ" trong hộp bắt đầu: lưu đúng thiết lập lượt này thành lịch thay vì chạy ngay
  $('#frGoSch').addEventListener('click', function () {
    const r = goRefresh(); if (!r) return;
    $('#frGoDlg').close();
    if (!window.FBGPSched) { toast('Chưa nạp được mục Lịch chạy', true); return; }
    window.FBGPSched.create({ label: 'Kết bạn ' + r.cnt + ' người – “' + (r.l.name || 'danh sách') + '”',
      msg: { type: 'FRIEND_START', listId: r.l.id, count: r.cnt, gaps: r.gaps } });
  });
  $('#frDry').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const l = list(); if (!l) return;
    if (!confirm('Chạy thử: tiện ích mở từng trang cá nhân, tìm nút Thêm bạn bè và báo sẽ bấm nút nào – KHÔNG gửi lời mời, không tính giới hạn.')) return;
    try { await send('FRIEND_START', { listId: l.id, dryRun: true }); toast('Bắt đầu chạy thử (không gửi lời mời)'); } catch (err) { toast(err.message, true); }
    }, 'Đang bắt đầu chạy thử…');
  });
  $('#frCopyCol').addEventListener('click', function () {
    closeMenu(this);
    const l = list(); if (!l) return;
    copyText(FR.resultColumn(l, U.status), 'Đã sao chép cột kết quả – dán vào ô ' + ((l.wb && l.wb.column) || 'G') + (l.hasHeader ? '2' : '1') + ' của Sheet');
  });
  $('#frCsv').addEventListener('click', function () {
    closeMenu(this);
    const l = list(); if (!l) return;
    const rows = [['Dòng', 'Tên', 'Trang cá nhân', 'Trạng thái', 'Ghi chú', 'Cập nhật']].concat((l.people || []).map(function (p) {
      const r = U.status[p.key] || {};
      return [p.row, p.name || r.name || '', p.url, FR.STATUS_LABEL[FR.statusOf(p, U.status)], r.note || r.error || '', r.t ? C.formatTime(r.t) : ''];
    }));
    download('ket-ban-' + C.localDate() + '.csv', FR.toCsv(rows), 'text/csv');
  });
  $('#frHistCsv').addEventListener('click', function () {
    const rows = [['Thời gian', 'Tên', 'Trang cá nhân', 'Kết quả', 'Ghi chú']].concat(histRows().map(function (e) { return [C.formatTime(e.t), e.name || '', e.url || '', FR.STATUS_LABEL[e.status] || e.status, e.note || '']; }));
    download('lich-su-ket-ban-' + C.localDate() + '.csv', FR.toCsv(rows), 'text/csv');
  });
  $('#frHistScope').addEventListener('change', renderHistory);
  $('#frDelete').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    closeMenu(__b);
    const l = list(); if (!l) return;
    if (isActive(U.run) && U.run.listId === l.id) { toast('Danh sách đang chạy – hãy dừng trước', true); return; }
    if (!confirm('Xoá danh sách “' + (l.name || '') + '”? Trạng thái đã gửi của từng người vẫn được giữ để không gửi lại.')) return;
    U.lists = U.lists.filter(function (x) { return x.id !== l.id; });
    U.viewId = null;
    await saveLists();
    render();
    }, 'Đang xoá…');
  });
  function saveSched(extra) {
    if (window.FBGPUI) window.FBGPUI.task('fr-sched', { label: 'Đang lưu lịch kết bạn…' });
    const end = function () { if (window.FBGPUI) window.FBGPUI.endTask('fr-sched'); };
    return send('FRIEND_SCHEDULE', { schedule: Object.assign({ on: $('#frSchedOn').checked, slots: $('#frSlots').value, listId: $('#frSchedList').value || null }, extra || {}) })
      .then(function (sc) { end(); U.sched = sc; renderSchedule(); }, function (err) { end(); toast(err.message, true); });
  }
  $('#frSchedOn').addEventListener('change', function () { saveSched(); });
  $('#frSlots').addEventListener('change', function () { saveSched(); });
  $('#frSchedList').addEventListener('change', function () { saveSched(); });
  $('#frResumeSched').addEventListener('click', function () {
    if (!confirm('Tiếp tục ngay? Facebook vừa giới hạn tài khoản – nên nghỉ đủ 2 ngày.')) return;
    saveSched({ resume: true }).then(render);
  });

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area && area !== 'local') return;
      let dirty = false;
      if (ch.friendLists) { U.lists = ch.friendLists.newValue || []; dirty = true; }
      if (ch.friendStatus) { U.status = ch.friendStatus.newValue || {}; dirty = true; }
      if (ch.friendLog) { U.log = ch.friendLog.newValue || []; dirty = true; }
      if (ch.friendState) { U.run = ch.friendState.newValue || null; dirty = true; }
      if (ch.friendSchedule) { U.sched = ch.friendSchedule.newValue || {}; dirty = true; }
      if (ch.pacing) { U.pacing = P.normalize(ch.pacing.newValue); dirty = true; }
      if (ch.pacingLog) { U.plog = ch.pacingLog.newValue; dirty = true; }
      if (!dirty) return;
      renderSoon();
    });
  }
  // mục đang ẩn (tab khác / trang chạy nền): không vẽ lại bảng lớn mỗi lần dữ liệu đổi, chỉ cập nhật thanh tiến trình
  let stale = false;
  function tabOn() { const t = document.getElementById('tab-friends'); return (!t || t.classList.contains('active')) && document.visibilityState !== 'hidden'; }
  function renderSoon() { if (tabOn()) { stale = false; render(); } else { stale = true; renderRun(); } }
  function renderStale() { if (stale && tabOn()) { stale = false; render(); } }
  document.addEventListener('fbgp:tab', function (e) { if (e.detail === 'friends') renderStale(); });
  document.addEventListener('visibilitychange', renderStale);
  window.FBGPFriendsUI = { state: U, render: render };
  (async function init() {
    const r = await chrome.storage.local.get(['friendLists', 'friendStatus', 'friendLog', 'friendState', 'friendSchedule', 'pacing', 'pacingLog']);
    U.lists = r.friendLists || []; U.status = r.friendStatus || {}; U.log = r.friendLog || []; U.run = r.friendState || null;
    U.sched = Object.assign({ on: false, slots: ['09:00', '12:00', '15:00'] }, r.friendSchedule || {});
    U.pacing = P.normalize(r.pacing); U.plog = r.pacingLog || null;
    window.FBGPFriendsUI.ready = true;
    render();
  })().catch(function (e) { console.warn('[FBGP] friends-ui', e); });
})();
