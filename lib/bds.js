/* Bản BĐS (nhadathd.com): soạn bài từ tin rao / bài viết, link UTM, định dạng giá.
 * Hàm thuần – dùng được ở dashboard, service worker và Node (test). */
(function (root) {
  'use strict';

  const DEFAULT_PROFILE = {
    siteUrl: 'https://nhadathd.com',
    agentName: 'Thùy Nga',
    phone: '0985114355',
    zalo: '0985114355',
    officeName: 'Nhà Đất Thủy Nga',
    hashtags: '#nhadathaiduong #bdshaiduong #muabannhadat',
    domainInBody: true,   // ghi "… tại nhadathd.com" trong thân bài (không kèm http)
    watermark: true,      // đóng dấu tên miền lên ảnh
    qrCard: true,         // thêm thẻ QR làm ảnh cuối album
    firstComment: true,   // bình luận đầu kèm link UTM sau khi đăng
    maxImages: 9          // số ảnh tin (chưa tính thẻ QR)
  };

  const TYPE_LABELS = {
    'nha-pho': 'nhà phố',
    'nha-rieng': 'nhà riêng',
    'dat-nen': 'đất nền',
    'chung-cu': 'căn hộ chung cư',
    'biet-thu': 'biệt thự',
    'cho-thue': 'nhà cho thuê',
    'mat-bang': 'mặt bằng cho thuê'
  };

  /** Lời kêu gọi xoay vòng – mỗi nhóm nhận một câu khác nhau (spintax). */
  const CTA_SPIN = '{👉 Inbox hoặc gọi/Zalo để đi xem nhà|👉 Nhắn Zalo để nhận thêm ảnh và thông tin pháp lý|👉 Gọi ngay để hẹn lịch xem trong ngày|👉 Anh chị quan tâm cứ nhắn tin, em gửi đầy đủ thông tin|👉 Cần tư vấn thêm về khu vực này, gọi/Zalo em nhé}';

  const COMMENT_SPIN = {
    listing: '{👉 Xem chi tiết căn này và nhiều nhà đất khác|🏡 Xem thêm ảnh và các căn tương tự|📍 Còn nhiều nhà đất Hải Dương khác tại đây|👉 Chi tiết và nhiều tin khác}: {{LINK}}',
    article: '{📖 Đọc đầy đủ bài viết|👉 Bài đầy đủ ở đây|📰 Xem chi tiết}: {{LINK}}'
  };

  // ---------------------------------------------------------------- định dạng
  function numVi(n, digits) {
    const f = Math.pow(10, digits);
    const r = Math.round(n * f) / f;
    const parts = String(r).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return parts.join(',');
  }

  /** Giống formatPriceShort của web: "2,35 tỷ", "45 triệu/tháng". null nếu không có giá. */
  function formatPrice(value, unit) {
    if (typeof value !== 'number' || !isFinite(value) || value <= 0) return null;
    const suffix = unit === 'per_month' ? '/tháng' : unit === 'per_m2' ? '/m²' : '';
    if (value >= 1e9) return numVi(value / 1e9, 2) + ' tỷ' + suffix;
    if (value >= 1e6) return numVi(value / 1e6, 2) + ' triệu' + suffix;
    return numVi(value, 0) + ' đ' + suffix;
  }

  function formatPhone(p) {
    const d = String(p || '').replace(/\D/g, '');
    if (d.length === 10) return d.slice(0, 4) + ' ' + d.slice(4, 7) + ' ' + d.slice(7);
    return String(p || '').trim();
  }

  function slugify(s) {
    return String(s || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
      .slice(0, 60);
  }

  /** Chữ lấy từ web không được phá spintax: bỏ ngoặc nhọn và dấu | đứng riêng. */
  function safe(s) {
    return String(s == null ? '' : s).replace(/[{}]/g, '').replace(/\s*\|\s*/g, ' - ').replace(/[ \t]+/g, ' ').trim();
  }

  function siteOrigin(siteUrl) {
    try { return new URL(siteUrl || DEFAULT_PROFILE.siteUrl).origin; } catch (e) { return DEFAULT_PROFILE.siteUrl; }
  }

  function siteHost(siteUrl) {
    try { return new URL(siteUrl || DEFAULT_PROFILE.siteUrl).host.replace(/^www\./, ''); } catch (e) { return 'nhadathd.com'; }
  }

  function absUrl(siteUrl, path) {
    if (!path) return '';
    if (/^https?:\/\//i.test(path)) return path;
    return siteOrigin(siteUrl) + (path.charAt(0) === '/' ? path : '/' + path);
  }

  function listingPath(slug) { return '/nha-dat/' + encodeURIComponent(slug); }
  function articlePath(slug) { return '/articles/' + encodeURIComponent(slug); }

  /** Link kèm UTM. campaign = nhóm (để GA4 biết nhóm nào ra lead), content = bài. */
  function utmUrl(siteUrl, path, utm) {
    const u = new URL(absUrl(siteUrl, path));
    utm = utm || {};
    u.searchParams.set('utm_source', utm.source || 'facebook');
    u.searchParams.set('utm_medium', utm.medium || 'group');
    if (utm.campaign) u.searchParams.set('utm_campaign', utm.campaign);
    if (utm.content) u.searchParams.set('utm_content', utm.content);
    return u.toString();
  }

  /** Mã nhóm dùng làm utm_campaign: ghi chú đã bỏ dấu, nếu không có thì ID nhóm. */
  function groupCampaign(group) {
    const note = slugify(group && group.note);
    if (note) return 'fbg-' + note.slice(0, 40);
    const id = String((group && group.id) || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
    return 'fbg-' + (id || 'unknown');
  }

  // ---------------------------------------------------------------- ảnh
  /** Danh sách URL ảnh (tuyệt đối) của tin, ưu tiên bản webp rộng ~1280–1600px. */
  function listingImageUrls(listing, siteUrl, max) {
    const media = Array.isArray(listing && listing.media) ? listing.media : [];
    const variants = Array.isArray(listing && listing.mediaVariants) ? listing.mediaVariants : [];
    const out = [];
    for (let i = 0; i < media.length; i++) {
      let pick = media[i];
      const vs = Array.isArray(variants[i]) ? variants[i].filter(function (v) { return v && v.webp && v.width; }) : [];
      if (vs.length) {
        vs.sort(function (a, b) { return a.width - b.width; });
        const good = vs.filter(function (v) { return v.width <= 1600; });
        pick = (good.length ? good[good.length - 1] : vs[0]).webp;
      }
      if (pick && /\.(jpe?g|png|webp|avif|gif)(\?|$)/i.test(pick)) out.push(absUrl(siteUrl, pick));
      if (out.length >= (max || 9)) break;
    }
    return out;
  }

  // ---------------------------------------------------------------- soạn bài
  function cleanFeatures(list, max) {
    return (Array.isArray(list) ? list : []).map(safe).filter(function (f) {
      return f && f.length <= 120 && !/https?:\/\//i.test(f) && !/\d{9,}/.test(f.replace(/\D/g, '')) &&
        !/^(diện tích|dt|số tầng|hướng( nhà)?|mặt tiền|giá( bán)?)\s*:/i.test(f);
    }).slice(0, max || 4);
  }

  function clip(s, n) {
    s = safe(s);
    if (s.length <= n) return s;
    const cut = s.slice(0, n);
    const at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf(', '), cut.lastIndexOf(' '));
    return cut.slice(0, at > n * 0.6 ? at : n).replace(/[,.;:\s]+$/, '') + '…';
  }

  function contactLines(p) {
    const lines = [];
    const phone = formatPhone(p.phone);
    const zalo = formatPhone(p.zalo);
    const name = safe(p.agentName);
    if (phone && zalo && phone === zalo) lines.push('📞 Gọi/Zalo: ' + phone + (name ? ' (' + name + ')' : ''));
    else {
      if (phone) lines.push('📞 Gọi: ' + phone + (name ? ' (' + name + ')' : ''));
      if (zalo) lines.push('💬 Zalo: ' + zalo);
    }
    return lines;
  }

  /** Nội dung (spintax) cho một tin rao. Không chèn link – link nằm ở bình luận đầu. */
  function composeListingPost(listing, profile) {
    const p = Object.assign({}, DEFAULT_PROFILE, profile || {});
    const L = listing || {};
    const host = siteHost(p.siteUrl);
    const isRent = L.propertyType === 'cho-thue' || L.propertyType === 'mat-bang' || L.priceUnit === 'per_month';
    const typeLabel = TYPE_LABELS[L.propertyType] || 'nhà đất';
    const price = formatPrice(L.priceVnd, L.priceUnit) || safe(L.priceRange) || 'Liên hệ';
    const area = L.areaM2 ? numVi(L.areaM2, 1) + ' m²' : safe(L.area);
    const ward = safe(L.ward);
    const place = ward || safe(L.address);

    const verb = isRent ? '{CHO THUÊ|CẦN CHO THUÊ}' : '{BÁN|CẦN BÁN|GỬI BÁN}';
    const icon = '{🏡|🏠|📢}';
    const head = icon + ' ' + verb + ' ' + typeLabel.toUpperCase() + (place ? ' ' + place.toUpperCase() : '') + ' – ' + price;

    const lines = [head];
    const title = safe(L.title);
    if (title) lines.push(title);
    lines.push('');

    const facts = [];
    facts.push('💰 Giá: ' + price);
    let a = area ? '📐 Diện tích: ' + area : '';
    if (L.frontageM) a += (a ? ' · ' : '📐 ') + 'Mặt tiền ' + numVi(L.frontageM, 1) + ' m';
    if (a) facts.push(a);
    if (L.floors) facts.push('🏢 Số tầng: ' + L.floors);
    const dir = safe(L.direction || L.orientation);
    if (dir) facts.push('🧭 Hướng: ' + dir);
    const addr = safe(L.address);
    if (addr || ward) facts.push('📍 Vị trí: ' + (addr && ward && addr.indexOf(ward) < 0 ? addr + ', ' + ward : (addr || ward)));
    Array.prototype.push.apply(lines, facts);

    const feats = cleanFeatures(L.features, 4);
    if (feats.length) {
      lines.push('');
      feats.forEach(function (f) { lines.push('✅ ' + f); });
    } else {
      const sum = clip(L.summary || L.metaDescription, 260);
      if (sum) { lines.push(''); lines.push(sum); }
    }

    lines.push('');
    lines.push(CTA_SPIN);
    Array.prototype.push.apply(lines, contactLines(p));
    if (p.domainInBody) lines.push('🌐 {Xem thêm nhiều nhà đất khác|Còn nhiều căn khác đang bán|Xem thêm nhiều tin nhà đất Hải Dương} tại ' + host);
    const tags = safe(p.hashtags);
    if (tags) { lines.push(''); lines.push(tags + (ward ? ' #' + slugify(ward).replace(/-/g, '') : '')); }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /** Nội dung (spintax) cho một bài viết (giá đất, quy hoạch, kinh nghiệm…). */
  function composeArticlePost(post, profile) {
    const p = Object.assign({}, DEFAULT_PROFILE, profile || {});
    const host = siteHost(p.siteUrl);
    const lines = ['{📰|📌|🔎} ' + safe(post && post.title)];
    const desc = clip(post && post.description, 400);
    if (desc) { lines.push(''); lines.push(desc); }
    lines.push('');
    if (p.domainInBody) lines.push('{👉 Đọc đầy đủ|👉 Xem bài đầy đủ|👉 Chi tiết} tại ' + host);
    Array.prototype.push.apply(lines, contactLines(p));
    const tags = safe(p.hashtags);
    if (tags) { lines.push(''); lines.push(tags); }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function commentSpin(kind) { return COMMENT_SPIN[kind === 'article' ? 'article' : 'listing']; }

  function fillLink(text, url) { return String(text || '').split('{{LINK}}').join(url); }

  /** Dòng chữ cho thẻ QR. */
  function qrCardInfo(listing, profile) {
    const p = Object.assign({}, DEFAULT_PROFILE, profile || {});
    const L = listing || {};
    const price = formatPrice(L.priceVnd, L.priceUnit) || safe(L.priceRange);
    const area = L.areaM2 ? numVi(L.areaM2, 1) + ' m²' : safe(L.area);
    return {
      title: safe(L.title),
      facts: [price, area, safe(L.ward)].filter(Boolean).join(' · '),
      office: safe(p.officeName),
      contact: 'Gọi/Zalo ' + formatPhone(p.phone || p.zalo),
      host: siteHost(p.siteUrl)
    };
  }

  const api = {
    DEFAULT_PROFILE: DEFAULT_PROFILE,
    TYPE_LABELS: TYPE_LABELS,
    formatPrice: formatPrice,
    formatPhone: formatPhone,
    slugify: slugify,
    safe: safe,
    siteOrigin: siteOrigin,
    siteHost: siteHost,
    absUrl: absUrl,
    listingPath: listingPath,
    articlePath: articlePath,
    utmUrl: utmUrl,
    groupCampaign: groupCampaign,
    listingImageUrls: listingImageUrls,
    composeListingPost: composeListingPost,
    composeArticlePost: composeArticlePost,
    commentSpin: commentSpin,
    fillLink: fillLink,
    qrCardInfo: qrCardInfo
  };

  root.FBGPBds = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
