/* Tự dò doc_id & mẫu biến GraphQL hiện hành của Facebook (tự phục hồi khi Facebook đổi API).
 *  - probeMain(args): hàm chạy trong MAIN world của trang facebook.com (chrome.scripting.executeScript({ world: 'MAIN', func })).
 *    PHẢI tự chứa (không dùng biến ngoài): hỏi hệ module của Facebook require('<Tên>_facebookRelayOperation') -> doc_id,
 *    đồng thời bọc tạm XMLHttpRequest.send / fetch để chép thân yêu cầu đầu tiên có fb_api_req_friendly_name khớp,
 *    thực hiện thao tác GIAO DIỆN không có tác dụng phụ (cuộn, mở hộp thoại cảm xúc rồi Esc, “Xem thêm bình luận”, mở menu “Bạn bè” rồi Esc).
 *  - parseBody / templateFrom / record / mergeOverride / candidates: hàm thuần cho service worker & Node test. */
(function (root) {
  'use strict';
  const STORE_KEY = 'fbApiDiscovered';
  const PROFILE_URL = 'https://www.facebook.com/me';
  const FRIENDS_URL = 'https://www.facebook.com/me/friends';
  // trang + thao tác dùng để Facebook tự nạp module của từng truy vấn
  const PLAN = {
    friends: { page: 'friends', action: 'scroll', label: 'Danh sách bạn bè' },
    timeline: { page: 'profile', action: 'scroll', label: 'Bài viết trên trang cá nhân' },
    reactors: { page: 'profile', action: 'reactions', label: 'Người bày tỏ cảm xúc' },
    comments: { page: 'profile', action: 'comments', label: 'Người bình luận' },
    unfriend: { page: 'friend', action: 'friendMenu', label: 'Huỷ kết bạn' }
  };

  /* eslint-disable no-var */
  /** Chạy trong trang (MAIN world). args = { names: { key: friendlyName }, action, waitMs, capture } -> { ids, captured, action, url } */
  function probeMain(args) {
    var w = window; var d = document;
    var names = (args && args.names) || {}; var keys = Object.keys(names);
    var waitMs = Math.max(0, Number(args && args.waitMs) || 0);
    var out = { ids: {}, captured: {}, action: 'none', url: String(location.href), hasRequire: typeof w.require === 'function' };
    var byName = {}; keys.forEach(function (k) { byName[names[k]] = k; });
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function resolveIds() {
      keys.forEach(function (k) {
        if (out.ids[k]) return;
        try { var v = typeof w.require === 'function' ? w.require(names[k] + '_facebookRelayOperation') : null; if (v != null && /^\d{6,}$/.test(String(v))) out.ids[k] = String(v); }
        catch (e) { /* module chưa nạp */ }
      });
    }
    function bodyStr(b) {
      try {
        if (b == null) return '';
        if (typeof b === 'string') return b;
        if (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) return b.toString();
        if (typeof FormData !== 'undefined' && b instanceof FormData) { var p = new URLSearchParams(); b.forEach(function (v, k) { if (typeof v === 'string') p.append(k, v); }); return p.toString(); }
      } catch (e) { /* */ }
      return '';
    }
    function grab(url, b) {
      try {
        var s = bodyStr(b);
        if (!s || s.indexOf('fb_api_req_friendly_name') < 0) return;
        var m = /(?:^|&)fb_api_req_friendly_name=([^&]*)/.exec(s);
        var fn = m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
        var k = byName[fn];
        if (k && !out.captured[k]) out.captured[k] = { body: s.slice(0, 30000), url: String(url || '') };
        // chế độ "chép mọi truy vấn khớp": ghi tên + thân (+ phản hồi) để tìm truy vấn phân trang chưa biết tên
        if (allRe && fn && allRe.test(fn) && out.all.length < 40) { var rec = { name: fn, body: s.slice(0, 30000), response: '' }; out.all.push(rec); return rec; }
      } catch (e) { /* */ }
      return null;
    }
    var allRe = null; out.all = [];
    try { if (args && args.match) allRe = new RegExp(args.match, 'i'); } catch (e) { allRe = null; }
    function keepResp(rec, text) { if (rec && args.responses && typeof text === 'string') rec.response = text.slice(0, 400000); }
    var XP = w.XMLHttpRequest && w.XMLHttpRequest.prototype; var oOpen = XP && XP.open; var oSend = XP && XP.send; var oFetch = w.fetch;
    var mOpen, mSend, mFetch;
    if (args.capture !== false) {
      if (XP && oOpen && oSend) {
        mOpen = function (m, u) { try { this.__fbgpU = u; } catch (e) { /* */ } return oOpen.apply(this, arguments); };
        mSend = function (b) {
          var rec = grab(this.__fbgpU, b); var x = this;
          if (rec && args.responses) { try { x.addEventListener('load', function () { try { keepResp(rec, x.responseText); } catch (e) { /* */ } }); } catch (e) { /* */ } }
          return oSend.apply(this, arguments);
        };
        XP.open = mOpen; XP.send = mSend;
      }
      if (typeof oFetch === 'function') {
        mFetch = function (input, init) {
          var rec = grab(typeof input === 'string' ? input : input && input.url, init && init.body);
          var p = oFetch.apply(this, arguments);
          if (rec && args.responses && p && p.then) p.then(function (r) { try { r.clone().text().then(function (t) { keepResp(rec, t); }); } catch (e) { /* */ } }, function () {});
          return p;
        };
        w.fetch = mFetch;
      }
    }
    function restore() {
      if (XP && mSend && XP.send === mSend) XP.send = oSend;
      if (XP && mOpen && XP.open === mOpen) XP.open = oOpen;
      if (mFetch && w.fetch === mFetch) w.fetch = oFetch;
    }
    function visible(el) { try { return !el.closest('[hidden], [aria-hidden="true"]'); } catch (e) { return true; } }
    function bad(el) { return /unfriend|huỷ kết bạn|hủy kết bạn|block|chặn|report|báo cáo|delete|xoá|xóa/i.test(String(el.textContent || '') + ' ' + String(el.getAttribute && el.getAttribute('aria-label') || '')); }
    function bySel(sels, root) { for (var i = 0; i < sels.length; i++) { var l = (root || d).querySelectorAll(sels[i]); for (var j = 0; j < l.length; j++) if (visible(l[j]) && !bad(l[j])) return l[j]; } return null; }
    function byText(re, root) {
      var l = (root || d).querySelectorAll('[role="button"], span, div[tabindex]');
      for (var i = 0; i < l.length; i++) { var t = String(l[i].textContent || '').trim(); if (t.length < 80 && re.test(t) && visible(l[i]) && !bad(l[i])) return l[i].closest('[role="button"]') || l[i]; }
      return null;
    }
    function esc() {
      try {
        ['keydown', 'keyup'].forEach(function (ty) { (d.activeElement || d.body).dispatchEvent(new KeyboardEvent(ty, { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })); });
        var c = bySel(['[role="dialog"] [aria-label="Close"]', '[role="dialog"] [aria-label="Đóng"]']); if (c) c.click();
      } catch (e) { /* */ }
    }
    function done() {
      resolveIds();
      if (allRe) return out.all.some(function (r) { return /cursor/i.test(r.body) && (!args.responses || r.response); }) && keys.every(function (k) { return out.ids[k]; });
      return keys.every(function (k) { return out.ids[k] && (args.capture === false || out.captured[k]); });
    }
    async function waitDone(ms) { var t0 = Date.now(); while (!done() && Date.now() - t0 < ms) await sleep(250); }
    async function scroll() {
      for (var i = 0; i < (args.scrolls || 4) && !done(); i++) { try { w.scrollBy(0, (w.innerHeight || 800) * 1.5); } catch (e) { /* */ } await sleep(900); }
      await waitDone(waitMs / 2);
      try { w.scrollTo(0, 0); } catch (e) { /* */ }
    }
    async function act() {
      var a = args.action || 'none';
      if (a === 'scroll') { out.action = 'scrolled'; await scroll(); return; }
      if (a === 'reactions') {
        var el = bySel(['[role="button"][aria-label^="See who reacted"]', '[role="button"][aria-label*="reacted to this"]', '[role="button"][aria-label^="Xem ai đã bày tỏ cảm xúc"]']) ||
          byText(/^(All reactions:|Tất cả cảm xúc:)/i);
        if (!el) { await scroll(); el = byText(/^(All reactions:|Tất cả cảm xúc:)/i); }
        if (!el) { out.action = 'not_found'; return; }
        el.click(); out.action = 'clicked';
        await sleep(1500);
        var dlg = d.querySelector('[role="dialog"]');
        var tabs = dlg ? dlg.querySelectorAll('[role="tab"]') : [];
        if (tabs.length > 1 && !done()) { tabs[1].click(); await sleep(1200); }
        if (tabs.length > 0 && !done()) { tabs[0].click(); }
        await waitDone(waitMs);
        esc(); return;
      }
      if (a === 'comments') {
        var re = /^(View more comments|View \d+ more comments?|View previous comments|See more comments|Xem thêm bình luận|Xem thêm \d+ bình luận|Xem các bình luận trước|Xem bình luận trước)/i;
        var c = byText(re);
        if (!c) { await scroll(); c = byText(re); }
        if (!c) { out.action = 'not_found'; return; }
        c.click(); out.action = 'clicked';
        await waitDone(waitMs);
        if (d.querySelector('[role="dialog"]')) esc();
        return;
      }
      if (a === 'friendMenu') {
        var b = bySel(['[role="button"][aria-label="Friends"]', '[role="button"][aria-label="Bạn bè"]']);
        if (!b) { out.action = 'not_found'; return; }
        b.click(); out.action = 'clicked';
        await waitDone(waitMs);
        esc(); return;
      }
      await waitDone(waitMs);
    }
    return (async function () {
      try { resolveIds(); if (!done()) await act(); resolveIds(); }
      catch (e) { out.error = String(e && e.message || e); }
      finally { restore(); }
      return out;
    })();
  }
  /* eslint-enable no-var */

  // ------------------------------------------------------------ hàm thuần
  /** Thân x-www-form-urlencoded -> { friendlyName, docId, variables } (variables = object hoặc null). */
  function parseBody(body) {
    const p = new URLSearchParams(String(body || ''));
    let variables = null;
    try { const v = JSON.parse(p.get('variables') || 'null'); if (v && typeof v === 'object') variables = v; } catch (e) { variables = null; }
    const docId = p.get('doc_id');
    return { friendlyName: p.get('fb_api_req_friendly_name') || null, docId: docId && /^\d{6,}$/.test(docId) ? docId : null, variables: variables };
  }
  function placeholders(tpl, base, out) {
    out = out || [];
    if (typeof tpl === 'string' && /^\{\{\w+\}\}$/.test(tpl)) out.push({ path: base, value: tpl });
    else if (tpl && typeof tpl === 'object' && !Array.isArray(tpl)) Object.keys(tpl).forEach(function (k) { placeholders(tpl[k], base.concat([k]), out); });
    return out;
  }
  /** Mẫu biến: lấy biến THẬT Facebook vừa gửi (có cả biến mới bắt buộc), thay các chỗ của mình ({{cursor}}, {{collectionId}}…) bằng chỗ trống. */
  function templateFrom(captured, ours) {
    if (!captured || typeof captured !== 'object') return null;
    const out = JSON.parse(JSON.stringify(captured));
    placeholders(ours || {}, []).forEach(function (ph) {
      let x = out;
      for (let i = 0; i < ph.path.length - 1; i++) {
        const k = ph.path[i];
        if (!x[k] || typeof x[k] !== 'object') x[k] = {};
        x = x[k];
      }
      x[ph.path[ph.path.length - 1]] = ph.value;
    });
    return out;
  }
  /** Kết quả probeMain -> bản ghi mới cho từng truy vấn (gộp vào bản cũ). */
  function record(prev, probe, cfg, now) {
    const next = Object.assign({}, prev || {});
    const found = {};
    Object.keys(PLAN).forEach(function (k) {
      if (!probe || !cfg.queries[k]) return;
      const cap = probe.captured && probe.captured[k] ? parseBody(probe.captured[k].body) : null;
      const docId = (probe.ids && probe.ids[k]) || (cap && cap.docId) || null;
      if (!docId) return;
      const old = next[k] || {};
      const tpl = cap && cap.variables ? templateFrom(cap.variables, cfg.queries[k].variables) : (old.docId === docId ? old.variablesTemplate || null : null);
      next[k] = { docId: docId, variablesTemplate: tpl, at: now, source: (probe.ids && probe.ids[k] ? 'require' : '') + (cap ? (probe.ids && probe.ids[k] ? '+' : '') + 'capture' : ''), friendlyName: cfg.queries[k].friendlyName };
      found[k] = { docId: docId, vars: !!tpl, changed: old.docId !== docId };
    });
    return { store: next, found: found };
  }
  /** Ghi đè gửi cho content script: dò được > fbApiOverride của người dùng > mặc định. forced = { key: docId } (thử doc_id dự phòng). */
  function mergeOverride(userOv, disc, forced) {
    const out = { queries: {} };
    if (userOv && userOv.messages) out.messages = userOv.messages;
    const keys = {};
    [userOv && userOv.queries, disc, forced].forEach(function (o) { Object.keys(o || {}).forEach(function (k) { if (PLAN[k] || (userOv && userOv.queries && userOv.queries[k])) keys[k] = 1; }); });
    Object.keys(keys).forEach(function (k) {
      let q = null;
      const dd = disc && disc[k];
      if (dd && dd.docId) { q = { docId: dd.docId }; if (dd.variablesTemplate) q.variables = dd.variablesTemplate; }
      else if (userOv && userOv.queries && userOv.queries[k]) q = Object.assign({}, userOv.queries[k]);
      if (forced && forced[k]) q = Object.assign({}, q || {}, { docId: forced[k] });
      if (q) out.queries[k] = q;
    });
    return out;
  }
  /** Thứ tự doc_id thử: dò được, ghi đè, mặc định, doc_id cũ (dự phòng cuối). */
  function candidates(cfg, key, disc, userOv) {
    const q = cfg.queries[key] || {};
    const list = [disc && disc[key] && disc[key].docId, userOv && userOv.queries && userOv.queries[key] && userOv.queries[key].docId, q.docId].concat(q.legacyDocIds || []);
    return list.filter(function (x, i) { return x && list.indexOf(x) === i; });
  }
  function ageText(at, now) {
    if (!at) return 'chưa dò';
    const m = Math.round(((now || Date.now()) - at) / 60000);
    if (m < 1) return 'vừa xong';
    if (m < 60) return m + ' phút trước';
    const h = Math.round(m / 60);
    return h < 48 ? h + ' giờ trước' : Math.round(h / 24) + ' ngày trước';
  }
  function failMsg(key, detail) {
    const lbl = (PLAN[key] && PLAN[key].label) || key;
    return 'Không tự dò được mã API mới của Facebook cho “' + lbl + '”' + (detail ? ' (' + detail + ')' : '') +
      '. Danh sách bạn bè đã tải và các bộ lọc không cần tương tác (khoá, tên lạ, không ảnh, giới tính, bạn chung) vẫn dùng được. Hãy thử “Nâng cao → Kiểm tra API” sau ít phút.';
  }

  const api = { STORE_KEY: STORE_KEY, PLAN: PLAN, PROFILE_URL: PROFILE_URL, FRIENDS_URL: FRIENDS_URL, probeMain: probeMain, parseBody: parseBody,
    templateFrom: templateFrom, record: record, mergeOverride: mergeOverride, candidates: candidates, ageText: ageText, failMsg: failMsg };
  root.FBGPDiscover = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
