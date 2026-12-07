# PubCrypto — giai đoạn kiểm tra kết nối
- Ba biến Cloudflare: PUBCRYPTO_API_KEY, PUBCRYPTO_SITE_KEY, PUBCRYPTO_FORWARD_SECRET. Không lưu giá trị vào GitHub.
- Admin > Cài đặt hệ thống > PubCrypto > Kiểm tra kết nối. Chỉ GET catalog từ đối tác, dùng mã kiểm thử riêng; không mở link được trả về, không cộng thưởng, không sửa D1.
- Tài liệu: https://pub.cryptolinkforearn.com/documentations/
- Đối chiếu tỷ giá Lúa/VNĐ với tỷ giá Lúa/USD và các trường reward_usd, member_reward, publisher_reward_usd thực tế. Ví dụ trong tài liệu chưa thống nhất với diễn giải doanh thu publisher; không dùng để quyết toán.
- Trước khi mở nhiệm vụ: đổi Forward Secret từng bị lộ, xác minh cách xác thực trạng thái callback (công thức chữ ký tài liệu không bao gồm status), xác minh quy tắc pending/approved/chargeback và đối soát trùng nguồn. Chưa xử lý postback hay kích hoạt nhiệm vụ thật.

## Giai đoạn 2 — danh sách nháp
- Admin đọc danh sách gọn, chọn ID nhiệm vụ thật, lưu danh sách nháp vào riêng key pubcrypto_draft_selection. Lưu không bật nhiệm vụ, không phát link, không sửa ví. Mặc định không chọn gì. Đối chiếu nguồn trùng thủ công; không lọc theo tên hoặc mức thưởng 0 khi lưu nháp; chỉ yêu cầu ID, tên và dữ liệu thưởng hợp lệ. Khi lưu kiểm tra lại catalog hiện hành. Chưa mở trang thành viên hoặc callback.
