/* Dữ liệu BĐS: di trú từ bản BĐS 1.2.3.4 lên 1.8.11.x, phần BĐS trong file sao lưu, mã QR. */
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../lib/bds.js');
const S = require('../lib/bds-sched.js');
const ST = require('../lib/bds-store.js');
const qrcode = require('../lib/qrcode.js');

/** Ảnh chụp storage của một người dùng bản BĐS 1.2.3.4 (đúng các khoá và dạng dữ liệu bản đó ghi). */
function oldBdsStore() {
  return {
    templates: [
      { id: 'tpl_a', name: '🏠 Nhà 3 tầng', content: '...', imageIds: ['img_1'], variants: [],
        bds: { kind: 'listing', siteUrl: 'https://nhadathd.com', path: '/nha-dat/nha-3-tang', slug: 'nha-3-tang', title: 'Nhà 3 tầng', firstComment: true, comment: B.commentSpin('listing'), sourceUpdatedAt: '', auto: true },
        createdAt: 1, updatedAt: 1 },
      { id: 'tpl_hand', name: 'Bài tay', content: 'x', imageIds: [] }
    ],
    groupLists: [{ id: 'L1', name: 'HD', groups: [] }],
    settings: { delayMin: 60, delayMax: 150 },
    bdsProfile: { siteUrl: 'https://nhadathd.com', agentName: 'Thùy Nga', phone: '0985114355', zalo: '0985114355', officeName: 'Nhà Đất Thủy Nga',
      hashtags: '#nhadathaiduong', domainInBody: true, watermark: true, qrCard: true, firstComment: true, maxImages: '12' },
    bdsSchedule: { enabled: true, windows: [{ name: 'Sáng sớm', from: '06:45', to: '08:15', on: true }], perDay: 2, listIds: ['L1'], maxGroups: 15, delayMin: 60, delayMax: 150 },
    bdsPosted: { 'listing:nha-3-tang': { time: 1700000000000, title: 'Nhà 3 tầng', groups: 4, last: 1700000500000 } },
    bdsMade: { 'listing:nha-3-tang': { tplId: 'tpl_a', time: 1 }, 'listing:da-xoa': { tplId: 'tpl_gone', time: 2 } },
    bdsDayPlan: { date: '2026-12-09', slots: [] },
    bdsSchedLog: [{ t: 1, msg: 'x', kind: 'info' }]
  };
}

test('di trú từ bản BĐS 1.2.3.4: giữ thông tin trên bài, lịch (vẫn bật), tin đã đăng; bỏ liên kết tới bài mẫu đã xoá; ghi số phiên bản', () => {
  const d = oldBdsStore();
  const m = ST.migrate(d);
  assert.equal(m.changed, true);
  const out = Object.assign({}, d, m.set);
  m.remove.forEach(k => delete out[k]);
  // thông tin trên bài giữ nguyên, số ảnh sai được kẹp về 9
  assert.equal(out.bdsProfile.agentName, 'Thùy Nga');
  assert.equal(out.bdsProfile.phone, '0985114355');
  assert.equal(out.bdsProfile.maxImages, 9);
  // lịch vẫn bật, cùng danh sách nhóm và khung giờ
  assert.equal(out.bdsSchedule.enabled, true);
  assert.deepEqual(out.bdsSchedule.listIds, ['L1']);
  assert.equal(out.bdsSchedule.windows[0].from, '06:45');
  assert.equal(out.bdsSchedule.v, S.SCHEMA);
  // tin đã đăng: không đăng lại
  assert.equal(out.bdsPosted['listing:nha-3-tang'].groups, 4);
  // bdsMade trỏ tới bài mẫu đã xoá -> bỏ (bấm Tạo bài mẫu sẽ tạo mới); bài còn -> giữ
  assert.deepEqual(Object.keys(out.bdsMade), ['listing:nha-3-tang']);
  assert.equal(out.bdsDataVersion, ST.VERSION);
  // dữ liệu của bản chính không bị đụng
  assert.deepEqual(out.templates, d.templates);
  assert.deepEqual(out.groupLists, d.groupLists);
  assert.deepEqual(out.settings, d.settings);
  assert.deepEqual(m.remove, []);
  // chạy lại lần 2: không còn gì để đổi ngoài khoá đã có
  const m2 = ST.migrate(out);
  assert.equal(m2.changed, false, JSON.stringify(m2.set));
});

test('di trú: bài mẫu BĐS tạo bởi bản BĐS đầu tiên (chưa có tự đăng, thiếu bds.auto) được bổ sung mặc định', () => {
  const d = { templates: [{ id: 't', bds: { kind: 'listing', slug: 's', path: '/nha-dat/s', siteUrl: 'https://nhadathd.com' } }, { id: 'u' }] };
  const m = ST.migrate(d);
  assert.equal(m.set.templates[0].bds.comment, B.commentSpin('listing'));
  assert.equal(m.set.templates[0].bds.auto, false);
  assert.deepEqual(m.set.templates[1], { id: 'u' });
});

test('sao lưu: phần BĐS xuất ra (không gồm lịch hôm nay/nhật ký), nhập lại thì lịch luôn TẮT; file bản cũ không có phần BĐS -> null', () => {
  const d = oldBdsStore();
  const pack = ST.packBackup(d);
  assert.equal(pack.v, ST.VERSION);
  assert.equal(pack.profile.agentName, 'Thùy Nga');
  assert.equal(pack.schedule.enabled, true);
  assert.equal(pack.posted['listing:nha-3-tang'].groups, 4);
  assert.ok(!('dayPlan' in pack) && !JSON.stringify(pack).includes('bdsSchedLog'));
  const file = JSON.parse(JSON.stringify({ app: 'fb-group-poster', templates: d.templates, groupLists: [], bds: pack }));
  const u = ST.unpackBackup(file, d.templates);
  assert.equal(u.disabledSchedule, true);
  assert.equal(u.set.bdsSchedule.enabled, false);
  assert.deepEqual(u.set.bdsSchedule.listIds, ['L1']);
  assert.equal(u.set.bdsProfile.phone, '0985114355');
  assert.deepEqual(Object.keys(u.set.bdsMade), ['listing:nha-3-tang']);
  assert.deepEqual(u.remove.sort(), ['bdsCleanupDay', 'bdsDayPlan', 'bdsSchedLog', 'bdsTask']);
  assert.equal(ST.unpackBackup({ app: 'fb-group-poster', templates: [] }, []), null);
  assert.equal(ST.unpackBackup({ app: 'tien-ich-fb', templates: [], bds: 'rác' }, []), null);
});

test('địa chỉ web: thiếu https / có đường dẫn -> chuẩn về origin https', () => {
  assert.equal(ST.normalizeProfile({ siteUrl: 'nhadathd.com' }).siteUrl, 'https://nhadathd.com');
  assert.equal(ST.normalizeProfile({ siteUrl: 'http://www.nhadathd.com/nha-dat?x=1' }).siteUrl, 'https://www.nhadathd.com');
  assert.equal(ST.normalizeProfile({ siteUrl: '::' }).siteUrl, B.DEFAULT_PROFILE.siteUrl);
});

test('mã QR thẻ cuối album: mức sửa lỗi H, nội dung là link danh sách tin kèm UTM, đủ 3 ô định vị', () => {
  const url = B.utmUrl('https://nhadathd.com', '/nha-dat', { medium: 'qr' });
  assert.equal(url, 'https://nhadathd.com/nha-dat?utm_source=facebook&utm_medium=qr');
  const qr = qrcode(0, 'H');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  assert.ok(n >= 29 && (n - 17) % 4 === 0, 'kích thước hợp lệ: ' + n);
  // ô định vị 7x7 ở 3 góc: viền tối, vòng sáng, lõi 3x3 tối
  const finder = (r0, c0) => {
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      const edge = r === 0 || r === 6 || c === 0 || c === 6;
      const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      assert.equal(qr.isDark(r0 + r, c0 + c), edge || core, 'ô định vị ' + r0 + ',' + c0);
    }
  };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
});
