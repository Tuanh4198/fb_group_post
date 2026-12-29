/* Bảng điều khiển Tiện ích FB */
(function () {
  'use strict';
  /** Hẹn giờ lặp chỉ chạy khi trang đang hiện (ui-common.js); thiếu ui-common -> setInterval thường. */
  function every(fn, ms) { return window.FBGPUI && window.FBGPUI.every ? window.FBGPUI.every(fn, ms) : setInterval(fn, ms); }
  const C = window.FBGPCommon;
  const DB = window.FBGPDB;
  const AI = window.FBGPAI;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };

  const DEFAULT_SETTINGS = {
    delayMin: 60, delayMax: 150, mode: 'auto', shuffle: true, maxGroups: 20,
    lastTemplateId: '', selectedListIds: [], contentSource: 'spintax', aiTone: 'pro',
    aiChunk: 10, aiPoolFirst: true, aiExtra: '',
    postKind: 'template', onlyRemaining: true, cycleMode: 'day'
  };

  const S = {
    templates: [],
    groupLists: [],
    settings: Object.assign({}, DEFAULT_SETTINGS),
    history: [],
    runState: null,
    tplEdit: null,   // { id, images: [{id,name,type,dataUrl,size,isNew}] }
    glEditId: null,
    excluded: new Set(),
    aiKey: '',                 // API key OmniRoute (tuỳ chọn) – chỉ trong chrome.storage.local["aiRouteKey"]
    aiSettings: { baseUrl: '', model: '', timeoutSec: 90 }, // chrome.storage.local["aiSettings"] (không chứa key)
    aiCards: [],               // [{ text, busy }]
    aiBusy: false,
    postLog: {},               // groupPostLog: bài đã đăng theo nhóm (14 ngày)
    review: null,              // bài AI đã tạo cho lượt sắp chạy: { sig, groups, rows, usage }
    cycles: {},                // postCycles: nhóm đã đăng trong chu kỳ theo danh sách
    lastPost: {},              // groupLastPost: lần đăng cuối theo nhóm
    dailyPosts: {},            // bài theo ngày: { 'YYYY-MM-DD': { date, content, imageIds, variants, updatedAt } }
    dp: { date: '', images: [] } // bài theo ngày đang soạn
  };

  // ------------------------------------------------------------ tiện ích
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /** Biểu tượng SVG từ sprite trong dashboard.html (dùng trong innerHTML của nút). */
  function ico(name) {
    return '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }
  let toastTimer = null;
  function toast(msg, isErr) {
    const t = $('#toast');
    // hộp thoại mở nằm ở top layer, che mọi thứ ngoài nó -> đưa toast vào trong hộp thoại
    const host = $('dialog[open]') || document.body;
    if (t.parentNode !== host) host.appendChild(t);
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, isErr ? 6000 : 3000);
  }
  /** Nút đang chạy: vòng xoay + nhãn, khoá bấm lặp, hàng ở thanh đáy (ui-common.js); thiếu ui-common -> chạy thẳng. */
  function busy(btn, fn, o) {
    if (window.FBGPUI) return window.FBGPUI.withLoading(btn, fn, o);
    try { return Promise.resolve(fn()).catch(function (err) { toast(err.message, true); }); } catch (err) { toast(err.message, true); return Promise.resolve(); }
  }
  /** Việc ngắn có tiến trình ở thanh đáy (AI tạo bài…). */
  function dockTask(id, o) { if (window.FBGPUI) window.FBGPUI.task(id, o); }
  function dockEnd(id, msg, isErr) { if (window.FBGPUI) window.FBGPUI.endTask(id, msg, isErr); }
  function fmtSize(n) {
    if (!n) return '';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  function save(obj) { return chrome.storage.local.set(obj); }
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
  function stamp() {
    const d = new Date();
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }
  function badge(status) {
    return '<span class="badge st-' + esc(status) + '">' + esc(C.STATUS_LABELS[status] || status) + '</span>';
  }
  /** Mục "Tốc độ & an toàn" (pacing-ui.js) – null nếu chưa nạp. */
  function PUI() { return window.FBGPPacingUI && window.FBGPPacingUI.ready ? window.FBGPPacingUI : null; }
  function isRunActive() {
    return S.runState && (S.runState.status === 'running' || S.runState.status === 'paused');
  }

  // ------------------------------------------------------------ điều hướng
  function showTab(name) {
    $$('#nav button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === name); });
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.id === 'tab-' + name); });
    if (name === 'campaign') renderCampaignSetup();
    if (name === 'history') renderHistory();
    location.hash = name;
    document.dispatchEvent(new CustomEvent('fbgp:tab', { detail: name }));
  }
  $$('#nav button').forEach(function (b) { b.addEventListener('click', function () { showTab(b.dataset.tab); }); });
  document.addEventListener('fbgp:goto', function (e) { if (e.detail && $('#tab-' + e.detail)) showTab(e.detail); });

  // ============================================================ BÀI VIẾT MẪU
  function renderTemplateList() {
    const box = $('#tplList');
    if (!S.templates.length) {
      box.innerHTML = '<div class="empty">Chưa có bài mẫu nào.</div>';
      return;
    }
    box.innerHTML = S.templates.map(function (t) {
      const active = S.tplEdit && S.tplEdit.id === t.id ? ' active' : '';
      const first = String(t.content || '').split('\n')[0].slice(0, 80);
      return '<div class="item' + active + '" data-id="' + esc(t.id) + '">' +
        '<div class="item-title">' + esc(t.name || '(chưa đặt tên)') + '</div>' +
        '<div class="item-sub">' + esc(first) + '</div>' +
        '<div class="item-sub">🖼 ' + (t.imageIds || []).length + ' ảnh · ' +
        C.countSpintaxVariants(t.content).toLocaleString('vi-VN') + ' biến thể' +
        ((t.variants || []).length ? ' · <span class="badge-ai" title="Biến thể AI đã lưu">✨ ' + t.variants.length + ' AI</span>' : '') + '</div>' +
        '<div class="item-actions">' +
        '<button class="btn" data-act="edit">Sửa</button>' +
        '<button class="btn" data-act="dup">Nhân bản</button>' +
        '<button class="btn danger" data-act="del">Xóa</button>' +
        '</div></div>';
    }).join('');
  }

  $('#tplList').addEventListener('click', function (e) {
    const item = e.target.closest('.item');
    if (!item) return;
    const id = item.dataset.id;
    const act = e.target.dataset.act || 'edit';
    const b = e.target.closest('button');
    if (act === 'edit') openTemplate(id);
    else if (act === 'dup') busy(b, function () { return duplicateTemplate(id); }, 'Đang nhân bản…');
    else if (act === 'del') busy(b, function () { return deleteTemplate(id); }, 'Đang xoá…');
  });

  async function openTemplate(id) {
    const t = id ? S.templates.find(function (x) { return x.id === id; }) : null;
    let images = [];
    if (t && (t.imageIds || []).length) {
      try { images = await DB.getImages(t.imageIds); } catch (e) { toast('Không đọc được ảnh: ' + e.message, true); }
    }
    S.tplEdit = {
      id: t ? t.id : null,
      images: images.map(function (im) { return Object.assign({}, im, { isNew: false }); })
    };
    $('#tplEmpty').classList.add('hidden');
    $('#tplForm').classList.remove('hidden');
    $('#tplName').value = t ? t.name : '';
    $('#tplContent').value = t ? t.content : '';
    $('#tplPreview').classList.add('hidden');
    // biến thể cũ bị dồn thành 1 đoạn -> hiện lại có xuống dòng (lưu lại sẽ giữ bản đã sửa)
    S.aiCards = ((t && t.variants) || []).map(function (v) { return { text: AI.restoreLines(v, AI.spintaxBase(t.content)) }; });
    $('#aiPanel').classList.toggle('hidden', !S.aiCards.length);
    $('#aiGenStatus').textContent = '';
    renderAiCards();
    renderTplImages();
    updateTplStats();
    renderTemplateList();
    $('#tplName').focus();
  }

  function closeTemplateEditor() {
    S.tplEdit = null;
    $('#tplForm').classList.add('hidden');
    $('#tplEmpty').classList.remove('hidden');
    renderTemplateList();
  }

  function renderTplImages() {
    const box = $('#tplImages');
    const imgs = S.tplEdit ? S.tplEdit.images : [];
    box.innerHTML = imgs.map(function (im, i) {
      return '<div class="thumb" title="' + esc(im.name) + '"><img src="' + esc(im.dataUrl) + '" alt="">' +
        '<button type="button" data-i="' + i + '" title="Xoá ảnh">✕</button>' +
        (i > 0 ? '<button type="button" class="mv" data-mv="' + i + '" title="Đưa lên trước">◀</button>' : '') +
        '<span class="size">' + esc(fmtSize(im.size)) + '</span></div>';
    }).join('') || '<span class="muted small">Chưa có ảnh.</span>';
  }
  $('#tplImages').addEventListener('click', function (e) {
    if (!S.tplEdit) return;
    const mv = e.target.closest('button[data-mv]');
    if (mv) {
      const i = +mv.dataset.mv;
      const a = S.tplEdit.images;
      const t = a[i - 1]; a[i - 1] = a[i]; a[i] = t;
      renderTplImages();
      return;
    }
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    S.tplEdit.images.splice(+b.dataset.i, 1);
    renderTplImages();
  });

  function updateTplStats() {
    const v = $('#tplContent').value;
    $('#tplStats').textContent = '· ' + v.length.toLocaleString('vi-VN') + ' ký tự · ' +
      C.countSpintaxVariants(v).toLocaleString('vi-VN') + ' biến thể';
  }
  $('#tplContent').addEventListener('input', function () { updateTplStats(); refreshGuards(); });

  $('#tplPreviewBtn').addEventListener('click', function () {
    const p = $('#tplPreview');
    p.textContent = C.resolveSpintax($('#tplContent').value) || '(trống)';
    p.classList.remove('hidden');
  });

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(file);
    });
  }

  /** Thu nhỏ ảnh quá lớn (>2560px hoặc >4MB) về tối đa 2048px JPEG để upload nhanh hơn. */
  async function maybeDownscale(file, dataUrl) {
    if (file.type === 'image/gif') return { dataUrl: dataUrl, type: file.type, size: file.size };
    const img = await new Promise(function (resolve) {
      const im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = dataUrl;
    });
    if (!img) return { dataUrl: dataUrl, type: file.type, size: file.size };
    const maxDim = Math.max(img.naturalWidth, img.naturalHeight);
    if (maxDim <= 2560 && file.size <= 4 * 1024 * 1024) return { dataUrl: dataUrl, type: file.type, size: file.size };
    const scale = Math.min(1, 2048 / maxDim);
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * scale);
    cv.height = Math.round(img.naturalHeight * scale);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const out = cv.toDataURL('image/jpeg', 0.9);
    return { dataUrl: out, type: 'image/jpeg', size: Math.round(out.length * 0.75) };
  }

  /** Băm nhanh (FNV-1a) nội dung ảnh để loại ảnh dán trùng. */
  function hashStr(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16) + '-' + str.length;
  }
  function extFor(type) {
    const m = String(type || '').match(/^image\/([a-z0-9.+-]+)/i);
    return m ? m[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg') : 'png';
  }

  /** Thêm ảnh (File/Blob) vào bài mẫu đang sửa: thu nhỏ, loại trùng, hiện thumbnail ngay. Trả về số ảnh đã thêm. */
  async function addImageBlobs(list) {
    if (!S.tplEdit) return 0;
    let added = 0, dup = 0;
    for (const entry of list) {
      const f = entry.blob || entry;
      const fname = entry.name || f.name || ('anh-dan-' + stamp() + '-' + (S.tplEdit.images.length + 1) + '.' + extFor(f.type));
      if (!/^image\//.test(f.type || '')) { toast('Bỏ qua file không phải ảnh: ' + fname, true); continue; }
      try {
        const raw = await readFileAsDataUrl(f);
        const h = hashStr(raw);
        if (S.tplEdit.images.some(function (im) { return (im.hash || (im.hash = hashStr(im.dataUrl))) === h; })) { dup++; continue; }
        const r = await maybeDownscale(f, raw);
        let name = fname;
        if (r.type === 'image/jpeg' && !/\.jpe?g$/i.test(name)) name = name.replace(/\.[^.]+$/, '') + '.jpg';
        S.tplEdit.images.push({ id: C.uid('img_'), name: name, type: r.type, dataUrl: r.dataUrl, size: r.size, hash: h, isNew: true });
        added++;
        renderTplImages();
      } catch (err) {
        toast('Không đọc được ảnh ' + fname + ': ' + err.message, true);
      }
    }
    if (dup) toast('Bỏ qua ' + dup + ' ảnh trùng (đã có trong bài mẫu)');
    else if (added) toast('Đã thêm ' + added + ' ảnh');
    if (S.tplEdit.images.length > 10) toast('Lưu ý: Facebook thường cho tối đa ~10 ảnh/bài nhóm; nhiều ảnh sẽ tải lâu.', true);
    renderTplImages();
    return added;
  }

  $('#tplImageInput').addEventListener('change', function (e) {
    const __b = null;
    busy(__b, async function () {
    if (!S.tplEdit) return;
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await addImageBlobs(files);
    }, 'Đang thêm ảnh…');
  });

  // ------------------------------------------------ dán / kéo-thả ảnh
  const URL_FETCH_HINT = 'Trang web chặn tải ảnh từ địa chỉ này. Hãy chuột phải vào ảnh → chọn “Sao chép hình ảnh” (Copy image) ' +
    'thay vì “Sao chép địa chỉ hình ảnh” (Copy image address), rồi dán lại.';

  function dataUrlToBlob(dataUrl) {
    const m = String(dataUrl).match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
    if (!m) throw new Error('Dữ liệu ảnh không hợp lệ');
    const type = m[1] || 'application/octet-stream';
    let bytes;
    if (m[2]) {
      const bin = atob(m[3]);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
    }
    return new Blob([bytes], { type: type });
  }

  function imgSrcsFromHtml(html) {
    if (!html) return [];
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return Array.from(doc.querySelectorAll('img[src]')).map(function (i) { return i.getAttribute('src'); })
      .filter(function (src) { return /^(data:image\/|https?:\/\/)/i.test(src); });
  }

  async function blobFromSrc(src) {
    if (/^data:/i.test(src)) return dataUrlToBlob(src);
    let resp;
    try { resp = await fetch(src); } catch (e) { throw new Error(URL_FETCH_HINT); }
    if (!resp.ok) throw new Error(URL_FETCH_HINT + ' (HTTP ' + resp.status + ')');
    const b = await resp.blob();
    if (!/^image\//.test(b.type || '')) throw new Error('Địa chỉ này không phải là ảnh. ' + URL_FETCH_HINT);
    let name = '';
    try { name = decodeURIComponent(new URL(src).pathname.split('/').pop() || ''); } catch (e) { name = ''; }
    return { blob: b, name: /\.(png|jpe?g|gif|webp|bmp)$/i.test(name) ? name : '' };
  }

  async function addFromSrcs(srcs, adder) {
    const out = [];
    for (const src of srcs) {
      try { out.push(await blobFromSrc(src)); } catch (e) { toast(e.message, true); }
    }
    return out.length ? (adder || addImageBlobs)(out) : 0;
  }

  /** Phân tích DataTransfer (dán hoặc thả): { files: [File], srcs: [url], text } */
  function readTransfer(dt) {
    const files = [];
    if (dt.items && dt.items.length) {
      Array.from(dt.items).forEach(function (it) {
        if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) files.push(f); }
      });
    }
    if (!files.length && dt.files && dt.files.length) {
      Array.from(dt.files).forEach(function (f) { if (/^image\//.test(f.type)) files.push(f); });
    }
    const get = function (t) { try { return dt.getData(t) || ''; } catch (e) { return ''; } };
    let srcs = files.length ? [] : imgSrcsFromHtml(get('text/html'));
    if (!files.length && !srcs.length) {
      srcs = get('text/uri-list').split(/\r?\n/).filter(function (l) { return l && l[0] !== '#' && /^(https?:|data:image\/)/i.test(l.trim()); })
        .map(function (l) { return l.trim(); });
    }
    return { files: files, srcs: srcs, text: get('text/plain') };
  }

  function isTextField(el) {
    return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|number|password|email)$/i.test(el.type)) || el.isContentEditable);
  }

  /** Xử lý sự kiện paste. Trả về Promise số ảnh đã thêm (0 nếu bỏ qua). */
  function handlePaste(e) {
    if (!S.tplEdit || !$('#tab-templates').classList.contains('active')) return Promise.resolve(0);
    const dt = e.clipboardData;
    if (!dt) return Promise.resolve(0);
    const r = readTransfer(dt);
    const inText = isTextField(e.target);
    // trong ô chữ: chỉ chặn khi clipboard có ảnh thật (file) hoặc chỉ có <img> không kèm chữ
    const take = r.files.length || (r.srcs.length && (!inText || !r.text.trim()));
    if (!take) return Promise.resolve(0);
    e.preventDefault();
    return r.files.length ? addImageBlobs(r.files) : addFromSrcs(r.srcs);
  }
  document.addEventListener('paste', function (e) { handlePaste(e); });

  const zone = $('#tplPasteZone');
  zone.addEventListener('click', function () { zone.focus(); });
  function handleDrop(e) {
    if (!S.tplEdit) return Promise.resolve(0);
    const r = readTransfer(e.dataTransfer || {});
    if (!r.files.length && !r.srcs.length) return Promise.resolve(0);
    e.preventDefault();
    zone.classList.remove('over');
    return r.files.length ? addImageBlobs(r.files) : addFromSrcs(r.srcs);
  }
  $('#tplForm').addEventListener('dragover', function (e) {
    const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
    if (types.indexOf('Files') >= 0 || types.indexOf('text/uri-list') >= 0 || types.indexOf('text/html') >= 0) {
      e.preventDefault();
      zone.classList.add('over');
    }
  });
  $('#tplForm').addEventListener('dragleave', function (e) { if (e.target === zone) zone.classList.remove('over'); });
  $('#tplForm').addEventListener('drop', function (e) { handleDrop(e); });

  $('#tplPasteBtn').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    if (!S.tplEdit) return;
    if (!navigator.clipboard || !navigator.clipboard.read) { toast('Trình duyệt không hỗ trợ đọc clipboard – hãy bấm vào ô dán rồi Ctrl+V', true); return; }
    let items;
    try { items = await navigator.clipboard.read(); } catch (err) {
      toast('Không đọc được clipboard (' + err.message + '). Hãy bấm vào ô dán rồi nhấn Ctrl+V.', true);
      return;
    }
    const blobs = [];
    let srcs = [];
    for (const it of items) {
      const imgType = it.types.find(function (t) { return /^image\//.test(t); });
      if (imgType) { blobs.push(await it.getType(imgType)); continue; }
      if (it.types.indexOf('text/html') >= 0) {
        const html = await (await it.getType('text/html')).text();
        srcs = srcs.concat(imgSrcsFromHtml(html));
      }
    }
    if (blobs.length) await addImageBlobs(blobs);
    else if (srcs.length) await addFromSrcs(srcs);
    else toast('Clipboard không có ảnh. Hãy chuột phải vào ảnh → “Sao chép hình ảnh” rồi thử lại.', true);
    }, 'Đang dán ảnh…');
  });

  $('#tplNew').addEventListener('click', function () { openTemplate(null); });
  $('#tplCancel').addEventListener('click', closeTemplateEditor);

  $('#tplForm').addEventListener('submit', function (e) {
    const __b = $('#tplForm [type=submit]');
    busy(__b, async function () {
    e.preventDefault();
    if (!S.tplEdit) return;
    const name = $('#tplName').value.trim();
    const content = $('#tplContent').value.replace(/\s+$/, '');
    if (!name) { toast('Vui lòng nhập tên bài mẫu', true); return; }
    if (!content.trim() && !S.tplEdit.images.length) { toast('Nội dung đang trống', true); return; }
    try {
      const newImgs = S.tplEdit.images.filter(function (i) { return i.isNew; }).map(function (i) {
        return { id: i.id, name: i.name, type: i.type, dataUrl: i.dataUrl, size: i.size, hash: i.hash, createdAt: Date.now() };
      });
      if (newImgs.length) await DB.putImages(newImgs);
      const imageIds = S.tplEdit.images.map(function (i) { return i.id; });
      const now = Date.now();
      let tpl;
      if (S.tplEdit.id) {
        tpl = S.templates.find(function (x) { return x.id === S.tplEdit.id; });
        const removed = (tpl.imageIds || []).filter(function (id) { return imageIds.indexOf(id) < 0; });
        if (removed.length && !(isRunActive() && S.runState.config.templateId === tpl.id)) await DB.deleteImages(removed);
        Object.assign(tpl, { name: name, content: content, imageIds: imageIds, variants: cardTexts(), updatedAt: now });
      } else {
        tpl = { id: C.uid('tpl_'), name: name, content: content, imageIds: imageIds, variants: cardTexts(), createdAt: now, updatedAt: now };
        S.templates.unshift(tpl);
      }
      await save({ templates: S.templates });
      S.tplEdit.id = tpl.id;
      S.tplEdit.images.forEach(function (i) { i.isNew = false; });
      renderTemplateList();
      toast('Đã lưu bài mẫu “' + name + '”');
    } catch (err) {
      toast('Lỗi khi lưu: ' + err.message, true);
    }
    }, 'Đang lưu…');
  });

  async function duplicateTemplate(id) {
    const t = S.templates.find(function (x) { return x.id === id; });
    if (!t) return;
    try {
      const imgs = await DB.getImages(t.imageIds || []);
      const copies = imgs.map(function (im) { return Object.assign({}, im, { id: C.uid('img_'), createdAt: Date.now() }); });
      if (copies.length) await DB.putImages(copies);
      const now = Date.now();
      const nt = {
        id: C.uid('tpl_'), name: t.name + ' (bản sao)', content: t.content, variants: (t.variants || []).slice(),
        imageIds: copies.map(function (c) { return c.id; }), createdAt: now, updatedAt: now
      };
      S.templates.splice(S.templates.indexOf(t) + 1, 0, nt);
      await save({ templates: S.templates });
      renderTemplateList();
      toast('Đã nhân bản bài mẫu');
    } catch (err) { toast('Lỗi nhân bản: ' + err.message, true); }
  }

  async function deleteTemplate(id) {
    const t = S.templates.find(function (x) { return x.id === id; });
    if (!t) return;
    if (isRunActive() && S.runState.config.templateId === id) {
      toast('Bài mẫu đang được dùng trong chiến dịch đang chạy – hãy dừng trước', true);
      return;
    }
    if (!confirm('Xóa bài mẫu “' + t.name + '”?')) return;
    try {
      await DB.deleteImages(t.imageIds || []);
      S.templates = S.templates.filter(function (x) { return x.id !== id; });
      await save({ templates: S.templates });
      if (S.tplEdit && S.tplEdit.id === id) closeTemplateEditor(); else renderTemplateList();
      toast('Đã xóa bài mẫu');
    } catch (err) { toast('Lỗi xoá: ' + err.message, true); }
  }

  // ============================================================ AI BIẾN THỂ (trong trình sửa bài mẫu)
  function cardTexts() {
    return S.aiCards.map(function (c) { return String(c.text || '').trim(); }).filter(Boolean);
  }
  function baseFacts() {
    return AI.extractFacts(AI.spintaxBase($('#tplContent').value));
  }
  function guardHtml(g) {
    return g.ok ? '<div class="guard-ok">✔ Đủ thông tin quan trọng (SĐT, email, link, số tiền…)</div>'
      : '<div class="guard-bad">⚠ Thiếu thông tin so với bài gốc: ' + g.missing.map(esc).join(', ') + '</div>';
  }
  function renderAiCards() {
    const box = $('#aiVariants');
    const facts = baseFacts();
    box.innerHTML = S.aiCards.map(function (c, i) {
      const g = AI.verifyFacts(facts, c.text);
      return '<div class="ai-card' + (g.ok ? '' : ' bad') + '" data-i="' + i + '">' +
        '<div class="ai-card-head"><span>Biến thể #' + (i + 1) + ' <span class="muted small">· ' + String(c.text || '').length + ' ký tự</span></span>' +
        '<span class="row gap"><button type="button" class="btn small" data-ai="regen"' + (c.busy ? ' disabled' : '') + '>' + (c.busy ? '<span class="spin" aria-hidden="true"></span>Đang tạo…' : ico('refresh') + 'Tạo lại') + '</button>' +
        '<button type="button" class="btn small danger" data-ai="del">' + ico('trash') + 'Xoá</button></span></div>' +
        '<textarea rows="7" data-ai="text">' + esc(c.text) + '</textarea>' +
        '<div class="guard">' + guardHtml(g) + '</div></div>';
    }).join('');
    updateAiSavedInfo();
  }
  function refreshGuards() {
    if (!S.aiCards.length) return;
    const facts = baseFacts();
    $$('#aiVariants .ai-card').forEach(function (el) {
      const c = S.aiCards[+el.dataset.i];
      if (!c) return;
      const g = AI.verifyFacts(facts, c.text);
      el.classList.toggle('bad', !g.ok);
      $('.guard', el).innerHTML = guardHtml(g);
    });
  }
  function updateAiSavedInfo() {
    const t = S.tplEdit && S.tplEdit.id ? S.templates.find(function (x) { return x.id === S.tplEdit.id; }) : null;
    const n = t ? (t.variants || []).length : 0;
    $('#aiSavedInfo').textContent = n ? 'Đã lưu ' + n + ' biến thể AI' : '';
  }
  /** Cấu hình gọi OmniRoute (địa chỉ, key, model, thời gian chờ) + tuỳ chọn riêng. */
  function aiCfg(extra) {
    return Object.assign({ baseUrl: S.aiSettings.baseUrl || AI.DEFAULT_BASE, apiKey: S.aiKey, model: S.aiSettings.model || AI.DEFAULT_MODEL,
      timeoutSec: S.aiSettings.timeoutSec || AI.DEFAULT_TIMEOUT_SEC }, extra || {});
  }
  function aiOk() { return AI.configured(S.aiSettings); }
  function aiReady() {
    if (!aiOk()) { toast(AI.MESSAGES.no_config, true); return false; }
    if (!$('#tplContent').value.trim()) { toast('Hãy nhập nội dung bài gốc trước', true); return false; }
    return true;
  }
  function aiOpts(extra) {
    return aiCfg(Object.assign({
      text: $('#tplContent').value,
      tone: $('#aiTone').value, extra: $('#aiExtra').value,
      onRetry: function (ms) { $('#aiGenStatus').textContent = '⏳ OmniRoute báo quá tải, thử lại sau ' + Math.ceil(ms / 1000) + ' giây…'; }
    }, extra || {}));
  }

  $('#aiOpenBtn').addEventListener('click', function () {
    $('#aiPanel').classList.toggle('hidden');
    if (!aiOk()) $('#aiGenStatus').innerHTML = '<span class="err">Chưa cấu hình OmniRoute – vào mục Cài đặt AI để nhập địa chỉ và chọn model.</span>';
  });

  $('#aiGenBtn').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    if (S.aiBusy || !aiReady()) return;
    const n = Math.max(3, Math.min(10, parseInt($('#aiCount').value, 10) || 5));
    $('#aiCount').value = n;
    S.aiBusy = true;
    $('#aiGenBtn').disabled = true;
    $('#aiGenStatus').textContent = '⏳ Đang tạo ' + n + ' biến thể bằng ' + (S.aiSettings.model || AI.DEFAULT_MODEL) + '…';
    dockTask('ai-var', { label: 'Đang tạo ' + n + ' biến thể', detail: S.aiSettings.model || AI.DEFAULT_MODEL });
    try {
      const list = await AI.generateVariants(aiOpts({ count: n }));
      list.forEach(function (v) { S.aiCards.push({ text: v }); });
      renderAiCards();
      const facts = baseFacts();
      const bad = list.filter(function (v) { return !AI.verifyFacts(facts, v).ok; }).length;
      dockEnd('ai-var', 'Đã tạo ' + list.length + ' biến thể');
      $('#aiGenStatus').textContent = '✅ Đã tạo ' + list.length + ' biến thể' + (bad ? ' – ' + bad + ' biến thể thiếu thông tin (đánh dấu đỏ)' : '') + '. Sửa nếu cần rồi bấm “Lưu các biến thể”.';
    } catch (err) {
      $('#aiGenStatus').innerHTML = '<span class="err">❌ ' + esc(err.message) + '</span>';
      dockEnd('ai-var', 'Lỗi tạo biến thể: ' + err.message, true);
    } finally {
      S.aiBusy = false;
      $('#aiGenBtn').disabled = false;
    }
    }, { label: 'Đang tạo biến thể…', dock: false });
  });

  $('#aiVariants').addEventListener('input', function (e) {
    if (e.target.dataset.ai !== 'text') return;
    const card = e.target.closest('.ai-card');
    const c = S.aiCards[+card.dataset.i];
    if (!c) return;
    c.text = e.target.value;
    const g = AI.verifyFacts(baseFacts(), c.text);
    card.classList.toggle('bad', !g.ok);
    $('.guard', card).innerHTML = guardHtml(g);
  });

  $('#aiVariants').addEventListener('click', async function (e) {
    const b = e.target.closest('button[data-ai]');
    if (!b) return;
    const i = +b.closest('.ai-card').dataset.i;
    const c = S.aiCards[i];
    if (!c) return;
    if (b.dataset.ai === 'del') {
      S.aiCards.splice(i, 1);
      renderAiCards();
    } else if (b.dataset.ai === 'regen') {
      if (c.busy || !aiReady()) return;
      c.busy = true;
      renderAiCards();
      try {
        const list = await AI.generateVariants(aiOpts({ count: 1 }));
        c.text = list[0];
      } catch (err) {
        toast(err.message, true);
      } finally {
        c.busy = false;
        renderAiCards();
      }
    }
  });

  $('#aiClearBtn').addEventListener('click', function () {
    if (S.aiCards.length && !confirm('Xoá tất cả ' + S.aiCards.length + ' biến thể đang hiển thị?')) return;
    S.aiCards = [];
    renderAiCards();
  });

  $('#aiSaveBtn').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    if (!S.tplEdit || !S.tplEdit.id) { toast('Hãy bấm “Lưu bài mẫu” trước (bài mẫu mới chưa được lưu)', true); return; }
    const tpl = S.templates.find(function (x) { return x.id === S.tplEdit.id; });
    if (!tpl) return;
    const facts = baseFacts();
    const texts = cardTexts();
    const bad = texts.filter(function (v) { return !AI.verifyFacts(facts, v).ok; }).length;
    if (bad && !confirm(bad + ' biến thể đang thiếu thông tin so với bài gốc (đánh dấu đỏ). Vẫn lưu?')) return;
    tpl.variants = texts;
    tpl.updatedAt = Date.now();
    await save({ templates: S.templates });
    renderTemplateList();
    updateAiSavedInfo();
    toast('Đã lưu ' + texts.length + ' biến thể cho “' + tpl.name + '”');
    }, 'Đang lưu…');
  });

  // ============================================================ DANH SÁCH NHÓM
  // Danh sách hiển thị dạng bảng (mỗi dòng: link, ghi chú sửa trực tiếp, nhãn, nút xoá).
  // Ô #glRaw là ô "Dán nhiều nhóm" để THÊM nhóm: tự chuẩn hoá, tự bỏ trùng (trong nội dung dán
  // và với nhóm đã có trong danh sách). Nhóm có trong danh sách khác vẫn thêm, kèm nhãn "Có trong: …".
  // Xoá luôn do người dùng bấm (từng dòng / chọn nhiều) và luôn hỏi xác nhận.
  S.glDraft = { groups: [] };  // bản làm việc của danh sách đang mở
  S.glSel = new Set();         // chỉ số dòng đang chọn
  S.glNewKeys = new Set();     // khoá nhóm vừa thêm (để làm nổi bật)
  S.glUndo = null;             // { type:'add'|'del', listId, keys|removed }

  function glEnsureUi() {
    const form = $('#glForm');
    const raw = $('#glRaw');
    const rawAnchor = (raw.closest('label') && form.contains(raw.closest('label'))) ? raw.closest('label') : raw;
    if (!$('#glTable')) {
      const t = document.createElement('div');
      t.id = 'glTable';
      rawAnchor.parentNode.insertBefore(t, rawAnchor);
    }
    $('#glTable').classList.add('gl-manager');
    const parse = $('#glParse');
    let after = parse || rawAnchor;
    if (!$('#glAddBtn')) {
      const row = document.createElement('div');
      row.className = 'row gap gl-add-row';
      row.innerHTML = '<button type="button" id="glAddBtn" class="btn primary gl-add-btn"><svg class="i" aria-hidden="true"><use href="#i-plus"/></svg>Thêm nhóm</button>' +
        '<span class="muted small gl-add-hint">Ctrl+Enter để thêm nhanh · trùng lặp sẽ tự bỏ qua</span>';
      after.parentNode.insertBefore(row, after.nextSibling);
      after = row;
    } else {
      after = $('#glAddBtn').closest('.gl-add-row') || $('#glAddBtn');
    }
    if (!$('#glResult')) {
      const r = document.createElement('div');
      r.id = 'glResult';
      r.className = 'gl-toast';
      r.hidden = true;
      after.parentNode.insertBefore(r, after.nextSibling);
    }
    if (!raw.getAttribute('data-gl-ph')) {
      raw.setAttribute('data-gl-ph', '1');
      if (!raw.placeholder) raw.placeholder = 'Dán nhiều link/ID nhóm, mỗi dòng 1 nhóm (ghi chú sau dấu |)';
    }
  }

  function glOtherIndex() { return C.groupListIndex(S.groupLists, S.glEditId); }

  function glCrossCount(l) {
    const idx = C.groupListIndex(S.groupLists, l.id);
    const seen = Object.create(null);
    let n = 0;
    (l.groups || []).forEach(function (g) {
      const k = C.groupKey(g);
      if (k && !seen[k] && idx[k]) n++;
      seen[k] = true;
    });
    return n;
  }

  function renderGroupLists() {
    const box = $('#glList');
    if (!S.groupLists.length) {
      box.innerHTML = '<div class="empty">Chưa có danh sách nào.</div>';
      return;
    }
    box.innerHTML = S.groupLists.map(function (l) {
      const active = S.glEditId === l.id ? ' active' : '';
      const cross = glCrossCount(l);
      return '<div class="item' + active + '" data-id="' + esc(l.id) + '">' +
        '<div class="item-title">' + esc(l.name) + '</div>' +
        '<div class="item-sub">👥 ' + (l.groups || []).length + ' nhóm' +
        (cross ? ' <span class="gl-badge gl-badge--cross" title="Số nhóm cũng có trong danh sách khác">' + cross + ' trùng DS khác</span>' : '') +
        '</div>' +
        '<div class="item-actions">' +
        '<button class="btn" data-act="edit">Sửa</button>' +
        '<button class="btn" data-act="dup">Nhân bản</button>' +
        '<button class="btn danger" data-act="del">Xóa</button>' +
        '</div></div>';
    }).join('');
  }

  $('#glList').addEventListener('click', function (e) {
    const __b = e.target.closest('button');
    busy(__b, async function () {
    const item = e.target.closest('.item');
    if (!item) return;
    const id = item.dataset.id;
    const act = e.target.dataset.act || 'edit';
    const l = S.groupLists.find(function (x) { return x.id === id; });
    if (!l) return;
    if (act === 'edit') openGroupList(id);
    else if (act === 'dup') {
      const groups = (l.groups || []).map(function (g) { return Object.assign({}, g); });
      const nl = { id: C.uid('gl_'), name: l.name + ' (bản sao)', raw: C.groupsToRaw(groups), groups: groups, createdAt: Date.now(), updatedAt: Date.now() };
      S.groupLists.splice(S.groupLists.indexOf(l) + 1, 0, nl);
      await save({ groupLists: S.groupLists });
      renderGroupLists();
      if (S.glEditId) renderGlTable();
    } else if (act === 'del') {
      if (!confirm('Xóa danh sách “' + l.name + '”?')) return;
      S.groupLists = S.groupLists.filter(function (x) { return x.id !== id; });
      S.settings.selectedListIds = S.settings.selectedListIds.filter(function (x) { return x !== id; });
      await save({ groupLists: S.groupLists, settings: S.settings });
      if (S.glEditId === id) closeGroupList(); else { renderGroupLists(); if (S.glEditId) renderGlTable(); }
    }
    }, 'Đang lưu…');
  });

  function openGroupList(id) {
    glEnsureUi();
    const l = id ? S.groupLists.find(function (x) { return x.id === id; }) : null;
    S.glEditId = l ? l.id : null;
    S.glDraft = { groups: l ? (l.groups || []).map(function (g) { return Object.assign({}, g); }) : [] };
    S.glSel = new Set();
    S.glNewKeys = new Set();
    glHideResult();
    $('#glEmpty').classList.add('hidden');
    $('#glForm').classList.remove('hidden');
    $('#glName').value = l ? l.name : '';
    $('#glRaw').value = '';
    renderGlParse();
    renderGlTable();
    renderGroupLists();
    $('#glName').focus();
  }
  function closeGroupList() {
    S.glEditId = null;
    S.glDraft = { groups: [] };
    S.glSel = new Set();
    glHideResult();
    $('#glForm').classList.add('hidden');
    $('#glEmpty').classList.remove('hidden');
    renderGroupLists();
  }

  /** Lưu ngay bản làm việc nếu danh sách đã tồn tại (danh sách mới: chờ bấm Lưu). */
  async function glPersist() {
    if (!S.glEditId) return false;
    const l = S.groupLists.find(function (x) { return x.id === S.glEditId; });
    if (!l) return false;
    l.groups = S.glDraft.groups.map(function (g) { return Object.assign({}, g); });
    l.raw = C.groupsToRaw(l.groups);
    l.updatedAt = Date.now();
    await save({ groupLists: S.groupLists });
    return true;
  }

  function glShortUrl(url) {
    return String(url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  }

  function glLastHtml(k) {
    const lp = S.lastPost[k];
    if (!lp) return '<span class="gl-last muted">Chưa đăng</span>';
    const d = new Date(lp.time);
    const isToday = C.localDate(lp.time) === C.localDate();
    const when = isToday ? 'Hôm nay ' + C.formatTime(lp.time).slice(0, 5) : C.formatDateVi(C.localDate(lp.time));
    void d;
    return '<span class="gl-last gl-last--' + esc(lp.status) + '" title="' + esc(C.formatTime(lp.time)) + '">' +
      '<span class="gl-last-when">' + esc(when) + '</span><span class="gl-last-sep"> · </span><span class="gl-last-st">' + esc(C.STATUS_LABELS[lp.status] || lp.status) + '</span></span>';
  }

  function renderGlTable() {
    const box = $('#glTable');
    if (!box) return;
    const groups = S.glDraft.groups;
    const cross = glOtherIndex();
    const firstIdx = Object.create(null);
    groups.forEach(function (g, i) { const k = C.groupKey(g); if (!(k in firstIdx)) firstIdx[k] = i; });
    const dupCount = C.duplicateRowIndexes(groups, S.groupLists, S.glEditId).length;
    S.glSel.forEach(function (i) { if (i >= groups.length) S.glSel.delete(i); });
    const nSel = S.glSel.size;
    const allChecked = groups.length && nSel === groups.length;
    const unsaved = !S.glEditId && groups.length;
    const someChecked = nSel > 0 && !allChecked;
    let html = '<div class="toolbar gl-toolbar">' +
      '<label class="check gl-check-all"><input type="checkbox" class="gl-check-all-input" data-gl-act="check-all"' + (allChecked ? ' checked' : '') +
      (someChecked ? ' data-indeterminate="1"' : '') + (groups.length ? '' : ' disabled') + '><span>Chọn tất cả</span></label>' +
      '<span class="toolbar-sep" aria-hidden="true"></span>' +
      '<span class="gl-count">' + (nSel ? '<span class="gl-selected-count">Đã chọn ' + nSel + '</span> / ' : '') + groups.length + ' nhóm</span>' +
      (unsaved ? '<span class="badge st-pending_approval gl-unsaved">Chưa lưu</span>' : '') +
      '<span class="toolbar-spacer"></span>' +
      '<button type="button" class="btn small gl-select-dups" data-gl-act="select-dups"' + (dupCount ? '' : ' disabled') +
      ' title="Chỉ CHỌN các nhóm trùng để bạn kiểm tra, không tự xoá">Xóa các nhóm trùng giữa các danh sách' + (dupCount ? ' (' + dupCount + ')' : '') + '</button>' +
      '<button type="button" class="btn small danger gl-del-selected" data-gl-act="del-selected"' + (nSel ? '' : ' disabled') + '><svg class="i" aria-hidden="true"><use href="#i-trash"/></svg>Xóa đã chọn' + (nSel ? ' (' + nSel + ')' : '') + '</button>' +
      '</div>';
    if (!groups.length) {
      html += '<div class="gl-empty">Chưa có nhóm nào – dán link hoặc ID nhóm vào ô “Dán nhiều nhóm” bên dưới rồi bấm “Thêm nhóm”.</div>';
    } else {
      html += '<div class="table-wrap gl-table-wrap"><table class="table gl-table"><thead><tr>' +
        '<th class="gl-col-check"></th><th class="gl-col-idx">#</th><th class="gl-col-link">Nhóm</th>' +
        '<th class="gl-col-note">Ghi chú</th><th class="gl-col-badges">Nhãn</th><th class="gl-col-last">Lần đăng cuối</th><th class="gl-col-act"></th></tr></thead><tbody>' +
        groups.map(function (g, i) {
          const k = C.groupKey(g);
          const others = cross[k] || [];
          const selfDup = firstIdx[k] !== i;
          const cls = ['gl-row'];
          if (others.length || selfDup) cls.push('gl-row--dup');
          if (S.glSel.has(i)) cls.push('gl-row--selected');
          if (S.glNewKeys.has(k)) cls.push('gl-row--new');
          let badges = others.slice(0, 3).map(function (o) {
            return '<span class="gl-badge gl-badge--cross" title="Nhóm này cũng có trong danh sách “' + esc(o.name) + '”">Có trong: ' + esc(o.name) + '</span>';
          }).join('');
          if (others.length > 3) badges += '<span class="gl-badge gl-badge--more" title="' + esc(others.slice(3).map(function (o) { return o.name; }).join(', ')) + '">+' + (others.length - 3) + '</span>';
          if (selfDup) badges += '<span class="gl-badge gl-badge--self">Trùng trong danh sách này</span>';
          if (S.glNewKeys.has(k)) badges += '<span class="gl-badge gl-badge--new">Mới</span>';
          if (g.quality && g.quality.score != null) {
            badges += '<span class="gl-badge gl-badge--q gl-badge--q-' + esc(g.quality.label || 'medium') + '" title="Điểm đánh giá nhóm, ngày ' +
              esc(C.formatDateVi(C.localDate(g.quality.reviewedAt))) + '">Điểm ' + esc(g.quality.score) + '</span>';
          }
          return '<tr class="' + cls.join(' ') + '" data-idx="' + i + '" data-key="' + esc(k) + '">' +
            '<td class="gl-col-check"><input type="checkbox" class="gl-row-check" data-idx="' + i + '"' + (S.glSel.has(i) ? ' checked' : '') + ' aria-label="Chọn nhóm ' + esc(g.id) + '"></td>' +
            '<td class="gl-idx">' + (i + 1) + '</td>' +
            '<td class="gl-col-link"><a class="gl-link" href="' + esc(g.url) + '" target="_blank" rel="noopener" title="' + esc(glShortUrl(g.url)) + '">' + esc(g.id) + '</a></td>' +
            '<td class="gl-col-note"><input type="text" class="gl-note-input" data-idx="' + i + '" value="' + esc(g.note || '') + '" maxlength="200" placeholder="Ghi chú…" aria-label="Ghi chú cho nhóm ' + esc(g.id) + '"></td>' +
            '<td class="gl-badges">' + badges + '</td>' +
            '<td class="gl-col-last">' + glLastHtml(k) + '</td>' +
            '<td class="gl-col-act"><button type="button" class="gl-del-btn" data-idx="' + i + '" title="Xóa nhóm này khỏi danh sách" aria-label="Xóa nhóm ' + esc(g.id) + '"><svg class="i" aria-hidden="true"><use href="#i-trash"/></svg></button></td>' +
            '</tr>';
        }).join('') + '</tbody></table></div>';
    }
    box.innerHTML = html;
    const ca = $('.gl-check-all-input', box);
    if (ca) ca.indeterminate = ca.hasAttribute('data-indeterminate');
  }

  function glHideResult() {
    const r = $('#glResult');
    if (r) { r.hidden = true; r.innerHTML = ''; r.className = 'gl-toast'; }
    S.glUndo = null;
  }

  function glSkipItems(list, reason) {
    return list.map(function (x) {
      return '<li class="gl-skip-item"><span class="gl-skip-line">' + esc(x.line.slice(0, 160)) + '</span> ' +
        '<span class="gl-skip-reason">— ' + esc(reason(x)) + '</span></li>';
    }).join('');
  }

  /** Thông báo kết quả (thêm/xoá) có danh sách chi tiết mở rộng được + nút Hoàn tác. */
  function glShowResult(kind, msg, detailsHtml, undo, warn) {
    const r = $('#glResult');
    if (!r) return;
    S.glUndo = undo || null;
    r.className = 'gl-toast gl-toast--' + kind + (warn ? ' gl-toast--warn' : '');
    r.setAttribute('role', 'status');
    r.innerHTML = '<div class="gl-toast__msg">' + msg + '</div>' + (detailsHtml || '') +
      '<div class="gl-toast__actions">' +
      (undo ? '<button type="button" class="btn small gl-undo-btn" data-gl-act="undo">' + ico('undo') + 'Hoàn tác</button>' : '') +
      '<button type="button" class="btn small ghost gl-toast-close" data-gl-act="dismiss" aria-label="Đóng thông báo">' + ico('close') + '</button></div>';
    r.hidden = false;
  }

  /** Thêm nhóm từ ô "Dán nhiều nhóm". Trả về kế hoạch đã áp dụng (hoặc null nếu ô trống). */
  async function glAddFromInput(opts) {
    opts = opts || {};
    const raw = $('#glRaw');
    const text = raw.value;
    const meaningful = text.split(/\r?\n/).some(function (l) { l = l.trim(); return l && l.charAt(0) !== '#'; });
    if (!meaningful) { if (!opts.silentEmpty) toast('Hãy dán link hoặc ID nhóm vào ô “Dán nhiều nhóm”', true); return null; }
    const plan = C.planGroupAdd(text, S.glDraft.groups, S.groupLists, S.glEditId);
    const added = plan.added.map(function (a) { return { id: a.id, url: a.url, note: a.note }; });
    S.glDraft.groups = S.glDraft.groups.concat(added);
    S.glNewKeys = new Set(added.map(function (g) { return g.id.toLowerCase(); }));
    S.glSel = new Set();
    // giữ lại các dòng không hợp lệ để người dùng sửa
    raw.value = plan.invalid.map(function (x) { return x.line; }).join('\n');
    renderGlParse();
    await glPersist();
    renderGlTable();
    renderGroupLists();

    const skipped = plan.skippedInput.length + plan.skippedExisting.length;
    let msg = 'Đã thêm <b>' + added.length + '</b> nhóm, bỏ qua <b>' + skipped + '</b> nhóm trùng (đã có sẵn)';
    if (plan.crossCount) msg += ' · <span class="gl-toast__cross">' + plan.crossCount + ' nhóm cũng có trong danh sách khác (vẫn thêm, xem nhãn “Có trong”)</span>';
    if (plan.invalid.length) msg += ' · <span class="err">' + plan.invalid.length + ' dòng không hợp lệ (giữ lại trong ô để sửa)</span>';
    let details = '';
    if (skipped) {
      details += '<details class="gl-toast__details gl-toast__details--skipped"><summary>Xem ' + skipped + ' dòng bị bỏ qua</summary><ul class="gl-skip-list">' +
        glSkipItems(plan.skippedExisting, function (x) { return 'đã có trong danh sách' + (x.existingNote ? ' (' + x.existingNote + ')' : ''); }) +
        glSkipItems(plan.skippedInput, function () { return 'trùng trong nội dung vừa dán'; }) +
        '</ul></details>';
    }
    if (plan.invalid.length) {
      details += '<details class="gl-toast__details gl-toast__details--invalid"><summary>Xem ' + plan.invalid.length + ' dòng không hợp lệ</summary><ul class="gl-skip-list">' +
        glSkipItems(plan.invalid, function (x) { return 'dòng ' + x.lineNo + ': không phải link/ID nhóm'; }) + '</ul></details>';
    }
    const undo = added.length ? { type: 'add', listId: S.glEditId, keys: added.map(function (g) { return g.id.toLowerCase(); }) } : null;
    glShowResult('add', msg, details, undo, !!(skipped || plan.invalid.length));
    toast('Đã thêm ' + added.length + ' nhóm, bỏ qua ' + skipped + ' nhóm trùng (đã có sẵn)');
    return plan;
  }

  async function glUndo() {
    const u = S.glUndo;
    if (!u || u.listId !== S.glEditId) { glHideResult(); return; }
    if (u.type === 'add') {
      const ks = new Set(u.keys);
      const before = S.glDraft.groups.length;
      S.glDraft.groups = S.glDraft.groups.filter(function (g) { return !ks.has(C.groupKey(g)); });
      S.glNewKeys = new Set();
      toast('Đã hoàn tác: bỏ ' + (before - S.glDraft.groups.length) + ' nhóm vừa thêm');
    } else if (u.type === 'del') {
      const have = new Set(S.glDraft.groups.map(C.groupKey));
      let n = 0;
      u.removed.slice().sort(function (a, b) { return a.idx - b.idx; }).forEach(function (r) {
        if (have.has(C.groupKey(r.g)) && C.groupKey(r.g)) return;
        S.glDraft.groups.splice(Math.min(r.idx, S.glDraft.groups.length), 0, Object.assign({}, r.g));
        n++;
      });
      toast('Đã khôi phục ' + n + ' nhóm');
    }
    S.glSel = new Set();
    glHideResult();
    await glPersist();
    renderGlTable();
    renderGroupLists();
  }

  async function glDeleteRows(idxs) {
    const groups = S.glDraft.groups;
    idxs = idxs.filter(function (i) { return i >= 0 && i < groups.length; }).sort(function (a, b) { return a - b; });
    if (!idxs.length) return false;
    const label = idxs.length === 1 ? ('nhóm “' + (groups[idxs[0]].note || groups[idxs[0]].id) + '”') : (idxs.length + ' nhóm đã chọn');
    if (!confirm('Xóa ' + label + ' khỏi danh sách' + (S.glEditId ? '' : ' (chưa lưu)') + '?')) return false;
    const set = new Set(idxs);
    const removed = idxs.map(function (i) { return { idx: i, g: Object.assign({}, groups[i]) }; });
    S.glDraft.groups = groups.filter(function (_g, i) { return !set.has(i); });
    S.glSel = new Set();
    await glPersist();
    renderGlTable();
    renderGroupLists();
    glShowResult('del', 'Đã xóa <b>' + removed.length + '</b> nhóm khỏi danh sách.', '', { type: 'del', listId: S.glEditId, removed: removed });
    return true;
  }

  function glSelectDuplicates() {
    const idxs = C.duplicateRowIndexes(S.glDraft.groups, S.groupLists, S.glEditId);
    if (!idxs.length) { toast('Không có nhóm nào trùng với danh sách khác'); return; }
    S.glSel = new Set(idxs);
    renderGlTable();
    toast('Đã chọn ' + idxs.length + ' nhóm trùng. Kiểm tra lại rồi bấm “Xóa đã chọn” để xóa khỏi danh sách này.');
  }

  function renderGlParse() {
    const text = $('#glRaw').value;
    const meaningful = text.split(/\r?\n/).some(function (l) { l = l.trim(); return l && l.charAt(0) !== '#'; });
    if (!meaningful) {
      $('#glParse').innerHTML = 'Dán link hoặc ID nhóm (mỗi dòng 1 nhóm, ghi chú sau dấu <code>|</code>) rồi bấm <b>Thêm nhóm</b>. Nhóm trùng sẽ tự bỏ qua.';
      return null;
    }
    const r = C.planGroupAdd(text, S.glDraft.groups, S.groupLists, S.glEditId);
    const skipped = r.skippedInput.length + r.skippedExisting.length;
    let html = '✅ <b>' + r.added.length + '</b> nhóm hợp lệ sẽ được thêm';
    if (skipped) html += ' · ' + skipped + ' nhóm trùng sẽ bỏ qua';
    if (r.crossCount) html += ' · ' + r.crossCount + ' nhóm có trong danh sách khác';
    if (r.invalid.length) {
      html += ' · <span class="err">❌ ' + r.invalid.length + ' dòng không hợp lệ:</span><br>' +
        r.invalid.slice(0, 10).map(function (x) { return '<span class="err">Dòng ' + x.lineNo + ': ' + esc(x.line.slice(0, 90)) + '</span>'; }).join('<br>') +
        (r.invalid.length > 10 ? '<br>…' : '');
    }
    $('#glParse').innerHTML = html;
    return r;
  }

  glEnsureUi();
  $('#glRaw').addEventListener('input', renderGlParse);
  $('#glRaw').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); glAddFromInput(); }
  });
  $('#glForm').addEventListener('click', function (e) {
    const t = e.target;
    if (t.closest('#glAddBtn')) { busy($('#glAddBtn'), function () { return glAddFromInput(); }, 'Đang thêm nhóm…'); return; }
    const actEl = t.closest('[data-gl-act]');
    const act = actEl && actEl.getAttribute('data-gl-act');
    if (act === 'undo') glUndo();
    else if (act === 'dismiss') glHideResult();
    else if (act === 'del-selected') busy(actEl, function () { return glDeleteRows(Array.from(S.glSel)); }, 'Đang xoá…');
    else if (act === 'select-dups') glSelectDuplicates();
    else if (t.closest('.gl-del-btn')) glDeleteRows([+t.closest('.gl-del-btn').dataset.idx]);
  });
  $('#glForm').addEventListener('change', function (e) {
    const t = e.target;
    if (t.classList.contains('gl-row-check')) {
      const i = +t.dataset.idx;
      if (t.checked) S.glSel.add(i); else S.glSel.delete(i);
      renderGlTable();
    } else if (t.classList.contains('gl-check-all-input')) {
      S.glSel = t.checked ? new Set(S.glDraft.groups.map(function (_g, i) { return i; })) : new Set();
      renderGlTable();
    } else if (t.classList.contains('gl-note-input')) {
      const g = S.glDraft.groups[+t.dataset.idx];
      if (g) { g.note = t.value.replace(/[\r\n|]+/g, ' ').replace(/\s{2,}/g, ' ').trim(); t.value = g.note; glPersist(); }
    }
  });
  $('#glForm').addEventListener('input', function (e) {
    const t = e.target;
    if (t.classList && t.classList.contains('gl-note-input')) {
      const g = S.glDraft.groups[+t.dataset.idx];
      if (g) g.note = t.value;
    }
  });
  $('#glForm').addEventListener('keydown', function (e) {
    // Enter trong ô ghi chú: lưu, không gửi form
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('gl-note-input')) { e.preventDefault(); e.target.blur(); }
  });
  $('#glNew').addEventListener('click', function () { openGroupList(null); });
  $('#glCancel').addEventListener('click', closeGroupList);
  $('#glForm').addEventListener('submit', function (e) {
    const __b = $('#glForm [type=submit]');
    busy(__b, async function () {
    e.preventDefault();
    const name = $('#glName').value.trim();
    if (!name) { toast('Vui lòng nhập tên danh sách', true); return; }
    // còn nội dung trong ô "Dán nhiều nhóm" -> thêm trước khi lưu
    const plan = await glAddFromInput({ silentEmpty: true });
    if (!S.glDraft.groups.length) { toast('Chưa có nhóm hợp lệ nào', true); return; }
    const now = Date.now();
    const groups = S.glDraft.groups.map(function (g) { return Object.assign({}, g, { note: String(g.note || '').replace(/[\r\n|]+/g, ' ').trim() }); });
    let l = S.glEditId ? S.groupLists.find(function (x) { return x.id === S.glEditId; }) : null;
    if (l) Object.assign(l, { name: name, raw: C.groupsToRaw(groups), groups: groups, updatedAt: now });
    else {
      l = { id: C.uid('gl_'), name: name, raw: C.groupsToRaw(groups), groups: groups, createdAt: now, updatedAt: now };
      S.groupLists.unshift(l);
      if (S.glUndo) S.glUndo.listId = l.id;
    }
    S.glEditId = l.id;
    await save({ groupLists: S.groupLists });
    renderGroupLists();
    renderGlTable();
    toast('Đã lưu danh sách “' + name + '” (' + groups.length + ' nhóm)' + (plan && plan.invalid.length ? ' – ' + plan.invalid.length + ' dòng lỗi bị bỏ qua' : ''));
    }, 'Đang lưu…');
  });

  // ============================================================ CHIẾN DỊCH
  function selectedGroupsAll() {
    const seen = Object.create(null);
    const out = [];
    S.settings.selectedListIds.forEach(function (lid) {
      const l = S.groupLists.find(function (x) { return x.id === lid; });
      if (!l) return;
      (l.groups || []).forEach(function (g) {
        const k = g.id.toLowerCase();
        if (seen[k]) { if (seen[k].listIds.indexOf(l.id) < 0) seen[k].listIds.push(l.id); return; }
        const ng = Object.assign({}, g, { list: l.name, listIds: [l.id] });
        seen[k] = ng;
        out.push(ng);
      });
    });
    return out;
  }
  /** Nhóm đã đăng trong chu kỳ hiện tại (ở bất kỳ danh sách đã chọn nào chứa nhóm). */
  function postedInCycle(g) {
    const k = g.id.toLowerCase();
    return (g.listIds || []).some(function (lid) { return !!C.cyclePostedSet(S.cycles, lid, S.settings.cycleMode, Date.now())[k]; });
  }
  function selectedGroups() {
    return selectedGroupsAll().filter(function (g) {
      if (S.excluded.has(g.id.toLowerCase())) return false;
      return !(S.settings.onlyRemaining && postedInCycle(g));
    });
  }
  function cycleStats() {
    const all = selectedGroupsAll();
    const posted = all.filter(postedInCycle).length;
    return { total: all.length, posted: posted, remaining: all.length - posted };
  }
  function cycleWord() { return S.settings.cycleMode === 'all' ? 'trong chu kỳ' : 'hôm nay'; }
  function renderCycleInfo() {
    const box = $('#cpRemaining');
    if (!box) return;
    const st = cycleStats();
    const cont = $('#cpContinue');
    const cbox = $('#cpContinueBox');
    const showCont = st.total > 0 && st.posted > 0 && st.remaining > 0 && !isRunActive();
    if (cont) cont.classList.toggle('hidden', !showCont);
    if (cbox) cbox.classList.toggle('hidden', !showCont);
    $('#cpStart').classList.toggle('is-secondary', showCont);
    if (showCont) {
      $('#cpContinueCount').textContent = 'Còn ' + st.remaining + '/' + st.total + ' nhóm chưa đăng ' + cycleWord();
      $('#cpContinueSub').textContent = 'Đã đăng ' + st.posted + ' nhóm – bấm để đăng nốt, dùng lại thiết lập hiện tại.';
    }
    if (!st.total) { box.innerHTML = ''; return; }
    const pct = Math.round(st.posted * 100 / st.total);
    const meter = '<div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="' + st.total + '" aria-valuenow="' + st.posted + '" aria-label="Đã đăng ' + st.posted + '/' + st.total + ' nhóm"><div class="meter-bar" style="width:' + pct + '%"></div></div>';
    if (!st.remaining) {
      box.innerHTML = meter + '<span class="cycle-done">Đã đăng hết danh sách ' + cycleWord() + ' (' + st.total + '/' + st.total + ' nhóm).</span> Bấm “Bắt đầu lại chu kỳ” để đăng lại từ đầu.';
    } else {
      box.innerHTML = meter + 'Còn <b>' + st.remaining + '/' + st.total + '</b> nhóm chưa đăng ' + cycleWord() +
        (S.settings.onlyRemaining ? '' : ' <span class="muted">(đang tắt “Chỉ đăng nhóm chưa đăng” – sẽ đăng cả nhóm đã đăng)</span>');
    }
  }

  function renderCampaignSetup() {
    const sel = $('#cpTemplate');
    sel.innerHTML = S.templates.length
      ? S.templates.map(function (t) {
        return '<option value="' + esc(t.id) + '">' + esc(t.name) + ' (' + (t.imageIds || []).length + ' ảnh)</option>';
      }).join('')
      : '<option value="">— Chưa có bài mẫu —</option>';
    if (S.settings.lastTemplateId && S.templates.some(function (t) { return t.id === S.settings.lastTemplateId; })) {
      sel.value = S.settings.lastTemplateId;
    }
    S.settings.selectedListIds = S.settings.selectedListIds.filter(function (id) {
      return S.groupLists.some(function (l) { return l.id === id; });
    });
    $('#cpLists').innerHTML = S.groupLists.length
      ? S.groupLists.map(function (l) {
        const ck = S.settings.selectedListIds.indexOf(l.id) >= 0 ? ' checked' : '';
        return '<label><input type="checkbox" value="' + esc(l.id) + '"' + ck + '><span class="cl-text">' + esc(l.name) + '</span>' +
          '<span class="pill">' + (l.groups || []).length + ' nhóm</span></label>';
      }).join('')
      : '<div class="muted">Chưa có danh sách nhóm – hãy tạo ở mục “Danh sách nhóm”.</div>';
    $('#cpDelayMin').value = S.settings.delayMin;
    $('#cpDelayMax').value = S.settings.delayMax;
    $$('input[name=cpMode]').forEach(function (r) { r.checked = r.value === S.settings.mode; });
    $('#cpShuffle').checked = !!S.settings.shuffle;
    $('#cpMax').value = S.settings.maxGroups;
    $$('input[name=cpSource]').forEach(function (r) { r.checked = r.value === (S.settings.contentSource || 'spintax'); });
    $('#cpAiTone').value = S.settings.aiTone || 'pro';
    $('#cpAiChunk').value = S.settings.aiChunk || 10;
    $('#cpAiPool').checked = S.settings.aiPoolFirst !== false;
    $('#cpAiExtra').value = S.settings.aiExtra || '';
    $$('input[name=cpPostKind]').forEach(function (r) { r.checked = r.value === (S.settings.postKind || 'template'); });
    $('#cpOnlyRemaining').checked = S.settings.onlyRemaining !== false;
    $('#cpCycleMode').value = S.settings.cycleMode === 'all' ? 'all' : 'day';
    renderPostKind();
    renderGroupPicker();
  }

  function renderGroupPicker() {
    const all = selectedGroupsAll();
    $('#cpGroups').innerHTML = all.length ? all.map(function (g) {
      const ck = S.excluded.has(g.id.toLowerCase()) ? '' : ' checked';
      const done = postedInCycle(g);
      return '<label title="' + esc(g.url) + '"' + (done && S.settings.onlyRemaining ? ' class="is-done"' : '') + '><input type="checkbox" value="' + esc(g.id) + '"' + ck + '>' +
        '<span class="cl-text">' + esc(g.note || g.id) + '<span class="g-note">' + esc(g.note ? g.id + ' · ' : '') + esc(g.list) + '</span></span>' +
        (done ? '<span class="gl-badge gl-badge--cycle">Đã đăng ' + cycleWord() + '</span>' : '') + '</label>';
    }).join('') : '<div class="muted small">Chọn ít nhất 1 danh sách nhóm.</div>';
    updateCampaignSummary();
  }

  function readCampaignForm() {
    S.settings.lastTemplateId = $('#cpTemplate').value;
    S.settings.delayMin = Math.max(5, parseInt($('#cpDelayMin').value, 10) || 60);
    S.settings.delayMax = Math.max(S.settings.delayMin, parseInt($('#cpDelayMax').value, 10) || 150);
    const m = $('input[name=cpMode]:checked');
    S.settings.mode = m ? m.value : 'auto';
    S.settings.shuffle = $('#cpShuffle').checked;
    S.settings.maxGroups = Math.max(1, parseInt($('#cpMax').value, 10) || 20);
    const src = $('input[name=cpSource]:checked');
    S.settings.contentSource = src ? src.value : 'spintax';
    S.settings.aiTone = $('#cpAiTone').value || 'pro';
    S.settings.aiChunk = Math.max(5, Math.min(15, parseInt($('#cpAiChunk').value, 10) || 10));
    S.settings.aiPoolFirst = $('#cpAiPool').checked;
    S.settings.aiExtra = $('#cpAiExtra').value;
    const pk = $('input[name=cpPostKind]:checked');
    S.settings.postKind = pk && pk.value === 'daily' ? 'daily' : 'template';
    S.settings.onlyRemaining = $('#cpOnlyRemaining').checked;
    S.settings.cycleMode = $('#cpCycleMode').value === 'all' ? 'all' : 'day';
  }

  function updateCampaignSummary() {
    readCampaignForm();
    const groups = selectedGroups();
    const n = Math.min(groups.length, S.settings.maxGroups);
    $('#cpGroupCount').textContent = groups.length + '/' + selectedGroupsAll().length;
    const avg = PUI() ? PUI().avgPostSec(n) : (S.settings.delayMin + S.settings.delayMax) / 2;
    const estMin = Math.round((n * (avg + 40)) / 60);
    const tpl = currentTpl();
    let html = 'Sẽ đăng <b>' + n + '</b> nhóm' + (groups.length > n ? ' (cắt bớt ' + (groups.length - n) + ' nhóm do giới hạn)' : '') +
      ' · ước tính ~<b>' + estMin + ' phút</b>.';
    if (S.settings.postKind === 'daily' && !tpl) html += '<br><span class="err">Chưa có bài cho ngày ' + esc(C.formatDateVi(S.dp.date)) + ' – hãy soạn ở bước 1.</span>';
    if (tpl) html += '<br>' + (S.settings.postKind === 'daily' ? 'Bài' : 'Bài mẫu') + ': <b>' + esc(tpl.name) + '</b> · ' + C.countSpintaxVariants(tpl.content).toLocaleString('vi-VN') + ' biến thể · ' + (tpl.imageIds || []).length + ' ảnh';
    const nv = tpl ? (tpl.variants || []).length : 0;
    $('#cpVariantCount').textContent = nv + ' biến thể';
    if (S.settings.contentSource === 'variants') {
      html += '<br>Nguồn: <b>' + nv + ' biến thể đã lưu</b>, xoay vòng ngẫu nhiên' + (nv && n > nv ? ' (mỗi biến thể dùng ~' + Math.ceil(n / nv) + ' lần)' : '');
      if (!nv) html += '<br><span class="err">Bài mẫu này chưa có biến thể đã lưu – hãy tạo bằng “AI tạo biến thể”.</span>';
    } else if (S.settings.contentSource === 'ai') {
      html += '<br>Nguồn: <b>AI tạo theo số nhóm</b> – ' + n + ' bài riêng cho ' + n + ' nhóm, tạo & duyệt trước khi đăng.';
    }
    if (tpl && S.settings.contentSource === 'spintax' && C.countSpintaxVariants(tpl.content) < 2 && n > 3) html += '<br><span class="err">Nội dung không có spintax – đăng giống hệt nhau vào nhiều nhóm dễ bị đánh dấu spam.</span>';
    $('#cpSummary').innerHTML = html;

    const warn = $('#cpMaxWarn');
    const today = todayPosted();
    const msgs = [];
    if (S.settings.maxGroups > 25) msgs.push('Giới hạn ' + S.settings.maxGroups + ' nhóm/lượt là khá cao – nguy cơ bị Facebook chặn tính năng đăng bài.');
    if (!PUI() && S.settings.delayMin < 45) msgs.push('Khoảng chờ tối thiểu dưới 45 giây là rủi ro cao.');
    if (today + n > 50) msgs.push('Hôm nay bạn đã đăng ' + today + ' nhóm; thêm ' + n + ' nữa có thể vượt ngưỡng an toàn.');
    warn.innerHTML = msgs.map(esc).join('<br>');
    warn.classList.toggle('hidden', !msgs.length);
    renderCycleInfo();
    renderAiCampaign();
  }

  // ------------------------------------------------ BÀI THEO NGÀY (soạn ngay trong màn Chiến dịch)
  const DAILY_KEEP_DAYS = 30;
  function dpPost(date) { return S.dailyPosts[date || S.dp.date] || null; }
  function renderPostKind() {
    const daily = S.settings.postKind === 'daily';
    $('#cpTemplateWrap').classList.toggle('hidden', daily);
    $('#dpBox').classList.toggle('hidden', !daily);
    if (daily) renderDaily();
  }
  async function dpOpen(date) {
    S.dp.date = date;
    const d = dpPost(date);
    S.dp.images = [];
    if (d && (d.imageIds || []).length) {
      try { S.dp.images = await DB.getImages(d.imageIds); } catch (e) { toast('Không đọc được ảnh: ' + e.message, true); }
    }
    if (!S.ready) return;
    renderDaily();
    updateCampaignSummary();
  }
  function renderDaily() {
    const d = dpPost();
    $('#dpDate').value = S.dp.date;
    if (document.activeElement !== $('#dpContent')) $('#dpContent').value = d ? d.content || '' : '';
    $('#dpSaved').textContent = d && d.updatedAt ? 'Đã lưu tự động lúc ' + C.formatTime(d.updatedAt).slice(0, 5) : 'Chưa có bài cho ngày ' + C.formatDateVi(S.dp.date);
    $('#dpSaved').classList.toggle('is-saved', !!(d && d.updatedAt));
    $('#dpImages').innerHTML = S.dp.images.map(function (im, i) {
      return '<div class="thumb"><img src="' + esc(im.dataUrl) + '" alt="' + esc(im.name) + '"><button type="button" class="thumb-del" data-dpdel="' + i + '" title="Xoá ảnh">✕</button></div>';
    }).join('');
    const today = C.localDate();
    const tomorrow = C.addDays(today, 1);
    [['#dpToday', today], ['#dpTomorrow', tomorrow]].forEach(function (p) {
      const b = $(p[0]);
      const on = S.dp.date === p[1];
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.classList.toggle('has-post', !!S.dailyPosts[p[1]]);
      b.title = S.dailyPosts[p[1]] ? 'Đã có bài cho ngày ' + C.formatDateVi(p[1]) : 'Chưa có bài cho ngày ' + C.formatDateVi(p[1]);
    });
    // các ngày khác đã soạn (ngoài hôm nay / ngày mai) – để mở lại nhanh
    const others = Object.keys(S.dailyPosts).filter(function (x) { return x !== today && x !== tomorrow; }).sort();
    $('#dpDays').innerHTML = others.length
      ? '<span class="dp-days-label">Ngày khác đã soạn:</span>' + others.map(function (x) {
        return '<button type="button" class="chip' + (x === S.dp.date ? ' is-active' : '') + '" data-dpdate="' + x + '">' + esc(C.formatDateVi(x).slice(0, 5)) + '</button>';
      }).join('')
      : '';
    const vs = d ? d.variants || [] : [];
    $('#dpVariants').innerHTML = vs.length
      ? '✨ <b>' + vs.length + '</b> biến thể AI đã lưu cho bài ngày này (dùng với nguồn “Biến thể đã lưu” hoặc “AI tạo theo số nhóm”). <button type="button" class="btn small ghost danger" id="dpVarClear">Xoá biến thể</button>'
      : '';
  }
  /** Lưu bài của ngày đang mở (tạo mới nếu chưa có). Bài rỗng hoàn toàn -> xoá bản nháp. */
  async function dpSave() {
    const date = S.dp.date;
    const content = $('#dpContent').value;
    const prev = dpPost(date);
    const imageIds = S.dp.images.map(function (i) { return i.id; });
    if (!content.trim() && !imageIds.length && !(prev && (prev.variants || []).length)) {
      if (prev) { delete S.dailyPosts[date]; await save({ dailyPosts: S.dailyPosts }); }
    } else {
      S.dailyPosts[date] = { date: date, content: content, imageIds: imageIds, variants: prev ? prev.variants || [] : [], updatedAt: Date.now() };
      await save({ dailyPosts: S.dailyPosts });
    }
    S.review = null;
    renderDaily();
    updateCampaignSummary();
  }
  let dpTimer = null;
  $('#dpContent').addEventListener('input', function () { clearTimeout(dpTimer); dpTimer = setTimeout(dpSave, 500); });
  $('#dpContent').addEventListener('change', function () { clearTimeout(dpTimer); dpSave(); });
  $('#dpDate').addEventListener('change', function () { if (/^\d{4}-\d{2}-\d{2}$/.test(this.value)) dpOpen(this.value); });
  $('#dpToday').addEventListener('click', function () { dpOpen(C.localDate()); });
  $('#dpTomorrow').addEventListener('click', function () { dpOpen(C.addDays(C.localDate(), 1)); });
  $('#dpDays').addEventListener('click', function (e) { const b = e.target.closest('[data-dpdate]'); if (b) dpOpen(b.dataset.dpdate); });
  $('#dpImages').addEventListener('click', async function (e) {
    const b = e.target.closest('[data-dpdel]');
    if (!b) return;
    const im = S.dp.images.splice(+b.dataset.dpdel, 1)[0];
    if (im) { try { await DB.deleteImages([im.id]); } catch (err) { /* */ } }
    await dpSave();
  });
  async function dpAddBlobs(list) {
    let added = 0;
    const fresh = [];
    for (const entry of list) {
      const f = entry.blob || entry;
      const fname = entry.name || f.name || ('anh-ngay-' + S.dp.date + '-' + (S.dp.images.length + 1) + '.' + extFor(f.type));
      if (!/^image\//.test(f.type || '')) { toast('Bỏ qua file không phải ảnh: ' + fname, true); continue; }
      try {
        const raw = await readFileAsDataUrl(f);
        const h = hashStr(raw);
        if (S.dp.images.some(function (im) { return (im.hash || (im.hash = hashStr(im.dataUrl))) === h; })) continue;
        const r = await maybeDownscale(f, raw);
        const im = { id: C.uid('img_'), name: fname, type: r.type, dataUrl: r.dataUrl, size: r.size, hash: h, createdAt: Date.now() };
        S.dp.images.push(im); fresh.push(im); added++;
      } catch (err) { toast('Không đọc được ảnh ' + fname + ': ' + err.message, true); }
    }
    if (fresh.length) await DB.putImages(fresh);
    if (added) { toast('Đã thêm ' + added + ' ảnh cho bài ngày ' + C.formatDateVi(S.dp.date)); await dpSave(); }
    return added;
  }
  $('#dpImageInput').addEventListener('change', function (e) {
    const __b = null;
    busy(__b, async function () {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await dpAddBlobs(files);
    }, 'Đang thêm ảnh…');
  });
  function dpPasteOrDrop(dt, e) {
    const r = readTransfer(dt || {});
    const inText = isTextField(e.target);
    const take = r.files.length || (r.srcs.length && (!inText || !r.text.trim()));
    if (!take) return Promise.resolve(0);
    e.preventDefault();
    e.stopPropagation();
    return r.files.length ? dpAddBlobs(r.files) : addFromSrcs(r.srcs, dpAddBlobs);
  }
  $('#dpBox').addEventListener('paste', function (e) { dpPasteOrDrop(e.clipboardData, e); });
  $('#dpPasteZone').addEventListener('click', function () { this.focus(); });
  $('#dpBox').addEventListener('dragover', function (e) { e.preventDefault(); $('#dpPasteZone').classList.add('over'); });
  $('#dpBox').addEventListener('dragleave', function () { $('#dpPasteZone').classList.remove('over'); });
  $('#dpBox').addEventListener('drop', function (e) { $('#dpPasteZone').classList.remove('over'); dpPasteOrDrop(e.dataTransfer, e); });
  $('#dpClear').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const d = dpPost();
    if (!d && !S.dp.images.length) return;
    if (!confirm('Xoá bài của ngày ' + C.formatDateVi(S.dp.date) + ' (gồm ảnh và biến thể)?')) return;
    try { await DB.deleteImages(S.dp.images.map(function (i) { return i.id; })); } catch (e) { /* */ }
    S.dp.images = [];
    delete S.dailyPosts[S.dp.date];
    $('#dpContent').value = '';
    await save({ dailyPosts: S.dailyPosts });
    renderDaily();
    updateCampaignSummary();
    }, 'Đang xoá…');
  });
  $('#dpBox').addEventListener('click', async function (e) {
    if (!e.target.closest('#dpVarClear')) return;
    const d = dpPost();
    if (!d || !confirm('Xoá ' + (d.variants || []).length + ' biến thể AI của bài ngày này?')) return;
    d.variants = [];
    await save({ dailyPosts: S.dailyPosts });
    renderDaily(); updateCampaignSummary();
  });
  $('#dpAiBtn').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const text = $('#dpContent').value;
    if (!aiOk()) { toast(AI.MESSAGES.no_config, true); return; }
    if (!text.trim()) { toast('Hãy nhập nội dung bài trước', true); return; }
    const btn = __b;
    btn.disabled = true;
    $('#dpAiStatus').textContent = '⏳ Đang tạo biến thể…';
    try {
      await dpSave();
      const list = await AI.generateVariants(aiCfg({ text: text, tone: S.settings.aiTone || 'pro', extra: S.settings.aiExtra || '', count: 5 }));
      const facts = AI.extractFacts(AI.spintaxBase(text));
      const ok = list.filter(function (v) { return AI.verifyFacts(facts, v).ok; });
      const d = dpPost();
      d.variants = (d.variants || []).concat(ok.filter(function (v) { return (d.variants || []).indexOf(v) < 0; })).slice(-50);
      await save({ dailyPosts: S.dailyPosts });
      $('#dpAiStatus').textContent = '✅ Đã lưu ' + ok.length + ' biến thể' + (list.length > ok.length ? ' (bỏ ' + (list.length - ok.length) + ' biến thể thiếu thông tin)' : '');
      renderDaily(); updateCampaignSummary();
    } catch (err) {
      $('#dpAiStatus').textContent = '❌ ' + err.message;
    } finally { btn.disabled = false; }
    }, 'Đang tạo biến thể…');
  });
  /** Xoá bản nháp bài theo ngày cũ hơn 30 ngày (kèm ảnh trong IndexedDB). */
  async function pruneDaily() {
    const r = C.pruneDailyPosts(S.dailyPosts, C.localDate(), DAILY_KEEP_DAYS);
    if (!r.removedDates.length) return;
    S.dailyPosts = r.posts;
    await save({ dailyPosts: S.dailyPosts });
    if (r.removedImageIds.length) { try { await DB.deleteImages(r.removedImageIds); } catch (e) { /* */ } }
  }
  $$('input[name=cpPostKind]').forEach(function (r) {
    r.addEventListener('change', function () { readCampaignForm(); renderPostKind(); updateCampaignSummary(); save({ settings: S.settings }); });
  });

  // ------------------------------------------------ chu kỳ: đăng tiếp phần còn lại / bắt đầu lại
  $('#cpOnlyRemaining').addEventListener('change', function () { renderGroupPicker(); save({ settings: S.settings }); });
  $('#cpCycleMode').addEventListener('change', function () { readCampaignForm(); renderGroupPicker(); save({ settings: S.settings }); });
  $('#cpCycleReset').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    readCampaignForm();
    const ids = S.settings.selectedListIds.slice();
    if (!ids.length) { toast('Chọn danh sách nhóm trước', true); return; }
    if (!confirm('Bắt đầu lại chu kỳ cho ' + ids.length + ' danh sách đã chọn? Tất cả nhóm sẽ được coi là “chưa đăng”.')) return;
    S.cycles = C.cycleReset(S.cycles, ids, S.settings.cycleMode, Date.now());
    await save({ postCycles: S.cycles });
    renderGroupPicker();
    toast('Đã bắt đầu lại chu kỳ');
    }, 'Đang đặt lại…');
  });
  /** Đăng tiếp phần còn lại: dùng lại thiết lập lần trước, chỉ các nhóm chưa đăng, không hỏi lại. */
  function continueRemaining(listIds) {
    if (listIds && listIds.length) {
      const same = listIds.length === S.settings.selectedListIds.length && listIds.every(function (id) { return S.settings.selectedListIds.indexOf(id) >= 0; });
      if (!same) {
        S.settings.selectedListIds = listIds.slice();
        $$('#cpLists input').forEach(function (i) { i.checked = listIds.indexOf(i.value) >= 0; });
        renderGroupPicker();
      }
    }
    S.settings.onlyRemaining = true;
    $('#cpOnlyRemaining').checked = true;
    S.skipStartConfirm = true;
    try { $('#cpStart').click(); } finally { S.skipStartConfirm = false; }
  }
  $('#cpContinue').addEventListener('click', function () { continueRemaining(null); });

  // ------------------------------------------------ AI tạo theo số nhóm (tạo trước, duyệt rồi đăng)
  function currentTpl() {
    if (S.settings.postKind === 'daily') {
      const d = S.dailyPosts[S.dp.date];
      if (!d || (!String(d.content || '').trim() && !(d.imageIds || []).length)) return null;
      return { id: 'daily:' + d.date, name: 'Bài ngày ' + C.formatDateVi(d.date), content: d.content || '', imageIds: d.imageIds || [],
        variants: d.variants || [], updatedAt: d.updatedAt || 0, daily: true };
    }
    return S.templates.find(function (t) { return t.id === S.settings.lastTemplateId; }) || null;
  }
  /** Đúng các nhóm sẽ vào hàng đợi lượt này (sau giới hạn N nhóm/lượt). */
  function aiQueue() {
    return selectedGroups().slice(0, S.settings.maxGroups).map(function (g) {
      return { key: g.id.toLowerCase(), id: g.id, name: g.note || g.id, group: g };
    });
  }
  function reviewSig(tpl, queue) {
    return (tpl ? tpl.id + '@' + (tpl.updatedAt || 0) + ':' + String(tpl.content || '').length : '') +
      '|' + queue.map(function (q) { return q.key; }).join(',');
  }
  function reviewValid(tpl, queue) {
    return !!(S.review && S.review.sig === reviewSig(tpl, queue));
  }
  function poolFill(tpl, queue, rng) {
    if (!tpl || !S.settings.aiPoolFirst) return { rows: {}, missing: queue };
    return AI.fillFromPool({ pool: tpl.variants || [], base: tpl.content || '', groups: queue, postLog: S.postLog, now: Date.now(), rng: rng });
  }

  function renderAiCampaign() {
    const isAi = S.settings.contentSource === 'ai';
    $('#cpAiBox').classList.toggle('hidden', !isAi);
    const tpl = currentTpl();
    const queue = aiQueue();
    const n = queue.length;
    $('#cpStart').innerHTML = isAi ? ico('check') + 'Duyệt bài &amp; Bắt đầu đăng' : ico('play') + 'Bắt đầu đăng';
    if (!isAi) { $('#cpReviewOpen').classList.add('hidden'); closeReviewDlg(); return; }
    $('#cpAiGen').innerHTML = ico('spark') + 'Tạo ' + n + ' bài cho ' + n + ' nhóm';
    $('#cpAiGen').disabled = !n || !tpl || S.aiBusy;
    if (tpl && n) {
      const poolN = Object.keys(poolFill(tpl, queue).rows).length;
      const need = n - poolN;
      const est = AI.estimateUsage(AI.spintaxBase(tpl.content), need, S.settings.aiChunk);
      $('#cpAiEstimate').innerHTML = (poolN ? 'Lấy <b>' + poolN + '</b> bài từ kho biến thể, ' : '') +
        (need ? 'AI tạo thêm <b>' + need + '</b> bài → Sẽ gọi AI <b>' + est.calls + '</b> lần (~' + est.totalTokens.toLocaleString('vi-VN') + ' token' +
          (est.calls > 1 ? ', chia ' + est.plan.join(' + ') + ' bài' : '') + ')' : 'không cần gọi AI.') +
        (need && !aiOk() ? '<br><span class="err">Chưa cấu hình OmniRoute – vào mục Cài đặt AI.</span>' : '');
    } else {
      $('#cpAiEstimate').textContent = !tpl ? 'Chọn bài viết mẫu.' : 'Chọn ít nhất 1 nhóm.';
    }
    syncReview(tpl, queue);
  }

  function checkStatusHtml(r) {
    const cls = r.status === 'ok' ? 'ok' : r.status === 'warn' ? 'warn' : 'bad';
    const label = r.status === 'ok' ? 'Đạt' : r.status === 'warn' ? 'Lưu ý' : 'Chưa đạt → dùng bài gốc';
    return '<span class="pill ' + cls + '">' + label + '</span>' +
      '<span class="src-tag">' + (r.source === 'pool' ? 'Kho biến thể' : r.edited ? 'AI (đã sửa)' : 'AI tạo mới') + '</span>' +
      (r.issues && r.issues.length ? '<span>' + r.issues.map(esc).join(' · ') + '</span>' : '');
  }
  function rvItemClass(r) {
    return 'rv-item' + (r.status === 'fail' ? ' bad' : r.status === 'warn' ? ' warn' : '');
  }
  function reviewRow(g) {
    return S.review.rows[g.key] || { text: '', status: 'fail', issues: [] };
  }
  /** Pill đếm: "N đạt" (xanh), "N lưu ý" (vàng), "N chưa đạt" (đỏ) – ẩn vàng/đỏ khi bằng 0. */
  function renderReviewCounts() {
    const c = { ok: 0, warn: 0, fail: 0 };
    S.review.groups.forEach(function (g) { const st = reviewRow(g).status; c[st in c ? st : 'fail']++; });
    $('#cpReviewCount').innerHTML = '<span class="pill ok">' + c.ok + ' đạt</span>' +
      (c.warn ? '<span class="pill warn">' + c.warn + ' lưu ý</span>' : '') +
      (c.fail ? '<span class="pill bad">' + c.fail + ' chưa đạt</span>' : '');
    return c;
  }
  /** Cập nhật trạng thái mọi thẻ mà không dựng lại ô nhập (giữ con trỏ). */
  function refreshReviewChecks() {
    $$('#cpReview .rv-item').forEach(function (el) {
      const r = S.review.rows[el.dataset.key];
      if (!r) return;
      el.className = rvItemClass(r);
      $('.chk', el).innerHTML = checkStatusHtml(r);
    });
    renderReviewCounts();
  }
  function updateReviewOpenBtn(c) {
    const openBtn = $('#cpReviewOpen');
    openBtn.classList.remove('hidden');
    openBtn.innerHTML = ico('eye') + 'Xem &amp; duyệt ' + S.review.groups.length + ' bài' + (c.fail ? ' (' + c.fail + ' chưa đạt)' : '');
  }
  /** Gọi từ renderAiCampaign: hộp đang mở + review hợp lệ thì chỉ cập nhật trạng thái, không dựng lại thẻ. */
  function syncReview(tpl, queue) {
    if (S.starting) return; // đang bắt đầu đăng: đừng báo "danh sách đã thay đổi"
    if (reviewDlg().open && S.review) {
      if (reviewValid(tpl, queue)) { refreshReviewChecks(); updateReviewOpenBtn(renderReviewCounts()); return; }
      closeReviewDlg();
      toast('Danh sách nhóm hoặc bài mẫu đã thay đổi – hãy tạo lại bài', true);
    }
    renderReview(tpl, queue);
  }
  function reviewDlg() { return $('#cpReviewDlg'); }
  /** Chế độ hộp duyệt: sched = true (mở từ nút đồng hồ) -> nút chính là "Duyệt & Hẹn giờ"; false -> "Duyệt tất cả & Bắt đầu đăng". */
  function setReviewMode(sched) {
    S.reviewSched = !!sched;
    const a = $('#cpApproveSched'); const b = $('#cpApproveStart');
    a.classList.toggle('primary', S.reviewSched);
    b.classList.toggle('primary', !S.reviewSched);
    const foot = a.parentNode;
    foot.appendChild(S.reviewSched ? b : a);   // nút chính luôn ở cuối (phải)
    foot.appendChild(S.reviewSched ? a : b);
  }
  /** sched: true/false đổi chế độ; bỏ trống giữ chế độ đang có. */
  function openReviewDlg(sched) {
    setReviewMode(sched != null ? sched : S.reviewSched);
    const d = reviewDlg();
    if (d.open) return;
    d.showModal();
    // toast đang hiện thì đưa vào hộp (giữ nội dung + thời gian còn lại của bộ hẹn giờ)
    const t = $('#toast');
    if (!t.classList.contains('hidden')) d.appendChild(t);
  }
  function closeReviewDlg() {
    const d = reviewDlg();
    if (d && d.open) d.close();
  }

  /** Kiểm tra lại toàn bộ bài trong bảng duyệt (cục bộ, không tốn API). */
  function recheckReview(tpl) {
    if (!S.review) return;
    const base = AI.spintaxBase(tpl ? tpl.content : '');
    const facts = AI.extractFacts(base);
    const accepted = [];
    S.review.groups.forEach(function (g) {
      const r = S.review.rows[g.key];
      if (!r) return;
      if (!String(r.text || '').trim()) { r.status = 'fail'; if (!r.issues || !r.issues.length) r.issues = ['Nội dung trống']; return; }
      const t = AI.spintaxBase(r.text);
      const c = AI.checkVariant(t, { base: base, facts: facts, others: accepted, recent: AI.recentTexts(S.postLog, g.key) });
      r.status = c.status; r.issues = c.issues;
      accepted.push(t);
    });
  }

  function renderReview(tpl, queue) {
    const openBtn = $('#cpReviewOpen');
    if (!S.review || !reviewValid(tpl, queue)) { openBtn.classList.add('hidden'); closeReviewDlg(); return; }
    updateReviewOpenBtn(renderReviewCounts());
    const u = S.review.usage;
    $('#cpReviewUsage').textContent = u && u.calls ? 'Đã dùng ' + u.calls + ' lần gọi AI · ' + (u.totalTokens || 0).toLocaleString('vi-VN') + ' token' : 'Không gọi AI';
    const body = $('#cpReview');
    const scroll = body.scrollTop;
    body.innerHTML = S.review.groups.map(function (g, i) {
      const r = reviewRow(g);
      return '<div class="' + rvItemClass(r) + '" data-key="' + esc(g.key) + '">' +
        '<div class="rv-top"><div class="rv-name" title="' + esc(g.name) + '"><b>' + (i + 1) + '. ' + esc(g.name) + '</b>' +
        (g.id !== g.name ? '<span class="g-id">' + esc(g.id) + '</span>' : '') + '</div>' +
        '<button type="button" class="btn small" data-rv="regen"' + (r.busy || S.aiBusy ? ' disabled' : '') + '>' +
        (r.busy ? '<span class="spin" aria-hidden="true"></span>Đang tạo…' : ico('refresh') + 'Tạo lại') + '</button></div>' +
        '<div class="chk">' + checkStatusHtml(r) + '</div>' +
        '<textarea rows="7" data-rv="text"' + (r.busy ? ' readonly' : '') + ' aria-label="' + esc('Bài cho nhóm ' + g.name) + '">' + esc(r.text) + '</textarea></div>';
    }).join('');
    body.scrollTop = scroll;
  }

  async function generateForQueue() {
    readCampaignForm();
    const tpl = currentTpl();
    const queue = aiQueue();
    if (!tpl) { toast('Chưa chọn bài viết mẫu', true); return; }
    if (!queue.length) { toast('Chưa chọn nhóm nào', true); return; }
    if (S.aiBusy) return;
    S.aiBusy = true;
    const status = $('#cpAiStatus');
    status.className = 'hint ai-status';
    try {
      const fp = poolFill(tpl, queue, Math.random);
      const rows = {};
      Object.keys(fp.rows).forEach(function (k) { rows[k] = Object.assign({ status: 'ok', issues: [] }, fp.rows[k]); });
      let usage = { calls: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0 };
      let error = null;
      if (fp.missing.length) {
        if (!aiOk()) {
          error = new AI.AIError('no_config');
          fp.missing.forEach(function (g) { rows[g.key] = { text: '', status: 'fail', issues: ['AI lỗi: ' + error.message], source: 'ai' }; });
        } else {
          status.textContent = '⏳ Đang tạo ' + fp.missing.length + ' bài…';
          dockTask('ai-queue', { label: 'Đang tạo 0/' + fp.missing.length + ' bài', detail: 'AI qua OmniRoute', done: 0, total: fp.missing.length });
          renderAiCampaign();
          const r = await AI.generateForGroups(aiCfg({
            text: tpl.content,
            groups: fp.missing.map(function (g) { return { key: g.key, name: g.name }; }),
            chunkSize: S.settings.aiChunk, tone: S.settings.aiTone, extra: S.settings.aiExtra,
            postLog: S.postLog, pretaken: Object.keys(fp.rows).map(function (k) { return AI.spintaxBase(fp.rows[k].text); }),
            onProgress: function (msg, u, pr) {
              status.textContent = '⏳ ' + msg + (u.calls ? ' (đã gọi ' + u.calls + ' lần)' : '');
              const t = (pr && pr.total) || fp.missing.length;
              dockTask('ai-queue', { label: 'Đang tạo ' + Math.min(t, (pr && pr.done) || 0) + '/' + t + ' bài', detail: msg.replace(/…$/, ''), done: (pr && pr.done) || 0, total: t });
            },
            onRetry: function (ms) {
              status.textContent = '⏳ OmniRoute báo vượt hạn mức, chờ ' + Math.ceil(ms / 1000) + ' giây rồi thử lại…';
              dockTask('ai-queue', { label: 'OmniRoute báo vượt hạn mức', detail: 'chờ ' + Math.ceil(ms / 1000) + ' giây rồi thử lại' });
            }
          }));
          usage = r.usage; error = r.error;
          Object.keys(r.rows).forEach(function (k) { rows[k] = r.rows[k]; });
        }
      }
      S.review = { sig: reviewSig(tpl, queue), groups: queue.map(function (q) { return { key: q.key, id: q.id, name: q.name }; }), rows: rows, usage: usage };
      recheckReview(tpl);
      const fails = queue.filter(function (q) { return rows[q.key].status === 'fail'; }).length;
      status.className = 'hint ai-status ' + (error || fails ? 'bad' : 'ok');
      status.textContent = (error ? '❌ ' + error.message + '\n' : '') +
        'Xong: ' + (queue.length - fails) + '/' + queue.length + ' bài đạt' +
        (usage.calls ? ' · đã gọi AI ' + usage.calls + ' lần, ' + usage.totalTokens.toLocaleString('vi-VN') + ' token' : '') +
        (fails ? ' · ' + fails + ' nhóm sẽ dùng bài gốc nếu không sửa' : '');
      dockEnd('ai-queue', 'Đã tạo xong: ' + (queue.length - fails) + '/' + queue.length + ' bài đạt', !!error);
    } catch (err) {
      status.className = 'hint ai-status bad';
      status.textContent = '❌ ' + err.message;
      dockEnd('ai-queue', 'Lỗi tạo bài: ' + err.message, true);
    } finally {
      S.aiBusy = false;
      renderAiCampaign();
    }
    // tạo xong: tự mở hộp duyệt nếu có bài dùng được và người dùng vẫn ở tab Chiến dịch
    const hasUsable = S.review && S.review.groups.some(function (g) { return reviewRow(g).status !== 'fail'; });
    if (hasUsable && $('#tab-campaign').classList.contains('active') && reviewValid(currentTpl(), aiQueue())) openReviewDlg();
  }
  $('#cpAiGen').addEventListener('click', function () { busy(this, generateForQueue, { label: 'Đang tạo bài…', dock: false }); });
  $('#cpReviewOpen').addEventListener('click', function () {
    renderAiCampaign();
    if (S.review && reviewValid(currentTpl(), aiQueue())) openReviewDlg();
  });
  $$('#cpReviewDlg [data-rv-close]').forEach(function (b) { b.addEventListener('click', closeReviewDlg); });
  // khi đóng hộp (Đóng / X / Esc), cập nhật lại nhãn nút xem (số chưa đạt có thể đã đổi)
  reviewDlg().addEventListener('close', function () {
    document.body.appendChild($('#toast'));
    renderAiCampaign();
  });

  $('#cpReview').addEventListener('input', function (e) {
    if (e.target.dataset.rv !== 'text' || !S.review) return;
    const item = e.target.closest('.rv-item');
    const r = S.review.rows[item.dataset.key];
    if (!r) return;
    r.text = e.target.value;
    r.edited = true;
    recheckReview(currentTpl());
    refreshReviewChecks();
  });
  $('#cpReview').addEventListener('click', async function (e) {
    const b = e.target.closest('button[data-rv=regen]');
    if (!b || !S.review || S.aiBusy) return;
    const key = b.closest('.rv-item').dataset.key;
    const g = S.review.groups.find(function (x) { return x.key === key; });
    const tpl = currentTpl();
    if (!g || !tpl) return;
    if (!aiOk()) { toast(AI.MESSAGES.no_config, true); return; }
    const review = S.review;
    review.rows[key] = Object.assign(review.rows[key] || {}, { busy: true });
    renderReview(tpl, aiQueue());
    try {
      const others = review.groups.filter(function (x) { return x.key !== key; })
        .map(function (x) { return (review.rows[x.key] || {}).text; }).filter(Boolean);
      const res = await AI.generateForGroups(aiCfg({
        text: tpl.content,
        groups: [{ key: key, name: g.name }], chunkSize: 5, tone: S.settings.aiTone, extra: S.settings.aiExtra,
        postLog: S.postLog, pretaken: others
      }));
      ['calls', 'promptTokens', 'outputTokens', 'totalTokens'].forEach(function (k) { review.usage[k] = (review.usage[k] || 0) + (res.usage[k] || 0); });
      if (res.error && !(res.rows[key] || {}).text) throw res.error;
      review.rows[key] = Object.assign(res.rows[key], { edited: false });
      recheckReview(tpl);
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (review.rows[key]) review.rows[key].busy = false;
      renderReview(tpl, aiQueue());
    }
  });
  function reviewBusy() {
    if (S.review && S.review.groups.some(function (g) { return reviewRow(g).busy; })) {
      toast('Đang tạo lại bài – chờ xong rồi duyệt', true);
      return true;
    }
    return false;
  }
  $('#cpApproveStart').addEventListener('click', function () {
    if (reviewBusy()) return;
    S.reviewApproved = true;
    try { $('#cpStart').click(); } finally { S.reviewApproved = false; }
  });
  // Duyệt & Hẹn giờ: duyệt y như "Duyệt tất cả" (cùng kiểm tra, Chưa đạt -> bài gốc) rồi mở hộp hẹn giờ thay vì đăng ngay.
  // Hẹn giờ được cả khi đang có lượt chạy (nút chính đang khoá) – giống nút đồng hồ.
  $('#cpApproveSched').addEventListener('click', function () {
    if (reviewBusy()) return;
    const b = $('#cpStart');
    if (window.FBGPUI && FBGPUI.isLoading(b)) return;
    const wasDis = b.hasAttribute('disabled');
    if (wasDis) b.removeAttribute('disabled');
    S.reviewApproved = true; S.approveSched = true;
    try { b.click(); } finally {
      S.reviewApproved = false; S.approveSched = false;
      if (wasDis) b.disabled = true;
    }
  });
  ['#cpAiChunk', '#cpAiPool', '#cpAiExtra'].forEach(function (sel) {
    $(sel).addEventListener('change', function () { updateCampaignSummary(); save({ settings: S.settings }); });
  });


  $('#cpLists').addEventListener('change', function () {
    S.settings.selectedListIds = $$('#cpLists input:checked').map(function (i) { return i.value; });
    save({ settings: S.settings });
    renderGroupPicker();
  });
  $('#cpGroups').addEventListener('change', function (e) {
    if (e.target.type !== 'checkbox') return;
    const k = e.target.value.toLowerCase();
    if (e.target.checked) S.excluded.delete(k); else S.excluded.add(k);
    updateCampaignSummary();
  });
  $('#cpSelAll').addEventListener('click', function () { S.excluded.clear(); renderGroupPicker(); });
  $('#cpSelNone').addEventListener('click', function () {
    selectedGroupsAll().forEach(function (g) { S.excluded.add(g.id.toLowerCase()); });
    renderGroupPicker();
  });
  ['#cpTemplate', '#cpDelayMin', '#cpDelayMax', '#cpShuffle', '#cpMax'].forEach(function (s) {
    $(s).addEventListener('change', function () { updateCampaignSummary(); save({ settings: S.settings }); });
  });
  $('#cpAiTone').addEventListener('change', function () { updateCampaignSummary(); save({ settings: S.settings }); });
  $$('input[name=cpSource]').forEach(function (r) {
    r.addEventListener('change', function () { updateCampaignSummary(); save({ settings: S.settings }); });
  });
  $$('input[name=cpMode]').forEach(function (r) {
    r.addEventListener('change', function () { updateCampaignSummary(); save({ settings: S.settings }); });
  });

  /** Giữ bài AI mới (đã duyệt) vào kho biến thể của bài mẫu -> thêm khoá cần lưu vào toSave. */
  function withNewPool(tplSel, newPool, toSave) {
    if (!newPool || !tplSel) return toSave;
    if (tplSel.daily) {
      const d = S.dailyPosts[String(tplSel.id).replace(/^daily:/, '')] || S.dailyPosts[S.dp.date];
      if (d) { d.variants = newPool; toSave.dailyPosts = S.dailyPosts; }
    } else {
      const t = S.templates.find(function (x) { return x.id === tplSel.id; }) || tplSel;
      t.variants = newPool; renderTemplateList(); toSave.templates = S.templates;
    }
    return toSave;
  }
  $('#cpStart').addEventListener('click', function () {
    const __b = this;
    // bấm nút đồng hồ cạnh nút này (schedule-ui.js): chạy đúng các bước kiểm tra nhưng lưu thành lịch thay vì bắt đầu ngay
    const sch = !!(window.FBGPSched && window.FBGPSched.take()) || !!S.approveSched;
    busy(__b, async function () {
    // đọc cờ đồng bộ trước mọi await: chỉ đúng khi bấm từ nút "Duyệt tất cả & Bắt đầu đăng" / "Đăng tiếp"
    const approved = !!(S.reviewApproved || S.skipStartConfirm);
    if (S.starting) return;
    readCampaignForm();
    const daily = S.settings.postKind === 'daily';
    if (!daily && !S.settings.lastTemplateId) { toast('Chưa chọn bài viết mẫu', true); return; }
    if (daily && !currentTpl()) { toast('Chưa có bài cho ngày ' + C.formatDateVi(S.dp.date) + ' – hãy soạn nội dung ở bước 1', true); return; }
    const groups = selectedGroups();
    if (!groups.length) {
      const st = cycleStats();
      toast(st.total && !st.remaining && S.settings.onlyRemaining ? 'Đã đăng hết danh sách ' + cycleWord() + ' – bấm “Bắt đầu lại chu kỳ” để đăng lại' : 'Chưa chọn nhóm nào', true);
      return;
    }
    if (isRunActive() && !sch) { toast('Đang có chiến dịch chạy – hãy dừng trước', true); return; }
    const n = Math.min(groups.length, S.settings.maxGroups);
    const tplSel = currentTpl();
    let extraCfg = {};
    let sendGroups = groups;
    if (S.settings.contentSource === 'variants' && !(tplSel && (tplSel.variants || []).length)) {
      toast('Bài mẫu chưa có biến thể đã lưu – hãy tạo bằng “AI tạo biến thể” hoặc chọn nguồn khác', true);
      return;
    }
    if (S.settings.contentSource === 'ai') {
      const queue = aiQueue();
      if (!reviewValid(tplSel, queue)) {
        // nhớ ý định hẹn giờ: tạo xong hộp duyệt tự mở ở chế độ "Duyệt & Hẹn giờ"
        S.reviewSched = sch;
        toast('Hãy bấm “Tạo ' + queue.length + ' bài cho ' + queue.length + ' nhóm” và duyệt trước khi ' + (sch ? 'hẹn giờ' : 'bắt đầu') + ' (danh sách nhóm/bài mẫu đã thay đổi?)', true);
        return;
      }
      // chưa duyệt trong hộp duyệt -> mở hộp; nút đồng hồ -> hộp ở chế độ "Duyệt & Hẹn giờ"
      if (!approved) { renderAiCampaign(); openReviewDlg(sch); return; }
      const assigned = {};
      let fails = 0;
      const fresh = [];
      S.review.groups.forEach(function (g) {
        const r = S.review.rows[g.key] || {};
        const fail = r.status === 'fail' || !String(r.text || '').trim();
        if (fail) fails++;
        else if (r.source !== 'pool') fresh.push(String(r.text).trim());
        assigned[g.key] = { text: fail ? '' : r.text, source: r.source, edited: !!r.edited, note: fail ? (r.issues || []).join('; ') : '' };
      });
      if (fails && !confirm(fails + ' nhóm có bài chưa đạt kiểm tra – các nhóm này sẽ dùng bài gốc (spintax). Tiếp tục?')) return;
      // giữ bài AI mới vào kho biến thể của bài mẫu để lần sau dùng lại (tiết kiệm hạn mức)
      let newPool = null;
      if (fresh.length && tplSel) {
        newPool = (tplSel.variants || []).slice();
        fresh.forEach(function (t) { if (newPool.indexOf(t) < 0) newPool.push(t); });
        newPool = newPool.slice(-100);
      }
      sendGroups = queue.map(function (q) { return q.group; });
      const u = S.review.usage || {};
      extraCfg = { assigned: assigned, newPool: newPool, aiStats: { calls: u.calls || 0, tokens: u.totalTokens || 0, fallback: fails } };
    }
    if (sch) {
      await save({ settings: S.settings });
      const tplName = S.settings.postKind === 'daily' ? 'Bài theo ngày' : ((tplSel && tplSel.name) || 'bài mẫu');
      const isAi = S.settings.contentSource === 'ai';
      const config = {
        templateId: S.settings.lastTemplateId, postKind: S.settings.postKind, dailyDate: S.dp.date, cycleMode: S.settings.cycleMode,
        groups: sendGroups, delayMin: S.settings.delayMin, delayMax: S.settings.delayMax, mode: S.settings.mode,
        shuffle: S.settings.shuffle, maxGroups: S.settings.maxGroups, contentSource: S.settings.contentSource,
        listIds: (S.settings.selectedListIds || []).slice(0, 50)
      };
      // bài AI: lịch chụp lại đúng các bài đã duyệt (cùng đường "assigned" như khi đăng ngay) -> tới giờ không gọi AI lại
      if (isAi) { config.assigned = extraCfg.assigned; config.aiStats = extraCfg.aiStats; }
      const review = S.review;
      if (isAi) closeReviewDlg();
      const done = window.FBGPSched.create({
        label: 'Đăng “' + tplName + '” vào ' + n + ' nhóm' + (isAi ? ' (bài AI đã duyệt)' : ''),
        msg: { type: 'START', config: config },
        onceOnly: isAi
      });
      if (isAi && done && done.then) {
        done.then(async function (saved) {
          if (!saved) {
            // huỷ hộp hẹn giờ -> quay lại hộp duyệt (bài vẫn giữ nguyên)
            if (S.review === review && reviewValid(currentTpl(), aiQueue())) openReviewDlg(true);
            return;
          }
          if (S.review === review) S.review = null;
          await save(withNewPool(tplSel, extraCfg.newPool, {}));
          renderAiCampaign();
        }).catch(function (err) { toast(err.message, true); });
      }
      return;
    }
    const modeTxt = S.settings.mode === 'auto' ? 'TỰ ĐỘNG bấm Đăng' : 'BÁN TỰ ĐỘNG (bạn tự bấm Đăng)';
    if (!S.skipStartConfirm && !confirm('Bắt đầu đăng vào ' + n + ' nhóm, chế độ ' + modeTxt + ', ' + (PUI() ? PUI().postWaitText() : 'chờ ' + S.settings.delayMin + '–' + S.settings.delayMax + ' giây giữa các nhóm') +
      '?\n\nExtension sẽ mở 1 CỬA SỔ Facebook riêng (không chiếm màn hình) – bạn vẫn dùng Chrome bình thường. ' +
      'Đừng đóng hoặc thu nhỏ cửa sổ đó, đừng đăng xuất Facebook và đừng để máy ngủ trong lúc chạy.')) return;
    const toSave = withNewPool(tplSel, extraCfg.newPool, { settings: S.settings });
    // chặn bấm lần hai: đặt cờ đồng bộ trước mọi await
    S.starting = true;
    $('#cpStart').disabled = true;
    $('#cpApproveStart').disabled = true;
    try {
      await save(toSave);
      await send('START', {
        config: {
          templateId: S.settings.lastTemplateId,
          postKind: S.settings.postKind,
          dailyDate: S.dp.date,
          cycleMode: S.settings.cycleMode,
          groups: sendGroups,
          delayMin: S.settings.delayMin,
          delayMax: S.settings.delayMax,
          mode: S.settings.mode,
          shuffle: S.settings.shuffle,
          maxGroups: S.settings.maxGroups,
          contentSource: S.settings.contentSource,
          assigned: extraCfg.assigned,
          aiStats: extraCfg.aiStats
        }
      });
      if (S.settings.contentSource === 'ai') { S.review = null; closeReviewDlg(); }
      toast('Đã bắt đầu chiến dịch');
    } catch (err) {
      toast(err.message, true);
    } finally {
      S.starting = false;
      $('#cpStart').disabled = isRunActive();
      $('#cpApproveStart').disabled = false;
      renderAiCampaign();
    }
    }, 'Đang bắt đầu…');
  });

  const RUN_BTN_LABEL = { PAUSE: 'Đang tạm dừng…', RESUME: 'Đang tiếp tục…', SKIP: 'Đang bỏ qua…', STOP: 'Đang dừng…', OPEN_POST_TAB: 'Đang mở tab…', CLEAR_RUN: 'Đang xoá bảng…' };
  function bindRunBtn(sel, type, confirmMsg) {
    $(sel).addEventListener('click', function () {
      if (confirmMsg && !confirm(confirmMsg)) return;
      const b = this;
      busy(b, function () { return send(type); }, { label: RUN_BTN_LABEL[type] || 'Đang xử lý…' });
    });
  }
  bindRunBtn('#runPause', 'PAUSE');
  bindRunBtn('#runResume', 'RESUME');
  bindRunBtn('#runSkip', 'SKIP');
  bindRunBtn('#runStop', 'STOP', 'Dừng hẳn chiến dịch? Các nhóm chưa đăng sẽ bị huỷ.');
  bindRunBtn('#runTab', 'OPEN_POST_TAB');
  bindRunBtn('#runClear', 'CLEAR_RUN');
  $('#runGoto').addEventListener('click', function () { showTab('campaign'); });
  /** Văn bản nhật ký chẩn đoán (diagLog trong chrome.storage.local) để người dùng gửi khi báo lỗi. */
  function diagText(log, run) {
    const v = chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '';
    const head = ['Tiện ích FB v' + v + ' · ' + new Date().toISOString() + ' · ' + navigator.userAgent];
    if (run) {
      head.push('runState: ' + JSON.stringify({ status: run.status, phase: run.phase, tabId: run.tabId, windowId: run.windowId,
        groupId: run.groupId, ownedTabs: run.ownedTabs, current: run.current, note: run.note, notes: run.notes,
        items: (run.items || []).map(function (i) { return i.status; }).join(',') }));
    }
    head.push('--- nhật ký (' + log.length + ' dòng, mới nhất ở cuối) ---');
    return head.concat(log.map(function (e) {
      const d = Object.assign({}, e); delete d.t; delete d.type;
      return new Date(e.t).toISOString() + ' ' + e.type + ' ' + JSON.stringify(d);
    })).join('\n');
  }
  $('#runDiag').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    try {
      const r = await chrome.storage.local.get(['diagLog', 'runState']);
      copyText(diagText(Array.isArray(r.diagLog) ? r.diagLog : [], r.runState || null));
    } catch (err) { toast('Không đọc được nhật ký: ' + err.message, true); }
    }, 'Đang đọc nhật ký…');
  });

  const RUN_STATUS = { running: 'Đang chạy', paused: 'Tạm dừng', stopped: 'Đã dừng', done: 'Hoàn tất' };

  function renderRun() {
    const s = S.runState;
    const active = isRunActive();
    $('#navRunBadge').classList.toggle('hidden', !(s && s.status === 'running'));
    $('#runPause').disabled = !(s && s.status === 'running');
    $('#runResume').disabled = !(s && s.status === 'paused');
    $('#runStop').disabled = !active;
    $('#runSkip').disabled = !(s && s.token);
    $('#runClear').disabled = !s || active;
    $('#cpStart').disabled = active;
    const pill = $('#runStatus');
    $('#campRun').classList.toggle('hidden', !s);
    if (!s) {
      pill.textContent = 'Chưa chạy';
      pill.className = 'status-pill';
      $('#runInfo').textContent = 'Chưa có chiến dịch nào.';
      $('#runBar').style.width = '0';
      $('#runCounters').innerHTML = '';
      $('#runTable').innerHTML = '';
      renderToday();
      return;
    }
    pill.textContent = RUN_STATUS[s.status] || s.status;
    pill.className = 'status-pill ' + s.status;

    const counts = {};
    s.items.forEach(function (i) { counts[i.status] = (counts[i.status] || 0) + 1; });
    const done = s.items.filter(function (i) { return i.status !== 'pending' && i.status !== 'posting'; }).length;
    $('#runBar').style.width = (s.items.length ? Math.round(done * 100 / s.items.length) : 0) + '%';
    $('#campRun').dataset.status = s.status;
    $('#runStep').innerHTML = runStepHtml(s, done);
    $('#runCounters').innerHTML = Object.keys(C.STATUS_LABELS).filter(function (k) { return counts[k]; }).map(function (k) {
      return '<span class="count-badge">' + badge(k) + '<b>' + counts[k] + '</b></span>';
    }).join('');
    renderRunInfo();

    const nextIdx = s.phase === 'waiting' ? s.items.findIndex(function (i) { return i.status === 'pending'; }) : -1;
    const names = groupNames();
    $('#runTable').innerHTML = s.items.map(function (it, i) {
      return runRowHtml(it, i, names, { current: (s.current === i && s.token) || i === nextIdx, next: i === nextIdx });
    }).join('');
    renderWait();
    renderPendingBox(s);
    renderRemaining();
    renderToday();
    if (S.ready) renderCycleInfo();
  }

  /** Dòng tóm tắt ở thanh đáy: "Đang đăng “Nhóm A” 3/10", "Nghỉ trước “Nhóm B” 3/10", "Xong 10/10". */
  function runStepHtml(s, done) {
    const n = '<span class="runbar-n">' + done + '/' + s.items.length + '</span>';
    const names = groupNames();
    const nm = function (it) { return it ? (it.note || names[String(it.id || '').toLowerCase()] || it.id) : ''; };
    const kind = 'Đăng bài';
    if (s.status === 'done') return '<b>' + kind + '</b> xong ' + n;
    if (s.status === 'stopped') return '<b>' + kind + '</b> đã dừng ' + n;
    if (s.status === 'paused') return '<b>Tạm dừng</b> đăng bài ' + n;
    const cur = s.items[s.current];
    if (s.phase !== 'waiting' && cur && cur.status === 'posting') return '<b>Đang đăng</b> “' + esc(nm(cur)) + '” ' + n;
    const next = s.items.find(function (i) { return i.status === 'pending'; });
    return '<b>Nghỉ</b> trước ' + (next ? '“' + esc(nm(next)) + '”' : 'nhóm tiếp theo') + ' ' + n;
  }
  /** Tên nhóm theo ghi chú trong các danh sách (cho lượt chạy cũ không lưu ghi chú). */
  function groupNames() {
    const m = Object.create(null);
    S.groupLists.forEach(function (l) {
      (l.groups || []).forEach(function (g) { const k = C.groupKey(g); if (k && g.note && !m[k]) m[k] = g.note; });
    });
    return m;
  }
  function timeHtml(ts) {
    if (!ts) return '<span class="t-none">—</span>';
    const full = C.formatTime(ts); // HH:mm:ss dd/mm/yyyy
    const sameDay = C.localDate(ts) === C.localDate();
    const sameYear = new Date(ts).getFullYear() === new Date().getFullYear();
    return '<span class="t" title="' + esc(full) + '"><span class="t-hm">' + esc(full.slice(0, 5)) + '</span>' +
      (sameDay ? '' : '<span class="t-date">' + esc(full.slice(9, sameYear ? 14 : 19)) + '</span>') + '</span>';
  }
  function errHtml(text) {
    if (!text) return '';
    return '<details class="err-detail"><summary title="' + esc(text) + '">' + esc(text) + '</summary></details>';
  }
  function groupCellHtml(it, names) {
    const k = String(it.id || '').toLowerCase();
    const name = it.note || names[k] || '';
    return '<a class="g-name" href="' + esc(it.url) + '" target="_blank" rel="noopener" title="' + esc(it.url) + '">' + esc(name || it.id) + '</a>' +
      (name ? '<div class="g-id">' + esc(it.id) + '</div>' : '');
  }
  function runRowHtml(it, i, names, o) {
    o = o || {};
    return '<tr class="st-row st-row--' + esc(it.status) + (o.current ? ' current' : '') + '">' +
      '<td class="c-idx">' + (i + 1) + '</td>' +
      '<td class="c-group">' + groupCellHtml(it, names) + '</td>' +
      '<td class="c-status">' + badge(it.status) + (o.next ? '<div class="row-wait" data-row-wait="1"></div>' : '') +
      '<div class="c-src">' + srcHtml(it) + '</div></td>' +
      '<td class="c-time">' + timeHtml(it.time) + '</td>' +
      '<td class="c-err">' + errHtml(it.error || '') + '</td></tr>';
  }

  /** Danh sách nhóm của 1 lượt chạy (lượt cũ chưa lưu listIds -> suy ra từ các danh sách chứa nhóm). */
  function runListIds(s) {
    const ids = [];
    const idx = C.groupListIndex(S.groupLists, null);
    (s && s.items || []).forEach(function (it) {
      let l = (it.listIds || []).filter(function (id) { return S.groupLists.some(function (x) { return x.id === id; }); });
      // lượt cũ: theo tên danh sách đã lưu trong lượt, nếu không có thì theo danh sách chứa nhóm
      if (!l.length && it.list) l = S.groupLists.filter(function (x) { return x.name === it.list; }).map(function (x) { return x.id; });
      if (!l.length) l = (idx[String(it.id || '').toLowerCase()] || []).map(function (x) { return x.id; });
      l.forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    });
    return ids;
  }
  /** Nhóm còn lại (chưa đăng trong chu kỳ) của các danh sách đã dùng ở lượt chạy. */
  function runRemainingGroups(s) {
    const listIds = runListIds(s);
    const mode = (s && s.config && s.config.cycleMode) || S.settings.cycleMode;
    const seen = Object.create(null);
    const out = [];
    listIds.forEach(function (lid) {
      const l = S.groupLists.find(function (x) { return x.id === lid; });
      const posted = C.cyclePostedSet(S.cycles, lid, mode, Date.now());
      ((l && l.groups) || []).forEach(function (g) {
        const k = C.groupKey(g);
        if (!k || seen[k]) return;
        seen[k] = true;
        const done = listIds.some(function (x) { return !!C.cyclePostedSet(S.cycles, x, mode, Date.now())[k]; }) || !!posted[k];
        if (!done) out.push(Object.assign({}, g, { list: l.name }));
      });
    });
    return { listIds: listIds, groups: out };
  }
  function renderRemaining() {
    const box = $('#runRemaining');
    if (!box) return;
    const s = S.runState;
    const show = s && (s.status === 'done' || s.status === 'stopped') && !isRunActive();
    const rem = show ? runRemainingGroups(s) : { groups: [] };
    box.classList.toggle('hidden', !rem.groups.length);
    if (!rem.groups.length) return;
    $('#runRemainingCount').textContent = '(' + rem.groups.length + ')';
    const cyc = ((s.config && s.config.cycleMode) || S.settings.cycleMode) === 'all' ? 'trong chu kỳ' : 'hôm nay';
    $('#runRemainingSub').textContent = 'chưa đăng ' + cyc;
    S.remainingListIds = rem.listIds;
    $('#runRemainingList').innerHTML = rem.groups.map(function (g) {
      return '<li><a href="' + esc(g.url) + '" target="_blank" rel="noopener">' + esc(g.note || g.id) + '</a>' +
        (g.note ? '<span class="g-id">' + esc(g.id) + '</span>' : '') + '<span class="remaining-list-name">' + esc(g.list) + '</span></li>';
    }).join('');
  }
  $('#runContinue').addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    continueRemaining(S.remainingListIds);
  });

  /** Thanh đếm ngược khoảng chờ giữa 2 nhóm: "Chờ 87s / 142s trước nhóm tiếp theo". */
  function renderWait() {
    const box = $('#runWait');
    if (!box) return;
    const w = C.waitProgress(S.runState, Date.now());
    box.classList.toggle('hidden', !w);
    if (!w) return;
    box.classList.toggle('paused', w.paused);
    const label = C.waitLabel(w);
    box.querySelector('.run-wait-label').textContent = '⏳ ' + label;
    box.querySelector('.run-wait-bar').style.width = Math.round(w.frac * 100) + '%';
    box.setAttribute('aria-valuenow', String(Math.round(w.frac * 100)));
    box.setAttribute('aria-valuetext', label);
    const rw = $('#runTable [data-row-wait]');
    if (rw) rw.textContent = (w.paused ? '⏸ ' : '⏳ ') + w.remainSec + 's';
  }

  function pendingHtml(list, idAttr) {
    const names = groupNames();
    return '<h3><span><svg class="i" aria-hidden="true"><use href="#i-clock"/></svg>Nhóm chờ duyệt (' + list.length + ')</span>' +
      '<button type="button" class="btn small" data-copy-pending="' + esc(idAttr) + '"><svg class="i" aria-hidden="true"><use href="#i-copy"/></svg>Sao chép</button></h3>' +
      '<ol class="pending-list">' + list.map(function (g) {
        const nm = g.note || names[String(g.id || '').toLowerCase()] || '';
        return '<li><a href="' + esc(g.url) + '" target="_blank" rel="noopener">' + esc(nm || g.id) + '</a>' +
          (nm ? ' <span class="muted small">' + esc(g.id) + '</span>' : '') +
          ' <span class="muted small">· ' + esc(C.formatTime(g.time)) + '</span></li>';
      }).join('') + '</ol>';
  }
  function renderPendingBox(s) {
    const box = $('#runPending');
    if (!box) return;
    const list = s && (s.status === 'done' || s.status === 'stopped') ? C.pendingGroups(s.items) : [];
    box.classList.toggle('hidden', !list.length);
    box.innerHTML = list.length ? pendingHtml(list, 'run') : '';
  }
  function copyText(text) {
    const done = function () { toast('Đã sao chép ' + text.split('\n').length + ' dòng'); };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Không sao chép được', true); }
      ta.remove();
    }
  }
  document.addEventListener('click', function (e) {
    const b = e.target.closest && e.target.closest('[data-copy-pending]');
    if (!b) return;
    e.preventDefault();
    const key = b.getAttribute('data-copy-pending');
    const items = key === 'run' ? (S.runState ? S.runState.items : []) : ((S.history[+key] || {}).items || []);
    copyText(C.pendingSummaryText(C.pendingGroups(items)));
  });

  const SOURCE_LABELS = { spintax: 'Bài gốc (spintax)', variants: 'Biến thể đã lưu (xoay vòng)', ai: 'AI tạo theo số nhóm' };
  function srcHtml(it) {
    let label = it.source || '';
    if (!label && it.variantIdx != null) label = 'Biến thể #' + (it.variantIdx + 1);
    if (!label && it.preSource) label = it.preText ? it.preSource : 'Bài gốc (spintax)';
    return '<span class="src" title="' + esc(it.text || '') + '">' + esc(label) + '</span>' +
      (it.sourceNote ? '<div class="src-note" title="' + esc(it.sourceNote) + '">' + esc(it.sourceNote) + '</div>' : '');
  }

  function renderRunInfo() {
    const s = S.runState;
    if (!s) return;
    const parts = [];
    parts.push('Bài mẫu: <b>' + esc(s.config.templateName) + '</b> · ' + (s.config.mode === 'auto' ? 'Tự động' : 'Bán tự động') +
      (s.pacing ? ' · nhịp: <b>' + esc(s.pacing.label) + '</b>' : ' · chờ ' + s.config.delayMin + '–' + s.config.delayMax + 's') +
      ' · Nội dung: ' + esc(SOURCE_LABELS[s.config.contentSource || 'spintax']) +
      '');
    parts.push('Bắt đầu: ' + esc(C.formatTime(s.startedAt)) + (s.endedAt ? ' · Kết thúc: ' + esc(C.formatTime(s.endedAt)) : ''));
    if (s.status === 'running' || s.status === 'paused') {
      if (s.phase === 'waiting' && s.nextAt) {
        const sec = Math.max(0, Math.round((s.nextAt - Date.now()) / 1000));
        const wk = s.waitKind && s.waitKind !== 'gap' ? C.waitLabel(C.waitProgress(s, Date.now())) : '';
        parts.push(s.status === 'paused' ? '⏸ Đang tạm dừng' : (wk ? '⏳ ' + esc(wk) : '⏳ Nhóm tiếp theo sau <b>' + sec + ' giây</b>'));
        void sec;
      } else if (s.phase === 'navigating') parts.push('🌐 Đang mở trang nhóm…');
      else if (s.phase === 'posting') parts.push(s.config.mode === 'semi' ? '✋ Chờ bạn kiểm tra & bấm Đăng trên tab Facebook' : '✍️ Đang điền & đăng bài…');
      else if (s.status === 'paused') parts.push('⏸ Đang tạm dừng');
    }
    // chỉ hiện ghi chú còn hiệu lực: ghi chú tạm dừng (vàng, kèm giờ) tự ẩn khi chạy tiếp; dữ liệu cũ (chuỗi ' | ') được tách & bỏ trùng
    C.runNotes(s).forEach(function (n) {
      if (n.kind === 'pause') {
        parts.push('<span class="run-note run-note--pause" role="status" data-code="' + esc(n.code) + '">⏸ ' + esc(n.text) +
          (n.at ? ' <time class="run-note-time">(' + esc(C.formatTime(n.at)) + ')</time>' : '') + '</span>');
      } else parts.push('<span class="err run-note run-note--error">' + esc(n.text) + '</span>');
    });
    if (s.windowMinimized && (s.status === 'running' || s.status === 'paused')) {
      parts.push('<span class="run-warn run-warn--minimized" role="alert">⚠️ Đừng thu nhỏ cửa sổ đăng bài – Chrome sẽ làm chậm/treo trang khi cửa sổ bị thu nhỏ. ' +
        'Bấm “↗ Xem tab đăng bài” để mở lại (có thể để cửa sổ đó phía sau cửa sổ khác).</span>');
    }
    $('#runInfo').innerHTML = parts.join('<br>');
  }
  every(function () { if (S.runState && S.runState.phase === 'waiting') { renderRunInfo(); renderWait(); } }, 1000);
  // hỏi background kiểm tra cửa sổ đăng bài có bị thu nhỏ không
  function checkPostWindow() { if (isRunActive()) send('CHECK_WINDOW').catch(function () {}); }
  every(checkPostWindow, 5000);   // chỉ khi trang đang hiện (background tự theo dõi cửa sổ qua sự kiện)
  window.addEventListener('focus', checkPostWindow);


  function isToday(ts) {
    if (!ts) return false;
    const d = new Date(ts); const n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }
  function todayPosted() {
    let n = 0;
    const count = function (items) {
      items.forEach(function (i) { if ((i.status === 'success' || i.status === 'pending_approval') && isToday(i.time)) n++; });
    };
    const runIds = Object.create(null);
    S.history.forEach(function (h) { runIds[h.runId] = 1; count(h.items || []); });
    if (S.runState && !runIds[S.runState.runId]) count(S.runState.items || []);
    return n;
  }
  function renderToday() {
    $('#todayCount').innerHTML = 'Hôm nay đã đăng: <b>' + todayPosted() + '</b> nhóm';
  }

  // ============================================================ LỊCH SỬ
  function renderHistory() {
    const box = $('#histList');
    if (!S.history.length) { box.innerHTML = '<div class="empty">Chưa có lịch sử.</div>'; return; }
    const filter = $('#histFilter') ? $('#histFilter').value : '';
    const names = groupNames();
    const html = S.history.map(function (h, idx) {
      if (filter && !h.items.some(function (i) { return i.status === filter; })) return '';
      const shown = filter ? h.items.filter(function (i) { return i.status === filter; }) : h.items;
      const pend = C.pendingGroups(h.items);
      const c = {};
      h.items.forEach(function (i) { c[i.status] = (c[i.status] || 0) + 1; });
      return '<details class="hist-run"><summary>' +
        '<span class="hist-when">' + esc(C.formatTime(h.startedAt).slice(0, 5)) + ' <span class="muted">' + esc(C.formatTime(h.startedAt).slice(9)) + '</span></span>' +
        '<span class="hist-name">' + esc(h.templateName) + '</span>' +
        '<span class="muted small">' + (h.mode === 'auto' ? 'Tự động' : 'Bán tự động') + ' · ' + h.items.length + ' nhóm · ' +
        esc(SOURCE_LABELS[h.contentSource || 'spintax']) + '</span>' +
        '<span class="hist-counts">' + Object.keys(c).map(function (k) { return '<span class="count-badge">' + badge(k) + '<b>' + c[k] + '</b></span>'; }).join('') + '</span>' +
        (h.note ? '<span class="err small">' + esc(h.note) + '</span>' : '') +
        '<button class="btn small ghost" data-csv="' + idx + '"><svg class="i" aria-hidden="true"><use href="#i-down"/></svg>CSV</button>' +
        '</summary>' + (pend.length ? '<div class="pending-box">' + pendingHtml(pend, String(idx)) + '</div>' : '') +
        '<div class="table-wrap">' +
        '<table class="table data-table"><thead><tr><th class="c-idx">#</th><th class="c-group">Nhóm</th><th class="c-status">Trạng thái · nguồn</th><th class="c-time">Thời gian</th><th class="c-err">Lỗi</th></tr></thead><tbody>' +
        shown.map(function (it, i) { return runRowHtml(it, i, names); }).join('') + '</tbody></table></div></details>';
    }).join('');
    box.innerHTML = html || '<div class="hist-filter-empty">Không có lượt nào có nhóm “' + esc(C.STATUS_LABELS[filter] || filter) + '”.</div>';
  }
  if ($('#histFilter')) $('#histFilter').addEventListener('change', renderHistory);
  function historyCsv(runs) {
    const rows = [['Lượt', 'Bắt đầu lượt', 'Bài mẫu', 'Chế độ', 'Nhóm (ID)', 'URL', 'Ghi chú', 'Danh sách', 'Trạng thái', 'Thời gian', 'Lỗi',
      'Nguồn nội dung', 'Ghi chú nguồn', 'Nội dung đã đăng']];
    runs.forEach(function (h) {
      h.items.forEach(function (it) {
        rows.push([h.runId, C.formatTime(h.startedAt), h.templateName, h.mode === 'auto' ? 'Tự động' : 'Bán tự động',
          it.id, it.url, it.note, it.list, C.STATUS_LABELS[it.status] || it.status, C.formatTime(it.time), it.error,
          it.source || SOURCE_LABELS[h.contentSource || 'spintax'], it.sourceNote || '', it.text || '']);
      });
    });
    return C.toCSV(rows);
  }
  $('#histList').addEventListener('click', function (e) {
    const b = e.target.closest('button[data-csv]');
    if (!b) return;
    e.preventDefault();
    const h = S.history[+b.dataset.csv];
    download('lich-su-' + stamp() + '.csv', historyCsv([h]), 'text/csv;charset=utf-8');
  });
  $('#histCsv').addEventListener('click', function () {
    if (!S.history.length) { toast('Chưa có lịch sử', true); return; }
    download('lich-su-dang-bai-' + stamp() + '.csv', historyCsv(S.history), 'text/csv;charset=utf-8');
  });
  $('#histClear').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    if (!confirm('Xoá toàn bộ lịch sử?')) return;
    S.history = [];
    await save({ history: [] });
    renderHistory();
    renderToday();
    }, 'Đang xoá…');
  });

  // ============================================================ SAO LƯU
  // Dấu định dạng file sao lưu: giữ 'fb-group-poster' khi xuất (bản cũ vẫn nhập được), nhận cả 'tien-ich-fb' khi nhập.
  const BACKUP_APPS = ['fb-group-poster', 'tien-ich-fb'];
  $('#bkExport').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    try {
      const images = await DB.getAllImages();
      const data = {
        app: 'fb-group-poster',
        version: 1,
        exportedAt: new Date().toISOString(),
        templates: S.templates,
        groupLists: S.groupLists,
        settings: S.settings,
        aiSettings: { baseUrl: S.aiSettings.baseUrl || '', model: S.aiSettings.model || '', timeoutSec: S.aiSettings.timeoutSec || AI.DEFAULT_TIMEOUT_SEC }, // KHÔNG bao giờ chứa API key
        history: S.history,
        dailyPosts: S.dailyPosts,
        pacing: (await chrome.storage.local.get('pacing')).pacing || null,
        schedules: (await chrome.storage.local.get('schedules')).schedules || [],   // v1.9.0 – nhập lại sẽ ở trạng thái tắt
        images: images
      };
      download('tien-ich-fb-backup-' + stamp() + '.json', JSON.stringify(data), 'application/json');
      $('#bkInfo').textContent = 'Đã xuất ' + S.templates.length + ' bài mẫu, ' + images.length + ' ảnh, ' + S.groupLists.length + ' danh sách nhóm, ' + S.history.length + ' lượt lịch sử' +
        (data.schedules.length ? ', ' + data.schedules.length + ' lịch chạy' : '') + '.';
    } catch (err) { toast('Lỗi xuất: ' + err.message, true); }
    }, 'Đang xuất dữ liệu…');
  });

  // dung lượng: chrome.storage.local + IndexedDB (ảnh) – chỉ tính khi mở mục Sao lưu
  function fmtBytes(n) {
    if (n == null || !isFinite(n)) return '?';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
  }
  async function storageUsage() {
    let local = null; let idb = null;
    try { if (chrome.storage.local.getBytesInUse) local = await chrome.storage.local.getBytesInUse(null); } catch (e) { /* */ }
    try { if (navigator.storage && navigator.storage.estimate) idb = (await navigator.storage.estimate()).usage; } catch (e) { /* */ }
    return { local: local, idb: idb };
  }
  async function renderUsage(u) {
    const el = $('#bkUsage'); if (!el) return;
    u = u || await storageUsage();
    el.textContent = 'Dữ liệu ' + fmtBytes(u.local) + (u.idb != null ? ' · ảnh ' + fmtBytes(u.idb) : '');
  }
  document.addEventListener('fbgp:tab', function (e) { if (e.detail === 'backup') renderUsage().catch(function () {}); });
  $('#bkClean').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
      const before = await storageUsage();
      const r = await send('FBGP_CLEANUP');
      if (r && r.skipped === 'running') { toast('Đang có lượt chạy – hãy đợi lượt chạy xong rồi dọn dẹp', true); return; }
      const after = await storageUsage();
      await renderUsage(after);
      const freed = Math.max(0, (before.local || 0) - (after.local || 0)) + Math.max(0, (before.idb || 0) - (after.idb || 0));
      toast(freed > 1024 || (r && r.images) ? 'Đã dọn ' + fmtBytes(freed) + (r && r.images ? ' (' + r.images + ' ảnh không dùng)' : '') : 'Đã dọn dẹp – không có gì thừa');
    }, { label: 'Đang dọn dẹp…', short: 'Đang dọn…' });
  });

  $('#bkImport').addEventListener('change', function (e) {
    const __b = null;
    busy(__b, async function () {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || BACKUP_APPS.indexOf(data.app) < 0 || !Array.isArray(data.templates) || !Array.isArray(data.groupLists)) {
        throw new Error('File không đúng định dạng sao lưu của Tiện ích FB');
      }
      if (isRunActive()) throw new Error('Hãy dừng chiến dịch đang chạy trước khi nhập');
      if (!confirm('Nhập sẽ THAY THẾ toàn bộ dữ liệu hiện có bằng: ' + data.templates.length + ' bài mẫu, ' +
        (data.images || []).length + ' ảnh, ' + data.groupLists.length + ' danh sách nhóm. Tiếp tục?')) return;
      const images = (data.images || []).filter(function (i) { return i && i.id && typeof i.dataUrl === 'string'; });
      await DB.clearImages();
      if (images.length) await DB.putImages(images);
      S.templates = data.templates;
      S.groupLists = C.migrateGroupLists(data.groupLists).lists;
      S.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
      S.history = Array.isArray(data.history) ? data.history : [];
      S.dailyPosts = (data.dailyPosts && typeof data.dailyPosts === 'object') ? data.dailyPosts : {};
      const upd = { templates: S.templates, groupLists: S.groupLists, settings: S.settings, history: S.history, dailyPosts: S.dailyPosts };
      if (data.pacing && typeof data.pacing === 'object' && data.pacing.v) upd.pacing = data.pacing;
      if (data.aiSettings && typeof data.aiSettings.model === 'string') {
        // chỉ lấy địa chỉ, model, thời gian chờ – bỏ qua mọi trường khác (vd key) nếu có
        const mi = AI.migrateSettings({ baseUrl: typeof data.aiSettings.baseUrl === 'string' ? data.aiSettings.baseUrl : '', model: data.aiSettings.model,
          timeoutSec: Number(data.aiSettings.timeoutSec) || AI.DEFAULT_TIMEOUT_SEC, provider: data.aiSettings.baseUrl ? 'omniroute' : '' });
        S.aiSettings = mi.settings;
        upd.aiSettings = S.aiSettings;
      }
      await save(upd);
      // lịch chạy: nhập qua service worker, mọi lịch về trạng thái TẮT để không tự chạy bất ngờ
      let schN = 0;
      if (Array.isArray(data.schedules)) { try { schN = await send('SCHED_IMPORT', { list: data.schedules }); } catch (e) { console.warn('[FBGP] nhập lịch', e); } }
      S.tplEdit = null; S.glEditId = null;
      closeTemplateEditor(); closeGroupList();
      await dpOpen(S.dp.date).catch(function () {});
      renderAll();
      $('#bkInfo').textContent = 'Đã nhập thành công.' + (schN ? ' ' + schN + ' lịch chạy đang tắt – bật lại ở mục “Lịch chạy”.' : '');
      toast('Đã nhập dữ liệu');
    } catch (err) { toast('Lỗi nhập: ' + err.message, true); }
    }, 'Đang nhập dữ liệu…');
  });

  // ============================================================ CÀI ĐẶT AI
  function aiStatus(msg, kind) {
    const el = $('#aiStatus');
    el.textContent = msg;
    el.className = 'hint ai-status' + (kind ? ' ' + kind : '');
  }
  function renderAiSettings() {
    $('#aiBase').value = S.aiSettings.baseUrl || AI.DEFAULT_BASE;
    $('#aiKey').value = S.aiKey;
    $('#aiModel').value = S.aiSettings.model || '';
    $('#aiTimeout').value = String(S.aiSettings.timeoutSec || AI.DEFAULT_TIMEOUT_SEC);
    const ms = S.aiSettings.models || [];
    $('#aiModelList').innerHTML = [AI.DEFAULT_MODEL, 'auto'].concat(ms.filter(function (m) { return m !== 'auto' && m !== AI.DEFAULT_MODEL; })).map(function (m) { return '<option value="' + esc(m) + '"></option>'; }).join('');
    if (S.aiSettings.model && S.aiSettings.model !== AI.DEFAULT_MODEL) $('details.adv', $('#tab-ai')).open = true;
  }
  /** Đọc form; địa chỉ được chuẩn hoá (bỏ "/" cuối, thêm /v1). Ném lỗi nếu địa chỉ sai. */
  function readAiForm() {
    const base = AI.normalizeBaseUrl($('#aiBase').value);
    const t = Math.round(Number($('#aiTimeout').value));
    return { baseUrl: base, key: $('#aiKey').value.trim(), model: $('#aiModel').value.trim(), timeoutSec: t >= 10 && t <= 600 ? t : AI.DEFAULT_TIMEOUT_SEC };
  }
  async function saveAiSettings(models) {
    const f = readAiForm();
    $('#aiBase').value = f.baseUrl;
    S.aiKey = f.key;
    S.aiSettings = Object.assign({}, S.aiSettings, { baseUrl: f.baseUrl, model: f.model, timeoutSec: f.timeoutSec, provider: 'omniroute' });
    if (models) S.aiSettings.models = models.slice(0, 300);
    const o = {};
    o[AI.KEY_STORAGE] = S.aiKey;
    o[AI.SETTINGS_STORAGE] = S.aiSettings;
    await save(o);
    return f;
  }
  /** Xin quyền truy cập địa chỉ OmniRoute (localhost hoặc tên miền riêng). Phải gọi ngay trong lúc bấm nút. */
  function askOrigin() {
    let pattern;
    try { pattern = AI.originPattern($('#aiBase').value); } catch (e) { return Promise.resolve({ ok: false, error: e.message }); }
    if (!chrome.permissions || !chrome.permissions.request) return Promise.resolve({ ok: true });
    return new Promise(function (resolve) {
      try {
        chrome.permissions.request({ origins: [pattern] }, function (granted) {
          const le = chrome.runtime.lastError;
          resolve(granted ? { ok: true } : { ok: false, error: 'Chưa được cấp quyền truy cập ' + pattern.replace('/*', '') + (le ? ' (' + le.message + ')' : '') + '. Tiện ích cần quyền này để gọi OmniRoute – bấm lại và chọn “Cho phép”.' });
        });
      } catch (e) { resolve({ ok: true }); }
    });
  }
  $('#aiKeyToggle').addEventListener('click', function () {
    const k = $('#aiKey');
    const show = k.type === 'password';
    k.type = show ? 'text' : 'password';
    this.innerHTML = show ? ico('eye-off') + 'Ẩn' : ico('eye') + 'Hiện';
  });
  $('#aiLoadModels').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const btn = __b;
    const perm = askOrigin();
    btn.disabled = true;
    try {
      const pr = await perm; if (!pr.ok) throw new Error(pr.error);
      const f = readAiForm();
      aiStatus('⏳ Đang tải danh sách model từ ' + f.baseUrl + '…');
      const models = await AI.listModels({ baseUrl: f.baseUrl, apiKey: f.key, timeoutSec: f.timeoutSec });
      const names = models.map(function (m) { return m.name; });
      $('#aiModelList').innerHTML = [AI.DEFAULT_MODEL, 'auto'].concat(names.filter(function (m) { return m !== 'auto' && m !== AI.DEFAULT_MODEL; })).map(function (m) { return '<option value="' + esc(m) + '"></option>'; }).join('');
      await saveAiSettings(names);
      aiStatus('✅ Tìm thấy ' + models.length + ' model/combo – gõ vào ô để chọn. Đang dùng: ' + (f.model || AI.DEFAULT_MODEL + ' (mặc định)') + '.', 'ok');
    } catch (err) {
      aiStatus('❌ ' + err.message, 'bad');
    } finally { btn.disabled = false; }
    }, 'Đang tải danh sách model…');
  });
  $('#aiTest').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const btn = __b;
    const perm = askOrigin();
    btn.disabled = true;
    try {
      const pr = await perm; if (!pr.ok) throw new Error(pr.error);
      const f = readAiForm();
      aiStatus('⏳ Đang kiểm tra ' + f.baseUrl + '…');
      const r = await AI.testConnection({ baseUrl: f.baseUrl, apiKey: f.key, model: f.model, timeoutSec: f.timeoutSec });
      await saveAiSettings();
      aiStatus('✅ Kết nối OK – ' + (f.model ? '“' + r.model + '”' : AI.DEFAULT_MODEL + ' (mặc định)') + ' trả lời “' + r.reply + '”. Đã lưu cài đặt.', 'ok');
    } catch (err) {
      aiStatus('❌ ' + err.message, 'bad');
    } finally { btn.disabled = false; }
    }, 'Đang kiểm tra kết nối…');
  });
  $('#aiSaveSettings').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    const perm = askOrigin();
    try {
      const pr = await perm;
      await saveAiSettings();
      if (!pr.ok) { aiStatus('⚠️ Đã lưu, nhưng ' + pr.error, 'bad'); return; }
      aiStatus('✅ Đã lưu cài đặt AI · model: ' + (S.aiSettings.model || AI.DEFAULT_MODEL + ' (mặc định)'), 'ok');
    } catch (err) { aiStatus('❌ ' + err.message, 'bad'); }
    updateCampaignSummary();
    }, 'Đang lưu…');
  });
  $('#aiDeleteKey').addEventListener('click', function () {
    const __b = this;
    busy(__b, async function () {
    if (!confirm('Xoá API key OmniRoute khỏi máy này?')) return;
    $('#aiKey').value = '';
    await saveAiSettings();
    aiStatus('Đã xoá API key.');
    }, 'Đang xoá…');
  });

  // ============================================================ khởi động
  function renderAll() {
    renderTemplateList();
    renderGroupLists();
    renderCampaignSetup();
    renderRun();
    renderHistory();
    renderAiSettings();
  }

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    if (changes.groupPostLog) S.postLog = changes.groupPostLog.newValue || {};
    if (changes.postCycles) {
      S.cycles = changes.postCycles.newValue || {};
      if ($('#tab-campaign').classList.contains('active')) renderGroupPicker(); else renderCycleInfo();
      renderRemaining();
    }
    if (changes.groupLastPost) {
      S.lastPost = changes.groupLastPost.newValue || {};
      if (S.glEditId || !$('#glForm').classList.contains('hidden')) renderGlTable();
    }
    if (changes.runState) { S.runState = changes.runState.newValue || null; renderRun(); }
    // danh sách nhóm do mục "Tìm & tham gia nhóm" thêm vào (tab khác/service worker ghi)
    if (changes.groupLists && S.ready) {
      const nv = C.migrateGroupLists(changes.groupLists.newValue || []).lists;
      if (JSON.stringify(nv) !== JSON.stringify(S.groupLists)) {
        S.groupLists = nv;
        renderGroupLists();
        if (S.glEditId && !S.groupLists.some(function (l) { return l.id === S.glEditId; })) closeGroupList();
        if ($('#tab-campaign').classList.contains('active')) renderCampaignSetup();
      }
    }
    if (changes.history) {
      S.history = changes.history.newValue || [];
      if ($('#tab-history').classList.contains('active')) renderHistory();
      renderToday();
    }
  });

  async function init() {
    const d = await chrome.storage.local.get(['templates', 'groupLists', 'settings', 'history', 'runState', 'groupPostLog',
      'postCycles', 'groupLastPost', 'dailyPosts', AI.KEY_STORAGE, AI.LEGACY_KEY_STORAGE, AI.SETTINGS_STORAGE]);
    S.cycles = d.postCycles || {};
    S.lastPost = d.groupLastPost || {};
    S.dailyPosts = d.dailyPosts || {};
    S.dp.date = C.localDate();
    try { await pruneDaily(); } catch (e) { console.warn('[FBGP] pruneDaily', e); }
    S.aiKey = d[AI.KEY_STORAGE] || '';
    // v1.8.0: Gemini -> OmniRoute (bỏ key Gemini cũ, bỏ model gemini-*, giữ kho biến thể)
    const aim = AI.migrateSettings(d[AI.SETTINGS_STORAGE], d[AI.LEGACY_KEY_STORAGE] != null);
    S.aiSettings = aim.settings;
    if (aim.changed) { save({ [AI.SETTINGS_STORAGE]: S.aiSettings }); }
    if (d[AI.LEGACY_KEY_STORAGE] != null) { try { await chrome.storage.local.remove(AI.LEGACY_KEY_STORAGE); } catch (e) { /* */ } }
    S.postLog = AI.prunePostLog(d.groupPostLog || {}, Date.now());
    S.templates = d.templates || [];
    const mig = C.migrateGroupLists(d.groupLists || []);
    S.groupLists = mig.lists;
    if (mig.changed) save({ groupLists: S.groupLists });
    S.settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
    S.history = d.history || [];
    S.runState = d.runState || null;
    // lượt chạy trên bản cũ (trước v1.2.0) chưa ghi chu kỳ -> bù từ lịch sử hôm nay + lượt gần nhất
    const runs = (S.runState ? [S.runState] : []).concat(S.history);
    const bf = C.cycleBackfill(S.cycles, S.groupLists, runs, S.settings.cycleMode, Date.now());
    const lp = C.lastPostBackfill(S.lastPost, runs);
    const upd = {};
    if (bf.changed) { S.cycles = bf.cycles; upd.postCycles = S.cycles; }
    if (lp.changed) { S.lastPost = lp.last; upd.groupLastPost = S.lastPost; }
    if (Object.keys(upd).length) save(upd);
    await dpOpen(S.dp.date).catch(function () {});
    renderAll();
    S.ready = true;
    const h = (location.hash || '').slice(1);
    if (h && $('#tab-' + h)) showTab(h);
    else if (isRunActive()) showTab('campaign');
  }
  // menu "⋯": đóng khi chọn một mục, bấm ra ngoài hoặc nhấn Esc
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.menu[open]').forEach(function (m) {
      if (!m.contains(e.target) || e.target.closest('.menu-item')) m.open = false;
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach(function (m) { m.open = false; m.querySelector('summary').focus(); });
  });
  init().catch(function (e) { toast('Lỗi khởi động: ' + e.message, true); });
})();
