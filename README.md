# Tiện ích FB – Đăng nhóm, tìm nhóm, kết bạn, lọc bạn bè

**Tiện ích FB** là tiện ích Chrome giúp bạn làm các việc lặp đi lặp lại trên Facebook **ngay trong Chrome bạn đã đăng nhập sẵn**:

- **Đăng bài** (chữ + ảnh) lên nhiều nhóm, mỗi nhóm một phiên bản khác nhau (spintax hoặc AI).
- **Tìm & tham gia nhóm** theo từ khoá, có chấm điểm chất lượng nhóm.
- **Dọn nhóm** đã chết/spam, **huỷ yêu cầu tham gia** treo lâu.
- **Kết bạn hàng loạt** từ danh sách Google Sheet.
- **Lọc bạn bè** không tương tác / bị khoá / tên lạ rồi huỷ kết bạn từ từ.
- Quản lý **lời mời kết bạn đã gửi / nhận được**, gom **ứng viên** từ bình luận.

Mọi thao tác chạy **chậm, không đều nhịp như người thật** (xem [Tốc độ & an toàn](#13-tốc-độ--an-toàn)). Tiện ích **không hỏi, không lưu mật khẩu**, và mọi dữ liệu chỉ nằm trên máy bạn.

> Bản này trước đây có tên **FB Group Poster**. Từ 1.8.7 đổi tên thành **Tiện ích FB** vì không còn chỉ đăng bài. Dữ liệu, cài đặt và file sao lưu cũ vẫn dùng được bình thường.

---

## Mục lục

- [Cài đặt](#cài-đặt)
- [Cập nhật lên bản mới](#cập-nhật-lên-bản-mới)
- [Làm quen bảng điều khiển](#làm-quen-bảng-điều-khiển)
- Các mục trên thanh bên
  1. [Bài viết mẫu](#1-bài-viết-mẫu)
  2. [Chiến dịch đăng](#2-chiến-dịch-đăng)
  3. [Lịch sử](#3-lịch-sử)
  4. [Danh sách nhóm](#4-danh-sách-nhóm)
  5. [Tìm & tham gia](#5-tìm--tham-gia)
  6. [Dọn nhóm](#6-dọn-nhóm)
  7. [Yêu cầu chờ duyệt](#7-yêu-cầu-chờ-duyệt)
  8. [Kết bạn hàng loạt](#8-kết-bạn-hàng-loạt)
  9. [Lọc bạn bè](#9-lọc-bạn-bè)
  10. [Lời mời đã gửi](#10-lời-mời-đã-gửi)
  11. [Lời mời nhận được](#11-lời-mời-nhận-được)
  12. [Ứng viên](#12-ứng-viên)
  13. [Tốc độ & an toàn](#13-tốc-độ--an-toàn)
  14. [Cài đặt AI](#14-cài-đặt-ai)
  15. [Sao lưu](#15-sao-lưu)
  16. [Lịch chạy – lên lịch chạy tự động](#16-lịch-chạy--lên-lịch-chạy-tự-động)
- [Thanh tiến trình ở đáy màn hình](#thanh-tiến-trình-ở-đáy-màn-hình)
- [Cửa sổ chạy nền & nhóm tab](#cửa-sổ-chạy-nền--nhóm-tab)
- [Lời khuyên chống spam (rất quan trọng)](#lời-khuyên-chống-spam-rất-quan-trọng)
- [Hỏi đáp & xử lý sự cố](#hỏi-đáp--xử-lý-sự-cố)
- [Quyền riêng tư](#quyền-riêng-tư)
- [Dành cho người phát triển](#dành-cho-người-phát-triển)

---

## Cài đặt

**Cần có:** Chrome 116 trở lên (hoặc Edge / Cốc Cốc / Brave), đã đăng nhập Facebook trong chính trình duyệt đó.

1. Mở trang <https://github.com/Tuanh4198/fb_group_post/releases/latest>, tải file **`tien-ich-fb-<phiên bản>.zip`** (bản cũ hơn 1.8.7 có tên `fb-group-poster-<phiên bản>.zip`).
2. **Giải nén** ra một thư mục cố định, ví dụ `D:\Tools\tien-ich-fb`. **Đừng xoá hay di chuyển thư mục này** sau khi cài – Chrome chạy tiện ích từ chính thư mục đó.
3. Mở Chrome, gõ vào thanh địa chỉ: `chrome://extensions` rồi Enter.
4. Bật **Chế độ dành cho nhà phát triển** (*Developer mode*) ở góc trên bên phải.
5. Bấm **Tải tiện ích đã giải nén** (*Load unpacked*) → chọn thư mục vừa giải nén (thư mục có file `manifest.json`).
6. Bấm biểu tượng mảnh ghép 🧩 trên thanh công cụ → ghim **Tiện ích FB**.
7. Bấm vào biểu tượng tiện ích → **bảng điều khiển** mở ra trong một tab mới.

## Cập nhật lên bản mới

1. Tải file zip mới nhất ở <https://github.com/Tuanh4198/fb_group_post/releases/latest>.
2. **Giải nén đè** vào đúng thư mục cũ (chọn *Thay thế tất cả file*).
3. Vào `chrome://extensions` → bấm nút **↻ Tải lại** ở thẻ Tiện ích FB.
4. Tải lại (F5) các tab Facebook và tab bảng điều khiển đang mở.

Dữ liệu (bài mẫu, danh sách nhóm, lịch sử, cài đặt…) được giữ nguyên khi cập nhật. Để chắc ăn, hãy [Xuất JSON sao lưu](#15-sao-lưu) trước khi cập nhật. Đừng cập nhật khi đang có lượt chạy.

---

## Làm quen bảng điều khiển

- **Thanh bên trái** chia theo nhóm việc: *Đăng bài* (Bài viết mẫu, Chiến dịch đăng, Lịch sử) · *Nhóm* · *Bạn bè* · *Khách hàng* · cài đặt (Tốc độ & an toàn, Cài đặt AI, Sao lưu). Mục nào đang chạy sẽ có chấm/vòng xoay bên cạnh.
- Đầu mỗi mục có một dòng **khiên an toàn** (ví dụ *“Đăng tối đa 15–25 nhóm/lượt, cách nhau ≥ 60 giây”*) – bấm **Xem thêm** để đọc lời khuyên.
- Các màn lọc (Lọc bạn bè, Dọn nhóm, Yêu cầu chờ duyệt, Lời mời, Ứng viên) có cùng bố cục: **lựa chọn bên trái**, **bảng kết quả bên phải** với một nút thao tác chính. Phần ít dùng nằm trong mục **Nâng cao** thu gọn.
- Mọi thao tác hàng loạt (rời nhóm, huỷ kết bạn, huỷ lời mời…) đều có **Chạy thử** – đi qua từng mục, kiểm tra nút sẽ bấm nhưng **không làm thật**. Hãy luôn chạy thử trước.
- Các lượt tự động **không chạy chồng lên nhau**: đang đăng bài thì không tham gia nhóm / kết bạn cùng lúc.

---

## 1. Bài viết mẫu

Nơi soạn sẵn nội dung để đăng nhiều lần.

1. Bấm **Tạo bài mẫu**, nhập **Tên bài mẫu** và **Nội dung**.
2. **Thêm ảnh** (nên ≤ 10 ảnh/bài) bằng một trong các cách:
   - **Ctrl+V**: trên trang web, chuột phải vào ảnh → **Sao chép hình ảnh** (*Copy image*), quay lại ô nội dung (hoặc ô dán ảnh) rồi nhấn **Ctrl+V**. Nếu clipboard chỉ có chữ thì dán chữ như bình thường.
   - Nút **Dán ảnh** (lần đầu Chrome có thể hỏi quyền đọc clipboard).
   - **Thêm ảnh** để chọn file, hoặc **kéo-thả** file / ảnh từ tab khác vào.
   - Ảnh trùng tự bỏ qua; ảnh quá lớn tự thu nhỏ. Dùng nút ◀ để đổi thứ tự, ✕ để xoá.
   - Lỡ chọn *Sao chép địa chỉ hình ảnh* mà trang chặn tải thì tiện ích sẽ báo – hãy dùng *Sao chép hình ảnh*.
3. Bấm **Lưu bài mẫu**. Mỗi bài mẫu có thể **Sửa / Nhân bản / Xoá**.

### Spintax – mỗi nhóm một phiên bản

Viết các lựa chọn trong ngoặc nhọn, ngăn bằng `|`. Mỗi nhóm nhận một tổ hợp ngẫu nhiên:

```
{Chào cả nhà|Xin chào mọi người|Hello cả nhóm} 👋
Công ty {đang tuyển|cần tuyển gấp} {10|15} chuyên viên kinh doanh {khu vực Hà Nội|tại HN}.
Liên hệ {Zalo|SĐT}: 09xx xxx xxx
```

- Lồng nhau được: `{Chào|{Xin chào|Hello} {cả nhà|mọi người}}`. Ngoặc không có `|` (như `{ten}`) được giữ nguyên.
- Bấm **Xem thử biến thể** để xem một bản ngẫu nhiên; số biến thể có thể có hiện ngay bên dưới.

### AI tạo biến thể

Cần [Cài đặt AI](#14-cài-đặt-ai) trước.

1. Trong bài mẫu bấm **AI tạo biến thể** → chọn **Số lượng** (3–10), **Giọng văn** (Chuyên nghiệp / Thân thiện / Ngắn gọn / Gấp – tuyển gấp), **Yêu cầu thêm** (không bắt buộc) → **Tạo biến thể**.
2. Mỗi biến thể là một thẻ: sửa trực tiếp, **Tạo lại**, hoặc **Xoá**.
3. AI được yêu cầu **giữ nguyên** lương, SĐT, email, link, địa chỉ, số liệu… và tiện ích **tự kiểm tra**: biến thể thiếu SĐT/email/link/số tiền/ngày so với bài gốc sẽ bị **đánh dấu đỏ** – hãy sửa hoặc xoá.
4. Bấm **Lưu các biến thể**. Bài mẫu sẽ có huy hiệu “✨ N AI” và dùng được ở nguồn *Biến thể đã lưu* khi đăng.

> Luôn đọc lại bài AI: kiểm tra tự động không bắt được mọi lỗi (ví dụ đổi tên quận, số viết bằng chữ).

---

## 2. Chiến dịch đăng

Đăng một bài lên nhiều nhóm. Màn hình chia **4 bước** rồi bấm **Bắt đầu đăng**.

### Bước 1 – Chọn bài viết
- **Bài viết mẫu**: chọn từ thư viện ở mục 1.
- **Bài theo ngày**: soạn bài riêng cho một ngày ngay tại đây (nút **Hôm nay / Ngày mai** hoặc chọn ngày để chuẩn bị trước). Có spintax, ảnh (Ctrl+V, kéo-thả), **AI tạo biến thể**, nút **Xoá bài ngày này**. Bài theo ngày **tự lưu**, không vào thư viện và **tự xoá sau 30 ngày**.

### Bước 2 – Chọn nhóm
- Tích một hoặc nhiều **Danh sách nhóm**. Mở **Chọn từng nhóm** để bỏ tích bớt (có **Chọn tất cả / Bỏ chọn tất cả**).
- **Giới hạn tối đa N nhóm/lượt** (mặc định **20**).
- **Trộn thứ tự nhóm** (bật sẵn): mỗi lượt đi theo thứ tự ngẫu nhiên.
- **Chỉ đăng nhóm chưa đăng trong chu kỳ** (bật sẵn) với **Chu kỳ**:
  - *Mỗi ngày đăng lại từ đầu* (mặc định) – hôm sau đăng lại cả danh sách;
  - *Đến khi đăng hết danh sách* – chỉ đăng lại khi đã đi hết một vòng.
  - Nút **Bắt đầu lại** = coi như chưa đăng nhóm nào.
  - Nhóm **Lỗi** được tính là *chưa đăng* (lượt sau thử lại); **Thành công** và **Chờ duyệt** tính là *đã đăng*.

### Bước 3 – Nguồn nội dung
- **Bài gốc (spintax)** – mỗi nhóm một bản spintax ngẫu nhiên.
- **Biến thể đã lưu (xoay vòng)** – chia đều các biến thể AI đã lưu của bài mẫu cho các nhóm. Không gọi AI khi đang đăng.
- **AI tạo theo số nhóm** – tạo trước **mỗi nhóm một bài riêng**, duyệt rồi mới đăng:
  1. Chọn **Giọng văn**, **Số bài mỗi lần gọi** (mặc định 10), **Yêu cầu thêm**. Tích **Dùng kho biến thể trước, thiếu thì AI tạo thêm** (bật sẵn) để tiết kiệm lượt gọi AI.
  2. Xem ước tính số lần gọi AI, rồi bấm **Tạo bài cho các nhóm**.
  3. Hộp **Duyệt bài AI cho từng nhóm** tự mở: mỗi nhóm một thẻ, sửa được, **Tạo lại** từng bài. Thẻ **Chưa đạt** (đỏ – thiếu thông tin quan trọng) nếu không sửa sẽ đăng **bài gốc**; thẻ **Lưu ý** (vàng – gần trùng / mất dấu) vẫn đăng. Đóng hộp rồi mở lại bằng **Xem & duyệt bài**.
  4. Bấm **Duyệt tất cả & Bắt đầu đăng**, hoặc **Duyệt & Hẹn giờ** để chọn giờ đăng (xem mục Lịch chạy). Khi đăng không gọi AI nữa.
  - AI lỗi (chưa cài, hết hạn mức, mất mạng…) thì nhóm đó dùng bài gốc, ghi “AI lỗi → dùng bài gốc”.

### Bước 4 – Cách đăng
- **Tự động bấm Đăng** – điền nội dung, ảnh rồi tự bấm Đăng.
- **Bán tự động** – điền sẵn, viền vàng + dòng “Kiểm tra rồi bấm Đăng”; **bạn tự bấm Đăng** (chờ tối đa 5 phút/nhóm). *Nên dùng khi mới bắt đầu.*
- Khoảng chờ giữa 2 nhóm lấy theo **Nhịp chạy** ở mục [Tốc độ & an toàn](#13-tốc-độ--an-toàn) (dòng “Nhịp chạy: An toàn – … **Thay đổi**”).

### Chạy và điều khiển
1. Bấm **Bắt đầu đăng**. Tiện ích mở [một cửa sổ Chrome riêng](#cửa-sổ-chạy-nền--nhóm-tab) và đăng lần lượt từng nhóm. Bạn vẫn dùng máy bình thường.
2. Khung **Tiến trình** hiện từng nhóm: *Chờ / Đang đăng / Thành công / Chờ duyệt / Lỗi / Bỏ qua / Đã hủy*, nguồn nội dung, thời gian, ghi chú lỗi, và đếm ngược tới nhóm kế tiếp.
3. Nút điều khiển (ở khung Tiến trình và [thanh đáy](#thanh-tiến-trình-ở-đáy-màn-hình)):
   - **Tạm dừng / Tiếp tục** – nhóm đang đăng dở vẫn được làm xong rồi mới dừng.
   - **Bỏ qua** nhóm hiện tại · **Dừng** (huỷ các nhóm còn lại) · **Xem tab** đang đăng.
4. Facebook báo **bị chặn / giới hạn tính năng** → lượt chạy **tự dừng ngay**.
5. Tắt trình duyệt giữa chừng → mở lại sẽ ở trạng thái **Tạm dừng**, bấm **Tiếp tục**.

### Đăng tiếp phần còn lại
Khi danh sách mới đăng được một phần (ví dụ 10/17 nhóm do giới hạn N nhóm/lượt), đầu khung **Thiết lập lượt đăng** hiện “Còn 7/17 nhóm chưa đăng hôm nay” và nút **Đăng tiếp phần còn lại** – bấm một lần là chạy tiếp với thiết lập hiện tại. Dưới bảng Tiến trình cũng có mục **Chưa đăng ở lượt này** kèm nút **Đăng tiếp**.

### Báo cáo nhóm chờ duyệt
Tiện ích nhận ra thông báo “bài viết đang chờ phê duyệt” (tiếng Việt và tiếng Anh). Cuối lượt có khung **Nhóm chờ duyệt (N)** liệt kê link nhóm + thời gian, có nút **Sao chép**; thông báo của Chrome cũng liệt kê các nhóm này.

### Nhóm Mua & bán
Với nhóm dạng **Mua và bán** (không có ô “Bạn viết gì đi…” ở trang chính), tiện ích **tự chuyển sang tab “Thảo luận”** của nhóm rồi đăng bài thường ở đó – bạn không cần làm gì thêm. Tiện ích không đăng dạng “bài bán hàng” (có giá, danh mục).

### Mẹo
- Nút **Sao chép nhật ký lỗi** (menu ⋯ của khung Tiến trình) để gửi cho người hỗ trợ khi có lỗi lạ.
- Dòng **Hôm nay đã đăng: N nhóm** giúp bạn tự kiểm soát số bài mỗi ngày.

---

## 3. Lịch sử

- Mỗi lượt đăng được lưu lại (tối đa 300 lượt gần nhất). Bấm vào một lượt để xem từng nhóm, nội dung đã đăng và danh sách nhóm chờ duyệt.
- Lọc theo trạng thái (*Thành công / Chờ duyệt / Lỗi / Bỏ qua / Đã hủy*), **Xuất CSV** (mở bằng Excel, đúng tiếng Việt), **Xoá lịch sử**.
- **Theo dõi bài đã đăng**: tiện ích tự kiểm tra lại khoảng 6 giờ và 24 giờ sau mỗi chiến dịch xem bài **còn hiển thị / đang chờ duyệt / đã bị gỡ**, kèm cảm xúc và bình luận. Bấm **Kiểm tra lại** để kiểm tra ngay.

---

## 4. Danh sách nhóm

Gom các nhóm theo khu vực hoặc chủ đề để chọn nhanh khi đăng.

1. Bấm **Tạo danh sách**, đặt **Tên danh sách** (ví dụ “Nhóm BĐS Hà Nội”).
2. Dán vào ô **Dán nhiều nhóm** – mỗi dòng **một link hoặc ID nhóm**, ghi chú sau dấu `|`:
   ```
   https://www.facebook.com/groups/123456789012345/ | BĐS Cầu Giấy
   987654321098765 | Việc làm Hà Nội
   facebook.com/groups/muabannhadathanoi
   # dòng bắt đầu bằng # sẽ bị bỏ qua
   ```
   Bấm **Thêm nhóm** (hoặc Ctrl+Enter).
3. **Tự lọc trùng**: link dạng www / m / web / fb.com, có đường dẫn phụ hay `?ref=…` đều được coi là cùng một nhóm. Nhóm trùng trong nội dung vừa dán hoặc **đã có sẵn** trong danh sách bị bỏ qua, có thông báo “Đã thêm X nhóm, bỏ qua Y nhóm trùng”, nút xem dòng bị bỏ qua và **Hoàn tác**. Dòng sai được giữ lại trong ô để bạn sửa.
4. Bảng nhóm hiện link, **ghi chú** (sửa trực tiếp), nhãn, **lần đăng cuối** và **điểm nhóm** (nếu đã chấm ở mục Tìm & tham gia).
   - Nhóm đã có ở **danh sách khác** vẫn được thêm, kèm nhãn **“Có trong: …”**.
   - Nút **Xóa các nhóm trùng giữa các danh sách** chỉ **tích chọn sẵn** các nhóm trùng để bạn xem – không tự xoá.
   - Xoá luôn hỏi xác nhận và có **Hoàn tác**.
5. Danh sách đã lưu thì mọi thay đổi lưu ngay; danh sách mới bấm **Lưu danh sách**.

---

## 5. Tìm & tham gia

Tìm nhóm Facebook theo từ khoá, chấm điểm, rồi tham gia những nhóm tốt.

### Cụm từ khoá
1. Bấm **Tạo cụm đầu tiên** / **Cụm mới**, đặt **Tên cụm** (ví dụ “Sale BĐS Hà Nội”), nhập **mỗi dòng một từ khoá**.
2. Mỗi cụm gắn với **một danh sách nhóm cùng tên** (tự tạo nếu chưa có) – nhóm tham gia được sẽ tự vào danh sách đó.
3. Các cụm hiện thành thẻ; mỗi cụm có **Sửa từ khoá**, **Xoá cụm**.

### Hai chế độ
Chọn bằng nút **Tìm & đề xuất** / **Tìm & tham gia luôn** (lưu riêng cho từng cụm):

| Chế độ | Tiện ích làm gì |
|---|---|
| **Tìm & đề xuất** (mặc định) | Tìm + chấm điểm, rồi hiện danh sách ở tab **Đề xuất**. **Không tham gia gì** – bạn tự chọn. |
| **Tìm & tham gia luôn** | Tìm + chấm điểm xong **tự tham gia** các nhóm đạt bộ lọc ở tab Đề xuất, **điểm cao trước**, trong giới hạn ngày. Ô **tối đa … nhóm** để giới hạn mỗi lượt (trống = không giới hạn). Nhóm không được tham gia vẫn hiện kèm lý do (“Dưới điểm tối thiểu”, “Vượt giới hạn hôm nay”…). |

Bấm **Lưu, tìm & đề xuất** (hoặc **Lưu, tìm & tham gia luôn**). Tiện ích tìm trong cửa sổ chạy nền, mỗi từ khoá lấy tối đa 20 nhóm (đổi ở **Số nhóm tối đa mỗi từ khoá**).

### Chấm điểm chất lượng nhóm
- Sau khi tìm, tiện ích tự mở trang **Giới thiệu** của từng nhóm (và xem ~8 bài mới nhất) để đọc: số thành viên, bài hôm nay / trong tháng, thành viên mới, tuổi nhóm, công khai/riêng tư, tương tác trung bình.
- Mỗi nhóm có **điểm 0–100**: **Tốt ≥ 70**, **Trung bình ≥ 45**, còn lại là Kém. Bấm vào điểm để xem lý do. Có trừ điểm nhóm mua bán, tên có dấu hiệu spam, nhiều bài ít tương tác, lâu không có bài mới; có cộng/trừ theo **lịch sử đăng của bạn** vào nhóm đó.
- Trọng số (Quy mô, Hoạt động, Tương tác, Đúng chủ đề, Tăng trưởng, Lịch sử đăng của bạn) chỉnh ở tab **Từ khoá & bộ lọc → Nâng cao**. Nhóm đã chấm trong 14 ngày không chấm lại (nút **Chấm điểm lại** nếu cần).

### Lọc, chọn, tham gia
1. Tab **Đề xuất**: lọc **Thành viên từ** (mặc định 1.000), **Điểm** (Mọi điểm / từ 45 / từ 70), **Quyền riêng tư**, **Sắp xếp**, **Ẩn nhóm đã tham gia**.
2. Tích các nhóm muốn lấy, rồi:
   - **Lưu vào danh sách** – chỉ lưu link vào danh sách của cụm;
   - **Chạy thử** – mở từng nhóm, kiểm tra nút Tham gia, không bấm;
   - **Tham gia nhóm đã chọn**.
3. Khi tham gia, tiện ích:
   - chỉ bấm **Tham gia nhóm** ở đầu trang (không bấm nhầm nhóm gợi ý), luôn tham gia bằng **trang cá nhân** (không dùng Trang);
   - nhóm hỏi **câu hỏi** → **không tự trả lời**, ghi lại để bạn tự vào trả lời;
   - nhóm yêu cầu **đồng ý quy tắc** → mặc định không tự đồng ý (bật **Tự đồng ý quy tắc nhóm** nếu muốn, chỉ áp dụng khi nhóm không có câu hỏi);
   - **không bao giờ tự rời nhóm**.
4. Giới hạn: **Giới hạn tham gia mỗi ngày** mặc định **15** (và giới hạn của chế độ ở mục Tốc độ & an toàn – lấy mức chặt hơn). Hết lượt thì để mai.
5. Tab **Đã tham gia** và **Lịch sử**: các nhóm đã bấm tham gia và kết quả (Đã tham gia / Chờ duyệt / Cần trả lời câu hỏi…), có **Xuất CSV**.

### Tìm không ra nhóm?
Chọn **Kiểm tra trang tìm nhóm** trong menu ⋯ của cụm (hoặc tab **Từ khoá & bộ lọc → Nâng cao**), nhập từ khoá thử → **Kiểm tra** (tìm thử 1 từ khoá và đọc trang Giới thiệu của nhóm đầu tiên, không tham gia gì) → **Sao chép nhật ký lỗi** gửi cho người hỗ trợ.

---

## 6. Dọn nhóm

Tìm nhóm đã chết, spam hoặc không bao giờ duyệt bài của bạn, rồi rời nhóm hoặc bỏ khỏi danh sách đăng.

1. Bấm **Tải nhóm đã tham gia** (lần đầu mở mục này cũng tự tải).
2. Bên trái, tích các điều kiện trong **Tìm nhóm cần dọn**:
   - Bạn không vào nhóm hơn **N tháng** (mặc định 12) · Nhóm chết · Nhóm spam · Không bao giờ duyệt bài của bạn · Hay gỡ bài của bạn · Không truy cập được · Điểm hoạt động dưới **N** (mặc định 50) · Không có trong danh sách đăng.
3. Bảng kết quả hiện nhóm, **Bạn vào lần cuối**, bài/tháng, điểm. Tích các nhóm rồi:
   - **Bỏ khỏi danh sách** – chỉ xoá khỏi danh sách đăng của tiện ích, vẫn ở trong nhóm;
   - **Rời nhóm (k)** – mở hộp xác nhận, nên bấm **Chạy thử** trước. *Rời nhóm không hoàn tác được* (nhóm riêng tư phải xin vào lại).
4. Mặc định rời nhóm cách nhau 1–3 phút, tối đa ~20 nhóm/ngày.
5. **Nâng cao: bài đã đăng** → **Kiểm tra bài đã đăng** để biết bài còn hiển thị / chờ duyệt / bị gỡ (dữ liệu này cũng dùng cho mục Ứng viên).

---

## 7. Yêu cầu chờ duyệt

Các nhóm bạn đã xin tham gia nhưng chưa được duyệt.

1. Bấm **Tải lại từ Facebook** để đọc mục “Yêu cầu tham gia đang chờ” (danh sách cũng gồm các yêu cầu gửi bằng mục Tìm & tham gia).
2. Lọc: **Gửi cách đây hơn N ngày** (mặc định 7), **Nhóm cần trả lời câu hỏi**.
3. Tích rồi bấm **Hủy yêu cầu (k)** (có Chạy thử), hoặc mở nhóm để tự trả lời câu hỏi.
4. Mặc định huỷ cách nhau 45 giây – 2,5 phút, tối đa ~20/ngày.

> Nhiều yêu cầu treo lâu không được duyệt làm tài khoản bị đánh giá xấu – nên dọn định kỳ.

---

## 8. Kết bạn hàng loạt

Gửi lời mời kết bạn cho từng người trong danh sách Google Sheet, từ từ như người thật.

### Chuẩn bị Google Sheet
- Mỗi dòng một người, gồm cột **Tên**, cột **UID hoặc link trang cá nhân** (`100012345678`, `facebook.com/profile.php?id=…`, `facebook.com/ten.nguoi.dung`) và cột **Đã gửi** (ô TRUE = bỏ qua người đó).
- Tiện ích tự nhận cột theo tên tiêu đề (Tên / UID, Link / Đã gửi). Không nhận ra thì dùng mẫu **A = tên, E = UID, G = đã gửi**. Muốn chọn tay: **Sửa nguồn & cột → Nâng cao: dòng tiêu đề & cột**.
- Sheet phải mở được bằng tài khoản Google đang đăng nhập trong Chrome, hoặc chia sẻ “**Bất kỳ ai có đường liên kết** đều có thể xem”.

### Thêm danh sách
1. Bấm **Thêm danh sách đầu tiên** / **Danh sách mới**, đặt **Tên danh sách**.
2. Chọn **Google Sheet** và dán link (giữ phần `#gid=…` để đọc đúng trang tính), hoặc **Dán / nhập CSV**.
3. Bấm **Lưu & tải danh sách**. Bảng hiện từng người với trạng thái. Sheet thay đổi thì bấm **Tải lại từ Sheet**.

### Chạy thử, rồi kết bạn
1. **Chạy thử**: mở từng trang cá nhân, tìm nút *Thêm bạn bè* và báo trạng thái (đã là bạn, đã gửi trước, chỉ theo dõi…) – **không gửi lời mời**, không tính vào giới hạn.
2. **Bắt đầu kết bạn** → hộp **Bắt đầu kết bạn**:
   - **Số người lượt này** (mặc định theo chế độ An toàn: 10–15 người/lượt; không vượt quá giới hạn hôm nay / tuần / số người còn lại);
   - **Nghỉ giữa 2 lời mời (giây)**;
   - thay đổi ở đây **chỉ áp dụng cho lượt này**.
3. Bấm **Bắt đầu**. Với mỗi người, tiện ích mở trang cá nhân, đọc lướt vài giây, bấm **một lần** nút *Thêm bạn bè* ở đầu trang và kiểm tra lại. Không nhắn tin, không chọc, không theo dõi, không bấm vào khu “Những người bạn có thể biết”. Mỗi UID chỉ được gửi **một lần**.
4. Giới hạn chế độ An toàn: ~40 lời mời/ngày, ~200/tuần. Facebook chặn / yêu cầu xác minh → dừng ngay và **tạm nghỉ 2 ngày**.
5. Tab **Lịch sử** ghi từng lời mời; tab **Lịch tự chạy**: bật “Tự chạy mỗi ngày”, nhập **Khung giờ** (ví dụ `9:00, 12:00, 15:00`, lệch ngẫu nhiên ±15 phút) và chọn **Danh sách**; mỗi lượt tự tải lại Sheet trước khi gửi.
6. Nhiều lời mời gửi hơn 3 ngày chưa được đồng ý → tiện ích nhắc bạn vào mục [Lời mời đã gửi](#10-lời-mời-đã-gửi) để huỷ bớt.

### Ghi kết quả lại vào Sheet (Apps Script – tuỳ chọn, làm 1 lần mỗi Sheet)
1. Bấm **Ghi kết quả lại vào Sheet…** → **Sao chép mã**.
2. Mở Sheet → **Tiện ích mở rộng → Apps Script**, xoá mã có sẵn, dán mã vừa sao chép, bấm **Lưu**.
3. **Triển khai → Tuỳ chọn triển khai mới → Ứng dụng web**; *Thực thi dưới dạng*: **Tôi**; *Ai có quyền truy cập*: **Bất kỳ ai**. Cho phép quyền khi Google hỏi.
4. Sao chép **URL ứng dụng web** (kết thúc bằng `/exec`), dán vào ô trong tiện ích, chọn **Cột “đã gửi”** / **Cột ghi chú**, (tuỳ chọn) **Mã bí mật** trùng với `TOKEN` trong mã, tích **Ghi kết quả vào Sheet sau mỗi lời mời** → **Kiểm tra kết nối** → **Lưu**.

Không muốn dùng Apps Script: **Sao chép cột kết quả** (mỗi dòng TRUE / trống, khớp thứ tự dòng Sheet) rồi dán vào cột “đã gửi”, hoặc **Xuất CSV**.

---

## 9. Lọc bạn bè

Tìm bạn bè lâu không tương tác, tài khoản bị khoá, tên lạ… rồi huỷ kết bạn từ từ.

1. Bấm **Tải danh sách bạn bè** (khoảng 1 phút cho 1.000 bạn; mở lần đầu cũng tự tải).
2. Bên trái, bật các điều kiện trong **Tìm kiếm bạn bè cần lọc** (bật nhiều điều kiện thì người trong kết quả phải thoả **tất cả**):
   - **Mức độ tương tác với bạn** – bấm **(Tải dữ liệu)** để quét các bài gần nhất trên trang cá nhân của bạn (ai bày tỏ cảm xúc, bình luận) và tin nhắn 1–1; rồi chọn *Không tương tác* hoặc *Ít cảm xúc / Ít bình luận / Ít nhắn tin / Tổng tương tác* dưới N. Mặc định quét 50 bài (5–15 phút), đổi ở **Nâng cao → Cài đặt quét & kiểm tra API**.
   - **Tài khoản bị khóa hoặc vô hiệu hóa** · **Tên chứa ký tự đặc biệt** (emoji, ký hiệu, chữ “kiểu”) · **Không có ảnh đại diện** · **Giới tính** · **Số lượng bạn chung dưới** N.
3. Bấm **Xem kết quả**. Bảng hiện ID, tên, bạn chung, cảm xúc, bình luận, tin nhắn; tìm theo tên/ID, chọn từng người hoặc tất cả, **Xuất CSV**.
4. Bấm **Hủy kết bạn (k)** → hộp xác nhận cho biết số người và thời gian ước tính. Bấm **Chạy thử** trước, rồi **Hủy kết bạn**. *Huỷ kết bạn không hoàn tác được.*
5. Nhịp An toàn: 1–3 phút giữa 2 lần huỷ, tối đa ~30 người/ngày. Facebook báo giới hạn / xác minh → dừng ngay, tạm nghỉ 24 giờ.
6. **Nâng cao**: **Bạn tương tác nhiều** (gắn thẻ, ghi chú, xuất CSV) · **Lịch sử lọc** · **Cài đặt quét & kiểm tra API** (nút **Kiểm tra API**, **Bỏ tạm nghỉ**).

> Tải lại danh sách / dữ liệu tương tác nhiều lần trong 24 giờ có thể bị Facebook chặn tính năng – tiện ích sẽ hỏi lại trước.

---

## 10. Lời mời đã gửi

Lời mời kết bạn chưa được chấp nhận. Facebook tính cả lời mời đang chờ, nên huỷ bớt lời mời cũ giúp tránh bị giới hạn kết bạn.

1. Danh sách gồm lời mời gửi bằng **Kết bạn hàng loạt**; bấm **Tải từ Facebook** để đọc cả lời mời gửi ngoài tiện ích (trang Bạn bè → Lời mời đã gửi).
2. Lọc **Gửi cách đây hơn N ngày** (mặc định 14), **Chỉ lời mời gửi bằng Kết bạn hàng loạt**.
3. Tích rồi bấm **Hủy lời mời (k)** (có Chạy thử). Mặc định cách nhau 30–90 giây, tối đa ~40/ngày.

## 11. Lời mời nhận được

1. Bấm **Tải lời mời** – tiện ích đọc trang Bạn bè → Lời mời kết bạn.
2. Lọc: **Có ảnh đại diện**, **Tên bình thường (không ký tự đặc biệt)**, **Số lượng bạn chung từ** N (mặc định 3).
3. Tích rồi bấm **Chấp nhận (k)** hoặc **Xoá lời mời (k)** (người bị xoá không nhận được thông báo). Có Chạy thử. Mặc định cách nhau 30–90 giây, tối đa ~40/ngày.

---

## 12. Ứng viên

Gom những người bình luận dưới bài **của chính bạn** trong nhóm – hữu ích để tìm ứng viên / khách quan tâm.

1. Cần **Kiểm tra bài đã đăng** trước (nút ngay trong mục này hoặc ở Dọn nhóm) để biết bài nào còn hiển thị.
2. Bấm **Gom người bình luận**. Tiện ích đọc bình luận, tìm **số điện thoại, email** và từ thể hiện ý định (“ib”, “quan tâm”, “ứng tuyển”, “giá”…) rồi chấm **điểm quan tâm**.
3. Lọc **Có số điện thoại hoặc email**, **Điểm quan tâm từ** N (mặc định 4).
4. **Sao chép**, **Xuất CSV**, hoặc **Gửi sang Kết bạn (k)** – thêm vào một danh sách ở mục Kết bạn hàng loạt (người đã là bạn / đã có trong danh sách được bỏ qua; lời mời chỉ gửi khi bạn chạy lượt kết bạn).

---

## 13. Tốc độ & an toàn

Một bộ “nhịp chạy” dùng chung cho **mọi** lượt tự động. Chọn một chế độ:

| Chế độ | Giữa 2 bài đăng | Nghỉ giải lao | Tối đa mỗi ngày (ví dụ) | Giờ chạy |
|---|---|---|---|---|
| **An toàn** (mặc định) | 2–5 phút | 10–25 phút sau mỗi 3–5 thao tác | 20 bài, 10 nhóm tham gia, 40 lời mời kết bạn, 30 huỷ kết bạn | 7:30–22:00 |
| **Vừa** | 1–3 phút | 5–15 phút sau mỗi 4–6 thao tác | 35 bài, 20 nhóm tham gia, 60 lời mời | 7:00–23:00 |
| **Nhanh** ⚠ | 30–90 giây | 3–8 phút sau mỗi 5–6 thao tác | 50 bài, 30 nhóm tham gia, 80 lời mời | 6:00–24:00 |
| **Tuỳ chỉnh** | tự đặt cho từng loại | tự đặt / tắt | tự đặt | tự đặt / tắt |

> **Nhanh** dễ bị Facebook giới hạn – chỉ dùng cho tài khoản lâu năm, hoạt động đều.

Ở chế độ **Tuỳ chỉnh** bạn đặt được khoảng chờ tối thiểu/tối đa cho từng loại thao tác (bài đăng, tham gia, tìm, đánh giá, kết bạn, huỷ kết bạn, rời nhóm, huỷ yêu cầu, huỷ lời mời, xử lý lời mời), số người mỗi lượt kết bạn, nghỉ giải lao, **Chỉ chạy trong khung giờ**, **Tối đa mỗi ngày** cho từng loại, giãn cách giữa các lượt.

Các tuỳ chọn khác:
- **Tài khoản mới/ít hoạt động** – giới hạn ngày bắt đầu từ 30% rồi tăng dần trong 7 ngày. Nên bật cho nick mới.
- **Tự đóng cửa sổ tự động khi xong** (bật sẵn) – xem [Cửa sổ chạy nền](#cửa-sổ-chạy-nền--nhóm-tab).
- **Nâng cao: thao tác giống người thật** – *Gõ như người* (gõ từng cụm 1–6 ký tự, bài dài hơn ~800 ký tự thì dán), gõ từ khoá vào ô tìm kiếm của Facebook, cuộn & dừng đọc 3–10 giây trước khi đăng / tham gia, xáo trộn thứ tự nhóm khi tham gia / đánh giá.

Ngoài giờ chạy, lượt chạy tự chờ và **tự chạy tiếp** khi tới giờ (“Ngoài giờ hoạt động – tiếp tục lúc 7:42”). Chạm giới hạn ngày → dừng, phần còn lại để mai.

---

## 14. Cài đặt AI

AI dùng để viết lại bài thành nhiều phiên bản. Tiện ích gọi AI qua **OmniRoute** – cổng AI (tương thích OpenAI) bạn tự chạy trên máy này hoặc máy chủ riêng; OmniRoute chuyển tiếp tới model thật (OpenAI, Claude, Gemini, model miễn phí…).

1. Cài và chạy OmniRoute, thêm ít nhất một nhà cung cấp trong trang quản trị của OmniRoute.
2. Vào **Cài đặt AI (OmniRoute)**:
   - **Địa chỉ OmniRoute**: mặc định `http://localhost:20128/v1`. Bản tự host: `https://ten-mien-cua-ban/v1` (thiếu `/v1` tiện ích tự thêm).
   - **API key (không bắt buộc)**: chỉ cần nếu OmniRoute của bạn bật yêu cầu key (lấy ở OmniRoute → API Keys). Nút **Hiện** để xem, **Xoá key** để xoá.
   - **Không cần chọn model**: tiện ích dùng combo **chung** (phải có sẵn combo tên này trong OmniRoute), tự chuyển sang model khác khi lỗi.
3. Bấm **Lưu cài đặt AI** hoặc **Kiểm tra kết nối**. Lần đầu Chrome hỏi **quyền truy cập địa chỉ** OmniRoute → chọn **Cho phép**.
4. **Nâng cao: model riêng, thời gian chờ**:
   - **Model hoặc combo riêng** (để trống = chung) – chỉ điền khi muốn ép dùng một combo / model cụ thể; nút **Tải danh sách** để chọn từ OmniRoute.
   - **Thời gian chờ mỗi lần gọi** (10–600 giây, mặc định 90).

Lỗi thường gặp: *Không kết nối được OmniRoute* (chưa chạy / sai địa chỉ) · *sai hoặc thiếu API key* · *HTTP 404* (thiếu `/v1`) · *429* (hết hạn mức – tiện ích tự chờ và thử lại 1 lần).

> Key chỉ lưu trên máy này và **không** nằm trong file sao lưu. Nội dung bài sẽ được gửi tới OmniRoute và nhà cung cấp phía sau – đừng đưa thông tin nhạy cảm vào bài mẫu.

---

## 15. Sao lưu

- **Xuất JSON** – lưu toàn bộ bài mẫu (kèm ảnh, biến thể AI), bài theo ngày, danh sách nhóm, cài đặt, nhịp chạy, lịch sử ra một file `tien-ich-fb-backup-<ngày giờ>.json`.
- **Nhập JSON** – khôi phục (ví dụ trên máy mới). **Thay thế toàn bộ** dữ liệu hiện có, có hỏi xác nhận. Nhập được cả file sao lưu tạo bởi bản cũ (FB Group Poster). Hãy dừng lượt đang chạy trước khi nhập.
- File sao lưu **không chứa API key OmniRoute** – sang máy mới cần nhập lại key (địa chỉ vẫn được giữ).
- File sao lưu có cả **lịch chạy**. Khi nhập, mọi lịch về trạng thái **tắt** để không tự chạy bất ngờ – vào mục **Lịch chạy** bật lại lịch cần dùng.
- Dòng **dung lượng** cho biết dữ liệu và ảnh đang chiếm bao nhiêu. Nút **Dọn dẹp** xoá ngay nhật ký cũ, ảnh không còn bài nào dùng và dữ liệu tạm của các lượt đã xong. **Không** xoá bài mẫu, danh sách nhóm, lịch sử gửi lời mời (để không gửi trùng) và cài đặt. Việc dọn dẹp này cũng tự chạy mỗi ngày khi không có lượt nào đang chạy.

---

## 16. Lịch chạy – lên lịch chạy tự động

Thay vì bấm chạy ngay, bạn có thể **hẹn giờ** cho mọi việc chạy lâu: đăng bài, tìm nhóm (cả “Tìm & đề xuất” lẫn “Tìm & tham gia luôn”), tham gia nhóm đã chọn, kết bạn hàng loạt, tải lại / huỷ kết bạn ở Lọc bạn bè, tải nhóm đã tham gia, kiểm tra bài đã đăng, rời nhóm, huỷ yêu cầu tham gia, tải / huỷ / chấp nhận / xoá lời mời kết bạn, gom người bình luận. Cứ để máy và Chrome mở, tới giờ tiện ích tự chạy.

### Hẹn giờ

1. Ở từng mục, chuẩn bị như khi chạy ngay (chọn bài mẫu và nhóm, chọn người, chọn chế độ…).
2. Bấm **nút đồng hồ** ngay bên phải nút bắt đầu (ví dụ cạnh “Bắt đầu đăng”). Với các hộp xác nhận (Bắt đầu kết bạn, Hủy kết bạn, Rời nhóm, Hủy lời mời…), bấm **Hẹn giờ** thay cho **Chạy ngay**.
3. Chọn cách lặp:
   - **Một lần** – một ngày giờ cụ thể.
   - **Hằng ngày** – một giờ cố định, chọn các thứ trong tuần (ví dụ chỉ Thứ 2–6).
   - **Lặp mỗi N giờ** – từ một mốc, cứ N giờ chạy một lần (1–24 giờ).
4. Hộp hiện **lần chạy tới**. Nếu giờ đó nằm ngoài **giờ hoạt động** ở mục Tốc độ & an toàn, có dòng cảnh báo: tới giờ lượt sẽ chờ tới khi mở giờ rồi mới chạy.
5. Bấm **Lưu lịch**.

Lịch lưu **đúng thiết lập lúc bạn hẹn** (bài mẫu, nhóm, giới hạn số nhóm, số người, khoảng nghỉ, danh sách người được chọn…). Tới giờ, tiện ích bắt đầu y như bạn vừa bấm nút lúc đó: vẫn kiểm tra giới hạn mỗi ngày, giờ hoạt động, tạm nghỉ an toàn. Bài mẫu dùng **nội dung mới nhất** lúc chạy. “Bài theo ngày” lặp hằng ngày sẽ dùng bài của ngày chạy.

> Nguồn nội dung **“AI tạo theo số nhóm”**: bấm nút đồng hồ → hộp **Duyệt bài AI cho từng nhóm** mở ra (chưa tạo bài thì bấm **Tạo bài cho các nhóm** trước) → xem, sửa rồi bấm **Duyệt & Hẹn giờ** → chọn giờ. Tới giờ tiện ích đăng **đúng các bài bạn đã duyệt**, không gọi AI lại. Loại này chỉ hẹn được **Một lần** (lặp lại sẽ đăng lại y hệt các bài) – muốn đăng định kỳ, hãy chọn “Bài gốc (spintax)” hoặc “Biến thể đã lưu”.

### Mục “Lịch chạy”

- Thanh bên có mục **Lịch chạy**, kèm số lịch đang bật. Mỗi lịch hiện: loại việc, tên, quy tắc lặp, **lần chạy tới** và **kết quả lần trước** (đã bắt đầu / không chạy được vì sao / bỏ lỡ / bỏ qua vì đang bận).
- **Công tắc** để bật/tắt, **Chạy ngay** (chạy luôn, lịch giữ nguyên), **Sửa** (đổi tên, giờ, cách lặp – thiết lập lượt chạy giữ nguyên), **Xoá**.
- Tới giờ có **thông báo** của Windows cho biết lịch đã bắt đầu hay vì sao không chạy.

### Tới giờ mà…

- **Đang có lượt khác chạy hoặc tạm dừng** (mọi mục dùng chung một cửa sổ chạy nền nên chỉ chạy một việc một lúc): tiện ích chờ, thử lại mỗi phút, tối đa 2 giờ. Quá 2 giờ thì ghi “Bỏ qua vì đang bận” và chờ lần sau.
- **Máy đang ngủ / Chrome đang đóng**: nếu máy thức lại trong vòng 60 phút sau giờ hẹn, lịch vẫn chạy một lần. Muộn hơn thì ghi “Bỏ lỡ” và chờ lần sau.
- **Ngoài giờ hoạt động**: chờ tới giờ mở rồi mới chạy.
- **Đã đủ giới hạn hôm nay** hoặc đang tạm nghỉ vì Facebook giới hạn: không chạy, ghi lý do.

### Treo máy, treo Chrome

- Khi có ít nhất một lịch đang bật, tiện ích **giữ cho máy không tự ngủ** (màn hình vẫn có thể tắt). Xoá hoặc tắt hết lịch thì máy ngủ bình thường lại.
- Vẫn phải **để máy bật và Chrome đang chạy**. Gập nắp laptop, bấm Ngủ (Sleep) hay tắt máy thì lịch không chạy được.
- **Muốn đóng hết cửa sổ Chrome mà lịch vẫn chạy** (Windows): mở Chrome › **Cài đặt** › **Hệ thống** (hoặc gõ `chrome://settings/system`), bật **“Tiếp tục chạy các ứng dụng nền khi đóng Google Chrome”** (tiếng Anh: *Continue running background apps when Google Chrome is closed*). Khi đó đóng cửa sổ, Chrome vẫn chạy ở **khay hệ thống** (biểu tượng Chrome ở góc dưới phải), tới giờ tiện ích tự mở cửa sổ chạy nền. Đừng chọn **Thoát** ở biểu tượng đó. Mục Lịch chạy có nút **Mở cài đặt Hệ thống**.
- Với laptop: nên **cắm sạc**. Tiện ích đã giữ máy thức khi có lịch, nhưng **gập nắp** vẫn làm máy ngủ. Nếu muốn gập nắp mà máy vẫn chạy: Windows › **Control Panel › Power Options › Choose what closing the lid does** (Tùy chọn nguồn › chọn việc khi đóng nắp) › “When I close the lid – Plugged in” chọn **Do nothing** (Không làm gì). Không cần đổi “Screen and sleep” (Màn hình và chế độ ngủ) trong Cài đặt Windows.

---

## Thanh tiến trình ở đáy màn hình

- Mọi việc đang chạy hiện ở **một thanh cố định dưới đáy** bảng điều khiển: tên việc, trạng thái, x/y, %, mục đang làm, đếm ngược nghỉ, và các nút **Tạm dừng / Tiếp tục / Bỏ qua / Dừng / Xem tab**.
- Bấm vào thanh để mở **bảng chi tiết**. Nhiều việc cùng lúc: tối đa 3 hàng, còn lại gom vào “+N”.
- Lượt đã xong có nút **✕** để đóng khỏi thanh.
- Nút đang xử lý hiện vòng xoay và bị khoá để tránh bấm hai lần.

## Cửa sổ chạy nền & nhóm tab

- Lượt tự động (đăng bài, tìm/tham gia nhóm, kết bạn, lọc bạn bè, dọn nhóm, lời mời…) chạy trong **một cửa sổ Chrome riêng**, không giành focus – bạn vẫn làm việc khác bình thường.
- Tab đang bị điều khiển nằm trong một **nhóm tab có màu và tên** cho biết tiến độ, ví dụ “🤖 Đang đăng 3/20”, “🔎 Đang tìm 2/5”, “⏸ Tạm dừng 3/20”, “✅ Xong 20/20”. Trên trang Facebook có viền sáng và dải thông báo “Tiện ích FB đang tự động… – vui lòng không thao tác trên tab này”, kèm nút Tạm dừng / Dừng. Biểu tượng tiện ích cũng hiện huy hiệu tiến độ.
- **Đừng đóng** cửa sổ đó khi đang chạy (đóng = lượt chạy **tự tạm dừng**; bấm **Tiếp tục** để mở lại), **đừng thu nhỏ** (Chrome làm chậm trang khi thu nhỏ – để nó nằm phía sau cửa sổ khác thì không sao), **đừng đăng xuất Facebook**.
- Trong lúc chạy tiện ích giữ máy không ngủ; xong thì nhả ra.
- Xong lượt, nhóm tab hiện “✅ Xong” vài giây rồi **cửa sổ tự đóng** (chỉ cửa sổ do tiện ích mở). Cửa sổ được **giữ lại** nếu Facebook chặn, yêu cầu đăng nhập/xác minh hoặc có lỗi cần xem, hoặc khi bạn vừa xem cửa sổ đó. Tắt tính năng này ở mục **Tốc độ & an toàn → Tự đóng cửa sổ tự động khi xong**.

---

## Lời khuyên chống spam (rất quan trọng)

Facebook phát hiện hành vi hàng loạt. Vi phạm có thể bị **chặn tính năng** (vài giờ – vài tuần), bị xoá bài, bị quản trị viên chặn, nặng hơn là **khoá tài khoản**.

- **Dùng chế độ An toàn**, bật **Tài khoản mới/ít hoạt động** cho nick mới.
- **Đăng bài**: khoảng 15–25 nhóm/lượt, không quá ~40–50 nhóm/ngày với tài khoản thường; nick mới dưới 10 nhóm/ngày. Chia nhiều lượt trong ngày.
- **Nội dung khác nhau**: dùng nhiều spintax hoặc AI; đổi ảnh giữa các bài; hạn chế dán cùng một đường link vào mọi bài.
- **Tham gia nhóm**: ≤ 15 nhóm/ngày, rải ra nhiều buổi; ưu tiên nhóm công khai, điểm Tốt. Đừng vừa vào nhóm đã đăng bài ngay.
- **Kết bạn**: giữ 10–15 người/lượt, huỷ bớt lời mời cũ chưa được chấp nhận.
- **Tôn trọng nội quy nhóm**: nhiều nhóm cấm tuyển dụng/quảng cáo hoặc chỉ cho đăng vào ngày nhất định.
- Tiện ích báo **bị chặn / giới hạn** → nghỉ thật **ít nhất 24–48 giờ** (tham gia nhóm / kết bạn: 2–3 ngày), sau đó giảm số lượng.
- Mới dùng: chạy **Bán tự động** với 3–5 nhóm và luôn **Chạy thử** trước các thao tác hàng loạt.

> Dùng công cụ tự động có thể vi phạm điều khoản của Facebook. Bạn tự chịu trách nhiệm với tài khoản của mình.

---

## Hỏi đáp & xử lý sự cố

| Gặp gì | Làm gì |
|---|---|
| “Không tìm thấy ô viết bài” / “Chưa tham gia nhóm” | Kiểm tra bạn đã là thành viên, nhóm có cho thành viên đăng bài không. Nhóm Mua & bán được tự chuyển sang tab Thảo luận. Nếu nhiều nhóm cùng lỗi, có thể Facebook vừa đổi giao diện – hãy cập nhật bản mới. |
| Ảnh không lên trong bài | Mạng chậm / ảnh quá nhiều – giảm số ảnh, thử lại. |
| Nút Đăng vẫn bị khoá | Ảnh chưa tải xong hoặc nội dung trống. |
| Bài ghi “Thành công” nhưng thực ra đang chờ duyệt | Facebook không hiện thông báo chờ duyệt – xem mục **Theo dõi bài đã đăng** ở Lịch sử. |
| “Cửa sổ … đã bị đóng → đã tạm dừng” | Bấm **Tiếp tục** để mở lại. Nhóm đang đăng dở được ghi **Lỗi** để tránh đăng trùng – kiểm tra lại nhóm đó. |
| Cảnh báo “Đừng thu nhỏ cửa sổ” | Bấm **Xem tab** để mở lại cửa sổ, để nó nằm phía sau. |
| “Ngoài giờ hoạt động – tiếp tục lúc …” | Bình thường: lượt chạy sẽ tự chạy tiếp khi tới giờ. Đổi giờ ở Tốc độ & an toàn. |
| “Hôm nay đã đủ …” / “Đã đạt giới hạn …” | Đã chạm giới hạn ngày – để mai, hoặc đổi chế độ (cẩn thận). |
| Không đọc được Google Sheet | Mở Sheet trong chính Chrome này rồi bấm **Tải lại từ Sheet**, hoặc chia sẻ “Bất kỳ ai có đường liên kết”. Giữ `#gid=…` trong link. |
| “Facebook đã đổi API…” (Lọc bạn bè) | Vào **Lọc bạn bè → Nâng cao → Cài đặt quét & kiểm tra API → Kiểm tra API**; gửi kết quả cho người hỗ trợ / cập nhật bản mới. |
| Đang “tạm nghỉ” sau khi bị chặn | Hãy nghỉ thật. Chỉ dùng **Bỏ tạm nghỉ** khi chắc chắn. |
| AI không chạy | Kiểm tra OmniRoute đang chạy, địa chỉ đúng, đã **Cho phép** quyền truy cập; bấm **Kiểm tra kết nối**. |
| Cần báo lỗi | Bấm **Sao chép nhật ký lỗi** (khung Tiến trình của Chiến dịch, hoặc mục Tìm & tham gia) rồi gửi kèm mô tả. |

**Hỏi: Tắt máy / đóng Chrome thì sao?** Lượt chạy dừng lại; mở Chrome lại sẽ ở trạng thái Tạm dừng, bấm Tiếp tục. Lịch tự chạy kết bạn bỏ qua các khung giờ lúc trình duyệt tắt (không chạy bù dồn dập).

**Hỏi: Dùng nhiều nick được không?** Tiện ích dùng nick đang đăng nhập trong Chrome. Muốn nhiều nick, hãy dùng các **hồ sơ (profile) Chrome** khác nhau, mỗi hồ sơ cài tiện ích riêng.

**Hỏi: Có hỗ trợ video, thăm dò, gắn thẻ, đăng ẩn danh?** Chưa – chỉ bài chữ + ảnh.

---

## Quyền riêng tư

- Tiện ích thao tác trên giao diện facebook.com bằng **phiên đăng nhập sẵn có trong Chrome** – không hỏi, không lưu mật khẩu, không dùng access token.
- Mọi dữ liệu (bài mẫu, ảnh, danh sách, lịch sử, kết quả lọc…) **chỉ lưu trên máy bạn** (`chrome.storage.local` và IndexedDB). Không có máy chủ của tiện ích, không gửi dữ liệu đi đâu.
- Ngoại lệ do bạn chủ động bật: nội dung bài gửi tới **OmniRoute** khi dùng AI; tiện ích đọc **Google Sheet** bạn dán vào và (nếu bạn cài Apps Script) ghi kết quả vào chính Sheet đó.
- Gỡ tiện ích trong `chrome://extensions` sẽ xoá toàn bộ dữ liệu của nó – hãy **Xuất JSON** trước nếu muốn giữ.

---

## Dành cho người phát triển

Mã nguồn: <https://github.com/Tuanh4198/fb_group_post>. Tiện ích Chrome Manifest V3, JavaScript thuần, không cần build. Ghi chú kỹ thuật chi tiết theo từng phiên bản nằm ở [README_VI.md](README_VI.md).

### Cấu trúc thư mục

```
manifest.json          Khai báo tiện ích (MV3)
background.js          Service worker: chiến dịch đăng bài, cửa sổ chạy nền, nhóm tab/huy hiệu, lịch sử, dọn dẹp
bg-finder.js           Tìm / chấm điểm / tham gia nhóm
bg-friends.js          Kết bạn hàng loạt (Sheet, hàng đợi, lịch tự chạy, ghi Sheet)
bg-ffilter.js          Lọc bạn bè: tải bạn bè / tương tác, huỷ kết bạn
bg-tools.js            Dọn nhóm, yêu cầu chờ duyệt, lời mời, ứng viên, theo dõi bài đã đăng
bg-schedule.js         Lịch chạy: hẹn giờ cho mọi lượt chạy, báo thức, giữ máy thức, khôi phục sau khi khởi động lại
content/selectors.js   ★ Selector & mẫu chữ nhận diện giao diện Facebook (sửa khi Facebook đổi giao diện)
content/poster.js      Điền nội dung, ảnh, bấm Đăng trên trang nhóm (kể cả tab Thảo luận của nhóm Mua & bán)
content/finder.js      Đọc trang tìm nhóm / Giới thiệu, bấm Tham gia
content/friend.js      Bấm Thêm bạn bè ở đầu trang cá nhân
content/ffilter.js     Gọi API nội bộ trong tab facebook.com
content/tools.js       Thao tác cho Dọn nhóm / Lời mời / Ứng viên
dashboard.html/.css/.js  Bảng điều khiển; *-ui.js: từng mục (finder, friends, ffilter, tools, pacing, schedule), ui-common.js: thanh đáy
lib/                   Logic dùng chung: common (spintax, nhóm, CSV), ai (OmniRoute), pacing (nhịp chạy), finder, friends,
                       ffilter, fbapi*, tools, cleanup, schedule (lịch chạy), db (IndexedDB ảnh)
icons/                 Biểu tượng
release.bat / release.ps1  Đóng gói & phát hành
```

Quy ước: không tạo file/thư mục bắt đầu bằng `_` trong thư mục tiện ích (Chrome không cho phép).

### Chạy kiểm thử

Bộ kiểm thử dùng Node.js ≥ 18 (`node:test`) và `jsdom`, đặt ở một thư mục riêng cạnh thư mục tiện ích và trỏ tới tiện ích qua biến `EXT_DIR`:

```bash
cd fbgp-test
npm install                       # cài jsdom
EXT_DIR=/duong/dan/toi/tien-ich node validate.js     # kiểm tra tĩnh: manifest, cú pháp JS, file thiếu
EXT_DIR=/duong/dan/toi/tien-ich TZ=UTC node --test --test-timeout=60000 *.test.js
```

Hãy chạy đủ bộ kiểm thử (phải xanh hết) trước khi gửi thay đổi.

### Phát hành (release.bat / release.ps1)

Cần `git` và GitHub CLI (`gh`) đã đăng nhập (`winget install GitHub.cli` rồi `gh auth login`).

1. Bấm đúp **`release.bat`** (hoặc chạy `.\release.ps1 "ghi chú thay đổi"` trong PowerShell), nhập ghi chú.
2. Script sẽ: commit thay đổi → `git pull --rebase` → nếu tag `v<phiên bản>` đã có thì **tự tăng số cuối** trong `manifest.json` → đóng gói `dist\tien-ich-fb-<phiên bản>.zip` (bỏ `.git`, tài liệu `.md`, script, `dist`) → đẩy code + tag → tạo GitHub Release “**Tiện ích FB <phiên bản>**” kèm file zip và hướng dẫn cài.
3. `release.ps1` chạy được trên Windows PowerShell 5.1; file lưu dạng UTF-8 có BOM, xuống dòng CRLF – giữ nguyên định dạng này khi sửa.

Script phát hành dành cho chủ dự án (cần quyền đẩy lên nhánh `main`).

### Đóng góp

Nhánh `main` được bảo vệ – chỉ chủ dự án merge.

1. **Fork** repo về tài khoản của bạn, tạo nhánh mới (ví dụ `sua-loi-dang-anh`).
2. Sửa code, cập nhật `README.md` / `README_VI.md` nếu thay đổi cách dùng, chạy bộ kiểm thử.
3. Tạo **Pull Request** vào `main` của repo gốc, mô tả thay đổi và cách đã kiểm tra.
4. Chủ dự án xem và merge; bản phát hành mới được tạo bằng `release.bat`.

Khi Facebook đổi giao diện, phần lớn việc sửa nằm ở `content/selectors.js` (nút, ô nhập, mẫu chữ) và `lib/fbapi-config.js` (truy vấn API nội bộ cho Lọc bạn bè) – xem chi tiết trong README_VI.md.
