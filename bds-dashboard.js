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

  // ------------------------------------------------------------ xử lý ảnh
  async function fetchBitmap(url) {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error('Ảnh lỗi ' + r.status);
    const blob = await r.blob();
    return createImageBitmap(blob);
  }

  async function logo() {
    if (!st.logo) st.logo = await fetchBitmap(chrome.runtime.getURL('icons/bds-logo.png'));
    return st.logo;
  }

  function canvasToImage(cv, name) {
    const dataUrl = cv.toDataURL('image/jpeg', 0.88);
    return { id: C.uid('img_'), name: name, type: 'image/jpeg', dataUrl: dataUrl, size: Math.round(dataUrl.length * 0.75), createdAt: Date.now() };
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  const FONT = '"Segoe UI", system-ui, Roboto, Arial, sans-serif';

  /** Ảnh tin + dấu tên miền ở góc dưới phải (nền mờ, có logo). Cạnh dài tối đa 2048px. */
  async function watermarkImage(bmp, host, name, withMark) {
    const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.drawImage(bmp, 0, 0, w, h);
    if (withMark) {
      const fs = Math.max(16, Math.round(Math.min(w, h) * 0.04));
      const lg = await logo();
      ctx.font = '600 ' + fs + 'px ' + FONT;
      const tw = ctx.measureText(host).width;
      const pad = Math.round(fs * 0.5), ls = Math.round(fs * 1.3);
      const bw = pad * 3 + ls + tw, bh = Math.round(fs * 1.9);
      const x = w - bw - Math.round(fs * 0.8), y = h - bh - Math.round(fs * 0.8);
      ctx.globalAlpha = 0.82;
      ctx.fillStyle = 'rgba(20, 32, 22, .78)';
      roundRect(ctx, x, y, bw, bh, bh / 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.save();
      roundRect(ctx, x + pad, y + (bh - ls) / 2, ls, ls, ls / 2);
      ctx.clip();
      ctx.drawImage(lg, x + pad, y + (bh - ls) / 2, ls, ls);
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(host, x + pad * 2 + ls, y + bh / 2 + 1);
    }
    return canvasToImage(cv, name);
  }

  function wrapLines(ctx, text, maxW, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const t = cur ? cur + ' ' + words[i] : words[i];
      if (ctx.measureText(t).width <= maxW || !cur) cur = t;
      else { lines.push(cur); cur = words[i]; }
      if (lines.length === maxLines) break;
    }
    if (lines.length < maxLines && cur) lines.push(cur);
    if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
      let last = lines[maxLines - 1];
      while (last && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
      lines[maxLines - 1] = last.replace(/\s+\S*$/, '') + '…';
    }
    return lines;
  }

  /** Thẻ QR 1080×1080: logo + văn phòng, tiêu đề, giá/diện tích, mã QR tới tin, SĐT/Zalo, tên miền. */
  async function qrCard(info, url) {
    const S = 1080;
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#f7f7f2'; ctx.fillRect(0, 0, S, S);
    // dải trên
    ctx.fillStyle = '#2e5233'; ctx.fillRect(0, 0, S, 170);
    const lg = await logo();
    ctx.save(); roundRect(ctx, 50, 30, 110, 110, 55); ctx.clip(); ctx.drawImage(lg, 50, 30, 110, 110); ctx.restore();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
    ctx.font = '700 46px ' + FONT; ctx.fillText(info.office || info.host, 190, 88);
    ctx.font = '500 32px ' + FONT; ctx.fillStyle = '#cfe0cc'; ctx.fillText(info.host, 190, 135);
    // tiêu đề + thông tin
    ctx.fillStyle = '#1d2a1f'; ctx.font = '700 44px ' + FONT;
    const tl = wrapLines(ctx, info.title, S - 120, 2);
    tl.forEach(function (l, i) { ctx.fillText(l, 60, 240 + i * 56); });
    let y = 240 + tl.length * 56 + 6;
    if (info.facts) { ctx.fillStyle = '#8f5e12'; ctx.font = '700 38px ' + FONT; ctx.fillText(wrapLines(ctx, info.facts, S - 120, 1)[0] || '', 60, y); }
    // QR
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    const box = 440, cell = Math.floor(box / (n + 2)), qs = cell * (n + 2);
    const qx = Math.round((S - qs) / 2), qy = 430;
    ctx.fillStyle = '#fff'; roundRect(ctx, qx - 14, qy - 14, qs + 28, qs + 28, 22); ctx.fill();
    ctx.strokeStyle = '#b9ccb6'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#111';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(qx + (c + 1) * cell, qy + (r + 1) * cell, cell, cell);
    ctx.fillStyle = '#2e5233'; ctx.font = '600 32px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText('Quét mã để xem ảnh, sổ và vị trí trên bản đồ', S / 2, qy + qs + 66);
    // dải dưới
    ctx.fillStyle = '#8f5e12'; ctx.fillRect(0, S - 120, S, 120);
    ctx.fillStyle = '#fff'; ctx.font = '700 50px ' + FONT;
    ctx.fillText(info.contact, S / 2, S - 44);
    ctx.textAlign = 'left';
    return canvasToImage(cv, 'the-qr.jpg');
  }

  // ------------------------------------------------------------ tạo bài mẫu
  async function makeTemplate(idx) {
    const it = st.items[idx];
    if (!it) return;
    const prog = $('[data-bds-prog="' + idx + '"]');
    const btns = $$('[data-bds-make]');
    btns.forEach(function (b) { b.disabled = true; });
    const say = function (t) { if (prog) prog.textContent = t; };
    try {
      const p = st.profile;
      const kind = st.kind;
      let detail = it;
      if (kind === 'listing') {
        say('Đang lấy chi tiết tin…');
        try { detail = Object.assign({}, it, await api('/api/property/getproperty/' + encodeURIComponent(it.slug))); } catch (e) { /* dùng dữ liệu danh sách */ }
      }
      const host = B.siteHost(p.siteUrl);
      const path = kind === 'listing' ? B.listingPath(detail.slug) : B.articlePath(detail.slug);
      const urls = kind === 'listing'
        ? B.listingImageUrls(detail, p.siteUrl, p.maxImages)
        : (detail.image ? [B.absUrl(p.siteUrl, detail.image)] : []);

      const images = [];
      const failed = [];
      for (let i = 0; i < urls.length; i++) {
        say('Đang xử lý ảnh ' + (i + 1) + '/' + urls.length + '…');
        try {
          const bmp = await fetchBitmap(urls[i]);
          images.push(await watermarkImage(bmp, host, 'anh-' + (i + 1) + '.jpg', p.watermark));
          if (bmp.close) bmp.close();
        } catch (e) { failed.push(i + 1); }
      }
      if (p.qrCard) {
        say('Đang tạo thẻ QR…');
        const qrUrl = B.utmUrl(p.siteUrl, path, { medium: 'qr', campaign: 'fb-qr', content: detail.slug });
        const info = kind === 'listing' ? B.qrCardInfo(detail, p)
          : { title: B.safe(detail.title), facts: '', office: B.safe(p.officeName), contact: 'Gọi/Zalo ' + B.formatPhone(p.phone || p.zalo), host: host };
        images.push(await qrCard(info, qrUrl));
      }
      if (images.length) await DB.putImages(images);

      const content = kind === 'listing' ? B.composeListingPost(detail, p) : B.composeArticlePost(detail, p);
      const key = kind + ':' + detail.slug;
      const now = Date.now();
      const d = await chrome.storage.local.get(['templates', MADE_KEY]);
      const templates = d.templates || [];
      const old = st.made[key] && templates.find(function (t) { return t.id === st.made[key].tplId; });
      const bds = { kind: kind, siteUrl: B.siteOrigin(p.siteUrl), path: path, slug: detail.slug,
        firstComment: !!p.firstComment, comment: B.commentSpin(kind), sourceUpdatedAt: detail.updatedAt || '' };
      const name = (kind === 'listing' ? '🏠 ' : '📰 ') + B.safe(detail.title).slice(0, 80);
      let tpl;
      if (old) {
        // tạo lại: thay nội dung + ảnh, xoá ảnh cũ
        const oldIds = old.imageIds || [];
        Object.assign(old, { name: name, content: content, imageIds: images.map(function (x) { return x.id; }), variants: [], bds: bds, updatedAt: now });
        tpl = old;
        if (oldIds.length && DB.deleteImages) await DB.deleteImages(oldIds).catch(function () {});
      } else {
        tpl = { id: C.uid('tpl_'), name: name, content: content, imageIds: images.map(function (x) { return x.id; }), variants: [], bds: bds, createdAt: now, updatedAt: now };
        templates.unshift(tpl);
      }
      const made = Object.assign({}, d[MADE_KEY] || {});
      made[key] = { tplId: tpl.id, time: now };
      st.made = made;
      await chrome.storage.local.set({ templates: templates, [MADE_KEY]: made });
      say('');
      render();
      showDone(tpl, images.length, failed);
    } catch (e) {
      say('');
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

  // ------------------------------------------------------------ khởi động
  async function init() {
    const d = await chrome.storage.local.get([PROFILE_KEY, MADE_KEY]);
    st.profile = Object.assign({}, B.DEFAULT_PROFILE, d[PROFILE_KEY] || {});
    st.made = d[MADE_KEY] || {};
    fillSettings();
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
