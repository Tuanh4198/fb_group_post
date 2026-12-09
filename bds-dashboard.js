/* Bản BĐS: mục "Tin BĐS" – lấy tin/bài từ nhadathd.com, xử lý ảnh (đóng dấu tên miền, thẻ QR)
 * và tạo "Bài viết mẫu" để dùng ở mục Chiến dịch đăng. Không sửa dữ liệu nào trên web (chỉ GET). */
(function () {
  'use strict';
  const C = window.FBGPCommon;
  const DB = window.FBGPDB;
  const B = window.FBGPBds;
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
      const u = new URL(p.siteUrl || B.DEFAULT_PROFILE.siteUrl);
      if (u.protocol !== 'https:') throw new Error('cần https');
      p.siteUrl = u.origin;
    } catch (e) { toast('Địa chỉ web không hợp lệ (cần dạng https://nhadathd.com)', true); return; }
    st.profile = p;
    await chrome.storage.local.set({ [PROFILE_KEY]: p });
    fillSettings();
    toast('Đã lưu cài đặt BĐS');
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
      status('Không tải được: ' + e.message + '. Kiểm tra mạng và địa chỉ web ở phần Cài đặt bài BĐS.', true);
    } finally {
      st.busy = false;
      $('#bdsLoad').disabled = false;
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
    try {
      const r = await window.FBGPBdsBuild.buildTemplate({ kind: st.kind, item: it, profile: st.profile,
        onProgress: function (t) { if (prog) prog.textContent = t; } });
      st.made = (await chrome.storage.local.get(MADE_KEY))[MADE_KEY] || {};
      render();
      showDone(r.tpl, r.nImages, r.failed);
    } catch (e) {
      if (prog) prog.textContent = '';
      toast('Không tạo được bài mẫu: ' + e.message, true);
    } finally {
      $$('[data-bds-make]').forEach(function (b) { b.disabled = false; });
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
  const DEF_SCHED = {
    enabled: false,
    windows: [
      { from: '06:45', to: '08:15', on: true }, { from: '11:15', to: '12:45', on: true },
      { from: '16:45', to: '17:45', on: false }, { from: '19:30', to: '21:30', on: true },
      { from: '21:30', to: '22:30', on: false }
    ],
    perDay: 2, listIds: [], maxGroups: 15, delayMin: 60, delayMax: 150
  };
  const sc = { sched: null, plan: null, log: [], posted: {}, lists: [] };
  const SLOT_LABEL = { planned: ['Chờ tới giờ', ''], starting: ['Đang chuẩn bị', 'warn'], started: ['Đã chạy', 'ok'],
    skipped: ['Bỏ qua', 'warn'], missed: ['Lỡ giờ', 'err'], error: ['Lỗi', 'err'] };

  function bg(type, extra) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(Object.assign({ type: type }, extra || {}), function (resp) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!resp || !resp.ok) return reject(new Error((resp && resp.error) || 'Không có phản hồi'));
        resolve(resp.result);
      });
    });
  }

  function renderWindows() {
    $('#schedWindows').innerHTML = sc.sched.windows.map(function (w, i) {
      return '<div class="sched-win">' +
        '<label class="check"><input type="checkbox" data-w-on="' + i + '"' + (w.on ? ' checked' : '') + '> Bật</label>' +
        '<input type="time" data-w-from="' + i + '" value="' + esc(w.from) + '" aria-label="Từ">' +
        '<span class="muted">đến</span>' +
        '<input type="time" data-w-to="' + i + '" value="' + esc(w.to) + '" aria-label="Đến">' +
        '<button type="button" class="btn" data-w-del="' + i + '" title="Xoá khung giờ">✕</button></div>';
    }).join('');
  }

  function readWindows() {
    return sc.sched.windows.map(function (w, i) {
      return { on: $('[data-w-on="' + i + '"]').checked, from: $('[data-w-from="' + i + '"]').value || w.from, to: $('[data-w-to="' + i + '"]').value || w.to };
    });
  }

  function renderSchedForm() {
    const s = sc.sched;
    $('#schedEnabled').checked = !!s.enabled;
    renderWindows();
    $('#schedPerDay').value = s.perDay;
    $('#schedMaxGroups').value = s.maxGroups;
    $('#schedDelayMin').value = s.delayMin;
    $('#schedDelayMax').value = s.delayMax;
    const box = $('#schedLists');
    if (!sc.lists.length) {
      box.innerHTML = '<div class="muted">Chưa có danh sách nhóm – tạo ở mục “Danh sách nhóm”.</div>';
    } else {
      box.innerHTML = sc.lists.map(function (l) {
        return '<label class="check"><input type="checkbox" data-sched-list="' + esc(l.id) + '"' +
          (s.listIds.indexOf(l.id) >= 0 ? ' checked' : '') + '> ' + esc(l.name) + ' <span class="muted">(' + (l.groups || []).length + ' nhóm)</span></label>';
      }).join('');
    }
  }

  function renderSchedStatus() {
    const s = sc.sched;
    const plan = sc.plan;
    let html;
    if (!s.enabled) html = '<b>Tự đăng đang tắt.</b>';
    else if (!plan || plan.date !== C.localDate()) html = '<b>Lịch hôm nay</b> sẽ được bốc trong vòng 1 phút.';
    else if (!plan.slots.length) html = '<b>Hôm nay không có lượt nào</b> – kiểm tra khung giờ đang bật và số lượt mỗi ngày.';
    else {
      html = '<b>Lịch hôm nay (' + C.formatDateVi(plan.date) + ')</b><ul>' + plan.slots.map(function (x) {
        const lb = SLOT_LABEL[x.status] || [x.status, ''];
        return '<li><b>' + esc(x.time) + '</b> <span class="muted">(khung ' + esc(x.window) + ')</span> – <span class="sched-st ' + lb[1] + '">' + lb[0] + '</span>' +
          (x.note ? ' · ' + esc(x.note) : '') + '</li>';
      }).join('') + '</ul>';
    }
    $('#schedPlan').innerHTML = html;
    const keys = Object.keys(sc.posted).sort(function (a, b) { return sc.posted[b].time - sc.posted[a].time; });
    $('#schedPostedSum').textContent = 'Tin đã đăng (' + keys.length + ') – không đăng lại cho tới khi Đặt lại';
    $('#schedPosted').innerHTML = keys.length ? '<ul>' + keys.map(function (k) {
      const p = sc.posted[k];
      return '<li>' + esc(C.formatTime(p.time)) + ' – ' + esc(p.title || k) + ' <span class="muted">(' + (p.groups || 0) + ' nhóm)</span></li>';
    }).join('') + '</ul>' : '<div class="muted">Chưa có.</div>';
    $('#schedLog').innerHTML = sc.log.length ? '<ul>' + sc.log.slice().reverse().map(function (l) {
      return '<li><span class="muted">' + esc(C.formatTime(l.t)) + '</span> ' + esc(l.msg) + '</li>';
    }).join('') + '</ul>' : '<div class="muted">Chưa có.</div>';
  }

  function readSched() {
    const s = Object.assign({}, sc.sched);
    s.enabled = $('#schedEnabled').checked;
    s.windows = readWindows();
    s.perDay = Math.min(10, Math.max(1, parseInt($('#schedPerDay').value, 10) || 1));
    s.maxGroups = Math.min(50, Math.max(1, parseInt($('#schedMaxGroups').value, 10) || 15));
    s.delayMin = Math.max(30, parseInt($('#schedDelayMin').value, 10) || 60);
    s.delayMax = Math.max(s.delayMin, parseInt($('#schedDelayMax').value, 10) || 150);
    s.listIds = $$('[data-sched-list]').filter(function (x) { return x.checked; }).map(function (x) { return x.dataset.schedList; });
    return s;
  }

  async function saveSched() {
    const s = readSched();
    const bad = s.windows.find(function (w) { return w.on && !(w.from < w.to); });
    if (bad) { toast('Khung giờ ' + bad.from + '–' + bad.to + ' không hợp lệ (giờ bắt đầu phải nhỏ hơn giờ kết thúc)', true); return; }
    if (s.enabled && !s.listIds.length) { toast('Chọn ít nhất 1 danh sách nhóm để tự đăng', true); return; }
    if (s.enabled && !s.windows.some(function (w) { return w.on; })) { toast('Bật ít nhất 1 khung giờ', true); return; }
    try {
      await bg('BDS_SCHED_SAVE', { schedule: s });
      toast(s.enabled ? 'Đã lưu – tự đăng đang bật' : 'Đã lưu – tự đăng đang tắt');
    } catch (e) { toast('Không lưu được lịch: ' + e.message, true); }
  }

  async function loadSched() {
    const d = await chrome.storage.local.get(['bdsSchedule', 'bdsDayPlan', 'bdsSchedLog', 'bdsPosted', 'groupLists']);
    sc.sched = Object.assign({}, DEF_SCHED, d.bdsSchedule || {});
    sc.plan = d.bdsDayPlan || null;
    sc.log = d.bdsSchedLog || [];
    sc.posted = d.bdsPosted || {};
    sc.lists = d.groupLists || [];
    renderSchedForm();
    renderSchedStatus();
  }

  function initSched() {
    $('#schedAddWin').addEventListener('click', function () {
      sc.sched.windows = readWindows().concat([{ from: '09:00', to: '10:00', on: true }]);
      renderWindows();
    });
    $('#schedWindows').addEventListener('click', function (e) {
      const b = e.target.closest('[data-w-del]');
      if (!b) return;
      const w = readWindows();
      w.splice(Number(b.dataset.wDel), 1);
      sc.sched.windows = w;
      renderWindows();
    });
    $('#schedSave').addEventListener('click', saveSched);
    $('#schedReroll').addEventListener('click', async function () {
      try { await bg('BDS_SCHED_REROLL'); toast('Đã bốc lại giờ cho các lượt chưa chạy hôm nay'); } catch (e) { toast(e.message, true); }
    });
    $('#schedRunNow').addEventListener('click', async function () {
      if (!confirm('Chạy ngay 1 lượt: lấy tin mới nhất chưa đăng và đăng Tự động vào các danh sách nhóm đã LƯU trong lịch?')) return;
      const b = $('#schedRunNow');
      b.disabled = true;
      try {
        const r = await bg('BDS_RUN_NOW');
        toast(r.msg, !!r.skipped);
      } catch (e) { toast('Không chạy được: ' + e.message, true); } finally { b.disabled = false; }
    });
    $('#schedReset').addEventListener('click', async function () {
      const n = Object.keys(sc.posted).length;
      if (!confirm('Đặt lại ' + n + ' tin đã đăng?\nSau khi đặt lại, các tin này có thể được đăng lại từ đầu.')) return;
      try { await bg('BDS_RESET_POSTED'); toast('Đã đặt lại – bắt đầu lại từ đầu'); } catch (e) { toast(e.message, true); }
    });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area !== 'local') return;
      if (ch.bdsDayPlan) sc.plan = ch.bdsDayPlan.newValue || null;
      if (ch.bdsSchedLog) sc.log = ch.bdsSchedLog.newValue || [];
      if (ch.bdsPosted) { sc.posted = ch.bdsPosted.newValue || {}; render(); }
      if (ch.bdsSchedule) sc.sched = Object.assign({}, DEF_SCHED, ch.bdsSchedule.newValue || {});
      if (ch.groupLists) { sc.lists = ch.groupLists.newValue || []; renderSchedForm(); }
      if (ch.bdsDayPlan || ch.bdsSchedLog || ch.bdsPosted || ch.bdsSchedule) renderSchedStatus();
    });
    return loadSched();
  }

  // ------------------------------------------------------------ khởi động
  async function init() {
    const d = await chrome.storage.local.get([PROFILE_KEY, MADE_KEY]);
    st.profile = Object.assign({}, B.DEFAULT_PROFILE, d[PROFILE_KEY] || {});
    st.made = d[MADE_KEY] || {};
    fillSettings();
    await initSched();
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
    // tự tải khi mở mục Tin BĐS lần đầu
    let loaded = false;
    const tryLoad = function () { if (!loaded && $('#tab-bds').classList.contains('active')) { loaded = true; load(1); } };
    $$('#nav button').forEach(function (b) { b.addEventListener('click', function () { setTimeout(tryLoad, 0); }); });
    setTimeout(tryLoad, 300);
  }
  init().catch(function (e) { status('Lỗi khởi động mục Tin BĐS: ' + e.message, true); });
})();
