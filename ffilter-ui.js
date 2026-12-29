/* Bảng điều khiển – mục "Lọc bạn bè" (v1.7.1, hai cột như FBVN): tự tải danh sách khi mở mục lần đầu, lựa chọn bên trái,
 * bảng kết quả bên phải (tìm, chọn, CSV), nút đỏ Hủy kết bạn (xác nhận gọn + chạy thử); Nâng cao thu gọn: tương tác nhiều, lịch sử, kiểm tra API.
 * (trước đây:
 * huỷ kết bạn đã chọn (xác nhận + ước tính, chạy thử), lịch sử lọc, kiểm tra API, thanh tiến trình. */
(function () {
  'use strict';
  /** Hẹn giờ lặp chỉ chạy khi trang đang hiện (ui-common.js); thiếu ui-common -> setInterval thường. */
  function every(fn, ms) { return window.FBGPUI && window.FBGPUI.every ? window.FBGPUI.every(fn, ms) : setInterval(fn, ms); }
  const C = window.FBGPCommon;
  const P = window.FBGPPacing;
  const F = window.FBGPFFilter;
  const CFG = window.FBGPFbApiConfig;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };
  if (!$('#tab-ffilter') || !F) return;

  const PAGE = 300;
  const U = { data: null, run: null, log: [], hist: [], block: null, set: {}, filters: F.defaults(), pacing: P.normalize({}), plog: null, diag: null,
    result: null, sel: {}, q: '', limit: PAGE, sub: 'top', runOpen: false, goIds: [], built: false, autoTried: false };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  let toastTimer = null;
  function toast(msg, isErr) {
    const t = $('#toast'); if (!t) return;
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
        if (!resp || !resp.ok) return reject(Object.assign(new Error((resp && resp.error) || 'Không có phản hồi'), { code: resp && resp.code }));
        resolve(resp.result);
      });
    });
  }
  function download(filename, content) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }));
    a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function isActive(r) { return !!r && (r.status === 'running' || r.status === 'paused'); }
  function friends() { return (U.data && U.data.friends) || []; }
  function live() { return friends().filter(function (f) { return !f.removedAt; }); }
  function inter() { return U.data && U.data.inter || null; }
  function blocked() { return U.block && U.block.until > Date.now() ? U.block : null; }
  function shortTime(ts) {
    if (!ts) return '—';
    const full = C.formatTime(ts);
    return C.localDate(ts) === C.localDate() ? full.slice(0, 5) : full.slice(0, 5) + ' ' + full.slice(9, 14);
  }
  function eff() { return P.effective(U.pacing, Date.now()); }
  function gapText(g) {
    const m = function (s) { const v = Math.round(s / 6) / 10; return String(v).replace('.', ','); };
    return g[0] >= 60 ? m(g[0]) + '–' + m(g[1]) + ' phút' : P.fmtRange(g[0], g[1]);
  }
  const ST_LABEL = { pending: 'Chờ', working: 'Đang huỷ', removed: 'Đã huỷ', would_unfriend: 'Sẽ huỷ (chạy thử)', error: 'Lỗi', skipped: 'Bỏ qua', cancelled: 'Chưa chạy' };
  const ST_CLASS = { pending: 'st-pending', working: 'st-posting', removed: 'st-removed', would_unfriend: 'st-would_unfriend', error: 'st-error', skipped: 'st-skipped', cancelled: 'st-cancelled' };
  function badge(st) { return '<span class="badge ' + (ST_CLASS[st] || 'st-pending') + '">' + esc(ST_LABEL[st] || st) + '</span>'; }

  // ============================================================ lựa chọn (cột trái)
  const INTER_KEYS = ['noInteraction', 'fewReactions', 'fewComments', 'fewMessages', 'fewTotal'];
  const INTER_LABEL = { noInteraction: 'Không tương tác', fewReactions: 'Ít cảm xúc dưới', fewComments: 'Ít bình luận dưới', fewMessages: 'Ít nhắn tin dưới', fewTotal: 'Tổng tương tác dưới' };
  // Giới tính: "Khác" gồm cả tài khoản không rõ giới tính
  const GENDER_OPT = [['MALE', 'Nam', ['MALE']], ['FEMALE', 'Nữ', ['FEMALE']], ['OTHER', 'Khác', ['NEUTER', 'UNKNOWN']]];
  function genderOpt(values) {
    const v = (values || []).slice().sort().join(',');
    const hit = GENDER_OPT.find(function (o) { return o[2].slice().sort().join(',') === v; });
    return hit ? hit[0] : (values || []).indexOf('FEMALE') >= 0 ? 'FEMALE' : (values || []).indexOf('MALE') >= 0 ? 'MALE' : 'OTHER';
  }
  function numIn(key, label) { return '<input type="number" class="sf-num" min="1" max="100000" data-ff-n="' + key + '" value="' + U.filters[key].n + '" aria-label="' + esc(label) + '">'; }
  function opt(key, label, extra) {
    return '<label class="sf-opt" data-ff-row="' + key + '"><input type="checkbox" data-ff-on="' + key + '"' + (U.filters[key].on ? ' checked' : '') + '><span>' + esc(label) + '</span>' + (extra || '') + '</label>';
  }
  /** Dựng các dòng lựa chọn một lần (sau đó chỉ cập nhật liên kết "Tải dữ liệu" và trạng thái mờ). */
  function buildFilters() {
    const fl = U.filters;
    const mode = INTER_KEYS.find(function (k) { return fl[k].on; }) || 'noInteraction';
    const interOn = INTER_KEYS.some(function (k) { return fl[k].on; });
    const radios = INTER_KEYS.map(function (k) {
      return '<label class="sf-radio"><input type="radio" name="ffMode" value="' + k + '"' + (k === mode ? ' checked' : '') + '><span>' + esc(INTER_LABEL[k]) + '</span>' +
        (k === 'noInteraction' ? '' : numIn(k, INTER_LABEL[k])) + '</label>';
    }).join('');
    $('#ffFilters').innerHTML =
      '<div class="sf-group' + (interOn ? ' is-on' : '') + '" id="ffInterGroup">' +
        '<label class="sf-opt" data-ff-row="inter"><input type="checkbox" data-ff-on="inter"' + (interOn ? ' checked' : '') + '><span>Mức độ tương tác với bạn</span>' +
        '<button type="button" id="ffInter" class="sf-link"></button></label>' +
        '<div class="sf-sub" role="radiogroup" aria-label="Mức độ tương tác">' + radios + '</div>' +
      '</div>' +
      opt('locked', 'Tài khoản bị khóa hoặc vô hiệu hóa') +
      opt('strangeName', 'Tên chứa ký tự đặc biệt') +
      opt('noAvatar', 'Không có ảnh đại diện') +
      opt('gender', 'Giới tính', '<select class="sf-select" data-ff-gsel aria-label="Giới tính">' + GENDER_OPT.map(function (o) {
        return '<option value="' + o[0] + '"' + (genderOpt(fl.gender.values) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>') +
      opt('fewMutual', 'Số lượng bạn chung dưới', numIn('fewMutual', 'Số bạn chung dưới'));
    U.built = true;
  }
  /** Liên kết "(Tải dữ liệu)" / tiến độ tải tương tác. */
  function renderInterLink() {
    const b = $('#ffInter'); if (!b) return;
    const it = inter(); const r = U.run;
    const loading = r && r.kind === 'interactions' && isActive(r);
    if (loading) {
      const p = r.progress || {};
      const pct = p.total ? Math.round(100 * (p.done || 0) / p.total) : 0;
      b.textContent = p.phase === 'posts' ? '(Đang tìm bài…)' : p.phase === 'messages' ? '(Đang đọc tin nhắn…)' : '(Đang tải ' + pct + '%)';
      b.disabled = true;
    } else {
      b.textContent = it && it.at ? '(Tải lại)' : '(Tải dữ liệu)';
      b.title = it && it.at ? 'Đã tải từ ' + it.posts + ' bài lúc ' + shortTime(it.at) : 'Đọc ai đã bày tỏ cảm xúc, bình luận, nhắn tin với bạn';
      b.disabled = isActive(r);
    }
    $('#ffInterGroup').classList.toggle('is-on', $('[data-ff-on="inter"]').checked);
    $('[data-ff-row="inter"]').classList.toggle('is-dim', !(it && it.at));
  }
  function readFilters() {
    const fl = F.normalize(U.filters);
    const box = $('#ffFilters');
    const interOn = !!$('[data-ff-on="inter"]', box) && $('[data-ff-on="inter"]', box).checked;
    const r = $('input[name="ffMode"]:checked', box);
    const mode = r ? r.value : 'noInteraction';
    INTER_KEYS.forEach(function (k) { fl[k].on = interOn && k === mode; });
    $$('[data-ff-on]', box).forEach(function (c) { if (fl[c.dataset.ffOn] && INTER_KEYS.indexOf(c.dataset.ffOn) < 0) fl[c.dataset.ffOn].on = c.checked; });
    $$('[data-ff-n]', box).forEach(function (i) { const n = Math.round(Number(i.value)); if (n >= 1) fl[i.dataset.ffN].n = n; });
    const g = $('[data-ff-gsel]', box);
    if (g) fl.gender.values = (GENDER_OPT.find(function (o) { return o[0] === g.value; }) || GENDER_OPT[2])[2].slice();
    return F.normalize(fl);
  }
  function saveSettings() { U.set = Object.assign({}, U.set, { filters: U.filters }); return chrome.storage.local.set({ ffSettings: U.set }); }
  $('#ffFilters').addEventListener('change', function (e) {
    // gõ số hoặc chọn mục con -> tự bật dòng đó
    const row = e.target.closest('.sf-opt, .sf-radio');
    if (e.target.matches('input[type=radio], [data-ff-n], [data-ff-gsel]')) {
      const host = e.target.closest('.sf-group') ? $('[data-ff-on="inter"]') : row && $('[data-ff-on]', row);
      if (host) host.checked = true;
      if (e.target.matches('[data-ff-n]') && e.target.closest('.sf-radio')) $('input[type=radio]', e.target.closest('.sf-radio')).checked = true;
    }
    U.filters = readFilters(); saveSettings(); renderInterLink();
  });
  $('#ffFilters').addEventListener('input', function (e) { if (e.target.matches('[data-ff-n]')) { U.filters = readFilters(); saveSettings(); } });
  $('#ffFilters').addEventListener('click', function (e) {
    if (e.target.closest('#ffInter')) { e.preventDefault(); const b = e.target.closest('#ffInter'); busy(b, function () { return startInter(); }, { label: 'Đang bắt đầu tải tương tác…', iconOnly: false }); return; }
    // ô số / chọn trong nhãn: không bật tắt ô đánh dấu khi bấm vào
    if (e.target.matches('[data-ff-n], [data-ff-gsel]')) e.stopPropagation();
  });
  $('#ffApply').addEventListener('click', function () { busy(this, applyFilters, 'Đang lọc…'); });

  async function applyFilters() {
    U.filters = readFilters();
    if (!F.anyOn(U.filters)) { toast('Hãy chọn ít nhất 1 lựa chọn ở bên trái', true); return; }
    if (F.needsInteractions(U.filters) && !(inter() && inter().at)) { toast('“Mức độ tương tác” cần dữ liệu – bấm “Tải dữ liệu” trước', true); return; }
    const res = F.apply(friends(), U.filters, inter());
    U.result = res.map(function (f) { return f.id; });
    U.sel = {}; U.limit = PAGE;
    await saveSettings();
    const h = [{ t: Date.now(), type: 'filter', summary: F.summary(U.filters), count: res.length }].concat(U.hist).slice(0, 200);
    U.hist = h;
    await chrome.storage.local.set({ ffHistory: h });
    render();
  }

  // ============================================================ hiển thị
  function render() {
    const d = U.data;
    const has = friends().length > 0;
    $('#ffEmpty').classList.toggle('hidden', has);
    $('#ffWork').classList.toggle('hidden', !has);
    $('#ffPanel').classList.toggle('hidden', !has);
    const e = eff();
    $('#ffSafeLine').textContent = 'Hủy kết bạn cách nhau ' + gapText(e.gaps.unfriend) + ', tối đa ' + e.caps.unfriend + ' người/ngày (' + e.label + ')';
    const busy = isActive(U.run);
    renderAlert();
    if (!has) renderLoading();
    else {
      if (!U.built) buildFilters();
      const it = inter();
      $('#ffTotal').textContent = '(bạn có ' + live().length + ' bạn bè)';
      $('#ffMeta').textContent = 'Danh sách tải lúc ' + shortTime(d.friendsAt) + (it && it.at ? ' · tương tác từ ' + it.posts + ' bài (' + shortTime(it.at) + ')' : ' · chưa tải dữ liệu tương tác');
      $('#ffReload').disabled = busy;
      renderInterLink(); renderResult(); renderHistory(); renderAdv();
    }
    renderRun();
  }
  /** Chưa có danh sách: thanh tiến trình lần tải đầu (tự chạy khi mở mục), hoặc nút tải. */
  function renderLoading() {
    const r = U.run;
    const loading = r && r.kind === 'friends' && isActive(r);
    const p = (r && r.progress) || {};
    $('#ffLoadTitle').textContent = loading ? 'Đang tải danh sách bạn bè…' : 'Tải danh sách bạn bè để bắt đầu lọc';
    const meter = $('#ffLoadMeter');
    meter.classList.toggle('hidden', !loading);
    meter.classList.toggle('is-indeterminate', !!loading && !p.expected);
    $('#ffLoadBar').style.width = loading && p.expected ? Math.min(100, Math.round(100 * (p.friends || 0) / p.expected)) + '%' : '';
    $('#ffLoadText').textContent = loading ? 'Đã đọc ' + (p.friends || 0) + (p.expected ? '/' + p.expected : '') + ' bạn – khoảng 1 phút cho 1.000 bạn. Có thể chuyển sang mục khác trong lúc chờ.'
      : (r && r.kind === 'friends' && r.status === 'stopped' && r.note ? r.note : 'Đọc bằng phiên Facebook đang đăng nhập trong Chrome này – khoảng 1 phút cho 1.000 bạn.');
    $('#ffStart').classList.toggle('hidden', !!loading);
    $('#ffStart').disabled = isActive(r);
  }
  function renderAlert() {
    const a = $('#ffAlert'); const b = blocked();
    let html = ''; let bad = false;
    if (b) { bad = true; html = 'Đang tạm nghỉ cho an toàn tới <b>' + esc(C.formatTime(b.until)) + '</b> – Facebook: “' + esc(b.reason || '') + '”. Vẫn có thể lọc và chạy thử.'; }
    else if (U.run && U.run.status === 'stopped' && U.run.errorCode === 'api_changed') { bad = true; html = esc(U.run.note); }
    a.innerHTML = html; a.classList.toggle('hidden', !html); a.classList.toggle('is-bad', bad);
    $('#ffUnblock').classList.toggle('hidden', !b);
  }
  function resultList() {
    if (!U.result) return null;
    const by = {}; friends().forEach(function (f) { by[f.id] = f; });
    return F.search(U.result.map(function (id) { return by[id]; }).filter(function (f) { return f && !f.removedAt; }), U.q);
  }
  function num(v) { return v == null ? '<td class="c-n is-zero">—</td>' : '<td class="c-n' + (v ? '' : ' is-zero') + '">' + v + '</td>'; }
  function avatar(f) {
    return f.image && F.hasAvatar(f) ? '<img class="sf-av" src="' + esc(f.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
      : '<span class="sf-av sf-av--none" aria-hidden="true">' + esc(String(f.name || '?').trim().charAt(0).toUpperCase() || '?') + '</span>';
  }
  function renderResult() {
    const list = resultList();
    const busy = isActive(U.run);
    const selN = Object.keys(U.sel).filter(function (k) { return U.sel[k]; }).length;
    $('#ffUnfriend').disabled = busy || !selN;
    $('#ffUnfriend span').textContent = 'Hủy kết bạn (' + selN + ')';
    $('#ffCsv').disabled = !list || !list.length;
    $('#ffSearch').disabled = !list;
    $('#ffCount').textContent = list ? '(' + list.length + ' bạn bè)' : '';
    const empty = !list || !list.length;
    $('#ffResEmpty').classList.toggle('hidden', !empty);
    $('#ffResWrap').classList.toggle('hidden', empty);
    if (!list) { $('#ffResEmpty [data-es=t]').textContent = 'Chưa có kết quả'; $('#ffResEmpty [data-es=x]').textContent = 'Chọn một hoặc nhiều tùy chọn ở bên trái và nhấn nút Xem kết quả'; }
    else if (!list.length) { $('#ffResEmpty [data-es=t]').textContent = 'Không ai khớp'; $('#ffResEmpty [data-es=x]').textContent = U.q ? 'Thử xoá ô tìm kiếm.' : 'Bỏ bớt lựa chọn hoặc tăng con số rồi nhấn Xem kết quả. Nhiều lựa chọn cùng bật thì người trong kết quả phải thoả tất cả.'; }
    $('#ffAll').checked = !!list && list.length > 0 && list.every(function (f) { return U.sel[f.id]; });
    const it = inter();
    $$('#ffResWrap .ff-ic').forEach(function (th) { th.classList.toggle('hidden', !(it && it.at)); });
    if (empty) { $('#ffRows').innerHTML = ''; return; }
    const rows = list.slice(0, U.limit).map(function (f) {
      const x = F.interOf(it, f.id);
      const flags = F.flags(f).map(function (t) { return '<span class="ff-flag' + (t === 'Bị khoá' ? ' is-bad' : '') + '">' + esc(t) + '</span>'; }).join('');
      return '<tr data-id="' + esc(f.id) + '"><td class="c-check"><input type="checkbox" aria-label="Chọn ' + esc(f.name) + '"' + (U.sel[f.id] ? ' checked' : '') + '></td>' +
        '<td class="c-av">' + avatar(f) + '</td><td class="c-id">' + esc(F.uidOf(f)) + '</td>' +
        '<td><div class="sf-name"><a href="' + esc(F.profileUrl(f)) + '" target="_blank" rel="noopener">' + esc(f.name || f.id) + '</a>' + (flags ? '<span class="sf-flags">' + flags + '</span>' : '') + '</div></td>' +
        num(f.mutual) + (it && it.at ? num(x && x.r) + num(x && x.c) + num(x && x.m) : '') + '</tr>';
    });
    if (list.length > U.limit) rows.push('<tr class="ff-more"><td colspan="8"><button type="button" class="btn small ghost" id="ffMore">Hiện thêm ' + Math.min(PAGE, list.length - U.limit) + ' người (còn ' + (list.length - U.limit) + ')</button></td></tr>');
    $('#ffRows').innerHTML = rows.join('');
  }
  $('#ffRows').addEventListener('change', function (e) {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    U.sel[tr.dataset.id] = e.target.checked;
    renderResult();
  });
  $('#ffRows').addEventListener('click', function (e) { if (e.target.closest('#ffMore')) { U.limit += PAGE; renderResult(); } });
  $('#ffAll').addEventListener('change', function () {
    const list = resultList() || [];
    const on = $('#ffAll').checked;
    list.forEach(function (f) { U.sel[f.id] = on; });
    renderResult();
  });
  $('#ffSearch').addEventListener('input', function () { U.q = $('#ffSearch').value; U.limit = PAGE; renderResult(); });

  function histRows() {
    const a = (U.hist || []).map(function (h) {
      if (h.type === 'filter') return { t: h.t, kind: 'Lọc bạn bè', detail: h.summary, res: h.count + ' người' };
      if (h.type === 'load') return { t: h.t, kind: 'Tải dữ liệu', detail: h.what === 'friends' ? 'Danh sách bạn bè' : 'Tương tác' + (h.failed ? ' (' + h.failed + ' bài lỗi)' : ''), res: h.what === 'friends' ? h.count + ' bạn' : h.count + ' bài' };
      if (h.type === 'unfriend') return { t: h.t, kind: h.dry ? 'Chạy thử huỷ' : 'Lượt huỷ kết bạn', detail: (h.note || '').slice(0, 160), res: (h.dry ? (h.counts.would_unfriend || 0) + ' sẽ huỷ' : (h.counts.removed || 0) + ' đã huỷ') + ' / ' + h.total };
      return null;
    }).filter(Boolean);
    const b = (U.log || []).map(function (l) {
      return { t: l.t, kind: l.dry ? 'Chạy thử huỷ' : 'Huỷ kết bạn', detail: '<a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.name || l.id) + '</a>' + (l.note && l.status !== 'removed' && l.status !== 'would_unfriend' ? ' – ' + esc(l.note) : ''), html: true, res: badge(l.status), resHtml: true };
    });
    return a.concat(b).sort(function (x, y) { return y.t - x.t; }).slice(0, 500);
  }
  function renderHistory() {
    const rows = histRows();
    $('#ffHistEmpty').classList.toggle('hidden', rows.length > 0);
    $('#ffHistWrap').classList.toggle('hidden', !rows.length);
    $('#ffHistRows').innerHTML = rows.map(function (r) {
      return '<tr><td class="c-when">' + esc(shortTime(r.t)) + '</td><td class="c-kind">' + esc(r.kind) + '</td><td>' + (r.html ? r.detail : esc(r.detail)) + '</td><td class="c-state">' + (r.resHtml ? r.res : esc(r.res)) + '</td></tr>';
    }).join('');
  }
  function renderAdv() {
    const pi = $('#ffPosts'); const si = $('#ffSince');
    if (document.activeElement !== pi) pi.value = String(U.set.posts || CFG.defaults.posts);
    if (document.activeElement !== si) si.value = String(U.set.sinceDays || 0);
    const d = U.diag;
    $('#ffDiag').disabled = isActive(U.run);
    $('#ffDiagOut').innerHTML = d && d.steps ? d.steps.map(function (s) {
      return '<li class="' + (s.ok ? '' : 'is-bad') + '"><b>' + (s.ok ? '✓' : '✗') + ' ' + esc(s.name) + '</b>' + esc(s.info) + '</li>';
    }).join('') + discRows(d.discovered) : '';
  }
  /** doc_id đang dùng: dò được trên trang (kèm tuổi) hay mặc định trong lib/fbapi-config.js. */
  function discRows(list) {
    if (!Array.isArray(list) || !list.length) return '';
    const D = window.FBGPDiscover;
    return '<li class="ff-disc-h"><b>doc_id đang dùng</b></li>' + list.map(function (x) {
      const src = x.source === 'discovered' ? 'tự dò ' + (D ? D.ageText(x.at) : C.formatTime(x.at)) + (x.vars ? ' · có mẫu biến' : '') : 'mặc định';
      const fail = x.failedAt ? ' · lần dò gần nhất thất bại: ' + x.failNote : '';
      return '<li class="' + (x.failedAt && x.source !== 'discovered' ? 'is-bad' : '') + '"><b>' + esc(x.label) + '</b>' + esc(x.docId + ' (' + src + ')' + fail) + '</li>';
    }).join('');
  }
  ['#ffPosts', '#ffSince'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      U.set = Object.assign({}, U.set, { posts: Math.max(1, Math.min(500, Math.round(Number($('#ffPosts').value) || CFG.defaults.posts))), sinceDays: Math.max(0, Math.round(Number($('#ffSince').value) || 0)) });
      chrome.storage.local.set({ ffSettings: U.set });
    });
  });
  function showSub(name) {
    U.sub = name;
    $$('#ffPanel .sub-tab').forEach(function (b) { b.classList.toggle('is-active', b.dataset.ffsub === name); b.setAttribute('aria-selected', String(b.dataset.ffsub === name)); });
    $$('#ffPanel .sub-panel').forEach(function (p) { p.classList.toggle('hidden', p.dataset.ffpanel !== name); });
  }
  $('#ffPanel').addEventListener('click', function (e) { const t = e.target.closest('.sub-tab'); if (t) showSub(t.dataset.ffsub); });

  // ============================================================ tải dữ liệu
  const RECENT_MS = (CFG.reloadWarnHours || 24) * 3600e3;
  function warnText(at, what) { return what + ' đã tải lúc ' + C.formatTime(at) + '. Tải lại nhiều lần có thể bị Facebook chặn tính năng. Vẫn tải lại?'; }
  function schedFriends() {
    return window.FBGPSched.create({ label: 'Tải lại danh sách bạn bè', msg: { type: 'FF_LOAD_FRIENDS', force: true } });
  }
  async function loadFriends(force) {
    try { await send('FF_LOAD_FRIENDS', { force: !!force }); toast('Đang tải danh sách bạn bè trong cửa sổ chạy nền…'); }
    catch (err) {
      if (err.code === 'recent' && !force) { if (confirm(err.message + ' Vẫn tải lại?')) return loadFriends(true); return; }
      toast(err.message, true);
    }
  }
  $('#ffStart').addEventListener('click', function () {
    if (window.FBGPSched && window.FBGPSched.take()) { schedFriends(); return; }
    busy(this, function () { return loadFriends(false); }, 'Đang bắt đầu tải bạn bè…');
  });
  $('#ffReload').addEventListener('click', function () {
    if (window.FBGPSched && window.FBGPSched.take()) { schedFriends(); return; }
    const at = U.data && U.data.friendsAt;
    if (at && Date.now() - at < RECENT_MS) { if (!confirm(warnText(at, 'Danh sách bạn bè'))) return; return busy(this, function () { return loadFriends(true); }, 'Đang bắt đầu tải bạn bè…'); }
    busy(this, function () { return loadFriends(false); }, 'Đang bắt đầu tải bạn bè…');
  });
  /** Mở mục lần đầu mà chưa có danh sách -> tự tải (một lần mỗi phiên). */
  function autoLoad() {
    if (!window.FBGPFFilterUI || !window.FBGPFFilterUI.ready || U.autoTried) return;
    if (friends().length || isActive(U.run) || blocked()) return;
    U.autoTried = true;
    loadFriends(false);
  }
  document.addEventListener('fbgp:tab', function (e) { if (e.detail === 'ffilter') autoLoad(); });
  async function loadInter(force) {
    try { await send('FF_LOAD_INTER', { force: !!force, posts: U.set.posts, sinceDays: U.set.sinceDays }); toast('Đang tải dữ liệu tương tác…'); }
    catch (err) {
      if (err.code === 'recent' && !force) { if (confirm(err.message + ' Vẫn tải lại?')) return loadInter(true); return; }
      toast(err.message, true);
    }
  }
  function startInter() {
    const it = inter();
    if (it && it.at && Date.now() - it.at < RECENT_MS) { if (!confirm(warnText(it.at, 'Dữ liệu tương tác'))) return; return loadInter(true); }
    return loadInter(false);
  }
  $('#ffDiag').addEventListener('click', function () {
    toast('Đang kiểm tra API trong cửa sổ chạy nền…');
    busy(this, function () { return send('FF_DIAG'); }, 'Đang kiểm tra API…');
  });
  $('#ffUnblock').addEventListener('click', function () {
    if (!confirm('Bỏ tạm nghỉ? Facebook vừa giới hạn tài khoản – nên nghỉ đủ 24 giờ.')) return;
    busy(this, function () { return send('FF_UNBLOCK').then(function () { U.block = null; render(); }); }, 'Đang bỏ tạm nghỉ…');
  });
  $('#ffCsv').addEventListener('click', function () {
    const list = resultList() || []; const it = inter();
    const rows = [['ID', 'Tên', 'Trang cá nhân', 'Bạn chung', 'Giới tính', 'Cảm xúc', 'Bình luận', 'Tin nhắn', 'Ghi chú']].concat(list.map(function (f) {
      const x = F.interOf(it, f.id) || {};
      return [f.id, f.name, F.profileUrl(f), f.mutual == null ? '' : f.mutual, F.GENDER_LABEL[F.genderOf(f)], x.r == null ? '' : x.r, x.c == null ? '' : x.c, x.m == null ? '' : x.m, F.flags(f).join('; ')];
    }));
    download('loc-ban-be-' + C.localDate() + '.csv', F.toCsv(rows));
  });

  // ============================================================ huỷ kết bạn
  function selectedIds() {
    const list = resultList() || [];
    return list.filter(function (f) { return U.sel[f.id]; }).map(function (f) { return String(f.id); });
  }
  $('#ffUnfriend').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const ids = selectedIds();
    if (!ids.length) return;
    let p;
    try { p = await send('FF_UNFRIEND_PLAN', { ids: ids }); } catch (err) { toast(err.message, true); return; }
    U.goIds = ids;
    $('#ffGoText').textContent = 'Hủy kết bạn ' + ids.length + ' người?';
    $('#ffGoEst').textContent = 'Chạy chậm ~' + F.fmtDuration(p.ms) + ' (' + gapText(p.gaps) + '/người).';
    const notes = [];
    if (p.n < p.total) notes.push('Hôm nay còn ' + p.dayLeft + ' lượt: làm trước ' + p.n + ' người, phần còn lại để mai.');
    if (blocked()) notes.push('Đang tạm nghỉ vì Facebook giới hạn – chỉ chạy thử được.');
    $('#ffGoNote').textContent = notes.join(' ');
    $('#ffGoNote').classList.toggle('hidden', !notes.length);
    $('#ffGoOk').disabled = !!blocked() || !p.n;
    $('#ffGoDlg').showModal();
    }, 'Đang ước tính…');
  });
  async function startUnfriend(dry) {
    const ids = U.goIds.slice();
    $('#ffGoDlg').close();
    try {
      await send('FF_UNFRIEND_START', { ids: ids, dryRun: dry });
      toast(dry ? 'Bắt đầu chạy thử (không huỷ ai)' : 'Bắt đầu huỷ kết bạn ' + ids.length + ' người');
      U.sel = {};
      renderResult();
    } catch (err) { toast(err.message, true); }
  }
  $('#ffGoSch').addEventListener('click', function () {
    const ids = U.goIds.slice();
    $('#ffGoDlg').close();
    if (!window.FBGPSched || !ids.length) return;
    window.FBGPSched.create({ label: 'Hủy kết bạn ' + ids.length + ' người', msg: { type: 'FF_UNFRIEND_START', ids: ids } });
  });
  $('#ffGoDry').addEventListener('click', function () { const b = this; busy(b, function () { return startUnfriend(true); }, 'Đang bắt đầu chạy thử…'); });
  $('#ffGoOk').addEventListener('click', function () { const b = this; busy(b, function () { return startUnfriend(false); }, 'Đang bắt đầu huỷ kết bạn…'); });
  $$('[data-ff-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });

  // ============================================================ thanh tiến trình
  const RUN_STATUS = { running: 'Đang chạy', paused: 'Tạm dừng', done: 'Xong', stopped: 'Đã dừng' };
  const KIND = { friends: 'Tải danh sách bạn bè', interactions: 'Tải dữ liệu tương tác', unfriend: 'Huỷ kết bạn', diag: 'Kiểm tra API' };
  function stepText(r, done) {
    if (r.kind !== 'unfriend') {
      const p = r.progress || {};
      const what = '<b>' + KIND[r.kind] + '</b>';
      if (r.status !== 'running') return what + (r.status === 'done' ? ' xong' : ' đã dừng') + (r.note ? ' – ' + esc(r.note) : '');
      if (r.kind === 'friends') return what + ' <span class="runbar-n">' + (p.friends || 0) + (p.expected ? '/' + p.expected : '') + '</span> bạn';
      if (r.kind === 'interactions') {
        if (p.phase === 'posts') return what + ': tìm bài viết <span class="runbar-n">' + (p.found || 0) + '</span>';
        if (p.phase === 'messages') return what + ': đọc tin nhắn';
        return what + ': cảm xúc & bình luận <span class="runbar-n">' + (p.done || 0) + '/' + (p.total || 0) + '</span> bài';
      }
      return what + '…';
    }
    const n = '<span class="runbar-n">' + done + '/' + r.items.length + '</span>';
    const kind = r.dryRun ? 'Chạy thử huỷ kết bạn' : 'Huỷ kết bạn';
    if (r.status === 'done') return '<b>' + kind + '</b> xong ' + n;
    if (r.status === 'stopped') return '<b>' + kind + '</b> đã dừng ' + n;
    if (r.status === 'paused') return '<b>Tạm dừng</b> ' + kind.toLowerCase() + ' ' + n;
    const cur = r.items[r.current];
    if (r.phase === 'working' && cur) return '<b>' + (r.dryRun ? 'Đang xem' : 'Đang huỷ') + '</b> “' + esc(cur.name || cur.id) + '” ' + n;
    const next = r.items.find(function (i) { return i.status === 'pending'; });
    return '<b>Nghỉ</b> trước ' + (next ? '“' + esc(next.name || next.id) + '”' : 'người tiếp theo') + ' ' + n;
  }
  function renderRun() {
    // lượt của công cụ khác (v1.7.0) hiện ở tab của nó
    const r = U.run && KIND[U.run.kind] ? U.run : null;
    const active = isActive(r);
    $('#navFFBadge').classList.toggle('hidden', !(r && r.status === 'running'));
    const bar = $('#ffRunBar');
    bar.classList.toggle('hidden', !r);
    if (!r) return;
    const uf = r.kind === 'unfriend';
    bar.dataset.kind = r.kind || ''; bar.dataset.status = r.status || '';
    const pill = $('#ffStatus');
    pill.textContent = (r.dryRun ? 'Chạy thử · ' : '') + (RUN_STATUS[r.status] || r.status);
    pill.className = 'status-pill ' + r.status;
    $('#ffPause').disabled = !(uf && r.status === 'running');
    $('#ffResume').disabled = !(r.status === 'paused');
    $('#ffStop').disabled = !active;
    $('#ffSkip').disabled = !(uf && r.token);
    $('#ffClear').disabled = active;
    $('#ffPause').classList.toggle('hidden', !uf || !active || r.status === 'paused');
    $('#ffResume').classList.toggle('hidden', r.status !== 'paused');
    $('#ffSkip').classList.toggle('hidden', !uf || !active);
    $('#ffStop').classList.toggle('hidden', !active);
    $('#ffClear').classList.toggle('hidden', active);
    $('#ffExpand').classList.toggle('hidden', !uf);
    const items = r.items || [];
    const done = items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length;
    let frac = 0;
    if (uf) frac = items.length ? done / items.length : 0;
    else if (r.status !== 'running') frac = 1;
    else if (r.kind === 'interactions' && r.progress && r.progress.total) frac = r.progress.done / r.progress.total;
    else if (r.kind === 'friends' && r.progress && r.progress.expected) frac = Math.min(1, r.progress.friends / r.progress.expected);
    $('#ffBar').style.width = Math.round(frac * 100) + '%';
    $('#ffStep').innerHTML = stepText(r, done);
    if (!uf) { setRunOpen(false); $('#ffTable').innerHTML = ''; renderWait(); return; }
    const counts = {};
    items.forEach(function (i) { counts[i.status] = (counts[i.status] || 0) + 1; });
    $('#ffCounters').innerHTML = Object.keys(counts).map(function (k) { return '<span class="count-badge">' + badge(k) + '<b>' + counts[k] + '</b></span>'; }).join('');
    let info = '<b>' + (r.dryRun ? 'Chạy thử – không huỷ ai' : 'Huỷ kết bạn') + '</b> · ' + done + '/' + items.length;
    if (r.estimateMs && active) info += ' · dự kiến ~' + esc(F.fmtDuration(r.estimateMs));
    if (r.note) info += '<div class="err">' + esc(r.note) + '</div>';
    $('#ffInfo').innerHTML = info;
    $('#ffTable').innerHTML = items.map(function (it, i) {
      return '<tr' + (i === r.current && r.phase === 'working' ? ' class="current"' : '') + '><td class="c-idx">' + (i + 1) + '</td><td class="c-group"><a href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.name || it.id) + '</a></td>' +
        '<td class="c-status">' + badge(it.status) + '</td><td class="c-time">' + esc(shortTime(it.time)) + '</td><td class="c-err">' + esc(it.note || it.error || '') + '</td></tr>';
    }).join('');
    renderWait();
  }
  function renderWait() {
    const r = U.run; const box = $('#ffWait');
    const w = r && r.kind === 'unfriend' ? C.waitProgress(r, Date.now()) : null;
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
    $('#ffDetail').classList.toggle('hidden', !open);
    $('#ffRunBar').classList.toggle('is-open', open);
    $('#ffExpand').setAttribute('aria-expanded', String(open));
  }
  $('#ffExpand').addEventListener('click', function () { setRunOpen(!U.runOpen); });
  [['#ffPause', 'FF_PAUSE'], ['#ffResume', 'FF_RESUME'], ['#ffSkip', 'FF_SKIP'], ['#ffTabBtn', 'FF_OPEN_TAB'], ['#ffClear', 'FF_CLEAR'],
    ['#ffStop', 'FF_STOP', 'Dừng lượt này? Người chưa xử lý sẽ không bị huỷ kết bạn.']].forEach(function (b) {
    $(b[0]).addEventListener('click', function () {
      if (b[2] && !confirm(b[2])) return;
      busy(this, function () { return send(b[1]); }, { label: 'Đang xử lý…' });
    });
  });

  // ============================================================ đồng bộ
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area && area !== 'local') return;
      let dirty = false;
      if (ch.ffData) { U.data = ch.ffData.newValue || null; dirty = true; }
      if (ch.ffRun) { U.run = ch.ffRun.newValue || null; dirty = true; }
      if (ch.ffLog) { U.log = ch.ffLog.newValue || []; dirty = true; }
      if (ch.ffHistory) { U.hist = ch.ffHistory.newValue || []; dirty = true; }
      if (ch.ffBlock) { U.block = ch.ffBlock.newValue || null; dirty = true; }
      if (ch.ffDiag) { U.diag = ch.ffDiag.newValue || null; dirty = true; }
      if (ch.pacing) { U.pacing = P.normalize(ch.pacing.newValue); dirty = true; }
      if (ch.pacingLog) { U.plog = ch.pacingLog.newValue; dirty = true; }
      if (!dirty) return;
      renderSoon();
    });
  }
  // mục đang ẩn (tab khác / trang chạy nền): không vẽ lại bảng lớn mỗi lần dữ liệu đổi, chỉ cập nhật thanh tiến trình
  let stale = false;
  function tabOn() { const t = document.getElementById('tab-ffilter'); return (!t || t.classList.contains('active')) && document.visibilityState !== 'hidden'; }
  function renderSoon() { if (tabOn()) { stale = false; render(); } else { stale = true; renderRun(); } }
  function renderStale() { if (stale && tabOn()) { stale = false; render(); } }
  document.addEventListener('fbgp:tab', function (e) { if (e.detail === 'ffilter') renderStale(); });
  document.addEventListener('visibilitychange', renderStale);
  window.FBGPFFilterUI = { state: U, render: render };
  (async function init() {
    const r = await chrome.storage.local.get(['ffData', 'ffRun', 'ffLog', 'ffHistory', 'ffBlock', 'ffSettings', 'ffDiag', 'pacing', 'pacingLog']);
    U.data = r.ffData || null; U.run = r.ffRun || null; U.log = r.ffLog || []; U.hist = r.ffHistory || []; U.block = r.ffBlock || null; U.diag = r.ffDiag || null;
    U.set = r.ffSettings || {}; U.filters = F.normalize(U.set.filters); U.pacing = P.normalize(r.pacing); U.plog = r.pacingLog || null;
    window.FBGPFFilterUI.ready = true;
    render();
    if ($('#tab-ffilter').classList.contains('active')) autoLoad();
  })().catch(function (e) { console.warn('[FBGP] ffilter-ui', e); });
})();
