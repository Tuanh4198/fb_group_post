/* Bảng điều khiển – công cụ v1.7.0: Dọn nhóm (+ Bài đã đăng), Yêu cầu chờ duyệt, Lời mời đã gửi, Lời mời nhận được, Ứng viên,
 * "Tương tác nhiều" trong Lọc bạn bè, cảnh báo lời mời tồn đọng ở Kết bạn hàng loạt, theo dõi bài ở Lịch sử.
 * Mọi thao tác ghi gửi tới service worker (bg-tools.js) – chạy thử, theo nhịp, chỉ mục đã chọn. */
(function () {
  'use strict';
  /** Hẹn giờ lặp chỉ chạy khi trang đang hiện (ui-common.js); thiếu ui-common -> setInterval thường. */
  function every(fn, ms) { return window.FBGPUI && window.FBGPUI.every ? window.FBGPUI.every(fn, ms) : setInterval(fn, ms); }
  const C = window.FBGPCommon;
  const T = window.FBGPTools;
  const F = window.FBGPFFilter;
  const P = window.FBGPPacing;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };
  if (!T || !$('#tab-groupclean')) return;

  const KEYS = ['tlGroups', 'tlTracked', 'tlLeads', 'tlSentLive', 'tlIncoming', 'tlState', 'tlLog', 'tlNotes', 'joinLog', 'friendStatus', 'friendLists',
    'history', 'ffData', 'ffRun', 'ffBlock', 'groupLists', 'pacing', 'tlPendingJoins'];
  const V = { sel: { gc: {}, jr: {}, sr: {}, rr: {}, ld: {} }, sub: 'gc:list', runOpen: {}, go: null, autoTried: {} };
  const LIMIT = 400;
  const OUTSTANDING_WARN = 100;
  // loại lượt chạy -> tab hiển thị thanh tiến trình
  const KIND_TAB = { tl_groups: ['groupclean'], tl_review: ['groupclean'], leave_group: ['groupclean'], tl_track: ['groupclean', 'leads'], cancel_join: ['joinreq'],
    tl_sent: ['sentreq'], cancel_request: ['sentreq'], tl_incoming: ['recvreq'], accept_request: ['recvreq'], decline_request: ['recvreq'], tl_leads: ['leads'] };
  const KIND_LABEL = { tl_groups: 'Tải nhóm đã tham gia', tl_review: 'Đánh giá hoạt động nhóm', tl_track: 'Kiểm tra bài đã đăng', tl_leads: 'Gom người bình luận',
    tl_sent: 'Tải lời mời đã gửi', tl_incoming: 'Tải lời mời nhận được', leave_group: 'Rời nhóm', cancel_join: 'Huỷ yêu cầu tham gia', cancel_request: 'Huỷ lời mời',
    accept_request: 'Chấp nhận lời mời', decline_request: 'Xoá lời mời' };
  const ACT = {
    leave_group: { title: 'Rời nhóm đã chọn', ok: 'Rời nhóm', danger: true, warn: 'Rời nhóm không thể hoàn tác: nhóm riêng tư sẽ phải xin vào lại. Chạy thử mở từng nhóm và chỉ kiểm tra nút “Đã tham gia”, không bấm gì.' },
    cancel_join: { title: 'Huỷ yêu cầu tham gia', ok: 'Huỷ yêu cầu', danger: true, warn: 'Chạy thử mở từng nhóm và chỉ kiểm tra nút “Huỷ yêu cầu”.' },
    cancel_request: { title: 'Huỷ lời mời kết bạn đã gửi', ok: 'Huỷ lời mời', danger: true, warn: 'Chạy thử mở từng trang cá nhân và chỉ kiểm tra nút “Huỷ lời mời”.' },
    accept_request: { title: 'Chấp nhận lời mời kết bạn', ok: 'Chấp nhận', danger: false, warn: 'Chạy thử mở từng trang cá nhân và chỉ kiểm tra nút “Xác nhận”.' },
    decline_request: { title: 'Xoá lời mời kết bạn', ok: 'Xoá lời mời', danger: true, warn: 'Người bị xoá lời mời không nhận được thông báo. Chạy thử không bấm gì.' }
  };
  const ST_LABEL = { pending: 'Chờ', working: 'Đang làm', done: 'Xong', would: 'Sẽ làm (chạy thử)', already: 'Đã xong trước đó', no_button: 'Không thấy nút', error: 'Lỗi', skipped: 'Bỏ qua', cancelled: 'Chưa chạy' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  let toastTimer = null;
  function toast(msg, isErr) {
    const t = $('#toast'); if (!t) return;
    t.textContent = msg; t.className = 'toast' + (isErr ? ' error' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.add('hidden'); }, isErr ? 7000 : 3000);
  }
  /** Nút đang chạy (ui-common.js): vòng xoay + nhãn, khoá bấm lặp, hàng ở thanh trạng thái đáy. */
  function withBusy(btn, fn, o) {
    if (window.FBGPUI) return window.FBGPUI.withLoading(btn, fn, o);
    try { return Promise.resolve(fn()).catch(function (err) { toast(err.message, true); }); } catch (err) { toast(err.message, true); return Promise.resolve(); }
  }
  // nút vừa bấm (để run()/openGo() hiện vòng xoay trên đúng nút)
  let lastBtn = null; let lastAt = 0;
  document.addEventListener('click', function (e) { const b = e.target.closest && e.target.closest('button'); if (b) { lastBtn = b; lastAt = Date.now(); } }, true);
  function clicked() { return lastBtn && Date.now() - lastAt < 1000 && document.contains(lastBtn) ? lastBtn : null; }
  function send(type, extra) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(Object.assign({ type: type }, extra || {}), function (resp) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!resp || !resp.ok) return reject(Object.assign(new Error((resp && resp.error) || 'Không có phản hồi'), { code: resp && resp.code }));
        resolve(resp.result);
      });
    });
  }
  function download(name, content) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function shortTime(ts) { if (!ts) return '—'; const full = C.formatTime(ts); return C.localDate(ts) === C.localDate() ? full.slice(0, 5) : full.slice(0, 5) + ' ' + full.slice(9, 14); }
  function active(r) { return !!r && (r.status === 'running' || r.status === 'paused'); }
  function busy() { return active(V.ffRun); }
  function blocked() { return V.ffBlock && V.ffBlock.until > Date.now() ? V.ffBlock : null; }
  function badge(st, map, prefix) { return '<span class="badge ' + (prefix || 'st-') + esc(st) + '">' + esc((map || ST_LABEL)[st] || st) + '</span>'; }
  function selCount(t) { return Object.keys(V.sel[t]).filter(function (k) { return V.sel[t][k]; }).length; }
  function selKeys(t, list, keyOf) { return list.filter(function (x) { return V.sel[t][keyOf(x)]; }).map(keyOf); }
  function nameCell(name, url, sub) { return '<div class="tl-name"><a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(name || url) + '</a>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>'; }
  function checkCell(id, on, label) { return '<td class="c-check"><input type="checkbox" data-k="' + esc(id) + '" aria-label="Chọn ' + esc(label) + '"' + (on ? ' checked' : '') + '></td>'; }
  function avatar(url, name, group) {
    return url ? '<img class="sf-av' + (group ? ' sf-av--group' : '') + '" src="' + esc(url) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
      : '<span class="sf-av sf-av--none' + (group ? ' sf-av--group' : '') + '" aria-hidden="true">' + esc(String(name || '?').trim().charAt(0).toUpperCase() || '?') + '</span>';
  }
  /** Nút thao tác chính: "Rời nhóm (3)". */
  function actBtn(sel, label, n, dis) { const b = $(sel); b.disabled = dis; const sp = $('span', b); if (sp) sp.textContent = label + ' (' + n + ')'; else b.textContent = label + ' (' + n + ')'; }
  function on(id) { const e = $('#' + id); return !!e && e.checked; }
  function nv(id, d) { const v = Number($('#' + id).value); return isFinite(v) && $('#' + id).value !== '' ? v : d; }
  /** Bạn vào nhóm lần cuối: "Hôm nay", "3 tháng trước", "Bạn không vào từ 2019". */
  /** "7 years ago" -> "7 năm trước" (Facebook tiếng Anh). */
  function viAgo(t) {
    const m = /(\d+|an?)\s+(year|month|week|day|hour)s?\s+ago/i.exec(String(t || ''));
    if (!m) return t;
    return (/^\d+$/.test(m[1]) ? m[1] : '1') + ' ' + { year: 'năm', month: 'tháng', week: 'tuần', day: 'ngày', hour: 'giờ' }[m[2].toLowerCase()] + ' trước';
  }
  function visitText(t) {
    if (!t) return '—';
    const days = Math.floor((Date.now() - t) / 864e5);
    if (days < 1) return 'Hôm nay';
    if (days < 30) return days + ' ngày trước';
    if (days < 365) return Math.floor(days / 30) + ' tháng trước';
    return 'Không vào từ ' + new Date(t).getFullYear();
  }
  function showEmpty(t, show, title, text) {
    const e = $('#' + t); if (!e) return;
    e.classList.toggle('hidden', !show);
    if (title) $('[data-es=t]', e).textContent = title;
    if (text) $('[data-es=x]', e).textContent = text;
  }
  function effNow() { return P.effective(P.normalize(V.pacing || {}), Date.now()); }
  function gapText(g) { if (!g) return ''; return g[0] >= 60 ? Math.round(g[0] / 6) / 10 + '–' + Math.round(g[1] / 6) / 10 + ' phút' : g[0] + '–' + g[1] + ' giây'; }

  // ============================================================ dữ liệu dẫn xuất
  function history() { return V.history || []; }
  function groups() { return ((V.tlGroups || {}).items || []).filter(function (g) { return !g.leftAt; }); }
  function healthOf(g) {
    V.hc = V.hc || {};
    const k = String(g.id).toLowerCase();
    if (!V.hc[k]) V.hc[k] = T.groupHealth(g, T.ownResults(history(), V.tlTracked || {}, k), Date.now());
    return V.hc[k];
  }
  function listed() { if (!V.lk) V.lk = T.listedKeys(V.groupLists || []); return V.lk; }

  // ============================================================ Dọn nhóm
  /** Nhóm khớp MỌI lựa chọn đang bật bên trái (không bật gì -> mọi nhóm), xếp nhóm lâu không vào / điểm kém lên đầu. */
  function gcList() {
    const q = T.fold($('#gcQ').value).trim(); const lk = listed();
    const idleMs = nv('gcIdleN', 12) * 30 * 864e5; const now = Date.now();
    const tagOn = [['gcDead', 'dead'], ['gcSpam', 'spam'], ['gcNever', 'never_approves'], ['gcRemoves', 'removes'], ['gcGone', 'gone']].filter(function (x) { return on(x[0]); }).map(function (x) { return x[1]; });
    return groups().filter(function (g) {
      const h = healthOf(g);
      if (q && T.fold(g.name).indexOf(q) < 0) return false;
      if (on('gcIdle') && !(g.lastVisitedAt && now - g.lastVisitedAt > idleMs)) return false;
      if (tagOn.some(function (t) { return h.tags.indexOf(t) < 0; })) return false;
      if (on('gcLow') && !(g.reviewedAt && h.score < nv('gcMax', 50))) return false;
      if (on('gcUnlisted') && lk[String(g.id).toLowerCase()]) return false;
      return true;
    }).sort(function (a, b) { return (a.lastVisitedAt || 0) - (b.lastVisitedAt || 0) || healthOf(a).score - healthOf(b).score; });
  }
  function renderGCLoading() {
    const r = V.ffRun; const loading = r && r.kind === 'tl_groups' && active(r); const p = (r && r.progress) || {};
    $('#gcLoadTitle').textContent = loading ? 'Đang tải nhóm đã tham gia…' : 'Tải nhóm đã tham gia để bắt đầu dọn';
    $('#gcLoadMeter').classList.toggle('hidden', !loading); $('#gcLoadMeter').classList.add('is-indeterminate');
    $('#gcLoadText').textContent = loading ? 'Đã đọc ' + (p.done || 0) + ' nhóm. Có thể chuyển sang mục khác trong lúc chờ.'
      : (r && r.kind === 'tl_groups' && r.status === 'stopped' && r.note ? r.note : 'Đọc trang Nhóm của bạn bằng phiên Facebook đang đăng nhập.');
    $('#gcStart').classList.toggle('hidden', !!loading); $('#gcStart').disabled = busy();
  }
  function renderGC() {
    const d = V.tlGroups;
    const has = !!(d && (d.items || []).length);
    $('#gcEmpty').classList.toggle('hidden', has);
    $('#gcWork').classList.toggle('hidden', !has);
    $('#gcAdv').classList.toggle('hidden', !has);
    const e = effNow();
    $('#gcSafeLine').textContent = 'Rời nhóm cách nhau ' + gapText(e.gaps.leave_group) + ', tối đa ' + e.caps.leave_group + ' nhóm/ngày (' + e.label + ')';
    const blk = blocked();
    const al = $('#gcAlert');
    al.innerHTML = blk ? 'Đang tạm nghỉ cho an toàn tới <b>' + esc(C.formatTime(blk.until)) + '</b> – Facebook: “' + esc(blk.reason || '') + '”. Vẫn có thể lọc và chạy thử.' :
      (V.ffRun && V.ffRun.status === 'stopped' && V.ffRun.errorCode === 'api_changed' && KIND_TAB[V.ffRun.kind] ? esc(V.ffRun.note) : '');
    al.classList.toggle('hidden', !al.innerHTML); al.classList.toggle('is-bad', !!al.innerHTML);
    if (!has) { renderGCLoading(); return; }
    const all = groups();
    const unrev = all.filter(function (g) { return !g.reviewedAt; }).length;
    $('#gcTotal').textContent = '(bạn có ' + all.length + ' nhóm)';
    $('#gcMeta').textContent = 'Danh sách tải lúc ' + shortTime(d.at) + ' · đã đánh giá hoạt động ' + (all.length - unrev) + '/' + all.length + ' nhóm';
    const rv = $('#gcReview');
    rv.textContent = busy() && V.ffRun.kind === 'tl_review' ? '(Đang đánh giá…)' : unrev ? '(Đánh giá ' + unrev + ' nhóm)' : '(Đánh giá lại)';
    rv.disabled = busy();
    ['#gcReload', '#gcTrack'].forEach(function (x) { $(x).disabled = busy(); });
    const list = gcList();
    $('#gcCnt').textContent = '(' + list.length + ' nhóm)';
    const n = selCount('gc');
    actBtn('#gcLeave', 'Rời nhóm', n, busy() || !n); $('#gcUnlist').disabled = !n;
    $('#gcAll').checked = list.length > 0 && list.every(function (g) { return V.sel.gc[g.id]; });
    showEmpty('gcResEmpty', !list.length);
    $('#gcWrap').classList.toggle('hidden', !list.length);
    const lk = listed();
    $('#gcRows').innerHTML = list.slice(0, LIMIT).map(function (g) {
      const h = healthOf(g); const m = g.metrics || {};
      const tags = h.tags.map(function (t) { return '<span class="tl-tag bad">' + esc(T.GROUP_TAGS[t] || t) + '</span>'; }).join('');
      const why = h.reasons.filter(function (r) { return r.kind === 'bad'; }).slice(0, 2).map(function (r) { return r.t; }).join(' · ');
      const inl = lk[String(g.id).toLowerCase()];
      const sub = [why, inl ? 'Trong danh sách đăng: ' + inl.join(', ') : ''].filter(Boolean).join(' · ');
      return '<tr data-id="' + esc(g.id) + '">' + checkCell(g.id, V.sel.gc[g.id], g.name) + '<td class="c-av">' + avatar(g.image, g.name, true) + '</td>' +
        '<td><div class="sf-name"><a href="' + esc(g.url) + '" target="_blank" rel="noopener">' + esc(g.name || g.url) + '</a>' + (tags ? '<span class="sf-flags">' + tags + '</span>' : '') +
        (sub ? '<span class="sf-name-sub">' + esc(sub) + '</span>' : '') + '</div></td>' +
        '<td class="c-when"' + (g.lastVisitedAt ? ' title="' + esc(C.formatTime(g.lastVisitedAt)) + '"' : '') + '>' + esc(visitText(g.lastVisitedAt)) + '</td>' +
        '<td class="c-n">' + (m.postsMonth != null ? m.postsMonth : m.postsToday != null ? '~' + m.postsToday * 30 : '—') + '</td>' +
        '<td class="c-n"><span class="tl-score ' + (g.reviewedAt ? h.label : 'none') + '" title="' + esc(h.labelText) + '">' + (g.reviewedAt || h.tags.length ? h.score : '—') + '</span></td></tr>';
    }).join('');
    renderGCPosts();
  }
  function trackedPosts() {
    const out = []; const t = V.tlTracked || {};
    const names = {}; groups().forEach(function (g) { names[String(g.id).toLowerCase()] = g.name; });
    history().forEach(function (r) { (r.items || []).forEach(function (it) { if (it.note && !names[String(it.id).toLowerCase()]) names[String(it.id).toLowerCase()] = it.note; }); });
    Object.keys(t).forEach(function (k) { (t[k].posts || []).forEach(function (p) { out.push(Object.assign({ key: k, groupName: names[k] || p.groupId }, p)); }); });
    return out.sort(function (a, b) { return b.postedAt - a.postedAt; });
  }
  function renderGCPosts() {
    const list = trackedPosts();
    $('#gcPostCnt').textContent = list.length ? list.length + ' bài đã kiểm tra' : '';
    showEmpty('gcPostEmpty', !list.length);
    $('#gcPostWrap').classList.toggle('hidden', !list.length);
    $('#gcPostRows').innerHTML = list.slice(0, LIMIT).map(function (p) {
      return '<tr><td>' + nameCell(p.groupName, p.url || ('https://www.facebook.com/groups/' + p.groupId + '/'), '') + '</td>' +
        '<td><div class="tl-quote">' + (p.postUrl ? '<a href="' + esc(p.postUrl) + '" target="_blank" rel="noopener">' + esc(p.snippet) + '</a>' : esc(p.snippet)) + '</div></td>' +
        '<td class="c-state">' + badge(p.status, T.TRACK_LABEL, 'st-tr-') + '</td><td class="c-n">' + (p.reactions != null ? p.reactions : '—') + '</td><td class="c-n">' + (p.comments != null ? p.comments : '—') + '</td>' +
        '<td class="c-when">' + esc(shortTime(p.postedAt)) + '</td><td class="c-when">' + esc(shortTime(p.checkedAt)) + '</td></tr>';
    }).join('');
  }
  $('#gcStart').addEventListener('click', function () { run('TL_LOAD_GROUPS', 'Đang tải nhóm đã tham gia trong cửa sổ chạy nền…'); });
  $('#gcReload').addEventListener('click', function () { run('TL_LOAD_GROUPS', 'Đang tải lại nhóm đã tham gia…'); });
  $('#gcReview').addEventListener('click', function () {
    const ids = selKeys('gc', groups(), function (g) { return String(g.id); });
    run('TL_REVIEW', ids.length ? 'Đánh giá ' + ids.length + ' nhóm đã chọn…' : 'Đánh giá các nhóm chưa đánh giá (theo giới hạn ngày)…', ids.length ? { ids: ids } : {});
  });
  $('#gcTrack').addEventListener('click', function () { run('TL_TRACK', 'Đang kiểm tra bài đã đăng…'); });
  $('#gcUnlist').addEventListener('click', async function () {
    const ids = selKeys('gc', groups(), function (g) { return String(g.id).toLowerCase(); });
    const lk = listed(); const inList = ids.filter(function (k) { return lk[k]; });
    if (!inList.length) { toast('Các nhóm đã chọn không có trong danh sách đăng nào', true); return; }
    if (!confirm('Bỏ ' + inList.length + ' nhóm khỏi mọi danh sách đăng? Bạn vẫn ở trong nhóm trên Facebook.')) return;
    await withBusy(this, async function () {
      try { const r = await send('TL_REMOVE_FROM_LISTS', { keys: inList }); toast('Đã bỏ ' + r.removed + ' mục khỏi danh sách đăng'); V.sel.gc = {}; } catch (err) { toast(err.message, true); }
    }, 'Đang bỏ khỏi danh sách…');
  });
  $('#gcLeave').addEventListener('click', function () {
    const list = groups().filter(function (g) { return V.sel.gc[g.id]; });
    openGo('leave_group', list.map(function (g) { return String(g.id); }), list.map(function (g) { return g.name; }));
  });

  // ============================================================ Yêu cầu chờ duyệt
  function jrAll() { return T.pendingJoins(V.joinLog || [], (V.tlState || {}).joins, Date.now(), (V.tlPendingJoins || {}).items); }
  function jrList() {
    const days = nv('jrDays', 0); const q = T.fold($('#jrQ').value).trim();
    return jrAll().filter(function (j) { return (!on('jrOld') || j.age == null || j.age >= days) && (!on('jrQs') || j.questions) && (!q || T.fold(j.name).indexOf(q) >= 0); });
  }
  function renderJR() {
    const e = effNow();
    $('#jrSafeLine').textContent = 'Hủy yêu cầu cách nhau ' + gapText(e.gaps.cancel_join) + ', tối đa ' + e.caps.cancel_join + '/ngày (' + e.label + ')';
    const total = jrAll().length; const list = jrList(); const n = selCount('jr');
    $('#jrTotal').textContent = '(' + total + ' đang chờ)';
    const live = V.tlPendingJoins;
    $('#jrMeta').textContent = live && live.at ? 'Đọc từ Facebook lúc ' + shortTime(live.at) + ' và từ các lần tham gia bằng tiện ích' : 'Từ các lần tham gia bằng tiện ích – bấm “Tải lại từ Facebook” để đọc cả yêu cầu gửi ngoài tiện ích';
    $('#jrCount').textContent = '(' + list.length + ' yêu cầu)';
    actBtn('#jrCancel', 'Hủy yêu cầu', n, busy() || !n); $('#jrLoad').disabled = busy();
    $('#jrAll').checked = list.length > 0 && list.every(function (j) { return V.sel.jr[j.key]; });
    showEmpty('jrEmpty', !list.length, total ? 'Không có yêu cầu nào khớp' : 'Không có yêu cầu nào đang chờ', total ? 'Bỏ bớt lựa chọn ở bên trái để xem ' + total + ' yêu cầu.' : 'Bấm “Tải lại từ Facebook” để đọc mục Yêu cầu tham gia đang chờ.');
    $('#jrWrap').classList.toggle('hidden', !list.length);
    $('#jrRows').innerHTML = list.slice(0, LIMIT).map(function (j) {
      return '<tr>' + checkCell(j.key, V.sel.jr[j.key], j.name) + '<td class="c-av">' + avatar(j.image, j.name, true) + '</td>' +
        '<td><div class="sf-name"><a href="' + esc(j.url) + '" target="_blank" rel="noopener">' + esc(j.name) + '</a>' + (j.questions ? '<span class="sf-flags"><span class="tl-tag info">Cần trả lời câu hỏi</span></span>' : '') + '</div></td>' +
        '<td class="c-when">' + esc(j.ageText ? viAgo(j.ageText) : j.t ? shortTime(j.t) : '—') + '</td><td class="c-n">' + (j.age == null ? '?' : j.age) + '</td>' +
        '<td class="c-act"><a class="btn small ghost" href="' + esc(j.url) + '" target="_blank" rel="noopener">' + (j.questions ? 'Mở nhóm để trả lời câu hỏi' : 'Mở nhóm') + '</a></td></tr>';
    }).join('');
  }
  $('#jrLoad').addEventListener('click', function () { run('TL_LOAD_GROUPS', 'Đang đọc nhóm và yêu cầu tham gia đang chờ trên Facebook…'); });
  $('#jrCancel').addEventListener('click', function () { const l = jrList().filter(function (j) { return V.sel.jr[j.key]; }); openGo('cancel_join', l.map(function (j) { return j.key; }), l.map(function (j) { return j.name; })); });

  // ============================================================ Lời mời đã gửi
  function srAll() { return T.sentRequests(V.friendStatus || {}, (V.tlSentLive || {}).items, (V.tlState || {}).sent, Date.now()); }
  function srList() {
    const days = Math.max(0, Number($('#srDays').value) || 0); const q = T.fold($('#srQ').value).trim();
    return srAll().filter(function (p) { return (!on('srOld') || p.age == null || p.age >= days) && (!on('srTool') || p.source === 'tool') && (!q || T.fold(p.name).indexOf(q) >= 0); });
  }
  function renderSR() {
    const e = effNow();
    $('#srSafeLine').textContent = 'Huỷ lời mời cách nhau ' + gapText(e.gaps.cancel_request) + ', tối đa ' + e.caps.cancel_request + '/ngày (' + e.label + ')';
    const all = srAll(); const list = srList(); const n = selCount('sr');
    $('#srTotal').textContent = '(' + all.length + ' chưa được chấp nhận)';
    $('#srMeta').textContent = V.tlSentLive && V.tlSentLive.at ? 'Đọc từ Facebook lúc ' + shortTime(V.tlSentLive.at) + ' và từ Kết bạn hàng loạt' : 'Từ Kết bạn hàng loạt – bấm “Tải từ Facebook” để đọc cả lời mời gửi ngoài tiện ích';
    $('#srCount').textContent = '(' + list.length + ' lời mời)';
    actBtn('#srCancel', 'Hủy lời mời', n, busy() || !n); $('#srLoad').disabled = busy();
    $('#srAll').checked = list.length > 0 && list.every(function (p) { return V.sel.sr[p.key]; });
    showEmpty('srEmpty', !list.length);
    $('#srWrap').classList.toggle('hidden', !list.length);
    $('#srRows').innerHTML = list.slice(0, LIMIT).map(function (p) {
      return '<tr>' + checkCell(p.key, V.sel.sr[p.key], p.name) + '<td class="c-av">' + avatar(p.image, p.name) + '</td><td>' + nameCell(p.name, p.url, p.mutual != null ? p.mutual + ' bạn chung' : '') + '</td><td class="c-when">' + esc(shortTime(p.t)) + '</td>' +
        '<td class="c-n">' + (p.age == null ? '?' : p.age) + '</td><td>' + (p.source === 'tool' ? '<span class="tl-tag">Kết bạn hàng loạt</span>' : '') + (p.onFb ? '<span class="tl-tag info">Trên Facebook</span>' : '') + '</td></tr>';
    }).join('');
  }
  $('#srLoad').addEventListener('click', function () { run('TL_LOAD_SENT', 'Đang đọc lời mời đã gửi trên Facebook…'); });
  $('#srCancel').addEventListener('click', function () { const l = srList().filter(function (p) { return V.sel.sr[p.key]; }); openGo('cancel_request', l.map(function (p) { return p.key; }), l.map(function (p) { return p.name; })); });

  // ============================================================ Lời mời nhận được
  function rrList() {
    const done = (V.tlState || {}).incoming || {}; const q = T.fold($('#rrQ').value).trim();
    const items = ((V.tlIncoming || {}).items || []).map(function (p) { return Object.assign({}, p, { done: done[p.id] && done[p.id].status }); });
    return T.filterIncoming(items, { minMutual: on('rrMutualOn') ? nv('rrMutual', 0) : 0, hasAvatar: on('rrAvatar'), normalName: on('rrName') }, F)
      .filter(function (p) { return !q || T.fold(p.name).indexOf(q) >= 0; });
  }
  function renderRR() {
    const e = effNow();
    $('#rrSafeLine').textContent = 'Xử lý lời mời cách nhau ' + gapText(e.gaps.accept_request) + ', tối đa ' + e.caps.accept_request + '/ngày (' + e.label + ')';
    const d = V.tlIncoming; const list = rrList(); const n = selCount('rr');
    $('#rrTotal').textContent = d && d.at ? '(' + (d.items || []).length + ' lời mời)' : '';
    $('#rrMeta').textContent = d && d.at ? 'Tải lúc ' + shortTime(d.at) : 'Chưa tải';
    $('#rrCount').textContent = '(' + list.length + ' lời mời)';
    actBtn('#rrAccept', 'Chấp nhận', n, busy() || !n); actBtn('#rrDecline', 'Xoá lời mời', n, busy() || !n); $('#rrLoad').disabled = busy();
    $('#rrAll').checked = list.length > 0 && list.every(function (p) { return V.sel.rr[p.id]; });
    showEmpty('rrEmpty', !list.length, d && d.at ? 'Không có lời mời nào khớp' : 'Chưa tải lời mời', d && d.at ? 'Nới điều kiện lọc.' : 'Bấm “Tải lời mời” – tiện ích đọc trang Bạn bè → Lời mời kết bạn trong cửa sổ chạy nền.');
    $('#rrWrap').classList.toggle('hidden', !list.length);
    $('#rrRows').innerHTML = list.slice(0, LIMIT).map(function (p) {
      const fl = [];
      if (F && !F.hasAvatar(p)) fl.push('Không ảnh');
      if (F && F.strangeName(p.name)) fl.push('Tên lạ');
      return '<tr>' + checkCell(p.id, V.sel.rr[p.id], p.name) + '<td class="c-av">' + avatar(p.image && F.hasAvatar(p) ? p.image : '', p.name) + '</td><td class="c-id">' + esc(p.id) + '</td>' +
        '<td><div class="sf-name"><a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.name || p.id) + '</a>' + (fl.length ? '<span class="sf-flags">' + fl.map(function (t) { return '<span class="ff-flag">' + esc(t) + '</span>'; }).join('') + '</span>' : '') + '</div></td>' +
        '<td class="c-n">' + (p.mutual != null ? p.mutual : '—') + '</td></tr>';
    }).join('');
  }
  $('#rrLoad').addEventListener('click', function () { run('TL_LOAD_INCOMING', 'Đang đọc lời mời kết bạn trên Facebook…'); });
  ['#rrAccept', '#rrDecline'].forEach(function (id) {
    $(id).addEventListener('click', function () {
      const l = rrList().filter(function (p) { return V.sel.rr[p.id]; });
      openGo(id === '#rrAccept' ? 'accept_request' : 'decline_request', l.map(function (p) { return String(p.id); }), l.map(function (p) { return p.name; }));
    });
  });

  // ============================================================ Ứng viên
  function ldList() { return T.filterLeads(V.tlLeads || {}, { q: $('#ldQ').value, minScore: on('ldMinOn') ? $('#ldMin').value : 0, contact: on('ldContact') }); }
  function renderLD() {
    const all = Object.keys(V.tlLeads || {}).length; const list = ldList(); const n = selCount('ld');
    const posts = trackedPosts().filter(function (p) { return p.status === 'live'; }).length;
    $('#ldTotal').textContent = '(' + all + ' người)';
    $('#ldMeta').textContent = posts + ' bài còn hiển thị đã kiểm tra';
    $('#ldCount').textContent = '(' + list.length + ' người)';
    ['#ldCopy', '#ldCsv'].forEach(function (s) { $(s).disabled = !(n || (s === '#ldCsv' && list.length)); });
    actBtn('#ldToFriends', 'Gửi sang Kết bạn', n, !n);
    $('#ldLoad').disabled = busy(); $('#ldTrack').disabled = busy();
    $('#ldAll').checked = list.length > 0 && list.every(function (L) { return V.sel.ld[L.uid]; });
    showEmpty('ldEmpty', !list.length, all ? 'Không có ai khớp' : 'Chưa có ứng viên', all ? 'Nới điều kiện lọc.' : null);
    $('#ldWrap').classList.toggle('hidden', !list.length);
    $('#ldRows').innerHTML = list.slice(0, LIMIT).map(function (L) {
      const c = L.comments[L.comments.length - 1] || {};
      return '<tr>' + checkCell(L.uid, V.sel.ld[L.uid], L.name) + '<td>' + nameCell(L.name, L.url, L.comments.length + ' bình luận') + '</td>' +
        '<td class="c-n"><span class="tl-score ' + (L.score >= 8 ? 'good' : L.score >= 4 ? 'medium' : 'none') + '">' + L.score + '</span></td>' +
        '<td class="tl-contact">' + esc(L.phones.concat(L.emails).join(', ') || '—') + '</td>' +
        '<td><div class="tl-quote">' + esc(c.text || '') + '</div>' + (L.keywords.length || c.groupName ? '<div class="sf-flags">' + L.keywords.map(function (k) { return '<span class="tl-tag info">' + esc(k) + '</span>'; }).join('') + (c.groupName ? '<span class="sf-name-sub">' + esc(c.groupName) + '</span>' : '') + '</div>' : '') + '</td></tr>';
    }).join('');
  }
  function ldSelected() { return ldList().filter(function (L) { return V.sel.ld[L.uid]; }); }
  $('#ldLoad').addEventListener('click', function () { run('TL_LEADS', 'Đang gom người bình luận…'); });
  $('#ldTrack').addEventListener('click', function () { run('TL_TRACK', 'Đang kiểm tra bài đã đăng…'); });
  $('#ldCsv').addEventListener('click', function () { const s = ldSelected(); download('ung-vien-' + C.localDate() + '.csv', T.leadsCsv(s.length ? s : ldList(), F.toCsv)); });
  $('#ldCopy').addEventListener('click', async function () {
    const txt = ldSelected().map(function (L) { return [L.name, L.url, L.phones.join(' '), L.emails.join(' '), L.keywords.join(', ')].join('\t'); }).join('\n');
    try { await navigator.clipboard.writeText(txt); toast('Đã sao chép ' + ldSelected().length + ' người'); } catch (e) { toast('Không sao chép được: ' + e.message, true); }
  });
  $('#ldToFriends').addEventListener('click', function () {
    const s = ldSelected();
    const lists = V.friendLists || [];
    $('#ldFrText').innerHTML = 'Thêm <b>' + s.length + ' người</b> vào danh sách Kết bạn hàng loạt.';
    $('#ldFrList').innerHTML = '<option value="">+ Tạo danh sách mới</option>' + lists.map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.name) + ' (' + (l.people || []).length + ')</option>'; }).join('');
    $('#ldFrName').value = 'Ứng viên ' + C.localDate();
    $('#ldFrNameRow').classList.remove('hidden');
    $('#ldFrDlg').showModal();
  });
  $('#ldFrList').addEventListener('change', function () { $('#ldFrNameRow').classList.toggle('hidden', !!$('#ldFrList').value); });
  $('#ldFrOk').addEventListener('click', function () {
    withBusy(this, async function () { try {
      const r = await send('TL_LEADS_TO_FRIENDS', { uids: ldSelected().map(function (L) { return L.uid; }), listId: $('#ldFrList').value || null, name: $('#ldFrName').value });
      $('#ldFrDlg').close();
      toast('Đã thêm ' + r.added + ' người vào “' + r.name + '”' + (r.skipped ? ' (bỏ qua ' + r.skipped + ' người đã là bạn / đã có)' : ''));
      V.sel.ld = {}; renderLD();
    } catch (err) { toast(err.message, true); } }, 'Đang thêm vào danh sách…');
  });

  // ============================================================ Lọc bạn bè → Tương tác nhiều
  function renderTop() {
    if (!$('#ftRows')) return;
    const d = V.ffData || {}; const notes = V.tlNotes || {};
    const q = T.fold($('#ftQ').value).trim();
    let rows = T.topFriends(d.friends || [], d.inter, F.interOf, 300);
    if (q) rows = rows.filter(function (r) { const n = notes[r.f.id] || {}; return T.fold(r.f.name + ' ' + (n.tag || '') + ' ' + (n.note || '')).indexOf(q) >= 0; });
    $('#ftEmpty').classList.toggle('hidden', !!rows.length);
    $('#ftWrap').classList.toggle('hidden', !rows.length);
    $('#ftCount').textContent = rows.length ? rows.length + ' người' : '';
    if ($('#ftRows').contains(document.activeElement)) return;
    $('#ftRows').innerHTML = rows.map(function (r, i) {
      const n = notes[r.f.id] || {};
      return '<tr data-id="' + esc(r.f.id) + '"><td class="c-n">' + (i + 1) + '</td><td>' + nameCell(r.f.name, F.profileUrl(r.f), r.f.mutual != null ? r.f.mutual + ' bạn chung' : '') + '</td>' +
        '<td class="c-n">' + r.x.r + '</td><td class="c-n">' + r.x.c + '</td><td class="c-n">' + r.x.m + '</td><td class="c-n"><b>' + r.x.total + '</b></td>' +
        '<td><input type="text" data-note="tag" value="' + esc(n.tag || '') + '" placeholder="Thẻ" aria-label="Thẻ cho ' + esc(r.f.name) + '"></td>' +
        '<td><input type="text" data-note="note" value="' + esc(n.note || '') + '" placeholder="Ghi chú" aria-label="Ghi chú cho ' + esc(r.f.name) + '"></td></tr>';
    }).join('');
  }
  if ($('#ftRows')) {
    $('#ftRows').addEventListener('change', function (e) {
      const tr = e.target.closest('tr[data-id]'); if (!tr || !e.target.dataset.note) return;
      const notes = Object.assign({}, V.tlNotes || {});
      notes[tr.dataset.id] = Object.assign({}, notes[tr.dataset.id] || {}, { [e.target.dataset.note]: e.target.value.trim().slice(0, 200) });
      V.tlNotes = notes; chrome.storage.local.set({ tlNotes: notes });
    });
    $('#ftQ').addEventListener('input', renderTop);
    $('#ftCsv').addEventListener('click', function () {
      const d = V.ffData || {}; const notes = V.tlNotes || {};
      const rows = [['ID', 'Tên', 'Trang cá nhân', 'Cảm xúc', 'Bình luận', 'Tin nhắn', 'Tổng', 'Thẻ', 'Ghi chú']].concat(T.topFriends(d.friends || [], d.inter, F.interOf, 1000).map(function (r) {
        const n = notes[r.f.id] || {}; return [r.f.id, r.f.name, F.profileUrl(r.f), r.x.r, r.x.c, r.x.m, r.x.total, n.tag || '', n.note || ''];
      }));
      download('ban-tuong-tac-nhieu-' + C.localDate() + '.csv', F.toCsv(rows));
    });
  }

  // ============================================================ Kết bạn hàng loạt: cảnh báo lời mời tồn đọng; Lịch sử: theo dõi bài
  function renderWarn() {
    const box = $('#frOutstanding'); if (!box) return;
    const n = T.outstandingCount(V.friendStatus || {}, Date.now());
    box.classList.toggle('hidden', n < OUTSTANDING_WARN);
    if (n >= OUTSTANDING_WARN) box.innerHTML = '<span><b>' + n + ' lời mời kết bạn</b> chưa được chấp nhận. Facebook tính cả lời mời tồn đọng – nên huỷ bớt lời mời cũ trước khi gửi thêm.</span><button type="button" class="btn small" data-goto="sentreq">Xem lời mời đã gửi</button>';
  }
  document.addEventListener('click', function (e) {
    const b = e.target.closest('[data-goto]'); if (!b) return;
    const nb = $('#nav button[data-tab="' + b.dataset.goto + '"]'); if (nb) nb.click();
  });
  function renderHist() {
    const box = $('#hsTrack'); if (!box) return;
    const list = trackedPosts();
    box.classList.toggle('hidden', !list.length);
    if (!list.length) return;
    const cnt = {}; let last = 0;
    list.forEach(function (p) { cnt[p.status] = (cnt[p.status] || 0) + 1; last = Math.max(last, p.checkedAt || 0); });
    $('#hsTrackMeta').textContent = list.length + ' bài · kiểm tra lần cuối ' + shortTime(last);
    $('#hsTrackKpis').innerHTML = ['live', 'pending', 'removed', 'unknown'].filter(function (k) { return cnt[k]; }).map(function (k) { return '<span class="count-badge">' + badge(k, T.TRACK_LABEL, 'st-tr-') + '<b>' + cnt[k] + '</b></span>'; }).join('') +
      '<button type="button" class="btn small ghost" data-goto="groupclean">Xem từng bài</button>';
    $('#hsTrackBtn').disabled = busy();
  }
  if ($('#hsTrackBtn')) $('#hsTrackBtn').addEventListener('click', function () { run('TL_TRACK', 'Đang kiểm tra bài đã đăng…'); });

  // ============================================================ bắt đầu lượt / xác nhận thao tác
  const SCH_LABEL = { TL_LOAD_GROUPS: 'Tải lại nhóm đã tham gia', TL_REVIEW: 'Đánh giá hoạt động nhóm', TL_TRACK: 'Kiểm tra bài đã đăng',
    TL_LEADS: 'Gom người bình luận', TL_LOAD_SENT: 'Tải lời mời đã gửi', TL_LOAD_INCOMING: 'Tải lời mời nhận được' };
  function run(type, msg, extra) {
    // bấm nút đồng hồ cạnh nút (schedule-ui.js): lưu thành lịch thay vì chạy ngay
    if (window.FBGPSched && window.FBGPSched.take()) return window.FBGPSched.create({ label: SCH_LABEL[type] || msg.replace(/…$/, ''), msg: Object.assign({ type: type }, extra || {}) });
    return withBusy(clicked(), async function () {
      try { await send(type, extra || {}); toast(msg); } catch (err) { toast(err.message, true); }
    }, msg.replace(/…$/, '') + '…');
  }
  function openGo(kind, keys, names) {
    if (!keys.length) return;
    return withBusy(clicked(), function () { return openGoNow(kind, keys, names); }, 'Đang ước tính…');
  }
  async function openGoNow(kind, keys, names) {
    let p;
    try { p = await send('TL_PLAN', { kind: kind, keys: keys }); } catch (err) { toast(err.message, true); return; }
    const A = ACT[kind];
    V.go = { kind: kind, keys: keys };
    const unit = { leave_group: 'nhóm', cancel_join: 'yêu cầu', cancel_request: 'lời mời', accept_request: 'lời mời', decline_request: 'lời mời' }[kind] || 'mục';
    const verb = { leave_group: 'Rời', cancel_join: 'Hủy', cancel_request: 'Hủy', accept_request: 'Chấp nhận', decline_request: 'Xoá' }[kind] || A.ok;
    $('#tlGoTitle').textContent = verb + ' ' + keys.length + ' ' + unit + '?';
    $('#tlGoEst').textContent = 'Chạy chậm ~' + F.fmtDuration(p.ms) + ' (' + gapText(p.gaps) + '/' + unit + ').';
    const notes = [];
    if (p.n < p.total) notes.push('Hôm nay còn ' + p.dayLeft + ' lượt: làm trước ' + p.n + ', phần còn lại để mai.');
    if (blocked()) notes.push('Đang tạm nghỉ vì Facebook giới hạn – chỉ chạy thử được.');
    notes.push(A.warn);
    $('#tlGoNote').textContent = notes.join(' '); $('#tlGoNote').classList.remove('hidden');
    const ok = $('#tlGoOk'); ok.textContent = A.ok; ok.className = 'btn ' + (A.danger ? 'danger' : 'primary'); ok.disabled = !!blocked() || !p.n;
    $('#tlGoDlg').showModal();
  }
  async function startGo(dry) {
    const g = V.go; if (!g) return;
    $('#tlGoDlg').close();
    try {
      await send('TL_START', { kind: g.kind, keys: g.keys, dryRun: dry });
      toast(dry ? 'Bắt đầu chạy thử (không bấm gì)' : 'Bắt đầu: ' + ACT[g.kind].ok.toLowerCase() + ' ' + g.keys.length + ' mục');
      const t = { leave_group: 'gc', cancel_join: 'jr', cancel_request: 'sr', accept_request: 'rr', decline_request: 'rr' }[g.kind]; if (t) V.sel[t] = {};
      renderAll();
    } catch (err) { toast(err.message, true); }
  }
  $('#tlGoSch').addEventListener('click', function () {
    const g = V.go; if (!g || !window.FBGPSched) return;
    $('#tlGoDlg').close();
    window.FBGPSched.create({ label: ($('#tlGoTitle').textContent || '').replace(/\?$/, ''), msg: { type: 'TL_START', kind: g.kind, keys: g.keys.slice() } });
  });
  $('#tlGoDry').addEventListener('click', function () { withBusy(this, function () { return startGo(true); }, 'Đang bắt đầu chạy thử…'); });
  $('#tlGoOk').addEventListener('click', function () { withBusy(this, function () { return startGo(false); }, 'Đang bắt đầu…'); });
  $$('[data-tl-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });

  // ============================================================ chọn, tìm, lọc (chung)
  const TABLES = { gcRows: ['gc', renderGC], jrRows: ['jr', renderJR], srRows: ['sr', renderSR], rrRows: ['rr', renderRR], ldRows: ['ld', renderLD] };
  Object.keys(TABLES).forEach(function (id) {
    $('#' + id).addEventListener('change', function (e) { const k = e.target.dataset.k; if (k == null) return; V.sel[TABLES[id][0]][k] = e.target.checked; TABLES[id][1](); });
  });
  [['#gcAll', 'gc', function () { return gcList().map(function (g) { return String(g.id); }); }, renderGC], ['#jrAll', 'jr', function () { return jrList().map(function (j) { return j.key; }); }, renderJR],
    ['#srAll', 'sr', function () { return srList().map(function (p) { return p.key; }); }, renderSR], ['#rrAll', 'rr', function () { return rrList().map(function (p) { return String(p.id); }); }, renderRR],
    ['#ldAll', 'ld', function () { return ldList().map(function (L) { return L.uid; }); }, renderLD]].forEach(function (x) {
    $(x[0]).addEventListener('change', function () { const on = $(x[0]).checked; x[2]().forEach(function (k) { V.sel[x[1]][k] = on; }); x[3](); });
  });
  [['#gcQ', '#gcOpts', renderGC], ['#jrQ', '#jrOpts', renderJR], ['#srQ', '#srOpts', renderSR], ['#rrQ', '#rrOpts', renderRR], ['#ldQ', '#ldOpts', renderLD]].forEach(function (x) {
    const fn = x[x.length - 1];
    const els = [];
    x.slice(0, -1).forEach(function (s) { const el = $(s); if (el.matches('input, select')) els.push(el); else $$('input, select', el).forEach(function (i) { els.push(i); }); });
    els.forEach(function (el) {
      el.addEventListener('input', fn);
      el.addEventListener('change', function (e) {
        // đổi con số trong dòng -> tự bật dòng đó
        if (e.target.matches('input[type=number]')) { const c = $('input[type=checkbox]', e.target.closest('.sf-opt')); if (c) c.checked = true; }
        fn();
      });
    });
  });
  // mở Dọn nhóm lần đầu mà chưa có danh sách -> tự tải
  function autoLoad(tab) {
    if (tab !== 'groupclean' || V.autoTried[tab] || !V.ready || busy() || blocked()) return;
    if (V.tlGroups && (V.tlGroups.items || []).length) return;
    V.autoTried[tab] = true;
    run('TL_LOAD_GROUPS', 'Đang tải nhóm đã tham gia trong cửa sổ chạy nền…');
  }
  document.addEventListener('fbgp:tab', function (e) { autoLoad(e.detail); if (V.ready) renderRunbars(); });
  document.addEventListener('click', function (e) {
    const t = e.target.closest('[data-tlsub]'); if (!t) return;
    const grp = t.dataset.tlsub.split(':')[0];
    $$('[data-tlsub^="' + grp + ':"]').forEach(function (b) { b.classList.toggle('is-active', b === t); b.setAttribute('aria-selected', String(b === t)); });
    $$('[data-tlpanel^="' + grp + ':"]').forEach(function (p) { p.classList.toggle('hidden', p.dataset.tlpanel !== t.dataset.tlsub); });
  });

  // ============================================================ thanh tiến trình (dùng chung lượt ffRun)
  const RUN_STATUS = { running: 'Đang chạy', paused: 'Tạm dừng', done: 'Xong', stopped: 'Đã dừng' };
  function renderRunbars() {
    const r = V.ffRun;
    const tabs = r && KIND_TAB[r.kind] || [];
    $$('[data-tl-badge]').forEach(function (b) { b.classList.toggle('hidden', !(r && r.status === 'running' && tabs.indexOf(b.dataset.tlBadge) >= 0)); });
    $$('[data-tl-runbar]').forEach(function (bar) {
      const tab = bar.dataset.tlRunbar;
      // thanh đáy: chỉ một thanh cho mỗi lượt – ưu tiên mục đang mở
      const cur = ($('.tab.active') || {}).id; const curTab = cur ? cur.replace(/^tab-/, '') : '';
      const pick = tabs.indexOf(curTab) >= 0 ? curTab : tabs[0];
      const show = !!r && tab === pick;
      bar.classList.toggle('hidden', !show);
      if (!show) return;
      const q = function (k) { return $('[data-rb="' + k + '"]', bar); };
      const items = r.items || null; const act = active(r);
      const done = items ? items.filter(function (i) { return i.status !== 'pending' && i.status !== 'working'; }).length : 0;
      const pill = q('status'); pill.textContent = (r.dryRun ? 'Chạy thử · ' : '') + (RUN_STATUS[r.status] || r.status); pill.className = 'status-pill ' + r.status;
      const p = r.progress || {};
      let step = '<b>' + esc(KIND_LABEL[r.kind] || r.kind) + '</b>';
      if (!act) step += (r.status === 'done' ? ' xong' : ' đã dừng') + (r.note ? ' – ' + esc(r.note) : '');
      else if (items) {
        const cur = r.items[r.current];
        step += r.phase === 'working' && cur ? ': “' + esc(cur.name) + '”' : r.status === 'paused' ? ' – tạm dừng' : ' – nghỉ trước mục tiếp theo';
        step += ' <span class="runbar-n">' + done + '/' + items.length + '</span>';
      } else step += ' <span class="runbar-n">' + (p.done || 0) + (p.total ? '/' + p.total : '') + '</span>';
      q('step').innerHTML = step;
      const frac = items ? (items.length ? done / items.length : 0) : (!act ? 1 : p.total ? (p.done || 0) / p.total : 0);
      q('bar').style.width = Math.round(frac * 100) + '%';
      const btn = function (a) { return $('[data-rb-act="' + a + '"]', bar); };
      btn('FF_PAUSE').classList.toggle('hidden', !(items && r.status === 'running'));
      btn('FF_RESUME').classList.toggle('hidden', r.status !== 'paused');
      btn('FF_SKIP').classList.toggle('hidden', !(items && act)); btn('FF_SKIP').disabled = !r.token;
      btn('FF_STOP').classList.toggle('hidden', !act);
      btn('FF_CLEAR').classList.toggle('hidden', act);
      btn('expand').classList.toggle('hidden', !items);
      const w = items ? C.waitProgress(r, Date.now()) : null; const wb = q('wait');
      wb.classList.toggle('hidden', !w);
      if (w) { $('.run-wait-label', wb).textContent = C.waitLabel(w, 'mục tiếp theo'); $('.run-wait-bar', wb).style.width = Math.round(w.frac * 100) + '%'; }
      const open = !!V.runOpen[tab] && !!items;
      q('detail').classList.toggle('hidden', !open); bar.classList.toggle('is-open', open);
      if (open) {
        q('info').innerHTML = '<b>' + esc(r.dryRun ? 'Chạy thử – không bấm gì' : KIND_LABEL[r.kind]) + '</b> · ' + done + '/' + items.length + (r.estimateMs && act ? ' · dự kiến ~' + esc(F.fmtDuration(r.estimateMs)) : '') + (r.note ? '<div class="err">' + esc(r.note) + '</div>' : '');
        q('rows').innerHTML = items.map(function (it, i) {
          return '<tr' + (i === r.current && r.phase === 'working' ? ' class="current"' : '') + '><td class="c-idx">' + (i + 1) + '</td><td class="c-group"><a href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.name || it.id) + '</a></td>' +
            '<td class="c-status">' + badge(it.status) + '</td><td class="c-time">' + esc(shortTime(it.time)) + '</td><td class="c-err">' + esc(it.note || it.error || '') + '</td></tr>';
        }).join('');
      }
    });
  }
  every(function () { if (V.ffRun && V.ffRun.phase === 'waiting' && KIND_TAB[V.ffRun.kind]) renderRunbars(); }, 1000);
  document.addEventListener('click', async function (e) {
    const b = e.target.closest('[data-rb-act]'); if (!b) return;
    const a = b.dataset.rbAct;
    if (a === 'expand') { const tab = b.closest('[data-tl-runbar]').dataset.tlRunbar; V.runOpen[tab] = !V.runOpen[tab]; b.setAttribute('aria-expanded', String(V.runOpen[tab])); renderRunbars(); return; }
    if (a === 'FF_STOP' && !confirm('Dừng lượt này? Mục chưa xử lý sẽ không bị thay đổi.')) return;
    withBusy(b, function () { return send(a); }, 'Đang xử lý…');
  });

  // ============================================================ đồng bộ
  function renderAll() { V.hc = null; V.lk = null; renderGC(); renderJR(); renderSR(); renderRR(); renderLD(); renderTop(); renderWarn(); renderHist(); renderRunbars(); }
  let pending = null;
  function later() { clearTimeout(pending); pending = setTimeout(renderAll, 30); }
  chrome.storage.onChanged.addListener(function (ch, area) {
    if (area && area !== 'local') return;
    let dirty = false;
    KEYS.forEach(function (k) { if (ch[k]) { V[k] = ch[k].newValue; dirty = true; } });
    if (dirty) later();
  });
  (async function init() {
    const r = await chrome.storage.local.get(KEYS);
    KEYS.forEach(function (k) { V[k] = r[k]; });
    V.ready = true;
    renderAll();
    if ($('#tab-groupclean').classList.contains('active')) autoLoad('groupclean');
  })();
  window.FBGPToolsUI = { render: renderAll, V: V };
})();
