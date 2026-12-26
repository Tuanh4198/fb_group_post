/* Bản BĐS: khoá lưu trữ riêng, di trú dữ liệu từ bản BĐS cũ (1.2.3.x) lên bản 1.8.11.x và phần BĐS trong file sao lưu.
 * Hàm thuần (không gọi chrome.*) – dùng trong service worker, bảng điều khiển và Node (test).
 *
 * Khoá riêng của bản BĐS (tên giữ nguyên từ bản 1.2.3.x để dữ liệu cũ dùng tiếp được):
 *   bdsProfile   thông tin trên bài (tên, SĐT, Zalo, web, dấu tên miền, QR, bình luận đầu…)
 *   bdsSchedule  lịch tự đăng hằng ngày
 *   bdsPosted    tin đã đăng { '<kind>:<slug>': { time, title, groups, last } } – chống đăng lại
 *   bdsMade      bài mẫu đã tạo từ tin { '<kind>:<slug>': { tplId, time } }
 *   bdsDayPlan, bdsSchedLog, bdsCleanupDay, bdsTask – tạm (lịch hôm nay, nhật ký, tiến trình) – không sao lưu
 */
(function (root) {
  'use strict';
  const S = root.FBGPBdsSched || (typeof require === 'function' ? require('./bds-sched.js') : null);
  const B = root.FBGPBds || (typeof require === 'function' ? require('./bds.js') : null);

  const VERSION = 2;               // phiên bản dữ liệu BĐS (1: bản 1.2.3.x, không ghi số)
  const VERSION_KEY = 'bdsDataVersion';
  const KEYS = { profile: 'bdsProfile', schedule: 'bdsSchedule', posted: 'bdsPosted', made: 'bdsMade' };
  const TEMP_KEYS = ['bdsDayPlan', 'bdsSchedLog', 'bdsCleanupDay', 'bdsTask'];
  const ALL_KEYS = [KEYS.profile, KEYS.schedule, KEYS.posted, KEYS.made, VERSION_KEY].concat(TEMP_KEYS);

  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }

  function normalizeProfile(p) {
    const def = B ? B.DEFAULT_PROFILE : {};
    const out = Object.assign({}, def, isObj(p) ? p : {});
    try {
      let u = String(out.siteUrl || def.siteUrl || '').trim();
      if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
      out.siteUrl = new URL(u).origin.replace(/^http:/, 'https:');
    } catch (e) { out.siteUrl = def.siteUrl; }
    const n = parseInt(out.maxImages, 10);
    out.maxImages = isFinite(n) ? Math.min(9, Math.max(1, n)) : (def.maxImages || 9);
    ['domainInBody', 'watermark', 'qrCard', 'firstComment'].forEach(function (k) { out[k] = !!out[k]; });
    return out;
  }

  function normalizePosted(m) {
    const out = {};
    if (!isObj(m)) return out;
    Object.keys(m).forEach(function (k) {
      if (!/^(listing|article):./.test(k)) return;
      const p = isObj(m[k]) ? m[k] : {};
      out[k] = { time: Number(p.time) || Number(p.last) || 0, title: String(p.title || ''), groups: Math.max(0, parseInt(p.groups, 10) || 0) };
      if (p.last) out[k].last = Number(p.last) || 0;
    });
    return out;
  }

  function normalizeMade(m, templates) {
    const out = {};
    if (!isObj(m)) return out;
    const ids = Array.isArray(templates) ? templates.map(function (t) { return t && t.id; }) : null;
    Object.keys(m).forEach(function (k) {
      const e = m[k];
      if (!isObj(e) || !e.tplId) return;
      if (ids && ids.indexOf(e.tplId) < 0) return;        // bài mẫu đã bị xoá -> "Tạo bài mẫu" tạo mới
      out[k] = { tplId: String(e.tplId), time: Number(e.time) || 0 };
    });
    return out;
  }

  /**
   * Di trú ảnh chụp chrome.storage.local (chỉ các khoá BĐS + templates).
   * Trả về { set: {khoá: giá trị}, remove: [khoá], changed }. Không đụng dữ liệu của bản chính.
   */
  function migrate(data) {
    data = data || {};
    const set = {}; const remove = [];
    // tên khoá BĐS không đổi so với bản 1.2.3.x; lịch cũ còn khoảng chờ riêng (delayMin/Max) -> giữ làm dự phòng
    const val = function (k) { return k in set ? set[k] : data[k]; };
    const put = function (k, v) { if (JSON.stringify(v) !== JSON.stringify(data[k])) set[k] = v; };
    if (val(KEYS.schedule) != null) put(KEYS.schedule, S.normalizeSchedule(val(KEYS.schedule)).schedule);
    if (val(KEYS.profile) != null) put(KEYS.profile, normalizeProfile(val(KEYS.profile)));
    if (val(KEYS.posted) != null) put(KEYS.posted, normalizePosted(val(KEYS.posted)));
    if (val(KEYS.made) != null) put(KEYS.made, normalizeMade(val(KEYS.made), data.templates));
    // bài mẫu tạo từ tin: thiếu trường của bản cũ -> bổ sung mặc định
    if (Array.isArray(data.templates) && data.templates.some(function (t) { return t && t.bds && (t.bds.comment == null || t.bds.auto == null); })) {
      set.templates = data.templates.map(function (t) {
        if (!t || !t.bds) return t;
        const b = Object.assign({}, t.bds);
        if (b.comment == null && B) b.comment = B.commentSpin(b.kind);
        if (b.auto == null) b.auto = false;
        return Object.assign({}, t, { bds: b });
      });
    }
    if (data[VERSION_KEY] !== VERSION) set[VERSION_KEY] = VERSION;
    return { set: set, remove: remove, changed: Object.keys(set).length + remove.length > 0 };
  }

  /** Phần BĐS trong file sao lưu (không gồm lịch hôm nay / nhật ký / tiến trình). */
  function packBackup(data) {
    data = data || {};
    return {
      v: VERSION,
      profile: data[KEYS.profile] ? normalizeProfile(data[KEYS.profile]) : null,
      schedule: data[KEYS.schedule] ? S.normalizeSchedule(data[KEYS.schedule]).schedule : null,
      posted: normalizePosted(data[KEYS.posted]),
      made: normalizeMade(data[KEYS.made], null)
    };
  }

  /**
   * Khôi phục phần BĐS từ file sao lưu. backup: cả file (đọc backup.bds; file bản cũ không có -> null).
   * templates: bài mẫu vừa nhập (để bỏ bdsMade trỏ tới bài không còn).
   * Lịch tự đăng luôn được TẮT sau khi nhập (tránh hai máy cùng tự đăng) – người dùng bật lại ở mục Tin BĐS.
   * Trả về { set, remove, disabledSchedule } hoặc null nếu file không có phần BĐS.
   */
  function unpackBackup(backup, templates) {
    const b = backup && isObj(backup.bds) ? backup.bds : null;
    if (!b) return null;
    const set = {};
    if (isObj(b.profile)) set[KEYS.profile] = normalizeProfile(b.profile);
    let disabled = false;
    if (isObj(b.schedule)) {
      const sc = S.normalizeSchedule(b.schedule).schedule;
      disabled = !!sc.enabled;
      sc.enabled = false;
      set[KEYS.schedule] = sc;
    }
    set[KEYS.posted] = normalizePosted(b.posted);
    set[KEYS.made] = normalizeMade(b.made, templates);
    set[VERSION_KEY] = VERSION;
    return { set: set, remove: TEMP_KEYS.slice(), disabledSchedule: disabled };
  }

  const api = { VERSION: VERSION, VERSION_KEY: VERSION_KEY, KEYS: KEYS, TEMP_KEYS: TEMP_KEYS, ALL_KEYS: ALL_KEYS,
    normalizeProfile: normalizeProfile, normalizePosted: normalizePosted, normalizeMade: normalizeMade,
    migrate: migrate, packBackup: packBackup, unpackBackup: unpackBackup };
  root.FBGPBdsStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
