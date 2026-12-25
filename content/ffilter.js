/* Content script "Lọc bạn bè": chạy trong tab facebook.com của cửa sổ chạy nền (cùng nguồn gốc, dùng phiên đăng nhập sẵn có).
 * Không sửa header, không dùng access token: chỉ fetch tới /api/graphql/ với fb_dtsg đọc từ HTML trang /me/friends.
 * Nhận lệnh từ service worker: FBGP_FF_PING, FBGP_FF_CALL { op, args, override } -> { ok, data, fields } | { ok:false, code, error, stop }. */
(function () {
  'use strict';
  if (window.__fbgpFFilter) return;
  window.__fbgpFFilter = true;
  const A = window.FBGPFbApi;
  let boot = null;

  function cfgFor(ov) { return ov ? A.withOverride(A.CFG, ov) : A.CFG; }

  async function fetchText(url, init) {
    let resp;
    try { resp = await fetch(url, Object.assign({ credentials: 'include', cache: 'no-store', redirect: 'follow' }, init || {})); }
    catch (e) { throw new A.ApiError('network', 'Không kết nối được Facebook (mạng?): ' + (e && e.message || e)); }
    const text = await resp.text();
    return { status: resp.status, url: resp.url || url, text: text };
  }

  async function getBoot(fresh, cfg) {
    if (boot && !fresh && boot.dtsg) return boot;
    let b = A.extractBootstrap(document.documentElement ? document.documentElement.innerHTML : '', cfg);
    let source = 'page';
    if (b.missing.length) {
      const r = await fetchText(cfg.bootstrapUrl, { headers: { accept: cfg.bootstrapAccept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } });
      if (/\/(login|checkpoint)/i.test(r.url)) {
        const code = /checkpoint/i.test(r.url) ? 'checkpoint' : 'login';
        throw new A.ApiError(code, A.MSG[code]);
      }
      const b2 = A.extractBootstrap(r.text, cfg);
      ['userId', 'dtsg', 'collectionId', 'name', 'avatar', 'friendCount'].forEach(function (k) { if (!b[k] && b2[k]) b[k] = b2[k]; });
      b.missing = ['userId', 'dtsg', 'collectionId'].filter(function (k) { return !b[k]; });
      source = 'fetch';
    }
    if (!b.userId) throw new A.ApiError('login', A.MSG.login);
    if (!b.dtsg) throw new A.ApiError('api_changed', 'Không đọc được mã fb_dtsg từ trang Facebook – Facebook đã đổi API, cần cập nhật mục bootstrap trong lib/fbapi-config.js');
    b.source = source;
    boot = b;
    return b;
  }

  async function post(req, cfg, q) {
    const r = await fetchText(req.url, { method: 'POST', headers: req.headers, body: req.body });
    const cls = A.classify(r.text, r.status, r.url, cfg);
    if (cls) {
      const msg = cls.code === 'api_changed' && q ? A.apiChangedMsg(q, cls.detail) : cls.message;
      throw new A.ApiError(cls.code, msg, { detail: cls.detail });
    }
    return r.text;
  }
  async function gql(name, vals, cfg) {
    const q = cfg.queries[name];
    const b = await getBoot(false, cfg);
    if (name === 'friends' && !b.collectionId) throw new A.ApiError('api_changed', 'Không tìm thấy mã danh sách “Tất cả bạn bè” trên trang /me/friends – Facebook đã đổi API, cần cập nhật bootstrap.collectionId trong lib/fbapi-config.js');
    return post(A.buildRequest(q, vals, b, cfg), cfg, q);
  }

  async function run(op, args, cfg) {
    args = args || {};
    switch (op) {
      case 'boot': {
        const b = await getBoot(!!args.fresh, cfg);
        return { data: { userId: b.userId, name: b.name || '', avatar: b.avatar || '', friendCount: b.friendCount, collectionId: !!b.collectionId, source: b.source, missing: b.missing } };
      }
      case 'friends': {
        const r = A.parseFriends(A.parseText(await gql('friends', { cursor: args.cursor }, cfg)), cfg);
        return { data: { friends: r.friends, cursor: r.cursor, hasNext: r.hasNext }, fields: r.fields };
      }
      case 'timeline': {
        const r = A.parseTimeline(await gql('timeline', { cursor: args.cursor }, cfg));
        return { data: { posts: r.posts, cursor: r.cursor, hasNext: r.hasNext }, fields: r.fields };
      }
      case 'reactors':
      case 'comments': {
        const txt = await gql(op, { cursor: args.cursor, feedbackId: args.feedbackId }, cfg);
        const r = (op === 'reactors' ? A.parseReactors : A.parseComments)(A.parseText(txt), cfg);
        return { data: { ids: r.ids, cursor: r.cursor, hasNext: r.hasNext }, fields: r.fields };
      }
      case 'messages': {
        const b = await getBoot(false, cfg);
        const txt = await post(A.buildLegacy(cfg.messages.q, b, cfg), cfg, null);
        const r = A.parseMessages(A.parseText(txt), b.userId, cfg);
        return { data: { counts: r.counts, threads: r.threads }, fields: r.fields };
      }
      case 'unfriend': {
        const b = await getBoot(false, cfg);
        // dữ liệu cũ có thể còn id base64 "restrictedUserNode<uid>" của tài khoản bị khoá
        const id = A.restrictedUid(args.friendId) || String(args.friendId || '');
        if (!/^\d{3,}$/.test(id)) throw new A.ApiError('bad_input', 'ID bạn bè không hợp lệ');
        if (id === String(b.userId)) throw new A.ApiError('bad_input', 'Không thể huỷ kết bạn với chính mình');
        if (args.dryRun) return { data: { status: 'would_unfriend' } };
        const txt = await gql('unfriend', { friendId: id, mutationId: String(Date.now() % 100000) }, cfg);
        const r = A.parseUnfriend(A.parseText(txt));
        if (!r.ok) throw new A.ApiError('unfriend_failed', r.error);
        return { data: { status: 'removed', friendship: r.status } };
      }
      default:
        // công cụ v1.7.0 (content/tools.js)
        if (window.FBGPToolsDom) return window.FBGPToolsDom.run(op, args, cfg, { A: A, getBoot: getBoot, post: post, fetchText: fetchText });
        throw new A.ApiError('bad_input', 'Lệnh lạ: ' + op);
    }
  }

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'FBGP_FF_PING') { sendResponse({ ok: true, ff: true }); return; }
    if (msg.type !== 'FBGP_FF_CALL') return;
    const cfg = cfgFor(msg.override);
    run(msg.op, msg.args, cfg).then(function (r) { sendResponse(Object.assign({ ok: true }, r)); }, function (e) {
      const code = e && e.code || 'error';
      sendResponse({ ok: false, code: code, error: e && e.message || String(e), stop: !!(e && e.stop) });
    });
    return true;
  });
})();
