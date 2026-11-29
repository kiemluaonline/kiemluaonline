# Quản lý nguồn rút gọn dùng chung

Admin > Quản lý nhiệm vụ > Quản lý nguồn rút gọn. Thêm tên và mã nguồn; API GET trả JSON; điền đúng tên miền, URL tạo link có {destination}, URL check view có {alias}, đường dẫn trường JSON (ví dụ data.views). Dùng {token} thay token; nếu cần, mở Cloudflare Worker tram-lua > Settings > Variables and Secrets, thêm Secret LINK_PROVIDER_TOKEN_<MÃ_NGUỒN_VIẾT_HOA>. Không gửi token qua GitHub hoặc lưu trong trường URL.

Kiểm tra kết nối bằng nút Tạo link kiểm thử (không có nhiệm vụ hay Lúa) và Kiểm tra view bằng alias. Chỉ dùng API được đối tác cho phép. Tạo nhiệm vụ Link, chọn nguồn và Tự động cấp link riêng; chọn tự động tra cứu view nếu có trường số lượt. Khi nguồn chưa đủ cấu hình, server không cho bật công khai. Link được cấp riêng từ máy chủ, alias lưu theo phiên, không chia sẻ alias giữa phiên; lỗi API không dùng link chung thay thế. Trở về và CAPTCHA giữ Chờ Admin đối soát. Dữ liệu view được ghi cùng alias trong hồ sơ, không tự cộng Lúa. Nguồn có POST, callback, cấu trúc JSON đặc biệt, hoặc API không công khai có thể cần adapter khác. Cơ chế chung không xác nhận rằng view là lượt được tính tiền; cần đối soát thực tế. Các nhiệm vụ cũ giữ cấu hình và số dư. Cấu hình nguồn lưu trong settings hiện tại, không cần migration mới.

Danh sách nguồn ban đầu trống. Chỉ nguồn do Admin tự lưu mới xuất hiện trong lựa chọn nhiệm vụ. BBMKTS không được tự thêm. Chọn Link thủ công nếu chưa muốn dùng API; không cần tạo nhà cung cấp.

Không còn công cụ riêng theo tên đối tác trong giao diện. Mỗi nguồn tự thêm dùng chung nút Kiểm tra kết nối. Có nút Xóa nguồn cho nguồn chưa gắn với nhiệm vụ hoặc phiên thực hiện; nguồn có lịch sử được bảo vệ.

## Chọn cách tạo link cho bất kỳ nguồn nào
- Developer API trả JSON: chọn JSON, nhập trường chứa link theo tài liệu.
- Quick Link trả link trực tiếp dạng text/plain: chọn Link dạng chữ; không cần trường JSON. Quick Link trả JSON thì chọn JSON. Quick Link chỉ chuyển hướng trình duyệt, POST hoặc HTML cần adapter được xác minh riêng; không chuyển tiếp key sang trình duyệt.
- Không có API kiểm tra lượt: để trống và chọn Admin đối soát. Có API View: cấu hình nếu muốn; tự cộng Lúa vẫn cần xác nhận nguồn đủ điều kiện.
- Không có API tạo link: dùng link nhập thủ công; không bảo đảm link riêng từng lượt.
