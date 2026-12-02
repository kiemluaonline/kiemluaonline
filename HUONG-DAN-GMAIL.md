# Nhiệm vụ Gmail

Gmail là loại nhiệm vụ thứ ba cạnh Link và App, dùng chung phiên nhiệm vụ, trạng thái xét duyệt, lịch sử và ví Lúa hiện có.

## Dành cho Admin

1. Mở **Quản lý nhiệm vụ → Gmail**.
2. Nhập tên nhiệm vụ, hướng dẫn và mức thưởng Lúa; chọn mỗi người một lần hoặc mỗi ngày một lần. Bật công khai khi đã sẵn sàng.
3. Mở **Duyệt bằng chứng → Gmail → Chờ duyệt**. Mỗi hồ sơ hiển thị đầy đủ địa chỉ Gmail và mật khẩu đã gửi, ngay trong dòng xét duyệt. Chỉ Admin đăng nhập mới truy cập được các thông tin này.
4. Chọn **Duyệt** hoặc **Từ chối** theo quy trình hiện có. Duyệt cộng đúng mức Lúa của hồ sơ một lần; từ chối không cộng Lúa. Thành viên không được tự quyết định số thưởng qua biểu mẫu.
5. Hồ sơ đã duyệt/từ chối vẫn nằm trong lịch sử tương ứng. Không có thời hạn tự xóa thông tin Gmail. Các nút xóa bằng chứng chủ động của Admin vẫn yêu cầu xác nhận và giữ nguyên sổ Lúa/giới hạn lượt.

## Dành cho thành viên

1. Mở **Nhiệm vụ → Gmail**.
2. Đọc hướng dẫn và mức thưởng do Admin đặt, chọn **Làm nhiệm vụ**.
3. Nhập địa chỉ @gmail.com, mật khẩu, xác nhận có quyền và tự nguyện bàn giao tài khoản, rồi chọn **Gửi nhiệm vụ**.
4. Hồ sơ chuyển **Chờ duyệt**; lúc gửi chưa được cộng Lúa. Khi Admin duyệt, Lúa được cộng vào ví và lịch sử được cập nhật.

Một địa chỉ Gmail đã gửi không thể được gửi lại ở nhiệm vụ hoặc tài khoản thành viên khác, kể cả biến thể thêm dấu chấm. Nhiệm vụ mỗi ngày cho phép gửi tài khoản Gmail khác ở ngày Việt Nam tiếp theo. Không gửi mật khẩu đăng nhập Trạm Có Lúa vào biểu mẫu Gmail.

## Tích hợp và vận hành

- Không cần bảng mới, migration mới hay khóa Gmail riêng. Dùng cấu hình `DEVICE_SALT` hiện có; cần giữ ổn định để đọc được các hồ sơ đã lưu và duy trì dấu chống trùng.
- Gmail được phân loại bằng cấu hình `gmail_task:<id>`; dữ liệu lưu trong cơ chế nhiệm vụ chung. Link và App giữ quy tắc hiện tại.
- Email và mật khẩu được bảo vệ khi lưu; máy chủ chỉ trả bản đầy đủ cho Admin đã xác thực trong trang duyệt thông thường. Không có nút mở khóa, thao tác tiếp nhận riêng hoặc thời gian ẩn tự động.
- Lịch sử thành viên không trả mật khẩu hay nội dung bảo vệ. Không lưu các trường Gmail trong bộ nhớ trình duyệt lâu dài, không gửi Telegram, không ghi nhật ký thông tin đăng nhập.
- Không tự tạo tài khoản Google, không thử đăng nhập Google hoặc xác minh mật khẩu với Google. Gửi biểu mẫu không chứng minh thông tin hợp lệ; Admin tự kiểm tra theo nội dung nhiệm vụ đã công bố.
- Bản tiếp nhận Gmail độc lập cũ chưa được triển khai đã được thay thế. Không áp dụng migration 0010 hoặc cấu hình khóa riêng của bản đó.

## Kiểm thử

```sh
npm run check:google
npm run check
node tests/link_restart_smoke.mjs
python3 tests/schema_check.py
```

Các bài Gmail dùng Worker thật với SQLite tạm và thông tin giả: phân quyền, gửi chờ duyệt, Admin xem đầy đủ, duyệt/từ chối, số thưởng do Admin cấu hình, chống gửi/duyệt trùng, tranh chấp đồng thời và lịch sử lâu dài. Kiểm thử trình duyệt tùy chọn dùng `tests/gmail_tasks_browser_smoke.py` với Playwright/Chromium và API giả ở màn hình 360, 390 và 1280 pixel. Chúng không thay thế kiểm thử Cloudflare D1 hay điện thoại thật.
