# BĐS Poster – bản riêng cho nhadathd.com

Bản này nằm trên nhánh `bds-nhadathd`, tách khỏi bản chính (`main`). Chrome coi đây là một tiện ích khác, nên bài mẫu, danh sách nhóm và lịch sử của hai bản không lẫn vào nhau. Mọi tính năng của bản chính vẫn giữ nguyên; bản này thêm mục **Tin BĐS**.

## Cài đặt
1. Giải nén `bds-poster.zip` vào một thư mục cố định, ví dụ `D:\Tools\bds-poster` (khác thư mục bản chính).
2. Mở `chrome://extensions`, bật Developer mode, bấm **Load unpacked** và chọn thư mục đó.
3. Bấm biểu tượng nhà màu xanh (**BĐS Poster**) để mở bảng điều khiển.

## Dùng
1. **Tin BĐS** → **Tải tin**: lấy các tin đã duyệt trên nhadathd.com (tin mới cập nhật lên đầu). Chuyển sang **Bài viết** để lấy bài giá đất, quy hoạch.
2. Bấm **Tạo bài mẫu** ở tin muốn đăng. Tiện ích sẽ:
   - soạn bài có giá, diện tích, mặt tiền, hướng, vị trí, đặc điểm, SĐT/Zalo; câu mở đầu và lời kêu gọi đổi theo từng nhóm (spintax);
   - không đặt link trong thân bài, chỉ ghi "Xem thêm ảnh, sổ, vị trí … tại nhadathd.com";
   - tải tối đa 9 ảnh của tin, đóng dấu `nhadathd.com` ở góc mỗi ảnh;
   - thêm **thẻ QR** làm ảnh cuối album (logo, tên văn phòng, tiêu đề, giá, mã QR tới tin, SĐT/Zalo).
3. Bấm **Đăng bài này vào nhóm** để sang mục Chiến dịch đăng với bài vừa tạo được chọn sẵn, rồi chọn danh sách nhóm và bấm Bắt đầu như bản chính.
4. Sau khi đăng thành công (không phải bài chờ duyệt), tiện ích tự **bình luận đầu** kèm link có UTM riêng cho nhóm:
   `…/nha-dat/<tin>?utm_source=facebook&utm_medium=group&utm_campaign=fbg-<ghi chú nhóm>&utm_content=<tin>`.
   Kết quả bình luận hiện ở cột *Trạng thái · nguồn* (“💬 Đã bình luận link” hoặc lý do chưa bình luận được). Mã QR dùng `utm_medium=qr`.

Đặt ghi chú cho từng nhóm ở mục Danh sách nhóm (vd `BĐS Hải Dương`) để GA4 hiện tên nhóm dễ đọc (`fbg-bds-hai-duong`).

## Tự đăng hằng ngày
Trong mục Tin BĐS, khung **Tự đăng hằng ngày**:
1. Bật/tắt và sửa các **khung giờ đẹp** (mặc định bật 06:45–08:15, 11:15–12:45, 19:30–21:30; có sẵn 16:45–17:45 và 21:30–22:30 đang tắt).
2. Chọn **số lượt mỗi ngày**. Mỗi ngày tiện ích bốc ngẫu nhiên các khung đã bật (mỗi khung tối đa 1 lượt) và một phút ngẫu nhiên trong khung, nên giờ đăng mỗi ngày đều khác nhau. Bấm **Bốc lại giờ hôm nay** để bốc lại các lượt chưa chạy.
3. Chọn **danh sách nhóm**, số nhóm tối đa mỗi lượt, thời gian chờ giữa 2 nhóm, rồi **Lưu lịch**.

Mỗi lượt: lấy **tin mới nhất trên web chưa từng đăng** → tạo bài mẫu (ảnh dấu tên miền, thẻ QR) → đăng chế độ **Tự động** vào các nhóm (trộn thứ tự) → bình luận link UTM.
- Tin đã lên ít nhất 1 nhóm (thành công hoặc chờ duyệt) được ghi vào **Tin đã đăng** và **không bao giờ đăng lại** cho tới khi bấm **Đặt lại tin đã đăng**. Lượt lỗi toàn bộ thì tin chưa bị ghi, lượt sau sẽ thử lại.
- Hết tin mới thì bỏ lượt và báo thông báo Chrome.
- Lượt trễ quá 90 phút (máy tắt, Chrome đóng, đang có chiến dịch khác chạy) thì bỏ, ghi “Lỡ giờ”.
- Chrome bị đóng giữa lượt tự đăng: khi mở lại, sau 30 giây tự chạy tiếp.
- Bài mẫu tự tạo cũ hơn 14 ngày được dọn kèm ảnh; bài mẫu tạo tay không bị đụng tới.
- **Chạy ngay 1 lượt** để thử với lịch đã lưu.

Điều kiện để tự chạy: máy bật và không ngủ, đã đăng nhập Windows, Chrome đang mở đúng profile (nên bật “Tiếp tục chạy ứng dụng nền khi đóng Google Chrome”), Facebook đăng nhập sẵn và đã tham gia các nhóm.

## Cài đặt bài BĐS
Trong mục Tin BĐS, mở **Cài đặt bài BĐS** để sửa địa chỉ web, tên văn phòng, người liên hệ, SĐT, Zalo, hashtag, số ảnh tối đa và bật/tắt: tên miền trong thân bài, dấu tên miền trên ảnh, thẻ QR, bình luận đầu. Cài đặt áp dụng cho bài mẫu tạo **sau** khi lưu; bấm **Tạo lại bài mẫu** để áp dụng cho tin đã tạo.

## Lưu ý
- Đăng tự động vi phạm điều khoản Facebook. Tuần đầu chạy chế độ **Bán tự động**, dưới 20 nhóm/ngày, chờ 60–150 giây giữa 2 nhóm.
- Bình luận đầu dò bài vừa đăng trong bảng tin nhóm theo dòng chữ đầu tiên. Nếu Facebook đổi giao diện, sửa các mục `commentButton`, `commentBoxPatterns`, `feedArticle` trong `content/selectors.js`. Không bình luận được thì bài vẫn tính là đăng thành công.
- Tiện ích chỉ đọc API công khai của web (GET), không ghi gì lên web.

## Phát triển
- Hàm soạn bài, UTM, định dạng giá: `lib/bds.js` (test: `node --test tests/*.test.js`).
- Giao diện mục Tin BĐS, đóng dấu ảnh, thẻ QR: `bds-dashboard.js`, `bds.css`. Mã QR: `lib/qrcode.js` (qrcode-generator, MIT).
- Tạo bài mẫu (dùng chung cho bảng điều khiển và lịch tự đăng, vẽ bằng OffscreenCanvas): `lib/bds-build.js`.
- Lịch tự đăng: `bds-scheduler.js` (nạp cuối `background.js`).
- Bình luận đầu: `postFirstComment` trong `content/poster.js`; link UTM theo nhóm: `commentFor` trong `background.js`.
