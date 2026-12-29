# Tiện ích FB – Đăng nhóm, tìm nhóm, kết bạn, lọc bạn bè (ghi chú kỹ thuật & thay đổi)

> Hướng dẫn sử dụng đầy đủ cho người dùng: xem [README.md](README.md). File này giữ ghi chú kỹ thuật chi tiết và lịch sử thay đổi theo từng phiên bản (tên cũ: **FB Group Poster**).

Tiện ích Chrome (Manifest V3) giúp đăng **cùng một nội dung** (có spintax, kèm ảnh) lên **nhiều nhóm Facebook** ngay trên Chrome mà bạn **đã đăng nhập sẵn**.

> Từ 04/2024 Facebook đã gỡ Groups API, vì vậy tiện ích thao tác trực tiếp trên giao diện facebook.com (giống bạn tự bấm), **không dùng API, không lưu và không xử lý mật khẩu**. Mọi dữ liệu chỉ nằm trong máy bạn (chrome.storage + IndexedDB).

---

## 1. Cài đặt

1. Giải nén file `tien-ich-fb-<phiên bản>.zip` (bản trước 1.8.7: `fb-group-poster-<phiên bản>.zip`) ra một thư mục cố định (ví dụ `D:\Tools\tien-ich-fb`). **Đừng xoá thư mục này** sau khi cài.
2. Mở Chrome, gõ vào thanh địa chỉ: `chrome://extensions`
3. Bật **Chế độ dành cho nhà phát triển** (Developer mode) ở góc trên bên phải.
4. Bấm **Tải tiện ích đã giải nén** (Load unpacked) → chọn thư mục vừa giải nén (thư mục có file `manifest.json`).
5. Ghim tiện ích lên thanh công cụ (biểu tượng mảnh ghép 🧩 → ghim **Tiện ích FB**).
6. Bấm vào biểu tượng tiện ích → bảng điều khiển mở ra trong một tab mới.

Yêu cầu: Chrome 116 trở lên (hoặc Edge/Cốc Cốc/Brave nhân Chromium), đã đăng nhập Facebook và **đã tham gia** các nhóm muốn đăng.

---

## 2. Cách dùng từng bước

### Bước 1 – Tạo “Bài viết mẫu”
1. Vào mục **📝 Bài viết mẫu** → **+ Tạo bài mẫu**.
2. Nhập **Tên** và **Nội dung**. Có thể dùng **spintax** để mỗi nhóm nhận một phiên bản khác nhau:
   ```
   {Chào cả nhà|Xin chào mọi người|Hello cả nhóm} 👋
   Công ty {đang tuyển|cần tuyển gấp} {10|15} chuyên viên kinh doanh BĐS {khu vực Hà Nội|tại HN}.
   {Lương cứng|Thu nhập cứng} 8–12tr + hoa hồng {hấp dẫn|cao}.
   Liên hệ {Zalo|SĐT}: 09xx xxx xxx
   ```
   - Hỗ trợ lồng nhau: `{Chào|{Xin chào|Hello} {cả nhà|mọi người}}`
   - Ngoặc không có dấu `|` (ví dụ `{ten}`) được giữ nguyên.
   - Bấm **🎲 Xem thử biến thể** để xem một phiên bản ngẫu nhiên; số biến thể hiển thị bên cạnh.
3. **Thêm ảnh** – có 4 cách, ảnh hiện thumbnail ngay:
   - **🖼 Thêm ảnh**: chọn nhiều file cùng lúc.
   - **Dán từ clipboard**: trên trang web, chuột phải vào ảnh → **Sao chép hình ảnh** (*Copy image*) → quay lại bảng điều khiển, bấm vào ô **“Bấm vào đây rồi Ctrl+V…”** rồi nhấn **Ctrl+V**. Đang gõ trong ô Nội dung mà nhấn Ctrl+V với ảnh trong clipboard thì ảnh cũng được thêm (không chèn ký tự rác); nếu clipboard chỉ có chữ thì dán chữ bình thường.
   - **📋 Dán ảnh**: bấm nút để đọc ảnh từ clipboard (lần đầu Chrome có thể hỏi quyền đọc clipboard).
   - **Kéo-thả**: kéo file ảnh từ máy, hoặc kéo ảnh từ một tab khác vào khung bài mẫu.
   - Nếu chọn nhầm **Sao chép địa chỉ hình ảnh** (*Copy image address*) và trang web chặn tải, tiện ích sẽ báo – hãy dùng **Sao chép hình ảnh**.
   - Ảnh trùng (dán 2 lần cùng một ảnh) tự bị bỏ qua. Ảnh rất lớn (>2560px hoặc >4MB) tự được thu nhỏ còn 2048px. Nút **◀** để đưa ảnh lên trước, **✕** để xoá. Nên dùng ≤ 10 ảnh/bài.
4. Bấm **💾 Lưu bài mẫu**. Có thể **Sửa / Nhân bản / Xóa** từng bài mẫu.

### Bước 2 – Tạo “Danh sách nhóm”
1. Vào **👥 Danh sách nhóm** → **+ Tạo danh sách**, đặt tên (vd “Nhóm BĐS HN”, “Nhóm tuyển dụng”).
2. Dán mỗi dòng **một link nhóm hoặc ID nhóm**, có thể thêm **ghi chú sau dấu `|`**:
   ```
   https://www.facebook.com/groups/123456789012345/ | BĐS Cầu Giấy
   987654321098765 | Việc làm Hà Nội
   facebook.com/groups/muabannhadathanoi
   https://m.facebook.com/groups/111222333/permalink/444/
   # dòng bắt đầu bằng # sẽ bị bỏ qua
   ```
   Dán vào ô **“Dán nhiều nhóm”** rồi bấm **➕ Thêm nhóm** (hoặc Ctrl+Enter). Tiện ích tự chuẩn hoá về dạng `https://www.facebook.com/groups/<id>/`
   (www / m / web / fb.com, đường dẫn phụ, `?ref=…` đều coi là cùng một nhóm) và **tự bỏ nhóm trùng**: trùng trong nội dung vừa dán và nhóm **đã có sẵn** trong danh sách.
   Thông báo: *“Đã thêm X nhóm, bỏ qua Y nhóm trùng (đã có sẵn)”* – bấm **Xem … dòng bị bỏ qua** để xem chi tiết, **↶ Hoàn tác** để bỏ các nhóm vừa thêm. Dòng sai được giữ lại trong ô để sửa.
3. Nhóm hiển thị dạng **bảng**: link nhóm, **ghi chú** (sửa trực tiếp), nhãn, **lần đăng cuối** (ngày + trạng thái) và nút **🗑**.
   - Nhóm đã có trong **danh sách khác** vẫn được thêm, kèm nhãn **“Có trong: <tên danh sách>”** (dòng tô vàng).
   - Xoá luôn do bạn bấm và **luôn hỏi xác nhận**: 🗑 từng dòng, hoặc tích nhiều dòng → **🗑 Xóa đã chọn**. Sau khi xoá có **↶ Hoàn tác**.
   - **“Xóa các nhóm trùng giữa các danh sách”** chỉ **tích chọn sẵn** các nhóm trùng để bạn kiểm tra – không tự xoá gì.
   - Danh sách đã lưu: mọi thay đổi (thêm/xoá/ghi chú) **lưu ngay**. Danh sách mới: bấm **💾 Lưu danh sách**. Dữ liệu danh sách cũ được tự chuyển đổi, không mất nhóm nào.

### Bước 3 – “Chiến dịch đăng”
1. Vào **🚀 Chiến dịch đăng**.
2. Chọn bài: **Bài viết mẫu** (từ thư viện) hoặc **Bài theo ngày** – soạn ngay tại đây bài riêng cho một ngày (mặc định hôm nay; chọn nhanh **Hôm nay | Ngày mai** hoặc chọn ngày trong ô lịch để chuẩn bị trước; nút **Xoá bài ngày này** để xoá bản nháp), gồm nội dung (spintax), ảnh (dán Ctrl+V, kéo-thả, chọn file) và **✨ AI tạo biến thể**. Bài theo ngày **tự lưu**, không vào thư viện bài mẫu, và **tự xoá sau 30 ngày** (kể cả ảnh). Các nguồn nội dung (spintax / biến thể đã lưu / AI theo số nhóm) đều dùng được với bài theo ngày.
   Tích một hoặc nhiều **Danh sách nhóm**. Mở **“Chọn từng nhóm”** nếu muốn bỏ tích bớt một số nhóm.
   - **Chỉ đăng nhóm chưa đăng trong chu kỳ** (BẬT mặc định) + **Chu kỳ**: *Theo ngày* (mặc định) hoặc *Đến khi đăng hết danh sách*. Ví dụ cụm 20 nhóm, giới hạn 10/lượt: lượt 1 đăng 10 nhóm, lượt sau tự lấy **10 nhóm còn lại**, rồi báo **“Đã đăng hết danh sách hôm nay”**. Dòng **“Còn X/Y nhóm chưa đăng hôm nay”** cho biết tiến độ.
     **⏩ Đăng tiếp phần còn lại** = chạy ngay với thiết lập lần trước (một chạm). **Bắt đầu lại** (cạnh ô Chu kỳ) = coi tất cả là chưa đăng. Nhóm **Lỗi** được tính là *chưa đăng* (lượt sau thử lại), **Chờ duyệt** tính là *đã đăng*; lượt bị Dừng/ngắt giữa chừng cũng được ghi nhận đúng như vậy.
3. Thiết lập:
   - **Chờ tối thiểu / tối đa (giây)** giữa 2 nhóm – mặc định **60–150 giây**, chọn ngẫu nhiên trong khoảng này.
   - **Chế độ**:
     - **Tự động bấm Đăng**: tiện ích điền nội dung + ảnh rồi tự bấm **Đăng**.
     - **Bán tự động**: tiện ích điền sẵn, tô sáng nút **Đăng** và hiện dải thông báo “**Kiểm tra rồi bấm Đăng**”. Bạn kiểm tra rồi **tự bấm Đăng** (hoặc bấm “Bỏ qua nhóm này”). Chờ tối đa **5 phút** mỗi nhóm. *Khuyên dùng khi mới bắt đầu.*
   - **Trộn thứ tự nhóm**: mỗi lượt đăng theo thứ tự ngẫu nhiên.
   - **Giới hạn tối đa N nhóm/lượt** (mặc định **20**).
4. Bấm **▶ Bắt đầu đăng**. Tiện ích mở **một cửa sổ Chrome riêng** (~1100×850, **không chiếm focus**) và dùng lại cửa sổ đó cho tất cả các nhóm – **bạn vẫn dùng các tab/ứng dụng khác bình thường**.
   - **Đừng đóng** cửa sổ đăng bài (đóng = chiến dịch **tự tạm dừng** kèm thông báo; bấm **Tiếp tục** để mở lại cửa sổ), **đừng thu nhỏ** (Chrome làm chậm trang khi thu nhỏ – bảng điều khiển sẽ cảnh báo “Đừng thu nhỏ cửa sổ đăng bài”), **đừng đăng xuất Facebook**. Để cửa sổ nằm *phía sau* cửa sổ khác thì không sao.
   - Trong lúc chạy tiện ích **giữ máy không ngủ** (quyền `power`) và nhả ra khi tạm dừng/xong. Tab đăng bài được đặt `autoDiscardable: false` để Chrome không “ngủ đông” tab.
   - Chế độ **Bán tự động**: cửa sổ đăng bài được đưa lên trước ở mỗi nhóm.
   - **Dễ nhận biết tab đang bị điều khiển**: tab nằm trong **nhóm tab** màu xanh “🤖 Đang đăng 3/20” (tạm dừng: vàng “⏸ Tạm dừng 3/20”; xong: xanh lá “✅ Xong 20/20” rồi tự gỡ nhóm); tiêu đề tab có tiền tố **🤖**; trên trang có **viền phát sáng** quanh màn hình và **dải thông báo** “🤖 Tiện ích FB đang tự động đăng bài – vui lòng không thao tác trên tab này” với nút **Tạm dừng** / **Dừng** (bấm 2 lần). Bán tự động: viền chuyển **vàng** + “Kiểm tra rồi bấm Đăng”. Trong lúc chờ nhóm tiếp theo, dải này hiện **đếm ngược**. Tôn trọng cài đặt *giảm chuyển động* của hệ điều hành.
   - **Biểu tượng tiện ích** hiện huy hiệu tiến độ (vd `3/20`, xanh khi chạy, vàng khi tạm dừng, ✓ khi xong).
5. Theo dõi bảng tiến trình: **Chờ / Đang đăng / Thành công / Chờ duyệt / Lỗi / Bỏ qua / Đã hủy**, thời gian và thông báo lỗi.
   - Khi chờ giữa 2 nhóm: thanh **“Chờ 87s / 142s trước nhóm tiếp theo”** chạy dần (dừng lại khi Tạm dừng), dòng nhóm kế tiếp hiện số giây còn lại.
   - **Chờ duyệt**: nhận diện thông báo tiếng Việt và tiếng Anh (“Bài viết của bạn đang chờ phê duyệt”, “đang chờ quản trị viên phê duyệt”, “Your post is pending”, “awaiting admin approval”…) ở hộp thoại, thông báo nổi và **thẻ chờ duyệt trong bảng tin**. Kết thúc lượt hiện khung **🕓 Nhóm chờ duyệt** (link + thời gian, nút **📋 Sao chép**); thông báo của Chrome cũng liệt kê các nhóm này.
   - **⏸ Tạm dừng / ▶ Tiếp tục**: nhóm đang đăng dở vẫn được hoàn tất, sau đó dừng chờ.
   - **⏭ Bỏ qua nhóm hiện tại**, **⏹ Dừng** (huỷ các nhóm còn lại), **↗ Xem tab đăng bài**.
   - Nếu Facebook hiện thông báo **bị chặn / giới hạn tính năng**, chiến dịch **tự dừng ngay**.
   - Nếu tắt/mở lại trình duyệt khi đang chạy, chiến dịch chuyển sang **Tạm dừng**, bấm **Tiếp tục** để chạy tiếp.

### Đăng nốt các nhóm còn lại
- Khi một danh sách mới đăng được một phần (vd **10/17 nhóm** do giới hạn N nhóm/lượt), đầu khung **Thiết lập lượt đăng** hiện ô **“Còn 7/17 nhóm chưa đăng hôm nay”** với nút lớn **⏩ Đăng tiếp phần còn lại** – bấm một lần là chạy ngay các nhóm còn lại, dùng lại thiết lập hiện tại (không hỏi lại).
- Sau mỗi lượt, dưới bảng Tiến trình có mục thu gọn **“Chưa đăng ở lượt này (7)”** liệt kê các nhóm còn lại kèm nút **⏩ Đăng tiếp**.
- Cách tính: **Thành công** và **Chờ duyệt** = đã đăng; **Lỗi** = chưa đăng (lượt sau tự thử lại).
- **Lượt chạy trên bản cũ (trước 1.2.0)**: khi cập nhật lên 1.2.1 hoặc mở bảng điều khiển, tiện ích tự đọc **Lịch sử hôm nay + lượt gần nhất** để ghi nhận các nhóm đã đăng – nên “Đăng tiếp phần còn lại” vẫn chọn đúng các nhóm chưa đăng. Kết quả trước lần bấm **Bắt đầu lại** không bị tính lại.

### Bước 4 – “Lịch sử”
Mỗi lượt chạy được lưu lại (tối đa 300 lượt gần nhất). Bấm vào từng lượt để xem chi tiết và danh sách **nhóm chờ duyệt** (có nút sao chép); ô **lọc theo trạng thái** (vd chỉ xem Chờ duyệt / Lỗi); **⬇ Xuất CSV** (mở bằng Excel, đúng tiếng Việt) cho toàn bộ hoặc từng lượt.

### Bước 5 – “Sao lưu”
- **⬇ Xuất JSON**: lưu toàn bộ bài mẫu (kèm ảnh, biến thể AI), bài theo ngày, danh sách nhóm, cài đặt, lịch sử. **Không** chứa API key OmniRoute (sang máy mới cần nhập lại key).
- **⬆ Nhập JSON**: khôi phục trên máy khác (sẽ **thay thế** dữ liệu hiện có, có hỏi xác nhận).

---

## 2b. AI biến thể (OmniRoute) – từ 1.8.0

Tiện ích gọi AI qua **OmniRoute** – cổng AI tương thích OpenAI bạn tự chạy (trên máy này hoặc máy chủ riêng). OmniRoute định tuyến tới model thật (OpenAI, Claude, Gemini, model miễn phí, combo…). AI viết lại bài mẫu thành nhiều phiên bản khác nhau – **giữ nguyên** lương, thưởng, địa chỉ, khu vực, SĐT, email, link, tên công ty, số lượng tuyển, hạn nộp.

### Kết nối OmniRoute
1. Chạy OmniRoute (mặc định trang quản trị + API ở cổng **20128**) và thêm ít nhất một nhà cung cấp/combo trong OmniRoute.
2. Trong tiện ích vào **🤖 Cài đặt AI**:
   - **Địa chỉ OmniRoute**: mặc định `http://localhost:20128/v1`. Bản tự host: `https://ten-mien-cua-ban/v1`. Thiếu `/v1` hoặc thừa `/` cuối – tiện ích tự sửa.
   - **API key** (không bắt buộc): lấy ở OmniRoute → *API Keys* nếu bạn bật yêu cầu key. Gửi dạng `Authorization: Bearer …`.
   - **Model**: bấm **Tải danh sách model** (đọc `GET /v1/models`) rồi chọn, hoặc gõ tay tên model / tên combo. Tiện ích nhớ model đã chọn.
   - **Nâng cao → Thời gian chờ** mỗi lần gọi (mặc định 90 giây).
3. Bấm **Lưu cài đặt AI** hoặc **Kiểm tra kết nối** (gọi `/models` rồi một câu hỏi rất ngắn). Lần đầu Chrome hỏi **quyền truy cập địa chỉ** OmniRoute (vd `localhost`) – chọn **Cho phép**; không cho phép thì tiện ích không gọi được OmniRoute.

> 🔒 Key **chỉ lưu trên máy này** (`chrome.storage.local["aiRouteKey"]`), không nằm trong file sao lưu JSON (file sao lưu chỉ giữ địa chỉ, model, thời gian chờ). Không bao giờ gửi lên Facebook.
> Nâng cấp từ bản dùng Gemini: key Gemini cũ tự bị xoá, model `gemini-*` bị bỏ chọn (chọn lại model trong OmniRoute); **kho biến thể đã lưu giữ nguyên**.

**Lỗi thường gặp**: *Không kết nối được OmniRoute* → OmniRoute chưa chạy hoặc sai địa chỉ/cổng · *sai hoặc thiếu API key* (401/403) · *HTTP 404* → địa chỉ thiếu `/v1` · *429* → tự chờ theo `Retry-After` và thử lại 1 lần · *5xx* → nhà cung cấp phía sau OmniRoute đang lỗi.
Tiện ích xin kết quả JSON theo `response_format: json_schema` (strict); model không hỗ trợ thì tự chuyển sang `json_object`, rồi văn bản thường và tự tách JSON.

### Cách 1 – Tạo & lưu biến thể cho bài mẫu
1. Mở bài mẫu → **AI tạo biến thể** → chọn **Số lượng** (3–10), **Giọng văn** (Chuyên nghiệp / Thân thiện / Ngắn gọn / Gấp - tuyển gấp), **Yêu cầu thêm** (tuỳ chọn) → **Tạo biến thể**.
2. Mỗi biến thể hiện thành một thẻ: sửa trực tiếp, **Tạo lại** từng cái, **Xoá**.
3. **Kiểm tra thông tin (fact-guard)**: tiện ích tự tìm SĐT (`0912 345 678`, `0912.345.678`, `+84…`), email, link, số tiền/đơn vị (`15-30tr`, `8 triệu`, `2%`, `75m2`, `2,5 tỷ`, `500k`…), ngày (`30/6`) trong bài gốc; biến thể nào thiếu sẽ có **cảnh báo đỏ** liệt kê phần thiếu (không tự xoá – bạn tự sửa).
4. **Lưu các biến thể** → bài mẫu có huy hiệu **✨ N AI** trong danh sách.
- Bài gốc có spintax: AI dùng bản gốc (lựa chọn đầu tiên của mỗi `{…|…}`).

### Cách 2 – Chiến dịch: chọn “Nguồn nội dung”
- **Bài gốc (spintax)** – như trước.
- **Biến thể đã lưu (xoay vòng)** – chia đều các biến thể đã lưu cho các nhóm (trộn ngẫu nhiên, mỗi vòng đổi thứ tự); spintax bên trong biến thể vẫn được giải. Không gọi AI khi đang đăng.
- **AI tạo theo số nhóm** – *tạo trước, duyệt rồi mới đăng*:
  1. Chọn bài mẫu + nhóm. Số bài N = **đúng số nhóm sẽ đăng** lượt này (sau giới hạn N nhóm/lượt).
  2. Xem ước tính: *“Sẽ gọi AI K lần (~T token)”*. Mỗi lần gọi tạo tối đa **10 bài** (đổi được 5–15 ở ô “Số bài mỗi lần gọi”); ví dụ 23 nhóm → 3 lần gọi (10 + 10 + 3). Thiếu bài thì chỉ xin bổ sung đúng số còn thiếu.
  3. Tên/ghi chú nhóm (phần sau dấu `|` trong danh sách nhóm) được gửi kèm để AI chỉnh nhẹ lời chào cho hợp nhóm – **không** đổi thông tin thật.
  4. Bấm **Tạo N bài cho N nhóm**. Sau mỗi lô, tiện ích kiểm tra cục bộ (không tốn thêm lượt): thiếu thông tin, mất dấu tiếng Việt, **gần trùng** giữa các bài (so 3 từ liên tiếp, ngưỡng ~60%) và **gần trùng bài đã đăng vào chính nhóm đó trong 14 ngày**. Bài lỗi được tạo lại **1 lần** (gộp trong 1 lần gọi); vẫn lỗi thì đánh dấu.
  5. **Hộp duyệt bài** tự mở khi tạo xong (đóng rồi mở lại bằng nút **Xem & duyệt N bài** – phần đã sửa vẫn giữ). Mỗi nhóm một thẻ: nội dung sửa được, trạng thái kiểm tra, **Tạo lại** từng bài. Thẻ **Chưa đạt** (đỏ, thiếu thông tin) nếu không sửa sẽ đăng **bài gốc**; thẻ **Lưu ý** (vàng) vẫn đăng.
  6. **Duyệt tất cả & Bắt đầu đăng** trong hộp duyệt (nút **Duyệt bài & Bắt đầu đăng** ở cuối cột thiết lập chỉ mở hộp) – khi đăng **không gọi AI nữa**; bài AI mới được giữ vào **kho biến thể** của bài mẫu.
  - Tích **“Dùng kho biến thể trước, thiếu thì AI tạo thêm”** để lấy bài từ kho (bỏ bài đã đăng gần đây vào nhóm đó, mỗi bài chỉ dùng 1 lần/lượt), AI chỉ tạo phần còn thiếu → tiết kiệm hạn mức.
- Bảng tiến trình, Lịch sử và file CSV có cột **Nội dung** (Bài gốc / Biến thể #k / AI tạo mới / Kho biến thể) và nội dung đã đăng. Khi AI lỗi (chưa cấu hình OmniRoute, hết hạn mức 429, lỗi mạng, bị chặn an toàn, không đạt kiểm tra) → nhóm đó dùng bài gốc và ghi **“AI lỗi → dùng bài gốc”**.

### Chi phí & hạn mức
- Hạn mức và chi phí do nhà cung cấp bạn cấu hình trong OmniRoute quyết định (OmniRoute có thể tự chuyển sang nhà cung cấp dự phòng).
- Chế độ “AI tạo theo số nhóm” gộp nhiều bài vào một lần gọi nên 20 nhóm chỉ tốn ~2 lần gọi. Ước tính token chỉ là gần đúng; số thật hiển thị sau khi tạo (lấy từ `usage` của phản hồi).
- Gặp lỗi **429** (vượt hạn mức): tiện ích tự chờ theo `Retry-After` và thử lại 1 lần; vẫn lỗi thì báo bằng tiếng Việt – đợi vài phút hoặc đổi model.
- Nội dung bài được gửi tới OmniRoute và nhà cung cấp phía sau – không đưa thông tin nhạy cảm vào bài mẫu.
- Luôn **đọc lại** bài AI trước khi đăng: fact-guard chỉ bắt được SĐT/email/link/số tiền/ngày, không bắt được mọi sai sót (vd đổi tên quận, số lượng tuyển viết bằng chữ).

---

## 2c. Tìm & tham gia nhóm (từ bản 1.3.0; chế độ “Tham gia luôn” từ 1.3.1)

Mục **🔎 Tìm & tham gia nhóm** ở thanh bên trái: nhập từ khoá → tiện ích tìm nhóm trên Facebook → bạn xem, đánh giá, chọn → tiện ích tham gia và lưu link + tên nhóm vào **Danh sách nhóm**.

1. **Tạo cụm từ khoá**: bấm **+ Tạo cụm từ khoá**, đặt tên (VD “Sale BĐS Hà Nội”), nhập mỗi dòng 1 từ khoá. Mỗi cụm gắn với **một danh sách nhóm cùng tên** (tự tạo nếu chưa có).
2. **Chọn chế độ rồi tìm** (lưu riêng cho từng cụm):
   - **Tìm & đề xuất** (mặc định, nút **Lưu, tìm & đề xuất**): chỉ tìm + đánh giá, rồi hiện **danh sách đề xuất** ở bảng Kết quả – không tham gia gì, bạn tự chọn.
   - **Tìm & tham gia luôn**: tích **“Tham gia luôn các nhóm đạt yêu cầu”** cạnh nút tìm (tuỳ chọn **tối đa N nhóm/lượt**, để trống = không giới hạn). Tìm + đánh giá xong, tiện ích **tự tham gia** các nhóm đạt bộ lọc hiện tại ở bảng Kết quả (thành viên tối thiểu, điểm tối thiểu, công khai/riêng tư, từ bị loại, tên chứa từ khoá; bỏ qua nhóm đã tham gia/chờ duyệt), **điểm cao trước**, trong số lượt còn lại hôm nay. Không hỏi xác nhận: khung **Tiến trình** hiện tóm tắt (VD “Sẽ tự tham gia 7 nhóm đạt yêu cầu”) kèm nút **Dừng**. Cách nghỉ giữa lượt, tự dừng khi bị chặn, xử lý câu hỏi/quy tắc/tư cách giống hệt tham gia thủ công. Nhóm không được tham gia vẫn ở danh sách đề xuất kèm lý do ở cột Trạng thái (“Dưới điểm tối thiểu”, “Vượt giới hạn hôm nay”, “Chưa tham gia (lượt đã dừng)”…).
   
   Tiện ích mở mở `facebook.com/search/groups/?q=<từ khoá>` trong **cửa sổ chạy nền riêng** (không giành focus; nhóm tab hiện “🔎 Đang tìm 2/5”), cuộn để lấy tối đa N nhóm/từ khoá (mặc định 20), nghỉ 8–20 giây giữa các từ khoá. Gặp “chưa đăng nhập / xác minh / tạm thời bị chặn / tính năng tạm thời không khả dụng” → tự dừng.
3. **Đánh giá nhóm** (mặc định tự chạy sau khi tìm, hoặc bấm **Đánh giá nhóm đã chọn**): mở trang **Giới thiệu** của từng nhóm (và xem thử ~8 bài mới) để đọc: số thành viên, bài hôm nay, bài trong tháng, thành viên mới/tuần, tuổi nhóm, công khai/riêng tư, có mục “Mua và bán” không, tương tác trung bình mỗi bài. Chấm **điểm 0–100** (Tốt ≥ 70, Trung bình ≥ 45, Kém) kèm lý do – bấm vào điểm để xem. Có tính cả lịch sử đăng bài của bạn vào nhóm đó (thành công / chờ duyệt / lỗi). Trọng số chỉnh trong **Cài đặt**. Nhóm đã đánh giá trong 14 ngày không đánh giá lại (trừ khi bạn xác nhận). Điểm cũng hiện ở bảng **Danh sách nhóm** (nhãn “Điểm 72”).
4. **Lọc & chọn**: thành viên tối thiểu (mặc định 1000), điểm tối thiểu, công khai/riêng tư, ẩn nhóm đã tham gia/chờ duyệt, tên phải chứa từ khoá, loại tên chứa từ (VD “cho thuê, phòng trọ”), sắp xếp theo thành viên/điểm. Nhãn **“Có trong: …”** = nhóm đã nằm ở danh sách khác.
5. **Lưu vào danh sách**: lưu các nhóm đã chọn (kể cả nhóm đã tham gia) vào danh sách của cụm – trùng thì bỏ qua.
6. **Tham gia các nhóm đã chọn**: tiện ích mở từng trang nhóm, bấm **Tham gia nhóm** ở phần đầu trang (không bấm nhầm nút của mục “nhóm gợi ý”), rồi đọc lại kết quả:
   - **Đã tham gia** (nhóm công khai) / **Chờ duyệt** (nhóm riêng tư) → tự thêm vào danh sách của cụm.
   - **Cần trả lời câu hỏi**: tiện ích **không trả lời, không bấm Gửi** – đóng hộp thoại, ghi lại; bấm **Mở nhóm để trả lời** trong Lịch sử tham gia để tự làm.
   - **Cần đồng ý quy tắc**: mặc định không tự đồng ý (bật “Tự đồng ý quy tắc nhóm” nếu muốn – chỉ áp dụng khi nhóm không có câu hỏi).
   - Hỏi **tham gia với tư cách** → luôn chọn **trang cá nhân**, không bao giờ chọn Trang.
   - **Đã là thành viên / đã gửi yêu cầu trước** → bỏ qua, không bấm. **Không thể tham gia** (nhóm đầy, không còn tồn tại…) → ghi lại, chạy tiếp.
   - Nghỉ **60–150 giây** giữa các lần bấm tham gia; **giới hạn 15 lần/ngày** (chỉnh được, cảnh báo nếu > 25). Hết lượt → dừng, mai bấm lại để tham gia tiếp các nhóm còn lại.
   - Có **Tạm dừng / Tiếp tục / Bỏ qua / Dừng** và đếm ngược như chiến dịch đăng bài. Không chạy cùng lúc với chiến dịch đăng bài.
7. **Lịch sử tham gia**: mọi nhóm tiện ích đã bấm tham gia (kèm kết quả, cụm, giờ) – lọc theo kết quả, **Xuất CSV**. Tiện ích **chỉ tham gia nhóm bạn đã chọn** (hoặc nhóm đạt yêu cầu khi bật “Tham gia luôn”) và **không bao giờ tự rời nhóm**; muốn rời nhóm nào, mở link trong lịch sử và rời thủ công.

**Chống spam khi tham gia nhóm:**
- Tài khoản mới / mới dùng tính năng: **≤ 15 nhóm/ngày**, rải ra nhiều buổi (VD 5 nhóm sáng, 5 chiều, 5 tối), không chạy liên tục nhiều ngày ở mức tối đa.
- Ưu tiên nhóm **công khai, điểm Tốt**; tránh xin vào hàng loạt nhóm riêng tư – nhiều yêu cầu bị từ chối/bỏ treo làm tài khoản bị đánh giá xấu.
- Gặp “Bạn tạm thời bị chặn” / “You can't use this feature right now” → tiện ích tự dừng; **nghỉ ít nhất 2–3 ngày** rồi giảm giới hạn/ngày.
- Đừng vừa tham gia xong đã đăng bài ngay vào nhóm đó – chờ ít nhất vài giờ, đọc nội quy nhóm.

**Khi tìm không ra nhóm / đọc sai số liệu:** vào **Cài đặt → Kiểm tra trang tìm nhóm**, nhập từ khoá thử, bấm **🧪 Kiểm tra trang tìm nhóm** (chỉ tìm và đọc trang Giới thiệu của nhóm đầu tiên – không tham gia gì), xong bấm **📋 Sao chép nhật ký lỗi** và gửi cho người hỗ trợ. Mẫu nhận diện nằm trong `content/selectors.js` (mục `groupSearch`, `groupJoin`, `groupAbout`).

## 2d. Chạy chậm như người thật (từ bản 1.4.0)

Mọi lượt tự động – **đăng bài, tìm nhóm, đánh giá nhóm, tham gia nhóm** – dùng chung một bộ nhịp chạy (`lib/pacing.js`), chỉnh ở mục **“Tốc độ & an toàn”** trên thanh bên.

| Chế độ | Giữa 2 thao tác | Nghỉ giải lao | Tối đa mỗi ngày | Giờ chạy |
|---|---|---|---|---|
| **An toàn** (mặc định) | 2–5 phút | 10–25 phút sau mỗi 3–5 thao tác | 20 bài, 10 nhóm tham gia, 30 từ khoá, 40 nhóm đánh giá | 7:30–22:00 |
| **Vừa** | 1–3 phút | 5–15 phút sau mỗi 4–6 thao tác | 35 bài, 20 nhóm tham gia | 7:00–23:00 |
| **Nhanh** ⚠ | 30–90 giây | 3–8 phút sau mỗi 5–6 thao tác | 50 bài, 30 nhóm tham gia | 6:00–24:00 |
| **Tuỳ chỉnh** | tự đặt cho từng loại | tự đặt / tắt | tự đặt | tự đặt / tắt |

(Tìm và đánh giá nhóm là thao tác “đọc” nên khoảng chờ ngắn hơn, vd An toàn: 45–120 giây giữa 2 từ khoá, 30–90 giây giữa 2 nhóm đánh giá.)

- **Không đều nhịp:** khoảng chờ lấy ngẫu nhiên lệch (log-normal) quanh khoảng của chế độ, ~15% số lần nghỉ lâu hơn ×1,5–2,5, luôn lệch vài trăm mili-giây và không bao giờ lặp lại y hệt lần trước.
- **Nghỉ giải lao:** sau 3–6 thao tác (ngẫu nhiên) sẽ nghỉ dài; Tiến trình, tiêu đề nhóm tab và banner trên tab hiện **“Đang nghỉ giải lao 12:34”** kèm thanh đếm ngược.
- **Giờ hoạt động:** ngoài khung giờ, lượt chạy tự chờ và **tự chạy tiếp** (chrome.alarms) khi tới giờ, lệch ngẫu nhiên trong ~15 phút: **“Ngoài giờ hoạt động – tiếp tục lúc 7:42”**. Bấm Bắt đầu ngoài giờ cũng chỉ hẹn giờ chạy.
- **Giới hạn ngày** theo từng loại (bài, nhóm tham gia, từ khoá, nhóm đánh giá). Còn ít lượt mà nhiều nhóm → giãn đều phần còn lại trong ngày, không dồn; chạm giới hạn → dừng, phần còn lại để mai. Giới hạn tham gia ở mục Tìm & tham gia vẫn áp dụng (lấy mức chặt hơn).
- **Giãn cách giữa các lượt:** lượt cùng loại cách lượt trước một khoảng tối thiểu (An toàn: ≥45 phút giữa 2 đợt tham gia nhóm, ≥30 phút giữa 2 lượt đăng). Lượt đăng bài và lượt tham gia nhóm không bao giờ chạy cùng lúc và cách nhau 20–40 phút; lượt bắt đầu sớm sẽ hiện “Giãn cách giữa các lượt – bắt đầu lúc …”.
- **Tài khoản mới/ít hoạt động:** bật để giới hạn mỗi ngày bắt đầu từ 30% và tăng dần tới 100% sau 7 ngày.
- **Trên trang Facebook:** trước khi đăng / bấm Tham gia, tiện ích cuộn đọc trang 3–10 giây; nghỉ 0,3–1,5 giây giữa các bước; **“Gõ như người”** (bật sẵn) gõ bài dưới ~800 ký tự từng cụm 1–6 ký tự (tối đa ~60–90 giây/bài), bài dài hơn thì dán; khi tìm nhóm, khoảng một nửa số lần gõ từ khoá vào ô tìm kiếm của Facebook rồi chọn bộ lọc “Nhóm” (không được thì mở thẳng link tìm kiếm); kết quả được cuộn từ từ với bước dài ngắn khác nhau.
- **Thứ tự ngẫu nhiên:** thứ tự nhóm được xáo mỗi lượt (đăng bài theo ô “Xáo trộn”, tham gia & đánh giá theo tuỳ chọn ở mục này) và tránh lặp lại đúng thứ tự lượt trước.
- **Nâng cấp từ bản cũ:** khoảng chờ cũ (đăng bài, giữa từ khoá, giữa lần tham gia) được chuyển vào “Tuỳ chỉnh”. Nếu bạn từng đổi khác mặc định, “Tuỳ chỉnh” được chọn sẵn; nếu không, dùng “An toàn”. Lượt đang chạy dở lúc cập nhật giữ nguyên nhịp cũ tới khi xong.

## 2e. Kết bạn hàng loạt từ Google Sheet (từ bản 1.5.0)
Mục **Kết bạn hàng loạt** gửi lời mời kết bạn cho từng người trong danh sách, chậm và giống người thật.

**Chuẩn bị Sheet.** Mỗi dòng một người: cột **tên**, cột **UID hoặc link trang cá nhân** (`100012345678`, `facebook.com/profile.php?id=…`, `facebook.com/ten.nguoi.dung`), cột **đã gửi** (ô đánh dấu TRUE = bỏ qua). Tiện ích tự nhận cột theo tên tiêu đề (Tên / UID, Link / Đã gửi, Trạng thái); không nhận ra thì dùng mẫu A = tên, E = UID, G = đã gửi. Có thể chọn cột tay ở *Sửa nguồn & cột → Nâng cao*.

**Thêm danh sách.** Bấm *Thêm danh sách*, dán link Sheet (giữ phần `#gid=…` để đọc đúng trang tính) hoặc dán / chọn file CSV. Tiện ích đọc Sheet bằng tài khoản Google đang đăng nhập trong Chrome; nếu báo không đọc được: mở Sheet đó trong Chrome rồi bấm *Tải lại từ Sheet*, hoặc chia sẻ Sheet “Bất kỳ ai có đường liên kết đều có thể xem”.

**Chạy thử trước.** Nút *Chạy thử* mở từng trang cá nhân, tìm nút *Thêm bạn bè* và báo nút sẽ bấm cùng trạng thái từng người (đã là bạn, đã gửi trước, chỉ theo dõi…) – **không gửi lời mời**, không tính vào giới hạn. Mục *Tìm & tham gia nhóm* cũng có nút *Chạy thử* tương tự cho việc tham gia nhóm.

**Kết bạn.** Trước khi bắt đầu, tiện ích hiện ước tính “Lượt này ~N người, ~X phút”. Mỗi người: mở trang cá nhân trong cửa sổ chạy nền riêng, lướt đọc 2–6 giây, bấm **một lần** nút *Thêm bạn bè* ở phần đầu trang (ngay dưới tên), rồi kiểm tra nút đã đổi thành *Huỷ lời mời*. Tiện ích **không** nhắn tin, chọc, theo dõi, chấp nhận lời mời và **không bao giờ** bấm nút trong khu “Những người bạn có thể biết”. Trạng thái từng người được lưu theo UID nên không bao giờ gửi 2 lần.

**Nhịp an toàn (chế độ “An toàn”).** 10–15 người mỗi lượt; 1,5–4 phút giữa 2 lời mời (không đều); nghỉ 8–15 phút sau mỗi 4–6 lời mời; tối đa ~40 lời mời/ngày và ~200/tuần; cách lượt kết bạn trước ít nhất 1,5 giờ và nghỉ giữa lượt kết bạn ↔ đăng bài / tham gia nhóm; chỉ chạy trong khung giờ hoạt động. “Vừa”: 1–2,5 phút, ~60/ngày. Bật *Tài khoản mới/ít hoạt động* để bắt đầu từ ~15/ngày rồi tăng dần trong 7 ngày. Không chạy cùng lúc với đăng bài / tìm nhóm. Xong lượt, cửa sổ chạy nền tự đóng.

**Khi Facebook chặn.** Gặp “Bạn tạm thời bị chặn”, “You can’t use this feature right now”, giới hạn lời mời, xác minh tài khoản hoặc trang đăng nhập: lượt chạy **dừng ngay**, hiện nguyên câu của Facebook, giữ cửa sổ để bạn xem, và **tạm nghỉ 2 ngày** (cả lịch tự chạy). Hãy nghỉ thật – cố chạy tiếp dễ bị khoá lâu hơn.

**Lời mời chưa được chấp nhận.** Facebook tính cả các lời mời đang chờ. Khi có nhiều lời mời gửi quá 3 ngày chưa được đồng ý, tiện ích nhắc bạn vào *Bạn bè → Lời mời đã gửi* để huỷ bớt lời mời cũ trước khi gửi thêm.

**Lịch tự chạy.** Tab *Lịch tự chạy*: bật “Tự chạy mỗi ngày”, nhập khung giờ (VD `9:00, 12:00, 15:00`, lệch ngẫu nhiên ±15 phút). Mỗi lượt tự tải lại Sheet trước khi gửi. Trình duyệt đang tắt lúc tới giờ thì bỏ lượt đó (không chạy bù dồn dập).

**Ghi kết quả lại vào Sheet (tuỳ chọn).** Đọc Sheet bằng link CSV không ghi được, nên cần một Google Apps Script nhỏ (làm một lần):
1. Mở Sheet → *Tiện ích mở rộng → Apps Script*.
2. Xoá mã có sẵn, dán mã ở hộp *Ghi kết quả lại vào Sheet…* (menu ⋯ của danh sách), bấm *Lưu*.
3. *Triển khai → Tuỳ chọn triển khai mới → Ứng dụng web*; Thực thi dưới dạng **Tôi**; Ai có quyền truy cập **Bất kỳ ai**; cho phép quyền khi Google hỏi.
4. Sao chép URL ứng dụng web (kết thúc bằng `/exec`), dán vào tiện ích, bấm *Kiểm tra kết nối*, đánh dấu “Ghi kết quả vào Sheet sau mỗi lời mời”, *Lưu*.
Có thể đặt `TOKEN` trong mã và nhập cùng mã ở ô *Mã bí mật*. Không dùng Apps Script: menu ⋯ → *Sao chép cột kết quả* (mỗi dòng TRUE / trống, khớp dòng Sheet) rồi dán vào ô G2; hoặc *Xuất CSV*.

## 2f. Lọc bạn bè (từ bản 1.6.0)
Mục **Lọc bạn bè** tìm những người trong danh sách bạn bè của bạn đã lâu không tương tác, tài khoản bị khoá, tên lạ… và huỷ kết bạn từ từ.

**Cách hoạt động.** Tiện ích mở trang `facebook.com/me/friends` trong cửa sổ chạy nền, đọc mã phiên (`fb_dtsg`) có sẵn trên trang rồi gọi API GraphQL nội bộ của Facebook **từ chính trang đó** (cùng phiên đăng nhập trong Chrome). Không cần mật khẩu, không dùng access token, không sửa header, không gửi dữ liệu đi đâu – mọi thứ lưu trong `chrome.storage.local` của máy này.

**Các bước.**
1. *Tải danh sách bạn bè* – đọc từng trang 8 người, nghỉ ngẫu nhiên 0,6–1,5 giây giữa các trang (vài nghìn bạn mất vài phút). Lưu kèm thời điểm tải.
2. *Tải dữ liệu tương tác* – quét **N bài gần nhất** trên trang cá nhân của bạn (mặc định 50, hoặc chỉ bài trong N ngày – đặt ở tab *Nâng cao*): ai đã bày tỏ cảm xúc (mỗi bài tính 1 lần), ai bình luận (đếm từng bình luận), cộng số tin nhắn trong hộp thư 1–1. Nghỉ 1–3 giây mỗi trang cảm xúc / bình luận; 50 bài thường mất 5–15 phút.
3. Bật điều kiện rồi bấm *Xem kết quả*. Nhiều điều kiện cùng bật thì người trong kết quả phải thoả **tất cả**:
   - Không tương tác (cảm xúc + bình luận + tin nhắn = 0), Ít cảm xúc / Ít bình luận / Ít nhắn tin / Tổng tương tác (< n) – chỉ xét tài khoản còn hoạt động;
   - Tài khoản bị khoá / vô hiệu hoá (không còn link trang cá nhân), Tên có ký tự đặc biệt (biểu tượng, emoji, chữ số, chữ “kiểu” như 𝓗𝓸𝓪 / Ｎｇｏｃ), Không có ảnh đại diện (ảnh bóng người mặc định), Giới tính (Nam / Nữ / Khác / Không rõ), Số bạn chung (< n).
4. Bảng kết quả: tìm theo tên / ID, chọn từng người hoặc *Chọn tất cả*, *Xuất CSV*. Mỗi lần xem kết quả được ghi ở *Lịch sử lọc*.
5. *Huỷ kết bạn đã chọn* – hộp xác nhận hiện số người và thời gian ước tính. Nên bấm **Chạy thử** trước (đi qua từng người, kiểm tra phiên đăng nhập, không huỷ ai). Khi chạy thật, nhóm tab hiện “✂️ Huỷ kết bạn 3/20”, cửa sổ chạy nền tự đóng khi xong; từng người được ghi vào lịch sử.

**Nhịp an toàn** (loại “huỷ kết bạn” trong *Tốc độ & an toàn*): An toàn 1–3 phút giữa 2 lượt (không đều), nghỉ giải lao sau vài lượt, tối đa **30 người/ngày**; Vừa 45 giây–2 phút, ~50/ngày; tài khoản mới bắt đầu thấp rồi tăng dần trong 7 ngày; giãn cách với lượt đăng bài / tham gia nhóm / kết bạn; chỉ chạy trong khung giờ hoạt động. Không chạy cùng lúc với lượt tự động khác. Tiện ích **chỉ huỷ những người bạn đã chọn** và còn trong danh sách bạn bè đã tải; chọn nhiều hơn giới hạn ngày thì phần còn lại để mai.

**Tải lại.** Danh sách / dữ liệu tương tác tải trong 24 giờ qua sẽ hỏi lại trước khi tải: *tải lại nhiều lần có thể bị Facebook chặn tính năng*.

**Khi Facebook chặn.** Gặp “Rate limit”, “Bạn tạm thời bị chặn”, checkpoint/xác minh hoặc trang đăng nhập: dừng ngay, giữ cửa sổ để bạn xem, **tạm nghỉ 24 giờ** (vẫn lọc và chạy thử được; tab *Nâng cao → Bỏ tạm nghỉ* nếu chắc chắn).

**Rủi ro & giới hạn.**
- Đây là API **nội bộ, không công khai** của Facebook: Facebook đổi `doc_id` / cấu trúc dữ liệu thường xuyên. Khi tiện ích báo *“Facebook đã đổi API – cần cập nhật doc_id …”*, mở tab *Nâng cao → Kiểm tra API* để xem truy vấn nào hỏng; mọi `doc_id`, tên truy vấn, mẫu biến và đường dẫn dữ liệu nằm trong **`lib/fbapi-config.js`** (hoặc ghi đè không cần sửa file: `chrome.storage.local.set({ fbApiOverride: { queries: { friends: { docId: '…' } } } })`). Khi đường dẫn đổi nhẹ, tiện ích tự tìm khoá tương ứng trong phản hồi.
- Dùng tự động có thể vi phạm điều khoản của Facebook; huỷ kết bạn hàng loạt nhanh dễ bị giới hạn tính năng. Huỷ kết bạn **không hoàn tác được**.
- Dữ liệu tương tác chỉ tính các bài gần nhất trên trang cá nhân của bạn (không tính bài trong nhóm, story, bài người khác) và tin nhắn 1–1 mà hộp thư cũ trả về; người ít xuất hiện chưa chắc là không quen. Bài riêng tư / bị ẩn có thể không đọc được (bỏ qua, ghi “bài lỗi”).
- Không hỗ trợ lọc theo quốc gia / vị trí (cần quyền truy cập đặc biệt, tiện ích không làm).

## 2h. Màn lọc đơn giản (1.7.1)

Lọc bạn bè, Dọn nhóm, Yêu cầu chờ duyệt, Lời mời đã gửi / nhận được và Ứng viên dùng chung một kiểu hai cột: **lựa chọn bên trái** (mỗi dòng một ô đánh dấu, ô số khi cần), **bảng kết quả bên phải** với một nút thao tác chính (ví dụ nút đỏ *Hủy kết bạn (k)*, *Rời nhóm (k)*). Mở Lọc bạn bè / Dọn nhóm lần đầu là tự tải danh sách. Những gì ít dùng (bạn tương tác nhiều, lịch sử, kiểm tra API, bài đã đăng) nằm trong mục **Nâng cao** thu gọn.

Theo dữ liệu thật: bạn bè bị khoá có id dạng base64 "restrictedUserNode<uid>" (tiện ích tự giải mã để hủy kết bạn); Dọn nhóm hiện *Bạn vào lần cuối* (viewer_last_visited_time); Yêu cầu chờ duyệt đọc cả mục "Yêu cầu tham gia đang chờ" trên trang Nhóm của bạn; rời nhóm bấm đúng *Đã tham gia/Joined → Rời nhóm/Leave group → xác nhận*.

## 2g. Tự dò API (1.6.1) và công cụ Nhóm / Bạn bè / Ứng viên (1.7.0)
- **Tự dò doc_id**: trước mỗi bước, tiện ích hỏi chính trang Facebook (MAIN world, `require('<Tên>_facebookRelayOperation')`) và chép yêu cầu GraphQL trang tự gửi để lấy doc_id + biến hiện hành, lưu ở `fbApiDiscovered`. Facebook báo doc_id hết hạn / thiếu biến → tự dò lại, thử lại 1 lần, rồi thử doc_id dự phòng. Xem ở **Lọc bạn bè → Nâng cao → Kiểm tra API**.
- **Dọn nhóm**: tải nhóm đã tham gia, đánh giá hoạt động (trang Giới thiệu, theo giới hạn “nhóm đánh giá”/ngày), điểm sức khoẻ + lý do (Nhóm chết, Spam, Không duyệt bài của bạn, Hay gỡ bài), **Rời nhóm** (chạy thử, ~20/ngày) hoặc **Xoá khỏi danh sách đăng**. Tab “Bài đã đăng”: bài còn hiển thị / chờ duyệt / bị gỡ, cảm xúc & bình luận; tự kiểm tra ~6 giờ và ~24 giờ sau mỗi chiến dịch.
- **Yêu cầu chờ duyệt**: yêu cầu tham gia gửi bằng tiện ích, lọc theo số ngày → **Huỷ yêu cầu** hoặc mở nhóm để trả lời câu hỏi.
- **Lời mời đã gửi / nhận được**: huỷ lời mời cũ (mặc định ≥ 14 ngày, ~40/ngày); lọc lời mời nhận được theo bạn chung, ảnh, tên → **Chấp nhận** / **Xoá lời mời**.
- **Ứng viên**: gom người bình luận dưới bài của bạn (SĐT, email, ý định “ib, quan tâm, ứng tuyển, giá…” + điểm) → CSV, sao chép, **Gửi sang Kết bạn hàng loạt**.
- **Lọc bạn bè → Tương tác nhiều**: bạn tương tác nhiều nhất, gắn thẻ / ghi chú, xuất CSV.

## 3. Lưu ý chống spam (RẤT QUAN TRỌNG)

Facebook có hệ thống phát hiện hành vi đăng hàng loạt. Vi phạm có thể bị **chặn tính năng đăng vào nhóm** (vài giờ – vài tuần), bị **xoá bài**, bị **quản trị viên chặn**, nặng hơn là **khoá tài khoản**.

- **Giới hạn số nhóm**: khoảng **15–25 nhóm/lượt** và **không quá ~40–50 nhóm/ngày** với tài khoản thường; tài khoản mới/ít tương tác nên **dưới 10 nhóm/ngày**. Bảng điều khiển hiển thị “Hôm nay đã đăng: N nhóm” để bạn tự kiểm soát.
- **Khoảng chờ**: giữ **≥ 60 giây** giữa 2 nhóm (mặc định 60–150 giây). Đừng hạ xuống dưới 45 giây.
- **Dùng spintax**: càng nhiều biến thể càng tốt (lời chào, câu mở đầu, cách diễn đạt, emoji). Nội dung giống hệt nhau ở nhiều nhóm rất dễ bị đánh dấu spam.
- **Không đăng link trùng lặp liên tục**: hạn chế dán cùng một đường link (website, form, Zalo) vào mọi bài; nên để số điện thoại/Zalo dạng chữ, hoặc xoay vòng nhiều link bằng spintax, hoặc chỉ để link trong bình luận.
- **Ảnh**: nên thay đổi ảnh giữa các bài mẫu; nhân bản bài mẫu và đổi ảnh để luân phiên.
- **Trộn thứ tự nhóm** và **chia thành nhiều lượt** trong ngày (sáng/chiều), đừng đăng một mạch.
- **Tôn trọng nội quy nhóm**: nhiều nhóm cấm bài tuyển dụng/quảng cáo hoặc chỉ cho đăng vào ngày nhất định. Bài “Chờ duyệt” nhiều lần bị từ chối cũng làm giảm uy tín tài khoản.
- Nếu tiện ích báo **“Facebook giới hạn/chặn”**: dừng hẳn **ít nhất 24–48 giờ**, sau đó giảm số nhóm và tăng khoảng chờ.
- Khi mới dùng, chạy **Bán tự động** với 3–5 nhóm để kiểm tra nội dung hiển thị đúng.

---

## 4. Khi Facebook đổi giao diện – sửa `content/selectors.js`

Facebook thay đổi giao diện thường xuyên. Mọi “cách nhận diện” nút/ô nhập đều nằm trong **một file duy nhất**: `content/selectors.js`.

| Mục | Ý nghĩa |
|---|---|
| `composerTrigger.patterns` | Chữ của ô “Bạn viết gì đi...” trên trang nhóm |
| `dialog` | Selector hộp thoại tạo bài (`[role="dialog"]`) |
| `editor` | Ô soạn nội dung (`div[contenteditable="true"][role="textbox"]`) |
| `photoButton.patterns` | Nút “Ảnh/video” trong hộp thoại |
| `fileInput` | Ô chọn file ảnh ẩn (`input[type="file"]`) |
| `thumbnail` | Ảnh xem trước sau khi tải lên |
| `postButton.patterns` | Nút “Đăng” / “Post” |
| `joinButton` | Nút “Tham gia nhóm” (để báo lỗi chưa tham gia) |
| `pendingPatterns` | Câu báo bài “đang chờ phê duyệt” |
| `blockedPatterns` | Câu báo bị chặn/giới hạn → tự dừng chiến dịch |
| `timing` | Các thời gian chờ (ms) |

**Cách tìm giá trị mới:**
1. Mở một nhóm Facebook, bấm chuột phải vào phần tử (vd nút Đăng) → **Kiểm tra** (Inspect).
2. Xem thuộc tính `aria-label`, `role` hoặc chữ hiển thị của phần tử đó.
3. Thêm mẫu mới vào mảng tương ứng, ví dụ nút Đăng đổi thành “Đăng ngay”:
   ```js
   postButton: {
     selectors: ['[role="button"]', 'button', 'div[aria-label]'],
     patterns: [/^đăng$/i, /^post$/i, /^đăng bài$/i, /^đăng ngay$/i]
   },
   ```
   (`/.../i` là biểu thức chính quy, `^` = bắt đầu, `$` = kết thúc, `i` = không phân biệt hoa thường.)
4. Lưu file → vào `chrome://extensions` → bấm **↻ Tải lại** ở tiện ích → **tải lại tab Facebook**.
5. Thử lại bằng chế độ **Bán tự động** với 1 nhóm.

**Gỡ lỗi nhanh**: mở tab Facebook → F12 → Console, gõ:
```js
FBGP.findComposerTrigger()      // phải ra phần tử ô "Bạn viết gì đi..."
FBGP.findDialogWithEditor()     // sau khi mở hộp thoại: phải ra {dialog, editor}
FBGP.findPostButton(FBGP.findDialogWithEditor().dialog)
```
(Chọn ngữ cảnh “Tiện ích FB” ở ô chọn context của Console – mặc định là “top”.)

---

## 5. Xử lý sự cố

| Thông báo lỗi | Nguyên nhân / cách xử lý |
|---|---|
| Không tìm thấy ô viết bài – có thể chưa tham gia nhóm | Chưa tham gia nhóm, nhóm chỉ admin được đăng, hoặc Facebook đổi giao diện → kiểm tra thủ công, sửa `composerTrigger` |
| Chưa tham gia nhóm | Tham gia nhóm trước (hoặc xoá khỏi danh sách) |
| Không chèn được nội dung | Trình soạn thảo của Facebook đổi → sửa `editor`, thử lại |
| Ảnh không hiện trong bài viết | Ảnh quá lớn/mạng chậm → tăng `timing.imagesPerFile`, giảm số ảnh |
| Nút Đăng vẫn bị khoá | Ảnh chưa tải xong hoặc nội dung trống |
| Facebook giới hạn/chặn | Dừng 24–48h, giảm số nhóm, tăng khoảng chờ |
| Chưa đăng nhập Facebook | Đăng nhập facebook.com trong chính Chrome này |
| Quá thời gian xử lý nhóm này (watchdog) | Trang treo/tải chậm; tiện ích tự chuyển sang nhóm kế tiếp |

| Cửa sổ đăng bài đã bị đóng → đã tạm dừng | Tab đăng bài thực sự đã bị đóng. Bấm **Tiếp tục** để mở lại (tiện ích dùng lại tab đăng bài nếu còn, đóng tab đăng bài thừa). Nhóm đang đăng dở được ghi **Lỗi** (để tránh đăng trùng) – kiểm tra lại nhóm đó. Kéo tab đăng bài sang cửa sổ khác **không** làm tạm dừng. Bản 1.2.1 có lỗi tự tạm dừng dù không đóng gì (tab bị kéo vào cửa sổ chính trong một nhóm tab không tên) – đã sửa ở 1.2.2; các tab “lạc” còn sót từ 1.2.1 có thể đóng tay. Từ 1.2.3 ghi chú này hiện màu vàng kèm giờ và tự ẩn khi bấm **Tiếp tục** (kể cả ghi chú lặp còn sót từ 1.2.1) |
| Báo lỗi cho người hỗ trợ | Bấm **📋 Sao chép nhật ký lỗi** (khung Tiến trình) rồi dán gửi kèm: gồm 200 sự kiện cửa sổ/tab/nhóm tab và chuyển trạng thái gần nhất |
| Cảnh báo “Đừng thu nhỏ cửa sổ đăng bài” | Bấm **↗ Xem tab đăng bài** để mở lại cửa sổ (có thể để nó phía sau cửa sổ khác) |

Mẹo: cửa sổ đăng bài hoạt động ổn định nhất khi **không bị thu nhỏ** (Chrome làm chậm cửa sổ thu nhỏ).

---

## 6. Giới hạn đã biết
- Phụ thuộc giao diện web Facebook: khi Facebook đổi giao diện có thể cần cập nhật `selectors.js`.
- Chỉ hỗ trợ bài viết chữ + ảnh (chưa hỗ trợ video, thăm dò ý kiến, gắn thẻ, đăng ẩn danh, chọn chủ đề/“bán hàng” trong nhóm).
- Nhận diện “Chờ duyệt” dựa trên thông báo/thẻ hiển thị (mẫu chữ trong `pendingPatterns`, vùng thẻ trong `pendingCardContainers` của `selectors.js`); nếu Facebook không hiện thông báo, bài có thể được ghi là “Thành công” dù thực tế đang chờ duyệt.
- Chế độ Tự động chỉ chạy được khi Chrome đang mở (tiện ích giữ máy không ngủ khi đang chạy, nhưng gập máy/hết pin vẫn làm dừng). Nhóm tab và huy hiệu cần Chrome hỗ trợ `tabGroups`; nếu không có sẽ tự bỏ qua.
- AI: fact-guard dựa trên mẫu nhận dạng (SĐT, email, link, số + đơn vị, ngày); không kiểm tra được tên địa danh, tên công ty hay số viết bằng chữ. Phát hiện gần trùng dựa trên so khớp từ, không hiểu nghĩa. Ảnh dán từ địa chỉ URL chỉ tải được khi trang web cho phép.

## 7. Cấu trúc thư mục
```
manifest.json          Khai báo tiện ích (MV3)
background.js          Service worker: hàng đợi, cửa sổ đăng bài riêng, nhóm tab/huy hiệu, giữ máy thức, delay (chrome.alarms), chu kỳ, lịch sử
content/selectors.js   ★ Cấu hình selector & mẫu chữ (sửa khi Facebook đổi giao diện)
content/poster.js      Tự động điền nội dung, ảnh, bấm Đăng trên trang nhóm
content/finder.js      Đọc trang tìm nhóm, trang Giới thiệu, mẫu bài; bấm Tham gia (tiêm khi cần)
bg-finder.js           Service worker: hàng đợi tìm / đánh giá / tham gia nhóm, giới hạn ngày
finder-ui.js           Bảng điều khiển mục “Tìm & tham gia nhóm”
pacing-ui.js           Bảng điều khiển mục “Tốc độ & an toàn”
bg-friends.js          Service worker: kết bạn hàng loạt (Sheet, hàng đợi, giới hạn ngày/tuần, lịch tự chạy, ghi Sheet)
content/friend.js      Trang cá nhân: tìm & bấm nút Thêm bạn bè ở đầu trang (tiêm khi cần)
lib/friends.js         Đọc CSV/Sheet, chuẩn hoá UID, cột kết quả, lịch, ghi Sheet qua Apps Script
friends-ui.js          Bảng điều khiển mục “Kết bạn hàng loạt”
lib/fbapi-config.js    ★ Cấu hình API GraphQL của Facebook cho “Lọc bạn bè” (doc_id, tên truy vấn, mẫu biến, đường dẫn, mẫu lỗi)
lib/fbapi.js           Đọc token từ HTML, dựng yêu cầu, đọc phản hồi (tự tìm khoá khi cấu trúc đổi), phân loại lỗi
lib/ffilter.js         Điều kiện lọc, gộp tương tác, tên lạ, ảnh mặc định, ước tính thời gian huỷ kết bạn
content/ffilter.js     Gọi API trong tab facebook.com (tiêm khi cần)
bg-ffilter.js          Service worker: tải bạn bè / tương tác, kiểm tra API, hàng đợi huỷ kết bạn
ffilter-ui.js          Bảng điều khiển mục “Lọc bạn bè”
dashboard.html/.css/.js  Bảng điều khiển
lib/common.js          Spintax, chuẩn hoá & chống trùng link nhóm, chu kỳ đăng, bài theo ngày, CSV…
lib/db.js              Lưu ảnh trong IndexedDB
lib/cleanup.js         Dọn dẹp dữ liệu: cắt nhật ký cũ, bỏ dữ liệu tạm của lượt đã xong, chọn ảnh mồ côi để xoá
lib/ai.js              Gọi OmniRoute (OpenAI-compatible), chọn model, fact-guard, chia lô, kiểm tra trùng, kho biến thể
lib/pacing.js          Nhịp chạy như người: chế độ, khoảng chờ không đều, nghỉ giải lao, giờ hoạt động, giới hạn ngày, kế hoạch gõ phím
lib/schedule.js        Lịch chạy (1.9.0): lần chạy tới, máy trạng thái tới giờ / bỏ lỡ / đang bận / ngoài giờ, nhập sao lưu
bg-schedule.js         Service worker: lưu lịch, báo thức chủ, gọi lại hàm bắt đầu của từng mục, giữ máy thức
schedule-ui.js         Bảng điều khiển: nút đồng hồ, hộp Hẹn giờ chạy, mục Lịch chạy
lib/finder.js          Số thành viên, gộp/lọc kết quả, lưu vào danh sách, đọc trang Giới thiệu, chấm điểm nhóm
icons/                 Biểu tượng
```

## v1.8.1 – Theo dõi tiến trình ở thanh đáy
- Mọi tiến trình hiện ở **một thanh cố định dưới đáy**: việc ngắn (tải, lưu, kiểm tra, AI tạo bài – có "Đang tạo 10/20 bài") và lượt chạy dài (đăng bài, tìm/tham gia, kết bạn, lọc/huỷ kết bạn, dọn nhóm, lời mời) với trạng thái, x/y, %, mục đang làm, đếm ngược nghỉ, Tạm dừng/Tiếp tục/Bỏ qua/Dừng/Xem tab. Bấm vào thanh để mở bảng chi tiết lên trên. Nhiều việc cùng lúc: tối đa 3 hàng, còn lại gom vào "+N".
- Nút đang chạy hiện vòng xoay + chữ và bị khoá để không bấm hai lần. Thanh bên hiện vòng xoay + x/y cho mục đang chạy.

## v1.8.4 – Gọn nhẹ, tự dọn dẹp
- **Tự dọn dẹp mỗi ngày** (và khi cập nhật tiện ích / mở lại trình duyệt, chỉ lúc không có lượt đang chạy): bỏ nhật ký chẩn đoán cũ hơn 14 ngày, nhật ký tham gia/kết bạn/lọc bạn bè/công cụ cũ hơn 1 năm, bài theo ngày cũ hơn 30 ngày, kết quả tìm nhóm chưa tham gia không thấy lại trong 90 ngày, bài đã theo dõi cũ hơn 120 ngày; lịch sử đăng bài cũ hơn 14 ngày chỉ giữ 200 ký tự đầu của bài (đủ để theo dõi bài). Lượt đã xong bỏ bài AI tạo sẵn & biến thể (bài đã đăng vẫn còn). **Không xoá** bài mẫu, danh sách nhóm/Sheet, lịch sử gửi lời mời (chống gửi trùng), chu kỳ đăng, cài đặt.
- **Ảnh không còn bài nào dùng** (bài mẫu đã xoá, bài theo ngày hết hạn) được xoá khỏi IndexedDB sau 1 ngày.
- Mục **Sao lưu** có dòng dung lượng đang dùng và nút **Dọn dẹp** để dọn ngay.
- Khi rảnh không còn báo thức chạy mỗi phút (chỉ bật khi có lượt chạy / nhóm tab cần đóng); luôn nhả "giữ máy thức" khi không chạy; nhật ký chẩn đoán ghi gộp thay vì ghi lại 200 dòng sau mỗi sự kiện.
- Bảng điều khiển: đồng hồ đếm ngược / kiểm tra cửa sổ dừng hẳn khi tab bảng điều khiển bị ẩn; mục Kết bạn & Lọc bạn bè không vẽ lại bảng lớn khi đang ở mục khác.

## v1.8.7 – Đổi tên thành “Tiện ích FB”
- Tên tiện ích: **Tiện ích FB – Đăng nhóm, tìm nhóm, kết bạn, lọc bạn bè** (tên ngắn **Tiện ích FB**) vì tiện ích không còn chỉ đăng bài. Đổi ở manifest (name, short_name, description, tiêu đề nút), tiêu đề & thương hiệu bảng điều khiển (dòng phụ “Đăng nhóm · tìm nhóm · kết bạn”), chú thích biểu tượng, dải thông báo trên tab Facebook, nhật ký chẩn đoán, mã Apps Script ghi Sheet.
- **Không đổi** khoá lưu trữ, kiểu tin nhắn, ID nội bộ – dữ liệu và cài đặt giữ nguyên khi cập nhật.
- Sao lưu: file xuất tên `tien-ich-fb-backup-<ngày giờ>.json`; dấu định dạng trong file vẫn là `app: "fb-group-poster"` để bản cũ vẫn nhập được. Khi nhập chấp nhận cả `fb-group-poster` và `tien-ich-fb`.
- `release.ps1`: file zip `tien-ich-fb-<phiên bản>.zip`, tiêu đề release / tag “Tiện ích FB <phiên bản>”.
- README.md viết lại thành hướng dẫn sử dụng đầy đủ mọi tính năng.

## v1.9.0 – Lịch chạy (hẹn giờ cho mọi lượt chạy)
- **Hẹn giờ thay vì chạy ngay** cho mọi lượt chạy dài: nút đồng hồ gắn liền bên phải nút bắt đầu (Chiến dịch đăng, Tìm & đề xuất / Tìm & tham gia luôn, Tham gia nhóm đã chọn, Tải / tải lại bạn bè, Dọn nhóm: tải nhóm & kiểm tra bài đã đăng, Yêu cầu chờ duyệt, Lời mời đã gửi / nhận được, Ứng viên) và nút **Hẹn giờ** trong các hộp bắt đầu (Bắt đầu kết bạn – nút chính đổi tên **Chạy ngay**, Hủy kết bạn, Rời nhóm / Huỷ yêu cầu / Huỷ, chấp nhận, xoá lời mời). Không có nút “Tải tương tác” và “Chấm điểm nhóm” (việc ngắn, chạy kèm luồng khác).
- Hộp **Hẹn giờ chạy**: Một lần (ngày + giờ) / Hằng ngày (giờ + chọn thứ) / Lặp mỗi N giờ (1–24, từ một mốc); xem trước “Lần chạy tới”; cảnh báo khi giờ hẹn ngoài giờ hoạt động. Chạy đúng luồng kiểm tra của nút gốc (chọn nhóm/người…), bỏ hộp xác nhận “chạy ngay”, cho hẹn cả khi đang có lượt khác chạy. Nguồn “AI viết mới” không hẹn được (cần duyệt bài trước khi đăng).
- Lịch lưu ở `chrome.storage.local["schedules"]`: `{ id, kind, label, msg, when: { type: 'once'|'daily'|'interval', at, time, days, everyH }, enabled, nextAt, pending, lastRunAt, lastResult, runs }`. `msg` là **đúng tin nhắn bắt đầu** mà bảng điều khiển gửi (START, FINDER_SEARCH, FINDER_JOIN, FRIEND_START, FF_LOAD_FRIENDS, FF_LOAD_INTER, FF_UNFRIEND_START, TL_LOAD_GROUPS, TL_REVIEW, TL_TRACK, TL_LEADS, TL_LOAD_SENT, TL_LOAD_INCOMING, TL_START), luôn bỏ `dryRun`. Tới giờ `bg-schedule.js` gọi lại đúng hàm bắt đầu (`startCampaign`, `finderStart`, `friendStart`, `ffLoadFriends`, `ffLoadInteractions`, `ufStart`, `tlLoad*`, `taStart`) – không lặp logic chạy. Kết bạn từ Sheet: tải lại Sheet trước như lịch tự chạy cũ. “Bài theo ngày” lặp lại dùng bài của ngày chạy.
- Logic thuần ở `lib/schedule.js` (`nextRun`, `plan`, `finish`, `upsert`, `toggle`, `importList`…). **Một báo thức chủ** `fbgp-sched` đặt vào lần cần thức dậy sớm nhất; không có lịch bật thì không có báo thức. Khôi phục khi trình duyệt khởi động (chờ 10 giây để các mục khác chuyển lượt cũ sang Tạm dừng trước), khi cài/cập nhật tiện ích và khi service worker thức dậy.
- Tới giờ: bỏ lỡ quá **60 phút** (máy ngủ / Chrome đóng) → ghi “bỏ lỡ”, hẹn lần sau; đang có lượt khác chạy/tạm dừng (mọi mục loại trừ lẫn nhau, Lọc bạn bè & công cụ dùng chung `ffRun`) → thử lại **mỗi phút**, quá **2 giờ** → “Bỏ qua vì đang bận”; ngoài giờ hoạt động → chờ tới giờ mở (như nhịp chạy hiện có); giới hạn ngày / tạm nghỉ an toàn do chính hàm bắt đầu kiểm tra → ghi lỗi. Mỗi lần tới giờ ghi `diagLog` (`sched.fire`, `sched.missed`, `sched.busy-wait`, `sched.busy-skip`, `sched.wait-hours`) và hiện thông báo.
- **Giữ máy thức**: còn ít nhất một lịch bật → `chrome.power.requestKeepAwake('system')` (dùng chung `syncKeepAwake` của background.js); tắt/xoá hết → nhả.
- Thêm quyền **`background`**: Chrome khởi động sớm (khi đăng nhập Windows) và chạy tiếp sau khi đóng cửa sổ cuối cùng, nếu người dùng bật “Continue running background apps when Google Chrome is closed” (Cài đặt › Hệ thống). Quyền này không có cảnh báo cài đặt. Không tác dụng trên ChromeOS; trên macOS Chrome đã bỏ chế độ chạy nền từ bản 109.
- Mục mới **Lịch chạy** (thanh bên, cạnh Tốc độ & an toàn; huy hiệu số lịch đang bật): danh sách với biểu tượng loại, tên, quy tắc lặp, lần chạy tới, kết quả lần trước; công tắc bật/tắt, Chạy ngay, Sửa, Xoá; dòng nhắc “Để máy và Chrome luôn mở; máy sẽ không ngủ khi có lịch” và hướng dẫn chạy khi đã đóng hết cửa sổ (nút mở `chrome://settings/system`).
- **Sao lưu**: file xuất có `schedules`; khi nhập, lịch được gửi qua service worker (`SCHED_IMPORT`) và **luôn ở trạng thái tắt**.
- Tin nhắn mới: `SCHED_SAVE`, `SCHED_TOGGLE`, `SCHED_DELETE`, `SCHED_RUN_NOW`, `SCHED_IMPORT`, `SCHED_TICK`. File mới: `lib/schedule.js`, `bg-schedule.js`, `schedule-ui.js`. Lịch tự chạy cũ của Kết bạn hàng loạt (`friendSchedule`) giữ nguyên.

## v1.9.1 – Hẹn giờ bài AI đã duyệt, giữ xuống dòng
- **Hộp “Duyệt bài AI cho từng nhóm”** có thêm nút **Duyệt & Hẹn giờ** cạnh “Duyệt tất cả & Bắt đầu đăng”: duyệt y như “Duyệt tất cả” (cùng kiểm tra, thẻ Chưa đạt → bài gốc) rồi mở hộp **Hẹn giờ chạy** thay vì đăng ngay. Lịch lưu kèm `config.assigned` (đúng các bài đã duyệt / sửa tay, cùng đường `startCampaign` như khi đăng ngay) → tới giờ **không gọi AI lại**. Huỷ hộp hẹn giờ → quay lại hộp duyệt.
- **Nút đồng hồ** cạnh “Duyệt bài & Bắt đầu đăng” (nguồn AI) không còn báo “không hẹn giờ được”: mở hộp duyệt ở chế độ hẹn giờ (nút chính là **Duyệt & Hẹn giờ**); chưa tạo bài thì nhắc tạo, tạo xong hộp duyệt tự mở đúng chế độ.
- Bài AI đã duyệt chỉ hẹn **Một lần** (lặp lại sẽ đăng lại y hệt các bài): hộp hẹn giờ ẩn Hằng ngày / Lặp mỗi N giờ và có dòng gợi ý; `lib/schedule.js` (`onceOnly`, `upsert`) cũng từ chối, kể cả khi Sửa lịch.
- **Sửa lỗi mất xuống dòng**: bài từ **Kho biến thể** (biến thể cũ) hoặc do model trả về bị dồn thành một đoạn, các câu nối bằng dấu cách. Nguyên nhân: không có bước nào giữ cấu trúc dòng của bài gốc khi model trả bài một dòng (thường kèm đảo thứ tự câu), và kho lưu nguyên bản đó. Mới: `AI.restoreLines(text, base)` – bài gốc có xuống dòng mà bài không có dòng nào → tách lại đúng chỗ dòng của bài gốc (khớp nguyên văn), phần còn lại tách theo câu; chỉ thay dấu cách bằng xuống dòng, không đổi chữ (kiểm tra thông tin, “Gần trùng” giữ nguyên). Áp dụng khi tạo biến thể, tạo bài theo nhóm, lấy bài từ kho (`fillFromPool` nhận `base`), mở biến thể đã lưu ở Bài viết mẫu và khi đăng nguồn “Biến thể đã lưu”.
