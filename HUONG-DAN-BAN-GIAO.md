# Hướng dẫn vận hành và bàn giao Trạm Có Lúa

## 1. Kiến trúc hiện tại
- Frontend: public/ (JavaScript, HTML, CSS).
- Backend: src/worker.js và các module chức năng; Cloudflare Workers.
- Cơ sở dữ liệu: D1, các migration trong migrations/. Không chạy migration phá hủy dữ liệu.
- Cron: mỗi giờ (60 phút) đối soát tối đa 5 Link đủ điều kiện; mỗi hồ sơ cách lần kiểm tra trước ít nhất 90 giây; hằng ngày dọn dữ liệu tạm. Không tự động chuyển khoản ngân hàng.
- Trung tâm vận hành trong Admin: tình trạng cấu hình, lần chạy cron đã ghi nhận, lượng Lúa được cộng tự động thực tế, danh sách cần xử lý. Không phải kiểm tra kết nối trực tiếp đến đối tác.

## 2. Hồ sơ bàn giao
- Chốt commit GitHub đã kiểm thử, lưu bản ZIP/release mã nguồn và tài liệu hướng dẫn từng nguồn.
- Sao lưu D1 riêng trong tài khoản Cloudflare. Bản ZIP không chứa dữ liệu thật; cần bảo vệ dữ liệu ngân hàng, email, lịch sử và nhật ký.
- Ghi lại các Secret theo **tên**, không đưa giá trị vào Git hoặc tài liệu: SETUP_KEY, DEVICE_SALT, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, IPAPI_API_KEY, LINK_PROVIDER_TOKEN_<NGUỒN> (và các biến theo từng hình thức/VIEW), LINK_PROVIDER_PAID_VIEW_CONFIRMED_<NGUỒN> (và theo hình thức nếu có). Kiểm tra thêm biến cấu hình dịch vụ thẻ theo module và tài liệu tương ứng.
- Khi bàn giao, phân quyền tài khoản Cloudflare/GitHub, đối tác, tên miền, Google OAuth riêng; thay/thu hồi khóa phù hợp. DEVICE_SALT phải được bảo quản khi di chuyển dữ liệu đang dùng vì thay đổi có thể làm đổi mã nhận diện trình duyệt. Không sao chép Secret công khai.
- Chỉ chuyển dữ liệu cá nhân khi có căn cứ, quyền hạn và biện pháp bảo mật phù hợp. Khi chỉ chuyển nhượng bộ mã nguồn, dùng cơ sở dữ liệu trống/test; không mặc định chuyển dữ liệu thành viên.

## 3. Thử nghiệm trước khi chuyển
1. Tạo môi trường staging với D1 riêng; chỉnh database_id và tên Worker trong wrangler.jsonc bản staging.
2. Chạy migration và bộ kiểm thử bằng Node 22: npm run check:google; npm run check; node tests/link_restart_smoke.mjs; python3 tests/schema_check.py.
3. Kiểm tra đăng nhập, nhiệm vụ thủ công, Developer API, Quick Link, Check View, quota, CAPTCHA, mua sắm, rút tiền bằng dữ liệu thử.
4. Kiểm tra tên miền: hiện mã nguồn còn tham chiếu nhiemvu.click trong link quay về, Google callback mặc định, metadata, tài liệu và trang công khai. Cần chuyển đổi có kiểm thử nếu đổi tên miền; giữ URL cũ hoạt động đến khi xử lý hết phiên còn tồn tại.
5. Đối chiếu số tài khoản, tổng sổ Lúa, nhiệm vụ và các khoản đang chờ trước/sau khi phục hồi dữ liệu. Không tự động phát thưởng hoặc chuyển tiền chỉ để thử.
6. Kiểm tra Cron và lần chạy trên Admin. Chỉ đưa môi trường mới vào vận hành sau khi xác minh và chuẩn bị đường quay lại.

## 4. Các phần không tự động hóa mù quáng
- API tạo link không chứng minh lượt được đối tác tính tiền. Chỉ bật tự cộng với nguồn đã xác nhận điều kiện thanh toán.
- Nguồn chưa có API View, đơn hàng chưa được xác nhận, cảnh báo gian lận và chuyển khoản ngân hàng cần kiểm tra theo dữ liệu thực.
- Không cung cấp nút xuất toàn bộ dữ liệu nhạy cảm ra trình duyệt. Sao lưu qua quyền quản trị hạ tầng.
- Hosting PHP/MySQL không tương thích trực tiếp D1/Workers. Cần adapter backend, chuyển đổi SQL và lịch Cron, kiểm thử bảo mật, dữ liệu và giao dịch trước khi sử dụng.

## 5. Lộ trình nâng cấp tiếp
- Tách lớp cấu hình nền tảng, quản lý tên miền/branding, tài liệu cài đặt mới.
- Tách Admin theo nhóm nghiệp vụ, phân trang và tìm kiếm server-side cho danh sách lớn, theo dõi trạng thái các nguồn, hàng đợi và số liệu đối soát.
- Báo cáo doanh thu đối tác chỉ từ dữ liệu được xác nhận, đối chiếu chi thưởng, phí, thanh toán và lợi nhuận.
- Sao lưu định kỳ và diễn tập khôi phục trên môi trường riêng; phân quyền quản trị chi tiết nếu có nhiều nhân viên.

## Anti-Fraud 4.0 — xác minh bổ sung tùy chọn
- Mặc định không gọi Turnstile. Giữ nguyên các giới hạn tài khoản/phiên, xác minh nguồn và chờ duyệt rủi ro.
- Tạo widget Turnstile trên Cloudflare với hostname của website. Thêm biến AF4_TURNSTILE_SITE_KEY (site key công khai) và Secret AF4_TURNSTILE_SECRET_KEY (không đưa vào Git). Chỉ sau khi thử ở staging, đặt AF4_TURNSTILE_ENABLED=1.
- Chỉ yêu cầu xác minh bổ sung khi có nhiều dấu hiệu rủi ro và chuẩn bị cấp Link mới. Không chặn mở lại phiên CAPTCHA đã quay về; không tính lượt vì chưa xác minh xong. Xác minh Turnstile không phải chứng cứ doanh thu và không tự cộng Lúa.
- Kiểm tra hostname, action, ngữ cảnh tài khoản/nhiệm vụ/trình duyệt, token dùng một lần và timeout ở máy chủ. Nếu lỗi hoặc thiếu khóa khi đã bật, không cấp Link mới cho phiên cần xác minh. Đặt AF4_TURNSTILE_ENABLED=0 để tắt riêng lớp này nếu cần.
- Kiểm thử với widget staging và tài khoản test trên Safari/Android; kiểm tra cả hủy, thất bại, hết hạn và nguồn API không bị gọi trước xác minh.
