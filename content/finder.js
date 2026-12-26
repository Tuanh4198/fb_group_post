/* Content script "Tìm & tham gia nhóm" – được background tiêm theo yêu cầu (cùng lib/common.js, lib/finder.js, content/selectors.js).
 *  - FBGP_FIND_SEARCH: đọc trang https://www.facebook.com/search/groups/?q=… (cuộn để tải thêm), trả về danh sách nhóm.
 *  - FBGP_FIND_JOIN  : trên trang nhóm, bấm "Tham gia nhóm" ở PHẦN ĐẦU TRANG rồi đọc kết quả.
 *    Hộp thoại câu hỏi / quy tắc: KHÔNG trả lời, KHÔNG gửi – đóng lại và báo "questions". */
(function () {
  'use strict';
  if (globalThis.__FBGP_FINDER_LOADED__) return;
  globalThis.__FBGP_FINDER_LOADED__ = true;

  const SEL = globalThis.FBGP_SELECTORS;
  const GS = SEL.groupSearch;
  const GJ = SEL.groupJoin;
  const T = SEL.timing;
  const C = globalThis.FBGPCommon;
  const F = globalThis.FBGPFinder;

  const X = globalThis.FBGPFINDER = { config: { speed: 1, skipVisibilityCheck: false }, job: null };

  class FindError extends Error {
    constructor(msg, opts) { super(msg); opts = opts || {}; this.status = opts.status || 'error'; this.stop = !!opts.stop; }
  }
  function checkCancel(job) { if (job && job.cancelled) throw new FindError('Đã dừng theo yêu cầu', { status: 'cancelled' }); }
  function sleep(ms, job) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms * X.config.speed)); }).then(function () { checkCancel(job); }); }
  function rand(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function textOf(el) {
    const t = (el.innerText !== undefined && el.innerText !== null) ? el.innerText : el.textContent;
    return String(t || '').replace(/\s+/g, ' ').trim();
  }
  function labelOf(el) { return String(el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(); }
  function matchesAny(s, pats) { if (!s) return null; for (const p of pats) { if (p.test(s)) return p; } return null; }
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden]')) return false;
    if (X.config.skipVisibilityCheck) {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.style && (n.style.display === 'none' || n.style.visibility === 'hidden')) return false;
      return true;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  function qsa(root, sels) {
    const out = []; const seen = new Set();
    [].concat(sels).forEach(function (s) {
      let l; try { l = root.querySelectorAll(s); } catch (e) { return; }
      l.forEach(function (el) { if (!seen.has(el)) { seen.add(el); out.push(el); } });
    });
    return out;
  }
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
  /** Như người: lướt đọc trang (cuộn 2–4 lần, bước khác nhau) trong khoảng range ms rồi về đầu trang. */
  async function readPage(range, job) {
    if (!range) return;
    const total = rand(range[0], range[1]);
    const steps = rand(2, 4);
    for (let i = 0; i < steps; i++) {
      try { globalThis.scrollBy(0, rand(180, 650)); } catch (e) { /* */ }
      await sleep(total / steps * (0.6 + Math.random() * 0.8), job);
    }
    try { globalThis.scrollTo(0, 0); } catch (e) { /* */ }
    await sleep(rand(400, 1100), job);
  }
  function before(a, b) { return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }
  function bodyText() { return textOf(document.body || document.documentElement); }

  /** href -> id nhóm hợp lệ (bỏ query, bỏ /groups/feed…) hoặc null */
  function groupIdOf(href) {
    const n = C.normalizeGroupUrl(href);
    if (!n || /^(your_groups|categories|explore|joins)$/i.test(n.id)) return null;
    return n;
  }

  // ------------------------------------------------------------ chặn / đăng nhập
  function relevantDialogs() {
    return qsa(document, ['[role="dialog"]', '[role="alertdialog"]']).filter(function (d) {
      return !matchesAny(labelOf(d), GJ.ignoreDialogs);
    });
  }
  function noticeText() {
    const conts = qsa(document, SEL.noticeContainers).filter(function (el) {
      const d = el.closest('[role="dialog"]');
      return !(d && matchesAny(labelOf(d), GJ.ignoreDialogs)) && isVisible(el);
    });
    return conts.map(textOf).join(' \n ');
  }
  function blockedMessage(whole) {
    const txt = noticeText() + (whole ? ' \n ' + textOf(document.querySelector('[role="main"]') || document.body) : '');
    for (const p of GJ.blocked.concat(GJ.checkpoint)) {
      const m = txt.match(p);
      if (m) { const i = Math.max(0, m.index - 40); return txt.slice(i, m.index + 120).trim(); }
    }
    return '';
  }
  function needsLogin() { return qsa(document, SEL.loginIndicators).some(isVisible); }

  // ============================================================ TRANG TÌM KIẾM
  function findFeed() {
    for (const s of GS.feed) {
      const el = document.querySelector(s);
      if (el && el.querySelector(GS.groupLink)) return { el: el, sel: s };
    }
    return null;
  }

  /** Các thẻ kết quả + cách tìm thấy. */
  function collectCards() {
    const feed = findFeed();
    if (feed) {
      const kids = Array.from(feed.el.children).filter(function (c) { return c.querySelector(GS.groupLink); });
      if (kids.length) return { cards: kids, how: 'feed(' + feed.sel + ') > child', feed: feed };
    }
    for (const s of GS.card) {
      const l = qsa(document, s).filter(function (c) { return c.querySelector(GS.groupLink); });
      if (l.length) return { cards: l, how: 'card(' + s + ')', feed: feed };
    }
    // dự phòng: leo từ link nhóm lên tới phần tử có nút/link trạng thái hoặc dòng "thành viên"
    const root = document.querySelector('[role="main"]') || document.body;
    const out = []; const seen = new Set();
    qsa(root, GS.groupLink).forEach(function (a) {
      if (!groupIdOf(a.href)) return;
      let n = a;
      for (let i = 0; i < 10 && n.parentElement && n.parentElement !== root; i++) {
        n = n.parentElement;
        if (matchesAny(textOf(n), GS.members) || qsa(n, ['[role="button"]', 'button']).length) break;
      }
      if (!seen.has(n) && !out.some(function (o) { return o.contains(n) || n.contains(o); })) { seen.add(n); out.push(n); }
    });
    return { cards: out, how: 'link-ancestor', feed: feed };
  }

  function leafTexts(card) {
    const parts = [];
    const it = (card.innerText !== undefined && card.innerText !== null) ? String(card.innerText).split(/\n+/) : [];
    it.forEach(function (l) { parts.push(l); });
    card.querySelectorAll('*').forEach(function (el) { if (!el.children.length) parts.push(el.textContent || ''); });
    const out = [];
    parts.forEach(function (p) { String(p).split('·').forEach(function (x) { x = x.replace(/\s+/g, ' ').trim(); if (x && out.indexOf(x) < 0) out.push(x); }); });
    return out;
  }

  /** Đọc 1 thẻ kết quả -> { id, url, name, privacy, membersText, members, activity, state, how } hoặc null */
  function parseCard(card) {
    const how = {};
    const links = qsa(card, GS.groupLink).map(function (a) { return { a: a, g: groupIdOf(a.href || a.getAttribute('href')) }; }).filter(function (x) { return x.g; });
    if (!links.length) return null;
    const g = links[0].g;
    how.url = 'a[href*="/groups/"]';
    // tên
    let name = '';
    for (const s of GS.nameLink) {
      const a = qsa(card, s).find(function (x) { const id = groupIdOf(x.href || x.getAttribute('href')); return id && id.id === g.id && textOf(x); });
      if (a) { name = textOf(a); how.name = 'nameLink ' + s; break; }
    }
    if (!name) {
      links.some(function (x) {
        const lb = labelOf(x.a);
        for (const p of GS.photoLabel) { const m = lb.match(p); if (m) { name = (m[2] || m[1]).trim(); how.name = 'photoLabel'; return true; } }
        return false;
      });
    }
    const controls = qsa(card, GS.buttons).filter(function (b) { return !b.closest('[role="dialog"]'); });
    if (!name) {
      controls.some(function (b) {
        const lb = labelOf(b);
        for (const p of GS.joinLabel) { const m = lb.match(p); if (m) { name = m[1].trim(); how.name = 'joinLabel'; return true; } }
        return false;
      });
    }
    const parts = leafTexts(card);
    if (!name && parts.length) { name = parts[0]; how.name = 'firstLine'; }
    // công khai / riêng tư
    let privacy = '';
    parts.some(function (p) {
      if (matchesAny(p, GS.privacy.public)) { privacy = 'public'; how.privacy = p; return true; }
      if (matchesAny(p, GS.privacy.private)) { privacy = 'private'; how.privacy = p; return true; }
      return false;
    });
    const full = parts.join(' · ');
    // thành viên
    let membersText = ''; let members = null;
    for (const p of GS.members) {
      const m = full.match(p);
      if (m) { membersText = m[0].trim(); members = F.parseMemberCount(m[1]); how.members = String(p).slice(0, 40); break; }
    }
    // hoạt động
    let activity = '';
    for (const p of GS.activity) { const m = full.match(p); if (m) { activity = m[0].trim(); how.activity = String(p).slice(0, 40); break; } }
    // trạng thái thành viên
    let state = 'none';
    how.state = 'default';
    const labels = controls.map(function (b) { return { lb: labelOf(b), tx: textOf(b) }; });
    const find = function (pats) {
      return labels.find(function (x) { return (x.tx && x.tx.length < 40 && matchesAny(x.tx, pats)) || (x.lb && matchesAny(x.lb, pats)); });
    };
    let hit;
    if ((hit = find(GS.statePending))) { state = 'pending'; how.state = hit.lb || hit.tx; }
    else if ((hit = find(GS.stateJoined))) { state = 'joined'; how.state = hit.lb || hit.tx; }
    else if ((hit = find(GS.stateNone))) { state = 'none'; how.state = hit.lb || hit.tx; }
    return { id: g.id, url: g.url, name: name.slice(0, 200), privacy: privacy, membersText: membersText, members: members, activity: activity, state: state, how: how };
  }

  /** Khung HTML rút gọn (bỏ class, chữ cắt ngắn) để chẩn đoán – tối đa ~maxLen ký tự. */
  function skeleton(el, maxLen) {
    maxLen = maxLen || 4000;
    let out = '';
    const KEEP = ['role', 'aria-label', 'href', 'data-pagelet', 'type'];
    (function walk(n, depth) {
      if (out.length > maxLen || depth > 30) return;
      if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t) out += t.length > 30 ? t.slice(0, 30) + '…' : t; return; }
      if (n.nodeType !== 1) return;
      const tag = n.tagName.toLowerCase();
      if (tag === 'svg' || tag === 'script' || tag === 'style') { out += '<' + tag + '/>'; return; }
      let a = '';
      KEEP.forEach(function (k) {
        let v = n.getAttribute(k);
        if (v == null) return;
        if (k === 'href') v = v.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
        a += ' ' + k + '="' + String(v).slice(0, 60) + '"';
      });
      out += '<' + tag + a + '>';
      n.childNodes.forEach(function (c) { walk(c, depth + 1); });
      out += '</' + tag + '>';
    })(el, 0);
    return out.length > maxLen ? out.slice(0, maxLen) + '…[cắt]' : out;
  }

  function searchDiag(col, parsed) {
    const feed = col.feed;
    const first = col.cards[0] || (feed && feed.el.firstElementChild) || document.querySelector('[role="main"]') || document.body;
    return {
      url: location.pathname + location.search,
      feed: feed ? feed.sel : null,
      feedChildren: feed ? feed.el.children.length : 0,
      cardHow: col.how,
      cards: col.cards.length,
      groupLinks: qsa(document, GS.groupLink).length,
      parsed: parsed.length,
      first3: parsed.slice(0, 3).map(function (r) { return { name: r.name, id: r.id, privacy: r.privacy, members: r.membersText, activity: r.activity, state: r.state, how: r.how }; }),
      noResultsText: !!matchesAny(bodyText(), GS.noResults),
      skeleton: skeleton(first, 4000)
    };
  }

  async function scrapeSearch(msg, job) {
    const max = Math.max(1, Math.min(200, Number(msg.max) || 20));
    // chờ khung kết quả / thông báo không có kết quả
    const end = Date.now() + T.searchFeed * X.config.speed;
    for (;;) {
      checkCancel(job);
      const b = blockedMessage(false);
      if (b) throw new FindError('Facebook giới hạn/chặn: "' + b + '"', { stop: true });
      if (findFeed() || matchesAny(bodyText(), GS.noResults)) break;
      if (needsLogin()) throw new FindError('Facebook yêu cầu đăng nhập', { stop: true });
      if (Date.now() >= end) break;
      await sleep(400, job);
    }
    const results = []; const keys = Object.create(null);
    let col = { cards: [], how: '', feed: null };
    let stall = 0; let scrolls = 0;
    for (;;) {
      checkCancel(job);
      col = collectCards();
      let added = 0;
      col.cards.forEach(function (c) {
        const r = parseCard(c);
        if (!r) return;
        const k = r.id.toLowerCase();
        if (keys[k]) return;
        keys[k] = true; results.push(r); added++;
      });
      if (results.length >= max) break;
      const body = bodyText();
      if (matchesAny(body, GS.endOfResults) || (!results.length && matchesAny(body, GS.noResults))) break;
      if (!col.cards.length && !col.feed) break;
      stall = added ? 0 : stall + 1;
      if (stall >= T.searchStall || scrolls >= T.searchMaxScrolls) break;
      scrolls++;
      // cuộn từ từ như người đọc lướt: vài bước dài ngắn khác nhau, thỉnh thoảng cuộn ngược lên một chút
      const steps = rand(2, 4);
      for (let i = 0; i < steps; i++) {
        try { globalThis.scrollBy(0, (Math.random() < 0.12 ? -1 : 1) * rand(300, 850)); } catch (e) { /* */ }
        await sleep(rand(250, 800), job);
      }
      try {
        const last = col.feed && col.feed.el.lastElementChild;
        if (last && last.scrollIntoView) last.scrollIntoView({ block: 'end', behavior: 'smooth' });
        else globalThis.scrollTo(0, (document.documentElement.scrollHeight || 0) + 1000);
      } catch (e) { /* */ }
      await sleep(rand(T.searchScrollMin, T.searchScrollMax), job);
      const b = blockedMessage(false);
      if (b) throw new FindError('Facebook giới hạn/chặn: "' + b + '"', { stop: true });
    }
    const out = results.slice(0, max);
    return {
      ok: true, scrolls: scrolls, cardHow: col.how,
      results: out.map(function (r) { const o = Object.assign({}, r); delete o.how; return o; }),
      diag: (msg.probe || !out.length) ? searchDiag(col, results) : null
    };
  }

  // ============================================================ GÕ TỪ KHOÁ VÀO Ô TÌM KIẾM
  function findSearchInput() {
    return qsa(document, GS.searchInput).find(function (el) { return isVisible(el) && !el.disabled && !el.closest('[role="dialog"]'); }) || null;
  }
  /** Chèn chữ vào ô input như khi gõ: execCommand insertText (Chrome phát sự kiện input thật), không được thì đặt value + sự kiện input. */
  function typeInto(input, text) {
    const before = input.value;
    let ok = false;
    try { ok = !!(document.execCommand && document.execCommand('insertText', false, text)) && input.value !== before; } catch (e) { ok = false; }
    if (ok) return;
    const proto = Object.getPrototypeOf(input);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value') || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (desc && desc.set) desc.set.call(input, before + text); else input.value = before + text;
    let ev;
    try { ev = new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }); } catch (e) { ev = new Event('input', { bubbles: true }); }
    input.dispatchEvent(ev);
  }
  function clearInput(input) {
    if (!input.value) return;
    const proto = Object.getPrototypeOf(input);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value') || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (desc && desc.set) desc.set.call(input, ''); else input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function pressEnterOn(el) {
    const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', o));
    el.dispatchEvent(new KeyboardEvent('keypress', o));
    el.dispatchEvent(new KeyboardEvent('keyup', o));
  }
  /** FBGP_FIND_TYPE_SEARCH: gõ từ khoá vào ô tìm kiếm (từng cụm theo msg.chunks), Enter, rồi chọn bộ lọc "Nhóm".
   *  -> { ok, onGroups } hoặc { ok:false, fallback:true, error } để background mở thẳng link tìm kiếm. */
  async function typeSearch(msg, job) {
    const kw = String(msg.keyword || '').trim();
    if (!kw) return { ok: false, fallback: true, error: 'Thiếu từ khoá' };
    if (needsLogin()) throw new FindError('Facebook yêu cầu đăng nhập', { stop: true });
    let input = findSearchInput();
    if (!input) {
      const opener = qsa(document, GS.searchOpen).find(isVisible);
      if (opener) { clickEl(opener); input = await waitUntil(findSearchInput, 4000, job); }
    }
    if (!input) return { ok: false, fallback: true, error: 'Không thấy ô tìm kiếm của Facebook' };
    clickEl(input);
    try { input.focus(); } catch (e) { /* */ }
    await sleep(rand(300, 900), job);
    clearInput(input);
    const chunks = Array.isArray(msg.chunks) && msg.chunks.length ? msg.chunks : [{ t: kw, d: rand(400, 900) }];
    for (const c of chunks) {
      checkCancel(job);
      if (c.nl) continue;
      typeInto(input, String(c.t || ''));
      await sleep(Math.max(0, Number(c.d) || 0), job);
    }
    if (input.value.trim() !== kw) { clearInput(input); typeInto(input, kw); }
    await sleep(rand(400, 1200), job);
    pressEnterOn(input);
    const onSearch = await waitUntil(function () { return /\/search\//.test(location.pathname); }, 10000, job);
    if (!onSearch) return { ok: false, fallback: true, error: 'Đã gõ từ khoá + Enter nhưng trang kết quả không mở' };
    if (!/\/search\/groups\//.test(location.pathname)) {
      await sleep(rand(1200, 2500), job);
      const link = await waitUntil(function () {
        return qsa(document, GS.groupsFilter).find(function (a) { return isVisible(a) && /\/search\/groups\//.test(a.getAttribute('href') || ''); });
      }, 8000, job);
      if (!link) return { ok: false, fallback: true, error: 'Không thấy bộ lọc "Nhóm" trên trang kết quả' };
      clickEl(link);
      const ok2 = await waitUntil(function () { return /\/search\/groups\//.test(location.pathname); }, 8000, job);
      if (!ok2) return { ok: false, fallback: true, error: 'Bấm bộ lọc "Nhóm" nhưng trang không chuyển' };
    }
    return { ok: true, typed: true, onGroups: true, url: location.pathname + location.search };
  }

  // ============================================================ TRANG NHÓM
  /** Mốc bắt đầu mục "nhóm gợi ý" (mọi nút sau mốc bị bỏ qua) */
  function recommendedMarker(main) {
    const cands = qsa(main, ['h2', 'h3', 'span', 'div']).filter(function (el) {
      const own = Array.from(el.childNodes).filter(function (n) { return n.nodeType === 3; }).map(function (n) { return n.textContent; }).join(' ').trim();
      const t = own || (el.children.length === 0 ? textOf(el) : '');
      return t && t.length < 60 && matchesAny(t, GJ.recommended);
    });
    return cands[0] || null;
  }
  /** Nút ở phần đầu trang nhóm (không nằm trong hộp thoại, bài viết hay mục gợi ý). */
  function headerControls() {
    const main = document.querySelector('[role="main"]') || document.body;
    const cut = recommendedMarker(main);
    return qsa(main, ['[role="button"]', 'button', 'a[role="link"]']).filter(function (b) {
      if (b.closest('[role="dialog"]') || b.closest('[role="article"]') || b.closest('[role="feed"]')) return false;
      if (cut && !before(b, cut)) return false;
      return isVisible(b);
    });
  }
  function ctlMatch(b, pats) {
    const lb = labelOf(b); const tx = textOf(b);
    return (lb && matchesAny(lb, pats)) || (tx && tx.length < 40 && matchesAny(tx, pats));
  }
  /** -> { state: 'none'|'joined'|'pending', button } hoặc null nếu chưa đọc được */
  function pageState() {
    const ctl = headerControls();
    const ans = ctl.find(function (b) { return ctlMatch(b, GJ.answerCta); });
    const pend = ctl.find(function (b) { return ctlMatch(b, GJ.pending); });
    if (ans) return { state: 'pending', button: pend || ans, needsAnswers: true };
    if (pend) return { state: 'pending', button: pend };
    const joined = ctl.find(function (b) { return ctlMatch(b, GJ.joined); });
    if (joined) return { state: 'joined', button: joined };
    const join = ctl.find(function (b) { return ctlMatch(b, GJ.joinButton); });
    if (join) return { state: 'none', button: join };
    if (ctl.some(function (b) { return ctlMatch(b, GJ.joinedHints); })) return { state: 'joined', button: null };
    return null;
  }
  function pageTitle() {
    for (const s of GJ.title) { const h = document.querySelector(s); if (h && textOf(h)) return textOf(h); }
    return '';
  }
  function hasAnswerFields(d) { return !!d.querySelector('textarea, input[type="text"], [contenteditable="true"], input[type="radio"], [role="radio"]'); }
  function newDialogs(seen) {
    return relevantDialogs().filter(function (d) { return !seen.has(d) && isVisible(d); });
  }
  /** Loại hộp thoại mới sau khi bấm Tham gia: 'join_as' | 'questions' | 'rules' | 'leave' | null */
  function dialogKind(d) {
    const tx = textOf(d) + ' ' + labelOf(d);
    if (matchesAny(tx, GJ.leaveConfirm) && !hasAnswerFields(d)) return 'leave';
    if (matchesAny(tx, GJ.joinAs)) return 'join_as';
    const qText = GJ.questions.filter(function (p) { return p.source.charAt(0) !== '^'; });
    const onlyRules = matchesAny(tx, GJ.rulesOnly);
    if (hasAnswerFields(d) || (matchesAny(tx, qText) && !(onlyRules && !/câu hỏi|question/i.test(tx)))) {
      return hasAnswerFields(d) || /câu hỏi|question/i.test(tx) ? 'questions' : 'rules';
    }
    if (onlyRules) return 'rules';
    return null;
  }
  function pressEscape(d) {
    const o = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true };
    (d || document).dispatchEvent(new KeyboardEvent('keydown', o)); document.dispatchEvent(new KeyboardEvent('keydown', o));
  }
  /** Đóng hộp thoại KHÔNG gửi gì; nếu Facebook hỏi "rời đi không trả lời?" thì chọn rời đi. */
  async function closeDialog(d, seen, job) {
    const btn = qsa(d, ['[aria-label]', '[role="button"]', 'button']).find(function (b) { return ctlMatch(b, GJ.closeButton); });
    if (btn) clickEl(btn); else pressEscape(d);
    await sleep(900, job);
    for (const c of newDialogs(seen)) {
      if (c === d) continue;
      if (dialogKind(c) === 'leave') {
        seen.add(c);
        const lb = qsa(c, ['[role="button"]', 'button']).find(function (b) { return ctlMatch(b, GJ.leaveButton); });
        if (lb) clickEl(lb); else pressEscape(c);
        await sleep(700, job);
      }
    }
    return !d.isConnected || !isVisible(d);
  }
  async function verifyState(job) {
    await sleep(1500, job);
    return pageState();
  }
  function cantJoinText() {
    const main = document.querySelector('[role="main"]') || document.body;
    const t = noticeText() + ' \n ' + textOf(main).slice(0, 3000);
    const p = matchesAny(t, GJ.cantJoin);
    if (!p) return '';
    const m = t.match(p);
    return t.slice(Math.max(0, m.index - 20), m.index + 100).trim();
  }

  async function joinGroup(msg, job) {
    const target = groupIdOf(msg.url || msg.id);
    const here = groupIdOf(location.href);
    if (!target) throw new FindError('Link nhóm không hợp lệ');
    if (!here || here.id.toLowerCase() !== target.id.toLowerCase()) {
      // nhóm có thể chuyển từ ID số sang tên rút gọn: chấp nhận nếu tên trang khớp tên đã lưu
      const t = pageTitle();
      if (!(here && msg.name && t && F.noAccent(t) === F.noAccent(msg.name))) {
        const cj = cantJoinText();
        if (cj) return { status: 'unavailable', error: cj };
        throw new FindError('Trang đang mở không phải nhóm cần tham gia (' + location.pathname.slice(0, 80) + ')');
      }
    }
    const end = Date.now() + T.joinButton * X.config.speed;
    let st = null;
    for (;;) {
      checkCancel(job);
      const b = blockedMessage(false);
      if (b) throw new FindError('Facebook giới hạn/chặn: "' + b + '"', { stop: true });
      if (needsLogin()) throw new FindError('Facebook yêu cầu đăng nhập', { stop: true });
      st = pageState();
      if (st) break;
      const cj = cantJoinText();
      if (cj) return { status: 'unavailable', title: pageTitle(), error: cj };
      if (Date.now() >= end) throw new FindError('Không thấy nút "Tham gia nhóm" ở đầu trang nhóm');
      await sleep(400, job);
    }
    const title = pageTitle();
    if (st.state === 'joined') return { status: 'already_joined', title: title };
    if (st.state === 'pending') {
      return st.needsAnswers
        ? { status: 'questions', title: title, error: 'Đã gửi yêu cầu trước đó nhưng nhóm còn chờ bạn trả lời câu hỏi', requestPending: true, noClick: true }
        : { status: 'already_pending', title: title };
    }
    const seen = new Set(relevantDialogs());
    // như người: lướt đọc trang nhóm vài giây rồi mới bấm Tham gia
    if (msg.human && msg.human.read) {
      await readPage(msg.human.read, job);
      const b0 = blockedMessage(false);
      if (b0) throw new FindError('Facebook giới hạn/chặn: "' + b0 + '"', { stop: true });
      st = pageState() || st;
      if (st.state !== 'none') return { status: st.state === 'joined' ? 'already_joined' : 'already_pending', title: title };
    }
    const sp = msg.human && Array.isArray(msg.human.step) ? msg.human.step : [500, 1300];
    await sleep(rand(sp[0], sp[1]), job);
    checkCancel(job);
    // chạy thử: làm mọi bước trừ cú bấm cuối cùng
    if (msg.dryRun) {
      const lb = labelOf(st.button) || textOf(st.button);
      return { status: 'would_join', title: title, button: lb, noClick: true, error: 'Sẽ bấm nút “' + lb + '” (chạy thử – không tham gia)' };
    }
    clickEl(st.button);
    const end2 = Date.now() + T.joinResult * X.config.speed;
    let rulesAgreed = false;
    for (;;) {
      await sleep(500, job);
      const b = blockedMessage(false);
      if (b) throw new FindError('Facebook giới hạn/chặn: "' + b + '"', { stop: true });
      for (const d of newDialogs(seen)) {
        const kind = dialogKind(d);
        if (!kind) continue;
        seen.add(d);
        if (kind === 'join_as') {
          const opt = qsa(d, ['[role="radio"]', '[role="option"]', '[role="button"]', 'label', '[role="listitem"]']).find(function (o) { return ctlMatch(o, GJ.profileOption) || matchesAny(textOf(o), GJ.profileOption); });
          if (!opt) { await closeDialog(d, seen, job); return { status: 'join_as', title: title, error: 'Facebook hỏi tham gia với tư cách nào nhưng không thấy lựa chọn trang cá nhân – hãy tự tham gia' }; }
          clickEl(opt);
          await sleep(600, job);
          const cont = qsa(d, ['[role="button"]', 'button']).find(function (x) { return x !== opt && ctlMatch(x, GJ.continueButton); });
          if (cont) clickEl(cont);
          continue;
        }
        if (kind === 'rules' && msg.autoAgreeRules && !rulesAgreed) {
          qsa(d, ['input[type="checkbox"]', '[role="checkbox"]']).forEach(function (c) {
            if (!(c.checked || c.getAttribute('aria-checked') === 'true')) clickEl(c);
          });
          await sleep(500, job);
          const ag = qsa(d, ['[role="button"]', 'button']).find(function (x) { return ctlMatch(x, GJ.agreeButton); });
          if (ag && !hasAnswerFields(d)) { clickEl(ag); rulesAgreed = true; continue; }
        }
        if (kind === 'questions' || kind === 'rules') {
          const closed = await closeDialog(d, seen, job);
          const after = await verifyState(job);
          const pending = !!(after && after.state === 'pending');
          const what = kind === 'questions' ? 'trả lời câu hỏi' : 'đồng ý quy tắc nhóm';
          return {
            status: kind, title: title, requestPending: pending,
            error: (pending ? 'Yêu cầu đã gửi nhưng nhóm cần bạn ' + what : 'Nhóm cần bạn ' + what + ' – chưa gửi gì') +
              (closed ? '' : ' (không đóng được hộp thoại)') + ' – hãy mở nhóm để tự làm'
          };
        }
      }
      const s2 = pageState();
      if (s2 && (s2.state === 'pending' || s2.state === 'joined')) {
        const v = (await verifyState(job)) || s2;
        if (v.state === 'joined') return { status: 'joined', title: title, verified: true };
        if (v.state === 'pending' && v.needsAnswers) return { status: 'questions', title: title, requestPending: true, error: 'Yêu cầu đã gửi nhưng nhóm cần bạn trả lời câu hỏi – hãy mở nhóm để trả lời' };
        if (v.state === 'pending') return { status: 'pending_approval', title: title, verified: true };
      }
      if (matchesAny(noticeText(), GJ.pendingNotice)) return { status: 'pending_approval', title: title };
      const cj = cantJoinText();
      if (cj) return { status: 'unavailable', title: title, error: cj };
      if (Date.now() >= end2) throw new FindError('Đã bấm Tham gia nhưng không xác định được kết quả – hãy mở nhóm kiểm tra');
    }
  }

  // ============================================================ TRANG GIỚI THIỆU / MẪU BÀI
  const GA = SEL.groupAbout;
  function pageText(el) {
    if (el.innerText !== undefined && el.innerText !== null && !X.config.leafText) return String(el.innerText);
    const out = [];
    el.querySelectorAll('*').forEach(function (n) {
      if (n.children.length || /^(script|style|svg)$/i.test(n.tagName)) return;
      const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) out.push(t);
    });
    return out.join('\n');
  }
  async function readAbout(msg, job) {
    const main0 = function () { for (const s of GA.main) { const e = document.querySelector(s); if (e) return e; } return document.body; };
    const end = Date.now() + 15000 * X.config.speed;
    for (;;) {
      checkCancel(job);
      const b = blockedMessage(false);
      if (b) throw new FindError('Facebook giới hạn/chặn: "' + b + '"', { stop: true });
      if (needsLogin()) throw new FindError('Facebook yêu cầu đăng nhập', { stop: true });
      const t = pageText(main0());
      if (/(members|thành viên)/i.test(t) && /(about|giới thiệu|activity|hoạt động)/i.test(t)) break;
      const cj = cantJoinText();
      if (cj) return { ok: true, unavailable: true, error: cj, title: pageTitle() };
      if (Date.now() >= end) break;
      await sleep(500, job);
    }
    await sleep(800, job);
    const text = pageText(main0()).slice(0, 8000);
    return { ok: true, text: text, title: pageTitle(), skeleton: msg.probe ? skeleton(main0(), 3000) : undefined };
  }
  function firstNum(strs, pats) {
    for (const s of strs) for (const p of pats) { const m = String(s || '').match(p); if (m) { const n = F.parseMemberCount(m[1]); if (n != null) return n; } }
    return null;
  }
  async function sampleFeed(msg, job) {
    const end = Date.now() + 12000 * X.config.speed;
    let arts = [];
    for (;;) {
      checkCancel(job);
      const b = blockedMessage(false);
      if (b) throw new FindError('Facebook giới hạn/chặn: "' + b + '"', { stop: true });
      arts = qsa(document, [GA.post]).filter(function (a) { return !a.parentElement || !a.parentElement.closest(GA.post); });
      if (arts.length >= 3 || Date.now() >= end) break;
      try { globalThis.scrollBy(0, rand(500, 1100)); } catch (e) { /* */ }
      await sleep(rand(700, 1500), job);
    }
    const max = Math.max(1, Math.min(15, Number(msg.max) || 8));
    const posts = arts.slice(0, max).map(function (a) {
      const strs = [labelOf(a)].concat(qsa(a, ['[aria-label]']).map(labelOf)).concat(qsa(a, ['span', 'div']).filter(function (e) { return !e.children.length; }).map(textOf));
      let age = null;
      for (const el of qsa(a, GA.timeLink)) {
        const cands = [labelOf(el), textOf(el)];
        for (const c of cands) { const v = F.parseRelAge(c); if (v != null) { age = v; break; } }
        if (age != null) break;
      }
      return { reactions: firstNum(strs, GA.reactions) || 0, comments: firstNum(strs, GA.comments) || 0, ageDays: age };
    });
    return { ok: true, posts: posts };
  }

  // ============================================================ tin nhắn
  async function run(kind, msg) {
    const job = { token: msg.token, cancelled: false };
    X.job = job;
    try {
      if (kind === 'search') return await scrapeSearch(msg, job);
      if (kind === 'type') return await typeSearch(msg, job);
      if (kind === 'about') return await readAbout(msg, job);
      if (kind === 'feed') return await sampleFeed(msg, job);
      return Object.assign({ ok: true }, await joinGroup(msg, job));
    } catch (e) {
      return { ok: false, status: e.status || 'error', error: e.message || String(e), stop: !!e.stop };
    } finally {
      if (X.job === job) X.job = null;
    }
  }
  X.run = run; X.typeSearch = typeSearch; X.parseCard = parseCard; X.collectCards = collectCards; X.pageState = pageState; X.skeleton = skeleton;

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg, _s, sendResponse) {
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'FBGP_FIND_PING') { sendResponse({ ok: true, finder: true }); return; }
      if (msg.type === 'FBGP_FIND_CANCEL') { if (X.job) X.job.cancelled = true; sendResponse({ ok: true }); return; }
      const kinds = { FBGP_FIND_SEARCH: 'search', FBGP_FIND_TYPE_SEARCH: 'type', FBGP_FIND_JOIN: 'join', FBGP_FIND_ABOUT: 'about', FBGP_FIND_FEED: 'feed' };
      if (kinds[msg.type]) { run(kinds[msg.type], msg).then(sendResponse); return true; }
    });
  }
})();
