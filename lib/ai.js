/* AI biến thể (Google Gemini API, key của người dùng).
 * Dùng được trong service worker (importScripts), trang dashboard và Node (test).
 * KHÔNG dùng trong content script trên facebook.com. */
(function (root) {
  'use strict';

  if (!root.FBGPCommon && typeof module !== 'undefined' && typeof require === 'function') {
    try { require('./common.js'); } catch (e) { /* bỏ qua */ }
  }

  const BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const DEFAULT_MODEL = 'gemini-2.5-flash';
  const KEY_STORAGE = 'aiApiKey';       // chỉ lưu trong chrome.storage.local, không sao lưu
  const SETTINGS_STORAGE = 'aiSettings'; // { model, tone }

  const TONES = {
    pro: { label: 'Chuyên nghiệp', desc: 'chuyên nghiệp, rõ ràng, đáng tin cậy' },
    friendly: { label: 'Thân thiện', desc: 'thân thiện, gần gũi, như đang trò chuyện với ứng viên' },
    short: { label: 'Ngắn gọn', desc: 'ngắn gọn, súc tích, đi thẳng vào thông tin chính (vẫn giữ đủ mọi thông tin)' },
    urgent: { label: 'Gấp - tuyển gấp', desc: 'khẩn trương, nhấn mạnh đang TUYỂN GẤP, kêu gọi ứng tuyển ngay' }
  };

  // ------------------------------------------------------------ lỗi
  const MESSAGES = {
    no_key: 'Chưa nhập API key Gemini (mục 🤖 Cài đặt AI).',
    invalid_key: 'API key không hợp lệ hoặc không có quyền dùng Gemini API. Kiểm tra lại key tại aistudio.google.com/apikey.',
    region: 'Gemini API chưa hỗ trợ khu vực/quốc gia của tài khoản này.',
    quota: 'Vượt hạn mức hoặc gửi quá nhiều yêu cầu (HTTP 429). Đợi một lúc rồi thử lại, hoặc chọn model khác (vd bản flash-lite).',
    model_not_found: 'Không tìm thấy model này. Bấm "Tải danh sách model" để chọn lại.',
    safety: 'Gemini từ chối tạo nội dung do bộ lọc an toàn. Hãy chỉnh lại nội dung/yêu cầu thêm.',
    empty: 'Gemini trả về kết quả rỗng. Thử lại hoặc đổi model.',
    bad_response: 'Không đọc được kết quả từ Gemini (JSON sai định dạng).',
    network: 'Lỗi mạng: không kết nối được tới Gemini. Kiểm tra Internet rồi thử lại.',
    timeout: 'Gemini phản hồi quá lâu (hết thời gian chờ).',
    server: 'Máy chủ Gemini đang lỗi/quá tải. Thử lại sau ít phút.',
    bad_request: 'Yêu cầu gửi tới Gemini không hợp lệ.',
    guard: 'Biến thể AI làm thiếu thông tin quan trọng của bài gốc.'
  };

  class AIError extends Error {
    constructor(code, detail, extra) {
      super((MESSAGES[code] || 'Lỗi AI') + (detail ? ' (' + detail + ')' : ''));
      this.name = 'AIError';
      this.code = code;
      if (extra) Object.assign(this, extra);
    }
  }

  function sleepDefault(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /** Đọc số giây phải chờ từ header Retry-After hoặc RetryInfo trong body lỗi. */
  function parseRetryAfter(headers, body) {
    let v = null;
    try { v = headers && typeof headers.get === 'function' ? headers.get('retry-after') : null; } catch (e) { v = null; }
    if (v != null && v !== '' && isFinite(Number(v))) return Number(v);
    const details = body && body.error && body.error.details;
    if (Array.isArray(details)) {
      for (const d of details) {
        if (d && d.retryDelay) {
          const m = String(d.retryDelay).match(/^([\d.]+)s$/);
          if (m) return Number(m[1]);
        }
      }
    }
    return null;
  }

  function errorFromResponse(status, body, headers) {
    const err = (body && body.error) || {};
    const msg = String(err.message || '');
    const reasons = (err.details || []).map(function (d) { return d && d.reason; }).filter(Boolean);
    if (status === 400 && (reasons.indexOf('API_KEY_INVALID') >= 0 || /api key/i.test(msg))) return new AIError('invalid_key', 'HTTP 400');
    if (status === 400 && /location is not supported|FAILED_PRECONDITION/i.test(msg + err.status)) return new AIError('region');
    if (status === 401 || status === 403) return new AIError('invalid_key', 'HTTP ' + status);
    if (status === 404) return new AIError('model_not_found', msg.slice(0, 120));
    if (status === 429) {
      const ra = parseRetryAfter(headers, body);
      return new AIError('quota', ra != null ? 'thử lại sau ~' + Math.ceil(ra) + ' giây' : '', { retryAfter: ra });
    }
    if (status >= 500) return new AIError('server', 'HTTP ' + status);
    return new AIError('bad_request', 'HTTP ' + status + (msg ? ': ' + msg.slice(0, 160) : ''));
  }

  /** fetch có timeout + 1 lần thử lại khi 429/503 (tôn trọng Retry-After, có backoff). */
  async function request(url, init, opts) {
    opts = opts || {};
    const doFetch = opts.fetch || function (u, i) { return root.fetch(u, i); };
    const sleep = opts.sleep || sleepDefault;
    const timeoutMs = opts.timeoutMs || 90000;
    const maxWaitMs = opts.maxRetryWaitMs != null ? opts.maxRetryWaitMs : 60000;
    for (let attempt = 0; ; attempt++) {
      let resp;
      let timer = null;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      try {
        const p = doFetch(url, Object.assign({}, init, ctrl ? { signal: ctrl.signal } : {}));
        const to = new Promise(function (_r, rej) {
          timer = setTimeout(function () { if (ctrl) ctrl.abort(); rej(new AIError('timeout')); }, timeoutMs);
        });
        resp = await Promise.race([p, to]);
      } catch (e) {
        if (e instanceof AIError) throw e;
        throw new AIError('network', e && e.message ? String(e.message).slice(0, 100) : '');
      } finally {
        if (timer) clearTimeout(timer);
      }
      let body = null;
      try { body = await resp.json(); } catch (e) { body = null; }
      if (resp.ok) {
        if (body == null) throw new AIError('bad_response');
        return body;
      }
      const error = errorFromResponse(resp.status, body, resp.headers);
      const retryable = resp.status === 429 || resp.status === 503;
      if (retryable && attempt === 0) {
        const ra = parseRetryAfter(resp.headers, body);
        const wait = ra != null ? ra * 1000 : 2000 + Math.floor(Math.random() * 2000);
        if (wait <= maxWaitMs) {
          if (opts.onRetry) opts.onRetry(wait, error);
          await sleep(wait);
          continue;
        }
      }
      throw error;
    }
  }

  function headersFor(apiKey) {
    return { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' };
  }
  function requireKey(apiKey) {
    if (!apiKey || !String(apiKey).trim()) throw new AIError('no_key');
    return String(apiKey).trim();
  }
  function cleanModelName(m) {
    return String(m || '').trim().replace(/^models\//, '') || DEFAULT_MODEL;
  }

  // ------------------------------------------------------------ model
  /** "gemini-2.5-flash" -> [2,5]; "gemini-3-flash-preview" -> [3]; không có số -> [] */
  function parseModelVersion(name) {
    const m = String(name || '').match(/gemini-(\d+(?:\.\d+)*)/i);
    return m ? m[1].split('.').map(Number) : [];
  }
  function cmpVersion(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }

  /** Chuẩn hoá kết quả GET /models: chỉ giữ model hỗ trợ generateContent. */
  function parseModelsResponse(json) {
    const list = (json && json.models) || [];
    return list.filter(function (m) {
      return m && Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.indexOf('generateContent') >= 0;
    }).map(function (m) {
      const name = cleanModelName(m.name);
      return {
        name: name,
        displayName: m.displayName || name,
        description: m.description || '',
        inputTokenLimit: m.inputTokenLimit || null,
        version: parseModelVersion(name)
      };
    });
  }

  const SPECIAL_RE = /(image|tts|audio|live|embed|vision|thinking|learnlm|computer|robotics|veo|imagen)/i;
  const UNSTABLE_RE = /(preview|exp|experimental)/i;

  /** Chọn model "flash" mới nhất: ưu tiên bản không lite + ổn định; sau đó bản preview; cuối cùng bản lite. */
  function pickBestModel(models) {
    const cands = (models || []).filter(function (m) {
      const n = typeof m === 'string' ? m : m.name;
      return /flash/i.test(n) && /gemini/i.test(n) && !SPECIAL_RE.test(n);
    }).map(function (m) { return typeof m === 'string' ? cleanModelName(m) : m.name; });
    if (!cands.length) return null;
    function tier(n) {
      const lite = /lite/i.test(n), unstable = UNSTABLE_RE.test(n);
      if (!lite && !unstable) return 0;
      if (!lite) return 1;
      if (!unstable) return 2;
      return 3;
    }
    function ver(n) { return /latest/i.test(n) ? [-1] : parseModelVersion(n); }
    cands.sort(function (a, b) {
      return (tier(a) - tier(b)) || cmpVersion(ver(b), ver(a)) || (a.length - b.length) || (a < b ? -1 : 1);
    });
    return cands[0];
  }

  async function listModels(apiKey, opts) {
    const key = requireKey(apiKey);
    let all = [];
    let token = '';
    for (let page = 0; page < 5; page++) {
      const url = BASE + '/models?pageSize=1000' + (token ? '&pageToken=' + encodeURIComponent(token) : '');
      const json = await request(url, { method: 'GET', headers: headersFor(key) }, opts);
      all = all.concat(parseModelsResponse(json));
      token = json && json.nextPageToken;
      if (!token) break;
    }
    all.sort(function (a, b) { return cmpVersion(b.version, a.version) || (a.name < b.name ? -1 : 1); });
    return all;
  }

  /** Kiểm tra key + model: GET /models/{model} (không tốn hạn mức sinh nội dung). */
  async function testConnection(apiKey, model, opts) {
    const key = requireKey(apiKey);
    const m = cleanModelName(model);
    const json = await request(BASE + '/models/' + encodeURIComponent(m), { method: 'GET', headers: headersFor(key) }, opts);
    const methods = json.supportedGenerationMethods || [];
    if (methods.length && methods.indexOf('generateContent') < 0) {
      throw new AIError('bad_request', 'model "' + m + '" không hỗ trợ generateContent');
    }
    return { name: cleanModelName(json.name || m), displayName: json.displayName || m, inputTokenLimit: json.inputTokenLimit || null };
  }

  // ------------------------------------------------------------ prompt
  /** Bản "gốc" của spintax: luôn chọn lựa chọn đầu tiên. */
  function spintaxBase(text) {
    const C = root.FBGPCommon;
    if (C && C.resolveSpintax) return C.resolveSpintax(text, function () { return 0; });
    return String(text || '');
  }
  function hasSpintax(text) { return /\{[^{}]*\|[^{}]*\}/.test(String(text || '')); }

  function buildVariantPrompt(o) {
    const n = Math.max(1, Math.min(10, Number(o.count) || 5));
    const tone = TONES[o.tone] || TONES.pro;
    const len = String(o.text || '').length;
    const lines = [
      'Bạn là chuyên viên viết bài tuyển dụng/bất động sản đăng vào các nhóm Facebook tại Việt Nam.',
      'Hãy viết lại bài đăng dưới đây thành ĐÚNG ' + n + ' phiên bản khác nhau rõ rệt.',
      '',
      'YÊU CẦU BẮT BUỘC:',
      '1. Giữ NGUYÊN mọi thông tin/sự thật, chép chính xác từng ký tự: lương, thưởng, hoa hồng, địa chỉ, khu vực, số điện thoại, email, đường link, tên công ty/dự án, số lượng tuyển, hạn nộp hồ sơ, ngày giờ, diện tích, giá.',
      '2. KHÔNG bịa thêm thông tin mới (không thêm phúc lợi, con số, địa điểm, cam kết không có trong bài gốc). Không bỏ sót thông tin nào.',
      '3. Thay đổi cách diễn đạt, thứ tự các ý, câu mở đầu (hook) và emoji ở mức vừa phải để mỗi phiên bản trông khác nhau.',
      '4. Độ dài mỗi phiên bản xấp xỉ bài gốc (khoảng ' + Math.round(len * 0.8) + '–' + Math.round(len * 1.2) + ' ký tự, ±20%).',
      '5. Không spam hashtag (tối đa 3 hashtag, chỉ khi bài gốc có hashtag).',
      '6. Viết tiếng Việt có dấu đầy đủ, đúng chính tả.',
      '7. Văn bản thuần (plain text): KHÔNG dùng markdown, không **in đậm**, không tiêu đề #, giữ xuống dòng hợp lý như bài Facebook.',
      '8. Giọng văn: ' + tone.desc + '.',
      '9. Không đánh số hay ghi chú kiểu "Phiên bản 1:"; mỗi phần tử chỉ là nội dung bài đăng.'
    ];
    if (o.hadSpintax) lines.push('10. Bài gốc vốn có nhiều cách diễn đạt luân phiên; bạn có thể tự do diễn đạt khác nhưng vẫn giữ nguyên thông tin.');
    if (o.extra && String(o.extra).trim()) {
      lines.push('', 'YÊU CẦU THÊM CỦA NGƯỜI DÙNG (không được vi phạm các yêu cầu bắt buộc ở trên): ' + String(o.extra).trim());
    }
    lines.push('', 'Trả về một mảng JSON gồm đúng ' + n + ' chuỗi.', '', '===== BÀI GỐC =====', String(o.text || ''), '===== HẾT BÀI GỐC =====');
    return lines.join('\n');
  }

  function buildGenerateRequest(o) {
    return {
      contents: [{ role: 'user', parts: [{ text: buildVariantPrompt(o) }] }],
      generationConfig: {
        temperature: o.temperature != null ? o.temperature : 1.0,
        responseMimeType: 'application/json',
        responseSchema: { type: 'ARRAY', items: { type: 'STRING' } }
      }
    };
  }

  /** Bỏ markdown thường gặp, khoảng trắng thừa. */
  function cleanVariant(s) {
    return String(s == null ? '' : s)
      .replace(/\r\n/g, '\n')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/__(.+?)__/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^\s*(phiên bản|version)\s*\d+\s*[:.\-–]\s*/i, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function parseGenerateResponse(json) {
    if (json && json.promptFeedback && json.promptFeedback.blockReason) {
      throw new AIError('safety', json.promptFeedback.blockReason);
    }
    const cand = json && json.candidates && json.candidates[0];
    if (!cand) throw new AIError('empty');
    const parts = (cand.content && cand.content.parts) || [];
    const text = parts.filter(function (p) { return p && typeof p.text === 'string' && !p.thought; })
      .map(function (p) { return p.text; }).join('');
    if (!text.trim()) {
      if (/SAFETY|PROHIBITED|BLOCKLIST|SPII/.test(cand.finishReason || '')) throw new AIError('safety', cand.finishReason);
      throw new AIError('empty', cand.finishReason || '');
    }
    let data;
    const raw = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { data = JSON.parse(raw); } catch (e) {
      if (cand.finishReason === 'MAX_TOKENS') throw new AIError('bad_response', 'kết quả bị cắt do quá dài');
      throw new AIError('bad_response');
    }
    if (data && !Array.isArray(data)) data = data.variants || data.items || Object.values(data);
    if (!Array.isArray(data)) throw new AIError('bad_response');
    const seen = Object.create(null);
    const out = [];
    data.forEach(function (v) {
      const s = cleanVariant(typeof v === 'string' ? v : (v && (v.text || v.content)) || '');
      if (!s || seen[s]) return;
      seen[s] = true;
      out.push(s);
    });
    if (!out.length) throw new AIError('empty');
    return out;
  }

  /** Tạo N biến thể. o: { apiKey, model, text, count, tone, extra, temperature, fetch, sleep, ... } */
  async function generateVariants(o) {
    const key = requireKey(o.apiKey);
    const model = cleanModelName(o.model);
    const src = String(o.text || '');
    const base = spintaxBase(src);
    if (!base.trim()) throw new AIError('bad_request', 'nội dung bài gốc đang trống');
    const body = buildGenerateRequest({
      text: base, count: o.count, tone: o.tone, extra: o.extra, temperature: o.temperature, hadSpintax: hasSpintax(src)
    });
    const json = await request(BASE + '/models/' + encodeURIComponent(model) + ':generateContent',
      { method: 'POST', headers: headersFor(key), body: JSON.stringify(body) }, o);
    return parseGenerateResponse(json);
  }

  // ------------------------------------------------------------ fact-guard
  const UNIT = '(?:triệu|trieu|tr|củ|tỷ|tỉ|ty|nghìn|ngàn|ngan|k|vnđ|vnd|đồng|đ|usd|\\$|%|m2|m²|ha|million)';
  const NUM = '\\d+(?:[.,]\\d+)*';
  const AMOUNT_RE = new RegExp('(' + NUM + ')\\s*(' + UNIT + ')?\\s*(?:[-–—~]|đến|tới)\\s*(' + NUM + ')\\s*(' + UNIT + ')(?![\\p{L}\\d])' +
    '|(' + NUM + ')\\s*(' + UNIT + ')(?![\\p{L}\\d])', 'giu');
  const PHONE_RE = /(?:\+?84|0)(?:[\s.\-]?\d){8,10}(?!\d)/g;
  const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;
  const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'()]+|\b(?:[a-z0-9\-]+\.)+(?:com|vn|net|org|me|ly|link|io|info|biz|co)(?:\.vn)?\/[^\s<>"'()]*/gi;
  const DATE_RE = /(?<![\d.\/])(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?(?![\d\/])/g;

  function normUnit(u) {
    u = String(u || '').toLowerCase();
    if (/^(triệu|trieu|tr|củ|million)$/.test(u)) return 'tr';
    if (/^(tỷ|tỉ|ty)$/.test(u)) return 'ty';
    if (/^(nghìn|ngàn|ngan|k)$/.test(u)) return 'k';
    if (/^(vnđ|vnd|đồng|đ)$/.test(u)) return 'đ';
    if (u === 'm²') return 'm2';
    return u;
  }
  function normNum(n) { return String(n).replace(/,/g, '.'); }
  function normUrl(u) {
    return String(u).toLowerCase().replace(/[.,;:!?…]+$/, '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
  }
  function phoneCore(p) {
    let d = String(p).replace(/\D/g, '');
    if (d.indexOf('84') === 0 && d.length >= 11) d = d.slice(2);
    if (d.charAt(0) === '0') d = d.slice(1);
    return d;
  }
  function mask(text, re, fn) {
    return text.replace(re, function () {
      const m = arguments[0];
      fn.apply(null, arguments);
      return ' '.repeat(m.length);
    });
  }

  /** Trích các "sự thật" cần giữ: SĐT, email, link, số tiền/đơn vị, ngày. Mỗi mục { raw, norm }. */
  function extractFacts(text) {
    let t = String(text || '');
    const f = { phones: [], emails: [], urls: [], amounts: [], dates: [] };
    const seen = Object.create(null);
    function add(kind, raw, norm) {
      const k = kind + ':' + norm;
      if (!norm || seen[k]) return;
      seen[k] = true;
      f[kind].push({ raw: raw.trim(), norm: norm });
    }
    t = mask(t, EMAIL_RE, function (m) { add('emails', m, m.toLowerCase()); });
    t = mask(t, URL_RE, function (m) { add('urls', m.replace(/[.,;:!?…]+$/, ''), normUrl(m)); });
    t = mask(t, PHONE_RE, function (m) { const c = phoneCore(m); if (c.length >= 8) add('phones', m, '0' + c); });
    t = mask(t, AMOUNT_RE, function (m, a, u1, b, u2, n, u) {
      if (n) add('amounts', m, normNum(n) + normUnit(u));
      else {
        const nu2 = normUnit(u2);
        const nu1 = normUnit(u1);
        if (u1 && nu1 !== nu2) add('amounts', m, normNum(a) + nu1 + '-' + normNum(b) + nu2);
        else add('amounts', m, normNum(a) + '-' + normNum(b) + nu2);
      }
    });
    mask(t, DATE_RE, function (m, d, mo, y) {
      const dd = +d, mm = +mo;
      if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return;
      add('dates', m, dd + '/' + mm + (y ? '/' + (y.length === 2 ? '20' + y : y) : ''));
    });
    return f;
  }

  /** Kiểm tra biến thể còn đủ các sự thật của bài gốc. Trả về { ok, missing: [raw...] }. */
  function verifyFacts(facts, variant) {
    if (!facts || typeof facts === 'string') facts = extractFacts(facts || '');
    const v = extractFacts(variant);
    const has = function (kind) {
      const s = Object.create(null);
      v[kind].forEach(function (x) { s[x.norm] = 1; });
      return s;
    };
    const vText = String(variant || '');
    const vDigits = vText.replace(/\D/g, '');
    const vCompact = vText.toLowerCase().replace(/\s+/g, '');
    const missing = [];
    const sets = { emails: has('emails'), urls: has('urls'), amounts: has('amounts'), dates: has('dates') };
    facts.phones.forEach(function (p) { if (vDigits.indexOf(p.norm.slice(1)) < 0) missing.push(p.raw); });
    facts.emails.forEach(function (e) { if (!sets.emails[e.norm] && vCompact.indexOf(e.norm) < 0) missing.push(e.raw); });
    facts.urls.forEach(function (u) { if (!sets.urls[u.norm] && vCompact.indexOf(u.norm) < 0) missing.push(u.raw); });
    facts.amounts.forEach(function (a) { if (!sets.amounts[a.norm]) missing.push(a.raw); });
    facts.dates.forEach(function (d) {
      if (sets.dates[d.norm]) return;
      // "30/6/2025" ở bài gốc vẫn chấp nhận "30/6" nếu cùng ngày tháng? -> không: phải giữ đủ.
      missing.push(d.raw);
    });
    return { ok: !missing.length, missing: missing };
  }

  // ------------------------------------------------------------ xoay vòng biến thể
  /** Gán biến thể cho n nhóm: trộn thứ tự rồi xoay vòng, mỗi vòng trộn lại (tránh trùng liền kề). */
  function assignVariants(n, variantCount, rng) {
    const out = [];
    if (!variantCount) return out;
    const C = root.FBGPCommon;
    const idx = [];
    for (let i = 0; i < variantCount; i++) idx.push(i);
    let order = [];
    while (out.length < n) {
      if (!order.length) {
        order = C ? C.shuffle(idx, rng) : idx.slice();
        if (out.length && order.length > 1 && order[0] === out[out.length - 1]) order.push(order.shift());
      }
      out.push(order.shift());
    }
    return out;
  }

  // ------------------------------------------------------------ chất lượng: dấu tiếng Việt, trùng lặp
  /** Tỉ lệ chữ cái có dấu (ngoài ASCII) trên tổng số chữ cái. */
  function diacriticRatio(text) {
    const letters = String(text || '').match(/\p{L}/gu) || [];
    if (!letters.length) return 0;
    const non = letters.filter(function (c) { return c.charCodeAt(0) > 127; }).length;
    return non / letters.length;
  }
  /** Biến thể bị mất dấu tiếng Việt? (so với bài gốc) */
  function diacriticsOk(original, variant) {
    const a = diacriticRatio(original);
    if (a < 0.05) return true; // bài gốc gần như không dấu -> không kiểm tra
    return diacriticRatio(variant) >= a * 0.5;
  }
  function words(text) {
    return String(text || '').toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu) || [];
  }
  /** Tập 3-gram từ (word shingles). */
  function shingles(text, n) {
    n = n || 3;
    const w = words(text);
    const set = new Set();
    if (w.length < n) { if (w.length) set.add(w.join(' ')); return set; }
    for (let i = 0; i + n <= w.length; i++) set.add(w.slice(i, i + n).join(' '));
    return set;
  }
  function jaccard(a, b) {
    if (typeof a === 'string') a = shingles(a);
    if (typeof b === 'string') b = shingles(b);
    if (!a.size && !b.size) return 1;
    let inter = 0;
    a.forEach(function (x) { if (b.has(x)) inter++; });
    return inter / (a.size + b.size - inter);
  }
  /** Tìm văn bản gần trùng nhất trong others: { sim, index } (index -1 nếu không có). */
  function nearestDup(text, others) {
    const sa = shingles(text);
    let best = { sim: 0, index: -1 };
    (others || []).forEach(function (o, i) {
      if (!o) return;
      const sim = jaccard(sa, shingles(o));
      if (sim > best.sim) best = { sim: sim, index: i };
    });
    return best;
  }
  function openingOf(text, nWords) {
    return String(text || '').replace(/\s+/g, ' ').trim().split(' ').slice(0, nWords || 12).join(' ');
  }

  // ------------------------------------------------------------ nhật ký bài đã đăng theo nhóm (14 ngày)
  const HISTORY_DAYS = 14;
  const DAY = 86400000;
  /** log: { [groupKey]: [{ t, text }] } -> bỏ mục cũ hơn `days` ngày. Trả về log mới. */
  function prunePostLog(log, now, days) {
    const out = {};
    const limit = (now || Date.now()) - (days || HISTORY_DAYS) * DAY;
    Object.keys(log || {}).forEach(function (k) {
      const arr = (log[k] || []).filter(function (e) { return e && e.t >= limit && e.text; });
      if (arr.length) out[k] = arr.slice(-20);
    });
    return out;
  }
  function recordPost(log, groupKey, text, now) {
    log = log || {};
    const k = String(groupKey).toLowerCase();
    (log[k] = log[k] || []).push({ t: now || Date.now(), text: String(text || '').slice(0, 3000) });
    return log;
  }
  function recentTexts(log, groupKey, now, days) {
    const limit = (now || Date.now()) - (days || HISTORY_DAYS) * DAY;
    return ((log || {})[String(groupKey).toLowerCase()] || []).filter(function (e) { return e.t >= limit; })
      .map(function (e) { return e.text; });
  }

  /** Kiểm tra 1 biến thể: trả về { status: 'ok'|'warn'|'fail', issues: [chuỗi] }.
   *  ctx: { base, facts, others: [text], recent: [text], threshold } */
  function checkVariant(text, ctx) {
    const issues = [];
    let status = 'ok';
    if (!String(text || '').trim()) return { status: 'fail', issues: ['Nội dung trống'], missing: [] };
    const g = verifyFacts(ctx.facts || extractFacts(ctx.base || ''), text);
    if (!g.ok) { status = 'fail'; issues.push('Thiếu: ' + g.missing.join(', ')); }
    if (ctx.base != null && !diacriticsOk(ctx.base, text)) { if (status === 'ok') status = 'warn'; issues.push('Có vẻ mất dấu tiếng Việt'); }
    const th = ctx.threshold || 0.6;
    const d1 = nearestDup(text, ctx.others || []);
    if (d1.sim >= th) { if (status === 'ok') status = 'warn'; issues.push('Gần trùng bài khác trong lượt này (' + Math.round(d1.sim * 100) + '%)'); }
    const d2 = nearestDup(text, ctx.recent || []);
    if (d2.sim >= th) { if (status === 'ok') status = 'warn'; issues.push('Gần trùng bài đã đăng vào nhóm này trong 14 ngày (' + Math.round(d2.sim * 100) + '%)'); }
    return { status: status, issues: issues, missing: g.missing };
  }

  // ------------------------------------------------------------ tạo theo số nhóm (batch)
  function clampChunk(n) { return Math.max(5, Math.min(15, Number(n) || 10)); }
  /** 23 nhóm, chunk 10 -> [10, 10, 3] */
  function chunkPlan(total, chunkSize) {
    const c = clampChunk(chunkSize);
    const out = [];
    for (let left = Math.max(0, total | 0); left > 0; left -= c) out.push(Math.min(c, left));
    return out;
  }
  function estTokens(chars) { return Math.ceil((chars || 0) / 3); } // tiếng Việt ~3 ký tự/token
  function maxOutputTokensFor(baseLen, count) {
    const perItem = estTokens(baseLen * 1.25) + 40;
    // + dư cho model "thinking" (thinking token tính vào giới hạn đầu ra)
    return Math.min(65536, Math.ceil(perItem * count * 1.5) + 4096);
  }
  /** Ước tính trước khi gọi: { calls, inputTokens, outputTokens, totalTokens } */
  function estimateUsage(baseText, n, chunkSize) {
    const plan = chunkPlan(n, chunkSize);
    const len = String(baseText || '').length;
    let input = 0, output = 0;
    plan.forEach(function (c, i) {
      input += 700 + estTokens(len) + c * 15 + (i ? Math.min(30, i * clampChunk(chunkSize)) * 15 : 0);
      output += c * (estTokens(len * 1.1) + 15);
    });
    return { calls: plan.length, plan: plan, inputTokens: input, outputTokens: output, totalTokens: input + output };
  }

  function buildBatchPrompt(o) {
    const tone = TONES[o.tone] || TONES.pro;
    const len = String(o.text || '').length;
    const items = o.items || [];
    const lines = [
      'Bạn là chuyên viên viết bài tuyển dụng/bất động sản đăng vào các nhóm Facebook tại Việt Nam.',
      'Hãy viết lại bài đăng gốc dưới đây thành ' + items.length + ' bài, mỗi bài dành cho một nhóm Facebook trong danh sách. Các bài phải khác nhau rõ rệt.',
      '',
      'YÊU CẦU BẮT BUỘC:',
      '1. Giữ NGUYÊN mọi thông tin/sự thật, chép chính xác từng ký tự: lương, thưởng, hoa hồng, địa chỉ, khu vực, số điện thoại, email, đường link, tên công ty/dự án, số lượng tuyển, hạn nộp hồ sơ, ngày giờ, diện tích, giá.',
      '2. KHÔNG bịa thêm thông tin (không thêm phúc lợi, con số, địa điểm, cam kết không có trong bài gốc). Không bỏ sót thông tin nào.',
      '3. Thay đổi cách diễn đạt, thứ tự ý, câu mở đầu (hook) và emoji ở mức vừa phải.',
      '4. Có thể điều chỉnh NHẸ lời chào/câu mở đầu cho hợp với tên nhóm (khu vực, đối tượng), nhưng TUYỆT ĐỐI không đổi thông tin thật (vd không đổi địa chỉ làm việc theo tên nhóm).',
      '5. Độ dài mỗi bài khoảng ' + Math.round(len * 0.8) + '–' + Math.round(len * 1.2) + ' ký tự (±20% bài gốc).',
      '6. Không spam hashtag (tối đa 3, chỉ khi bài gốc có hashtag). Tiếng Việt có dấu đầy đủ, đúng chính tả.',
      '7. Văn bản thuần: KHÔNG markdown, không **in đậm**, không tiêu đề #, giữ xuống dòng như bài Facebook.',
      '8. Giọng văn: ' + tone.desc + '.'
    ];
    if (o.hadSpintax) lines.push('9. Bài gốc vốn có nhiều cách diễn đạt luân phiên; hãy tự do diễn đạt nhưng giữ nguyên thông tin.');
    if (o.extra && String(o.extra).trim()) lines.push('', 'YÊU CẦU THÊM (không được vi phạm yêu cầu bắt buộc): ' + String(o.extra).trim());
    if (o.avoid && o.avoid.length) {
      lines.push('', 'ĐÃ CÓ các bài mở đầu như sau – KHÔNG lặp lại các câu mở đầu này:');
      o.avoid.slice(-30).forEach(function (a) { lines.push('- ' + a); });
    }
    lines.push('', 'DANH SÁCH BÀI CẦN VIẾT:');
    items.forEach(function (it) {
      lines.push('Bài ' + it.index + (it.group ? ' cho nhóm "' + String(it.group).replace(/"/g, "'").slice(0, 80) + '"' : ''));
    });
    lines.push('', 'Trả về mảng JSON gồm đúng ' + items.length + ' phần tử {"index": số bài, "text": nội dung bài}.',
      '', '===== BÀI GỐC =====', String(o.text || ''), '===== HẾT BÀI GỐC =====');
    return lines.join('\n');
  }

  function buildBatchRequest(o) {
    return {
      contents: [{ role: 'user', parts: [{ text: buildBatchPrompt(o) }] }],
      generationConfig: {
        temperature: o.temperature != null ? o.temperature : 1.0,
        maxOutputTokens: maxOutputTokensFor(String(o.text || '').length, (o.items || []).length),
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { index: { type: 'INTEGER' }, text: { type: 'STRING' } },
            required: ['index', 'text'],
            propertyOrdering: ['index', 'text']
          }
        }
      }
    };
  }

  function usageOf(json) {
    const u = (json && json.usageMetadata) || {};
    return { calls: 1, promptTokens: u.promptTokenCount || 0, outputTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), totalTokens: u.totalTokenCount || 0 };
  }
  function addUsage(a, b) {
    return { calls: a.calls + b.calls, promptTokens: a.promptTokens + b.promptTokens, outputTokens: a.outputTokens + b.outputTokens, totalTokens: a.totalTokens + b.totalTokens };
  }
  function zeroUsage() { return { calls: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0 }; }

  /** Đọc kết quả batch -> { [index]: text } chỉ với index mong đợi; chấp nhận sai thứ tự,
   *  thiếu, trùng, ngoài phạm vi; phần tử chỉ là chuỗi được gán cho index còn thiếu theo thứ tự. */
  function parseBatchResponse(json, expected) {
    const arr = parseGenerateResponseRaw(json);
    const want = (expected || []).slice();
    const out = {};
    const loose = [];
    arr.forEach(function (it) {
      if (typeof it === 'string') { loose.push(it); return; }
      if (!it || typeof it !== 'object') return;
      const idx = Number(it.index);
      const text = cleanVariant(it.text || it.content || '');
      if (!text) return;
      if (want.indexOf(idx) >= 0 && out[idx] == null) out[idx] = text;
      else loose.push(text);
    });
    loose.forEach(function (t) {
      t = cleanVariant(t);
      if (!t) return;
      const free = want.find(function (i) { return out[i] == null; });
      if (free != null) out[free] = t;
    });
    return out;
  }

  function parseGenerateResponseRaw(json) {
    if (json && json.promptFeedback && json.promptFeedback.blockReason) throw new AIError('safety', json.promptFeedback.blockReason);
    const cand = json && json.candidates && json.candidates[0];
    if (!cand) throw new AIError('empty');
    const text = ((cand.content && cand.content.parts) || []).filter(function (p) { return p && typeof p.text === 'string' && !p.thought; })
      .map(function (p) { return p.text; }).join('');
    if (!text.trim()) {
      if (/SAFETY|PROHIBITED|BLOCKLIST|SPII/.test(cand.finishReason || '')) throw new AIError('safety', cand.finishReason);
      throw new AIError('empty', cand.finishReason || '');
    }
    let data;
    try { data = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')); } catch (e) {
      if (cand.finishReason === 'MAX_TOKENS') throw new AIError('bad_response', 'kết quả bị cắt do quá dài – giảm số bài mỗi lần gọi');
      throw new AIError('bad_response');
    }
    if (data && !Array.isArray(data)) data = data.variants || data.items || data.posts || [];
    if (!Array.isArray(data)) throw new AIError('bad_response');
    return data;
  }

  /** 1 lần gọi batch. items: [{index, group}] -> { texts: {index: text}, usage } */
  async function generateBatch(o) {
    const key = requireKey(o.apiKey);
    const model = cleanModelName(o.model);
    const body = buildBatchRequest(o);
    const json = await request(BASE + '/models/' + encodeURIComponent(model) + ':generateContent',
      { method: 'POST', headers: headersFor(key), body: JSON.stringify(body) }, o);
    return { texts: parseBatchResponse(json, o.items.map(function (i) { return i.index; })), usage: usageOf(json) };
  }

  /** Tạo đúng 1 bài cho mỗi nhóm, ít lần gọi nhất.
   *  o: { apiKey, model, text, groups: [{ key, name }], chunkSize, tone, extra, postLog, threshold,
   *       pretaken: [text] (bài đã có cho các nhóm khác trong lượt), now, fetch, sleep, onProgress }
   *  -> { rows: { [key]: { text, status, issues, source } }, usage, error } (không ném lỗi API: trả về error) */
  async function generateForGroups(o) {
    const src = String(o.text || '');
    const base = spintaxBase(src);
    const facts = extractFacts(base);
    const groups = o.groups || [];
    const items = groups.map(function (g, i) { return { index: i + 1, group: g.name || '', key: g.key }; });
    const got = {};
    let usage = zeroUsage();
    let error = null;
    const avoid = [];
    const common = {
      apiKey: o.apiKey, model: o.model, text: base, tone: o.tone, extra: o.extra, hadSpintax: hasSpintax(src),
      fetch: o.fetch, sleep: o.sleep, onRetry: o.onRetry, maxRetryWaitMs: o.maxRetryWaitMs, timeoutMs: o.timeoutMs, temperature: o.temperature
    };
    (o.pretaken || []).forEach(function (t) { avoid.push(openingOf(t)); });
    const progress = function (msg) { if (o.onProgress) o.onProgress(msg, usage); };

    async function runChunk(chunkItems, label) {
      progress(label);
      const r = await generateBatch(Object.assign({}, common, { items: chunkItems, avoid: avoid.slice(-30) }));
      usage = addUsage(usage, r.usage);
      Object.keys(r.texts).forEach(function (k) { got[k] = r.texts[k]; avoid.push(openingOf(r.texts[k])); });
    }

    try {
      const plan = chunkPlan(items.length, o.chunkSize);
      let pos = 0;
      for (let ci = 0; ci < plan.length; ci++) {
        const chunk = items.slice(pos, pos + plan[ci]);
        pos += plan[ci];
        await runChunk(chunk, 'Đang tạo phần ' + (ci + 1) + '/' + plan.length + ' (' + chunk.length + ' bài)…');
        const missing = chunk.filter(function (it) { return got[it.index] == null; });
        if (missing.length) await runChunk(missing, 'Gemini trả thiếu ' + missing.length + ' bài – đang tạo bổ sung…');
      }
      // kiểm tra chất lượng, tạo lại các bài lỗi đúng 1 lần (1 lời gọi/chunk)
      const evalAll = function () {
        const res = {};
        const accepted = (o.pretaken || []).slice();
        items.forEach(function (it) {
          const t = got[it.index];
          if (t == null) { res[it.index] = { status: 'fail', issues: ['Gemini không trả bài này'] }; return; }
          res[it.index] = checkVariant(t, {
            base: base, facts: facts, others: accepted, threshold: o.threshold,
            recent: recentTexts(o.postLog, it.key, o.now)
          });
          accepted.push(t);
        });
        return res;
      };
      let checks = evalAll();
      const bad = items.filter(function (it) { return checks[it.index].status !== 'ok'; });
      if (bad.length) {
        bad.forEach(function (it) { delete got[it.index]; });
        const rplan = chunkPlan(bad.length, o.chunkSize);
        let p2 = 0;
        for (const c of rplan) {
          await runChunk(bad.slice(p2, p2 + c), 'Đang tạo lại ' + bad.length + ' bài chưa đạt kiểm tra…');
          p2 += c;
        }
        checks = evalAll();
      }
    } catch (e) {
      error = e;
    }
    const finalChecks = {};
    const accepted = (o.pretaken || []).slice();
    const rows = {};
    items.forEach(function (it) {
      const t = got[it.index];
      if (t == null) {
        rows[it.key] = { text: '', status: 'fail', issues: [error ? 'AI lỗi: ' + error.message : 'Gemini không trả bài này'], source: 'ai' };
        return;
      }
      const c = checkVariant(t, { base: base, facts: facts, others: accepted, recent: recentTexts(o.postLog, it.key, o.now), threshold: o.threshold });
      accepted.push(t);
      finalChecks[it.index] = c;
      rows[it.key] = { text: t, status: c.status, issues: c.issues, source: 'ai' };
    });
    return { rows: rows, usage: usage, error: error };
  }

  /** Lấy bài từ kho biến thể trước: mỗi biến thể dùng tối đa 1 lần/lượt, bỏ qua nếu gần trùng
   *  bài đã đăng vào nhóm đó trong 14 ngày. -> { rows: {key: {text, source:'pool'}}, missing: [group] } */
  function fillFromPool(o) {
    const pool = (o.pool || []).filter(function (v) { return v && String(v).trim(); });
    const used = new Set();
    const rows = {};
    const missing = [];
    const th = o.threshold || 0.6;
    const order = o.rng && root.FBGPCommon ? root.FBGPCommon.shuffle(pool.map(function (_v, i) { return i; }), o.rng) : pool.map(function (_v, i) { return i; });
    (o.groups || []).forEach(function (g) {
      const recent = recentTexts(o.postLog, g.key, o.now);
      const pick = order.find(function (i) {
        if (used.has(i)) return false;
        const t = spintaxBase(pool[i]);
        return !recent.length || nearestDup(t, recent).sim < th;
      });
      if (pick == null) { missing.push(g); return; }
      used.add(pick);
      rows[g.key] = { text: pool[pick], source: 'pool', poolIndex: pick };
    });
    return { rows: rows, missing: missing };
  }

  const api = {
    BASE: BASE,
    DEFAULT_MODEL: DEFAULT_MODEL,
    KEY_STORAGE: KEY_STORAGE,
    SETTINGS_STORAGE: SETTINGS_STORAGE,
    TONES: TONES,
    MESSAGES: MESSAGES,
    AIError: AIError,
    parseRetryAfter: parseRetryAfter,
    errorFromResponse: errorFromResponse,
    request: request,
    parseModelVersion: parseModelVersion,
    parseModelsResponse: parseModelsResponse,
    pickBestModel: pickBestModel,
    listModels: listModels,
    testConnection: testConnection,
    spintaxBase: spintaxBase,
    hasSpintax: hasSpintax,
    buildVariantPrompt: buildVariantPrompt,
    buildGenerateRequest: buildGenerateRequest,
    cleanVariant: cleanVariant,
    parseGenerateResponse: parseGenerateResponse,
    generateVariants: generateVariants,
    extractFacts: extractFacts,
    verifyFacts: verifyFacts,
    assignVariants: assignVariants,
    diacriticRatio: diacriticRatio,
    diacriticsOk: diacriticsOk,
    shingles: shingles,
    jaccard: jaccard,
    nearestDup: nearestDup,
    openingOf: openingOf,
    HISTORY_DAYS: HISTORY_DAYS,
    prunePostLog: prunePostLog,
    recordPost: recordPost,
    recentTexts: recentTexts,
    checkVariant: checkVariant,
    chunkPlan: chunkPlan,
    maxOutputTokensFor: maxOutputTokensFor,
    estimateUsage: estimateUsage,
    buildBatchPrompt: buildBatchPrompt,
    buildBatchRequest: buildBatchRequest,
    parseBatchResponse: parseBatchResponse,
    generateBatch: generateBatch,
    generateForGroups: generateForGroups,
    fillFromPool: fillFromPool
  };

  root.FBGPAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
