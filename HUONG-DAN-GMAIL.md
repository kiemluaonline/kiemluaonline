# Tiếp nhận Gmail — giai đoạn biểu mẫu

Phạm vi hiện tại: thành viên gửi thông tin tự nguyện, xem lịch sử của mình; Admin tiếp nhận. **Chưa có nội dung hướng dẫn nhiệm vụ, mức thưởng hoặc thao tác cộng Lúa.** Mục này độc lập với nhiệm vụ Link/App và không thay đổi dữ liệu/ví hiện có. Không tự tạo tài khoản Google, đăng nhập Google, kiểm tra mật khẩu với Google hay hướng dẫn né xác minh.

## Giao diện

- Thành viên: Nhiệm vụ → Gmail. Nhập địa chỉ Gmail, mật khẩu tạm và xác nhận có quyền bàn giao; gửi → Chờ kiểm tra. Lịch sử không hiển thị mật khẩu. Có thể xóa thông tin đăng nhập đã gửi.
- Admin: mở mục tiếp nhận Gmail. Danh sách chỉ có siêu dữ liệu và địa chỉ che một phần. Chọn xem thông tin và xác nhận để mở email/mật khẩu trong thời gian ngắn. Thông tin được ẩn khi hết thời gian, đổi trang, ẩn tab hoặc đăng xuất. Xem thông tin được ghi nhận, trạng thái chuyển Đã tiếp nhận; **đây không phải duyệt thưởng**.
- Không có ảnh/logo của website tham khảo. Giữ thương hiệu Trạm Có Lúa và thông báo tại chỗ.

## Dữ liệu và quyền truy cập

- Email và mật khẩu tạm được mã hóa AES-256-GCM; mỗi lần gửi dùng IV ngẫu nhiên, AAD ràng buộc phiên bản/bản ghi/người gửi. Ngoài ciphertext chỉ lưu email đã che và dấu vân tay HMAC để chống gửi trùng.
- Hai Secret riêng: `GMAIL_CREDENTIAL_KEY` cho mã hóa và `GMAIL_EMAIL_KEY` cho dấu vân tay địa chỉ. Không có giá trị dự phòng trong mã nguồn, không dùng DEVICE_SALT.
- Mật khẩu không được trả trong lịch sử/danh sách, không lưu vào localStorage, không đi qua Telegram hoặc log. Chỉ Admin có quyền mới được chủ động xem thông tin; không có tính năng xuất hàng loạt.
- Thông tin đăng nhập lưu tối đa **7 ngày** từ lúc gửi. Hết hạn là từ chối xem ngay, kể cả khi cron chưa chạy. Cron hằng ngày xóa ciphertext/IV; người gửi và Admin có thể xóa sớm. Giữ lịch sử tối thiểu và dấu chống gửi trùng; không tuyên bố xóa tức thì khỏi các bản sao lưu Cloudflare.
- Đổi mật khẩu và cấu hình khôi phục khi bàn giao là thao tác của người dùng trên Google; website không thực hiện thay họ. Không dùng tài khoản cá nhân đang sử dụng hoặc mật khẩu dùng chung cho nhiệm vụ này.
- Chưa có xác minh tài khoản thực sự tồn tại trên Google; gửi biểu mẫu không chứng minh tài khoản/mật khẩu hợp lệ.

## Chuẩn bị trước khi bật trên website thật

1. Sao lưu D1 theo quy trình vận hành hiện tại. Kiểm tra diff và migration `migrations/0010_gmail_submissions.sql`. Đây là migration thêm bảng riêng, không xóa/viết lại các bảng cũ.
2. Áp dụng migration 0010 vào D1 trước khi triển khai Worker mới. Với môi trường đã có các migration cũ, có thể dùng lệnh sau trong thư mục dự án sau khi xác nhận đúng tài khoản Cloudflare và database binding:

   ```sh
   npx wrangler d1 execute tram-lua-db --remote --file=migrations/0010_gmail_submissions.sql
   ```

   Không chạy các migration cũ chưa đối chiếu lại trạng thái cơ sở dữ liệu. Không dùng dữ liệu/tài khoản thật để chạy kiểm thử.
3. Tạo **hai khóa độc lập** trên thiết bị của chủ website. Trong Termux có OpenSSL, chạy hai lần:

   ```sh
   openssl rand -base64 32
   ```

   Nếu chưa có OpenSSL: `pkg install openssl-tool`. Không gửi kết quả vào chat, GitHub hoặc ảnh chụp. Hai giá trị phải khác nhau.
4. Trên điện thoại, mở Cloudflare Dashboard → Worker `tram-lua` → Settings → Variables and Secrets. Thêm hai mục loại **Secret**, tên đúng `GMAIL_CREDENTIAL_KEY` và `GMAIL_EMAIL_KEY`, giá trị là hai kết quả ở bước 3. Hoặc dùng `npx wrangler secret put TEN_KHOA` khi đã đăng nhập tài khoản Cloudflare. Không điền khóa thật vào `.dev.vars.example`.
5. Chỉ triển khai bản mã đã kiểm thử và xem lại diff. Khi thiếu khóa/sai định dạng, biểu mẫu không cho tiếp nhận mới; không có cách ghi mật khẩu thẳng vào D1 để bỏ qua bước này.
6. Kiểm tra bằng tài khoản/thông tin giả: thành viên gửi → chỉ mình xem lịch sử → Admin chủ động xem → ẩn/xóa → kiểm tra không đổi số dư. Thử iPhone/Android, tải lại menu, lỗi mạng và từ chối xác nhận. Chưa thể coi đã kiểm thử thật chỉ dựa vào test SQLite/trình duyệt local.

**Giữ khóa:** Không tự ghi đè/đổi khóa khi còn ciphertext cần đọc; mất khóa mã hóa thì không thể đọc lại. Thay HMAC key làm thay đổi dấu chống trùng. Phiên bản này chưa có công cụ xoay khóa tự động; cần lập kế hoạch di chuyển dữ liệu trước khi thay.

## Kiểm thử mã nguồn

```sh
npm run check:google
node tests/link_restart_smoke.mjs
npm run check
python3 tests/schema_check.py
```

Bộ Gmail gồm module/crypto, Worker thật với auth/CSRF/SQLite và giao diện. Không gọi Google thật. Kết quả chạy và giới hạn môi trường sẽ được ghi trong báo cáo bàn giao; các lệnh ở trên không đồng nghĩa đã được chạy trên Cloudflare D1 thật.
