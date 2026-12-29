/* AI biến thể qua OmniRoute (cổng AI tương thích OpenAI người dùng tự chạy: POST {địa chỉ}/chat/completions, GET {địa chỉ}/models).
 * Dùng được trong service worker (importScripts), trang dashboard và Node (test).
 * KHÔNG dùng trong content script trên facebook.com. */
(function (root) {
  'use strict';

  if (!root.FBGPCommon && typeof module !== 'undefined' && typeof require === 'function') {
    try { require('./common.js'); } catch (e) { /* bỏ qua */ }
  }

  // OmniRoute: cổng AI tương thích OpenAI do người dùng tự chạy (máy này hoặc tên miền riêng)
  const DEFAULT_BASE = 'http://localhost:20128/v1';
  const BASE = DEFAULT_BASE;
  const DEFAULT_MODEL = 'chung';  // combo tạo sẵn trong OmniRoute: tự chuyển model khi lỗi hoặc quá 30 giây ('auto' từng chọn phải model bị treo)
  const KEY_STORAGE = 'aiRouteKey';     // API key OmniRoute (tuỳ chọn) – chỉ trong chrome.storage.local, không sao lưu
  const LEGACY_KEY_STORAGE = 'aiApiKey'; // key Gemini cũ – xoá khi chuyển sang OmniRoute
  const SETTINGS_STORAGE = 'aiSettings'; // { baseUrl, model, timeoutSec, models }
  const DEFAULT_TIMEOUT_SEC = 90;

  const TONES = {
    pro: { label: 'Chuyên nghiệp', desc: 'chuyên nghiệp, rõ ràng, đáng tin cậy' },
    friendly: { label: 'Thân thiện', desc: 'thân thiện, gần gũi, như đang trò chuyện với ứng viên' },
    short: { label: 'Ngắn gọn', desc: 'ngắn gọn, súc tích, đi thẳng vào thông tin chính (vẫn giữ đủ mọi thông tin)' },
    urgent: { label: 'Gấp - tuyển gấp', desc: 'khẩn trương, nhấn mạnh đang TUYỂN GẤP, kêu gọi ứng tuyển ngay' }
  };

  // ------------------------------------------------------------ lỗi
  const MESSAGES = {
    no_key: 'Chưa cấu hình địa chỉ OmniRoute ở mục Cài đặt AI.',
    no_config: 'Chưa cấu hình địa chỉ OmniRoute ở mục Cài đặt AI.',
    no_model: 'Chưa có model – để trống ô model ở Cài đặt AI để dùng combo mặc định “chung”.',
    bad_url: 'Địa chỉ OmniRoute không hợp lệ (ví dụ đúng: http://localhost:20128/v1).',
    invalid_key: 'OmniRoute từ chối yêu cầu: sai hoặc thiếu API key.',
    not_found: 'Sai đường dẫn OmniRoute (HTTP 404) – địa chỉ phải kết thúc bằng /v1, ví dụ http://localhost:20128/v1.',
    quota: 'OmniRoute / nhà cung cấp báo gửi quá nhiều yêu cầu (HTTP 429). Đợi một lúc rồi thử lại.',
    model_not_found: 'OmniRoute không có model/combo này. Tạo combo tên “chung” trong OmniRoute, hoặc vào Cài đặt AI → Nâng cao để nhập model khác (vd auto).',
    safety: 'Model từ chối tạo nội dung (bộ lọc an toàn). Hãy chỉnh lại nội dung/yêu cầu thêm.',
    empty: 'Model trả về kết quả rỗng. Thử lại.',
    bad_response: 'Không đọc được kết quả JSON từ model.',
    network: 'Không kết nối được OmniRoute – OmniRoute chưa chạy hoặc sai địa chỉ.',
    timeout: 'OmniRoute phản hồi quá lâu (hết thời gian chờ). Tăng thời gian chờ ở Cài đặt AI → Nâng cao.',
    server: 'OmniRoute hoặc nhà cung cấp phía sau đang lỗi/quá tải. Thử lại sau ít phút.',
    bad_request: 'OmniRoute báo yêu cầu không hợp lệ.',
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

  // ------------------------------------------------------------ địa chỉ
  /** "localhost:20128" / "http://localhost:20128/" / "https://ai.example.com/v1/chat/completions" -> ".../v1" (không "/" cuối). */
  function normalizeBaseUrl(u) {
    let s = String(u == null ? '' : u).trim();
    if (!s) return DEFAULT_BASE;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = (/^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.)/i.test(s) ? 'http://' : 'https://') + s;
    let url;
    try { url = new URL(s); } catch (e) { throw new AIError('bad_url', s.slice(0, 80)); }
    if (!/^https?:$/.test(url.protocol)) throw new AIError('bad_url', s.slice(0, 80));
    let path = url.pathname.replace(/\/+$/, '').replace(/\/(chat\/completions|completions|models)$/i, '').replace(/\/+$/, '');
    if (!/\/v\d+$/i.test(path)) path += '/v1';
    return url.protocol + '//' + url.host + path;
  }
  /** Mẫu quyền host cho chrome.permissions.request: "http://localhost/*" (mẫu không chứa cổng). */
  function originPattern(base) {
    const url = new URL(normalizeBaseUrl(base));
    return url.protocol + '//' + url.hostname + '/*';
  }
  function cfgOf(o) {
    o = o || {};
    return { baseUrl: normalizeBaseUrl(o.baseUrl), apiKey: String(o.apiKey || '').trim(), model: String(o.model || '').trim() || DEFAULT_MODEL,
      timeoutMs: o.timeoutMs || (o.timeoutSec ? o.timeoutSec * 1000 : DEFAULT_TIMEOUT_SEC * 1000) };
  }
  function configured(o) { return !!o; }   // model trống = auto
  function headersFor(apiKey, json) {
    const h = { Accept: 'application/json' };
    if (json) h['Content-Type'] = 'application/json';
    if (apiKey) h.Authorization = 'Bearer ' + apiKey;
    return h;
  }

  /** Đọc số giây phải chờ từ header Retry-After (giây hoặc ngày giờ HTTP) hoặc body lỗi. */
  function parseRetryAfter(headers, body) {
    let v = null;
    try { v = headers && typeof headers.get === 'function' ? headers.get('retry-after') : null; } catch (e) { v = null; }
    if (v != null && v !== '') {
      if (isFinite(Number(v))) return Number(v);
      const t = Date.parse(v); if (!isNaN(t)) return Math.max(0, Math.round((t - Date.now()) / 1000));
    }
    const msg = String(body && body.error && (body.error.message || body.error) || '');
    const m = /(?:retry|try again)\D{0,20}(\d+(?:\.\d+)?)\s*(s|sec|seconds|giây)/i.exec(msg);
    return m ? Number(m[1]) : null;
  }
  function errMessage(body) {
    if (!body) return '';
    const e = body.error != null ? body.error : body;
    if (typeof e === 'string') return e;
    return String(e.message || e.detail || body.message || body.detail || '');
  }
  function errorFromResponse(status, body, headers) {
    const msg = errMessage(body);
    const short = msg ? ': ' + msg.slice(0, 160) : '';
    if (status === 401 || status === 403) return new AIError('invalid_key', 'HTTP ' + status + short);
    if (status === 404) return /model/i.test(msg) && !/response_format|json_schema/i.test(msg) ? new AIError('model_not_found', msg.slice(0, 160)) : new AIError('not_found', msg.slice(0, 120));
    if (status === 429) {
      const ra = parseRetryAfter(headers, body);
      return new AIError('quota', ra != null ? 'thử lại sau ~' + Math.ceil(ra) + ' giây' : '', { retryAfter: ra });
    }
    if (status >= 500) return new AIError('server', 'HTTP ' + status + short);
    if (!/response_format|json_schema|json_object|schema/i.test(msg) && /model/i.test(msg) && /(not found|does not exist|unknown model|invalid model|không tồn tại)/i.test(msg)) return new AIError('model_not_found', msg.slice(0, 160));
    return new AIError('bad_request', 'HTTP ' + status + short, { status: status, detail: msg });
  }

  async function readBody(resp) {
    if (typeof resp.text === 'function') {
      let t = '';
      try { t = await resp.text(); } catch (e) { return { raw: '', json: null }; }
      try { return { raw: t, json: t ? JSON.parse(t) : null }; } catch (e) { return { raw: t, json: null }; }
    }
    try { return { raw: null, json: await resp.json() }; } catch (e) { return { raw: null, json: null }; }
  }

  /** fetch có thời gian chờ + 1 lần thử lại khi 429/503 (tôn trọng Retry-After). */
  async function request(url, init, opts) {
    opts = opts || {};
    const doFetch = opts.fetch || function (u, i) { return root.fetch(u, i); };
    const sleep = opts.sleep || sleepDefault;
    const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_SEC * 1000;
    const maxWaitMs = opts.maxRetryWaitMs != null ? opts.maxRetryWaitMs : 60000;
    for (let attempt = 0; ; attempt++) {
      let resp;
      let timer = null;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      try {
        const p = doFetch(url, Object.assign({}, init, ctrl ? { signal: ctrl.signal } : {}));
        const to = new Promise(function (_r, rej) {
          timer = setTimeout(function () { rej(new AIError('timeout')); if (ctrl) ctrl.abort(); }, timeoutMs);
        });
        resp = await Promise.race([p, to]);
      } catch (e) {
        if (e instanceof AIError) throw e;
        let host = url; try { host = new URL(url).host; } catch (x) { /* */ }
        throw new AIError('network', host + (e && e.message ? ' – ' + String(e.message).slice(0, 80) : ''));
      } finally {
        if (timer) clearTimeout(timer);
      }
      const b = await readBody(resp);
      if (resp.ok) {
        if (b.json == null) throw new AIError('bad_response', b.raw && /<html/i.test(b.raw) ? 'nhận được trang HTML – kiểm tra địa chỉ có /v1' : 'phản hồi không phải JSON');
        return b.json;
      }
      const error = errorFromResponse(resp.status, b.json || (b.raw ? { error: b.raw.slice(0, 200) } : null), resp.headers);
      const retryable = resp.status === 429 || resp.status === 503;
      if (retryable && attempt === 0) {
        const ra = parseRetryAfter(resp.headers, b.json);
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
  function cleanModelName(m) { return String(m || '').trim() || DEFAULT_MODEL; }
  function requireModel(c) { return cleanModelName(c.model); }

  /** Cài đặt cũ (Gemini) -> OmniRoute: bỏ model gemini-*, thêm địa chỉ mặc định. -> { settings, changed } (key Gemini cũ do nơi gọi xoá). */
  function migrateSettings(st, hadLegacyKey) {
    const o = Object.assign({}, st || {});
    let changed = !!hadLegacyKey;
    if (!o.baseUrl) { o.baseUrl = DEFAULT_BASE; changed = true; }
    else { try { const n = normalizeBaseUrl(o.baseUrl); if (n !== o.baseUrl) { o.baseUrl = n; changed = true; } } catch (e) { o.baseUrl = DEFAULT_BASE; changed = true; } }
    if (o.provider !== 'omniroute') { if (/^(models\/)?gemini-/i.test(String(o.model || ''))) o.model = ''; o.provider = 'omniroute'; changed = true; }
    if (!(o.timeoutSec >= 10 && o.timeoutSec <= 600)) { o.timeoutSec = DEFAULT_TIMEOUT_SEC; changed = true; }
    if (typeof o.model !== 'string') { o.model = ''; changed = true; }
    return { settings: o, changed: changed };
  }

  // ------------------------------------------------------------ model
  /** GET /models (định dạng OpenAI: { data: [{ id, owned_by }] }) -> [{ name, displayName, ownedBy }] */
  function parseModelsResponse(json) {
    const list = Array.isArray(json) ? json : (json && (json.data || json.models)) || [];
    const seen = {};
    return list.map(function (m) {
      const id = typeof m === 'string' ? m : m && (m.id || m.name);
      if (!id || seen[id]) return null;
      seen[id] = 1;
      return { name: String(id), displayName: (m && m.display_name) || (m && m.displayName) || String(id), ownedBy: (m && (m.owned_by || m.provider)) || '' };
    }).filter(Boolean).filter(function (m) { return !/(embed|tts|whisper|transcribe|dall-e|image|moderation|rerank)/i.test(m.name); })
      .sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  }
  /** Model đề xuất: model đã chọn (nếu còn), rồi model nhanh/rẻ (flash, mini, haiku, lite), rồi model đầu tiên. */
  function pickBestModel(models, prefer) {
    const names = (models || []).map(function (m) { return typeof m === 'string' ? m : m.name; });
    if (!names.length) return null;
    if (prefer && names.indexOf(prefer) >= 0) return prefer;
    const fast = names.filter(function (n) { return /(flash|mini|haiku|lite|fast)/i.test(n) && !/(image|audio|preview)/i.test(n); });
    return fast[0] || names[0];
  }
  async function listModels(o, opts) {
    const c = cfgOf(o);
    const json = await request(c.baseUrl + '/models', { method: 'GET', headers: headersFor(c.apiKey) }, Object.assign({ timeoutMs: Math.min(c.timeoutMs, 30000) }, opts || {}));
    return parseModelsResponse(json);
  }

  // ------------------------------------------------------------ chat/completions
  // cách xin JSON: json_schema (strict) -> json_object -> văn bản thường + tự tách JSON. Ghi nhớ cách dùng được theo địa chỉ + model.
  const FORMATS = ['json_schema', 'json_object', 'text'];
  const fmtCache = {};
  function responseFormat(mode, name, schema) {
    if (mode === 'json_schema') return { type: 'json_schema', json_schema: { name: name, schema: schema, strict: true } };
    if (mode === 'json_object') return { type: 'json_object' };
    return null;
  }
  /** Lỗi 400/422 vì không hỗ trợ response_format -> thử cách kế tiếp. */
  function formatRejected(e) {
    if (!e || e.code !== 'bad_request') return false;
    return e.status === 400 || e.status === 422 || /response_format|json_schema|json_object|structured|schema/i.test(e.detail || e.message);
  }
  function contentOf(json) {
    const ch = json && Array.isArray(json.choices) ? json.choices[0] : null;
    if (!ch) {
      if (json && json.error) throw new AIError('server', errMessage(json).slice(0, 160));
      throw new AIError('empty');
    }
    const msg = ch.message || {};
    let text = msg.content;
    if (Array.isArray(text)) text = text.map(function (p) { return typeof p === 'string' ? p : (p && (p.text || '')); }).join('');
    text = String(text == null ? (ch.text || '') : text);
    if (!text.trim()) {
      if (msg.refusal || ch.finish_reason === 'content_filter') throw new AIError('safety', String(msg.refusal || ch.finish_reason).slice(0, 120));
      throw new AIError('empty', ch.finish_reason || '');
    }
    return { text: text, finish: ch.finish_reason || '' };
  }
  /** Tách JSON trong văn bản bất kỳ: bỏ ```json```, <think>…</think>, lời dẫn; lấy khối [ … ] hoặc { … } cân bằng đầu tiên đọc được. */
  function extractJson(text) {
    let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
    if (fence) { try { return JSON.parse(fence[1].trim()); } catch (e) { t = fence[1].trim(); } }
    try { return JSON.parse(t); } catch (e) { /* tìm khối */ }
    for (let i = 0; i < t.length; i++) {
      const open = t[i];
      if (open !== '[' && open !== '{') continue;
      const close = open === '[' ? ']' : '}';
      let depth = 0; let inStr = false; let esc = false;
      for (let j = i; j < t.length; j++) {
        const ch = t[j];
        if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true;
        else if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') { depth--; if (depth === 0) { if (ch === close) { try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { /* thử khối sau */ } } break; } }
      }
    }
    return undefined;
  }
  function usageOf(json) {
    const u = (json && json.usage) || {};
    const p = u.prompt_tokens || u.input_tokens || 0; const c = u.completion_tokens || u.output_tokens || 0;
    return { calls: 1, promptTokens: p, outputTokens: c, totalTokens: u.total_tokens || p + c };
  }
  const SYSTEM = 'Bạn là chuyên viên viết bài tuyển dụng/bất động sản đăng vào các nhóm Facebook tại Việt Nam. Luôn trả lời bằng JSON hợp lệ đúng định dạng được yêu cầu, không thêm lời dẫn.';
  /** 1 lời gọi chat/completions xin JSON. o: cấu hình + fetch/sleep/onRetry. -> { data, usage, format } */
  async function chatJson(o, prompt, name, schema, maxTokens) {
    const c = cfgOf(o);
    const model = requireModel(c);
    const key = c.baseUrl + '|' + model;
    const start = Math.max(0, FORMATS.indexOf(o.jsonMode || fmtCache[key] || 'json_schema'));
    let lastErr = null;
    for (let k = start; k < FORMATS.length; k++) {
      const mode = FORMATS[k];
      const body = { model: model, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
        temperature: o.temperature != null ? o.temperature : 1.0, stream: false };
      if (maxTokens) body.max_tokens = maxTokens;
      const rf = responseFormat(mode, name, schema);
      if (rf) body.response_format = rf;
      let json;
      try {
        json = await request(c.baseUrl + '/chat/completions', { method: 'POST', headers: headersFor(c.apiKey, true), body: JSON.stringify(body) },
          Object.assign({}, o, { timeoutMs: c.timeoutMs }));
      } catch (e) {
        if (k < FORMATS.length - 1 && formatRejected(e)) { lastErr = e; continue; }
        throw e;
      }
      const ct = contentOf(json);
      const data = extractJson(ct.text);
      if (data === undefined) {
        if (ct.finish === 'length') throw new AIError('bad_response', 'kết quả bị cắt do quá dài – giảm số bài mỗi lần gọi');
        // model bỏ qua yêu cầu JSON ở cách này -> thử cách kế tiếp (nếu còn)
        if (k < FORMATS.length - 1 && mode !== 'json_schema') { lastErr = new AIError('bad_response'); continue; }
        throw new AIError('bad_response');
      }
      fmtCache[key] = mode;
      return { data: data, usage: usageOf(json), format: mode };
    }
    throw lastErr || new AIError('bad_response');
  }

  /** Kiểm tra kết nối: GET /models rồi 1 lời gọi chat rất nhỏ. -> { models, model, inList, reply } */
  async function testConnection(o, opts) {
    const c = cfgOf(o);
    const models = await listModels(c, opts);
    const model = requireModel(c);
    const json = await request(c.baseUrl + '/chat/completions', { method: 'POST', headers: headersFor(c.apiKey, true),
      body: JSON.stringify({ model: model, messages: [{ role: 'user', content: 'Trả lời đúng một từ: OK' }], max_tokens: 8, temperature: 0, stream: false }) },
    Object.assign({ timeoutMs: c.timeoutMs }, opts || {}));
    const ct = contentOf(json);
    return { models: models.length, model: model, inList: !models.length || models.some(function (m) { return m.name === model; }), reply: ct.text.trim().slice(0, 40), name: model, displayName: model };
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
    lines.push('', 'Trả về JSON dạng {"variants": ["nội dung bài 1", "nội dung bài 2", ...]} gồm đúng ' + n + ' chuỗi.', '', '===== BÀI GỐC =====', String(o.text || ''), '===== HẾT BÀI GỐC =====');
    return lines.join('\n');
  }

  const VARIANTS_SCHEMA = { type: 'object', properties: { variants: { type: 'array', items: { type: 'string' } } }, required: ['variants'], additionalProperties: false };
  /** Thân yêu cầu chat/completions (cách json_schema) – để xem/kiểm tra. */
  function buildGenerateRequest(o) {
    return { model: cleanModelName(o.model), messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: buildVariantPrompt(o) }],
      temperature: o.temperature != null ? o.temperature : 1.0, response_format: responseFormat('json_schema', 'variants', VARIANTS_SCHEMA) };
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

  /** Dữ liệu JSON (mảng chuỗi hoặc { variants: [...] }) -> danh sách biến thể sạch, không trùng. */
  function parseVariants(data) {
    if (data && !Array.isArray(data)) data = data.variants || data.items || data.posts || Object.values(data);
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
  /** Phản hồi chat/completions -> biến thể (dùng cho test / gọi trực tiếp). */
  function parseGenerateResponse(json) { const ct = contentOf(json); const d = extractJson(ct.text); if (d === undefined) throw new AIError('bad_response'); return parseVariants(d); }

  /** Tạo N biến thể. o: { baseUrl, apiKey, model, timeoutMs, text, count, tone, extra, temperature, fetch, sleep, ... } */
  async function generateVariants(o) {
    requireModel(cfgOf(o));
    const src = String(o.text || '');
    const base = spintaxBase(src);
    if (!base.trim()) throw new AIError('bad_request', 'nội dung bài gốc đang trống');
    const prompt = buildVariantPrompt({ text: base, count: o.count, tone: o.tone, extra: o.extra, hadSpintax: hasSpintax(src) });
    const r = await chatJson(o, prompt, 'variants', VARIANTS_SCHEMA, maxOutputTokensFor(base.length, Math.max(1, Math.min(10, Number(o.count) || 5))));
    return parseVariants(r.data).map(function (v) { return restoreLines(v, base); });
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
  // ------------------------------------------------------------ giữ xuống dòng
  // Model yếu (hoặc biến thể cũ trong kho) hay trả bài dồn thành MỘT đoạn, các câu nối bằng dấu cách
  // ("Tại Ngọc Châu tp HD. Đầy đủ công năng… Chủ gửi bán nhà…"). Bài gốc có xuống dòng mà biến thể không có dòng nào
  // -> dựng lại: (1) dòng nào của bài gốc có nguyên văn trong biến thể thì tách đúng chỗ đó; (2) phần còn lại tách theo
  // câu (. ! ? …). Chỉ thay dấu cách bằng xuống dòng – không đổi chữ nào (kiểm tra thông tin / “Gần trùng” giữ nguyên).
  const ABBR_BEFORE_DOT = /(?:^|[\s(])(?:tp|q|p|đ|tx|tt|ths|ts|bs|mr|ms|st|vd|v\.v|no)$/i;
  function restoreLines(text, base) {
    const s = String(text == null ? '' : text);
    if (!s.trim() || s.indexOf('\n') >= 0) return s;
    const b = String(base == null ? '' : base).replace(/\r\n?/g, '\n');
    const lines = b.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines.length < 2) return s;
    const blankGaps = (b.trim().match(/\n[ \t]*\n\s*/g) || []).length;
    const sep = blankGaps * 2 >= lines.length - 1 ? '\n\n' : '\n';
    const isWs = function (i) { return i < 0 || i >= s.length || /\s/.test(s[i]); };
    const covered = [];
    const inside = function (p) { return covered.some(function (c) { return p > c[0] && p < c[1]; }); };
    const cuts = new Set();
    // (1) dòng nguyên văn của bài gốc (dài trước để dòng ngắn không khớp vào giữa dòng dài)
    lines.slice().sort(function (x, y) { return y.length - x.length; }).forEach(function (l) {
      if (l.length < 4) return;
      for (let i = s.indexOf(l); i >= 0; i = s.indexOf(l, i + 1)) {
        const e = i + l.length;
        if (!isWs(i - 1) || !isWs(e) || covered.some(function (c) { return i < c[1] && e > c[0]; })) continue;
        covered.push([i, e]); cuts.add(i); cuts.add(e);
        break;
      }
    });
    // (2) hết câu ở phần chưa khớp: dấu câu + khoảng trắng + chữ/emoji kế tiếp
    const re = /[.!?…]+(?=[ \t]+\S)/g;
    let m;
    while ((m = re.exec(s))) {
      const end = m.index + m[0].length;
      if (inside(end)) continue;
      if (m[0] === '.' && m.index > 0 && !/\s/.test(s[m.index - 1]) && ABBR_BEFORE_DOT.test(s.slice(Math.max(0, m.index - 6), m.index))) continue;
      cuts.add(end);
    }
    const pos = Array.from(cuts).filter(function (p) { return p > 0 && p < s.length; }).sort(function (x, y) { return x - y; });
    const parts = [];
    let from = 0;
    pos.concat([s.length]).forEach(function (p) { const t = s.slice(from, p).trim(); if (t) parts.push(t); from = p; });
    return parts.length < 2 ? s : parts.join(sep);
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
    lines.push('', 'Trả về JSON dạng {"items": [{"index": số bài, "text": nội dung bài}, ...]} gồm đúng ' + items.length + ' phần tử.',
      '', '===== BÀI GỐC =====', String(o.text || ''), '===== HẾT BÀI GỐC =====');
    return lines.join('\n');
  }

  const BATCH_SCHEMA = { type: 'object', additionalProperties: false, required: ['items'],
    properties: { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['index', 'text'],
      properties: { index: { type: 'integer' }, text: { type: 'string' } } } } } };
  /** Thân yêu cầu chat/completions cho 1 lô (cách json_schema). */
  function buildBatchRequest(o) {
    return { model: cleanModelName(o.model), messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: buildBatchPrompt(o) }],
      temperature: o.temperature != null ? o.temperature : 1.0, max_tokens: maxOutputTokensFor(String(o.text || '').length, (o.items || []).length),
      response_format: responseFormat('json_schema', 'posts', BATCH_SCHEMA) };
  }

  function addUsage(a, b) {
    return { calls: a.calls + b.calls, promptTokens: a.promptTokens + b.promptTokens, outputTokens: a.outputTokens + b.outputTokens, totalTokens: a.totalTokens + b.totalTokens };
  }
  function zeroUsage() { return { calls: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0 }; }

  /** Đọc kết quả batch -> { [index]: text } chỉ với index mong đợi; chấp nhận sai thứ tự,
   *  thiếu, trùng, ngoài phạm vi; phần tử chỉ là chuỗi được gán cho index còn thiếu theo thứ tự. */
  function parseBatchResponse(json, expected) {
    const arr = batchArray(json && json.choices ? extractJson(contentOf(json).text) : json);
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

  /** JSON của 1 lô ({ items: [...] } hoặc mảng) -> mảng phần tử. */
  function batchArray(data) {
    if (data === undefined) throw new AIError('bad_response');
    if (data && !Array.isArray(data)) data = data.items || data.variants || data.posts || [];
    if (!Array.isArray(data)) throw new AIError('bad_response');
    return data;
  }

  /** 1 lần gọi batch. items: [{index, group}] -> { texts: {index: text}, usage } */
  async function generateBatch(o) {
    const r = await chatJson(o, buildBatchPrompt(o), 'posts', BATCH_SCHEMA, maxOutputTokensFor(String(o.text || '').length, (o.items || []).length));
    return { texts: parseBatchResponse(batchArray(r.data), o.items.map(function (i) { return i.index; })), usage: r.usage };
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
      baseUrl: o.baseUrl, apiKey: o.apiKey, model: o.model, timeoutSec: o.timeoutSec, jsonMode: o.jsonMode, text: base, tone: o.tone, extra: o.extra, hadSpintax: hasSpintax(src),
      fetch: o.fetch, sleep: o.sleep, onRetry: o.onRetry, maxRetryWaitMs: o.maxRetryWaitMs, timeoutMs: o.timeoutMs, temperature: o.temperature
    };
    (o.pretaken || []).forEach(function (t) { avoid.push(openingOf(t)); });
    // onProgress(msg, usage, { done, total }): done = số bài đã có (để hiện "Đang tạo 10/20 bài")
    const progress = function (msg) { if (o.onProgress) o.onProgress(msg, usage, { done: Object.keys(got).length, total: items.length }); };

    async function runChunk(chunkItems, label) {
      progress(label);
      const r = await generateBatch(Object.assign({}, common, { items: chunkItems, avoid: avoid.slice(-30) }));
      usage = addUsage(usage, r.usage);
      Object.keys(r.texts).forEach(function (k) { got[k] = restoreLines(r.texts[k], base); avoid.push(openingOf(r.texts[k])); });
    }

    try {
      const plan = chunkPlan(items.length, o.chunkSize);
      let pos = 0;
      for (let ci = 0; ci < plan.length; ci++) {
        const chunk = items.slice(pos, pos + plan[ci]);
        pos += plan[ci];
        await runChunk(chunk, 'Đang tạo phần ' + (ci + 1) + '/' + plan.length + ' (' + chunk.length + ' bài)…');
        const missing = chunk.filter(function (it) { return got[it.index] == null; });
        if (missing.length) await runChunk(missing, 'AI trả thiếu ' + missing.length + ' bài – đang tạo bổ sung…');
      }
      // kiểm tra chất lượng, tạo lại các bài lỗi đúng 1 lần (1 lời gọi/chunk)
      const evalAll = function () {
        const res = {};
        const accepted = (o.pretaken || []).slice();
        items.forEach(function (it) {
          const t = got[it.index];
          if (t == null) { res[it.index] = { status: 'fail', issues: ['AI không trả bài này'] }; return; }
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
        rows[it.key] = { text: '', status: 'fail', issues: [error ? 'AI lỗi: ' + error.message : 'AI không trả bài này'], source: 'ai' };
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
      // o.base (bài gốc): biến thể cũ trong kho bị dồn thành 1 đoạn -> dựng lại xuống dòng
      rows[g.key] = { text: o.base != null ? restoreLines(pool[pick], spintaxBase(o.base)) : pool[pick], source: 'pool', poolIndex: pick };
    });
    return { rows: rows, missing: missing };
  }

  const api = {
    BASE: BASE,
    DEFAULT_BASE: DEFAULT_BASE,
    DEFAULT_MODEL: DEFAULT_MODEL,
    DEFAULT_TIMEOUT_SEC: DEFAULT_TIMEOUT_SEC,
    KEY_STORAGE: KEY_STORAGE,
    LEGACY_KEY_STORAGE: LEGACY_KEY_STORAGE,
    SETTINGS_STORAGE: SETTINGS_STORAGE,
    normalizeBaseUrl: normalizeBaseUrl,
    originPattern: originPattern,
    configured: configured,
    migrateSettings: migrateSettings,
    extractJson: extractJson,
    chatJson: chatJson,
    parseVariants: parseVariants,
    usageOf: usageOf,
    TONES: TONES,
    MESSAGES: MESSAGES,
    AIError: AIError,
    parseRetryAfter: parseRetryAfter,
    errorFromResponse: errorFromResponse,
    request: request,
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
    restoreLines: restoreLines,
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
