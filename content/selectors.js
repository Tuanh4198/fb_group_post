/* =====================================================================
 *  CẤU HÌNH SELECTOR / MẪU CHỮ CHO GIAO DIỆN FACEBOOK
 *  Khi Facebook đổi giao diện, thường chỉ cần sửa file này.
 *  - selectors: CSS selector (thử lần lượt).
 *  - patterns : biểu thức chính quy so với aria-label hoặc chữ hiển thị.
 *  Sau khi sửa: chrome://extensions -> bấm "Tải lại" (↻) tiện ích.
 * ===================================================================== */
globalThis.FBGP_SELECTORS = {
  // Ô "Bạn viết gì đi..." trên trang nhóm (bấm vào để mở hộp thoại đăng bài)
  composerTrigger: {
    selectors: ['[role="button"]', 'div[tabindex="0"]', 'span'],
    patterns: [
      /bạn viết gì đi/i,
      /viết gì đó/i,
      /viết điều gì đó/i,
      /bạn đang nghĩ gì/i,
      /tạo bài viết công khai/i,
      /write something/i,
      /what'?s on your mind/i,
      /create a public post/i
    ]
  },

  // Hộp thoại tạo bài viết
  dialog: ['[role="dialog"]'],

  // Ô soạn thảo bên trong hộp thoại
  editor: [
    'div[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"][data-lexical-editor="true"]',
    'div[contenteditable="true"]'
  ],
  // aria-label của ô bình luận – không được nhầm với ô viết bài
  editorExcludePatterns: [/bình luận/i, /comment/i, /trả lời/i, /reply/i],

  // Nút "Ảnh/video" trong hộp thoại (để hiện ô chọn file nếu chưa có)
  photoButton: {
    selectors: ['[role="button"]', '[aria-label]'],
    patterns: [/^ảnh\/video$/i, /ảnh\/video/i, /^photo\/video$/i, /photo\/video/i, /^ảnh$/i, /^photo$/i]
  },
  fileInput: [
    'input[type="file"][accept*="image"]',
    'input[type="file"]'
  ],
  // Phần tử coi là "ảnh xem trước" đã tải lên trong hộp thoại
  thumbnail: ['img[src^="blob:"]', 'img[src^="data:"]', 'img[src*="scontent"]'],

  // Nút Đăng
  postButton: {
    selectors: ['[role="button"]', 'button', 'div[aria-label]'],
    patterns: [/^đăng$/i, /^post$/i, /^đăng bài$/i]
  },

  // Nút "Tham gia nhóm" – dùng để báo lỗi chưa tham gia
  joinButton: [/^tham gia nhóm$/i, /^join group$/i, /^tham gia$/i, /^join$/i],

  // Dấu hiệu chưa đăng nhập
  loginIndicators: ['input[name="email"][type="text"]', 'input[name="pass"]', 'form[action*="/login"]'],

  // Thông báo bài viết đang chờ quản trị viên duyệt
  // (hộp thoại kết quả, toast, thẻ "Your post is pending" trong bảng tin)
  pendingPatterns: [
    /bài viết của bạn đang chờ phê duyệt/i,
    /đang chờ quản trị viên phê duyệt/i,
    /chờ duyệt/i,
    /your post is pending/i,
    /(is )?awaiting (an? )?admin(istrator)? (approval|review)/i,
    /pending (admin )?approval/i,
    /đang chờ phê duyệt/i,
    /chờ quản trị viên phê duyệt/i,
    /chờ quản trị viên duyệt/i,
    /đã gửi bài viết.{0,40}(phê duyệt|xét duyệt)/i,
    /bài viết của bạn đang chờ/i,
    /pending/i,
    /submitted for (admin )?(approval|review)/i,
    /waiting for (admin )?approval/i
  ],

  // Thông báo bị chặn / giới hạn – gặp là DỪNG toàn bộ chiến dịch
  blockedPatterns: [
    /tạm thời bị chặn/i,
    /bị chặn tính năng/i,
    /giới hạn tần suất/i,
    /hành vi.{0,40}spam/i,
    /temporarily blocked/i,
    /you'?re temporarily restricted/i,
    /we limit how often/i,
    /this feature is temporarily/i,
    /looks like you were misusing/i,
    /có vẻ như bạn đã lạm dụng/i
  ],
  // Vùng tìm thông báo (toast / dialog / alert)
  noticeContainers: ['[role="dialog"]', '[role="alert"]', '[role="status"]', '[aria-live]'],
  // Thẻ bài đang chờ duyệt trong bảng tin nhóm (ảnh chụp: "Your post is pending / … awaiting admin approval")
  pendingCardContainers: ['[role="article"]', '[role="feed"] > div', '[data-pagelet*="GroupFeed"]'],

  // ---- BĐS: bình luận đầu kèm link sau khi đăng ----
  // Nút "Bình luận" dưới bài
  commentButton: {
    selectors: ['[role="button"]', 'div[aria-label]', 'span'],
    patterns: [/^bình luận$/i, /^viết bình luận/i, /^bình luận về bài viết/i, /^comment$/i, /^comment on /i, /^leave a comment/i, /^write a comment/i]
  },
  // aria-label / placeholder của ô bình luận
  commentBoxPatterns: [/bình luận/i, /comment/i],
  commentBoxExcludePatterns: [/trả lời/i, /reply/i],
  // Khung chứa một bài trong bảng tin nhóm
  // FB 2026 (đã đăng nhập): khung bài là div[aria-posinset][aria-labelledby], không còn role="article" (role này giờ là bình luận)
  feedArticle: ['[aria-posinset]', '[role="feed"] > div', '[role="article"]', '[data-pagelet*="FeedUnit"]'],
  // Phần nội dung chữ của bài
  postMessage: ['[data-ad-preview="message"]', '[data-ad-comet-preview="message"]', 'div[dir="auto"]'],
  // Nút gửi bình luận (dự phòng khi Enter không gửi)
  commentSubmit: [/^bình luận$/i, /^gửi$/i, /^đăng$/i, /^comment$/i, /^post$/i, /^send$/i],

  // Thời gian (ms)
  timing: {
    findOwnPost: 25000,      // BĐS: chờ bài vừa đăng hiện trong bảng tin
    commentBox: 12000,       // BĐS: chờ ô bình luận
    commentSent: 15000,      // BĐS: chờ bình luận được gửi
    humanMin: 300,           // nghỉ ngẫu nhiên giữa các thao tác
    humanMax: 1200,
    findComposer: 25000,     // chờ ô "Bạn viết gì đi..."
    openDialog: 15000,       // chờ hộp thoại mở
    verifyText: 1500,        // chờ chữ hiện sau khi dán
    fileInput: 8000,         // chờ input chọn ảnh
    imagesPerFile: 15000,    // chờ ảnh xem trước (mỗi ảnh)
    postEnabled: 45000,      // chờ nút Đăng hết bị khoá
    dialogClose: 60000,      // chờ hộp thoại đóng sau khi bấm Đăng
    afterPost: 3500,
    pendingPoll: 6000,       // tiếp tục dò thẻ "chờ duyệt" trong bảng tin tối đa thêm         // chờ thông báo "chờ duyệt"
    semiAutoWait: 300000     // bán tự động: chờ người dùng bấm Đăng (5 phút)
  }
};
