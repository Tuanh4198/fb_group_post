/* Content script "Kết bạn hàng loạt" – background tiêm theo yêu cầu (cùng content/selectors.js) vào trang cá nhân Facebook.
 *  - FBGP_FRIEND_ADD: chờ trang tải, lướt đọc 2–6 giây như người, tìm nút "Thêm bạn bè" ở PHẦN ĐẦU trang cá nhân
 *    (sau tên h1, trước khu "Những người bạn có thể biết", không nằm trong hộp thoại / băng chuyền gợi ý), bấm 1 lần,
 *    rồi xác nhận nút đổi thành "Huỷ lời mời".
 *  - Không bao giờ nhắn tin, chọc, theo dõi, chấp nhận lời mời hay bấm bất cứ nút nào khác.
 *  - Facebook chặn / giới hạn / yêu cầu đăng nhập, xác minh -> trả về stop: true (background dừng cả lượt). */
(function () {
  'use strict';
  if (globalThis.__FBGP_FRIEND_LOADED__) return;
  globalThis.__FBGP_FRIEND_LOADED__ = true;

  const SEL = globalThis.FBGP_SELECTORS;
  const FS = SEL.friend;
  const T = SEL.timing;
  const X = globalThis.FBGPFRIEND = { config: { speed: 1, skipVisibilityCheck: false }, job: null };

  class FrError extends Error {
    constructor(msg, opts) { super(msg); opts = opts || {}; this.status = opts.status || 'error'; this.stop = !!opts.stop; }
  }
  function checkCancel(job) { if (job && job.cancelled) throw new FrError('Đã dừng theo yêu cầu', { status: 'cancelled' }); }
  function sleep(ms, job) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms * X.config.speed)); }).then(function () { checkCancel(job); }); }
  function rand(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function textOf(el) {
    if (!el) return '';
    const t = (el.innerText !== undefined && el.innerText !== null) ? el.innerText : el.textContent;
    return String(t || '').replace(/\s+/g, ' ').trim();
  }
  function labelOf(el) { return String(el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(); }
  function nameOf(el) { return labelOf(el) || textOf(el); }
  function matchesAny(s, pats) { if (!s) return null; for (const p of pats) { if (p.test(s)) return p; } return null; }
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden],[aria-hidden="true"]')) return false;
    if (X.config.skipVisibilityCheck) {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.style && (n.style.display === 'none' || n.style.visibility === 'hidden')) return false;
      return true;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  function before(a, b) { return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }
  function clickEl(el) {
    try { el.scrollIntoView && el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) { /* */ }
    const PE = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
    const o = { bubbles: true, cancelable: true, composed: true, view: globalThis.window || null };
    el.dispatchEvent(new PE('pointerdown', o)); el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PE('pointerup', o)); el.dispatchEvent(new MouseEvent('mouseup', o));
    el.click();
  }
  async function waitUntil(fn, ms, job) {
    const end = Date.now() + ms * X.config.speed;
    for (;;) {
      checkCancel(job);
      let r = null;
      try { r = fn(); } catch (e) { r = null; }
      if (r) return r;
      if (Date.now() >= end) return null;
      await sleep(250, job);
    }
  }
  async function readPage(range, job) {
    if (!range) return;
    const total = rand(range[0], range[1]);
    const steps = rand(2, 3);
    for (let i = 0; i < steps; i++) {
      try { globalThis.scrollBy(0, rand(150, 520)); } catch (e) { /* */ }
      await sleep(total / steps * (0.6 + Math.random() * 0.8), job);
    }
    try { globalThis.scrollTo(0, 0); } catch (e) { /* */ }
    await sleep(rand(400, 1000), job);
  }

  // ------------------------------------------------------------ đọc trang
  function mainEl() { return document.querySelector(FS.main.join(',')) || document.body; }
  function needsLogin() {
    if (/facebook\.com\/(login|checkpoint)/i.test(location.href)) return true;
    return SEL.loginIndicators.some(function (s) { const el = document.querySelector(s); return el && isVisible(el); });
  }
  /** Câu chặn/giới hạn/xác minh trong hộp thoại / thông báo (hoặc cả trang nếu whole) -> đoạn văn bản, '' nếu không có. */
  function blockedMessage(whole) {
    const pats = FS.blocked.concat(FS.checkpoint);
    // hộp thoại / thông báo của Facebook (bỏ dải báo của tiện ích): trả về đúng câu thông báo
    const boxes = Array.from(document.querySelectorAll(SEL.noticeContainers.concat(['[role="alertdialog"]']).join(',')))
      .filter(function (el) { return isVisible(el) && !el.closest('#fbgp-friend-banner'); });
    for (const el of boxes) {
      const t = textOf(el);
      if (matchesAny(t, pats)) return t.slice(0, 220);
    }
    if (!whole) return '';
    const txt = textOf(mainEl());
    for (const p of pats) {
      const m = txt.match(p);
      if (m) return txt.slice(m.index, m.index + 160).trim();
    }
    return '';
  }
  /** Mốc bắt đầu khu gợi ý (tiêu đề "Những người bạn có thể biết"…) trong main – nút sau mốc này bị loại. */
  function suggestionMarks(main) {
    return Array.from(main.querySelectorAll('h2,h3,h4,span,div[role="heading"],[aria-label]')).filter(function (el) {
      const own = el.getAttribute('aria-label') || (el.children.length ? '' : textOf(el));
      return own && own.length < 80 && matchesAny(own, FS.suggestions);
    });
  }
  function inSuggestions(el, marks) {
    if (el.closest('[role="dialog"],[role="alertdialog"]')) return true;
    for (const m of marks) {
      if (before(m, el)) return true; // nằm sau tiêu đề gợi ý
      const box = m.closest('[role="region"],[role="list"],[aria-label]');
      if (box && box !== m && box.contains(el)) return true;
    }
    // băng chuyền / danh sách có nhiều nút "Thêm bạn bè" -> là danh sách gợi ý
    const list = el.closest('[role="list"],[role="listitem"]');
    if (list) {
      const host = list.getAttribute('role') === 'listitem' ? (list.parentElement || list) : list;
      const n = Array.from(host.querySelectorAll('[aria-label]')).filter(function (b) { return matchesAny(labelOf(b), FS.addButton); }).length;
      if (n >= 2) return true;
    }
    return false;
  }
  function headerButtons() {
    const main = mainEl();
    const h1 = main.querySelector('h1') || document.querySelector('h1');
    const marks = suggestionMarks(main);
    return Array.from(main.querySelectorAll('[role="button"],button,a[role="link"][aria-label],div[aria-label],span[aria-label]')).filter(function (el) {
      if (!isVisible(el)) return false;
      if (el.getAttribute('role') === 'tab' || el.closest('[role="tablist"]')) return false;
      if (el.tagName === 'A' && /\/friends\b|sk=friends/.test(el.getAttribute('href') || '')) return false;
      if (h1 && !before(h1, el) && !h1.contains(el)) return false; // nút của trang cá nhân nằm sau tên
      return !inSuggestions(el, marks);
    });
  }
  function firstMatch(btns, pats) {
    for (const b of btns) { const n = labelOf(b) || (b.children.length <= 2 ? textOf(b) : ''); if (n && matchesAny(n, pats)) return b; }
    return null;
  }
  function unavailable() {
    const t = textOf(mainEl()).slice(0, 600);
    return !!matchesAny(t, FS.unavailable);
  }
  /** Trạng thái trang cá nhân -> { state: 'add'|'sent'|'friends'|'respond'|'follow'|'none'|'unavailable', button, name } */
  function pageState() {
    const main = mainEl();
    const h1 = main.querySelector('h1') || document.querySelector('h1');
    const btns = headerButtons();
    const name = h1 ? textOf(h1) : '';
    const sent = firstMatch(btns, FS.requestSent);
    if (sent) return { state: 'sent', button: sent, name: name };
    const add = firstMatch(btns, FS.addButton);
    if (add) return { state: 'add', button: add, name: name };
    const fr = btns.find(function (b) { return b.tagName !== 'A' && matchesAny(labelOf(b) || textOf(b), FS.friends); });
    if (fr) return { state: 'friends', button: fr, name: name };
    const rs = firstMatch(btns, FS.respond);
    if (rs) return { state: 'respond', button: null, name: name };
    if (!h1 && unavailable()) return { state: 'unavailable', button: null, name: name };
    const fl = firstMatch(btns, FS.follow);
    if (fl) return { state: 'follow', button: null, name: name };
    return { state: h1 ? 'none' : 'unavailable', button: null, name: name };
  }

  // ------------------------------------------------------------ lớp phủ báo đang chạy
  function banner(text) {
    let b = document.getElementById('fbgp-friend-banner');
    if (!text) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div');
      b.id = 'fbgp-friend-banner';
      b.setAttribute('role', 'status');
      b.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483646;background:#14213d;color:#fff;' +
        'font:600 13px/1.4 system-ui,sans-serif;padding:8px 14px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.35);pointer-events:none;max-width:90vw;';
      (document.body || document.documentElement).appendChild(b);
    }
    b.textContent = text;
  }

  // ------------------------------------------------------------ gửi lời mời
  async function addFriend(msg, job) {
    const human = msg.human || {};
    const prog = msg.progress ? ' ' + msg.progress.index + '/' + msg.progress.total : '';
    banner('🤝 Tiện ích FB đang kết bạn' + prog + ' – đừng thao tác trên tab này');
    if (needsLogin()) throw new FrError('Facebook yêu cầu đăng nhập', { stop: true });
    // chờ trang hiện tên / nút
    const ready = await waitUntil(function () {
      if (blockedMessage(false)) return 'blocked';
      const s = pageState();
      return s.state !== 'none' && s.state !== 'unavailable' ? s : (document.querySelector('h1') && document.readyState === 'complete' ? s : null);
    }, T.profileLoad, job);
    const b0 = blockedMessage(!ready || ready === 'blocked');
    if (b0) throw new FrError(b0, { stop: true });
    await readPage(human.read || [2000, 6000], job);
    const b1 = blockedMessage(false);
    if (b1) throw new FrError(b1, { stop: true });
    const st = pageState();
    if (st.state === 'friends') return { status: 'friends', name: st.name };
    if (st.state === 'sent') return { status: 'sent', already: true, name: st.name, note: 'Đã gửi lời mời từ trước (chưa được chấp nhận)' };
    if (st.state === 'respond') return { status: 'no_button', name: st.name, note: 'Người này đã gửi lời mời cho bạn – hãy tự xác nhận' };
    if (st.state === 'follow') return { status: 'no_button', name: st.name, note: 'Chỉ theo dõi được (không có nút kết bạn)' };
    if (st.state === 'unavailable') return { status: 'no_button', name: st.name, note: 'Trang cá nhân không khả dụng' };
    if (st.state !== 'add') return { status: 'no_button', name: st.name, note: 'Không có nút kết bạn' };
    // chạy thử: làm mọi bước trừ cú bấm cuối cùng
    if (msg.dryRun) return { status: 'would_send', name: st.name, button: nameOf(st.button), note: 'Sẽ bấm nút “' + nameOf(st.button) + '” ở đầu trang (chạy thử – không gửi)' };
    await sleep(rand((human.step || [300, 1500])[0], (human.step || [300, 1500])[1]), job);
    checkCancel(job);
    clickEl(st.button);
    const res = await waitUntil(function () {
      if (blockedMessage(false)) return 'blocked';
      return pageState().state === 'sent' ? 'sent' : null;
    }, T.friendResult, job);
    const b2 = blockedMessage(res !== 'sent');
    if (b2) throw new FrError(b2, { stop: true });
    if (res === 'sent') return { status: 'sent', name: st.name };
    const dlg = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible).map(textOf).join(' ').slice(0, 160);
    return { status: 'error', name: st.name, error: dlg ? 'Facebook hiện hộp thoại: ' + dlg : 'Đã bấm nhưng không thấy “Huỷ lời mời” – hãy mở trang kiểm tra' };
  }

  async function run(msg) {
    const job = { token: msg.token, cancelled: false };
    X.job = job;
    try {
      return Object.assign({ ok: true }, await addFriend(msg, job));
    } catch (e) {
      return { ok: false, status: e.status || 'error', error: e.message || String(e), stop: !!e.stop };
    } finally {
      if (X.job === job) X.job = null;
    }
  }
  X.run = run; X.pageState = pageState; X.blockedMessage = blockedMessage; X.banner = banner;

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg, _s, sendResponse) {
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'FBGP_FRIEND_PING') { sendResponse({ ok: true, friend: true }); return; }
      if (msg.type === 'FBGP_FRIEND_CANCEL') { if (X.job) X.job.cancelled = true; sendResponse({ ok: true }); return; }
      if (msg.type === 'FBGP_FRIEND_BANNER') { banner(msg.text || ''); sendResponse({ ok: true }); return; }
      if (msg.type === 'FBGP_IDLE') { banner(''); return; }
      if (msg.type === 'FBGP_FRIEND_ADD') { run(msg).then(sendResponse); return true; }
    });
  }
})();
