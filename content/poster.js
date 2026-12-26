/* Content script: tự động điền & đăng bài trong 1 nhóm Facebook.
 * Nhận lệnh FBGP_POST từ background, gửi kết quả FBGP_RESULT về. */
(function () {
  'use strict';
  if (globalThis.__FBGP_POSTER_LOADED__) return;
  globalThis.__FBGP_POSTER_LOADED__ = true;

  const SEL = globalThis.FBGP_SELECTORS;
  const T = SEL.timing;

  const FBGP = globalThis.FBGP = {
    // speed < 1 để chạy nhanh trong test; skipVisibilityCheck cho jsdom (không có layout)
    config: { speed: 1, skipVisibilityCheck: false },
    job: null
  };

  class FBGPError extends Error {
    constructor(message, opts) {
      super(message);
      opts = opts || {};
      this.status = opts.status || 'error';
      this.stop = !!opts.stop;
    }
  }
  FBGP.FBGPError = FBGPError;

  // ---------------- tiện ích ----------------
  function rand(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }

  function checkCancel() {
    if (FBGP.job && FBGP.job.cancelled) throw new FBGPError('Đã dừng theo yêu cầu', { status: 'cancelled' });
  }

  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, Math.max(0, ms)); }).then(checkCancel);
  }

  // nhịp trong trang do background gửi kèm lệnh (lib/pacing.js): { read: [ms,ms], step: [ms,ms], typing: kế hoạch gõ }
  let STEP = null;
  function human(min, max) {
    const lo = min || (STEP ? STEP[0] : T.humanMin);
    const hi = max || (STEP ? STEP[1] : T.humanMax);
    return sleep(rand(lo, hi) * FBGP.config.speed);
  }

  /** Như người mới mở trang: cuộn xuống đọc vài bài (2–4 lần cuộn, bước khác nhau) trong khoảng read ms rồi cuộn lại lên đầu. */
  async function readPage(range) {
    if (!range) return;
    const total = rand(range[0], range[1]);
    const steps = rand(2, 4);
    for (let i = 0; i < steps; i++) {
      try { globalThis.scrollBy(0, (i === steps - 1 && Math.random() < 0.3 ? -1 : 1) * rand(180, 650)); } catch (e) { /* */ }
      await sleep(total / steps * (0.6 + Math.random() * 0.8) * FBGP.config.speed);
    }
    try { globalThis.scrollTo(0, 0); } catch (e) { /* */ }
    await human(400, 1100);
  }
  FBGP.readPage = readPage;

  async function waitFor(fn, timeout, interval) {
    const end = Date.now() + timeout;
    interval = interval || 250;
    for (;;) {
      checkCancel();
      let r = null;
      try { r = fn(); } catch (e) { if (e instanceof FBGPError) throw e; }
      if (r) return r;
      if (Date.now() >= end) return null;
      await sleep(interval);
    }
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden]')) return false;
    if (FBGP.config.skipVisibilityCheck) {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        if (n.style && (n.style.display === 'none' || n.style.visibility === 'hidden')) return false;
      }
      return true;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  }

  function textOf(el) {
    const t = (el.innerText !== undefined && el.innerText !== null) ? el.innerText : el.textContent;
    return String(t || '').replace(/\s+/g, ' ').trim();
  }

  function labelOf(el) {
    return String(el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  }

  function matchesAny(str, patterns) {
    if (!str) return false;
    for (const p of patterns) if (p.test(str)) return true;
    return false;
  }

  function qsaMulti(root, selectors) {
    const out = [];
    const seen = new Set();
    for (const s of selectors) {
      let list;
      try { list = root.querySelectorAll(s); } catch (e) { continue; }
      for (const el of list) if (!seen.has(el)) { seen.add(el); out.push(el); }
    }
    return out;
  }

  function fire(el, type, Ctor, init) {
    const C = Ctor || MouseEvent;
    el.dispatchEvent(new C(type, Object.assign({ bubbles: true, cancelable: true, composed: true, view: globalThis.window || null }, init || {})));
  }

  function clickEl(el) {
    try { el.scrollIntoView && el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) { /* bỏ qua */ }
    const PE = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
    fire(el, 'pointerdown', PE);
    fire(el, 'mousedown');
    fire(el, 'pointerup', PE);
    fire(el, 'mouseup');
    el.click();
  }

  function bodyText() {
    return textOf(document.body || document.documentElement);
  }

  function countMatches(text, patterns) {
    let n = 0;
    for (const p of patterns) {
      const g = new RegExp(p.source, p.flags.indexOf('g') >= 0 ? p.flags : p.flags + 'g');
      const m = text.match(g);
      if (m) n += m.length;
    }
    return n;
  }

  function noticeText() {
    return qsaMulti(document, SEL.noticeContainers).filter(isVisible).map(textOf).join(' \n ');
  }

  function checkBlocked() {
    const txt = noticeText();
    for (const p of SEL.blockedPatterns) {
      const m = txt.match(p);
      if (m) {
        const i = Math.max(0, m.index - 40);
        throw new FBGPError('Facebook giới hạn/chặn: "' + txt.slice(i, m.index + 120).trim() + '"', { stop: true });
      }
    }
  }

  // ---------------- tìm phần tử ----------------
  function findComposerTrigger() {
    const cands = qsaMulti(document, SEL.composerTrigger.selectors);
    let best = null;
    let bestLen = Infinity;
    for (const el of cands) {
      if (el.closest('[role="dialog"]')) continue;
      const label = labelOf(el);
      const text = textOf(el);
      if (text.length > 120 && !matchesAny(label, SEL.composerTrigger.patterns)) continue;
      if (!(matchesAny(label, SEL.composerTrigger.patterns) || matchesAny(text, SEL.composerTrigger.patterns))) continue;
      if (!isVisible(el)) continue;
      const len = (text || label).length;
      if (len < bestLen) { best = el; bestLen = len; }
    }
    if (!best) return null;
    return best.closest('[role="button"]') || best;
  }
  FBGP.findComposerTrigger = findComposerTrigger;

  /** Nhóm Mua & bán: tab "Thảo luận" (chỉ khi chưa có ô viết bài). -> { __fbgpDiscussion, el } | null */
  function findDiscussionTab() {
    const D = SEL.discussionTab;
    if (!D) return null;
    const els = qsaMulti(document, D.selectors).filter(isVisible);
    const el = els.find(function (a) { return matchesAny((a.textContent || '').trim(), D.patterns); }) || els[0];
    return el ? { __fbgpDiscussion: true, el: el } : null;
  }
  FBGP.findDiscussionTab = findDiscussionTab;

  function isExcludedEditor(ed) {
    return matchesAny(labelOf(ed), SEL.editorExcludePatterns) ||
      matchesAny(String(ed.getAttribute('aria-placeholder') || ''), SEL.editorExcludePatterns);
  }

  function findDialogWithEditor() {
    const dialogs = qsaMulti(document, SEL.dialog).filter(isVisible);
    for (let i = dialogs.length - 1; i >= 0; i--) {
      const d = dialogs[i];
      const ed = qsaMulti(d, SEL.editor).find(function (e) { return isVisible(e) && !isExcludedEditor(e); });
      if (ed) return { dialog: d, editor: ed };
    }
    return null;
  }
  FBGP.findDialogWithEditor = findDialogWithEditor;

  function findJoinButton() {
    return qsaMulti(document, ['[role="button"]', 'button']).find(function (el) {
      return isVisible(el) && (matchesAny(labelOf(el), SEL.joinButton) || matchesAny(textOf(el), SEL.joinButton));
    }) || null;
  }

  function findPostButton(dialog) {
    const cands = qsaMulti(dialog, SEL.postButton.selectors).filter(function (el) {
      return matchesAny(labelOf(el), SEL.postButton.patterns) || matchesAny(textOf(el), SEL.postButton.patterns);
    }).filter(isVisible);
    if (!cands.length) return null;
    const el = cands[cands.length - 1];
    return el.closest('[role="button"],button') || el;
  }
  FBGP.findPostButton = findPostButton;

  function isDisabled(el) {
    if (!el) return true;
    if (el.disabled) return true;
    const d = el.closest('[aria-disabled]');
    return !!(d && d.getAttribute('aria-disabled') === 'true');
  }

  function findFileInput(dialog) {
    const inDialog = qsaMulti(dialog, SEL.fileInput);
    if (inDialog.length) return inDialog[0];
    return null;
  }

  function findPhotoButton(dialog) {
    const cands = qsaMulti(dialog, SEL.photoButton.selectors).filter(function (el) {
      return matchesAny(labelOf(el), SEL.photoButton.patterns) || matchesAny(textOf(el), SEL.photoButton.patterns);
    }).filter(isVisible);
    return cands[0] || null;
  }

  function countThumbs(root) {
    return qsaMulti(root, SEL.thumbnail).length;
  }

  // ---------------- chèn nội dung ----------------
  function editorText(ed) { return textOf(ed); }

  function norm(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }

  /** Số đoạn (dòng) có chữ trong trình soạn thảo Lexical (mỗi dòng là 1 <p>); null nếu không đếm được. */
  function blockCount(ed) {
    const ps = ed.querySelectorAll('p');
    if (!ps.length) return null;
    let n = 0;
    ps.forEach(function (p) { if (String(p.textContent || '').trim()) n++; });
    return n;
  }
  function verifyText(ed, expected) {
    const want = norm(expected);
    if (!want) return true;
    const got = norm(editorText(ed));
    const head = want.slice(0, Math.min(30, want.length));
    if (!(got.indexOf(head) >= 0 && got.length >= want.length * 0.85)) return false;
    // xuống dòng phải được giữ: Facebook gộp mọi dòng thành 1 khối nếu chèn sai cách
    const lines = String(expected).split(/\r?\n/).filter(function (l) { return l.trim(); }).length;
    const blocks = blockCount(ed);
    if (lines >= 2 && blocks != null && blocks < lines) return false;
    return true;
  }
  FBGP.verifyText = verifyText;

  function selectAllIn(ed) {
    ed.focus();
    const sel = globalThis.getSelection && globalThis.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function placeCaretAtEnd(ed) {
    ed.focus();
    const sel = globalThis.getSelection && globalThis.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(ed);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function exec(cmd, val) {
    try { return document.execCommand(cmd, false, val); } catch (e) { return false; }
  }

  function clearEditor(ed) {
    if (!norm(editorText(ed))) return;
    selectAllIn(ed);
    exec('delete');
  }

  function makeDataTransfer() {
    if (typeof DataTransfer === 'undefined') throw new FBGPError('Trình duyệt không hỗ trợ DataTransfer');
    return new DataTransfer();
  }

  function pasteText(ed, text) {
    const dt = makeDataTransfer();
    dt.setData('text/plain', text);
    let evt;
    try {
      evt = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
    } catch (e) { evt = null; }
    if (!evt || !evt.clipboardData) {
      evt = new Event('paste', { bubbles: true, cancelable: true, composed: true });
      Object.defineProperty(evt, 'clipboardData', { value: dt });
    }
    ed.dispatchEvent(evt);
  }

  /** Xuống dòng trong trình soạn thảo của Facebook (Lexical): execCommand('insertParagraph') bị bỏ qua,
   *  nên thử beforeinput insertParagraph → execCommand → phím Enter, dừng ở cách làm tăng số đoạn. */
  async function newParagraph(ed) {
    const count = function () { return ed.querySelectorAll('p').length; };
    const before = count();
    // Lexical cập nhật DOM không đồng bộ -> chờ một nhịp rồi mới kiểm tra, tránh xuống dòng 2 lần
    const settled = async function () {
      for (let k = 0; k < 4; k++) { if (count() > before) return true; await sleep(25); }
      return count() > before;
    };
    try {
      ed.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true, composed: true }));
    } catch (e) { /* trình duyệt cũ */ }
    if (await settled()) { placeCaretAtEnd(ed); return true; }
    exec('insertParagraph');
    if (await settled()) { placeCaretAtEnd(ed); return true; }
    pressEnter(ed, false);
    if (await settled()) { placeCaretAtEnd(ed); return true; }
    return false;
  }
  FBGP.newParagraph = newParagraph;

  function pressEnter(ed, shift) {
    const init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, shiftKey: !!shift, bubbles: true, cancelable: true };
    ed.dispatchEvent(new KeyboardEvent('keydown', init));
    ed.dispatchEvent(new KeyboardEvent('keypress', init));
    ed.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  /** "Gõ như người": chèn từng cụm 1–6 ký tự (execCommand insertText) với độ trễ trong kế hoạch, xuống dòng = insertParagraph.
   *  Trình soạn thảo không nhận -> null (dán như cũ). */
  async function typeText(ed, plan, text) {
    if (!plan || !plan.chunks || !plan.chunks.length) return null;
    const joined = plan.chunks.map(function (c) { return c.nl ? '\n' : c.t; }).join('');
    if (norm(joined) !== norm(text)) return null; // kế hoạch không khớp nội dung
    placeCaretAtEnd(ed);
    await human(200, 500);
    clearEditor(ed);
    placeCaretAtEnd(ed);
    const t0 = Date.now();
    let planned = 0;
    for (let i = 0; i < plan.chunks.length; i++) {
      checkCancel();
      const c = plan.chunks[i];
      // gõ chậm hơn kế hoạch quá nhiều (Chrome bóp hẹn giờ của tab nền) -> dán phần còn lại
      const lagging = i > 0 && Date.now() - t0 > planned * (FBGP.config.speed || 1) + 20000;
      // tab bị ẩn (cửa sổ tự động bị che/thu nhỏ): Chrome làm chậm hẹn giờ ~1 giây/lần -> gõ tiếp sẽ quá giờ,
      // nên dán phần còn lại một lần
      if (i > 0 && (lagging || document.visibilityState === 'hidden')) {
        const rest = plan.chunks.slice(i).map(function (x) { return x.nl ? '\n' : x.t; }).join('');
        placeCaretAtEnd(ed);
        pasteText(ed, rest);
        break;
      }
      let ok;
      if (c.nl) { await newParagraph(ed); ok = true; }
      else ok = exec('insertText', c.t);
      if (!ok && i === 0) return null;
      planned += (c.d || 0);
      await sleep((c.d || 0) * FBGP.config.speed);
    }
    if (await waitFor(function () { return verifyText(ed, text); }, T.verifyText, 150)) return 'typed';
    return null;
  }
  FBGP.typeText = typeText;

  async function insertText(ed, text, plan) {
    if (plan) {
      try {
        const m = await typeText(ed, plan, text);
        if (m) return m;
      } catch (e) { if (e instanceof FBGPError && e.status === 'cancelled') throw e; }
    }
    placeCaretAtEnd(ed);
    await human(200, 500);
    clearEditor(ed);
    placeCaretAtEnd(ed);

    // Cách 1: sự kiện dán (paste) giả lập
    pasteText(ed, text);
    if (await waitFor(function () { return verifyText(ed, text); }, T.verifyText, 150)) return 'paste';

    // Cách 2: execCommand từng dòng
    clearEditor(ed);
    placeCaretAtEnd(ed);
    const lines = String(text).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]) exec('insertText', lines[i]);
      if (i < lines.length - 1) await newParagraph(ed);
      if (i % 5 === 4) await sleep(30 * FBGP.config.speed + 10);
    }
    if (await waitFor(function () { return verifyText(ed, text); }, T.verifyText, 150)) return 'execCommand';
    throw new FBGPError('Không chèn được nội dung vào ô viết bài (Facebook có thể đã đổi trình soạn thảo)');
  }
  FBGP.insertText = insertText;

  // ---------------- ảnh ----------------
  function dataUrlToFile(dataUrl, name, type) {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
    if (!m) throw new FBGPError('Dữ liệu ảnh không hợp lệ: ' + name);
    const mime = type || m[1] || 'image/jpeg';
    let bytes;
    if (m[2]) {
      const bin = atob(m[3]);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
    }
    return new File([bytes], name || ('anh-' + Date.now() + '.jpg'), { type: mime, lastModified: Date.now() });
  }
  FBGP.dataUrlToFile = dataUrlToFile;

  async function attachImages(dialog, images, strict) {
    if (!images || !images.length) return true;
    let input = findFileInput(dialog);
    if (!input) {
      const btn = findPhotoButton(dialog);
      if (btn) {
        clickEl(btn);
        await human();
        input = await waitFor(function () { return findFileInput(dialog); }, T.fileInput);
      }
    }
    if (!input) throw new FBGPError('Không tìm thấy nút tải ảnh trong hộp thoại đăng bài');

    const files = images.map(function (im) { return dataUrlToFile(im.dataUrl, im.name, im.type); });
    const before = countThumbs(dialog);
    const dt = makeDataTransfer();
    files.forEach(function (f) { dt.items.add(f); });
    try {
      input.files = dt.files;
    } catch (e) {
      throw new FBGPError('Không gán được ảnh vào ô chọn file: ' + e.message);
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));

    const ok = await waitFor(function () {
      checkBlocked();
      return countThumbs(dialog) - before >= files.length;
    }, T.imagesPerFile * files.length, 400);
    if (!ok && strict) throw new FBGPError('Ảnh không hiện trong bài viết sau khi tải lên (' + files.length + ' ảnh)');
    await human(800, 1600);
    return !!ok;
  }
  FBGP.attachImages = attachImages;

  // ---------------- chỉ báo "tab đang được extension điều khiển" ----------------
  // Viền phát sáng quanh màn hình + banner trên cùng, trong shadow DOM để CSS của Facebook không phá được.
  const OVERLAY_ID = 'fbgp-overlay';
  const TITLE_PREFIX = '🤖 ';
  const MSG_AUTO = '🤖 BĐS Poster đang tự động đăng bài – vui lòng không thao tác trên tab này';
  const MSG_REVIEW = 'Kiểm tra rồi bấm Đăng';
  const OVERLAY_CSS = [
    ':host{all:initial}',
    '.frame{position:fixed;inset:0;pointer-events:none;border:3px solid var(--c);border-radius:4px;',
    'box-shadow:inset 0 0 18px 2px var(--g),0 0 0 0 transparent;animation:fbgp-pulse 1.8s ease-in-out infinite}',
    '@keyframes fbgp-pulse{0%,100%{box-shadow:inset 0 0 10px 1px var(--g)}50%{box-shadow:inset 0 0 28px 6px var(--g)}}',
    '.banner{position:fixed;top:10px;left:50%;transform:translateX(-50%);pointer-events:auto;max-width:calc(100vw - 32px);',
    'display:flex;flex-wrap:wrap;gap:10px;align-items:center;background:#111827;color:#fff;padding:9px 14px;border-radius:10px;',
    'border:2px solid var(--c);box-shadow:0 8px 24px rgba(0,0,0,.35);font:600 14px/1.4 system-ui,"Segoe UI",Arial,sans-serif}',
    '.progress{font-weight:700;color:var(--c)}',
    '.note{flex-basis:100%;font-weight:500;font-size:12px;color:#fcd34d}',
    '.note:empty{display:none}',
    'button{font:700 13px/1.2 system-ui,"Segoe UI",Arial,sans-serif;border:0;border-radius:6px;padding:5px 10px;cursor:pointer;background:#374151;color:#fff}',
    'button:hover{filter:brightness(1.15)}',
    'button[data-act=skip]{background:#f59e0b;color:#111}',
    'button[data-act=stop]{background:#dc2626}',
    'button[data-armed]{outline:2px solid #fff}',
    ':host{--c:#1a73e8;--g:rgba(26,115,232,.55)}',
    ':host([data-state=review]){--c:#f59e0b;--g:rgba(245,158,11,.6)}',
    ':host([data-state=waiting]){--c:#1a73e8;--g:rgba(26,115,232,.3)}',
    ':host([data-state=paused]){--c:#f59e0b;--g:rgba(245,158,11,.35)}',
    '.wait{flex-basis:100%;height:6px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden}',
    '.wait[hidden]{display:none}',
    '.wait>i{display:block;height:100%;width:0;background:var(--c);transition:width .9s linear}',
    '@media (prefers-reduced-motion: reduce){.wait>i{transition:none}}',
    '@media (prefers-reduced-motion: reduce){.frame{animation:none}}'
  ].join('');
  const OV = { host: null, root: null, onSkip: null, msg: '', state: 'auto', progress: '' };

  function sendBg(msg, cb) {
    try {
      chrome.runtime.sendMessage(msg, function (resp) { void chrome.runtime.lastError; if (cb) cb(resp); });
    } catch (e) { if (cb) cb(null); }
  }

  function renderOverlay() {
    const r = OV.root;
    if (!r) return;
    OV.host.setAttribute('data-state', OV.state);
    r.querySelector('.msg').textContent = OV.msg || (OV.state === 'review' ? MSG_REVIEW : MSG_AUTO);
    r.querySelector('.progress').textContent = OV.progress;
    const skip = r.querySelector('[data-act=skip]');
    skip.hidden = !OV.onSkip;
  }

  /** Hiện (hoặc cập nhật) lớp phủ. opts: { mode, progress:{index,total} } */
  function showOverlay(opts) {
    opts = opts || {};
    if (opts.progress && opts.progress.total) OV.progress = opts.progress.index + '/' + opts.progress.total;
    if (!OV.host || !OV.host.isConnected) {
      const old = document.getElementById(OVERLAY_ID);
      if (old) old.remove();
      const host = document.createElement('div');
      host.id = OVERLAY_ID;
      host.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block');
      const root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
      root.innerHTML = '<style>' + OVERLAY_CSS + '</style><div class="frame"></div>' +
        '<div class="banner" role="status" aria-live="polite"><span class="msg"></span><span class="progress"></span>' +
        '<button type="button" data-act="skip" hidden>Bỏ qua nhóm này</button>' +
        '<button type="button" data-act="pause">Tạm dừng</button>' +
        '<button type="button" data-act="stop">Dừng</button><div class="wait" hidden><i></i></div><div class="note"></div></div>';
      root.querySelector('.banner').addEventListener('click', onOverlayClick);
      (document.body || document.documentElement).appendChild(host);
      OV.host = host; OV.root = root;
    }
    renderOverlay();
    return OV.host;
  }

  function overlayNote(t) { if (OV.root) OV.root.querySelector('.note').textContent = t || ''; }

  let stopArmTimer = null;
  function onOverlayClick(e) {
    const btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!btn) return;
    e.stopPropagation();
    e.preventDefault();
    const act = btn.getAttribute('data-act');
    if (act === 'skip') { if (OV.onSkip) OV.onSkip(); return; }
    if (act === 'pause') {
      btn.disabled = true;
      sendBg({ type: 'PAUSE' }, function () { overlayNote('⏸ Đã yêu cầu tạm dừng – sẽ dừng sau khi xử lý xong nhóm này.'); });
      return;
    }
    if (act === 'stop') {
      // bấm 2 lần để tránh dừng nhầm
      if (!btn.hasAttribute('data-armed')) {
        btn.setAttribute('data-armed', '1');
        btn.textContent = 'Bấm lần nữa để dừng';
        clearTimeout(stopArmTimer);
        stopArmTimer = setTimeout(function () { btn.removeAttribute('data-armed'); btn.textContent = 'Dừng'; }, 4000);
        return;
      }
      clearTimeout(stopArmTimer);
      btn.disabled = true;
      overlayNote('⏹ Đang dừng chiến dịch…');
      sendBg({ type: 'STOP' });
    }
  }

  // đếm ngược giữa 2 nhóm (background gửi FBGP_WAIT)
  let waitTimer = null;
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  /** Nhãn chờ đặc biệt (giống lib/pacing.js waitText): nghỉ giải lao / ngoài giờ / giãn cách / giãn nhịp. */
  function waitKindText(kind, remainSec, at) {
    const mmss = Math.floor(remainSec / 60) + ':' + p2(remainSec % 60);
    const d = new Date(at);
    const clock = d.getHours() + ':' + p2(d.getMinutes());
    if (kind === 'break') return '☕ Đang nghỉ giải lao ' + mmss;
    if (kind === 'hours') return '🌙 Ngoài giờ hoạt động – tiếp tục lúc ' + clock;
    if (kind === 'cooldown') return '⏳ Giãn cách giữa các lượt – bắt đầu lúc ' + clock;
    if (kind === 'spread') return 'Giãn nhịp vì sắp chạm giới hạn ngày – còn ' + mmss;
    return null;
  }
  FBGP.waitKindText = waitKindText;
  function showWait(m) {
    clearInterval(waitTimer);
    const skew = Date.now() - (m.now || Date.now()); // lệch đồng hồ giữa trang và background
    const nextAt = m.nextAt + skew;
    const pausedAt = m.pausedAt ? m.pausedAt + skew : null;
    OV.onSkip = null;
    OV.state = m.paused ? 'paused' : 'waiting';
    showOverlay({ progress: m.progress });
    const tick = function () {
      if (!OV.root) { clearInterval(waitTimer); return; }
      const ref = m.paused ? (pausedAt || Date.now()) : Date.now();
      const remain = Math.max(0, nextAt - ref);
      const total = Math.max(remain, m.total || remain, 1);
      const w = { remainSec: Math.ceil(remain / 1000), totalSec: Math.round(total / 1000), paused: !!m.paused };
      const special = waitKindText(m.kind, w.remainSec, nextAt);
      if (special) OV.msg = '🤖 ' + (m.paused ? '⏸ Tạm dừng – ' : '') + special + ' – tab này vẫn do BĐS Poster điều khiển';
      else OV.msg = '🤖 ' + (m.paused ? '⏸ Tạm dừng – còn ' + w.remainSec + 's / ' + w.totalSec + 's trước nhóm tiếp theo'
        : 'Chờ ' + w.remainSec + 's / ' + w.totalSec + 's trước nhóm tiếp theo – tab này vẫn do BĐS Poster điều khiển');
      renderOverlay();
      const bar = OV.root.querySelector('.wait');
      bar.hidden = false;
      bar.firstChild.style.width = Math.round((total - remain) * 100 / total) + '%';
      const pb = OV.root.querySelector('[data-act=pause]');
      pb.disabled = !!m.paused;
    };
    tick();
    if (!m.paused) waitTimer = setInterval(tick, 1000);
    setTitleControlled(true);
  }
  FBGP.showWait = showWait;

  function hideOverlay() {
    clearInterval(waitTimer);
    clearTimeout(stopArmTimer);
    if (OV.host) OV.host.remove();
    const old = document.getElementById(OVERLAY_ID);
    if (old) old.remove();
    OV.host = null; OV.root = null; OV.onSkip = null; OV.msg = ''; OV.state = 'auto'; OV.progress = '';
  }

  // tiền tố "🤖 " trên tiêu đề tab, giữ lại khi Facebook tự đổi tiêu đề
  let titleObs = null;
  let titleOn = false;
  function applyTitlePrefix() {
    if (!titleOn) return;
    const t = document.title || '';
    if (t.indexOf(TITLE_PREFIX) !== 0) document.title = TITLE_PREFIX + t;
  }
  function setTitleControlled(on) {
    if (on) {
      titleOn = true;
      applyTitlePrefix();
      if (!titleObs && typeof MutationObserver !== 'undefined') {
        titleObs = new MutationObserver(applyTitlePrefix);
        titleObs.observe(document.head || document.documentElement, { subtree: true, childList: true, characterData: true });
      }
    } else {
      titleOn = false;
      if (titleObs) { titleObs.disconnect(); titleObs = null; }
      let t = document.title || '';
      while (t.indexOf(TITLE_PREFIX) === 0) t = t.slice(TITLE_PREFIX.length);
      if (t !== document.title) document.title = t;
    }
  }

  function setControlled(on, opts) {
    if (on) { showOverlay(opts); setTitleControlled(true); }
    else { hideOverlay(); setTitleControlled(false); }
  }
  FBGP.showOverlay = showOverlay;
  FBGP.hideOverlay = hideOverlay;
  FBGP.setTitleControlled = setTitleControlled;
  FBGP.setControlled = setControlled;

  /** Banner nhắc nhở (dùng lớp phủ). onSkip -> hiện nút "Bỏ qua nhóm này" + chuyển màu vàng (chờ người dùng). */
  function showBanner(msg, onSkip) {
    OV.msg = msg;
    OV.onSkip = onSkip || null;
    if (onSkip) OV.state = 'review';
    return showOverlay();
  }
  function removeBanner() {
    OV.msg = ''; OV.onSkip = null; OV.state = 'auto';
    renderOverlay();
  }
  function highlight(el) {
    if (!el) return;
    el.style.outline = '4px solid #f59e0b';
    el.style.outlineOffset = '2px';
    el.style.borderRadius = '6px';
    el.style.boxShadow = '0 0 0 8px rgba(245,158,11,.35)';
  }

  function dialogClosed(dialog, editor) {
    return !dialog.isConnected || !isVisible(dialog) || !editor.isConnected;
  }

  function pendingCardText() {
    return qsaMulti(document, SEL.pendingCardContainers || []).filter(isVisible).map(textOf).join(' \n ');
  }
  function pendingCount() {
    return countMatches(noticeText() + '\n' + pendingCardText() + '\n' + bodyText(), SEL.pendingPatterns);
  }
  FBGP.pendingCount = pendingCount;

  /** Sau khi bấm Đăng: phát hiện "chờ duyệt" (VI + EN) ở hộp thoại kết quả, toast và thẻ chờ duyệt trong bảng tin. */
  async function detectOutcome(pendingBefore) {
    const speed = Math.max(FBGP.config.speed, 0.05);
    await sleep(T.afterPost * speed);
    checkBlocked();
    if (pendingCount() > pendingBefore) return 'pending_approval';
    // thẻ "Your post is pending" có thể hiện chậm hơn
    const found = await waitFor(function () { return pendingCount() > pendingBefore; }, (T.pendingPoll || 0) * speed, Math.max(20, 400 * speed));
    return found ? 'pending_approval' : 'success';
  }

  // ---------------- BĐS: bình luận đầu kèm link ----------------
  function snippetOf(text) {
    // dòng đầu có chữ (bỏ emoji/ký hiệu) – Facebook luôn hiện dòng đầu, kể cả khi rút gọn "Xem thêm"
    const first = String(text || '').split(/\n/).map(function (l) { return l.trim(); }).find(function (l) { return norm(l).length >= 8; }) || '';
    return normLetters(first).slice(0, 40);
  }

  function normLetters(t) { return norm(t).replace(/[^\p{L}\p{N}]/gu, ''); }

  /** Khung chứa bài vừa đăng: tìm phần chữ khớp dòng đầu rồi đi lên tới khung có ô/nút bình luận. */
  function findOwnPostArticle(snip) {
    if (!snip) return null;
    const msgs = qsaMulti(document, SEL.postMessage || ['div[dir="auto"]']).filter(function (m) {
      return !m.closest('[role="dialog"]') && !m.closest('[contenteditable="true"]') && normLetters(textOf(m)).indexOf(snip) >= 0;
    }).sort(function (x, y) { return textOf(x).length - textOf(y).length; }); // khối nhỏ nhất (đúng phần chữ của bài) trước
    for (const m of msgs) {
      let e = m;
      for (let i = 0; i < 40 && e && e !== document.body; i++) {
        if (findCommentBox(e) || findCommentButton(e)) return e;
        e = e.parentElement;
      }
    }
    // dự phòng: khung bài theo selector
    const arts = qsaMulti(document, SEL.feedArticle || ['[role="article"]']).filter(function (a) {
      return isVisible(a) && normLetters(textOf(a)).indexOf(snip) >= 0;
    });
    return arts.find(function (a) { return findCommentBox(a) || findCommentButton(a); }) || null;
  }

  function findCommentSubmit(box) {
    const root = box.closest('form') || (box.parentElement && box.parentElement.parentElement && box.parentElement.parentElement.parentElement);
    if (!root) return null;
    return qsaMulti(root, ['[role="button"][aria-label]', 'button[aria-label]', 'div[aria-label][tabindex]']).find(function (el) {
      return el !== box && isVisible(el) && !isDisabled(el) && matchesAny(el.getAttribute('aria-label') || '', SEL.commentSubmit || []);
    }) || null;
  }

  function isCommentBox(el) {
    if (!el || !isVisible(el)) return false;
    const lbl = (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('aria-placeholder') || '') + ' ' + (el.getAttribute('placeholder') || '');
    return matchesAny(lbl, SEL.commentBoxPatterns || []) && !matchesAny(lbl, SEL.commentBoxExcludePatterns || []);
  }

  function findCommentBox(root) {
    return qsaMulti(root, ['div[contenteditable="true"][role="textbox"]', '[contenteditable="true"]']).find(isCommentBox) || null;
  }

  function findCommentButton(root) {
    const c = SEL.commentButton || { selectors: [], patterns: [] };
    return qsaMulti(root, c.selectors).find(function (el) {
      return isVisible(el) && (matchesAny(labelOf(el), c.patterns) || matchesAny(textOf(el), c.patterns));
    }) || null;
  }

  /** Sau khi bài đã đăng (không chờ duyệt): tìm bài trong bảng tin và bình luận link. Không bao giờ ném lỗi. */
  async function postFirstComment(job) {
    try {
      const speed = Math.max(FBGP.config.speed, 0.05);
      const snip = snippetOf(job.text);
      if (!snip) return '💬 Không bình luận: bài không có chữ để nhận diện';
      try { globalThis.scrollTo(0, 0); } catch (e) { /* */ }
      await human(1500, 3000);
      const art = await waitFor(function () { checkBlocked(); return findOwnPostArticle(snip); }, (T.findOwnPost || 25000) * speed, 600);
      if (!art) return '💬 Chưa bình luận: không thấy bài vừa đăng trong bảng tin';
      try { art.scrollIntoView({ block: 'center' }); } catch (e) { /* */ }
      await human();

      let box = findCommentBox(art);
      let openedDialog = null;
      if (!box) {
        const before = qsaMulti(document, SEL.dialog).filter(isVisible).length;
        const btn = findCommentButton(art);
        if (!btn) return '💬 Chưa bình luận: không thấy nút Bình luận';
        clickEl(btn);
        box = await waitFor(function () {
          const dlgs = qsaMulti(document, SEL.dialog).filter(isVisible);
          if (dlgs.length > before) openedDialog = dlgs[dlgs.length - 1];
          return findCommentBox(openedDialog || art) || (openedDialog ? null : findCommentBox(document));
        }, (T.commentBox || 12000) * speed, 300);
      }
      if (!box) return '💬 Chưa bình luận: không thấy ô bình luận';
      await human();
      await insertText(box, job.comment);
      await human(500, 1200);
      pressEnter(box, false);
      // ô bình luận trống lại / biến mất = đã gửi; Facebook hiện thông báo chặn -> ném lỗi dừng chiến dịch
      const gone = function () { checkBlocked(); return !norm(editorText(box)) || !box.isConnected; };
      let sent = await waitFor(gone, 3000 * speed, 300);
      if (!sent) {
        // Enter chưa gửi được: bấm nút gửi bên cạnh ô bình luận
        const btn = findCommentSubmit(box);
        if (btn) { clickEl(btn); sent = await waitFor(gone, (T.commentSent || 15000) * speed, 400); }
      }
      if (openedDialog && openedDialog.isConnected) {
        await human(800, 1500);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      }
      return sent ? '💬 Đã bình luận link' : '💬 Đã điền bình luận nhưng chưa chắc đã gửi';
    } catch (e) {
      if (e instanceof FBGPError && e.stop) throw e;
      return '💬 Chưa bình luận: ' + (e && e.message ? e.message : String(e)).slice(0, 120);
    }
  }
  FBGP.postFirstComment = postFirstComment;

  // ---------------- quy trình đăng ----------------
  async function withComment(job, result) {
    if (!job.comment) return result;
    if (result.status !== 'success') { result.comment = '💬 Không bình luận vì bài chờ duyệt'; return result; }
    removeBanner();
    try {
      result.comment = await postFirstComment(job);
    } catch (e) {
      // bị Facebook chặn khi đang bình luận: bài đã đăng thành công, nhưng dừng chiến dịch
      result.comment = '💬 Dừng bình luận: ' + (e && e.message ? e.message : String(e));
      result.error = result.comment;
      result.stop = true;
    }
    return result;
  }

  async function runJob(job, getImage) {
    STEP = job.human && Array.isArray(job.human.step) ? job.human.step : null;
    // 0. đăng nhập?
    if (qsaMulti(document, SEL.loginIndicators).some(isVisible)) {
      throw new FBGPError('Chưa đăng nhập Facebook trong Chrome', { stop: true });
    }
    checkBlocked();
    // như người: lướt đọc trang nhóm vài giây trước khi viết bài
    if (job.human && job.human.read) { await readPage(job.human.read); checkBlocked(); }
    const pendingBefore = pendingCount();

    // 1. mở hộp thoại
    let found = findDialogWithEditor();
    if (!found) {
      let trigger = await waitFor(function () { return findComposerTrigger() || findDiscussionTab(); }, T.findComposer, 500);
      if (trigger && trigger.__fbgpDiscussion) {
        // nhóm Mua & bán: chuyển sang tab "Thảo luận" (Facebook chuyển trang tại chỗ) rồi tìm lại ô viết bài
        await human();
        clickEl(trigger.el);
        trigger = await waitFor(findComposerTrigger, T.findComposer, 500);
      }
      if (!trigger) {
        if (findJoinButton()) throw new FBGPError('Chưa tham gia nhóm – không có ô viết bài');
        throw new FBGPError('Không tìm thấy ô viết bài – có thể chưa tham gia nhóm, nhóm tắt đăng bài hoặc Facebook đổi giao diện');
      }
      try { globalThis.scrollTo(0, 0); } catch (e) { /* */ }
      await human();
      clickEl(trigger);
      found = await waitFor(findDialogWithEditor, T.openDialog, 300);
      if (!found) throw new FBGPError('Đã bấm ô viết bài nhưng hộp thoại đăng bài không mở');
    }
    const dialog = found.dialog;
    const editor = found.editor;
    await human();

    // 2. nội dung
    const method = await insertText(editor, job.text, job.human && job.human.typing);
    await human();

    // 3. ảnh
    if (job.imageIds && job.imageIds.length) {
      const images = [];
      for (const id of job.imageIds) {
        const im = await getImage(id);
        if (im && im.dataUrl) images.push(im);
      }
      if (images.length) {
        const ok = await attachImages(dialog, images, job.mode === 'auto');
        if (!ok) showBanner('⚠ Chưa thấy ảnh xem trước – hãy kiểm tra trước khi bấm Đăng');
      }
    }
    // nội dung có thể bị mất khi thêm ảnh -> kiểm tra lại
    if (!verifyText(editor, job.text)) await insertText(editor, job.text);
    checkBlocked();

    // 4a. tự động bấm Đăng
    if (job.mode === 'auto') {
      const btn = await waitFor(function () {
        checkBlocked();
        const b = findPostButton(dialog);
        return b && !isDisabled(b) ? b : null;
      }, T.postEnabled, 400);
      if (!btn) {
        throw new FBGPError(findPostButton(dialog) ? 'Nút Đăng vẫn bị khoá (ảnh chưa tải xong?)' : 'Không tìm thấy nút Đăng');
      }
      await human(600, 1500);
      clickEl(btn);
      const closed = await waitFor(function () {
        checkBlocked();
        return dialogClosed(dialog, editor);
      }, T.dialogClose, 400);
      if (!closed) {
        checkBlocked();
        throw new FBGPError('Đã bấm Đăng nhưng hộp thoại không đóng – có thể Facebook báo lỗi');
      }
      return withComment(job, { status: await detectOutcome(pendingBefore), method: method });
    }

    // 4b. bán tự động: chờ người dùng bấm Đăng
    const btn = findPostButton(dialog);
    highlight(btn);
    let clickedPost = false;
    let skipped = false;
    const onClick = function (e) {
      const t = e.target && e.target.closest ? e.target.closest('[role="button"],button') : null;
      if (t && dialog.contains(t) && (matchesAny(labelOf(t), SEL.postButton.patterns) || matchesAny(textOf(t), SEL.postButton.patterns))) {
        clickedPost = true;
      }
    };
    document.addEventListener('click', onClick, true);
    showBanner('Kiểm tra rồi bấm Đăng', function () { skipped = true; });
    try {
      const done = await waitFor(function () {
        checkBlocked();
        return skipped || dialogClosed(dialog, editor);
      }, T.semiAutoWait, 500);
      if (skipped) return { status: 'skipped', error: 'Bạn đã chọn bỏ qua nhóm này' };
      if (!done) throw new FBGPError('Hết thời gian chờ bạn bấm Đăng (5 phút)');
      if (!clickedPost) return { status: 'skipped', error: 'Hộp thoại đã đóng mà không bấm Đăng' };
      return withComment(job, { status: await detectOutcome(pendingBefore), method: method });
    } finally {
      document.removeEventListener('click', onClick, true);
      removeBanner();
    }
  }
  FBGP.runJob = runJob;

  // ---------------- giao tiếp với background ----------------
  function getImageFromBg(id) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage({ type: 'FBGP_GET_IMAGE', id: id }, function (resp) {
          void chrome.runtime.lastError;
          resolve(resp && resp.image ? resp.image : null);
        });
      } catch (e) { resolve(null); }
    });
  }

  function sendResult(token, result) {
    try {
      chrome.runtime.sendMessage(Object.assign({ type: 'FBGP_RESULT', token: token }, result), function () {
        void chrome.runtime.lastError;
      });
    } catch (e) { /* extension đã tải lại */ }
  }

  async function handlePost(msg) {
    const job = FBGP.job = { token: msg.token, cancelled: false };
    hideOverlay();
    setControlled(true, { mode: msg.mode, progress: msg.progress });
    let result;
    try {
      result = await runJob(msg, getImageFromBg);
    } catch (e) {
      result = {
        status: e instanceof FBGPError ? e.status : 'error',
        error: e && e.message ? e.message : String(e),
        stop: !!(e && e.stop)
      };
    }
    if (FBGP.job === job) { FBGP.job = null; setControlled(false); }
    sendResult(msg.token, result);
    return result;
  }
  FBGP.handlePost = handlePost;

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'FBGP_PING') {
        sendResponse({ ok: true, url: location.href });
      } else if (msg.type === 'FBGP_POST') {
        if (FBGP.job && !FBGP.job.cancelled) {
          sendResponse({ accepted: false, error: 'Đang xử lý một bài khác' });
          return;
        }
        handlePost(msg);
        sendResponse({ accepted: true });
      } else if (msg.type === 'FBGP_WAIT') {
        if (!FBGP.job) showWait(msg);
        sendResponse({ ok: true });
      } else if (msg.type === 'FBGP_IDLE') {
        if (!FBGP.job) setControlled(false);
        sendResponse({ ok: true });
      } else if (msg.type === 'FBGP_CANCEL') {
        if (FBGP.job) FBGP.job.cancelled = true;
        setControlled(false);
        sendResponse({ ok: true });
      }
    });
  }
})();
