/* Bản BĐS: tạo "Bài viết mẫu" từ một tin/bài trên web – dùng chung cho bảng điều khiển và service worker
 * (lịch tự đăng). Vẽ ảnh bằng OffscreenCanvas nên chạy được cả khi không có trang nào mở.
 * Cần: FBGPCommon, FBGPDB, FBGPBds, qrcode (lib/qrcode.js). */
(function (root) {
  'use strict';
  const C = root.FBGPCommon;
  const DB = root.FBGPDB;
  const B = root.FBGPBds;

  const PROFILE_KEY = 'bdsProfile';
  const MADE_KEY = 'bdsMade';   // { '<kind>:<slug>': { tplId, time } }
  const FONT = '"Segoe UI", system-ui, Roboto, Arial, sans-serif';
  let logoBmp = null;

  async function getProfile() {
    const d = await chrome.storage.local.get(PROFILE_KEY);
    return Object.assign({}, B.DEFAULT_PROFILE, d[PROFILE_KEY] || {});
  }

  async function api(profile, path) {
    const r = await fetch(B.siteOrigin(profile.siteUrl) + path, { credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw new Error('Web trả lỗi ' + r.status + ' khi gọi ' + path.split('?')[0]);
    return r.json();
  }

  async function fetchBitmap(url) {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error('Ảnh lỗi ' + r.status);
    return createImageBitmap(await r.blob());
  }

  async function logo() {
    if (!logoBmp) logoBmp = await fetchBitmap(chrome.runtime.getURL('icons/bds-logo.png'));
    return logoBmp;
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      const fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsDataURL(blob);
    });
  }

  async function toImage(cv, name) {
    const blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
    const dataUrl = await blobToDataUrl(blob);
    return { id: C.uid('img_'), name: name, type: 'image/jpeg', dataUrl: dataUrl, size: blob.size, createdAt: Date.now() };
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

  /** Ảnh tin + dấu tên miền ở góc dưới phải. Cạnh dài tối đa 2048px. */
  async function watermarkImage(bmp, host, name, withMark) {
    const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const cv = new OffscreenCanvas(w, h);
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
      ctx.fillStyle = 'rgba(20, 32, 22, .64)';
      roundRect(ctx, x, y, bw, bh, bh / 2);
      ctx.fill();
      ctx.save();
      roundRect(ctx, x + pad, y + (bh - ls) / 2, ls, ls, ls / 2);
      ctx.clip();
      ctx.drawImage(lg, x + pad, y + (bh - ls) / 2, ls, ls);
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(host, x + pad * 2 + ls, y + bh / 2 + 1);
    }
    return toImage(cv, name);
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

  /** Thẻ QR 1080×1080: chỉ một mã QR lớn có logo ở giữa, bên dưới là tên miền web. */
  async function qrCard(info, url) {
    const S = 1080;
    const cv = new OffscreenCanvas(S, S);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#f7f7f2'; ctx.fillRect(0, 0, S, S);
    // mức sửa lỗi H (30%) để logo che giữa vẫn quét được
    const qr = root.qrcode(0, 'H');
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    const cell = Math.floor(700 / (n + 4)), qs = cell * (n + 4);
    const qx = Math.round((S - qs) / 2), qy = 120;
    ctx.fillStyle = '#fff';
    roundRect(ctx, qx, qy, qs, qs, 36); ctx.fill();
    ctx.strokeStyle = '#2e5233'; ctx.lineWidth = 6; ctx.stroke();
    const ox = qx + 2 * cell, oy = qy + 2 * cell;
    ctx.fillStyle = '#1d2a1f';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
    // logo giữa: chiếm ~22% cạnh mã, có viền trắng
    const lg = await logo();
    const ls = Math.round(n * cell * 0.22), lx = Math.round(S / 2 - ls / 2), ly = Math.round(oy + (n * cell) / 2 - ls / 2);
    const pad = Math.round(ls * 0.12);
    ctx.fillStyle = '#fff';
    roundRect(ctx, lx - pad, ly - pad, ls + pad * 2, ls + pad * 2, (ls + pad * 2) / 2); ctx.fill();
    ctx.save(); roundRect(ctx, lx, ly, ls, ls, ls / 2); ctx.clip(); ctx.drawImage(lg, lx, ly, ls, ls); ctx.restore();
    // tên miền + lời mời
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#2e5233'; ctx.font = '800 76px ' + FONT;
    ctx.fillText(info.host, S / 2, qy + qs + 120);
    ctx.fillStyle = '#8f5e12'; ctx.font = '600 36px ' + FONT;
    ctx.fillText('Quét mã để xem thêm nhiều nhà đất khác', S / 2, qy + qs + 180);
    return toImage(cv, 'the-qr.jpg');
  }

  /**
   * Tạo (hoặc tạo lại) bài mẫu từ một tin rao / bài viết.
   * opts: { kind: 'listing'|'article', item, profile?, auto?, onProgress?(chữ, đã xong, tổng) }
   * Trả về { tpl, nImages, failed }.
   */
  async function buildTemplate(opts) {
    const kind = opts.kind === 'article' ? 'article' : 'listing';
    const p = opts.profile || await getProfile();
    const say = opts.onProgress || function () {};
    let detail = opts.item;
    if (kind === 'listing') {
      say('Đang lấy chi tiết tin…');
      try { detail = Object.assign({}, detail, await api(p, '/api/property/getproperty/' + encodeURIComponent(detail.slug))); } catch (e) { /* dùng dữ liệu danh sách */ }
    }
    const host = B.siteHost(p.siteUrl);
    const path = kind === 'listing' ? B.listingPath(detail.slug) : B.articlePath(detail.slug);
    const urls = kind === 'listing'
      ? B.listingImageUrls(detail, p.siteUrl, p.maxImages)
      : (detail.image ? [B.absUrl(p.siteUrl, detail.image)] : []);

    const images = [];
    const failed = [];
    for (let i = 0; i < urls.length; i++) {
      say('Đang đóng dấu ảnh ' + (i + 1) + '/' + urls.length + '…', i, urls.length + (p.qrCard ? 1 : 0));
      try {
        const bmp = await fetchBitmap(urls[i]);
        images.push(await watermarkImage(bmp, host, 'anh-' + (i + 1) + '.jpg', p.watermark));
        if (bmp.close) bmp.close();
      } catch (e) { failed.push(i + 1); }
    }
    if (p.qrCard) {
      say('Đang tạo thẻ QR…', urls.length, urls.length + 1);
      const qrUrl = B.utmUrl(p.siteUrl, '/nha-dat', { medium: 'qr' }); // QR giới thiệu web: dẫn về trang danh sách tin rao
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
    const made = Object.assign({}, d[MADE_KEY] || {});
    const old = made[key] && templates.find(function (t) { return t.id === made[key].tplId; });
    const bds = { kind: kind, siteUrl: B.siteOrigin(p.siteUrl), path: path, slug: detail.slug, title: B.safe(detail.title),
      firstComment: !!p.firstComment, comment: B.commentSpin(kind), sourceUpdatedAt: detail.updatedAt || '', auto: !!opts.auto };
    const name = (kind === 'listing' ? '🏠 ' : '📰 ') + B.safe(detail.title).slice(0, 80);
    const imageIds = images.map(function (x) { return x.id; });
    let tpl;
    if (old) {
      const oldIds = old.imageIds || [];
      Object.assign(old, { name: name, content: content, imageIds: imageIds, variants: [], bds: bds, updatedAt: now });
      tpl = old;
      if (oldIds.length) await DB.deleteImages(oldIds).catch(function () {});
    } else {
      tpl = { id: C.uid('tpl_'), name: name, content: content, imageIds: imageIds, variants: [], bds: bds, createdAt: now, updatedAt: now };
      templates.unshift(tpl);
    }
    made[key] = { tplId: tpl.id, time: now };
    await chrome.storage.local.set({ templates: templates, [MADE_KEY]: made });
    say('');
    return { tpl: tpl, nImages: images.length, failed: failed };
  }

  /** Ảnh QR giới thiệu web (in ấn, gửi Zalo…): dẫn về trang danh sách tin rao. */
  async function introQr(profile, medium) {
    const p = profile || await getProfile();
    const url = B.utmUrl(p.siteUrl, '/nha-dat', { source: medium === 'facebook' ? 'facebook' : 'qr', medium: medium === 'facebook' ? 'qr' : 'print' });
    const img = await qrCard({ host: B.siteHost(p.siteUrl) }, url);
    return { url: url, image: img };
  }

  const api_ = { PROFILE_KEY: PROFILE_KEY, MADE_KEY: MADE_KEY, getProfile: getProfile, api: api, buildTemplate: buildTemplate, introQr: introQr };
  root.FBGPBdsBuild = api_;
})(typeof self !== 'undefined' ? self : globalThis);
