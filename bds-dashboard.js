/* Bản BĐS: mục "Tin BĐS" – lấy tin/bài từ nhadathd.com, xử lý ảnh (đóng dấu tên miền, thẻ QR)
 * và tạo "Bài viết mẫu" để dùng ở mục Chiến dịch đăng. Không sửa dữ liệu nào trên web (chỉ GET).
 * Tiến trình (tải tin, tạo bài, lượt tự đăng đang chuẩn bị) hiện ở thanh tiến trình đáy (ui-common.js) như các mục khác. */
(function () {
  'use strict';
  const C = window.FBGPCommon;
  const DB = window.FBGPDB;
  const B = window.FBGPBds;
  const BS = window.FBGPBdsSched;
  const BST = window.FBGPBdsStore;
  const UI = window.FBGPUI || null;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };

  const PROFILE_KEY = 'bdsProfile';
  const MADE_KEY = 'bdsMade'; // { 'listing:<slug>': { tplId, time } }
  const PAGE_SIZE = 12;

  const st = { kind: 'listing', page: 1, totalPages: 1, items: [], profile: Object.assign({}, B.DEFAULT_PROFILE), made: {}, busy: false, logo: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function status(msg, isErr) {
    const el = $('#bdsStatus');
    el.textContent = msg || '';
    el.style.color = isErr ? 'var(--err)' : '';
  }
  function toast(msg, isErr) {
    if (UI && UI.toast) { UI.toast(msg, isErr); return; }
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' error' : '');
    setTimeout(function () { t.classList.add('hidden'); }, isErr ? 6000 : 3500);
  }
  function fmtDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  // ------------------------------------------------------------ cài đặt
  const FIELDS = [
    ['bdsSiteUrl', 'siteUrl'], ['bdsOffice', 'officeName'], ['bdsAgent', 'agentName'], ['bdsTags', 'hashtags'],
    ['bdsPhone', 'phone'], ['bdsZalo', 'zalo'], ['bdsMaxImages', 'maxImages']
  ];
  const CHECKS = [['bdsDomainInBody', 'domainInBody'], ['bdsWatermark', 'watermark'], ['bdsQrCard', 'qrCard'], ['bdsFirstComment', 'firstComment']];

  function fillSettings() {
    FIELDS.forEach(function (f) { $('#' + f[0]).value = st.profile[f[1]] == null ? '' : st.profile[f[1]]; });
    CHECKS.forEach(function (f) { $('#' + f[0]).checked = !!st.profile[f[1]]; });
  }
  async function saveSettings() {
    const p = Object.assign({}, st.profile);
    FIELDS.forEach(function (f) { p[f[1]] = $('#' + f[0]).value.trim(); });
    CHECKS.forEach(function (f) { p[f[1]] = $('#' + f[0]).checked; });
    p.maxImages = Math.min(9, Math.max(1, parseInt(p.maxImages, 10) || 9));
    try {
      const raw = String(p.siteUrl || B.DEFAULT_PROFILE.siteUrl).trim();
      const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw);
      if (u.protocol !== 'https:' || !/\./.test(u.hostname)) throw new Error('cần https');
      p.siteUrl = u.origin;
    } catch (e) { toast('Địa chỉ web không hợp lệ (ví dụ: nhadathd.com)', true); return; }
    st.profile = BST ? BST.normalizeProfile(p) : p;
    await chrome.storage.local.set({ [PROFILE_KEY]: p });
    fillSettings();
    renderQrIntro();
    toast('Đã lưu thông tin trên bài đăng');
  }

  // ------------------------------------------------------------ tải dữ liệu từ web (chỉ GET API công khai)
  async function api(path) {
    const url = B.siteOrigin(st.profile.siteUrl) + path;
    const r = await fetch(url, { credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw new Error('Web trả lỗi ' + r.status + ' khi gọi ' + path.split('?')[0]);
    return r.json();
  }

  async function load(page) {
    if (st.busy) return;
    st.busy = true;
    $('#bdsLoad').disabled = true;
    status('Đang tải…');
    if (UI) UI.task('bds-load', { label: 'Đang tải ' + (st.kind === 'listing' ? 'tin rao' : 'bài viết') + ' từ ' + B.siteHost(st.profile.siteUrl) + '…' });
    let failed = '';
    try {
      const q = $('#bdsSearch').value.trim();
      const qs = '?page=' + page + '&limit=' + PAGE_SIZE + (q ? '&search=' + encodeURIComponent(q) : '');
      if (st.kind === 'listing') {
        const d = await api('/api/property/getproperties' + qs);
        st.items = d.properties || [];
        st.totalPages = d.totalPages || 1;
        status((d.totalProperties || 0) + ' tin đã duyệt trên web · mới cập nhật lên đầu');
      } else {
        const d = await api('/api/post/getposts' + qs);
        st.items = d.posts || [];
        st.totalPages = d.totalPages || 1;
        status((d.totalPosts || 0) + ' bài viết đã đăng trên web');
      }
      st.page = page;
      render();
    } catch (e) {
      failed = e.message;
      status('Không tải được: ' + e.message + '. Kiểm tra mạng và địa chỉ web ở phần “Thông tin trên bài đăng”.', true);
    } finally {
      st.busy = false;
      $('#bdsLoad').disabled = false;
      if (UI) UI.endTask('bds-load', failed ? 'Không tải được tin' : '', !!failed);
    }
  }

  function thumbOf(it) {
    if (st.kind === 'listing') {
      const urls = B.listingImageUrls(it, st.profile.siteUrl, 1);
      return urls[0] || '';
    }
    return it.image ? B.absUrl(st.profile.siteUrl, it.image) : '';
  }

  function render() {
    const box = $('#bdsList');
    if (!st.items.length) {
      box.innerHTML = '<div class="bds-empty">Không có tin nào.</div>';
    } else {
      box.innerHTML = st.items.map(function (it, i) {
        const key = st.kind + ':' + it.slug;
        const made = st.made[key];
        let facts = '';
        if (st.kind === 'listing') {
          const price = B.formatPrice(it.priceVnd, it.priceUnit) || B.safe(it.priceRange) || 'Liên hệ';
          const area = it.areaM2 ? it.areaM2 + ' m²' : B.safe(it.area);
          facts = [price, area, B.safe(it.ward)].filter(Boolean).join(' · ');
        } else {
          facts = B.safe(it.description).slice(0, 90);
        }
        const nImg = st.kind === 'listing' ? (it.media || []).length : (it.image ? 1 : 0);
        const path = st.kind === 'listing' ? B.listingPath(it.slug) : B.articlePath(it.slug);
        const thumb = thumbOf(it);
        return '<div class="bds-item' + (made ? ' is-made' : '') + '">' +
          (thumb ? '<img class="bds-thumb" loading="lazy" alt="" src="' + esc(thumb) + '">' : '<div class="bds-thumb"></div>') +
          '<div class="bds-body">' +
            '<div class="bds-title" title="' + esc(it.title) + '">' + esc(it.title) + '</div>' +
            '<div class="' + (st.kind === 'listing' ? 'bds-facts' : 'bds-meta') + '">' + esc(facts) + '</div>' +
            '<div class="bds-meta">Cập nhật ' + esc(fmtDate(it.updatedAt || it.createdAt)) + ' · ' + nImg + ' ảnh</div>' +
            (made ? '<div class="bds-made">✓ Đã tạo bài mẫu ' + esc(C.formatTime(made.time)) + '</div>' : '') +
            (sc.posted && sc.posted[key] ? '<div class="bds-made">📤 Đã đăng ' + esc(C.formatTime(sc.posted[key].time)) + ' (' + (sc.posted[key].groups || 0) + ' nhóm)</div>' : '') +
            '<div class="bds-actions">' +
              '<button type="button" class="btn primary" data-bds-make="' + i + '">' + (made ? 'Tạo lại bài mẫu' : 'Tạo bài mẫu') + '</button>' +
              '<a class="btn" target="_blank" rel="noopener" href="' + esc(B.absUrl(st.profile.siteUrl, path)) + '">Xem trên web ↗</a>' +
            '</div>' +
            '<div class="bds-progress" data-bds-prog="' + i + '"></div>' +
          '</div></div>';
      }).join('');
    }
    $('#bdsPage').textContent = 'Trang ' + st.page + '/' + Math.max(1, st.totalPages);
    $('#bdsPrev').disabled = st.page <= 1;
    $('#bdsNext').disabled = st.page >= st.totalPages;
  }

  // ------------------------------------------------------------ tạo bài mẫu (dùng chung lib/bds-build.js)
  async function makeTemplate(idx) {
    const it = st.items[idx];
    if (!it) return;
    const prog = $('[data-bds-prog="' + idx + '"]');
    $$('[data-bds-make]').forEach(function (b) { b.disabled = true; });
    const label = 'Tạo bài mẫu: ' + B.safe(it.title).slice(0, 50);
    if (UI) UI.task('bds-make', { label: label, detail: 'Đang chuẩn bị…' });
    let ok = false;
    try {
      const r = await window.FBGPBdsBuild.buildTemplate({ kind: st.kind, item: it, profile: st.profile,
        onProgress: function (t, done, total) {
          if (prog) prog.textContent = t;
          if (UI && t) UI.task('bds-make', { label: label, detail: t, done: done, total: total });
        } });
      ok = true;
      st.made = (await chrome.storage.local.get(MADE_KEY))[MADE_KEY] || {};
      render();
      showDone(r.tpl, r.nImages, r.failed);
    } catch (e) {
      if (prog) prog.textContent = '';
      toast('Không tạo được bài mẫu: ' + e.message, true);
    } finally {
      $$('[data-bds-make]').forEach(function (b) { b.disabled = false; });
      if (UI) UI.endTask('bds-make', ok ? 'Đã tạo bài mẫu' : 'Không tạo được bài mẫu', !ok);
    }
  }

  function showDone(tpl, nImg, failed) {
    status('Đã tạo bài mẫu “' + tpl.name + '” với ' + nImg + ' ảnh' + (failed.length ? ' (bỏ qua ảnh lỗi số ' + failed.join(', ') + ')' : '') + '.');
    const bar = document.createElement('div');
    bar.className = 'row gap wrap';
    bar.innerHTML = '<button type="button" class="btn primary" id="bdsGoCampaign">🚀 Đăng bài này vào nhóm</button>' +
      '<button type="button" class="btn" id="bdsGoTemplate">✏ Xem/sửa bài mẫu</button>';
    const s = $('#bdsStatus');
    s.appendChild(document.createElement('br'));
    s.appendChild(bar);
    $('#bdsGoCampaign').onclick = function () { openIn('campaign', tpl.id); };
    $('#bdsGoTemplate').onclick = function () { openIn('templates', tpl.id); };
  }

  /** Mở mục khác với bài mẫu vừa tạo đã được chọn (tải lại trang để bảng điều khiển đọc dữ liệu mới). */
  async function openIn(tab, tplId) {
    const d = await chrome.storage.local.get('settings');
    const s = Object.assign({}, d.settings || {}, { lastTemplateId: tplId, postKind: 'template' });
    if (s.contentSource === 'variants') s.contentSource = 'spintax';
    await chrome.storage.local.set({ settings: s });
    location.hash = tab;
    location.reload();
  }

  // ------------------------------------------------------------ tự đăng hằng ngày
  const sc = { sched: null, plan: null, log: [], posted: {}, lists: [], hours: null, cap: null };
  const SLOT_LABEL = { planned: ['Sẽ đăng', ''], starting: ['Đang chuẩn bị…', 'warn'], started: ['Đã đăng', 'ok'],
    skipped: ['Bỏ qua', 'warn'], missed: ['Lỡ giờ', 'err'], error: ['Lỗi', 'err'] };

  const guessName = BS.guessName;
  const hhmm = BS.hhmm;
  /** Giờ hoạt động và giới hạn bài/ngày của mục "Tốc độ & an toàn" (null: chưa có cài đặt / không giới hạn). */
  function readPacing(pacing) {
    const P = window.FBGPPacing;
    sc.cap = null;
    if (!P || !pacing) return null;
    try {
      const e = P.effective(pacing, Date.now());
      sc.cap = e.caps && e.caps.post ? { n: e.caps.post, label: e.label } : null;
      return e.hoursOn && e.hours ? { start: e.hours.start, end: e.hours.end } : null;
    } catch (e) { return null; }
  }
  function bg(type, extra) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(Object.assign({ type: type }, extra || {}), function (resp) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!resp || !resp.ok) return reject(new Error((resp && resp.error) || 'Không có phản hồi'));
        resolve(resp.result);
      });
    });
  }

  // --- vẽ
  function renderAuto() {
    if (!sc.sched) return;
    const s = sc.sched;
    const sw = $('#autoSwitch');
    sw.setAttribute('aria-checked', String(!!s.enabled));
    $('#autoCard').classList.toggle('is-on', !!s.enabled);
    $('#autoState').textContent = s.enabled ? 'ĐANG BẬT' : 'ĐANG TẮT';
    $('#autoPerDay').value = String(s.perDay);
    if (document.activeElement !== $('#autoMaxGroups')) $('#autoMaxGroups').value = s.maxGroups;
    const nb = $('#navBdsBadge');
    if (nb) nb.classList.toggle('hidden', !s.enabled);

    $('#autoLists').innerHTML = sc.lists.length ? sc.lists.map(function (l) {
      const on = s.listIds.indexOf(l.id) >= 0;
      return '<button type="button" class="chip" data-list="' + esc(l.id) + '" aria-pressed="' + on + '">' +
        '<span class="chip-name">' + esc(l.name) + '</span><span class="chip-sub">' + (l.groups || []).length + ' nhóm</span></button>';
    }).join('') : '<span class="chip-empty">Chưa có danh sách nhóm – tạo ở mục “Danh sách nhóm” bên trái.</span>';

    $('#autoWindows').innerHTML = s.windows.map(function (w, i) {
      return '<button type="button" class="chip" data-win="' + i + '" aria-pressed="' + !!w.on + '">' +
        '<span class="chip-name">' + esc(w.name || guessName(w.from)) + '</span><span class="chip-sub">' + esc(w.from) + ' – ' + esc(w.to) + '</span></button>';
    }).join('');
    // khung giờ nằm ngoài "Giờ hoạt động" của mục Tốc độ & an toàn -> chỉ đăng phần nằm trong
    const out = sc.hours ? BS.outsideHours(s.windows.filter(function (w) { return w.on; }), sc.hours) : [];
    const hw = $('#autoHoursWarn');
    if (hw) {
      hw.classList.toggle('hidden', !out.length);
      hw.textContent = out.length ? '⚠ Giờ hoạt động ở mục “Tốc độ & an toàn” là ' + sc.hours.start + '–' + sc.hours.end + ': ' +
        out.map(function (w) { return (w.name || w.from) + (w.none ? ' (không đăng)' : ' (chỉ phần trong giờ)'); }).join(', ') + '.' : '';
    }

    if (!$('#autoWinEdit').contains(document.activeElement)) {
      $('#autoWinEdit').innerHTML = s.windows.map(function (w, i) {
        return '<div class="win-row">' +
          '<input class="w-name" data-wn="' + i + '" value="' + esc(w.name || guessName(w.from)) + '" aria-label="Tên khung">' +
          '<input class="w-time" data-wf="' + i + '" value="' + esc(w.from) + '" inputmode="numeric" placeholder="06:45" aria-label="Từ">' +
          '<span class="muted">đến</span>' +
          '<input class="w-time" data-wt="' + i + '" value="' + esc(w.to) + '" inputmode="numeric" placeholder="08:15" aria-label="Đến">' +
          '<button type="button" class="btn" data-wdel="' + i + '" title="Xoá khung giờ">✕</button></div>';
      }).join('');
    }
    renderAutoStatus();
  }

  function renderAutoStatus() {
    if (!sc.sched) return;
    const s = sc.sched;
    const st = $('#autoStatus');
    const plan = sc.plan && sc.plan.date === C.localDate() ? sc.plan : null;
    let msg = '', warn = false;
    if (!s.enabled) msg = 'Bật công tắc để tiện ích tự đăng tin mỗi ngày.';
    else if (!s.listIds.length) { msg = '⚠ Chưa chọn danh sách nhóm ở bước 2 – chưa đăng được.'; warn = true; }
    else if (!s.windows.some(function (w) { return w.on; })) { msg = '⚠ Chưa chọn khung giờ nào ở bước 3.'; warn = true; }
    else if (!plan) msg = 'Đang xếp giờ đăng hôm nay…';
    else {
      const next = plan.slots.find(function (x) { return x.status === 'planned'; });
      if (next) msg = 'Lượt tới: ' + next.time + ' hôm nay · đăng 1 tin vào tối đa ' + s.maxGroups + ' nhóm.' + (next.note ? ' ' + next.note + '.' : '');
      else msg = 'Hôm nay không còn lượt nào. Ngày mai tiện ích tự chọn giờ mới.';
    }
    if (s.enabled && sc.cap && s.perDay * s.maxGroups > sc.cap.n) {
      msg += ' ⚠ ' + s.perDay + ' tin × ' + s.maxGroups + ' nhóm vượt giới hạn ' + sc.cap.n + ' bài/ngày của chế độ “' + sc.cap.label +
        '” (mục Tốc độ & an toàn) – phần vượt sẽ không được đăng.';
      warn = true;
    }
    st.textContent = msg;
    st.classList.toggle('warn', warn);

    $('#autoPlan').innerHTML = s.enabled && plan && plan.slots.length ? '<div class="muted">Lịch hôm nay</div>' + plan.slots.map(function (x) {
      const lb = SLOT_LABEL[x.status] || [x.status, ''];
      return '<div class="plan-row"><span class="plan-time">' + esc(x.time) + '</span><span class="plan-st ' + lb[1] + '">' + lb[0] + '</span>' +
        (x.note ? '<span class="muted">' + esc(x.note) + '</span>' : '') + '</div>';
    }).join('') : '';

    const keys = Object.keys(sc.posted).sort(function (a, b) { return sc.posted[b].time - sc.posted[a].time; });
    $('#autoPostedCount').textContent = keys.length;
    $('#autoPosted').innerHTML = keys.length ? '<ul>' + keys.map(function (k) {
      const p = sc.posted[k];
      return '<li>' + esc(C.formatTime(p.time)) + ' – ' + esc(p.title || k) + ' <span class="muted">(' + (p.groups || 0) + ' nhóm)</span></li>';
    }).join('') + '</ul>' : '<div class="muted">Chưa đăng tin nào.</div>';
    $('#autoLog').innerHTML = sc.log.length ? '<ul>' + sc.log.slice().reverse().map(function (l) {
      return '<li><span class="muted">' + esc(C.formatTime(l.t)) + '</span> ' + esc(l.msg) + '</li>';
    }).join('') + '</ul>' : '<div class="muted">Chưa có.</div>';
  }

  // --- lưu (tự động sau mỗi thay đổi)
  let saveTimer = null;
  function saveSoon(ms) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveAuto, ms == null ? 400 : ms);
  }
  async function saveAuto() {
    saveTimer = null;
    const s = sc.sched;
    s.perDay = Math.min(5, Math.max(1, parseInt($('#autoPerDay').value, 10) || 1));
    s.maxGroups = Math.min(50, Math.max(1, parseInt($('#autoMaxGroups').value, 10) || 15));
    try {
      await bg('BDS_SCHED_SAVE', { schedule: s });
      const el = $('#autoSaved');
      el.textContent = '✓ Đã lưu';
      setTimeout(function () { el.textContent = ''; }, 2000);
    } catch (e) { toast('Không lưu được: ' + e.message, true); }
    renderAuto();
  }

  async function loadAuto() {
    const d = await chrome.storage.local.get(['bdsSchedule', 'bdsDayPlan', 'bdsSchedLog', 'bdsPosted', 'groupLists', 'pacing', 'bdsTask']);
    sc.sched = BS.normalizeSchedule(d.bdsSchedule).schedule;
    sc.hours = readPacing(d.pacing);
    showTask(d.bdsTask);
    sc.plan = d.bdsDayPlan || null;
    sc.log = d.bdsSchedLog || [];
    sc.posted = d.bdsPosted || {};
    sc.lists = d.groupLists || [];
    renderAuto();
  }

  function initAuto() {
    $('#autoSwitch').addEventListener('click', function () {
      const s = sc.sched;
      if (!s.enabled && !s.listIds.length) {
        toast('Chọn ít nhất 1 danh sách nhóm ở bước 2 trước khi bật', true);
        $('#autoLists').scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      s.enabled = !s.enabled;
      renderAuto();
      saveSoon(0);
    });
    $('#autoLists').addEventListener('click', function (e) {
      const b = e.target.closest('[data-list]');
      if (!b) return;
      const id = b.dataset.list, ids = sc.sched.listIds.slice(), i = ids.indexOf(id);
      if (i >= 0) ids.splice(i, 1); else ids.push(id);
      sc.sched.listIds = ids;
      renderAuto(); saveSoon();
    });
    $('#autoWindows').addEventListener('click', function (e) {
      const b = e.target.closest('[data-win]');
      if (!b) return;
      const w = sc.sched.windows[Number(b.dataset.win)];
      w.on = !w.on;
      renderAuto(); saveSoon();
    });
    $('#autoPerDay').addEventListener('change', function () { saveSoon(0); });
    $('#autoMaxGroups').addEventListener('change', function () { saveSoon(0); });
    const gp = $('#autoGoPacing');
    if (gp) gp.addEventListener('click', function () { document.dispatchEvent(new CustomEvent('fbgp:goto', { detail: 'pacing' })); });
    // sửa giờ từng khung (nâng cao)
    $('#autoWinEdit').addEventListener('change', function (e) {
      const t = e.target;
      const i = Number(t.dataset.wn || t.dataset.wf || t.dataset.wt);
      const w = sc.sched.windows[i];
      if (!w) return;
      if (t.dataset.wn != null) { w.name = t.value.trim() || guessName(w.from); }
      else {
        const v = hhmm(t.value);
        if (!v) { toast('Giờ phải có dạng 24 giờ, ví dụ 06:45 hoặc 19:30', true); t.value = t.dataset.wf != null ? w.from : w.to; return; }
        const from = t.dataset.wf != null ? v : w.from, to = t.dataset.wt != null ? v : w.to;
        if (from >= to) { toast('Giờ bắt đầu phải sớm hơn giờ kết thúc', true); t.value = t.dataset.wf != null ? w.from : w.to; return; }
        w.from = from; w.to = to; t.value = v;
      }
      saveSoon(0);
    });
    $('#autoWinEdit').addEventListener('click', function (e) {
      const b = e.target.closest('[data-wdel]');
      if (!b) return;
      sc.sched.windows.splice(Number(b.dataset.wdel), 1);
      $('#autoWinEdit').innerHTML = '';
      renderAuto(); saveSoon(0);
    });
    $('#autoAddWin').addEventListener('click', function () {
      sc.sched.windows.push({ name: 'Khung mới', from: '09:00', to: '10:00', on: true });
      $('#autoWinEdit').innerHTML = '';
      renderAuto(); saveSoon(0);
    });
    $('#autoReroll').addEventListener('click', async function () {
      try { await bg('BDS_SCHED_REROLL'); toast('Đã chọn lại giờ cho các lượt chưa đăng hôm nay'); } catch (e) { toast(e.message, true); }
    });
    $('#autoRunNow').addEventListener('click', async function () {
      if (!sc.sched.listIds.length) { toast('Chọn danh sách nhóm ở bước 2 trước', true); return; }
      if (!confirm('Đăng ngay 1 tin mới nhất chưa đăng vào các nhóm đã chọn (chế độ Tự động)?')) return;
      const b = $('#autoRunNow');
      const go = async function () { const r = await bg('BDS_RUN_NOW'); toast(r.msg, !!r.skipped); };
      if (UI) { await UI.withLoading(b, go, { label: 'Đang lấy tin và tạo bài…', short: 'Đang chuẩn bị…', dock: false, errPrefix: 'Không chạy được: ' }); return; }
      b.disabled = true;
      try { await go(); }
      catch (e) { toast('Không chạy được: ' + e.message, true); }
      finally { b.disabled = false; }
    });
    $('#autoReset').addEventListener('click', async function () {
      const n = Object.keys(sc.posted).length;
      if (!confirm('Đặt lại ' + n + ' tin đã đăng?\nCác tin này sẽ được coi là chưa đăng và có thể được đăng lại.')) return;
      try { await bg('BDS_RESET_POSTED'); toast('Đã đặt lại – bắt đầu lại từ đầu'); } catch (e) { toast(e.message, true); }
    });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area !== 'local') return;
      if (ch.bdsDayPlan) sc.plan = ch.bdsDayPlan.newValue || null;
      if (ch.bdsSchedLog) sc.log = ch.bdsSchedLog.newValue || [];
      if (ch.bdsPosted) { sc.posted = ch.bdsPosted.newValue || {}; render(); }
      if (ch.groupLists) { sc.lists = ch.groupLists.newValue || []; renderAuto(); }
      if (ch.pacing) { sc.hours = readPacing(ch.pacing.newValue); renderAuto(); }
      if (ch.bdsTask) showTask(ch.bdsTask.newValue);
      if (ch.bdsSchedule && ch.bdsSchedule.newValue && JSON.stringify(ch.bdsSchedule.newValue) !== JSON.stringify(sc.sched) && !saveTimer) {
        sc.sched = BS.normalizeSchedule(ch.bdsSchedule.newValue).schedule; renderAuto();   // nhập sao lưu / tab khác
      }
      if (ch.bdsDayPlan || ch.bdsSchedLog || ch.bdsPosted) renderAutoStatus();
    });
    setInterval(renderAutoStatus, 60000);
    return loadAuto();
  }

  /** Tiến trình chuẩn bị lượt tự đăng (service worker ghi bdsTask) -> một hàng ở thanh tiến trình đáy. */
  let taskShown = false;
  function showTask(t) {
    if (!UI) return;
    if (!t) { if (taskShown) { UI.endTask('bds-auto'); taskShown = false; } return; }
    if (t.end) {
      if (!taskShown) UI.task('bds-auto', { label: t.label || 'Tự đăng BĐS' });
      UI.endTask('bds-auto', t.end, !!t.err); taskShown = false;
      return;
    }
    if (Date.now() - (t.at || 0) > 10 * 60000) return;   // bản ghi cũ còn sót (worker bị tắt giữa chừng)
    UI.task('bds-auto', { label: t.label || 'Tự đăng BĐS', detail: t.detail || '', done: t.done, total: t.total });
    taskShown = true;
  }

  // ------------------------------------------------------------ QR giới thiệu web
  let qrIntro = null;
  async function renderQrIntro() {
    try {
      qrIntro = await window.FBGPBdsBuild.introQr(st.profile, 'print');
      $('#qrIntroImg').src = qrIntro.image.dataUrl;
      $('#qrIntroUrl').textContent = qrIntro.url;
    } catch (e) { $('#qrIntroUrl').textContent = 'Không tạo được ảnh QR: ' + e.message; }
  }
  function initQrIntro() {
    $('#qrIntroDownload').addEventListener('click', function () {
      if (!qrIntro) return;
      const a = document.createElement('a');
      a.href = qrIntro.image.dataUrl;
      a.download = 'ma-qr-' + B.siteHost(st.profile.siteUrl).replace(/\W+/g, '-') + '.jpg';
      document.body.appendChild(a); a.click(); a.remove();
    });
    $('#qrIntroCopy').addEventListener('click', async function () {
      if (!qrIntro) return;
      try { await navigator.clipboard.writeText(qrIntro.url); toast('Đã sao chép link'); } catch (e) { toast('Không sao chép được', true); }
    });
    return renderQrIntro();
  }

  // ------------------------------------------------------------ khởi động
  async function init() {
    const d = await chrome.storage.local.get([PROFILE_KEY, MADE_KEY]);
    st.profile = Object.assign({}, B.DEFAULT_PROFILE, d[PROFILE_KEY] || {});
    st.made = d[MADE_KEY] || {};
    fillSettings();
    await initAuto();
    initQrIntro();
    $$('[data-bds-kind]').forEach(function (b) {
      b.addEventListener('click', function () {
        st.kind = b.dataset.bdsKind;
        $$('[data-bds-kind]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        st.items = []; render(); load(1);
      });
    });
    $('#bdsLoad').addEventListener('click', function () { load(1); });
    $('#bdsSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') load(1); });
    $('#bdsPrev').addEventListener('click', function () { load(Math.max(1, st.page - 1)); });
    $('#bdsNext').addEventListener('click', function () { load(st.page + 1); });
    $('#bdsSaveSettings').addEventListener('click', saveSettings);
    $('#bdsList').addEventListener('click', function (e) {
      const b = e.target.closest('[data-bds-make]');
      if (b) makeTemplate(Number(b.dataset.bdsMake));
    });
    render();
    // Bản BĐS mở sẵn mục Tin BĐS (trừ khi địa chỉ đã chọn mục khác, vd #campaign, hoặc đang có lượt đăng chạy)
    if (!(location.hash || '').slice(1)) {
      const rs = (await chrome.storage.local.get('runState')).runState;
      if (!(rs && (rs.status === 'running' || rs.status === 'paused')) && !(location.hash || '').slice(1)) {
        document.dispatchEvent(new CustomEvent('fbgp:goto', { detail: 'bds' }));
      }
    }
    // tự tải khi mở mục Tin BĐS lần đầu
    let loaded = false;
    const tryLoad = function () { if (!loaded && $('#tab-bds').classList.contains('active')) { loaded = true; load(1); } };
    $$('#nav button').forEach(function (b) { b.addEventListener('click', function () { setTimeout(tryLoad, 0); }); });
    document.addEventListener('fbgp:tab', function (e) { if (e.detail === 'bds') setTimeout(tryLoad, 0); });
    setTimeout(tryLoad, 300);
  }
  init().catch(function (e) { status('Lỗi khởi động mục Tin BĐS: ' + e.message, true); });
})();
