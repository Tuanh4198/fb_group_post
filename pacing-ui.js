/* Bảng điều khiển – mục "Tốc độ & an toàn" (lib/pacing.js): chọn chế độ, tuỳ chỉnh, tuỳ chọn thao tác như người,
 * số thao tác hôm nay. Thay ô "Chờ tối thiểu/tối đa" ở Chiến dịch và "Nghỉ giữa…" ở Tìm & tham gia bằng tóm tắt nhịp chạy. */
(function () {
  'use strict';
  const P = window.FBGPPacing;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };
  if (!P || !$('#tab-pacing')) return;

  const V = { pacing: P.normalize({}), log: P.logFor(null, Date.now()) };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ico(name) { return '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
  function save() { return chrome.storage.local.set({ pacing: V.pacing }); }
  function eff() { return P.effective(V.pacing, Date.now()); }
  function getPath(o, path) { return path.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
  function setPath(o, path, v) {
    const ks = path.split('.');
    let a = o;
    for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[ks[i]]; }
    a[ks[ks.length - 1]] = v;
  }

  // ------------------------------------------------------------ hiển thị
  function renderPresets() {
    $('#pcPresets').innerHTML = P.PRESET_ORDER.map(function (k) {
      const e = P.effective(Object.assign({}, V.pacing, { preset: k, rampUp: false }), Date.now());
      const p = k === 'custom' ? { label: 'Tuỳ chỉnh', icon: 'reset' } : P.PRESETS[k];
      return '<label class="radio"><input type="radio" name="pcPreset" value="' + k + '"' + (V.pacing.preset === k ? ' checked' : '') + '> <span>' +
        ico(p.icon || 'gauge') + '<b>' + esc(p.label) + '</b>' + (k === 'safe' ? ' <span class="pill">Mặc định</span>' : '') +
        '<span class="pc-desc">' + esc(P.describe(e)) + '</span>' +
        (p.warn ? '<span class="pc-warn">⚠ ' + esc(p.warn) + '</span>' : '') + '</span></label>';
    }).join('');
  }
  function renderCustom() {
    const c = V.pacing.custom;
    $$('#pcCustom [data-k]').forEach(function (el) {
      const v = getPath(c, el.dataset.k);
      if (el.type === 'checkbox') el.checked = !!v;
      else if (el.dataset.unit) el.value = Math.round(v / Number(el.dataset.unit) * 10) / 10;
      else el.value = v;
    });
    $('#pcCustom').classList.toggle('hidden', V.pacing.preset !== 'custom');
  }
  function renderOptions() {
    $('#pcTyping').checked = V.pacing.typing;
    $('#pcTypingMax').value = V.pacing.typingMaxChars;
    $('#pcSearchTyping').checked = V.pacing.searchTyping;
    $('#pcReadPause').checked = V.pacing.readPause;
    $('#pcShuffle').checked = V.pacing.shuffle;
    $('#pcRamp').checked = V.pacing.rampUp;
    if ($('#pcAutoClose')) $('#pcAutoClose').checked = V.pacing.autoCloseWindow;
    const e = eff();
    $('#pcRampInfo').textContent = V.pacing.rampUp
      ? (e.ramp.factor < 1 ? 'Ngày ' + (e.ramp.day + 1) + '/7 – giới hạn hôm nay bằng ' + Math.round(e.ramp.factor * 100) + '% mức của chế độ.' : 'Đã qua 7 ngày – dùng đủ giới hạn của chế độ.')
      : '';
  }
  function renderToday() {
    const e = eff();
    const log = P.logFor(V.log, Date.now());
    $('#pcToday').innerHTML = '<b>Hôm nay:</b> ' + P.TYPES.map(function (t) {
      return log.counts[t] + '/' + e.caps[t] + ' ' + P.TYPE_LABEL[t];
    }).map(esc).join(' · ');
    const w = $('#pcWarn');
    w.textContent = e.warn ? '⚠ ' + e.warn : '';
    w.classList.toggle('hidden', !e.warn);
    const m = V.pacing.migratedFrom;
    $('#pcMigrated').textContent = m && m.customized
      ? 'Đã chuyển khoảng chờ cũ của bạn (đăng bài ' + m.post.join('–') + ' giây, tham gia ' + m.join.join('–') + ' giây, tìm ' + m.search.join('–') + ' giây) vào “Tuỳ chỉnh”.'
      : '';
  }
  /** Tóm tắt nhịp chạy hiện ở Chiến dịch (thay ô chờ tối thiểu/tối đa) và ở Tìm & tham gia (thay ô nghỉ giữa…). */
  function renderSummaries() {
    const e = eff();
    const txt = 'Nhịp chạy: ' + e.label + ' – ' + P.describe(e) + '.';
    [['#cpDelayMin', 'pcSumCampaign'], ['#fsKwMin', 'pcSumFinder']].forEach(function (x) {
      const inp = $(x[0]);
      if (!inp) return;
      const grid = x[0] === '#cpDelayMin' ? inp.closest('.grid-2') : null;
      if (grid) grid.classList.add('hidden');
      else ['#fsKwMin', '#fsKwMax', '#fsJoinMin', '#fsJoinMax'].forEach(function (id) { const l = $(id) && $(id).closest('label'); if (l) l.classList.add('hidden'); });
      let box = document.getElementById(x[1]);
      if (!box) {
        box = document.createElement('div');
        box.id = x[1];
        box.className = 'hint pc-summary';
        (grid || inp.closest('.grid-2') || inp.parentNode).insertAdjacentElement('afterend', box);
      }
      box.innerHTML = ico('gauge') + ' ' + esc(txt) + ' <a href="#pacing" data-pc-open>Thay đổi</a>';
    });
  }
  function renderAll() { renderPresets(); renderCustom(); renderOptions(); renderToday(); renderSummaries(); }

  // ------------------------------------------------------------ sự kiện
  document.addEventListener('change', function (e) {
    const t = e.target;
    if (!t || !t.closest || !t.closest('#tab-pacing')) return;
    if (t.name === 'pcPreset') V.pacing.preset = t.value;
    else if (t.dataset && t.dataset.k) {
      let v = t.type === 'checkbox' ? t.checked : (t.type === 'time' ? t.value : Number(t.value) * Number(t.dataset.unit || 1));
      if (t.type === 'time' && !P.parseHM(v)) return;
      setPath(V.pacing.custom, t.dataset.k, v);
    } else if (t.id === 'pcTyping') V.pacing.typing = t.checked;
    else if (t.id === 'pcTypingMax') V.pacing.typingMaxChars = Number(t.value);
    else if (t.id === 'pcSearchTyping') V.pacing.searchTyping = t.checked;
    else if (t.id === 'pcReadPause') V.pacing.readPause = t.checked;
    else if (t.id === 'pcShuffle') V.pacing.shuffle = t.checked;
    else if (t.id === 'pcAutoClose') V.pacing.autoCloseWindow = t.checked;
    else if (t.id === 'pcRamp') { V.pacing.rampUp = t.checked; V.pacing.rampStart = t.checked ? Date.now() : null; }
    else return;
    V.pacing = P.normalize(V.pacing);
    renderAll();
    save();
  });
  document.addEventListener('click', function (e) {
    const a = e.target.closest && e.target.closest('[data-pc-open]');
    if (!a) return;
    e.preventDefault();
    const b = $('#nav button[data-tab=pacing]');
    if (b) b.click();
  });
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area && area !== 'local') return;
      if (ch.pacing && ch.pacing.newValue) { V.pacing = P.normalize(ch.pacing.newValue); renderAll(); }
      if (ch.pacingLog) { V.log = ch.pacingLog.newValue; renderToday(); }
    });
  }

  // ------------------------------------------------------------ cho dashboard.js
  window.FBGPPacingUI = {
    ready: false,
    /** Thời gian trung bình mỗi nhóm (giây) gồm cả nghỉ giải lao chia đều – để ước tính thời gian lượt đăng. */
    avgPostSec: function () {
      const e = eff();
      let s = (e.gaps.post[0] + e.gaps.post[1]) / 2 + 40;
      if (e.breaksOn) s += ((e.breakLen[0] + e.breakLen[1]) / 2) / ((e.breakEvery[0] + e.breakEvery[1]) / 2);
      return s - 40;
    },
    postWaitText: function () {
      const e = eff();
      return 'nhịp “' + e.label + '” (' + P.describe(e) + ')';
    },
    state: V
  };

  (async function init() {
    const r = await chrome.storage.local.get(['pacing', 'pacingLog', 'settings', 'finderSettings']);
    const m = P.migrate(r.pacing, r.settings, r.finderSettings);
    V.pacing = m.pacing;
    V.log = r.pacingLog || null;
    if (m.changed) await save();
    window.FBGPPacingUI.ready = true;
    renderAll();
  })().catch(function (e) { console.warn('[FBGP] pacing-ui', e); });
})();
