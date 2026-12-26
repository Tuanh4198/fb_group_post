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

  // Nhóm Mua & bán: trang mặc định chỉ có nút "Bán gì đó" – ô viết bài nằm ở tab "Thảo luận"
  discussionTab: {
    selectors: ['a[role="tab"][href*="/buy_sell_discussion"]', 'a[href*="/buy_sell_discussion"]'],
    patterns: [/^thảo luận$/i, /^discussion$/i]
  },
  sellTrigger: [/^bán gì đó$/i, /^sell something$/i],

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

  // ================= TÌM & THAM GIA NHÓM (content/finder.js) =================
  // Đã đối chiếu với trang thật (giao diện tiếng Anh, 12/2026): kết quả là con của [role="feed"];
  // mỗi thẻ có a[aria-label="Profile photo of <Tên>"] + a[role="presentation"] (chữ = tên nhóm);
  // dòng "Public · 12K members · 90+ posts a day"; nút div[role="button"][aria-label="Join group <Tên>"] ("Join");
  // sau khi tham gia nút đổi thành LINK "Visit". Mẫu tiếng Việt chưa kiểm chứng.
  // Khi Facebook đổi giao diện: bấm "🧪 Kiểm tra trang tìm nhóm" rồi "📋 Sao chép nhật ký lỗi" để gửi cấu trúc trang.
  groupSearch: {
    feed: ['[role="feed"]', '[role="main"] [role="list"]'],
    // thẻ kết quả trong khung (không có -> gom theo link nhóm)
    card: ['[role="feed"] > div', '[role="article"]', '[role="listitem"]'],
    groupLink: 'a[href*="/groups/"]',
    // link tên nhóm (ưu tiên), link ảnh đại diện (aria-label chứa tên)
    nameLink: ['a[role="presentation"][href*="/groups/"]', 'a[href*="/groups/"]:not([aria-label])'],
    photoLabel: [/^profile photo of (.+)$/i, /^ảnh đại diện (của )?(.+)$/i],
    // các nút / link trong thẻ để đọc trạng thái tham gia
    buttons: ['[role="button"]', 'button', 'a[role="link"]', 'a[aria-label]', 'a'],
    // aria-label của nút Tham gia chứa tên nhóm: "Join group <Tên>"
    joinLabel: [/^join group\s+(.+)$/i, /^tham gia nhóm\s+(.+)$/i],
    privacy: {
      public: [/^công khai$/i, /nhóm công khai/i, /^public$/i, /public group/i],
      private: [/^riêng tư$/i, /nhóm riêng tư/i, /^private$/i, /private group/i]
    },
    members: [/([\d.,]+(\s?\d{3})*\s*(k|n|m|tr\.?|nghìn|ngàn|triệu)?)\s*(thành viên|members?)(?![a-z])/i],
    activity: [
      /[\d.,]+\s*(k|n)?\+?\s*bài viết\s*(mỗi|\/|một)\s*(ngày|tuần|tháng|năm)/i,
      /[\d.,]+\s*(k)?\+?\s*posts?\s*(a|per|\/)\s*(day|week|month|year)/i,
      /(hơn|trên)?\s*[\d.,]+\+?\s*bài viết (hôm nay|trong ngày)/i,
      /[\d.,]+\+?\s*posts? today/i
    ],
    // trạng thái thành viên đọc từ nút/link trong thẻ (thứ tự: pending -> joined -> none)
    statePending: [/^đã gửi yêu cầu$/i, /^hủy yêu cầu$/i, /^huỷ yêu cầu$/i, /^requested$/i, /^cancel request$/i],
    stateJoined: [/^đã tham gia$/i, /^truy cập$/i, /^truy cập nhóm$/i, /^xem nhóm$/i, /^joined$/i, /^visit$/i, /^visit group$/i, /^view group$/i],
    stateNone: [/^tham gia$/i, /^tham gia nhóm$/i, /^join$/i, /^join group$/i, /^join group\s+/i, /^tham gia nhóm\s+/i],
    // ô tìm kiếm trên thanh trên cùng (gõ từ khoá như người dùng) và nút mở ô tìm kiếm khi cửa sổ hẹp
    searchInput: ['input[type="search"]', 'input[aria-label*="Tìm kiếm"]', 'input[aria-label*="Search"]', 'input[placeholder*="Tìm kiếm"]', 'input[placeholder*="Search"]'],
    searchOpen: ['[aria-label="Tìm kiếm trên Facebook"]', '[aria-label="Search Facebook"]', '[role="button"][aria-label="Tìm kiếm"]', '[role="button"][aria-label="Search"]', 'a[aria-label="Tìm kiếm"]', 'a[aria-label="Search"]'],
    // bộ lọc "Nhóm" ở cột trái trang kết quả tìm kiếm
    groupsFilter: ['a[href*="/search/groups/"]'],
    noResults: [/không tìm thấy kết quả/i, /không có kết quả/i, /we didn'?t find any results/i, /no results found/i],
    endOfResults: [/hết kết quả/i, /đã hết kết quả/i, /end of results/i]
  },

  // ================= TRANG GIỚI THIỆU NHÓM (/about) & MẪU BÀI VIẾT =================
  // Đã đối chiếu trang /about thật (tiếng Anh): "Public group · 33.6K members", "About this group", "History",
  // "Activity | 451 new posts today | 10.0K in the last month | 33,551 total members | + 57 in the last week | Created | 9 years ago".
  // Phần đọc chữ nằm trong lib/finder.js (parseAbout). Mẫu bài viết (tương tác/tuổi bài) CHƯA kiểm chứng.
  groupAbout: {
    main: ['[role="main"]', 'body'],
    post: '[role="article"]',
    reactions: [/(?:all reactions|tất cả cảm xúc)[:\s]*([\d.,]+\s*[kKN]?)/i, /([\d.,]+\s*[kKN]?)\s*(?:reactions?|lượt thích|cảm xúc)/i, /^like:\s*([\d.,]+)/i, /^thích:\s*([\d.,]+)/i],
    comments: [/([\d.,]+\s*[kKN]?)\s*(?:comments?|bình luận)/i],
    timeLink: ['a[href*="/posts/"]', 'a[href*="/permalink/"]', 'a[href*="story_fbid"]', 'abbr', 'a[role="link"] span']
  },

  // ================= TRANG NHÓM: THAM GIA =================
  // Trang thật: tên ở [role="main"] h1; chưa tham gia: [role="button"][aria-label="Join group"] (2 cái: đầu trang + thanh dính);
  // đã tham gia: "Invite", "Share group", [aria-label="Joined"]. CHÚ Ý: trang có mục "See recommended groups" với
  // nút "Join group" của NHÓM KHÁC -> chỉ xét các nút ở phần đầu trang (trước mục gợi ý).
  groupJoin: {
    title: ['[role="main"] h1', 'h1'],
    joinButton: [/^tham gia nhóm$/i, /^tham gia$/i, /^join group$/i, /^join$/i],
    joined: [/^đã tham gia$/i, /^joined$/i],
    joinedHints: [/^mời$/i, /^invite$/i, /^chia sẻ nhóm$/i, /^share group$/i],
    pending: [/^hủy yêu cầu$/i, /^huỷ yêu cầu$/i, /^đã gửi yêu cầu$/i, /^cancel request$/i, /^requested$/i],
    // nút ở đầu trang sau khi đã gửi yêu cầu nhưng còn thiếu câu trả lời
    answerCta: [/^trả lời câu hỏi$/i, /^answer questions$/i],
    pendingNotice: [/đã gửi yêu cầu tham gia/i, /yêu cầu tham gia.{0,30}đã được gửi/i, /request to join.{0,20}(sent|submitted)/i, /your request (to join|is pending)/i, /membership is pending/i],
    // tiêu đề mục nhóm gợi ý – mọi nút sau mốc này bị bỏ qua
    recommended: [/see recommended groups/i, /recommended groups/i, /suggested groups/i, /nhóm gợi ý/i, /nhóm được đề xuất/i, /gợi ý cho bạn/i, /groups you might like/i],
    // hộp thoại câu hỏi chọn thành viên / đồng ý quy tắc -> KHÔNG tự trả lời, đóng lại
    questions: [/trả lời câu hỏi/i, /câu hỏi chọn thành viên/i, /answer (membership )?questions/i, /membership questions/i,
      /quy tắc (của )?nhóm/i, /đồng ý (với )?(các )?quy tắc/i, /agree to (the )?group rules/i, /group rules/i, /trước khi tham gia/i, /before (you can )?join/i,
      /^gửi$/i, /^submit$/i],
    // hộp thoại KHÔNG liên quan (Messenger, khung chat…) – luôn bỏ qua
    ignoreDialogs: [/messenger/i, /^chats?$/i, /tin nhắn/i, /đoạn chat/i, /^notifications?$/i, /^thông báo$/i],
    // chỉ có quy tắc nhóm (không ô nhập câu trả lời)
    rulesOnly: [/quy tắc (của )?nhóm/i, /đồng ý (với )?(các )?quy tắc/i, /agree to (the )?group rules/i, /group rules/i],
    agreeButton: [/^tôi đồng ý$/i, /^đồng ý$/i, /^i agree$/i, /^agree$/i, /^agree and join$/i, /^đồng ý và tham gia$/i],
    // hộp thoại chọn tư cách tham gia (trang cá nhân / Trang)
    joinAs: [/join as/i, /tham gia với tư cách/i, /chọn cách tham gia/i, /choose how to join/i],
    profileOption: [/trang cá nhân/i, /your profile/i, /^profile$/i, /cá nhân/i],
    continueButton: [/^tiếp tục$/i, /^continue$/i, /^tham gia nhóm$/i, /^join group$/i, /^tham gia$/i, /^join$/i, /^xong$/i, /^done$/i],
    // xác nhận rời hộp thoại mà KHÔNG gửi câu trả lời
    leaveConfirm: [/rời (khỏi )?(trang|hộp thoại)/i, /leave without/i, /discard/i, /bỏ (qua )?thay đổi/i, /hủy bỏ câu trả lời/i, /exit without/i],
    leaveButton: [/^rời đi$/i, /^rời khỏi$/i, /^leave$/i, /^discard$/i, /^bỏ$/i, /^hủy bỏ$/i, /^exit$/i, /^thoát$/i],
    // không thể tham gia (không dừng cả lượt, chỉ ghi nhận)
    cantJoin: [/you can'?t join this group/i, /bạn không thể tham gia nhóm này/i, /group is full/i, /nhóm đã đủ thành viên/i,
      /not accepting (new )?members/i, /không nhận thêm thành viên/i, /this content isn'?t available/i, /nội dung này hiện không (hiển thị|khả dụng)/i,
      /this group (is no longer available|has been (deleted|removed))/i, /nhóm (này )?(không còn|đã bị xóa)/i, /you'?re banned|bạn đã bị chặn khỏi nhóm/i,
      /page isn'?t available/i, /trang này không (hiển thị|khả dụng)/i],
    closeButton: [/^đóng$/i, /^close$/i, /^hủy$/i, /^huỷ$/i, /^cancel$/i, /^để sau$/i, /^not now$/i],
    // chặn/giới hạn -> DỪNG toàn bộ lượt chạy
    blocked: [/tạm thời bị chặn/i, /you can'?t use this feature right now/i, /bạn không thể dùng tính năng này ngay bây giờ/i, /you'?re temporarily blocked/i, /temporarily blocked/i,
      /tính năng này tạm thời không khả dụng/i, /this feature is temporarily unavailable/i, /bạn đã đạt giới hạn/i,
      /you'?ve reached the limit/i, /giới hạn số (nhóm|yêu cầu)/i, /looks like you were misusing/i, /có vẻ như bạn đã lạm dụng/i,
      /we limit how often/i, /chúng tôi giới hạn tần suất/i],
    checkpoint: [/xác nhận danh tính/i, /confirm your identity/i, /tài khoản của bạn đã bị khóa/i, /your account (has been )?(locked|suspended)/i]
  },

  // Thời gian (ms)
  // "Kết bạn hàng loạt" (content/friend.js) – chỉ bấm nút Thêm bạn bè ở PHẦN ĐẦU trang cá nhân
  friend: {
    main: ['[role="main"]'],
    addButton: [/^add friend\b/i, /^thêm bạn bè(\s|$)/i, /^kết bạn(\s|$)/i],
    requestSent: [/^cancel request\b/i, /^hủy lời mời(\s|$)/i, /^huỷ lời mời(\s|$)/i, /^hủy yêu cầu(\s|$)/i, /^huỷ yêu cầu(\s|$)/i],
    friends: [/^friends$/i, /^bạn bè$/i],
    respond: [/^respond$/i, /^phản hồi$/i, /^confirm request$/i, /^xác nhận$/i],
    follow: [/^follow\b/i, /^theo dõi(\s|$)/i],
    // khu gợi ý ("Những người bạn có thể biết"…): KHÔNG BAO GIỜ bấm nút trong đó
    suggestions: [/people you may know/i, /những người bạn có thể biết/i, /người bạn có thể biết/i, /suggested for you/i, /gợi ý cho bạn/i, /những người bạn có thể quen/i],
    unavailable: [/this content isn'?t available/i, /nội dung này hiện không (hiển thị|khả dụng)/i, /trang này không (hiển thị|khả dụng)/i, /page isn'?t available/i],
    blocked: [/tạm thời bị chặn/i, /you can'?t use this feature right now/i, /bạn không thể dùng tính năng này ngay bây giờ/i, /temporarily blocked/i,
      /you'?ve reached the limit/i, /bạn đã đạt giới hạn/i, /friend request limit/i, /giới hạn (số )?lời mời kết bạn/i, /can'?t send (a |any )?(more )?friend requests?/i,
      /không thể gửi (thêm )?lời mời kết bạn/i, /looks like you were misusing/i, /có vẻ như bạn đã lạm dụng/i, /we limit how often/i, /chúng tôi giới hạn tần suất/i,
      /your request couldn'?t be (sent|processed)/i],
    checkpoint: [/xác nhận danh tính/i, /confirm your identity/i, /tài khoản của bạn đã bị khóa/i, /your account (has been )?(locked|suspended)/i, /xác minh tài khoản/i]
  },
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
    semiAutoWait: 300000,    // bán tự động: chờ người dùng bấm Đăng (5 phút)
    searchFeed: 20000,       // tìm nhóm: chờ khung kết quả
    searchScrollMin: 1500,   // nghỉ giữa các lần cuộn (trang thật tải thêm sau ~4 giây)
    searchScrollMax: 3000,
    searchMaxScrolls: 25,
    searchStall: 3,          // số lần cuộn liên tiếp không có thêm kết quả thì dừng
    joinButton: 15000,       // chờ nút Tham gia trên trang nhóm
    joinResult: 15000,       // chờ kết quả sau khi bấm Tham gia
    profileLoad: 15000,      // kết bạn: chờ trang cá nhân hiện tên / nút
    friendResult: 10000      // kết bạn: chờ nút “Huỷ lời mời” sau khi bấm
  }
};
