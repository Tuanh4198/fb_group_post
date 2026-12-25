/* Cấu hình API nội bộ (GraphQL) của Facebook cho mục "Lọc bạn bè" – MỌI doc_id, tên truy vấn, mẫu biến và đường dẫn dữ liệu nằm ở đây.
 * Facebook đổi doc_id / cấu trúc thường xuyên: khi tiện ích báo "Facebook đã đổi API – cần cập nhật doc_id …",
 * chỉ cần sửa file này (hoặc ghi đè bằng chrome.storage.local["fbApiOverride"] = { queries: { friends: { docId: '…' } } }).
 * Mẫu biến: chuỗi "{{tên}}" được thay bằng giá trị thật (cursor, collectionId, userId, feedbackId, count); giá trị rỗng -> null.
 * paths: đường dẫn chính xác (dạng "a.b.c"); nếu không thấy, lib/fbapi.js tự tìm khoá tương ứng trong toàn bộ JSON. */
(function (root) {
  'use strict';
  const CFG = {
    version: '2026-12-24',
    // doc_id dưới đây chỉ là MẶC ĐỊNH: tiện ích tự dò doc_id + mẫu biến hiện hành ngay trên trang Facebook (lib/fbapi-discover.js,
    // lưu ở chrome.storage.local["fbApiDiscovered"]) và ưu tiên dùng bản dò được; legacyDocIds = dự phòng cuối cùng.
    origin: 'https://www.facebook.com',
    bootstrapUrl: 'https://www.facebook.com/me/friends',
    // fetch('/me/friends') thường trả HTML rút gọn KHÔNG có mã danh sách bạn bè; gửi header accept như trình duyệt thì có
    bootstrapAccept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    graphqlPath: '/api/graphql/',
    // đọc từ HTML trang /me/friends (chỉ dùng dữ liệu phiên đăng nhập của chính người dùng – không dùng access token / OAuth)
    bootstrap: {
      userId: [/"USER_ID":"(\d+)"/, /"actorID":"(\d+)"/, /c_user=(\d+)/],
      dtsg: [/"DTSGInitialData",\[\],\{"token":"([^"]+)"/, /\["DTSGInitData",\[\],\{"token":"([^"]+)"/, /name="fb_dtsg" value="([^"]+)"/],
      collectionId: [/"tab_key":"friends_all","id":"([^"]+)"/, /"id":"([^"]+)","tab_key":"friends_all"/],
      name: [/"NAME":"((?:[^"\\]|\\.)*)"/, /"SHORT_NAME":"((?:[^"\\]|\\.)*)"/],
      avatar: [/"profilePicLarge":\{"uri":"([^"]+)"/, /"profilePicNormal":\{"uri":"([^"]+)"/, /"profilePic160":\{"uri":"([^"]+)"/],
      friendCount: [/"friends":\{"count":(\d+)/, /"all_friends":\{"count":(\d+)/]
    },
    // ảnh đại diện mặc định (hình bóng người) – tên file chứa một trong các chuỗi này
    defaultAvatarMarkers: ['453178253_471506465671661', '84628273_176159830277856_972693363922829312_n', '/rsrc.php/'],
    queries: {
      friends: {
        friendlyName: 'ProfileCometAppCollectionSelfFriendsListRendererPaginationQuery',
        docId: '30039831298974326',
        legacyDocIds: ['24590503720622379'],
        variables: { count: 8, cursor: '{{cursor}}', scale: 1, search: null, id: '{{collectionId}}',
          __relay_internal__pv__FBProfile_enable_perf_improv_gkrelayprovider: true },
        paths: { list: 'data.node.pageItems', edgeId: 'node.node.id', edgeUrl: 'node.node.url', edgeName: 'node.title.text', edgeImage: 'node.image_v2.uri',
          edgeGender: 'node.actions_renderer.action.client_handler.profile_action.restrictable_profile_owner.gender',
          edgeSubtitle: 'node.subtitle_text', edgeMutual: 'node.subtitle_text.aggregated_ranges.0.count' }
      },
      timeline: {
        friendlyName: 'ProfileCometTimelineFeedRefetchQuery',
        docId: '41378820015049587',
        legacyDocIds: ['32573583275589813'],
        variables: { afterTime: null, beforeTime: null, count: 3, cursor: '{{cursor}}', feedLocation: 'TIMELINE', feedbackSource: 0, focusCommentID: null,
          memorializedSplitTimeFilter: null, omitPinnedPost: true, postedBy: { group: 'OWNER' }, privacy: { exclusivity: 'INCLUSIVE', filter: 'ALL' },
          privacySelectorRenderLocation: 'COMET_STREAM', renderLocation: 'timeline', scale: 1, stream_count: 1, taggedInOnly: false, useDefaultActor: false, id: '{{userId}}' }
      },
      reactors: {
        friendlyName: 'CometUFIReactionsDialogTabContentRefetchQuery',
        docId: '31470716059194219',
        variables: { count: 10, cursor: '{{cursor}}', feedbackTargetID: '{{feedbackId}}', reactionID: null, scale: 1, id: '{{feedbackId}}' },
        paths: { list: 'data.node.reactors', edgeId: 'node.id', edgeName: 'node.name' }
      },
      comments: {
        friendlyName: 'CommentsListComponentsPaginationQuery',
        docId: '32602216309423364',
        variables: { commentsAfterCount: -1, commentsAfterCursor: '{{cursor}}', commentsBeforeCount: null, commentsBeforeCursor: null,
          commentsIntentToken: 'CHRONOLOGICAL_UNFILTERED_INTENT_V1', feedLocation: 'PERMALINK', focusCommentID: null, scale: 1, useDefaultActor: false, id: '{{feedbackId}}' },
        paths: { list: 'data.node.comment_rendering_instance_for_feed_location.comments', edgeId: 'node.user.id', edgeName: 'node.user.name' }
      },
      unfriend: {
        friendlyName: 'FriendingCometUnfriendMutation',
        docId: '24028849793460009',
        variables: { input: { source: 'bd_profile_button', unfriended_user_id: '{{friendId}}', actor_id: '{{userId}}', client_mutation_id: '{{mutationId}}' }, scale: 1 }
      }
    },
    // mutation kết bạn (mặc định, đã thấy trên trang cá nhân 12/2026; tiện ích vẫn tự dò bản mới khi Facebook đổi)
    mutations: {
      unfriend: { friendlyName: 'FriendingCometUnfriendMutation', docId: '24028849793460009' },
      cancelRequest: { friendlyName: 'FriendRequestCancelMutation', docId: '24453541284254355' },
      confirmRequest: { friendlyName: 'FriendRequestConfirmMutation', docId: '27351021931180810' },
      deleteRequest: { friendlyName: 'FriendRequestDeleteMutation', docId: '27694540350183683' },
      sendRequest: { friendlyName: 'FriendRequestSendMutation', docId: '40863887286590881' }
    },
    // truy vấn danh sách dùng ở Dọn nhóm (mặc định khi trang không lộ truy vấn phân trang)
    lists: {
      tl_groups: { friendlyName: 'GroupsCometAllJoinedGroupsSectionPaginationQuery', docId: '9974006939348139',
        variablesTemplate: { count: 20, cursor: '{{cursor}}', ordering: ['integrity_signals'], scale: 1 } }
    },
    // truy vấn GraphQL kiểu cũ (tham số q) cho số tin nhắn trong hộp thư 1–1
    messages: {
      q: 'viewer(){message_threads{count,nodes{all_participants{nodes{messaging_actor{name,id}}},thread_type,messages_count,id}}}',
      paths: { list: 'viewer.message_threads.nodes' }
    },
    // nhịp gọi API (mili-giây) và giới hạn phạm vi quét
    pacing: { friendsPage: [600, 1500], postsPage: [1000, 3000], postPage: [1000, 3000], messages: [800, 1500], maxPagesPerPost: 30, maxFriendPages: 1500 },
    defaults: { posts: 50, sinceDays: 0 },
    reloadWarnHours: 24,
    // nhận diện lỗi trong phản hồi (chữ thường)
    errors: {
      login: ['login.php', '"error":1357001', 'not logged in', 'please log in', 'vui lòng đăng nhập', 'checkpoint/?next'],
      checkpoint: ['/checkpoint/', '"checkpoint"', '1357031', 'xác minh tài khoản', 'confirm your identity'],
      blocked: ['rate limit exceeded', '"code":368', '"error":368', "you can't use this feature", 'you’re temporarily blocked', "you're temporarily blocked",
        'bạn tạm thời bị chặn', 'tạm thời bị chặn', 'đã bị hạn chế', 'temporarily restricted', 'try again later', '"error":1390008'],
      apiChanged: ['missing_required_variable_value', 'persistedquerynotfound', 'document not found', 'unknown query', 'doc_id', 'invalid query id', '"code":1675002']
    }
  };
  root.FBGPFbApiConfig = CFG;
  if (typeof module !== 'undefined' && module.exports) module.exports = CFG;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
