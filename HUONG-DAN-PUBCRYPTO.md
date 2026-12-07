# PubCrypto — giai đoạn kiểm tra kết nối
- Ba biến Cloudflare: PUBCRYPTO_API_KEY, PUBCRYPTO_SITE_KEY, PUBCRYPTO_FORWARD_SECRET. Không lưu giá trị vào GitHub.
- Admin > Cài đặt hệ thống > PubCrypto > Kiểm tra kết nối. Chỉ GET catalog từ đối tác, dùng mã kiểm thử riêng; không mở link được trả về, không cộng thưởng, không sửa D1.
- Tài liệu: https://pub.cryptolinkforearn.com/documentations/
- Đối chiếu tỷ giá Lúa/VNĐ với tỷ giá Lúa/USD và các trường reward_usd, member_reward, publisher_reward_usd thực tế. Ví dụ trong tài liệu chưa thống nhất với diễn giải doanh thu publisher; không dùng để quyết toán.
- Trước khi mở nhiệm vụ: đổi Forward Secret từng bị lộ, xác minh cách xác thực trạng thái callback (công thức chữ ký tài liệu không bao gồm status), xác minh quy tắc pending/approved/chargeback và đối soát trùng nguồn. Chưa xử lý postback hay kích hoạt nhiệm vụ thật.

## Giai đoạn 2 — danh sách nháp
- Admin đọc danh sách gọn, chọn ID nhiệm vụ thật, lưu danh sách nháp vào riêng key pubcrypto_draft_selection. Lưu không bật nhiệm vụ, không phát link, không sửa ví. Mặc định không chọn gì. Đối chiếu nguồn trùng thủ công; không lọc theo tên hoặc mức thưởng 0 khi lưu nháp; chỉ yêu cầu ID, tên và dữ liệu thưởng hợp lệ. Khi lưu kiểm tra lại catalog hiện hành. Chưa mở trang thành viên hoặc callback.

## Giai đoạn 3 — kiểm thử và mở Link
- Admin sao chép URL Postback riêng mới vào PubCrypto; mã riêng dẫn xuất từ API Key máy chủ, không dựa riêng vào Forward Secret cũ. Không chia sẻ URL. Test 0 Lúa chỉ dành cho Admin; nhận callback hợp lệ mới cho bật. Nếu không có Test 0 Lúa hoặc không nhận callback, vẫn tắt. Chỉ bật khi đã đối chiếu tỷ giá và điều kiện nhiệm vụ.
- Link theo mã thành viên ổn định riêng, token dùng một lần lấy khi bấm, kiểm tra quota/cooldown của đối tác. Chỉ cộng Lúa nguyên theo callback có cả URL bí mật và chữ ký MD5, số tiền khớp mức đã cấp; các chuyển trạng thái và sổ ví ghi nguyên tử. Không chạy click tự động. Lịch sử PubCrypto riêng, chưa gộp Đua Top/thu nhập Link cũ. Tắt công tắc không chặn callback cho các lượt đã mở. Offerwall chưa triển khai.

## Giai đoạn 4 — mở thử nghiệm duyệt tay
- Admin lưu danh sách rồi bật công tắc sau xác nhận. Không bắt buộc Postback Test 0 Lúa trước khi mở. Thành viên làm nhiệm vụ thật với thông báo chờ đối soát. Chữ ký Postback không bao gồm status; URL đã xuất hiện trong ảnh trước đây, vì vậy không dùng callback để tự cộng hoặc thu hồi Lúa. Chỉ ghi trạng thái đối tác báo. Admin dùng Đối soát giao dịch PubCrypto, kiểm tra trực tiếp mã giao dịch, Sub ID, số thưởng và trạng thái trên dashboard đối tác rồi xác nhận xử lý nguyên tử. Giữ riêng lịch sử, không đổi nguồn cũ, không bật thưởng tự động. Không mở Offerwall. Trước tự động hóa cần khóa bí mật an toàn và xác thực trạng thái độc lập.

## Giao diện Link chung
- Bỏ mục PubCrypto riêng bên thành viên; menu Link dùng chung thẻ nhiệm vụ xanh vàng, sắp xếp thưởng chung. Quota theo đúng dữ liệu total_max/used_in_cycle/remaining_in_cycle; nếu thiếu tổng, chỉ hiện lượt còn, không tự tạo thanh tiến độ. Lịch sử đối tác bên dưới danh sách Link; giữ luồng cấp link, đối soát, ví, cấu hình Admin và thống kê cũ độc lập. Không thay đổi trạng thái giao dịch.

## Lịch sử thành viên chung
- /api/history gộp dữ liệu nhiệm vụ Link từ PubCrypto vào lịch sử nhiệm vụ hiện có theo thời gian, đúng tài khoản, tối đa 80 mục chung. Chỉ trạng thái đã đối soát quyết định đã duyệt/từ chối, không dựa riêng vào trạng thái đối tác báo. Lịch sử ví hiển thị giao dịch có thật cùng mẫu cũ, không tạo khoản mới. Bỏ khung lịch sử riêng dưới danh sách Link. Giữ dữ liệu đối soát Admin, cơ chế duyệt, thống kê và Đua Top hiện tại; không cần migration.

## Đồng bộ quy trình Link
- Dùng chung popup quy tắc, Hủy/Bắt đầu, kiểm tra và lỗi; PubCrypto cấp link thật riêng, không tạo phiên Link trực tiếp giả, không bỏ bước xác nhận của nhà cung cấp. Nếu giá đổi từ lúc hiển thị, yêu cầu tải lại trước khi cấp link. Tổng quan, Lúa hôm nay, tổng Lúa vượt Link, lượt đã gửi và hồ sơ Admin Link gộp dữ liệu đối tác bằng truy vấn đọc, ví không đổi loại giao dịch. Duyệt đối tác vẫn phải kiểm tra dashboard; không xóa hồ sơ đối tác khi dọn bằng chứng trực tiếp. Đua Top đang chạy giữ luật cũ; chưa sửa cơ chế kỳ mới hoặc quota chéo nguồn.

## Ưu tiên nguồn trực tiếp
- Danh sách Link hiển thị nguồn trực tiếp trước, nguồn trung gian PubCrypto sau; mỗi nhóm sắp xếp thưởng giảm dần. Chỉ thẻ đối tác có nhãn OFFERWALL màu vàng nhỏ, bỏ mô tả cố định trên thẻ đối tác, giữ cảnh báo đối soát trong popup xác nhận và mọi dữ liệu/luồng xử lý. Không thay mức thưởng hay quota.

## Trạng thái hết lượt OFFERWALL
- Khi API báo còn 0 lượt: dùng chung thanh đỏ, nút Không khả dụng và cảnh báo hết lượt như nguồn trực tiếp; chỉ hiển thị tổng nếu có dữ liệu nhất quán. Không gán giờ reset 00:00 cho đối tác. Cooldown hiển thị thời gian đối tác báo và khóa nút, không giả thanh tiến độ đã đầy. Thiếu dữ liệu lượt thì không suy diễn đã hết. Kiểm tra lại ở server khi bấm Bắt đầu, không cấp link khi hết lượt/cooldown. Không sửa giới hạn, ví, dữ liệu hoặc cơ chế duyệt.

- Thông báo hết lượt bên thành viên dùng câu ngắn thống nhất: “Đã hết lượt. Vui lòng quay lại sau.” Không nhắc đối tác, không hiển thị giờ reset chưa được xác nhận. Không thay đổi giới hạn hoặc trạng thái khóa.

- Dùng chung chính xác phần trạng thái hết lượt cho mọi thẻ Link: “Đã sử dụng X/Y lượt”, “Đã hết lượt.”, thanh đỏ và “Không khả dụng”. Giờ reset 00:00 của Link trực tiếp vẫn nằm tại bảng thông tin Link; không hứa giờ reset cho PubCrypto. Không đổi điều kiện cấp link hoặc quota. Kiểm thử so sánh HTML toàn bộ phần trạng thái giữa hai nguồn.

## Tự động đồng bộ trạng thái Postback (thay thế chế độ duyệt tay với URL mới)
- Giữ ba khóa Cloudflare. Admin > Cài đặt > PubCrypto > Sao chép Postback tự động; dán thay URL cũ trong cấu hình PubCrypto và lưu. Không công khai URL mới. Địa chỉ v2 dẫn xuất độc lập từ API Key máy chủ, tránh dùng lại địa chỉ đã xuất hiện trong ảnh. Chữ ký MD5 không bao gồm status; URL v2 là bí mật xác thực bổ sung, vẫn có rủi ro nếu bị lộ. Tài liệu công khai chưa có API đối soát từng giao dịch độc lập.
- Callback v2 hợp lệ: 0 ghi chờ; 1 cộng đúng một lần; 2 từ chối nếu chờ hoặc thu hồi đúng khoản đã cộng nếu đã duyệt. Ghi nguyên tử trạng thái và ví, không cộng/thu hồi lặp, không lùi trạng thái, Test 0 Lúa không đổi ví. URL v1 vẫn ghi nhận thủ công, không được sửa báo cáo đã xác thực v2. Không tự duyệt hàng loạt báo cáo cũ; nếu có callback mới hợp lệ thì xử lý theo trạng thái đó, nếu không Admin đối soát như cũ. Tắt mở nhiệm vụ không bỏ kết quả lượt đã cấp. Không thay Đua Top, nguồn trực tiếp, quota, mức thưởng hay dữ liệu cũ.

## Popup chờ duyệt thành viên
- Dùng chung renderTaskResultModal hiện có. Khi lịch sử máy chủ có hồ sơ PubCrypto pending, hiện màu vàng, phần thưởng dự kiến, Chờ duyệt; không báo đã cộng Lúa. Dùng dấu đã xem riêng cho trạng thái pending theo tài khoản/trình duyệt, nên khi chuyển approved vẫn hiện popup nhận Lúa. Hồ sơ chờ cũ chưa từng hiện có thể được thông báo một lần. Dùng lại lần đọc lịch sử và các sự kiện mở/quay về/đóng popup hiện có; không thêm timer, API, migration hoặc đổi ví/quota/duyệt. Dữ liệu thật chưa dùng để kiểm thử.

## Cooldown trên thẻ Link
- Khi API trả cooldown dương, đếm ngược tại trình duyệt bằng deadline; không gửi yêu cầu mỗi giây. Khi về 0, đọc danh sách PubCrypto một lần cho tất cả thẻ đang hiển thị; chỉ mở nút theo trạng thái mới của API. Nếu còn cooldown thì đếm tiếp, tối thiểu 10 giây giữa các lần đọc tự động; không chạy khi tab ẩn, dừng khi chuyển menu hoặc không còn cooldown. Lỗi API giữ khóa và yêu cầu tải lại, không retry liên tục. Không thay quota, reset, ví, lịch sử, Postback hoặc nguồn trực tiếp.

- Khắc phục race khi quay về trước lúc Postback đến: dùng lại dữ liệu /api/history mà chuông đã đọc (không gọi API thêm cho bước này), ưu tiên hồ sơ PubCrypto pending chưa xem. Sau khi thực sự cấp link và quay về menu Link, tối đa hai lần đọc bổ sung sau 1,8 và 6,5 giây, chỉ nếu tab hiện, đúng tài khoản/menu và không có popup khác. Không poll liên tục. Không suy ra hoàn thành từ việc quay về, không đổi giao dịch hoặc ví. Popup cũ đóng bằng nút, Escape hay bấm ngoài đều kiểm tra tiếp.

## Luồng kết quả riêng khi quay về OFFERWALL
- Sau khi máy chủ cấp link, lưu gợi ý tên/thưởng/thời điểm cấp theo tài khoản ở trình duyệt; không phải bằng chứng hoàn thành. Khi giao diện thành viên tải xong, hiện dòng đang kiểm tra và đọc lịch sử tối đa 4 lần trong khoảng 9 giây. Chỉ nhận kết quả mới, đúng tên và mức thưởng, duy nhất; không gán nếu trùng nhiều hồ sơ. API không có mã phiên riêng trong Postback nên không đảm bảo gắn tuyệt đối từng lượt. Pending/approved dùng popup hiện có, rejected báo lỗi; chưa có kết quả thì nói chưa xác nhận, không tạo hồ sơ giả. Dữ liệu lịch sử/chuông hiện có tiếp tục xử lý kết quả đến muộn. Không sửa ví, Postback, quota, khóa hoặc cấu hình đối tác.
