/* Content script công cụ v1.7.0 (nạp cùng content/ffilter.js trong tab facebook.com của cửa sổ chạy nền).
 * content/ffilter.js chuyển các lệnh lạ sang window.FBGPToolsDom.run(op, args, cfg, ctx).
 *  - readDom: cuộn trang & đọc danh sách từ giao diện (nhóm đã tham gia, lời mời nhận được / đã gửi) – dự phòng khi không có truy vấn GraphQL.
 *  - gqlRaw: gọi lại truy vấn phân trang đã dò (doc_id + mẫu biến) và đọc danh sách bằng extractNodes.
 *  - trackGroup: tải trang “Nội dung của bạn” của nhóm (đã đăng / chờ duyệt) và tìm bài theo đoạn đầu.
 *  - leadComments: bình luận chi tiết (người, nội dung, thời gian) của 1 bài theo feedback id.
 *  - flow: thao tác GIAO DIỆN cho 1 mục đã chọn (rời nhóm, huỷ yêu cầu tham gia, huỷ lời mời, chấp nhận / xoá lời mời) – chạy thử chỉ kiểm tra nút. */
(function () {
  'use strict';
  if (window.FBGPToolsDom) return;
  const T = window.FBGPTools;
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  const rnd = function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); };

  function txt(el) { return String(el && (el.getAttribute && el.getAttribute('aria-label') || el.textContent) || '').replace(/\s+/g, ' ').trim(); }
  function visible(el) { try { return !el.closest('[hidden], [aria-hidden="true"]'); } catch (e) { return true; } }
  function clickables(root) { return Array.from((root || document).querySelectorAll('[role="button"], button, [role="menuitem"], a[role="link"], [role="option"]')).filter(visible); }
  function findBtn(res, root) {
    const list = clickables(root);
    for (const re of res) { const el = list.find(function (b) { const t = txt(b); return t.length < 60 && re.test(t); }); if (el) return el; }
    return null;
  }
  async function waitFor(fn, ms) { const t0 = Date.now(); let v; while (!(v = fn()) && Date.now() - t0 < ms) await sleep(200); return v || null; }
  /** Hộp thoại có aria-label khớp (vd "Leave group?"); không có nhãn khớp -> hộp thoại cuối cùng. */
  function namedDialog(re) {
    const d = Array.from(document.querySelectorAll('[role="dialog"]')).filter(visible);
    return (re && d.filter(function (x) { return re.test(String(x.getAttribute('aria-label') || '').trim()); }).pop()) || d[d.length - 1] || null;
  }
  function dialog() { const d = Array.from(document.querySelectorAll('[role="dialog"]')).filter(visible); return d[d.length - 1] || null; }

  // ------------------------------------------------------------ đọc danh sách từ giao diện
  const GROUP_SKIP = /^(feed|discover|joins|create|notifications|search|you_should_join|category|requests|invites)$/i;
  const PENDING_RE = /(requested to join|đã yêu cầu tham gia|đã gửi yêu cầu tham gia|yêu cầu đang chờ|pending)/i;
  const AGE_RE = /(\d+|an?|một)\s+(years?|months?|weeks?|days?|hours?|năm|tháng|tuần|ngày|giờ)\s+(ago|trước)/i;
  /** Khung thẻ của 1 nhóm: leo lên tới khi khung còn chỉ chứa liên kết của nhóm này. */
  function groupCard(a, id) {
    let card = a; let best = a.parentElement || a;
    for (let i = 0; i < 7 && card.parentElement; i++) {
      card = card.parentElement;
      const ids = {};
      card.querySelectorAll('a[href*="/groups/"]').forEach(function (x) { const m = /\/groups\/([^/?#]+)/.exec(x.getAttribute('href') || ''); if (m && !GROUP_SKIP.test(m[1])) ids[decodeURIComponent(m[1])] = 1; });
      if (Object.keys(ids).length > 1 || txt(card).length > 600) break;
      best = card;
      if (card.getAttribute('role') === 'listitem') break;
    }
    return best;
  }
  /** Trang /groups/joins: nhóm đã tham gia + mục "Yêu cầu tham gia đang chờ" (pending: true, ageText "7 năm trước"). */
  function readGroups() {
    const out = {}; const main = document.querySelector('[role="main"]') || document.body;
    main.querySelectorAll('a[href*="/groups/"]').forEach(function (a) {
      const m = /\/groups\/([^/?#]+)\/?(?:[?#]|$)/.exec(a.getAttribute('href') || '');
      if (!m || GROUP_SKIP.test(m[1])) return;
      const name = txt(a);
      const id = decodeURIComponent(m[1]);
      const card = groupCard(a, id);
      const t = txt(card).slice(0, 400);
      const pending = PENDING_RE.test(t);
      const age = AGE_RE.exec(t);
      if (!name || name.length > 150 || /^(view group|xem nhóm)$/i.test(name)) {
        if (!out[id]) out[id] = { id: id, name: '', url: 'https://www.facebook.com/groups/' + id + '/' };
        if (pending) { out[id].pending = true; if (age) out[id].ageText = age[0]; }
        return;
      }
      const img = card.querySelector && card.querySelector('img, image');
      const last = /(?:last active|hoạt động lần cuối|lần hoạt động cuối)\s*:?\s*([^·]{1,40}?(?:trước|ago))/i.exec(t);
      const o = out[id] || {};
      out[id] = Object.assign(o, { id: id, name: o.name || name, url: 'https://www.facebook.com/groups/' + id + '/', image: img ? (img.getAttribute('src') || img.getAttribute('xlink:href') || '') : (o.image || ''), lastActiveText: last ? last[1].trim() : (o.lastActiveText || '') });
      if (pending) { out[id].pending = true; if (age) out[id].ageText = age[0]; }
    });
    return Object.keys(out).map(function (k) { return out[k]; }).filter(function (g) { return g.name; });
  }
  function profileIdOf(href) {
    const h = String(href || '');
    let m = /profile\.php\?id=(\d+)/.exec(h); if (m) return { id: m[1], url: 'https://www.facebook.com/profile.php?id=' + m[1] };
    m = /\/friends\/requests\/\?profile_id=(\d+)/.exec(h) || /[?&]profile_id=(\d+)/.exec(h); if (m) return { id: m[1], url: 'https://www.facebook.com/profile.php?id=' + m[1] };
    m = /facebook\.com\/([A-Za-z0-9.]{3,})\/?(?:[?#]|$)/.exec(h) || /^\/([A-Za-z0-9.]{3,})\/?(?:[?#]|$)/.exec(h);
    if (m && !/^(friends|groups|pages|watch|marketplace|events|messages|notifications|settings|help|photo|photos|stories|reel|search|login)$/i.test(m[1])) return { id: m[1], url: 'https://www.facebook.com/' + m[1] };
    return null;
  }
  /** Thẻ người có nút (Xác nhận / Huỷ lời mời…) -> { id, name, url, image, mutual } */
  function readPeople(btnRes) {
    const out = {};
    clickables().filter(function (b) { const t = txt(b); return btnRes.some(function (re) { return re.test(t); }); }).forEach(function (b) {
      let card = b; let a = null;
      for (let i = 0; i < 8 && card && !a; i++) { card = card.parentElement; a = card && Array.from(card.querySelectorAll('a[href]')).find(function (x) { return profileIdOf(x.getAttribute('href')) && txt(x).length > 1 && txt(x).length < 80; }); }
      if (!a) return;
      const p = profileIdOf(a.getAttribute('href'));
      const img = card.querySelector('img, image');
      out[p.id] = { id: p.id, name: txt(a), url: p.url, image: img ? (img.getAttribute('src') || img.getAttribute('xlink:href') || '') : '', mutual: T.mutualOf(txt(card)) };
    });
    return Object.keys(out).map(function (k) { return out[k]; });
  }
  const RE = {
    confirm: [/^(confirm|xác nhận)$/i, /^(confirm request|xác nhận lời mời)$/i],
    cancelReq: [/^(cancel request|huỷ lời mời|hủy lời mời|huỷ yêu cầu|hủy yêu cầu)$/i],
    sentLink: [/^(view sent requests|xem lời mời đã gửi)$/i]
  };
  async function readDom(args) {
    const what = args.what; const max = Math.min(80, args.scrolls || 25);
    if (what === 'sent') { const l = findBtn(RE.sentLink); if (l) { l.click(); await sleep(2500); } }
    const read = function () { return what === 'groups' ? readGroups() : readPeople(what === 'sent' ? RE.cancelReq : RE.confirm); };
    let list = read(); let same = 0;
    for (let i = 0; i < max && same < 3; i++) {
      const box = what === 'sent' ? dialog() : null;
      const sc = box && box.querySelector('[style*="overflow"], [data-visualcompletion="ignore-dynamic"]') || null;
      if (sc) sc.scrollTop = sc.scrollHeight; else window.scrollBy(0, (window.innerHeight || 800) * 1.5);
      await sleep(rnd(900, 1800));
      const n = read();
      same = n.length > list.length ? 0 : same + 1;
      if (n.length >= list.length) list = n;
    }
    try { window.scrollTo(0, 0); } catch (e) { /* */ }
    return { items: list, url: location.href };
  }

  // ------------------------------------------------------------ thao tác giao diện cho 1 mục
  const FLOWS = {
    // đã kiểm chứng trên Facebook (12/2026): nút đầu trang "Joined" -> menu "Manage notifications / Unfollow group / Leave group"
    // -> hộp thoại aria-label "Leave group?" với "Cancel" / "Leave group" -> đầu trang đổi thành "Join group"
    leaveGroup: { has: [/^(joined|đã tham gia)$/i],
      steps: [{ re: [/^(leave group|rời nhóm|rời khỏi nhóm)$/i], scope: 'menu', label: 'Rời nhóm' },
        { re: [/^(leave group|rời nhóm|rời khỏi nhóm)$/i], scope: 'dialog', dialog: /^(leave group\??|rời nhóm\??|rời khỏi nhóm\??)$/i, label: 'Rời nhóm (xác nhận)' }],
      ok: [/^(join group|tham gia nhóm)$/i], gone: [/^(join group|tham gia nhóm)$/i] },
    cancelJoin: { has: [/^(cancel request|huỷ yêu cầu|hủy yêu cầu)$/i], steps: [[/^(cancel request|huỷ yêu cầu|hủy yêu cầu|confirm|xác nhận)$/i]], ok: [/^(join group|tham gia nhóm)$/i], gone: [/^(joined|đã tham gia)$/i, /^(join group|tham gia nhóm)$/i] },
    cancelRequest: { has: [/^(cancel request|huỷ lời mời|hủy lời mời|huỷ yêu cầu|hủy yêu cầu)$/i], steps: [[/^(confirm|xác nhận|cancel request|huỷ lời mời|hủy lời mời)$/i]], ok: [/^(add friend|thêm bạn bè|thêm bạn)$/i], gone: [/^(friends|bạn bè)$/i, /^(add friend|thêm bạn bè|thêm bạn)$/i] },
    acceptRequest: { has: [/^(confirm request|xác nhận lời mời|respond|phản hồi|confirm|xác nhận)$/i], steps: [[/^(confirm|xác nhận|confirm request|xác nhận lời mời)$/i]], ok: [/^(friends|bạn bè)$/i, /^(message|nhắn tin)$/i], gone: [/^(friends|bạn bè)$/i, /^(add friend|thêm bạn bè|thêm bạn)$/i] },
    declineRequest: { has: [/^(respond|phản hồi|delete request|xoá lời mời|xóa lời mời|delete|xoá|xóa)$/i], steps: [[/^(delete request|xoá lời mời|xóa lời mời|delete|xoá|xóa)$/i]], ok: [/^(add friend|thêm bạn bè|thêm bạn)$/i], gone: [/^(add friend|thêm bạn bè|thêm bạn)$/i] }
  };
  function pageBlocked(cfg) {
    const t = String(document.body && (document.body.innerText || document.body.textContent) || '').slice(0, 30000).toLowerCase();
    if (/\/checkpoint\//.test(location.href) || (cfg.errors.checkpoint || []).some(function (k) { return k.indexOf('"') < 0 && t.indexOf(k) >= 0; })) return 'checkpoint';
    if (/\/login/.test(location.pathname)) return 'login';
    if ((cfg.errors.blocked || []).some(function (k) { return k.indexOf('"') < 0 && t.indexOf(k) >= 0; })) return 'blocked';
    return null;
  }
  async function flow(args, cfg) {
    const F = FLOWS[args.flow];
    if (!F) return { ok: false, code: 'bad_input', error: 'Thao tác lạ' };
    const bl = pageBlocked(cfg); if (bl) return { ok: false, code: bl, stop: true, error: bl === 'blocked' ? 'Facebook đang tạm chặn / giới hạn tính năng này' : 'Facebook yêu cầu ' + (bl === 'login' ? 'đăng nhập lại' : 'xác minh tài khoản') };
    const btn = await waitFor(function () { return findBtn(F.has); }, 8000);
    if (!btn) {
      if (findBtn(F.gone)) return { ok: true, status: 'already', note: 'Không còn cần thao tác (đã xong trước đó)' };
      return { ok: false, code: 'no_button', error: 'Không thấy nút cần bấm trên trang' };
    }
    if (args.dryRun) return { ok: true, status: 'would', note: 'Thấy nút “' + txt(btn) + '” – chạy thử, không bấm' };
    await sleep(rnd(600, 1400));
    btn.click();
    for (const step of F.steps) {
      let el;
      if (Array.isArray(step)) el = await waitFor(function () { const d = dialog(); return (d && findBtn(step, d)) || findBtn(step, document.querySelector('[role="menu"]') || undefined); }, 5000);
      else if (step.scope === 'menu') el = await waitFor(function () { const m = Array.from(document.querySelectorAll('[role="menu"]')).filter(visible).pop(); return m ? findBtn(step.re, m) : null; }, 5000);
      else el = await waitFor(function () { const d = namedDialog(step.dialog); return d ? findBtn(step.re, d) : null; }, 5000);
      if (!el) {
        if (Array.isArray(step)) break;
        return { ok: false, code: 'no_button', error: 'Không thấy nút “' + step.label + '”' + (step.scope === 'menu' ? ' trong menu' : ' trong hộp thoại xác nhận') };
      }
      await sleep(rnd(500, 1200));
      el.click();
    }
    const ok = await waitFor(function () { return findBtn(F.ok); }, 8000);
    const bl2 = pageBlocked(cfg); if (bl2) return { ok: false, code: bl2, stop: true, error: 'Facebook đang tạm chặn / giới hạn tính năng này' };
    if (!ok) return { ok: false, code: 'unverified', error: 'Đã bấm nhưng không xác nhận được kết quả – hãy kiểm tra trên Facebook' };
    return { ok: true, status: 'done' };
  }

  // ------------------------------------------------------------ GraphQL
  async function gqlRaw(args, cfg, ctx) {
    const q = { friendlyName: args.friendlyName, docId: args.docId, variables: args.variables };
    const b = await ctx.getBoot(false, cfg);
    const text = await ctx.post(ctx.A.buildRequest(q, { cursor: args.cursor }, b, cfg), cfg, q);
    return T.extractNodes(ctx.A.parseText(text), args.kind);
  }
  function commentDetails(objs, A) {
    const c = A.connection(objs, 'data.node.comment_rendering_instance_for_feed_location.comments');
    if (!c) return { comments: [], cursor: null, hasNext: false };
    const out = [];
    c.conn.edges.forEach(function (e) {
      const n = e && e.node || {};
      const u = n.author || n.user || A.findKey(n, 'author', function (v) { return v && v.id; }) || {};
      const body = n.body && n.body.text || n.preferred_body && n.preferred_body.text || (A.findKey(n, 'body', function (v) { return v && typeof v.text === 'string'; }) || {}).text || '';
      if (!u.id) return;
      out.push({ uid: String(u.id), name: u.name || '', url: u.url || '', text: body, time: n.created_time ? n.created_time * 1000 : null });
    });
    const pi = c.conn.page_info || {};
    return { comments: out, cursor: pi.has_next_page && pi.end_cursor ? String(pi.end_cursor) : null, hasNext: !!(pi.has_next_page && pi.end_cursor) };
  }

  async function run(op, args, cfg, ctx) {
    args = args || {};
    switch (op) {
      case 'readDom': return { data: await readDom(args) };
      case 'pageText': return { data: { text: String(document.body && document.body.innerText || '').slice(0, 200000), url: location.href } };
      case 'gqlRaw': return { data: await gqlRaw(args, cfg, ctx) };
      case 'flow': {
        const r = await flow(args, cfg);
        if (!r.ok) throw new ctx.A.ApiError(r.code, r.error);
        return { data: r };
      }
      case 'trackGroup': {
        const base = 'https://www.facebook.com/groups/' + encodeURIComponent(args.groupId) + '/';
        const get = async function (path) {
          try { const r = await ctx.fetchText(base + path, { headers: { accept: cfg.bootstrapAccept } }); if (/\/(login|checkpoint)/.test(r.url)) throw new ctx.A.ApiError(/checkpoint/.test(r.url) ? 'checkpoint' : 'login', ctx.A.MSG[/checkpoint/.test(r.url) ? 'checkpoint' : 'login']); return r.status < 400 ? r.text : ''; }
          catch (e) { if (e && e.stop) throw e; return ''; }
        };
        const pages = { posted: await get('my_posted_content'), pending: '' };
        await sleep(rnd(800, 1600));
        pages.pending = await get('my_pending_content');
        const gone = !pages.posted && !pages.pending;
        return { data: { gone: gone, results: (args.items || []).map(function (it) { return Object.assign({ pid: it.pid }, T.trackStatus(pages, it.snippet, it.was)); }) } };
      }
      case 'leadComments': {
        const q = cfg.queries.comments;
        const b = await ctx.getBoot(false, cfg);
        const text = await ctx.post(ctx.A.buildRequest(q, { cursor: args.cursor, feedbackId: args.feedbackId }, b, cfg), cfg, q);
        return { data: commentDetails(ctx.A.parseText(text), ctx.A) };
      }
      default: throw new ctx.A.ApiError('bad_input', 'Lệnh lạ: ' + op);
    }
  }
  window.FBGPToolsDom = { run: run, readGroups: readGroups, readPeople: readPeople, profileIdOf: profileIdOf, FLOWS: FLOWS, commentDetails: commentDetails };
})();
