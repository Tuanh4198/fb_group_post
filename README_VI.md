# FB Group Poster – Tiện ích đăng bài nhóm Facebook

Tiện ích Chrome (Manifest V3) giúp đăng **cùng một nội dung** (có spintax, kèm ảnh) lên **nhiều nhóm Facebook** ngay trên Chrome mà bạn **đã đăng nhập sẵn**.

> Từ 04/2024 Facebook đã gỡ Groups API, vì vậy tiện ích thao tác trực tiếp trên giao diện facebook.com (giống bạn tự bấm), **không dùng API, không lưu và không xử lý mật khẩu**. Mọi dữ liệu chỉ nằm trong máy bạn (chrome.storage + IndexedDB).

---

## 1. Cài đặt

1. Giải nén file `fb-group-poster.zip` ra một thư mục cố định (ví dụ `D:\Tools\fb-group-poster`). **Đừng xoá thư mục này** sau khi cài.
2. Mở Chrome, gõ vào thanh địa chỉ: `chrome://extensions`
3. Bật **Chế độ dành cho nhà phát triển** (Developer mode) ở góc trên bên phải.
4. Bấm **Tải tiện ích đã giải nén** (Load unpacked) → chọn thư mục vừa giải nén (thư mục có file `manifest.json`).
5. Ghim tiện ích lên thanh công cụ (biểu tượng mảnh ghép 🧩 → ghim **FB Group Poster**).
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
   - **Dễ nhận biết tab đang bị điều khiển**: tab nằm trong **nhóm tab** màu xanh “🤖 Đang đăng 3/20” (tạm dừng: vàng “⏸ Tạm dừng 3/20”; xong: xanh lá “✅ Xong 20/20” rồi tự gỡ nhóm); tiêu đề tab có tiền tố **🤖**; trên trang có **viền phát sáng** quanh màn hình và **dải thông báo** “🤖 FB Group Poster đang tự động đăng bài – vui lòng không thao tác trên tab này” với nút **Tạm dừng** / **Dừng** (bấm 2 lần). Bán tự động: viền chuyển **vàng** + “Kiểm tra rồi bấm Đăng”. Trong lúc chờ nhóm tiếp theo, dải này hiện **đếm ngược**. Tôn trọng cài đặt *giảm chuyển động* của hệ điều hành.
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
- **⬇ Xuất JSON**: lưu toàn bộ bài mẫu (kèm ảnh, biến thể AI), bài theo ngày, danh sách nhóm, cài đặt, lịch sử. **Không** chứa API key Gemini (sang máy mới cần nhập lại key).
- **⬆ Nhập JSON**: khôi phục trên máy khác (sẽ **thay thế** dữ liệu hiện có, có hỏi xác nhận).

---

## 2b. AI biến thể (Gemini)

Dùng AI Google Gemini (bằng **API key của chính bạn**) để viết lại bài mẫu thành nhiều phiên bản khác nhau – **giữ nguyên** lương, thưởng, địa chỉ, khu vực, SĐT, email, link, tên công ty, số lượng tuyển, hạn nộp – giúp bài ở các nhóm không trùng lặp.

### Lấy API key (miễn phí)
1. Mở <https://aistudio.google.com/apikey>, đăng nhập tài khoản Google.
2. Bấm **Create API key** → sao chép key (dạng `AIza…`).
3. Trong tiện ích vào **🤖 Cài đặt AI** → dán vào ô **API key** (bấm 👁 để hiện/ẩn) → **💾 Lưu cài đặt AI**.

> 🔒 Key **chỉ lưu trên máy này** (`chrome.storage.local`), không nằm trong file sao lưu JSON, chỉ được gửi tới `generativelanguage.googleapis.com` (từ bảng điều khiển). Không bao giờ được gửi lên trang Facebook.

### Chọn model
- Bấm **⟳ Tải danh sách model**: tiện ích lấy các model key của bạn dùng được và **tự chọn bản “flash” mới nhất** (ưu tiên bản ổn định, không “lite”, không “preview”).
- Có thể **gõ tay** tên model (vd `gemini-2.5-flash`, `gemini-2.5-flash-lite`) nếu cần.
- **🔌 Kiểm tra kết nối** để xác nhận key + model hoạt động (không tốn lượt tạo nội dung).

### Cách 1 – Tạo & lưu biến thể cho bài mẫu
1. Mở bài mẫu → **✨ AI tạo biến thể** → chọn **Số lượng** (3–10), **Giọng văn** (Chuyên nghiệp / Thân thiện / Ngắn gọn / Gấp - tuyển gấp), **Yêu cầu thêm** (tuỳ chọn) → **✨ Tạo biến thể**.
2. Mỗi biến thể hiện thành một thẻ: sửa trực tiếp, **🔄 Tạo lại** từng cái, **🗑 Xoá**.
3. **Kiểm tra thông tin (fact-guard)**: tiện ích tự tìm SĐT (`0912 345 678`, `0912.345.678`, `+84…`), email, link, số tiền/đơn vị (`15-30tr`, `8 triệu`, `2%`, `75m2`, `2,5 tỷ`, `500k`…), ngày (`30/6`) trong bài gốc; biến thể nào thiếu sẽ có **cảnh báo đỏ** liệt kê phần thiếu (không tự xoá – bạn tự sửa).
4. **💾 Lưu các biến thể** → bài mẫu có huy hiệu **✨ N AI** trong danh sách.
- Bài gốc có spintax: AI dùng bản gốc (lựa chọn đầu tiên của mỗi `{…|…}`).

### Cách 2 – Chiến dịch: chọn “Nguồn nội dung”
- **Bài gốc (spintax)** – như trước.
- **Biến thể đã lưu (xoay vòng)** – chia đều các biến thể đã lưu cho các nhóm (trộn ngẫu nhiên, mỗi vòng đổi thứ tự); spintax bên trong biến thể vẫn được giải. Không gọi AI khi đang đăng.
- **AI tạo theo số nhóm** – *tạo trước, duyệt rồi mới đăng*:
  1. Chọn bài mẫu + nhóm. Số bài N = **đúng số nhóm sẽ đăng** lượt này (sau giới hạn N nhóm/lượt).
  2. Xem ước tính: *“Sẽ gọi Gemini K lần (~T token)”*. Mỗi lần gọi tạo tối đa **10 bài** (đổi được 5–15 ở ô “Số bài mỗi lần gọi”); ví dụ 23 nhóm → 3 lần gọi (10 + 10 + 3). Thiếu bài thì chỉ xin bổ sung đúng số còn thiếu.
  3. Tên/ghi chú nhóm (phần sau dấu `|` trong danh sách nhóm) được gửi kèm để AI chỉnh nhẹ lời chào cho hợp nhóm – **không** đổi thông tin thật.
  4. Bấm **✨ Tạo N bài cho N nhóm**. Sau mỗi lô, tiện ích kiểm tra cục bộ (không tốn thêm lượt): thiếu thông tin, mất dấu tiếng Việt, **gần trùng** giữa các bài (so 3 từ liên tiếp, ngưỡng ~60%) và **gần trùng bài đã đăng vào chính nhóm đó trong 14 ngày**. Bài lỗi được tạo lại **1 lần** (gộp trong 1 lần gọi); vẫn lỗi thì đánh dấu.
  5. **Bảng duyệt**: Nhóm | Biến thể (sửa được) | Kiểm tra. **🔄 Tạo lại** từng dòng. Dòng **đỏ** (thiếu thông tin) nếu không sửa sẽ đăng **bài gốc**; dòng **vàng** là lưu ý, vẫn đăng.
  6. **✅ Duyệt tất cả & Bắt đầu** – khi đăng **không gọi AI nữa**; bài AI mới được giữ vào **kho biến thể** của bài mẫu.
  - Tích **“Dùng kho biến thể trước, thiếu thì AI tạo thêm”** để lấy bài từ kho (bỏ bài đã đăng gần đây vào nhóm đó, mỗi bài chỉ dùng 1 lần/lượt), AI chỉ tạo phần còn thiếu → tiết kiệm hạn mức.
- Bảng tiến trình, Lịch sử và file CSV có cột **Nội dung** (Bài gốc / Biến thể #k / AI tạo mới / Kho biến thể) và nội dung đã đăng. Khi AI lỗi (chưa có key, hết hạn mức 429, lỗi mạng, bị chặn an toàn, không đạt kiểm tra) → nhóm đó dùng bài gốc và ghi **“AI lỗi → dùng bài gốc”**.

### Chi phí & hạn mức
- Gói miễn phí của Gemini API có **giới hạn số yêu cầu/phút và /ngày** (tuỳ model, Google thay đổi theo thời gian – xem trang *Rate limits* trong AI Studio). Bản `flash-lite` thường có hạn mức cao hơn.
- Chế độ “AI tạo theo số nhóm” gộp nhiều bài vào một lần gọi nên 20 nhóm chỉ tốn ~2 lần gọi. Ước tính token chỉ là gần đúng; số thật hiển thị sau khi tạo (lấy từ `usageMetadata`).
- Gặp lỗi **429** (vượt hạn mức): tiện ích tự chờ theo `Retry-After` và thử lại 1 lần; vẫn lỗi thì báo bằng tiếng Việt – đợi vài phút hoặc đổi model.
- Nếu bạn bật thanh toán (billing) cho project Google Cloud, việc gọi API có thể **tính phí** theo token. Với gói miễn phí, Google có thể dùng dữ liệu gửi lên để cải thiện sản phẩm – không đưa thông tin nhạy cảm vào bài mẫu.
- Luôn **đọc lại** bài AI trước khi đăng: fact-guard chỉ bắt được SĐT/email/link/số tiền/ngày, không bắt được mọi sai sót (vd đổi tên quận, số lượng tuyển viết bằng chữ).

---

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
(Chọn ngữ cảnh “FB Group Poster” ở ô chọn context của Console – mặc định là “top”.)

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
dashboard.html/.css/.js  Bảng điều khiển
lib/common.js          Spintax, chuẩn hoá & chống trùng link nhóm, chu kỳ đăng, bài theo ngày, CSV…
lib/db.js              Lưu ảnh trong IndexedDB
lib/ai.js              Gọi Gemini API, chọn model, fact-guard, chia lô, kiểm tra trùng, kho biến thể
icons/                 Biểu tượng
```
