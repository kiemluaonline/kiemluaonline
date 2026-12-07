# Quy chuẩn phát triển Trạm Có Lúa

Áp dụng cho mọi thay đổi, kể cả chức năng mới, ở trang thành viên và Admin.

## Bốn nguyên tắc bắt buộc của chủ website
1. Tiền nào ra tiền đó: phân biệt tiền nhiệm vụ, thưởng giới thiệu, điểm danh, mua sắm, tiền rút, phí, hoàn tiền. Không tính tiền hoàn/hoàn phí là thu nhập mới. Giữ nguyên sổ ví, dấu và đơn vị của từng giao dịch; hoàn chỉ trả lại số dư. Không gộp số liệu có bản chất khác nhau.
2. Số nào ra số đó: "Lúa hôm nay" chỉ tính khoản Lúa nhiệm vụ thực sự được cộng trong ngày Việt Nam (00:00 đến trước 00:00 hôm sau), reference_type='task', amount>0; không tính thưởng khác, tiền hoàn, khoản giữ hoặc chưa duyệt. "Tổng Lúa" ở thành viên chỉ là số dư khả dụng hiện tại (tổng đại số toàn bộ sổ ví của tài khoản), không phải tổng thu nhập hoặc tổng Link đã duyệt. Các thống kê chuyên biệt khác phải có nhãn đúng phạm vi; không tự đổi ý nghĩa.
3. Chỗ nào sửa chỉ sửa chỗ đó: xác định nguyên nhân, giới hạn diff vào chức năng được yêu cầu và phụ thuộc trực tiếp cần thiết, không tự ý thiết kế lại, đổi dữ liệu, quy tắc thưởng, phí, quota, bảo mật hoặc chức năng khác. Nếu cần mở rộng phạm vi thì xin ý kiến chủ website.
4. Làm xong tự kiểm tra: kiểm thử hồi quy bằng dữ liệu giả lập, số dư/lịch sử trước và sau, từng loại giao dịch, lỗi/hủy/trùng lặp khi liên quan, chạy toàn bộ CI, xem diff trước hợp nhất. Không báo đã triển khai hoặc kiểm thử thật nếu chưa xác minh. Báo rõ phạm vi và phần chưa kiểm tra.
 
## Giao diện và phản hồi
- Giữ thương hiệu Trạm Có Lúa, biểu tượng 🌾, màu xanh vàng; giao diện gọn, dễ dùng trên iPhone và Android.
- Thông báo kết quả, lỗi, cảnh báo xuất hiện ngay tại chức năng đang thao tác, cạnh nút hoặc trường liên quan. Dùng hệ thống inlineToast/toast dùng chung với ngữ cảnh thao tác; không dùng toast nổi đầu/cuối màn hình, không có thanh đếm thời gian.
- Xanh cho thành công, đỏ cho lỗi, vàng cho cảnh báo. Có nút đóng; chuyển động nhẹ, hỗ trợ prefers-reduced-motion.
- Không gọi alert, confirm, prompt mặc định của trình duyệt. Dùng xác nhận/nhập thông tin tại chỗ (tlConfirm/tlPrompt hoặc helper dùng chung tương đương), chờ kết quả bằng await; hủy phải dừng thao tác.
- Kiểm tra điều kiện trước khi hỏi xác nhận (ví dụ số dư không đủ); máy chủ vẫn phải kiểm tra lại. Không bỏ bước xác nhận thao tác tài chính, xóa dữ liệu, khóa tài khoản.
- Giữ thông báo nhận Lúa hình tròn riêng: 🌾, dấu tích vẽ dần, viền xanh vàng, số thưởng tăng dần chỉ để hiển thị số đã được máy chủ xác nhận. Không hiện thành công khi đang chờ duyệt.
- Giữ hiệu ứng đăng nhập/đăng ký xanh vàng đã duyệt, không làm giật lag hay cản nhập liệu.

## An toàn và tương thích
- Giữ dữ liệu, tài khoản, chức năng, lịch sử và số dư hiện có. Không tự ý thay đổi quy tắc thưởng, thanh toán hoặc chống gian lận.
- Không đưa bí mật/API token vào mã nguồn hoặc log. Không dùng dữ liệu/giao dịch thật để thử nghiệm.
- Khi tải lại, giữ menu hiện tại; không tự chuyển về Tổng quan.
- Kiểm tra các luồng thành viên và Admin, cả thành công, lỗi, hủy, thao tác lặp, chuyển trang và màn hình nhỏ. Chạy kiểm tra tự động hiện có trước khi kết luận hoàn tất.
- Khi sửa hệ thống dùng chung, rà soát các module và nơi gọi riêng; không khẳng định bao phủ 100% nếu chưa kiểm tra. Phân biệt đã commit, đã triển khai và đã kiểm thử thực tế.

- Mọi nhãn trạng thái dùng mẫu 1: khung bo góc 10px, nền nhạt, biểu tượng tròn tương ứng trạng thái, chữ rõ; dùng chip chung, không viền chạy liên tục. Xanh thành công, vàng chờ, đỏ lỗi/khóa, xám trung tính. Không đổi ý nghĩa trạng thái.

- Giữ bố cục ví Lúa cũ; số nổi bật, đơn vị Lúa dạng viên thuốc nhỏ (tl-lua-unit). Thẻ thống kê ưu tiên hai cột, icon màu bên trái, số bên phải, bo góc vừa phải; biểu đồ gọn, giữ số liệu và thông tin cần thiết. Áp dụng dần cho các module thành viên và Admin, kiểm tra từng module.

## Dọn dẹp mã nguồn bắt buộc
- Khi nâng cấp, sửa quy tắc cũ tại nguồn; hợp nhất CSS trùng và xóa mã đã bị thay thế sau khi kiểm tra nơi sử dụng. Không nối thêm lớp ghi đè vô hạn.
- Kiểm tra thứ tự tải CSS, độ ưu tiên selector, breakpoint và các module liên quan. Giữ nguyên dữ liệu, chức năng, bảo mật; không xóa mã chưa xác minh là dư thừa.
- Báo rõ phạm vi đã dọn, kiểm thử và phần chưa xác minh.

- Mọi thao tác bất đồng bộ qua click/submit dùng khóa tương tác ổn định theo chức năng và hồ sơ, giữ đến khi API và cập nhật giao diện hoàn tất; giải phóng khi hủy hoặc lỗi. Các nút đối nghịch cùng hồ sơ dùng chung khóa. Không chia sẻ kết quả xác nhận dương tính cho lần bấm khác. Không thay thế kiểm tra giao dịch/idempotency phía máy chủ bằng khóa trình duyệt.

- API tạo link/kiểm tra lượt và mọi yêu cầu chứa Secret chỉ dùng HTTPS. Link rút gọn trả về HTTP có thể chuẩn hóa lên HTTPS bằng bộ xử lý dùng chung nếu đúng hostname cấu hình và đường dẫn an toàn; không tự truy cập link để thử, không hạ xuống HTTP, giữ điều kiện riêng của từng nguồn. Kiểm thử giả lập không xác nhận dịch vụ đối tác thực sự hỗ trợ HTTPS hoặc lượt có doanh thu.

- Link API mới đặt mã nhiệm vụ và phiên trong đường dẫn /verify-link/<task>/<session>, chuyển hướng nội bộ về URL xác minh cũ. Link cũ vẫn dùng được. Nếu mất mã phiên, chỉ khôi phục với đúng tài khoản/trình duyệt, một phiên đã cấp duy nhất, Alias gắn đúng phiên và API View độc lập có lượt; không bỏ Quota/CAPTCHA. Phiên khôi phục trước tiên chờ xét lại; chỉ cron tự duyệt nếu thời gian quay về trong cửa sổ cấp Link và cùng ngày gửi, đúng phiên/Alias/tài khoản/trình duyệt/IP đã giữ, nguồn bật tự động và xác nhận lượt tính tiền, baseline 0, API mới trả đúng 1 View, không cảnh báo nhanh hoặc rủi ro. Phiên quá hạn/qua ngày hoặc thiếu bằng chứng vẫn Admin đối soát.

- Cron đối soát Link tự động dùng 0 * * * *; giữ tối đa 5 hồ sơ đủ điều kiện mỗi lần và cửa sổ 72 giờ. Khoảng cách kiểm tra lại tối thiểu 90 giây để tránh chạy trùng; không thay điều kiện xét thưởng. Đồng bộ lịch và ngưỡng cảnh báo 70 phút ở Trung tâm vận hành. Cron dọn dữ liệu chỉ chạy đúng lịch 0 2 * * *.

- Cron mỗi giờ phải xét cả hồ sơ pending có View ban đầu 1 (không suy ra doanh thu chỉ từ số cũ); đọc View mới từ đúng Alias đã cấp, kiểm tra cấu hình và rủi ro trước khi duyệt nguyên tử, không cộng trùng.

- Dọn URL chỉ riêng tham số tv_st ở trang chủ / sau khi kiểm tra phiên đăng nhập và ưu tiên khôi phục xác minh đã lưu, hoặc sau khi kết thúc luồng quay về. Không dọn ở /verify-link hay khi URL còn link_return/link_session/return_attempt hoặc đang có CAPTCHA. Dùng history.replaceState giữ trạng thái và tham số khác, không reload, không đổi cookie, API, dữ liệu hay luật thưởng.

- Chuông Admin đếm hồ sơ còn cần xử lý từ số liệu toàn hệ thống (Link/App/Gmail/Lưu trữ, TikTok, yêu cầu mua sắm, ngân hàng, thẻ cào), không đếm nhóm chưa đọc, không giảm khi mở. Cảnh báo gian lận tách riêng; thiếu API hiển thị ? chứ không suy ra 0. Mở đúng bộ lọc chờ xử lý; cập nhật khi vào trang và định kỳ 60 giây, giữ chuông thành viên như cũ.

- Đua Top Link độc lập, mặc định tắt. Đếm một lượt trên mỗi task_completions Link đã duyệt có giao dịch ví task dương đúng hồ sơ; kỳ tính theo thời điểm gửi (múi giờ Việt Nam), duyệt muộn trước chốt vẫn tính. Không tính tài khoản Admin, bị khóa, email thử nghiệm đã cấu hình, khoản hoàn hay thưởng khác. Đồng lượt ưu tiên thời điểm đạt số lượt cuối sớm hơn, rồi mã tài khoản. Không công khai tổng ngân sách hoặc email; chỉ hiện thưởng từng hạng. Cấu hình thưởng VNĐ, chốt tỷ giá khi công bố. Admin được chỉnh cấu hình trước giờ bắt đầu; khi đang diễn ra chỉ được kéo dài thời gian hoặc tăng giải, không thay ngày bắt đầu, tỷ giá, loại trừ hay giảm giải; sau kết thúc phải chốt kỳ cũ trước khi tạo kỳ mới. Hiện tên hiển thị thành viên, không công khai email hay mã tài khoản. Tắt chỉ ẩn bảng, không hủy cam kết. Tạm dừng loại trừ hồ sơ gửi trong khoảng tạm dừng, giữ ngày kết thúc và hồ sơ gửi trước đó; không tác động Lúa nhiệm vụ. Admin có thể xóa kỳ công bố nhầm chưa trao thưởng sau xác nhận chưa cam kết với thành viên; lưu cấu hình hủy riêng, không xóa hồ sơ, ví hoặc kỳ đã trao thưởng. Admin chốt sau hết kỳ và hết hồ sơ chờ duyệt đủ điều kiện, xác nhận danh sách, trao nguyên tử đúng một lần bằng reference_type='link_race'; tính vào phát hành và số dư, không tính Lúa hôm nay hay lượt Link. Không tự chạy cron trao thưởng, không động tới số dư thật để kiểm thử.

- Đua Top nằm ở menu thành viên riêng, xổ mục con giống Nhiệm vụ; chọn Link mở thẳng bảng xếp hạng và giải từng hạng, không có trang danh sách trung gian. Không tải bảng xếp hạng trong Nhiệm vụ. Bảng Link tự cập nhật mỗi 60 giây khi đang mở và khi trở lại tab; không yêu cầu nền khi tab ẩn, không tải lại trang, chỉ vẽ lại khi dữ liệu thay đổi, dừng khi chuyển menu hoặc tài khoản. Tắt Link ẩn dòng Link; App/Mua Sắm hiện Chưa mở và có công tắc chỉ điều khiển hiển thị, chưa tính lượt/trao thưởng. Danh sách không được làm thay đổi kỳ Link, số dư hoặc cơ chế duyệt.

- Đồng bộ PubCrypto vào giao diện Link, lịch sử, Tổng quan và duyệt hồ sơ Link. Lúa hôm nay và thống kê thu nhập được tính thêm giao dịch pubcrypto_task dương thực sự đã cộng, không tính khoản chờ, hoàn hoặc thưởng khác; tổng Lúa vượt Link chỉ tính hồ sơ Link đã duyệt có giao dịch ví dương. Giữ reference_type riêng, không sao chép giao dịch. Hồ sơ PubCrypto tự xử lý Postback qua địa chỉ bí mật v2 mới và chữ ký hợp lệ; địa chỉ v1 vẫn ghi nhận để Admin đối soát tay, không tự cộng theo báo cáo cũ. Không áp dụng API View/cron nguồn trực tiếp hoặc xóa bằng chứng trực tiếp cho hồ sơ này. Không thay khóa hiện có; không chia sẻ địa chỉ mới. Giữ luật Đua Top đã công bố.
