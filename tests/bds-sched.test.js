/* Lịch tự đăng hằng ngày (phần thuần): bốc giờ, giờ hoạt động, xếp lại giữa ngày, lượt tới giờ / lỡ giờ, chuẩn hoá lịch cũ. */
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/bds-sched.js');

function seq(vals) { let i = 0; return () => vals[(i++) % vals.length]; }
function lcg(seed) { let x = seed; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; }
const SCHED = S.normalizeSchedule({ enabled: true, perDay: 2, listIds: ['L1'] }).schedule;

test('bốc giờ: đúng số lượt, mỗi khung tối đa 1 lượt, giờ nằm trong khung đang bật, sắp theo giờ', () => {
  for (let k = 0; k < 200; k++) {
    const p = S.makePlan(SCHED, '2026-12-26', -1, lcg(k + 1), null);
    assert.equal(p.slots.length, 2);
    const wins = p.slots.map(s => s.window);
    assert.equal(new Set(wins).size, 2, 'không 2 lượt cùng khung');
    p.slots.forEach(s => {
      const w = SCHED.windows.find(x => s.window.endsWith(x.from + '–' + x.to));
      assert.ok(w && w.on, 'khung đang bật');
      const t = S.toMin(s.time);
      assert.ok(t >= S.toMin(w.from) && t < S.toMin(w.to), s.time + ' trong ' + w.from + '–' + w.to);
      assert.equal(s.status, 'planned');
    });
    assert.ok(S.toMin(p.slots[0].time) <= S.toMin(p.slots[1].time));
  }
});

test('bốc giờ ngẫu nhiên: các ngày khác nhau ra giờ khác nhau', () => {
  const r = lcg(7);
  const times = new Set();
  for (let d = 0; d < 30; d++) S.makePlan(SCHED, 'd' + d, -1, r, null).slots.forEach(s => times.add(s.time));
  assert.ok(times.size > 20, 'giờ đăng đổi theo ngày: ' + times.size);
});

test('bật giữa ngày: chỉ bốc giờ sau thời điểm hiện tại (không chạy bù)', () => {
  const now = S.toMin('12:00');
  for (let k = 0; k < 100; k++) {
    const p = S.makePlan(SCHED, 'x', now, lcg(k + 3), null);
    p.slots.forEach(s => assert.ok(S.toMin(s.time) > now, s.time));
    // còn đúng 1 khung đang bật sau 12:00 (Tối 19:30–21:30) + phần còn lại của khung Trưa (12:01–12:45)
    assert.ok(p.slots.length <= 2);
  }
  assert.equal(S.makePlan(SCHED, 'x', S.toMin('22:00'), Math.random, null).slots.length, 0);
});

test('giờ hoạt động (Tốc độ & an toàn) cắt khung giờ: Sáng sớm 06:45–08:15 chỉ còn từ 07:30, khung ngoài giờ bị bỏ', () => {
  const sc = S.normalizeSchedule({ perDay: 5, windows: [
    { name: 'Sáng sớm', from: '06:45', to: '08:15', on: true },
    { name: 'Khuya', from: '22:00', to: '23:00', on: true }] }).schedule;
  const hours = { start: '07:30', end: '22:00' };
  for (let k = 0; k < 100; k++) {
    const p = S.makePlan(sc, 'x', -1, lcg(k + 9), hours);
    assert.equal(p.slots.length, 1, 'khung Khuya nằm ngoài giờ hoạt động');
    const t = S.toMin(p.slots[0].time);
    assert.ok(t >= S.toMin('07:30') && t < S.toMin('08:15'), p.slots[0].time);
  }
  const out = S.outsideHours(sc.windows, hours);
  assert.deepEqual(out.map(w => [w.name, w.none]), [['Sáng sớm', false], ['Khuya', true]]);
  assert.deepEqual(S.outsideHours(sc.windows, null), []);
  // giờ hoạt động qua nửa đêm
  assert.deepEqual(S.clipWindow(S.toMin('21:30'), S.toMin('22:30'), { start: '22:00', end: '06:00' }), [S.toMin('22:00'), S.toMin('22:30')]);
  // đổi giờ hoạt động -> chữ ký lịch đổi (lịch hôm nay được xếp lại)
  assert.notEqual(S.planSig(sc, hours), S.planSig(sc, null));
});

test('xếp lại giữa ngày: giữ lượt đã chạy/bỏ, chỉ bốc lại lượt chưa tới, không vượt số lượt/ngày', () => {
  const old = { date: 'D', slots: [
    { time: '07:10', status: 'started', note: 'Đăng …' },
    { time: '11:40', status: 'planned' }], sig: 'cũ' };
  const now = S.toMin('12:30');
  for (let k = 0; k < 50; k++) {
    const p = S.replan(old, SCHED, 'D', now, lcg(k + 11), null);
    assert.equal(p.slots[0].time, '07:10');
    assert.equal(p.slots[0].status, 'started');
    assert.ok(p.slots.length <= 2);
    p.slots.slice(1).forEach(s => { assert.equal(s.status, 'planned'); assert.ok(S.toMin(s.time) > now); });
  }
  // ngày khác -> lịch mới
  assert.equal(S.replan(old, SCHED, 'E', -1, seq([0.1, 0.5, 0.9]), null).date, 'E');
});

test('tới giờ / lỡ giờ: lượt quá 90 phút bị bỏ, lượt đầu tiên tới giờ được chạy, lượt chưa tới chưa chạy', () => {
  const plan = { slots: [
    { time: '06:50', status: 'planned' }, { time: '11:20', status: 'planned' }, { time: '19:45', status: 'planned' }] };
  assert.deepEqual(S.dueSlots(plan, S.toMin('06:00')), { miss: [], due: null });
  assert.equal(S.dueSlots(plan, S.toMin('06:50')).due.time, '06:50');
  assert.equal(S.dueSlots(plan, S.toMin('08:20')).due.time, '06:50', 'trễ 90 phút vẫn chạy');
  const late = S.dueSlots(plan, S.toMin('11:30'));
  assert.deepEqual(late.miss, ['06:50']);
  assert.equal(late.due.time, '11:20');
  plan.slots[1].status = 'started';
  assert.equal(S.dueSlots(plan, S.toMin('12:00')).due, null, 'lượt đã chạy không chạy lại');
  assert.equal(S.GRACE_MIN, 90);
});

test('chuẩn hoá / di trú lịch của bản BĐS 1.2.3.4: giữ lựa chọn của người dùng, bổ sung tên khung, sửa số sai', () => {
  const old = {
    enabled: true, perDay: '3', listIds: ['L1', 'L1', 'L2'], maxGroups: 999, delayMin: 90, delayMax: 40,
    windows: [{ from: '06:45', to: '08:15', on: true }, { from: '19:30', to: '21:30', on: false }, { name: 'Lỗi', from: '9h00', to: '8:00', on: true }]
  };
  const r = S.normalizeSchedule(old);
  assert.equal(r.changed, true);
  const s = r.schedule;
  assert.equal(s.v, S.SCHEMA);
  assert.equal(s.enabled, true);
  assert.equal(s.perDay, 3);
  assert.deepEqual(s.listIds, ['L1', 'L2']);
  assert.equal(s.maxGroups, 50);
  assert.equal(s.delayMin, 90); assert.equal(s.delayMax, 90);
  assert.deepEqual(s.windows.map(w => [w.name, w.from, w.to, w.on]), [
    ['Sáng', '06:45', '08:15', true], ['Tối', '19:30', '21:30', false], ['Lỗi', '09:00', '10:00', true]]);
  // đã chuẩn -> không đổi nữa
  assert.equal(S.normalizeSchedule(s).changed, false);
  // chưa có lịch -> mặc định: tắt, 2 tin/ngày, 15 nhóm, 3 khung đang bật
  const d = S.normalizeSchedule(undefined).schedule;
  assert.equal(d.enabled, false); assert.equal(d.perDay, 2); assert.equal(d.maxGroups, 15);
  assert.equal(d.windows.filter(w => w.on).length, 3);
  assert.equal(S.hhmm('6.45'), '06:45'); assert.equal(S.hhmm('25:00'), null);
});
