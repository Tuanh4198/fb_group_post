/* Bản BĐS: tự đăng hằng ngày.
 * - Mỗi ngày bốc ngẫu nhiên giờ đăng trong các "khung giờ đẹp" đã bật (mỗi khung tối đa 1 lượt),
 *   chỉ trong "Giờ hoạt động" của mục Tốc độ & an toàn (nếu đang bật).
 * - Mỗi lượt: lấy tin mới nhất trên web CHƯA từng đăng → tạo bài mẫu (ảnh dấu tên miền + thẻ QR)
 *   → chạy chiến dịch Tự động vào các danh sách nhóm đã chọn. Chiến dịch đi qua startCampaign của bản chính nên
 *   theo đúng nhịp chạy, giới hạn ngày, giãn cách, tự đóng cửa sổ, thanh tiến trình đáy như mọi lượt đăng khác.
 * - Tin đã đăng (thành công hoặc chờ duyệt ở ≥1 nhóm) không bao giờ đăng lại cho tới khi người dùng bấm "Đặt lại".
 * - Lúc tạo bài (tải tin, đóng dấu ảnh, vẽ QR) ghi tiến trình vào khoá bdsTask -> hiện ở thanh tiến trình đáy.
 * Nạp từ background.js (importScripts, sau cùng) – dùng chung startCampaign/getState/resumeCampaign/update/addNote/pacingEff. */
(function () {
  'use strict';
  const BB = self.FBGPBdsBuild;
  const BS = self.FBGPBdsSched;
  const BST = self.FBGPBdsStore;

  const SCHED_KEY = 'bdsSchedule';
  const POSTED_KEY = 'bdsPosted';     // { '<kind>:<slug>': { time, title, groups, last } }
  const PLAN_KEY = 'bdsDayPlan';      // { date, slots: [{ time:'HH:MM', window, status, note, runId, slug }], sig }
  const LOG_KEY = 'bdsSchedLog';      // [{ t, msg, kind }] – 60 dòng gần nhất
  const TASK_KEY = 'bdsTask';         // tiến trình tạo bài của lượt tự đăng (thanh tiến trình đáy)
  const ALARM_TICK = 'bds-tick';
  const AUTO_TPL_KEEP_DAYS = 14;      // bài mẫu tự tạo cũ hơn 14 ngày được dọn (kèm ảnh)

  self.BDS_DEFAULT_SCHEDULE = BS.DEFAULT_SCHEDULE;

  let ticking = false;

  function nowMinutes() { const d = new Date(Date.now()); return d.getHours() * 60 + d.getMinutes(); }

  async function getSchedule() {
    const d = await chrome.storage.local.get(SCHED_KEY);
    return BS.normalizeSchedule(d[SCHED_KEY]).schedule;
  }

  async function log(msg, kind) {
    const d = await chrome.storage.local.get(LOG_KEY);
    const arr = (d[LOG_KEY] || []).concat([{ t: Date.now(), msg: msg, kind: kind || 'info' }]).slice(-60);
    await chrome.storage.local.set({ [LOG_KEY]: arr });
  }

  function notifyUser(title, msg) {
    try {
      chrome.notifications.create('bds-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', title: title, message: msg });
    } catch (e) { /* */ }
  }

  /** Giờ hoạt động của mục "Tốc độ & an toàn" (null: không giới hạn / chế độ cũ). */
  async function activeHours() {
    try {
      const eff = await pacingEff({});
      return !eff.legacy && eff.hoursOn && eff.hours ? { start: eff.hours.start, end: eff.hours.end } : null;
    } catch (e) { return null; }
  }

  /** Lý do đang bận (đã có lượt chạy/tạm dừng của bất kỳ loại nào) – chuỗi rỗng nếu rảnh. */
  async function busyReason() {
    const act = function (x) { return !!x && (x.status === 'running' || x.status === 'paused'); };
    if (act(await getState())) return 'đang có chiến dịch đăng bài chạy/tạm dừng';
    if (typeof getFinder === 'function' && act(await getFinder())) return 'đang có lượt tìm/tham gia nhóm';
    if (typeof getFriend === 'function' && act(await getFriend())) return 'đang có lượt kết bạn';
    if (typeof getFF === 'function' && act(await getFF())) return 'đang có lượt lọc bạn bè';
    return '';
  }

  async function todayPlan(sched, forceNew) {
    const date = C.localDate();
    const hours = await activeHours();
    const d = await chrome.storage.local.get(PLAN_KEY);
    let plan = d[PLAN_KEY];
    if (forceNew || !plan || plan.date !== date) {
      plan = BS.makePlan(sched, date, nowMinutes(), Math.random, hours);
      await chrome.storage.local.set({ [PLAN_KEY]: plan });
    } else if (plan.sig !== BS.planSig(sched, hours)) {
      // đổi khung giờ / giờ hoạt động giữa ngày: giữ lượt đã chạy, bốc lại các lượt chưa tới
      plan = BS.replan(plan, sched, date, nowMinutes(), Math.random, hours);
      await chrome.storage.local.set({ [PLAN_KEY]: plan });
    }
    return plan;
  }

  async function setSlot(time, patch) {
    const d = await chrome.storage.local.get(PLAN_KEY);
    const plan = d[PLAN_KEY];
    if (!plan) return;
    const s = plan.slots.find(function (x) { return x.time === time; });
    if (s) Object.assign(s, patch);
    await chrome.storage.local.set({ [PLAN_KEY]: plan });
  }

  async function setTask(t) {
    if (t) await chrome.storage.local.set({ [TASK_KEY]: Object.assign({ at: Date.now() }, t) });
    else await chrome.storage.local.remove(TASK_KEY);
  }

  /** Tin mới nhất trên web chưa từng đăng. */
  async function pickListing(profile, posted) {
    for (let page = 1; page <= 20; page++) {
      const d = await BB.api(profile, '/api/property/getproperties?page=' + page + '&limit=50');
      const list = d.properties || [];
      const hit = list.find(function (p) { return p.slug && !posted['listing:' + p.slug]; });
      if (hit) return hit;
      if (page >= (d.totalPages || 1)) break;
    }
    return null;
  }

  async function groupsFor(sched) {
    const d = await chrome.storage.local.get('groupLists');
    const lists = d.groupLists || [];
    const seen = Object.create(null);
    const out = [];
    (sched.listIds || []).forEach(function (lid) {
      const l = lists.find(function (x) { return x.id === lid; });
      if (!l) return;
      (l.groups || []).forEach(function (g) {
        const k = String(g.id).toLowerCase();
        if (seen[k]) { if (seen[k].listIds.indexOf(l.id) < 0) seen[k].listIds.push(l.id); return; }
        seen[k] = Object.assign({}, g, { list: l.name, listIds: [l.id] });
        out.push(seen[k]);
      });
    });
    return out;
  }

  /** Chạy một lượt: chọn tin → tạo bài mẫu → bắt đầu chiến dịch. Trả về mô tả ngắn. */
  async function runOnce(slotTime) {
    const sched = await getSchedule();
    const groups = await groupsFor(sched);
    if (!groups.length) throw new Error('Chưa chọn danh sách nhóm cho lịch tự đăng');
    const label = '🏠 Tự đăng BĐS' + (slotTime ? ' – lượt ' + slotTime : '');
    await setTask({ label: label, detail: 'Đang tìm tin mới nhất chưa đăng…' });
    try {
      const profile = await BB.getProfile();
      const posted = (await chrome.storage.local.get(POSTED_KEY))[POSTED_KEY] || {};
      const item = await pickListing(profile, posted);
      if (!item) {
        await setTask({ label: label, detail: 'Hết tin mới', end: 'Hết tin mới chưa đăng trên web', err: true });
        return { skipped: true, msg: 'Hết tin mới chưa đăng trên web – không đăng lượt này' };
      }
      const built = await BB.buildTemplate({ kind: 'listing', item: item, profile: profile, auto: true,
        onProgress: function (t, done, total) { if (t) setTask({ label: label, detail: t, done: done, total: total }).catch(function () {}); } });
      const run = await startCampaign({
        templateId: built.tpl.id, groups: groups, mode: 'auto', shuffle: true,
        maxGroups: sched.maxGroups, delayMin: sched.delayMin, delayMax: sched.delayMax,
        contentSource: 'spintax', postKind: 'template', cycleMode: 'day', scheduled: slotTime || 'manual'
      });
      await update(function (st) { if (st.runId !== run.runId) return false; addNote(st, label); });
      await setTask({ label: label, detail: '', end: 'Đã bắt đầu đăng “' + B_safe(item.title) + '”' });
      return { runId: run.runId, slug: item.slug, msg: 'Đăng “' + B_safe(item.title) + '” vào ' + Math.min(groups.length, sched.maxGroups) + ' nhóm' };
    } catch (e) {
      await setTask({ label: label, detail: '', end: 'Lỗi: ' + (e && e.message || e), err: true }).catch(function () {});
      throw e;
    }
  }
  function B_safe(s) { return String(s || '').slice(0, 80); }

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const sched = await getSchedule();
      if (!sched.enabled) { await ensureAlarm(sched); return; }
      await cleanupAutoTemplates();
      const plan = await todayPlan(sched, false);
      const job = BS.dueSlots(plan, nowMinutes(), BS.GRACE_MIN);
      for (const t of job.miss) {
        await setSlot(t, { status: 'missed', note: 'Lỡ giờ (máy/Chrome không chạy hoặc đang bận lượt khác)' });
        await log('Bỏ lượt ' + t + ': trễ quá ' + BS.GRACE_MIN + ' phút', 'warn');
      }
      const slot = job.due;
      if (!slot) return;
      const busy = await busyReason();
      if (busy) {
        // chờ lượt đang chạy xong (thử lại mỗi phút cho tới hết thời gian ân hạn)
        if (slot.note !== 'Đang chờ: ' + busy) await setSlot(slot.time, { note: 'Đang chờ: ' + busy });
        return;
      }
      await setSlot(slot.time, { status: 'starting', note: '' });
      try {
        const r = await runOnce(slot.time);
        if (r.skipped) {
          await setSlot(slot.time, { status: 'skipped', note: r.msg });
          await log('Lượt ' + slot.time + ': ' + r.msg, 'warn');
          notifyUser('BĐS Poster', r.msg);
        } else {
          await setSlot(slot.time, { status: 'started', note: r.msg, runId: r.runId, slug: r.slug });
          await log('Lượt ' + slot.time + ': ' + r.msg, 'info');
        }
      } catch (e) {
        await setSlot(slot.time, { status: 'error', note: e.message || String(e) });
        await log('Lượt ' + slot.time + ' lỗi: ' + (e.message || e), 'error');
        notifyUser('BĐS Poster – lượt tự đăng lỗi', e.message || String(e));
      }
    } catch (e) {
      console.warn('[BDS] tick', e);
    } finally {
      ticking = false;
    }
  }
  self.bdsTick = tick;

  /** Gọi từ handleResult: tin của bài mẫu BĐS đã lên ít nhất 1 nhóm → không đăng lại các ngày sau. */
  self.bdsOnItemDone = async function (s, item, status) {
    const b = s && s.config && s.config.bds;
    if (!b || !b.slug) return;
    if (status !== 'success' && status !== 'pending_approval') return;
    const key = b.kind + ':' + b.slug;
    const d = await chrome.storage.local.get(POSTED_KEY);
    const posted = Object.assign({}, d[POSTED_KEY] || {});
    const p = posted[key] || { time: Date.now(), title: b.title || s.config.templateName || '', groups: 0 };
    p.groups = (p.groups || 0) + 1;
    p.last = Date.now();
    posted[key] = p;
    await chrome.storage.local.set({ [POSTED_KEY]: posted });
  };

  /** Dọn bài mẫu tự tạo cũ (không đụng bài mẫu người dùng tạo tay). */
  async function cleanupAutoTemplates() {
    const d = await chrome.storage.local.get(['templates', 'bdsCleanupDay']);
    const today = C.localDate();
    if (d.bdsCleanupDay === today) return;
    const cur = await getState();
    const inUse = cur && cur.config && cur.config.templateId;
    const limit = Date.now() - AUTO_TPL_KEEP_DAYS * 86400000;
    const keep = [], drop = [];
    (d.templates || []).forEach(function (t) {
      if (t.bds && t.bds.auto && t.updatedAt < limit && t.id !== inUse) drop.push(t); else keep.push(t);
    });
    const upd = { bdsCleanupDay: today };
    if (drop.length) {
      upd.templates = keep;
      const ids = [].concat.apply([], drop.map(function (t) { return t.imageIds || []; }));
      if (ids.length && self.FBGPDB && typeof indexedDB !== 'undefined' && indexedDB) await self.FBGPDB.deleteImages(ids).catch(function () {});
    }
    await chrome.storage.local.set(upd);
  }

  /** Báo thức mỗi phút chỉ khi lịch đang bật (rảnh thì không đánh thức service worker). */
  async function ensureAlarm(sched) {
    if (!chrome.alarms) return;
    const s = sched || await getSchedule();
    if (!s.enabled) { await chrome.alarms.clear(ALARM_TICK); return; }
    const a = chrome.alarms.get ? await chrome.alarms.get(ALARM_TICK) : null;
    if (!a) await chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1, delayInMinutes: 0.5 });
  }

  /** Di trú dữ liệu BĐS của bản cũ (1.2.3.x) – chạy khi cài/cập nhật và khi worker thức dậy lần đầu. */
  async function migrateBds() {
    const d = await chrome.storage.local.get(BST.ALL_KEYS.concat(['templates']));
    if (d[BST.VERSION_KEY] === BST.VERSION) return false;
    const m = BST.migrate(d);
    if (Object.keys(m.set).length) await chrome.storage.local.set(m.set);
    for (const k of m.remove) { try { await chrome.storage.local.remove(k); } catch (e) { /* */ } }
    return m.changed;
  }
  self.bdsMigrate = migrateBds;

  chrome.alarms.onAlarm.addListener(function (alarm) { if (alarm.name === ALARM_TICK) tick(); });
  if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(function () { migrateBds().catch(function () {}).then(function () { return ensureAlarm(); }).catch(function () {}); });
  if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(function () {
    ensureAlarm().catch(function () {});
    // Chrome vừa mở lại giữa một lượt tự đăng: background đã chuyển sang Tạm dừng → tự chạy tiếp
    setTimeout(async function () {
      const s = await getState();
      if (s && s.status === 'paused' && s.config && s.config.scheduled) {
        try { await resumeCampaign(); await log('Chrome mở lại: chạy tiếp lượt tự đăng đang dở', 'info'); } catch (e) { /* */ }
      }
    }, 30000);
  });
  migrateBds().catch(function () {}).then(function () { return ensureAlarm(); }).catch(function () {});

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('BDS_') !== 0) return;
    const reply = function (p) {
      Promise.resolve(p).then(function (r) { sendResponse({ ok: true, result: r }); },
        function (e) { sendResponse({ ok: false, error: e && e.message ? e.message : String(e) }); });
      return true;
    };
    switch (msg.type) {
      case 'BDS_SCHED_SAVE':
        return reply((async function () {
          const s = BS.normalizeSchedule(msg.schedule || {}).schedule;
          await chrome.storage.local.set({ [SCHED_KEY]: s });
          await ensureAlarm(s);
          const plan = s.enabled ? await todayPlan(s, false) : null;
          await log(s.enabled ? 'Đã bật/lưu lịch tự đăng' : 'Đã tắt lịch tự đăng', 'info');
          return plan;
        })());
      case 'BDS_SCHED_REROLL':
        return reply((async function () {
          const s = await getSchedule();
          const d = await chrome.storage.local.get(PLAN_KEY);
          const fresh = BS.replan(d[PLAN_KEY], s, C.localDate(), nowMinutes(), Math.random, await activeHours());
          await chrome.storage.local.set({ [PLAN_KEY]: fresh });
          return fresh;
        })());
      case 'BDS_RUN_NOW':
        return reply((async function () {
          const busy = await busyReason();
          if (busy) throw new Error('Chưa chạy được: ' + busy);
          const r = await runOnce(null);
          await log('Chạy ngay: ' + r.msg, r.skipped ? 'warn' : 'info');
          return r;
        })());
      case 'BDS_RESET_POSTED':
        return reply((async function () {
          await chrome.storage.local.set({ [POSTED_KEY]: {} });
          await log('Đã đặt lại: mọi tin được coi là chưa đăng', 'warn');
          return true;
        })());
      case 'BDS_TICK':
        return reply(tick().then(function () { return true; }));
    }
  });
})();
