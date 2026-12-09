/* Bản BĐS: tự đăng hằng ngày.
 * - Mỗi ngày bốc ngẫu nhiên giờ đăng trong các "khung giờ đẹp" đã bật (mỗi khung tối đa 1 lượt).
 * - Mỗi lượt: lấy tin mới nhất trên web CHƯA từng đăng → tạo bài mẫu (ảnh dấu tên miền + thẻ QR)
 *   → chạy chiến dịch Tự động vào các danh sách nhóm đã chọn.
 * - Tin đã đăng (thành công hoặc chờ duyệt ở ≥1 nhóm) không bao giờ đăng lại cho tới khi người dùng bấm "Đặt lại".
 * Nạp từ background.js (importScripts) – dùng chung startCampaign/getState/resumeCampaign. */
(function () {
  'use strict';
  const BB = self.FBGPBdsBuild;

  const SCHED_KEY = 'bdsSchedule';
  const POSTED_KEY = 'bdsPosted';     // { '<kind>:<slug>': { time, title, ok } }
  const PLAN_KEY = 'bdsDayPlan';      // { date, slots: [{ time:'HH:MM', window, status, note, runId, slug }] }
  const LOG_KEY = 'bdsSchedLog';      // [{ t, msg, kind }] – 60 dòng gần nhất
  const ALARM_TICK = 'bds-tick';
  const GRACE_MIN = 90;               // trễ quá 90 phút (máy tắt, đang chạy lượt khác…) thì bỏ lượt đó
  const AUTO_TPL_KEEP_DAYS = 14;      // bài mẫu tự tạo cũ hơn 14 ngày được dọn (kèm ảnh)

  const DEFAULT_SCHEDULE = {
    enabled: false,
    // Khung giờ đẹp đăng tin BĐS: sáng trước giờ làm, trưa nghỉ, chiều tan tầm, tối sau ăn
    windows: [
      { name: 'Sáng sớm', from: '06:45', to: '08:15', on: true },
      { name: 'Trưa', from: '11:15', to: '12:45', on: true },
      { name: 'Chiều', from: '16:45', to: '17:45', on: false },
      { name: 'Tối', from: '19:30', to: '21:30', on: true },
      { name: 'Khuya', from: '21:30', to: '22:30', on: false }
    ],
    perDay: 2,          // số lượt/ngày (mỗi lượt 1 tin)
    listIds: [],
    maxGroups: 15,
    delayMin: 60,
    delayMax: 150
  };
  self.BDS_DEFAULT_SCHEDULE = DEFAULT_SCHEDULE;

  let ticking = false;

  function toMin(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function fromMin(n) {
    const p = function (x) { return (x < 10 ? '0' : '') + x; };
    return p(Math.floor(n / 60)) + ':' + p(n % 60);
  }

  async function getSchedule() {
    const d = await chrome.storage.local.get(SCHED_KEY);
    return Object.assign({}, DEFAULT_SCHEDULE, d[SCHED_KEY] || {});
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

  /** Bốc giờ ngẫu nhiên cho một ngày: chọn ngẫu nhiên `perDay` khung trong các khung đang bật. */
  function makePlan(sched, date, afterMin) {
    // afterMin: chỉ bốc giờ sau thời điểm này (lập lịch giữa ngày không được chạy bù các giờ đã qua)
    const after = afterMin == null ? -1 : afterMin;
    const wins = (sched.windows || []).filter(function (w) {
      const a = toMin(w.from), b = toMin(w.to);
      return w.on && a != null && b != null && b > a && b > after + 1;
    });
    const n = Math.max(0, Math.min(Number(sched.perDay) || 0, wins.length));
    const chosen = C.shuffle(wins).slice(0, n);
    const slots = chosen.map(function (w) {
      const a = Math.max(toMin(w.from), after + 1), b = toMin(w.to);
      return { time: fromMin(a + Math.floor(Math.random() * (b - a))), window: (w.name ? w.name + ' ' : '') + w.from + '–' + w.to, status: 'planned', note: '' };
    }).sort(function (x, y) { return toMin(x.time) - toMin(y.time); });
    return { date: date, slots: slots, sig: planSig(sched) };
  }
  function nowMinutes() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function planSig(sched) {
    return JSON.stringify([sched.perDay, (sched.windows || []).filter(function (w) { return w.on; }).map(function (w) { return w.from + w.to; })]);
  }

  async function todayPlan(sched, forceNew) {
    const date = C.localDate();
    const d = await chrome.storage.local.get(PLAN_KEY);
    let plan = d[PLAN_KEY];
    if (forceNew || !plan || plan.date !== date) {
      plan = makePlan(sched, date, nowMinutes());
      await chrome.storage.local.set({ [PLAN_KEY]: plan });
    } else if (plan.sig !== planSig(sched)) {
      // đổi khung giờ giữa ngày: giữ lượt đã chạy, bốc lại các lượt chưa tới
      const fresh = makePlan(sched, date, nowMinutes());
      const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
      const kept = plan.slots.filter(function (s) { return s.status !== 'planned'; });
      const add = fresh.slots.filter(function (s) { return toMin(s.time) > nowMin; }).slice(0, Math.max(0, (Number(sched.perDay) || 0) - kept.length));
      plan = { date: date, slots: kept.concat(add).sort(function (x, y) { return toMin(x.time) - toMin(y.time); }), sig: fresh.sig };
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

  /** Tin mới nhất trên web chưa từng đăng (bỏ qua tin trong `exclude`). */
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
    const profile = await BB.getProfile();
    const posted = (await chrome.storage.local.get(POSTED_KEY))[POSTED_KEY] || {};
    const item = await pickListing(profile, posted);
    if (!item) return { skipped: true, msg: 'Hết tin mới chưa đăng trên web – không đăng lượt này' };
    const built = await BB.buildTemplate({ kind: 'listing', item: item, profile: profile, auto: true });
    const run = await startCampaign({
      templateId: built.tpl.id, groups: groups, mode: 'auto', shuffle: true,
      maxGroups: sched.maxGroups, delayMin: sched.delayMin, delayMax: sched.delayMax,
      contentSource: 'spintax', postKind: 'template', cycleMode: 'day', scheduled: slotTime || 'manual'
    });
    return { runId: run.runId, slug: item.slug, msg: 'Đăng “' + B_safe(item.title) + '” vào ' + Math.min(groups.length, sched.maxGroups) + ' nhóm' };
  }
  function B_safe(s) { return String(s || '').slice(0, 80); }

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const sched = await getSchedule();
      if (!sched.enabled) return;
      await cleanupAutoTemplates();
      const plan = await todayPlan(sched, false);
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      for (const slot of plan.slots) {
        if (slot.status !== 'planned') continue;
        const t = toMin(slot.time);
        if (nowMin < t) break;
        if (nowMin - t > GRACE_MIN) {
          await setSlot(slot.time, { status: 'missed', note: 'Lỡ giờ (máy/Chrome không chạy hoặc đang bận lượt khác)' });
          await log('Bỏ lượt ' + slot.time + ': trễ quá ' + GRACE_MIN + ' phút', 'warn');
          continue;
        }
        const cur = await getState();
        if (cur && (cur.status === 'running' || cur.status === 'paused')) return; // chờ lượt đang chạy xong
        await setSlot(slot.time, { status: 'starting' });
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
        return; // mỗi lần tick chỉ bắt đầu 1 lượt
      }
    } catch (e) {
      console.warn('[BDS] tick', e);
    } finally {
      ticking = false;
    }
  }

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
      if (ids.length) await self.FBGPDB.deleteImages(ids).catch(function () {});
    }
    await chrome.storage.local.set(upd);
  }

  async function ensureAlarm() {
    const a = await chrome.alarms.get(ALARM_TICK);
    if (!a) await chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1, delayInMinutes: 0.5 });
  }

  chrome.alarms.onAlarm.addListener(function (alarm) { if (alarm.name === ALARM_TICK) tick(); });
  chrome.runtime.onInstalled.addListener(function () { ensureAlarm(); });
  chrome.runtime.onStartup.addListener(function () {
    ensureAlarm();
    // Chrome vừa mở lại giữa một lượt tự đăng: background đã chuyển sang Tạm dừng → tự chạy tiếp
    setTimeout(async function () {
      const s = await getState();
      if (s && s.status === 'paused' && s.config && s.config.scheduled) {
        try { await resumeCampaign(); await log('Chrome mở lại: chạy tiếp lượt tự đăng đang dở', 'info'); } catch (e) { /* */ }
      }
    }, 30000);
  });
  ensureAlarm();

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
          const s = Object.assign({}, DEFAULT_SCHEDULE, msg.schedule || {});
          await chrome.storage.local.set({ [SCHED_KEY]: s });
          await ensureAlarm();
          const plan = s.enabled ? await todayPlan(s, false) : null;
          await log(s.enabled ? 'Đã bật/lưu lịch tự đăng' : 'Đã tắt lịch tự đăng', 'info');
          return plan;
        })());
      case 'BDS_SCHED_REROLL':
        return reply((async function () {
          const s = await getSchedule();
          const d = await chrome.storage.local.get(PLAN_KEY);
          const old = d[PLAN_KEY];
          const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
          const fresh = makePlan(s, C.localDate(), nowMinutes());
          if (old && old.date === fresh.date) {
            const kept = old.slots.filter(function (x) { return x.status !== 'planned'; });
            fresh.slots = kept.concat(fresh.slots.filter(function (x) { return toMin(x.time) > nowMin; })
              .slice(0, Math.max(0, (Number(s.perDay) || 0) - kept.length)))
              .sort(function (x, y) { return toMin(x.time) - toMin(y.time); });
          }
          await chrome.storage.local.set({ [PLAN_KEY]: fresh });
          return fresh;
        })());
      case 'BDS_RUN_NOW':
        return reply((async function () {
          const cur = await getState();
          if (cur && (cur.status === 'running' || cur.status === 'paused')) throw new Error('Đang có chiến dịch chạy/tạm dừng');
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
    }
  });
})();
