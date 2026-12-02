# Nhiệm vụ Gmail — gửi trực tiếp và theo dõi lịch sử

Gmail nằm cạnh Link và App trong menu Nhiệm vụ. Mở mục Gmail là thấy ngay biểu mẫu; không cần bấm Bắt đầu/Làm nhiệm vụ, không có ô 1/1 hoặc thanh tiến độ.

## Thành viên

1. Mở **Nhiệm vụ → Gmail**, đọc hướng dẫn và mức Lúa do Admin đặt.
2. Nhập tài khoản @gmail.com và mật khẩu, đọc khung lưu ý màu vàng rồi bấm **Gửi nhiệm vụ**. Không có ô tích bắt buộc.
3. Hồ sơ được ghi nhận **Chờ duyệt**. Biểu mẫu vẫn mở để gửi tiếp, không phải chờ hồ sơ trước được xử lý.
4. Theo dõi **Lịch sử Gmail đã gửi** ngay bên dưới biểu mẫu. Có phân trang cho lịch sử dài. Mỗi hồ sơ hiển thị địa chỉ, tên nhiệm vụ, thời điểm, số thưởng và trạng thái riêng; không trả mật khẩu về lịch sử thành viên.

Mặc định không giới hạn lượt gửi. Admin có thể chọn **Không giới hạn** hoặc đặt số hồ sơ tối đa mỗi thành viên cho từng nhiệm vụ trong một ngày, ví dụ 1 hoặc 1000. Hạn mức ngày được đặt lại lúc **00:00 giờ Việt Nam**. Phần Gmail không áp dụng hạn mức IP hay mã trình duyệt của Link/App. Vẫn cần đăng nhập tài khoản thành viên đang hoạt động và gửi vào nhiệm vụ Gmail đã được Admin bật.

Quy tắc gửi trùng được xác định bằng **cặp Gmail + mật khẩu**:

- Cùng địa chỉ và cùng mật khẩu: không nhận hồ sơ trùng, kể cả bấm hai lần hoặc gửi đồng thời từ các thành viên khác nhau.
- Cùng địa chỉ nhưng mật khẩu khác: được tạo hồ sơ mới, chờ Admin xét duyệt riêng.
- Gmail được chuẩn hóa chữ hoa/thường và dấu chấm để tránh biến thể của cùng địa chỉ; mật khẩu được so sánh chính xác, không tự cắt khoảng trắng hoặc đổi chữ.

## Admin

1. Mở **Quản lý nhiệm vụ → Gmail** để đặt tên, hướng dẫn, mức Lúa và bật/tắt nhiệm vụ. Trong mục **Lượt gửi của mỗi thành viên**, chọn **Không giới hạn** hoặc **Đặt số lượt mỗi ngày** rồi nhập số như 1 hoặc 1000. Lưu nhiệm vụ để áp dụng. Các nhiệm vụ cũ mặc định giữ không giới hạn.
2. Mở **Duyệt bằng chứng → Gmail**. Admin đã đăng nhập xem trực tiếp đầy đủ địa chỉ và mật khẩu trong từng hồ sơ.
3. Chọn **Duyệt** hoặc **Từ chối** theo quy trình hiện có. Duyệt mới cộng mức thưởng đã lưu của hồ sơ, đúng một lần; từ chối không cộng. Mỗi hồ sơ được duyệt độc lập. Mỗi lần gửi thành công tính một lượt trong ngày, kể cả hồ sơ chờ duyệt, đã duyệt, từ chối hoặc được Admin dọn bằng chứng sau đó. Nhập sai thông tin hoặc bị từ chối vì trùng cặp không tiêu tốn lượt. Tăng/giảm hạn mức không xóa lịch sử hay thay đổi Lúa đã cộng.
4. Hồ sơ và lịch sử cũ được giữ nguyên. Không có cơ chế tự xóa. Các nút xóa bằng chứng chủ động vẫn yêu cầu xác nhận và không làm thay đổi sổ Lúa.

## Tích hợp và vận hành

- Không cần migration mới, bảng mới hoặc Secret Gmail riêng. Giữ nguyên `DEVICE_SALT` và binding D1 hiện có.
- Dùng chung bảng nhiệm vụ, hồ sơ và sổ Lúa. Mỗi lần gửi Gmail có period key riêng, không cần khởi tạo phiên nhiệm vụ và không tạo lượt bắt đầu giả.
- Cặp Gmail/mật khẩu được nhận diện bằng dấu HMAC; nội dung gửi được bảo vệ khi lưu. Không lưu mật khẩu trong browser storage hoặc gửi Telegram.
- Hồ sơ cũ vẫn có trong lịch sử Gmail, kể cả khi Admin đổi loại nhiệm vụ hoặc đã chủ động xóa bằng chứng. Nếu không còn đọc được địa chỉ thì lịch sử hiển thị thông báo trung tính.
- Những hồ sơ cũ còn đọc được được bảo toàn dấu chống gửi trùng trước khi Admin xóa nội dung. Với nội dung đã bị xóa hoặc hỏng từ trước khi nâng cấp, không thể khôi phục mật khẩu để đối chiếu lại.
- Không tự tạo hoặc đăng nhập Google, không kiểm tra mật khẩu với Google. Việc gửi biểu mẫu không chứng minh thông tin hợp lệ; Admin xét duyệt theo hướng dẫn đã công bố.

## Kiểm thử

```sh
npm run check
npm run check:google
node tests/link_restart_smoke.mjs
python3 tests/schema_check.py
```

Bài Gmail chạy Worker thật với SQLite tạm, gồm gửi liên tiếp không có phiên bắt đầu, thay đổi/mất IP và mã trình duyệt, hạn mức dùng chung đã đầy, cặp trùng, đổi mật khẩu, hồ sơ cũ, yêu cầu đồng thời, lịch sử riêng có phân trang và cộng thưởng đúng một lần.

Kiểm thử giao diện tùy chọn: `tests/gmail_tasks_browser_smoke.py` dùng frontend thật, API giả và Chromium ở 360/390/1280 pixel, gồm biểu mẫu mở sẵn, gửi tiếp khi đang chờ duyệt, nhiều biểu mẫu độc lập, lịch sử chậm/lỗi, chuyển trang và đăng xuất. Không sử dụng tài khoản hoặc giao dịch thật để chạy kiểm thử.

Khung lưu ý màu vàng thay ô tích: **Gửi đúng mật khẩu và đăng xuất ngay sau khi gửi.** Không thay đổi mật khẩu cho đến khi nhiệm vụ được duyệt. Không có thời hạn duyệt tự đặt thêm.
