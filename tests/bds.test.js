const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../lib/bds.js');
const C = require('../lib/common.js');

const L = {
  title: 'Nhà 3 tầng ngõ ô tô phố Chi Lăng {đẹp|xấu}', slug: 'nha-3-tang-chi-lang', propertyType: 'nha-pho',
  priceVnd: 2350000000, priceUnit: 'total', areaM2: 60, frontageM: 4, floors: 3, direction: 'Đông Nam',
  ward: 'Phường Hải Dương', address: 'Ngõ 12 Chi Lăng', features: ['Ô tô đỗ cửa', 'Sổ đỏ chính chủ', 'Gọi 0985114355 ngay', 'Xem https://x.com'],
  media: ['/uploads/a.jpg', '/uploads/b.jpg', 'https://cdn.x/c.png'],
  mediaVariants: [[{ width: 640, webp: '/uploads/a-640.webp' }, { width: 1280, webp: '/uploads/a-1280.webp' }, { width: 1920, webp: '/uploads/a-1920.webp' }], [], []]
};

test('giá', () => {
  assert.equal(B.formatPrice(2350000000), '2,35 tỷ');
  assert.equal(B.formatPrice(12000000000), '12 tỷ');
  assert.equal(B.formatPrice(45000000, 'per_month'), '45 triệu/tháng');
  assert.equal(B.formatPrice(0), null);
});

test('bài tin rao: không có link, không vỡ spintax, có giá/diện tích/SĐT', () => {
  const t = B.composeListingPost(L, {});
  for (let i = 0; i < 30; i++) {
    const r = C.resolveSpintax(t);
    assert.ok(!/[{}|]/.test(r), r);
    assert.ok(!/https?:\/\//.test(r));
    assert.match(r, /2,35 tỷ/);
    assert.match(r, /60 m²/);
    assert.match(r, /0985 114 355/);
    assert.match(r, /nhadathd\.com/);
  }
  assert.ok(!/Xem https/.test(t));
  assert.ok(!/0985114355 ngay/.test(t));
});

test('UTM theo nhóm', () => {
  const u = B.utmUrl('https://nhadathd.com', B.listingPath(L.slug), { campaign: B.groupCampaign({ id: '123', note: 'BĐS Cầu Giấy' }), content: L.slug });
  assert.equal(u, 'https://nhadathd.com/nha-dat/nha-3-tang-chi-lang?utm_source=facebook&utm_medium=group&utm_campaign=fbg-bds-cau-giay&utm_content=nha-3-tang-chi-lang');
  assert.equal(B.groupCampaign({ id: '987' }), 'fbg-987');
});

test('ảnh', () => {
  assert.deepEqual(B.listingImageUrls(L, 'https://nhadathd.com', 9), [
    'https://nhadathd.com/uploads/a-1280.webp', 'https://nhadathd.com/uploads/b.jpg', 'https://cdn.x/c.png']);
});

test('bình luận', () => {
  const c = B.fillLink(C.resolveSpintax(B.commentSpin('listing')), 'https://nhadathd.com/x');
  assert.match(c, /: https:\/\/nhadathd\.com\/x$/);
});

test('bài viết', () => {
  const t = C.resolveSpintax(B.composeArticlePost({ title: 'Giá đất Hải Dương 2026', description: 'Tóm tắt.' }, {}));
  assert.match(t, /Giá đất Hải Dương 2026/);
});
