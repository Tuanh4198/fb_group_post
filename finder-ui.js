/* Bảng điều khiển – mục "Tìm & tham gia nhóm" (cụm từ khoá, kết quả tìm, đánh giá, tham gia, lịch sử). */
(function () {
  'use strict';
  /** Hẹn giờ lặp chỉ chạy khi trang đang hiện (ui-common.js); thiếu ui-common -> setInterval thường. */
  function every(fn, ms) { return window.FBGPUI && window.FBGPUI.every ? window.FBGPUI.every(fn, ms) : setInterval(fn, ms); }
  const C = window.FBGPCommon;
  const F = window.FBGPFinder;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };
  if (!$('#tab-finder')) return;

  const DEFAULTS = {
    perKeyword: 20, kwDelayMin: 8, kwDelayMax: 20, joinDelayMin: 60, joinDelayMax: 150, dailyCap: 15,
    minMembers: 1000, minScore: 0, privacy: '', hideMember: true, nameHasKeyword: false, exclude: '', sort: 'members',
    testKeyword: 'tuyển sale bất động sản', sampleAnswerOn: false, sampleAnswer: '',
    reviewCap: 30, reviewAgeDays: 14, reviewFeed: true, autoReview: true, weights: null, autoAgreeRules: false, joinAsProfile: true
  };
  const U = {
    clusters: [], results: {}, settings: Object.assign({}, DEFAULTS), finder: null, joinLog: [], groupLists: [], history: [],
    editId: null, viewId: null, sel: new Set(), ready: false, draft: false, sub: 'suggest', joinedFilter: '', runOpen: false
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ico(name) { return '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
  let toastTimer = null;
  function toast(msg, isErr) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, isErr ? 6000 : 3000);
  }
  function save(obj) { return chrome.storage.local.set(obj); }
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
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function copyText(text) {
    const done = function () { toast('Đã sao chép nhật ký – dán gửi cho người hỗ trợ'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    else fallback();
    function fallback() {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Không sao chép được', true); }
      ta.remove();
    }
  }
  function isActive(f) { return !!f && (f.status === 'running' || f.status === 'paused'); }
  function postingActive() {
    return chrome.storage.local.get('runState').then(function (r) { const s = r.runState; return !!s && (s.status === 'running' || s.status === 'paused'); });
  }
  function shortTime(ts) {
    if (!ts) return '—';
    const full = C.formatTime(ts);
    return C.localDate(ts) === C.localDate() ? full.slice(0, 5) : full.slice(0, 5) + ' ' + full.slice(9, 14);
  }
  const ST_CLASS = {
    pending: 'st-pending', working: 'st-posting', done: 'st-success', reviewed: 'st-success', joined: 'st-success', already_joined: 'st-success',
    pending_approval: 'st-pending_approval', already_pending: 'st-pending_approval', questions: 'st-skipped st-questions', rules: 'st-skipped st-questions',
    join_as: 'st-skipped st-questions', would_join: 'st-pending_approval', unavailable: 'st-error', error: 'st-error', skipped: 'st-skipped', cancelled: 'st-cancelled'
  };
  function badge(status, label) {
    return '<span class="badge ' + (ST_CLASS[status] || 'st-pending') + '">' + esc(label || F.JOIN_LABELS[status] || status) + '</span>';
  }

  // ============================================================ cụm từ khoá
  // ============================================================ cụm từ khoá (thanh tab)
  function cluster(id) { return U.clusters.find(function (c) { return c.id === id; }) || null; }
  const ATTN = ['questions', 'rules', 'join_as'];
  function needsAttention(r) { return (r.state || 'none') === 'none' && ATTN.indexOf(r.joinStatus) >= 0; }
  /** Số liệu một cụm: tổng, đạt yêu cầu, đã tham gia, chờ duyệt, cần trả lời. */
  function statsOf(c) {
    const res = c ? U.results[c.id] : null;
    const all = res && res.items ? res.items : [];
    const ok = all.length ? candRows(c, all, true).length : 0;
    return {
      total: all.length, ok: ok,
      joined: all.filter(function (r) { return r.state === 'joined'; }).length,
      pending: all.filter(function (r) { return r.state === 'pending'; }).length,
      attention: all.filter(needsAttention).length
    };
  }
  function renderClusters() {
    const has = U.clusters.length > 0;
    $('#fcEmpty').classList.toggle('hidden', has || U.draft);
    $('#fcWork').classList.toggle('hidden', !has && !U.draft);
    const runId = U.finder && isActive(U.finder) ? U.finder.clusterId : null;
    $('#fcList').innerHTML = U.clusters.map(function (c) {
      const s = statsOf(c);
      const on = !U.draft && c.id === U.editId;
      const info = s.total ? s.ok + ' đề xuất' + (s.joined ? ', ' + s.joined + ' đã vào' : '') : 'Chưa tìm';
      const meta = s.total ? '<span class="fc-tab-count">' + s.ok + '</span>' : '';
      return '<button type="button" class="fc-tab' + (on ? ' is-active' : '') + '" role="tab" aria-selected="' + on + '" data-id="' + esc(c.id) + '" title="' + esc(c.name + ' – ' + info) + '">' +
        '<span class="fc-tab-name">' + esc(c.name) + '</span>' + meta +
        (c.id === runId ? '<span class="fc-live" title="Đang chạy"></span>' : '') + '</button>';
    }).join('');
    $('#fcNew').classList.toggle('is-active', U.draft);
    $('#fcNew').setAttribute('aria-selected', String(U.draft));
    const act = $('#fcList .fc-tab.is-active');
    if (act && act.scrollIntoView && U.ready) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  $('#fcList').addEventListener('click', function (e) {
    const it = e.target.closest('[data-id]');
    if (it) openCluster(it.dataset.id);
  });
  function openCluster(id) {
    const c = id ? cluster(id) : null;
    if (c && U.draft) U.sub = 'suggest';
    U.draft = !c;
    U.editId = c ? c.id : null;
    $('#fcName').value = c ? c.name : '';
    $('#fcKeywords').value = c ? c.keywords.join('\n') : '';
    $('#fcAutoJoin').checked = !!(c && c.autoJoin);
    $('#fcAutoMax').value = c && c.autoJoinMax ? String(c.autoJoinMax) : '';
    if (c && U.viewId !== c.id) { U.viewId = c.id; U.sel = new Set(); U.joinedFilter = ''; }
    if (!c) { U.viewId = null; U.sel = new Set(); U.sub = 'setup'; }
    else if (U.ready) save({ finderUi: { clusterId: c.id } });
    renderMode();
    renderClusterInfo();
    renderClusters();
    renderReview();
    renderJoinHistory();
    showSub(U.sub);
    if (!c) $('#fcName').focus();
  }
  function renderChips() {
    const kws = F.parseKeywords($('#fcKeywords').value);
    const box = $('#fcChips');
    box.innerHTML = kws.length
      ? kws.slice(0, 12).map(function (k) { return '<button type="button" class="kw-chip" data-go="setup" title="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') +
        '<button type="button" class="kw-chip kw-more hidden" data-go="setup"></button>' +
        '<button type="button" class="kw-edit" data-go="setup" title="Sửa từ khoá" aria-label="Sửa từ khoá">' + ico('edit') + '</button>'
      : '<button type="button" class="kw-chip kw-add" data-go="setup">' + ico('plus') + 'Thêm từ khoá</button>';
    box.dataset.total = String(kws.length);
    fitChips();
  }
  // chỉ hiện số chip vừa một hàng, phần còn lại gom vào "+N"
  function fitChips() {
    const box = $('#fcChips');
    const more = box.querySelector('.kw-more');
    if (!more) return;
    const chips = Array.prototype.slice.call(box.querySelectorAll('.kw-chip:not(.kw-more)'));
    const total = Number(box.dataset.total) || chips.length;
    chips.forEach(function (c) { c.classList.remove('hidden'); });
    let shown = chips.length;
    const sync = function () {
      const rest = total - shown;
      more.textContent = '+' + rest;
      more.title = rest + ' từ khoá nữa';
      more.classList.toggle('hidden', rest <= 0);
    };
    sync();
    if (!box.clientWidth) return;
    while (shown > 0 && box.scrollWidth > box.clientWidth + 1) { chips[--shown].classList.add('hidden'); sync(); }
  }
  if (window.ResizeObserver) new ResizeObserver(function () { fitChips(); }).observe($('#fcChips'));
  function renderClusterInfo() {
    const kws = F.parseKeywords($('#fcKeywords').value);
    const c = U.editId ? cluster(U.editId) : null;
    const name = $('#fcName').value.trim() || (c && c.name) || '';
    const l = F.clusterList(U.groupLists, c || { name: name });
    $('#fcInfo').innerHTML = '<b>' + kws.length + '</b> từ khoá' +
      (name ? ' – nhóm sẽ lưu vào danh sách <b>“' + esc(l ? l.name : name) + '”</b>' + (l ? ' (' + (l.groups || []).length + ' nhóm)' : ' (sẽ tạo mới)') : '');
    renderChips();
  }
  // ---- chế độ khi tìm: "Tìm & đề xuất" (mặc định) / "Tìm & tham gia luôn" (lưu theo cụm)
  function modeVals() {
    const max = Math.floor(Number($('#fcAutoMax').value) || 0);
    return { autoJoin: $('#fcAutoJoin').checked, autoJoinMax: Math.max(0, Math.min(100, max)) };
  }
  function renderMode() {
    const m = modeVals();
    $('#fcSearch').innerHTML = m.autoJoin ? ico('join') + 'Lưu, tìm &amp; tham gia luôn' : ico('search') + 'Lưu, tìm &amp; đề xuất';
    $$('.fc-mode .seg-btn').forEach(function (b) { b.setAttribute('aria-pressed', String((b.dataset.mode === 'join') === m.autoJoin)); });
    $('#fcAutoMax').disabled = !m.autoJoin;
    $('#fcAutoMaxWrap').classList.toggle('hidden', !m.autoJoin);
    const cap = Number(U.settings.dailyCap) || 15;
    $('#fcModeHint').classList.toggle('is-quiet', !m.autoJoin);
    $('#fcModeHint').innerHTML = m.autoJoin
      ? 'Tìm, chấm điểm rồi tự tham gia các nhóm đạt bộ lọc ở tab Đề xuất, điểm cao trước, trong giới hạn ' + cap + ' nhóm/ngày' + (m.autoJoinMax ? ' và tối đa ' + m.autoJoinMax + ' nhóm/lượt' : '') + '.'
      : 'Tiện ích chỉ tìm và đánh giá – bạn tự chọn nhóm để tham gia.';
  }
  async function saveMode() {
    renderMode();
    const c = U.editId ? cluster(U.editId) : null;
    if (!c) return;
    const m = modeVals();
    if (!!c.autoJoin === m.autoJoin && (c.autoJoinMax || 0) === m.autoJoinMax) return;
    c.autoJoin = m.autoJoin; c.autoJoinMax = m.autoJoinMax;
    await save({ finderClusters: U.clusters });
  }
  $('#fcAutoJoin').addEventListener('change', saveMode);
  $$('.fc-mode .seg-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      $('#fcAutoJoin').checked = b.dataset.mode === 'join';
      saveMode();
    });
  });
  $('#fcAutoMax').addEventListener('change', saveMode);
  $('#fcAutoMax').addEventListener('input', renderMode);
  $('#fcKeywords').addEventListener('input', renderClusterInfo);
  $('#fcName').addEventListener('input', renderClusterInfo);
  $('#fcName').addEventListener('keydown', function (e) { if (e.key === 'Escape' && U.editId) { $('#fcName').value = cluster(U.editId).name; $('#fcName').blur(); } });
  $('#fcName').addEventListener('change', async function () {
    const c = U.editId ? cluster(U.editId) : null;
    if (!c || $('#fcName').value.trim() === c.name) return;
    const r = await saveCluster();
    if (r) toast('Đã đổi tên cụm thành “' + r.name + '”');
  });
  $('#fcNew').addEventListener('click', function () { openCluster(null); });
  $('#fcStart').addEventListener('click', function () { openCluster(null); });

  async function saveCluster() {
    const name = $('#fcName').value.trim();
    const kws = F.parseKeywords($('#fcKeywords').value);
    if (!name) { toast('Vui lòng nhập tên cụm', true); $('#fcName').focus(); return null; }
    if (!kws.length) { toast('Nhập ít nhất 1 từ khoá', true); showSub('setup'); $('#fcKeywords').focus(); return null; }
    const dupName = U.clusters.find(function (c) { return c.id !== U.editId && c.name.trim().toLowerCase() === name.toLowerCase(); });
    if (dupName) { toast('Đã có cụm tên “' + name + '”', true); return null; }
    const now = Date.now();
    let c = U.editId ? cluster(U.editId) : null;
    const mode = modeVals();
    const isNew = !c;
    if (c) Object.assign(c, { name: name, keywords: kws, autoJoin: mode.autoJoin, autoJoinMax: mode.autoJoinMax, updatedAt: now });
    else {
      c = { id: C.uid('fc_'), name: name, keywords: kws, listId: null, autoJoin: mode.autoJoin, autoJoinMax: mode.autoJoinMax, createdAt: now, updatedAt: now };
      U.clusters.push(c);
    }
    const l = F.clusterList(U.groupLists, c);
    if (l) c.listId = l.id;
    U.editId = c.id; U.viewId = c.id; U.draft = false;
    if (isNew) U.sub = 'suggest';
    await save({ finderClusters: U.clusters, finderUi: { clusterId: c.id } });
    $('#fcKeywords').value = kws.join('\n');
    renderClusters(); renderClusterInfo(); renderReview(); showSub(U.sub);
    return c;
  }
  $('#fcForm').addEventListener('submit', function (e) {
    const __b = $('#fcForm [type=submit]');
    busy(__b, async function () {
    e.preventDefault();
    const a = document.activeElement;
    if (a && a.closest && a.closest('.fd-filters, .fs-settings, .fc-actions')) return; // Enter trong ô lọc/cài đặt: không lưu cụm
    const c = await saveCluster();
    if (c) toast('Đã lưu cụm “' + c.name + '”');
    }, 'Đang lưu cụm…');
  });
  $('#fcSearch').addEventListener('click', function () {
    const __b = this;
    const sch = !!(window.FBGPSched && window.FBGPSched.take());   // bấm nút đồng hồ: hẹn giờ thay vì chạy ngay
    busy(__b, async function () {
    const c = await saveCluster();
    if (!c) return;
    const mode = modeVals();
    if (sch) {
      window.FBGPSched.create({ label: (mode.autoJoin ? 'Tìm & tham gia luôn' : 'Tìm & đề xuất') + ' – cụm “' + c.name + '” (' + c.keywords.length + ' từ khoá)',
        msg: { type: 'FINDER_SEARCH', clusterId: c.id, autoJoin: mode.autoJoin, autoJoinMax: mode.autoJoinMax } });
      return;
    }
    if (await postingActive()) { toast('Đang có chiến dịch đăng bài chạy – hãy dừng nó trước', true); return; }
    try {
      await send('FINDER_SEARCH', { clusterId: c.id, autoJoin: mode.autoJoin, autoJoinMax: mode.autoJoinMax });
      toast('Đang tìm nhóm cho ' + c.keywords.length + ' từ khoá trong cửa sổ chạy nền' + (mode.autoJoin ? ' – xong sẽ tự tham gia các nhóm đạt yêu cầu' : ' – xong sẽ hiện danh sách đề xuất'));
    } catch (err) { toast(err.message, true); }
    }, 'Đang bắt đầu tìm…');
  });
  $('#fcDelete').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const c = U.editId ? cluster(U.editId) : null;
    if (!c) { if (U.clusters[0]) openCluster(U.clusters[0].id); else { U.draft = false; renderClusters(); } return; }
    if (!confirm('Xoá cụm “' + c.name + '” và kết quả tìm kiếm của cụm? Danh sách nhóm đã lưu vẫn được giữ.')) return;
    U.clusters = U.clusters.filter(function (x) { return x.id !== c.id; });
    delete U.results[c.id];
    await save({ finderClusters: U.clusters, finderResults: U.results });
    U.editId = null; U.viewId = null; U.sel = new Set(); U.draft = false; U.sub = 'suggest';
    if (U.clusters[0]) openCluster(U.clusters[0].id); else { renderClusters(); renderReview(); }
    toast('Đã xoá cụm');
    }, 'Đang xoá…');
  });

  // ---- tab con + lối tắt
  function showSub(name) {
    if (U.draft) name = 'setup';
    U.sub = name;
    $$('#fcForm .sub-tab').forEach(function (b) {
      const on = b.dataset.sub === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
      b.disabled = U.draft && b.dataset.sub !== 'setup';
    });
    $$('#fcForm .sub-panel').forEach(function (p) { p.classList.toggle('hidden', p.dataset.panel !== name); });
    $('#fdKpis').classList.toggle('hidden', U.draft);
  }
  $('#fcForm').addEventListener('click', function (e) {
    const t = e.target.closest('.sub-tab');
    if (t && !t.disabled) { showSub(t.dataset.sub); return; }
    const g = e.target.closest('[data-go]');
    if (g) {
      showSub('setup');
      if (g.dataset.go === 'probe') { $('#fsAdvanced').open = true; $('#fsProbeBox').scrollIntoView({ block: 'center' }); $('#fsTestKw').focus(); }
      else $('#fcKeywords').focus();
      return;
    }
    const k = e.target.closest('.kpi[data-k]');
    if (k) {
      const key = k.dataset.k;
      if (key === 'total' || key === 'ok') { showSub('suggest'); return; }
      U.joinedFilter = key; renderJoined(); showSub('joined');
    }
  });

  // ============================================================ kết quả + đánh giá
  function filters() {
    return {
      minMembers: Number($('#fdMin').value) || 0,
      privacy: $('#fdPrivacy').value,
      hideMember: $('#fdHideMember').checked,
      nameHasKeyword: $('#fdNameKw').checked,
      exclude: $('#fdExclude').value
    };
  }
  function historyFor(key) {
    const h = F.postHistoryFor(U.history, key);
    // v1.7.0: số bài bị quản trị viên gỡ (từ "Theo dõi bài đã đăng")
    const t = U.tracked && U.tracked[String(key || '').toLowerCase()];
    if (t && t.posts) h.removed = t.posts.filter(function (p) { return p.status === 'removed'; }).length;
    return h;
  }
  /** Điểm hiển thị: tính lại theo trọng số hiện tại + lịch sử đăng của bạn. */
  function qualityOf(r, c) {
    if (!r.metrics) return null;
    return F.scoreGroup(Object.assign({ name: r.name }, r.metrics), { keywords: (c && c.keywords) || [], history: historyFor(r.key) }, U.settings.weights || {});
  }
  /** Các dòng qua bộ lọc hiện tại (forceHide = luôn ẩn nhóm đã tham gia/chờ duyệt). */
  function candRows(c, items, forceHide) {
    const f = filters();
    if (forceHide) f.hideMember = true;
    let rows = F.filterResults(items, f);
    const minScore = Number($('#fdMinScore').value) || 0;
    rows = rows.map(function (r) { return Object.assign({}, r, { q: qualityOf(r, c) }); });
    if (minScore) rows = rows.filter(function (r) { return r.q && r.q.score >= minScore; });
    return rows;
  }
  function viewRows() {
    const c = U.viewId ? cluster(U.viewId) : null;
    const res = c ? U.results[c.id] : null;
    if (!res || !res.items) return { c: c, all: [], rows: [] };
    let rows = candRows(c, res.items, false);
    const sort = $('#fdSort').value;
    if (sort === 'score') rows.sort(function (a, b) { return (b.q ? b.q.score : -1) - (a.q ? a.q.score : -1) || (b.members || 0) - (a.members || 0); });
    else rows = F.sortResults(rows, sort);
    return { c: c, all: res.items, rows: rows };
  }
  function stateHtml(r) {
    const st = r.state || 'none';
    let h = st === 'none' ? '' : '<span class="fd-state fd-state--' + esc(st) + '">' + esc(F.STATE_LABELS[st]) + '</span>';
    if (r.joinStatus && ['questions', 'rules', 'join_as', 'unavailable', 'error'].indexOf(r.joinStatus) >= 0) h += '<div>' + badge(r.joinStatus) + '</div>';
    if (r.autoSkip && st === 'none') h += '<div class="fd-skip" title="Lý do chưa tự tham gia">' + esc(r.autoSkip) + '</div>';
    return h;
  }
  function scoreHtml(r) {
    if (!r.q) return '<span class="fd-score-none">' + (r.reviewedAt ? 'Không đọc được' : 'Chưa chấm') + '</span>';
    const q = r.q;
    const reasons = q.reasons.map(function (x) { return '<li class="fd-r fd-r--' + esc(x.kind) + '">' + esc(x.t) + '</li>'; }).join('');
    return '<details class="fd-score"><summary title="Xem lý do"><span class="fd-score-num fd-q--' + esc(q.label) + '">' + q.score + '</span>' +
      '<span class="fd-score-label">' + esc(q.labelText) + '</span></summary>' +
      '<div class="fd-score-pop"><ul class="fd-reasons">' + (reasons || '<li class="fd-r">Không có ghi chú</li>') + '</ul>' +
      '<div class="muted small">Chấm ngày ' + esc(C.formatDateVi(C.localDate(r.reviewedAt))) + '</div></div></details>';
  }
  function renderKpis() {
    const c = U.viewId ? cluster(U.viewId) : null;
    const s = statsOf(c);
    const k = function (key, n, label, cls) {
      return '<button type="button" class="kpi' + (cls ? ' ' + cls : '') + '" data-k="' + key + '"><b>' + n + '</b><span>' + label + '</span></button>';
    };
    $('#fdKpis').innerHTML = !s.total ? '' :
      k('total', s.total, 'tìm được') + k('ok', s.ok, 'đạt yêu cầu', 'kpi--accent') + k('joined', s.joined, 'đã tham gia', s.joined ? 'kpi--ok' : '') +
      k('pending', s.pending, 'chờ duyệt', s.pending ? 'kpi--warn' : '') + k('attention', s.attention, 'cần trả lời', s.attention ? 'kpi--violet' : '');
    $('#fdCntSuggest').textContent = s.total ? String(s.ok) : '';
    $('#fdCntJoined').textContent = s.joined + s.pending + s.attention ? String(s.joined + s.pending + s.attention) : '';
  }
  function renderReview() {
    const v = viewRows();
    const has = v.c && v.all.length;
    $('#fdReviewEmpty').classList.toggle('hidden', !!has);
    $('#fdReviewBody').classList.toggle('hidden', !has);
    renderKpis();
    renderJoined();
    if (!has) { $('#fdReviewCount').textContent = ''; return; }
    const reviewed = v.all.filter(function (r) { return r.metrics; }).length;
    $('#fdReviewCount').textContent = v.rows.length + ' / ' + v.all.length + ' nhóm' + (reviewed < v.all.length ? ', ' + (v.all.length - reviewed) + ' chưa chấm' : '');
    const keys = new Set(v.all.map(function (r) { return r.key; }));
    U.sel.forEach(function (k) { if (!keys.has(k)) U.sel.delete(k); });
    const l = F.clusterList(U.groupLists, v.c);
    const cross = C.groupListIndex(U.groupLists, null);
    $('#fdRows').innerHTML = v.rows.length ? v.rows.map(function (r) {
      const lists = cross[r.key] || [];
      const inOwn = l && lists.some(function (x) { return x.id === l.id; });
      const others = lists.filter(function (x) { return !l || x.id !== l.id; });
      const tags = (r.privacy === 'private' ? '<span class="fd-tag">' + ico('lock') + 'Riêng tư</span>' : '') +
        (inOwn ? '<span class="gl-badge gl-badge--new">Đã lưu</span>' : '') +
        others.slice(0, 2).map(function (o) { return '<span class="gl-badge gl-badge--cross">Có trong: ' + esc(o.name) + '</span>'; }).join('') +
        (others.length > 2 ? '<span class="gl-badge gl-badge--more">+' + (others.length - 2) + '</span>' : '');
      return '<tr data-key="' + esc(r.key) + '"' + (U.sel.has(r.key) ? ' class="is-sel"' : '') + '>' +
        '<td class="c-check"><input type="checkbox" class="fd-check" data-key="' + esc(r.key) + '"' + (U.sel.has(r.key) ? ' checked' : '') + ' aria-label="Chọn ' + esc(r.name || r.id) + '"></td>' +
        '<td class="c-score">' + scoreHtml(r) + '</td>' +
        '<td class="fd-name"><a href="' + esc(r.url) + '" target="_blank" rel="noopener" title="Tìm thấy qua: ' + esc((r.keywords || []).join(', ')) + '">' + esc(r.name || r.id) + '</a>' +
        (tags ? '<div class="fd-sub">' + tags + '</div>' : '') + '</td>' +
        '<td class="c-num"><span class="fd-mem">' + esc(F.formatMembers(r.members)) + '</span></td>' +
        '<td class="c-act">' + esc(r.activity || (r.metrics && r.metrics.postsToday != null ? r.metrics.postsToday + ' bài hôm nay' : '–')) + '</td>' +
        '<td class="c-state">' + stateHtml(r) + '</td></tr>';
    }).join('') : '<tr class="fd-norow"><td colspan="6">Không có nhóm nào khớp bộ lọc – thử giảm “Thành viên từ” hoặc bỏ bớt điều kiện ở tab Từ khoá &amp; bộ lọc.</td></tr>';
    const visSel = v.rows.filter(function (r) { return U.sel.has(r.key); }).length;
    const all = $('#fdSelAll');
    all.checked = v.rows.length > 0 && visSel === v.rows.length;
    all.indeterminate = visSel > 0 && visSel < v.rows.length;
    $('#fdSelCount').textContent = U.sel.size ? 'Đã chọn ' + U.sel.size : '';
    const selItems = selected();
    const joinable = selItems.filter(function (r) { return r.state !== 'joined' && r.state !== 'pending'; }).length;
    const used = F.joinsToday(U.joinLog, Date.now());
    const cap = Number(U.settings.dailyCap) || 15;
    $('#fdActInfo').textContent = U.sel.size
      ? 'Hôm nay đã tham gia ' + used + '/' + cap
      : 'Tích chọn nhóm để tham gia hoặc lưu vào danh sách. Hôm nay đã tham gia ' + used + '/' + cap + '.';
    $('#fdJoinLabel').textContent = joinable ? 'Tham gia ' + joinable + ' nhóm đã chọn' : 'Tham gia nhóm đã chọn';
    $('#fcForm .fd-dock').classList.toggle('has-sel', U.sel.size > 0);
    const busy = isActive(U.finder);
    $('#fdJoin').disabled = !joinable || busy;
    if ($('#fdJoinDry')) $('#fdJoinDry').disabled = !joinable || busy;
    $('#fdSave').disabled = !U.sel.size;
    $('#fdReviewBtn').disabled = !U.sel.size || busy;
  }
  function selected() {
    const c = U.viewId ? cluster(U.viewId) : null;
    const res = c ? U.results[c.id] : null;
    return res && res.items ? res.items.filter(function (r) { return U.sel.has(r.key); }) : [];
  }
  $('#fdRows').addEventListener('change', function (e) {
    const cb = e.target.closest('.fd-check');
    if (!cb) return;
    if (cb.checked) U.sel.add(cb.dataset.key); else U.sel.delete(cb.dataset.key);
    renderReview();
  });
  // bấm vào dòng (ngoài liên kết/điểm) cũng chọn
  $('#fdRows').addEventListener('click', function (e) {
    if (e.target.closest('a, input, details, button')) return;
    const tr = e.target.closest('tr[data-key]');
    if (tr) tr.querySelector('.fd-check').click();
  });
  $('#fdSelAll').addEventListener('change', function () {
    const rows = viewRows().rows;
    rows.forEach(function (r) { if ($('#fdSelAll').checked) U.sel.add(r.key); else U.sel.delete(r.key); });
    renderReview();
  });
  // bộ lọc -> lưu vào cài đặt
  function saveFilters() {
    Object.assign(U.settings, filters(), { minScore: Number($('#fdMinScore').value) || 0, sort: $('#fdSort').value });
    save({ finderSettings: U.settings });
    renderReview(); renderClusters();
  }
  ['#fdMin', '#fdPrivacy', '#fdHideMember', '#fdNameKw', '#fdExclude', '#fdSort', '#fdMinScore'].forEach(function (s) {
    $(s).addEventListener($(s).type === 'text' || $(s).type === 'number' ? 'input' : 'change', saveFilters);
  });
  $('#fdSave').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const c = U.viewId ? cluster(U.viewId) : null;
    const items = selected();
    if (!c || !items.length) return;
    const r = await chrome.storage.local.get('groupLists');
    const lists = C.migrateGroupLists(r.groupLists || []).lists;
    const sv = F.saveToClusterList(lists, c, items.map(function (x) {
      const q = qualityOf(x, c);
      return { url: x.url, name: x.name, quality: q ? { score: q.score, label: q.label, reviewedAt: x.reviewedAt } : null };
    }), Date.now());
    // gắn điểm đánh giá vào nhóm trong danh sách
    const l = sv.lists.find(function (x) { return x.id === sv.listId; });
    const qmap = {};
    items.forEach(function (x) { const q = qualityOf(x, c); if (q) qmap[x.key] = { score: q.score, label: q.label, reviewedAt: x.reviewedAt }; });
    l.groups = l.groups.map(function (g) { const k = C.groupKey(g); return qmap[k] ? Object.assign({}, g, { quality: qmap[k] }) : g; });
    c.listId = sv.listId;
    U.groupLists = sv.lists;
    await save({ groupLists: sv.lists, finderClusters: U.clusters });
    toast((sv.created ? 'Đã tạo danh sách “' + l.name + '” và ' : 'Đã ') + 'thêm ' + sv.added + ' nhóm' + (sv.skipped ? ' (' + sv.skipped + ' nhóm đã có sẵn)' : ''));
    renderReview(); renderClusters(); renderClusterInfo();
    }, 'Đang lưu…');
  });
  $('#fdReviewBtn').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const c = U.viewId ? cluster(U.viewId) : null;
    const items = selected();
    if (!c || !items.length) return;
    if (await postingActive()) { toast('Đang có chiến dịch đăng bài chạy – hãy dừng nó trước', true); return; }
    const fresh = items.filter(function (x) { return !F.needsReview(x, Date.now(), U.settings.reviewAgeDays); }).length;
    let force = false;
    if (fresh === items.length) {
      if (!confirm('Các nhóm đã chọn vừa được chấm điểm trong ' + U.settings.reviewAgeDays + ' ngày qua. Chấm lại?')) return;
      force = true;
    }
    try {
      await send('FINDER_REVIEW', { clusterId: c.id, groups: items.map(function (x) { return { url: x.url, name: x.name }; }), force: force });
      toast('Đang chấm điểm ' + Math.min(items.length - (force ? 0 : fresh), U.settings.reviewCap) + ' nhóm (đọc trang Giới thiệu)');
    } catch (err) { toast(err.message, true); }
    }, 'Đang bắt đầu chấm điểm…');
  });
  $('#fdJoin').addEventListener('click', function () {
    const __b = this;
    const sch = !!(window.FBGPSched && window.FBGPSched.take());
    busy(__b, async function () {
    const c = U.viewId ? cluster(U.viewId) : null;
    const items = selected().filter(function (r) { return r.state !== 'joined' && r.state !== 'pending'; });
    if (!c || !items.length) { if (sch) toast('Hãy chọn nhóm cần tham gia trước', true); return; }
    if (sch) {
      window.FBGPSched.create({ label: 'Tham gia ' + items.length + ' nhóm – cụm “' + c.name + '”',
        msg: { type: 'FINDER_JOIN', clusterId: c.id, groups: items.map(function (x) { return { url: x.url, name: x.name }; }) } });
      return;
    }
    if (await postingActive()) { toast('Đang có chiến dịch đăng bài chạy – hãy dừng nó trước', true); return; }
    const used = F.joinsToday(U.joinLog, Date.now());
    const cap = Number(U.settings.dailyCap) || 15;
    const left = Math.max(0, cap - used);
    if (!left) { toast('Hôm nay đã tham gia ' + used + '/' + cap + ' nhóm – để mai làm tiếp', true); return; }
    const poor = items.filter(function (r) { const q = qualityOf(r, c); return q && q.label === 'poor'; }).length;
    const msg = 'Tham gia ' + items.length + ' nhóm đã chọn?\n' +
      '• Hôm nay còn ' + left + ' lượt (giới hạn ' + cap + '/ngày) – dừng khi hết lượt.\n' +
      '• Nghỉ ' + U.settings.joinDelayMin + '–' + U.settings.joinDelayMax + ' giây giữa các nhóm.\n' +
      '• Nhóm có câu hỏi sẽ KHÔNG được trả lời – đánh dấu để bạn tự trả lời.' +
      (poor ? '\n• ' + poor + ' nhóm có điểm Kém.' : '');
    if (!confirm(msg)) return;
    try {
      await send('FINDER_JOIN', { clusterId: c.id, groups: items.map(function (x) { return { url: x.url, name: x.name }; }) });
      U.sel = new Set();
      renderReview();
      toast('Bắt đầu tham gia ' + items.length + ' nhóm');
    } catch (err) { toast(err.message, true); }
    }, 'Đang bắt đầu tham gia…');
  });

  // chạy thử: mở từng nhóm, tìm nút Tham gia, báo nút sẽ bấm – không tham gia, không tính giới hạn
  if ($('#fdJoinDry')) $('#fdJoinDry').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const c = U.viewId ? cluster(U.viewId) : null;
    const items = selected().filter(function (r) { return r.state !== 'joined' && r.state !== 'pending'; });
    if (!c || !items.length) return;
    if (!confirm('Chạy thử với ' + items.length + ' nhóm đã chọn?\nTiện ích mở từng nhóm và tìm nút Tham gia nhưng KHÔNG bấm. Kết quả hiện ở thanh tiến trình.')) return;
    try {
      await send('FINDER_JOIN', { clusterId: c.id, dryRun: true, groups: items.map(function (x) { return { url: x.url, name: x.name }; }) });
      toast('Bắt đầu chạy thử ' + items.length + ' nhóm (không tham gia)');
    } catch (err) { toast(err.message, true); }
    }, 'Đang bắt đầu chạy thử…');
  });

  // ============================================================ đã tham gia (theo cụm)
  const JOINED_FILTERS = [['', 'Tất cả'], ['joined', 'Đã tham gia'], ['pending', 'Chờ duyệt'], ['attention', 'Cần trả lời']];
  function joinedKind(r) { return r.state === 'joined' ? 'joined' : r.state === 'pending' ? 'pending' : needsAttention(r) ? 'attention' : ''; }
  function renderJoined() {
    const c = U.viewId ? cluster(U.viewId) : null;
    const res = c ? U.results[c.id] : null;
    const all = (res && res.items ? res.items : []).filter(joinedKind);
    const counts = { '': all.length };
    all.forEach(function (r) { const k = joinedKind(r); counts[k] = (counts[k] || 0) + 1; });
    if (U.joinedFilter && !counts[U.joinedFilter]) U.joinedFilter = '';
    $('#fdJoinedChips').innerHTML = all.length ? JOINED_FILTERS.filter(function (f) { return !f[0] || counts[f[0]]; }).map(function (f) {
      return '<button type="button" class="chip' + (U.joinedFilter === f[0] ? ' is-active' : '') + '" data-jf="' + f[0] + '">' + f[1] + ' <b>' + (counts[f[0]] || 0) + '</b></button>';
    }).join('') : '';
    $('#fdJoinedEmpty').classList.toggle('hidden', all.length > 0);
    $('#fdJoinedWrap').classList.toggle('hidden', !all.length);
    const last = {};
    U.joinLog.forEach(function (e) { if (e.id && (!last[e.id] || last[e.id] < e.t)) last[e.id] = e.t; });
    const rows = all.filter(function (r) { return !U.joinedFilter || joinedKind(r) === U.joinedFilter; });
    $('#fdJoinedRows').innerHTML = rows.map(function (r) {
      const k = joinedKind(r);
      const b = k === 'joined' ? badge('joined') : k === 'pending' ? badge('pending_approval') : badge(r.joinStatus);
      const act = k === 'attention' ? (r.joinStatus === 'rules' ? 'Mở để đồng ý quy tắc' : r.joinStatus === 'join_as' ? 'Mở để tham gia' : 'Mở để trả lời') : 'Mở nhóm';
      return '<tr><td class="fd-name"><a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.name || r.id) + '</a></td>' +
        '<td class="c-num">' + esc(F.formatMembers(r.members)) + '</td><td class="c-state">' + b + '</td>' +
        '<td class="c-when">' + esc(shortTime(last[r.id])) + '</td>' +
        '<td class="c-open"><a class="btn ' + (k === 'attention' ? '' : 'ghost ') + 'small" href="' + esc(r.url) + '" target="_blank" rel="noopener">' + ico('ext') + act + '</a></td></tr>';
    }).join('');
  }
  $('#fdJoinedChips').addEventListener('click', function (e) {
    const b = e.target.closest('[data-jf]');
    if (b) { U.joinedFilter = b.dataset.jf; renderJoined(); }
  });

  // ============================================================ tiến trình (thanh gọn dính đáy)
  const RUN_STATUS = { running: 'Đang chạy', paused: 'Tạm dừng', stopped: 'Đã dừng', done: 'Hoàn tất' };
  const KIND = { search: 'Tìm nhóm', probe: 'Kiểm tra trang', review: 'Đánh giá nhóm', join: 'Tham gia nhóm' };
  const DOING = { search: 'Đang tìm', probe: 'Đang kiểm tra', review: 'Đang chấm điểm', join: 'Đang tham gia' };
  function itemLabel(f, it) {
    if (f.kind === 'search' || f.kind === 'probe') return '<span class="fd-kw-item">“' + esc(it.kw) + '”</span>';
    return '<a class="g-name" href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.name || it.id) + '</a>';
  }
  function itemText(f, it) { return it ? (f.kind === 'search' || f.kind === 'probe' ? it.kw : (it.name || it.id)) : ''; }
  function itemResult(f, it) {
    if (it.status === 'working' || it.status === 'pending') return '';
    let t = '';
    if ((f.kind === 'search' || f.kind === 'probe') && it.status === 'done') t = it.count + ' nhóm' + (f.kind === 'search' ? ' (mới ' + (it.added || 0) + ')' : '');
    if (f.kind === 'review' && it.scoreText) t = 'Điểm ' + it.scoreText;
    const err = it.error ? '<details class="err-detail"><summary title="' + esc(it.error) + '">' + esc(it.error) + '</summary></details>' : '';
    const open = f.kind === 'join' && ['questions', 'rules', 'join_as'].indexOf(it.status) >= 0
      ? ' <a class="btn ghost small" href="' + esc(it.url) + '" target="_blank" rel="noopener">Mở nhóm</a>' : '';
    return esc(t) + err + open;
  }
  function stepText(f, done) {
    const n = '<span class="runbar-n">' + done + '/' + f.items.length + '</span>';
    const kind = f.kind === 'join' && f.config && f.config.dryRun ? 'Chạy thử tham gia' : (f.kind === 'join' && f.auto ? 'Tự tham gia nhóm' : (KIND[f.kind] || f.kind));
    const where = f.clusterName ? '<span class="runbar-cluster">' + esc(f.clusterName) + '</span>' : '';
    if (f.status === 'done') return '<b>' + esc(kind) + '</b> xong ' + n + where;
    if (f.status === 'stopped') return '<b>' + esc(kind) + '</b> đã dừng ' + n + where;
    const cur = f.items[f.current];
    if (f.status === 'paused') return '<b>Tạm dừng</b> ' + esc(kind.toLowerCase()) + ' ' + n + where;
    if (f.phase === 'working' && cur) return '<b>' + esc(DOING[f.kind] || kind) + '</b> “' + esc(itemText(f, cur)) + '” ' + n + where;
    const next = f.items.find(function (i) { return i.status === 'pending'; });
    return '<b>Nghỉ</b> trước ' + (next ? '“' + esc(itemText(f, next)) + '”' : 'mục tiếp theo') + ' ' + n + where;
  }
  function renderRun() {
    const f = U.finder;
    const active = isActive(f);
    $('#navFindBadge').classList.toggle('hidden', !(f && f.status === 'running'));
    $('#fdPause').disabled = !(f && f.status === 'running');
    $('#fdResume').disabled = !(f && f.status === 'paused');
    $('#fdStop').disabled = !active;
    $('#fdSkip').disabled = !(f && f.token);
    $('#fdClear').disabled = !f || active;
    $('#fsProbe').disabled = active;
    $('#fcSearch').disabled = active;
    const bar = $('#finderRun');
    bar.classList.toggle('hidden', !f);
    $('#tab-finder').classList.toggle('has-runbar', !!f);
    const pill = $('#fdStatus');
    if (!f) {
      pill.textContent = 'Chưa chạy'; pill.className = 'status-pill';
      $('#fdInfo').textContent = '';
      $('#fdBar').style.width = '0'; $('#fdCounters').innerHTML = ''; $('#fdTable').innerHTML = ''; $('#fdStep').innerHTML = '';
      $('#fdWait').classList.add('hidden');
      return;
    }
    pill.textContent = RUN_STATUS[f.status] || f.status;
    pill.className = 'status-pill ' + f.status;
    bar.dataset.status = f.status;
    $('#fdPause').classList.toggle('hidden', !active || f.status === 'paused');
    $('#fdResume').classList.toggle('hidden', f.status !== 'paused');
    $('#fdSkip').classList.toggle('hidden', !active);
    $('#fdStop').classList.toggle('hidden', !active);
    $('#fdClear').classList.toggle('hidden', active);
    const done = f.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
    $('#fdBar').style.width = (f.items.length ? Math.round(done * 100 / f.items.length) : 0) + '%';
    $('#fdStep').innerHTML = stepText(f, done);
    const counts = {};
    f.items.forEach(function (i) { counts[i.status] = (counts[i.status] || 0) + 1; });
    $('#fdCounters').innerHTML = Object.keys(counts).map(function (k) {
      return '<span class="count-badge">' + badge(k) + '<b>' + counts[k] + '</b></span>';
    }).join('');
    const cur = f.items[f.current];
    let info = '<b>' + esc(f.kind === 'join' && f.auto ? 'Tự tham gia nhóm' : (KIND[f.kind] || f.kind)) + '</b>' + (f.clusterName ? ' · cụm “' + esc(f.clusterName) + '”' : '') + ' · ' + done + '/' + f.items.length;
    if ((f.kind === 'search' || f.kind === 'review') && f.config && f.config.autoJoin) info += '<br>Chế độ: <b>Tìm &amp; tham gia luôn</b>' + (f.config.autoJoinMax ? ' (tối đa ' + esc(f.config.autoJoinMax) + ' nhóm/lượt)' : '') + ' – xong sẽ tự tham gia các nhóm đạt yêu cầu';
    if (f.kind === 'join' && f.summary) info += '<div class="fd-auto-sum">' + esc(f.summary) + (isActive(f) ? ' – bấm <b>Dừng</b> để dừng, nhóm chưa tham gia vẫn ở danh sách đề xuất.' : '') + '</div>';
    if (f.phase === 'working' && cur) info += '<br>Đang xử lý: ' + itemLabel(f, cur);
    if (f.kind === 'join') info += '<br>Hôm nay đã tham gia ' + F.joinsToday(U.joinLog, Date.now()) + '/' + esc(f.config.dailyCap);
    if (f.note) info += '<div class="err">' + esc(f.note) + '</div>';
    $('#fdInfo').innerHTML = info;
    bar.classList.toggle('has-note', !!f.note);
    $('#fdTable').innerHTML = f.items.map(function (it, i) {
      return '<tr' + (i === f.current && f.phase === 'working' ? ' class="current"' : '') + '><td class="c-idx">' + (i + 1) + '</td><td class="c-group">' + itemLabel(f, it) + '</td>' +
        '<td class="c-status">' + badge(it.status) + '</td><td class="c-time">' + esc(shortTime(it.time)) + '</td><td class="c-err">' + itemResult(f, it) + '</td></tr>';
    }).join('');
    renderWait();
  }
  function renderWait() {
    const f = U.finder;
    const box = $('#fdWait');
    const w = C.waitProgress(f, Date.now());
    if (!w) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    box.classList.toggle('paused', w.paused);
    $('.run-wait-label', box).textContent = C.waitLabel(w, 'mục tiếp theo');
    $('.run-wait-bar', box).style.width = Math.round(w.frac * 100) + '%';
    box.setAttribute('aria-valuenow', String(Math.round(w.frac * 100)));
  }
  every(function () { if (U.finder && U.finder.phase === 'waiting') renderWait(); }, 1000);
  function setRunOpen(open) {
    U.runOpen = open;
    $('#fdDetail').classList.toggle('hidden', !open);
    $('#finderRun').classList.toggle('is-open', open);
    $('#fdExpand').setAttribute('aria-expanded', String(open));
    $('#fdExpand').title = open ? 'Thu gọn' : 'Xem chi tiết';
  }
  $('#fdExpand').addEventListener('click', function () { setRunOpen(!U.runOpen); });
  function bindBtn(sel, type, confirmMsg) {
    $(sel).addEventListener('click', function () {
      if (confirmMsg && !confirm(confirmMsg)) return;
      busy(this, function () { return send(type); }, { label: 'Đang xử lý…' });
    });
  }
  bindBtn('#fdPause', 'FINDER_PAUSE');
  bindBtn('#fdResume', 'FINDER_RESUME');
  bindBtn('#fdSkip', 'FINDER_SKIP');
  bindBtn('#fdStop', 'FINDER_STOP', 'Dừng lượt đang chạy? Các mục chưa xử lý sẽ bị huỷ.');
  bindBtn('#fdTab', 'FINDER_OPEN_TAB');
  bindBtn('#fdClear', 'FINDER_CLEAR');

  // ============================================================ cài đặt
  const FS = { fsPer: 'perKeyword', fsCap: 'dailyCap', fsKwMin: 'kwDelayMin', fsKwMax: 'kwDelayMax', fsJoinMin: 'joinDelayMin', fsJoinMax: 'joinDelayMax', fsRevCap: 'reviewCap', fsRevAge: 'reviewAgeDays' };
  const FB = { fsRevFeed: 'reviewFeed', fsRevAuto: 'autoReview', fsAgreeRules: 'autoAgreeRules', fsAnswerOn: 'sampleAnswerOn' };
  function renderSettings() {
    const s = U.settings;
    Object.keys(FS).forEach(function (id) { $('#' + id).value = s[FS[id]]; });
    Object.keys(FB).forEach(function (id) { $('#' + id).checked = !!s[FB[id]]; });
    $('#fsAnswer').value = s.sampleAnswer || '';
    $('#fsTestKw').value = s.testKeyword || '';
    const w = Object.assign({}, F.DEFAULT_WEIGHTS, s.weights || {});
    $$('[data-w]').forEach(function (i) { i.value = w[i.dataset.w]; });
    $('#fdMin').value = s.minMembers;
    $('#fdPrivacy').value = s.privacy || '';
    $('#fdHideMember').checked = s.hideMember !== false;
    $('#fdNameKw').checked = !!s.nameHasKeyword;
    $('#fdExclude').value = s.exclude || '';
    $('#fdSort').value = s.sort || 'members';
    $('#fdMinScore').value = String(s.minScore || 0);
    renderCapInfo();
  }
  function renderCapInfo() {
    const cap = Number(U.settings.dailyCap) || 15;
    const warn = $('#fsCapWarn');
    warn.classList.toggle('hidden', cap <= 25);
    warn.textContent = cap > 25 ? 'Trên 25 nhóm/ngày dễ bị Facebook giới hạn tính năng tham gia nhóm. Nên để 15.' : '';
    $('#fsToday').textContent = 'Hôm nay đã bấm tham gia ' + F.joinsToday(U.joinLog, Date.now()) + '/' + cap + ' nhóm.';
    renderMode();
  }
  function readSettings() {
    Object.keys(FS).forEach(function (id) { const v = Number($('#' + id).value); if (isFinite(v) && v > 0) U.settings[FS[id]] = v; });
    Object.keys(FB).forEach(function (id) { U.settings[FB[id]] = $('#' + id).checked; });
    if (U.settings.kwDelayMax < U.settings.kwDelayMin) U.settings.kwDelayMax = U.settings.kwDelayMin;
    if (U.settings.joinDelayMax < U.settings.joinDelayMin) U.settings.joinDelayMax = U.settings.joinDelayMin;
    U.settings.sampleAnswer = $('#fsAnswer').value.slice(0, 1000);
    U.settings.testKeyword = $('#fsTestKw').value.trim().slice(0, 120);
    const w = {};
    $$('[data-w]').forEach(function (i) { const v = Number(i.value); w[i.dataset.w] = isFinite(v) && v >= 0 ? Math.min(50, v) : F.DEFAULT_WEIGHTS[i.dataset.w]; });
    U.settings.weights = w;
    save({ finderSettings: U.settings });
    renderCapInfo();
    renderReview();
  }
  $$('#tab-finder .fs-settings input, #tab-finder .fs-settings textarea').forEach(function (el) {
    el.addEventListener('change', readSettings);
  });
  $('#fsProbe').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    readSettings();
    const kw = U.settings.testKeyword;
    if (!kw) { toast('Nhập từ khoá thử', true); return; }
    if (await postingActive()) { toast('Đang có chiến dịch đăng bài chạy – hãy dừng nó trước', true); return; }
    try {
      await send('FINDER_PROBE', { keyword: kw });
      $('#fsProbeOut').textContent = 'Đang kiểm tra “' + kw + '”… Xong thì bấm “Sao chép nhật ký lỗi”.';
    } catch (err) { toast(err.message, true); }
    }, 'Đang kiểm tra…');
  });
  $('#fsDiag').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    try {
      const r = await chrome.storage.local.get(['diagLog', 'finderState']);
      const log = Array.isArray(r.diagLog) ? r.diagLog : [];
      const f = r.finderState;
      const v = chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '';
      const head = ['Tiện ích FB v' + v + ' · ' + new Date().toISOString() + ' · ' + navigator.userAgent];
      if (f) head.push('finderState: ' + JSON.stringify({ kind: f.kind, status: f.status, phase: f.phase, tabId: f.tabId, windowId: f.windowId, note: f.note, items: f.items.map(function (i) { return i.status; }).join(',') }));
      head.push('--- nhật ký (' + log.length + ' dòng, mới nhất ở cuối) ---');
      copyText(head.concat(log.map(function (e) {
        const d = Object.assign({}, e); delete d.t; delete d.type;
        return new Date(e.t).toISOString() + ' ' + e.type + ' ' + JSON.stringify(d);
      })).join('\n'));
    } catch (err) { toast('Không đọc được nhật ký: ' + err.message, true); }
    }, 'Đang đọc nhật ký…');
  });
  function renderProbeOut() {
    const f = U.finder;
    if (!f || f.kind !== 'probe' || isActive(f)) return;
    const it = f.items[0];
    if (!it) return;
    $('#fsProbeOut').textContent = it.status === 'done'
      ? 'Kết quả: đọc được ' + it.count + ' nhóm' + (it.sample && it.sample[0] ? ' – VD: ' + it.sample.map(function (x) { return x.name + ' (' + (x.membersText || '?') + ')'; }).join('; ') : '') + '. Đã ghi cấu trúc trang vào nhật ký.'
      : 'Kiểm tra lỗi: ' + (it.error || f.note || it.status) + '. Đã ghi vào nhật ký – bấm “Sao chép nhật ký lỗi”.';
  }

  // ============================================================ lịch sử tham gia
  function historyRows() {
    const filter = $('#jhFilter').value;
    const c = $('#jhScope').value === 'cluster' && U.viewId ? cluster(U.viewId) : null;
    return U.joinLog.slice().reverse().filter(function (e) {
      if (c && !(e.clusterId === c.id || (!e.clusterId && e.clusterName === c.name))) return false;
      if (!filter) return true;
      if (filter === 'joined') return e.status === 'joined' || e.status === 'already_joined';
      if (filter === 'pending_approval') return e.status === 'pending_approval' || e.status === 'already_pending';
      return e.status === filter;
    });
  }
  function renderJoinHistory() {
    const rows = historyRows().slice(0, 300);
    const all = $('#jhScope').value === 'all';
    $('#jhEmpty').classList.toggle('hidden', rows.length > 0);
    $('#jhWrap').classList.toggle('hidden', !rows.length);
    $('#jhWrap').classList.toggle('show-cluster', all);
    $('#jhRows').innerHTML = rows.map(function (e) {
      const act = ['questions', 'rules', 'join_as'].indexOf(e.status) >= 0
        ? '<a class="btn ghost small jh-open" href="' + esc(e.url) + '" target="_blank" rel="noopener">Mở nhóm để ' + (e.status === 'rules' ? 'đồng ý quy tắc' : e.status === 'join_as' ? 'tham gia' : 'trả lời') + '</a>' : '';
      return '<tr><td class="c-when">' + esc(shortTime(e.t)) + '</td>' +
        '<td class="fd-name"><a href="' + esc(e.url) + '" target="_blank" rel="noopener">' + esc(e.name || e.id) + '</a>' +
        (e.error ? '<div class="muted small">' + esc(e.error) + '</div>' : '') + '</td>' +
        '<td class="c-state">' + badge(e.status) + (e.requestPending && e.status !== 'pending_approval' ? ' <span class="pill">đã gửi yêu cầu</span>' : '') + act + '</td>' +
        '<td class="c-cluster small">' + esc(e.clusterName || '') + '</td></tr>';
    }).join('');
  }
  $('#jhFilter').addEventListener('change', renderJoinHistory);
  $('#jhScope').addEventListener('change', renderJoinHistory);
  $('#jhCsv').addEventListener('click', function () {
    const rows = historyRows();
    if (!rows.length) { toast('Chưa có lịch sử tham gia', true); return; }
    download('tham-gia-nhom-' + C.localDate() + '.csv', F.joinLogCsv(rows), 'text/csv;charset=utf-8');
  });

  // ============================================================ đồng bộ
  chrome.storage.onChanged.addListener(function (ch, area) {
    if (area !== 'local' || !U.ready) return;
    if (ch.finderState) { U.finder = ch.finderState.newValue || null; renderRun(); renderProbeOut(); renderReview(); renderClusters(); }
    if (ch.finderResults) { U.results = ch.finderResults.newValue || {}; renderReview(); renderClusters(); }
    if (ch.finderClusters) {
      const nv = ch.finderClusters.newValue || [];
      if (JSON.stringify(nv) !== JSON.stringify(U.clusters)) {
        U.clusters = nv;
        if (U.editId && !cluster(U.editId)) { if (U.clusters[0]) openCluster(U.clusters[0].id); else { U.editId = null; U.viewId = null; } }
        renderClusters();
      }
    }
    if (ch.groupLists) { U.groupLists = ch.groupLists.newValue || []; renderReview(); renderClusters(); if (U.editId) renderClusterInfo(); }
    if (ch.joinLog) { U.joinLog = ch.joinLog.newValue || []; renderJoinHistory(); renderCapInfo(); renderReview(); }
    if (ch.history) U.history = ch.history.newValue || [];
    if (ch.tlTracked) U.tracked = ch.tlTracked.newValue || {};
  });
  document.addEventListener('fbgp:tab', function (e) { if (e.detail === 'finder') { renderReview(); renderCapInfo(); } });

  async function init() {
    const d = await chrome.storage.local.get(['finderClusters', 'finderResults', 'finderSettings', 'finderState', 'joinLog', 'groupLists', 'history', 'finderUi', 'tlTracked']);
    U.clusters = Array.isArray(d.finderClusters) ? d.finderClusters : [];
    U.results = d.finderResults || {};
    U.settings = Object.assign({}, DEFAULTS, d.finderSettings || {});
    U.finder = d.finderState || null;
    U.joinLog = Array.isArray(d.joinLog) ? d.joinLog : [];
    U.groupLists = d.groupLists || [];
    U.history = d.history || [];
    U.tracked = d.tlTracked || {};
    renderSettings();
    const last = d.finderUi && d.finderUi.clusterId;
    const pick = (last && cluster(last)) || (U.finder && U.finder.clusterId && cluster(U.finder.clusterId)) || U.clusters[0] || null;
    if (pick) openCluster(pick.id);
    else { renderClusters(); renderReview(); showSub('suggest'); }
    U.ready = true;
    renderRun();
    renderJoinHistory();
  }
  window.FBGPFinderUI = { state: U, renderReview: renderReview };
  init().catch(function (e) { toast('Lỗi khởi động mục Tìm nhóm: ' + e.message, true); });
})();
