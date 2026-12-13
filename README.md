# Cổng tra cứu thông tin Giấy chứng nhận – Hệ thống từ thiện Fly To Sky

Website: https://certificates.flytoskycharity.vn · Trang quản trị: `/admin/`

- **Đơn vị vận hành:** Phòng Tổ chức - Hành chính Công ty & Ban Tổ chức - Hành chính Nhóm từ thiện Fly To Sky
- **Đơn vị chủ quản:** Hệ thống từ thiện Fly To Sky

Chạy trên **Cloudflare Pages** (cùng kiến trúc với Tủ sách Bồ Câu Trắng – Khuyendoc): thư mục xuất bản `public`, không cần lệnh build, API trong `functions/`, dữ liệu ở **D1**, ảnh ở **R2**. Bản cũ (Next.js trên Vercel + Google Apps Script) được lưu tham khảo trong `legacy/`.

## Tính năng
- **Tra cứu liên thông**: một ô tìm kiếm (SĐT viết kiểu nào cũng được, họ tên không dấu, mã giấy) trả về cùng lúc:
  - Giấy chứng nhận của cổng này (dữ liệu cũ từ Google Sheets + giấy cấp mới),
  - GCN ủng hộ và Giấy xác nhận tài trợ ở **Khuyendoc** (Tủ sách Bồ Câu Trắng),
  - GCN tình nguyện viên ở **FTS Workspace**.
- **Chống làm giả**: mỗi giấy có mã ngẫu nhiên và mã xác thực HMAC (`CERT_SECRET`). QR trên giấy dẫn tới `/xac-thuc/<mã>?s=<mã xác thực>`; trang xác thực lấy dữ liệu gốc từ D1, dựng lại giấy và cho tải PDF/ảnh. Giấy bị thu hồi hiển thị rõ lý do. Sửa thông tin giữ nguyên mã và lưu lịch sử.
- **Dự án kêu gọi**: trang `/du-an/<slug>` có tiến độ, đếm ngược, thông tin chuyển khoản, form ủng hộ tạo VietQR với cú pháp riêng `CÚPHÁP SĐT`.
- **Duyệt ủng hộ thủ công**: người ủng hộ tạo mã QR, chuyển khoản, bấm “Tôi đã chuyển tiền”; admin xem app ngân hàng rồi bấm **Duyệt** (Admin → Duyệt ủng hộ) để cấp GCN. Đọc sao kê tự động chỉ là tùy chọn (mặc định tắt).
- **Nhiều mẫu cho một dự án**: mẫu có “mức tiền tối thiểu”; hệ thống chọn mẫu cao nhất mà số tiền đạt tới, nhiều mẫu cùng mức thì chọn ngẫu nhiên. Trình sửa mẫu kéo thả ngay trong admin.
- **Chống làm giả bằng ảnh liền khối**: trang công khai chỉ hiện ảnh giấy đã ghép sẵn (nền + chữ + chữ ký + QR + hình chìm mã giấy thành một ảnh JPEG), cần đúng mã xác thực mới xem được. Phôi trống, chữ ký, con dấu chỉ quản trị viên xem được. Việc ghép chạy ngầm ở trình duyệt quản trị khi có giấy mới hoặc giấy vừa sửa (góc trái dưới admin báo "Đang tạo ảnh giấy: còn N").
- **Đề xuất điều chỉnh**: người nhận gửi từ trang xác thực (cần 4 số cuối điện thoại); admin duyệt ở mục Đề xuất điều chỉnh, giấy cập nhật và trang tra cứu ghi rõ thông tin cũ → mới.
- **Admin riêng** (không phải sửa mã): dự án, mẫu, giấy (cấp lẻ, cấp hàng loạt, sửa, thu hồi), duyệt ủng hộ, nhập dữ liệu cũ từ Google Sheets, cài đặt nội dung, tài khoản & nhật ký.

## Tệp giấy cấp ở nơi khác & chữ ký số
Admin → Giấy chứng nhận → Sửa → **Tệp giấy đã cấp**: chọn loại (Giấy khen / Giấy chứng nhận / Khác) và hình thức.

**Luồng nhập nhanh:** Admin → Giấy chứng nhận → **+ Nhập giấy đã ký**. Nhập họ tên, dự án, ngày cấp, loại giấy, chọn bản scan ký tay hoặc PDF ký số và tải tệp lên. Hệ thống kiểm tra tệp trước khi tạo hồ sơ, lưu bản gốc vào R2 riêng tư, cấp mã và liên kết xác thực trong một lần. Bản scan được ghi nhận là do tài khoản quản trị Fly To Sky tải lên, không tự chứng thực chữ ký tay. Ảnh JPG/PNG/WEBP tải lại đúng tệp sẽ được đối chiếu bằng SHA-256 tại mục Kiểm tra giấy ngay cả khi không có QR. Ảnh chụp mới hoặc scan lại của giấy không có QR (giấy khen, giấy ký tay cũ): thẻ Kiểm tra giấy mời người dùng nhập mã in trên giấy hoặc họ tên, rồi mở bản gốc đã lưu. Trình duyệt tự căn ảnh chụp theo bản gốc (tìm điểm đặc trưng + phép chiếu), so từng vùng sau khi cân bằng sáng, tô đỏ và phóng to chỗ khác, kết luận 3 mức: *Khớp bản gốc* / *Có chỗ khác* / *Chưa so chắc được*. Phần so ảnh chạy trên máy người dùng (`public/assets/align.js`), không tốn phí.

### Dự án quy đổi (VD trồng rừng: 50.000đ = 1 cây) – 2 mẫu giấy
- Số tiền **chia hết** đơn giá (50.000đ, 100.000đ…) → **mẫu quy đổi** (mẫu có ô *Số lượng quy đổi*, in VD "3" cây).
- Số tiền **lẻ** (VD 120.000đ) → **mẫu ghi bằng tiền**, không quy đổi ra cây.
- Mặc định hệ thống tự nhận biết theo ô *Số lượng quy đổi* trên mẫu; có thể chỉ định ở Mẫu giấy → *Dự án có quy đổi: dùng mẫu này khi*.
- Giấy đã cấp trước đây: Dự án → Sửa → **Chọn lại mẫu cho các giấy đã cấp theo quy tắc này** (chỉ đổi giấy sai mẫu, ảnh giấy được ghép lại).

### Quyên góp hiện vật (sách, máy tính, màn hình…)
- Bật cho từng dự án: Admin → **Dự án** → Sửa → *Nhận quyên góp hiện vật*, khai danh mục (mỗi dòng `Tên | đơn vị | mục tiêu`) và yêu cầu về hiện vật.
- Người gửi đăng ký tại `/ung-ho/hien-vat` (nút có sẵn trên trang dự án và trang Quyên góp): hiện vật + số lượng, thông tin người gửi (họ tên, SĐT, địa chỉ), hình thức gửi (bưu điện/đơn vị vận chuyển hoặc mang trực tiếp), **văn phòng nhận chỉ Hà Nội hoặc Gia Lai** (Cài đặt → Quyên góp hiện vật), cam kết **trả trước phí vận chuyển (không COD)**, rồi khai **đơn vị vận chuyển, mã bưu gửi, ngày gửi, ảnh bưu gửi** — ngay lúc đăng ký hoặc bổ sung sau bằng đường dẫn riêng `/ung-ho/hien-vat?gui=…`.
- Mỗi lượt có mã `HV00001…` để ghi ngoài kiện hàng. Ảnh bưu gửi lưu ở R2 `parcels/`, chỉ admin xem được.
- Admin → **Duyệt ủng hộ** → tab *Hiện vật chờ nhận*: mở kiện, kiểm đếm, bấm **Đã nhận hiện vật**, sửa số lượng thực nhận → hệ thống cấp **Giấy xác nhận ủng hộ hiện vật** (ghi rõ hiện vật, không ghi số tiền). Trang dự án tự cộng hiện vật đã nhận theo từng loại.
- Mẫu giấy: Admin → Mẫu giấy → *Dùng cho: Chỉ ủng hộ hiện vật* để có phôi riêng (VD tiêu đề GIẤY XÁC NHẬN). Không có mẫu riêng thì dùng mẫu chung.

### AI hỗ trợ (miễn phí, tùy chọn)
Dùng **Cloudflare Workers AI** (mô hình đọc ảnh Llama 4 Scout, gói miễn phí 10.000 neuron/ngày, dùng chung cả tài khoản Cloudflare):
- `/api/ai-read`: đọc mã giấy và họ tên in trên ảnh chụp giấy không có QR, tự tìm và mở bản gốc để so.
- `/api/ai-compare`: khi thuật toán thấy chỗ khác hoặc chưa chắc, AI ghi chú thêm khác biệt (chỉ để tham khảo, không quyết định thật/giả).

Bật: project Pages → **Settings → Bindings → Add → Workers AI**, tên biến `AI` → deploy lại. Giới hạn: mỗi IP 20 lượt/giờ, toàn hệ thống `AI_DAILY_LIMIT` lượt/ngày (mặc định 120, đặt ở Variables nếu muốn đổi). Chưa gắn hoặc hết lượt thì tự chuyển sang cho người dùng nhập mã/họ tên. PDF vẫn kiểm tra chữ ký và có hướng dẫn kiểm tra lại tại NEAC như trước.

Chỉ nhận 2 hình thức:
- **Bản scan có chữ ký tay** (ảnh JPG/PNG/WEBP hoặc PDF).
- **PDF có chữ ký số**: hệ thống kiểm tra ngay khi tải (tài liệu nguyên vẹn, chữ ký khớp chứng thư, chuỗi chứng thư lên Root CA quốc gia, chứng thư còn hiệu lực khi ký). Không hợp lệ thì từ chối.

Khi tra cứu, trang xác thực hiện tệp gốc và kết quả chữ ký số. Ở thẻ Kiểm tra giấy, người dùng tải PDF lên: hệ thống kiểm tra chữ ký số và đối chiếu với tệp gốc đã lưu (trùng khớp từng byte). PDF ký sai hoặc người ký không phải Fly To Sky được ghi vào Nhật ký xác thực.
NEAC (neac.gov.vn) không có giao diện kết nối công khai, nên hệ thống tự kiểm tra theo cùng nguyên tắc và kèm nút mở trang kiểm tra của NEAC để đối chiếu thủ công. Tình trạng thu hồi chứng thư (OCSP/CRL) chưa kiểm tra trực tuyến.

## Triển khai lần đầu trên Cloudflare
1. **Workers & Pages → Create → Pages → Connect to Git** → chọn `flytoskycharity/FTSC-GCN`.
   - Production branch: `main` (nhánh duy nhất; nhánh `cloudflare` cũ đã bỏ từ 20/11/2026) · Framework preset: *None* · Build command: *(để trống)* · Build output directory: `public`.
2. **Storage & Databases → D1 → Create**: tên `fts-certificates`. Bảng tự tạo ở lần chạy đầu.
3. **R2 → Create bucket**: tên `fts-certificates-media`.
4. Vào project Pages → **Settings → Bindings**:
   - D1 database: biến `DB` → `fts-certificates`
   - R2 bucket: biến `MEDIA` → `fts-certificates-media`
5. **Settings → Variables and Secrets** (Production), chọn kiểu *Secret*:
   | Biến | Bắt buộc | Ghi chú |
   |---|---|---|
   | `ADMIN_PASSWORD` | ✔ | Đăng nhập lần đầu bằng tài khoản `admin` + mật khẩu này; luôn dùng được để khôi phục. |
   | `ADMIN_SESSION_SECRET` | ✔ | Chuỗi ngẫu nhiên ≥ 32 ký tự. |
   | `CERT_SECRET` | ✔ | Chuỗi ngẫu nhiên ≥ 32 ký tự. **Đặt một lần, không đổi** (đổi sẽ làm mọi QR đã in không còn khớp). |
   | `FEDERATION_KEY` | nên có | Khóa tra cứu liên thông; đặt **cùng giá trị** ở Khuyendoc và FTS Workspace. |
   | `SYNC_KEY` | tùy chọn | Cho dịch vụ hẹn giờ gọi `/api/bank-sync?key=...`. |
6. **Deployments → Retry deployment** để nhận binding và biến mới. Mở `https://<project>.pages.dev/admin/` để kiểm tra.

## Chuyển tên miền certificates.flytoskycharity.vn sang Cloudflare
1. Trong project Pages → **Custom domains → Set up a custom domain** → nhập `certificates.flytoskycharity.vn`. Cloudflare hiển thị giá trị CNAME, dạng `<project>.pages.dev`.
2. Vào quản lý DNS tên miền tại **HostVN**, sửa bản ghi `certificates` (đang trỏ về Vercel, thường là `cname.vercel-dns.com`):
   - Loại: `CNAME` · Tên: `certificates` · Giá trị: `<project>.pages.dev` · TTL: mặc định.
   - Chỉ sửa đúng bản ghi `certificates`; **không đụng** bản ghi `@`, `www`, `MX`, `TXT` của website chính và hộp thư.
3. Chờ Cloudflare báo *Active* (vài phút đến vài giờ). Mở lại https://certificates.flytoskycharity.vn để kiểm tra.
4. Sau khi chạy ổn: gỡ tên miền khỏi project Vercel cũ và tắt Web App của Google Apps Script (khóa API cũ đã nằm công khai trong mã nguồn bản cũ).

Đường dẫn cũ `/tracuu` và `/saoke` tự chuyển sang `/tra-cuu`, `/sao-ke`.

## Chuyển dữ liệu cũ
Admin → **Nhập dữ liệu cũ**: chia sẻ Google Sheets ở chế độ “Bất kỳ ai có đường liên kết – Người xem”, nhập bảng **KEUGOI** (dự án) rồi bảng **GCN**. Mã cũ (`FT26…`, `GCN_1`…) giữ nguyên, có thêm mã xác thực; link Google Drive cũ hiện thành nút “Bản gốc”. Nhập lại nhiều lần vẫn an toàn (mã trùng tự bỏ qua).

## Liên thông (định dạng chung)
Mỗi hệ thống trả `GET <đường dẫn>?q=...` với header `x-fts-federation-key: <FEDERATION_KEY>`:
- Khuyendoc: `/api/federation/lookup`
- FTS Workspace: `/api/public/federation-certificates`
- Cổng này (cho hệ thống khác dùng): `/api/federation/lookup`

```json
{ "results": [ { "type": "Giấy chứng nhận ủng hộ", "code": "BCT-2026-1234567", "name": "…", "org": "…",
  "phone": "093****446", "project": "…", "amount": 500000, "amountText": "", "date": "2026-11-06",
  "status": "valid", "url": "https://…/xac-thuc/…", "documents": [ { "label": "Giấy xác nhận tài trợ", "url": "https://…" } ] } ] }
```

## Cấu trúc
- `functions/_lib/`: `db.js` (bảng D1, cài đặt), `auth.js` (đăng nhập, quyền), `certs.js` (mã, chữ ký, chọn mẫu, cấp giấy), `bank.js` (sao kê, nhận diện cú pháp), `federation.js` (tra cứu liên thông), `render.js` (HTML các trang), `qr.js` (QR, VietQR).
- `functions/api/admin/*`: API quản trị. `public/admin/`: giao diện quản trị.
- `public/assets/`: CSS, JS trang công khai; `cert.js` dựng giấy trên canvas và xuất PDF.

## Thử trên máy
```sh
node --no-warnings tests/dev-server.mjs   # http://localhost:8788 , admin / test-pass
node tests/smoke.mjs                      # kiểm tra nhanh các trang và API
node tests/pdfsig.mjs                     # kiểm tra bộ đọc chữ ký số PDF
```

### Gửi liên kết giấy chứng nhận qua email

Trong Cloudflare Pages, đặt secret `RESEND_API_KEY` và biến `CERT_EMAIL_FROM` (địa chỉ gửi thuộc tên miền đã xác minh trên Resend, chỉ nhập địa chỉ). Triển khai lại sau khi cập nhật cấu hình. Tên hiển thị của người gửi là Fly To Sky.

Tại **Giấy chứng nhận**, chọn **Gửi email** ở một dòng hoặc đánh dấu nhiều giấy còn hiệu lực trên cùng trang. Kiểm tra từng địa chỉ, chỉnh tiêu đề và lời nhắn, chọn người nhận để xem trước rồi bấm gửi. Mỗi người nhận một thư riêng có nút và liên kết xác thực. Việc cấp hoặc sửa giấy không tự gửi thư.

### Tết chuyền tay 2027

Site Tết chuyền tay đặt `FEDERATION_KEY` bằng đúng giá trị `FEDERATION_KEY` đang dùng ở Cổng Giấy chứng nhận (không cần biến mới). Chỉ khi muốn dùng khóa riêng cho Tết chuyền tay mới đặt thêm `TETCHUYENTAY_FEDERATION_KEY` ở đây. Mọi lượt tra cứu (mã giấy `TCT-2027-…`, số điện thoại, họ tên đầy đủ) đều hỏi thêm Tết chuyền tay; giấy và trạng thái hiệu lực được đọc từ hồ sơ gốc tại thời điểm tra cứu, số điện thoại luôn được che.
