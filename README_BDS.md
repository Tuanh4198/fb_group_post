# BĐS Poster – bản riêng cho nhadathd.com

Bản này nằm trên nhánh `bds-nhadathd`, tách khỏi bản chính (`main`). Chrome coi đây là một tiện ích khác, nên bài mẫu, danh sách nhóm và lịch sử của hai bản không lẫn vào nhau. Mọi tính năng của bản chính vẫn giữ nguyên; bản này thêm mục **Tin BĐS**.

## Cài đặt
1. Giải nén `bds-poster.zip` vào một thư mục cố định, ví dụ `D:\Tools\bds-poster` (khác thư mục bản chính).
2. Mở `chrome://extensions`, bật Developer mode, bấm **Load unpacked** và chọn thư mục đó.
3. Bấm biểu tượng nhà màu xanh (**BĐS Poster**) để mở bảng điều khiển.

## Dùng
Mọi thứ nằm ở mục **Tin BĐS** (mở sẵn khi bấm biểu tượng tiện ích).

### 1. Tự đăng hằng ngày
1. **Đăng bao nhiêu?** Mỗi ngày đăng mấy tin, mỗi tin vào tối đa bao nhiêu nhóm.
2. **Đăng vào nhóm nào?** Bấm chọn danh sách nhóm.
3. **Đăng giờ nào?** Bấm chọn khung giờ: Sáng sớm 06:45–08:15, Trưa 11:15–12:45, Chiều 16:45–17:45, Tối 19:30–21:30, Khuya 21:30–22:30. Mỗi ngày tiện ích chọn ngẫu nhiên khung và phút đăng.
4. Gạt công tắc **Tự đăng hằng ngày** sang BẬT. Mọi thay đổi tự lưu. Dòng dưới công tắc cho biết lượt tới lúc mấy giờ.

Mỗi lượt lấy **tin mới nhất trên web chưa từng đăng**, tạo bài, đăng chế độ Tự động vào các nhóm (trộn thứ tự) và bình luận link tin.
- Tin đã lên ít nhất 1 nhóm không bao giờ đăng lại, cho tới khi anh bấm **Đặt lại** (trong “Tin đã đăng”).
- Bật giữa ngày thì chỉ chọn giờ từ lúc đó trở đi, không chạy bù giờ đã qua.
- Lượt trễ quá 90 phút (máy tắt, Chrome đóng, đang chạy chiến dịch khác) thì bỏ. Hết tin mới thì bỏ lượt và báo.
- Chrome bị đóng giữa lượt: mở lại sau 30 giây tự chạy tiếp.
- **Đăng thử 1 tin ngay** để thử; **Đổi giờ hôm nay** để chọn lại giờ các lượt chưa đăng.
- Sửa giờ từng khung, thêm khung, thời gian chờ giữa 2 nhóm: mục **Tuỳ chỉnh nâng cao**.

Điều kiện để tự chạy: máy bật và không ngủ, đã đăng nhập Windows, Chrome đang mở đúng profile (nên bật “Tiếp tục chạy ứng dụng nền khi đóng Google Chrome”), Facebook đăng nhập sẵn và đã tham gia các nhóm.

### 2. Đăng tay một tin
Chọn **Tin rao** hoặc **Bài viết**, bấm **Tạo bài mẫu**, rồi **Đăng bài này vào nhóm** để sang mục Chiến dịch với bài đã chọn sẵn.

### Bài đăng gồm
- Nội dung: giá, diện tích, mặt tiền, số tầng, hướng, vị trí, đặc điểm (bỏ dòng trùng), lời kêu gọi đổi theo từng nhóm, SĐT/Zalo, “Xem thêm nhiều nhà đất khác tại nhadathd.com”. Không có link trong thân bài.
- Tối đa 9 ảnh của tin, góc mỗi ảnh có dấu nhadathd.com.
- Ảnh cuối: **mã QR có logo**, dẫn tới trang danh sách tin rao `/nha-dat?utm_source=facebook&utm_medium=qr`.
- Bình luận đầu: link tin `…/nha-dat/<tin>?utm_source=facebook&utm_medium=group&utm_campaign=fbg-<ghi chú nhóm>&utm_content=<tin>`. Đặt ghi chú cho nhóm ở mục Danh sách nhóm để GA4 hiện tên nhóm dễ đọc.

### 3. Mã QR giới thiệu web
Tải ảnh QR (dẫn tới `/nha-dat?utm_source=qr&utm_medium=print`) để in danh thiếp, tờ rơi, biển bán nhà hoặc gửi Zalo.

### 4. Thông tin trên bài đăng
Tên, SĐT, Zalo, hashtag, địa chỉ web, số ảnh tối đa; bật/tắt dấu tên miền, mã QR, bình luận link.

## Lưu ý
- Đăng tự động vi phạm điều khoản Facebook. Nên đăng dưới 20 nhóm mỗi tin.
- Bình luận đầu dò bài vừa đăng trong bảng tin nhóm theo dòng chữ đầu tiên. Nếu Facebook đổi giao diện, sửa `commentButton`, `commentBoxPatterns`, `feedArticle` trong `content/selectors.js`. Không bình luận được thì bài vẫn tính là đăng thành công.
- Tiện ích chỉ đọc API công khai của web (GET), không ghi gì lên web.

## Phát triển
- Hàm soạn bài, UTM, định dạng giá: `lib/bds.js` (test: `node --test tests/*.test.js`).
- Giao diện mục Tin BĐS, đóng dấu ảnh, thẻ QR: `bds-dashboard.js`, `bds.css`. Mã QR: `lib/qrcode.js` (qrcode-generator, MIT).
- Tạo bài mẫu (dùng chung cho bảng điều khiển và lịch tự đăng, vẽ bằng OffscreenCanvas): `lib/bds-build.js`.
- Lịch tự đăng: `bds-scheduler.js` (nạp cuối `background.js`).
- Bình luận đầu: `postFirstComment` trong `content/poster.js`; link UTM theo nhóm: `commentFor` trong `background.js`.
