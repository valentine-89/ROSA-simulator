# Cho tôm ăn · AI Vision

Bản mô phỏng bốn ao trên hai IO Pro, chạy trong ROSA Simulator. Toàn bộ động cơ, tời, ảnh nhá và phản hồi Vision đều là dữ liệu thử. Không cần khóa camera, không gửi lệnh tới bộ IO vật lý và không tính phí AI. Tệp `shrimp-feeding-vision.iodata` đi kèm để thử riêng các hàm V-logic. Mô phỏng thời gian trên trình duyệt dùng `simulation.js`, không thực thi firmware.

Mỗi ao có một thẻ. Bấm nút bảng màu ở góc dưới bên phải để chọn một trong bảy giao diện dùng chung với mẫu điều khiển quạt oxy. Lựa chọn được lưu trong trình duyệt.

## Mở và thử

1. Khởi động ROSA Simulator. Chọn **Cho tôm ăn · AI Vision**, chọn **Tiếng Việt** rồi mở **Preview**. Nếu chưa có dữ liệu, nhấn **Nạp bốn ao** để ghép các bảng mẫu vào dữ liệu Simulator. Trên máy đang chạy ở cổng 4177 có thể [mở trực tiếp](http://127.0.0.1:4177/sample_dashboards/shrimp-feeding-vision/dashboard_vi.html).
2. Nhấn **Chạy** và chọn 1×, 10× hoặc 60×. Đồng hồ dừng khi mở bảng sửa. Dùng **Kịch bản → +5 phút** để qua một chu kỳ mặc định hoặc vào **Kịch bản** để đến đúng lúc kéo nhá, rải, tua theo giây hay ngắt kết nối từng IO.
3. **Ao 01 · IO Pro A** đang ở 17 s. Vào **Kịch bản → Đến lúc kéo nhá**. Đồng hồ tới 06:39:40. Thêm 5 s ba lần. Khi AI báo dư mức 2, máy tự nhận mức 16 s cho lượt kế. Bấm vào ô kết quả có hình bút chì, sửa cám dư thành 1 và nhập lý do. Ghi đè trước khi chốt sẽ hủy đề xuất đang chờ nếu IO xác nhận được. Kiểm tra lại sau 06:40.
4. **Ao 02 · IO Pro A** có một lần mất kết quả. Bấm vào ô kết quả trên thẻ ao, điền cám dư, chiều dài theo thước 10 cm và mức bệnh, ghi lý do. Trường để theo AI sẽ dùng số liệu gốc khi có. Muốn chỉnh máy, vào **Chỉnh cho ăn**.
5. **Ao 03 · IO Pro B** có ảnh bị che thước. Cỡ tôm chưa rõ hiển thị dấu gạch. Trong **Chỉnh cho ăn**, dùng nút − và + để đổi số giây. Kéo hai thanh **Đẩy cám** và **Đĩa rải**. Mở **Lịch rải và đọc nhá** nếu cần sửa giờ, chu kỳ hoặc số lượt giữa hai lần đọc. Xem trước, xác nhận và kiểm tra mức đã áp ở lượt kế tiếp.
6. **Ao 04 · IO Pro B** đang ở 0 s. Đặt 17 s rồi qua mốc kế. Kiểm tra N = 1, kết quả sau 60 s và thời lượng của hai lượt liên tiếp. Nút tạm dừng ngắt cả hai động cơ mô phỏng ngay.
7. Bấm **Lịch sử đọc nhá** trên thẻ ao để xem tối đa 13 lần gần nhất, mới nhất ở trên. Bấm ảnh để phóng to, bấm thời gian để xem kết quả gốc và các chỉnh sửa. Chỉ lần mới nhất cho phép sửa tay. Mức rải là số giây mỗi lượt tại thời điểm chụp. Dấu gạch biểu thị chưa có số liệu.
8. Bấm tên ao để xem nhật ký theo ao. Vào **Kịch bản** ở đầu trang để đổi phản hồi của từng ao cho lần đọc kế tiếp. **Kịch bản → Đặt lại mô phỏng** đặt lại dữ liệu thử của cả bốn ao khi xác nhận.

## Phạm vi

- Đồng hồ là thời gian ảo. Khi đóng trang hoặc mở lại, nhấn **Chạy** để tiếp tục. Không mô phỏng bù thời gian đã đóng trình duyệt.
- Phiên thử chứa cấu hình, lịch sử quan sát và nhật ký gần nhất trong SQLite qua `shrimp-sim-read` và `shrimp-sim-save`. Chặn ghi trên phiên bản cũ. Trong Simulator, telemetry ảo của `IOPROA` và `IOPROB` tách riêng. Các lệnh điều khiển thử được ghi vào Command log với tiền tố `SIM_P`. Mất liên lạc giả lập với IO không cản lịch địa phương. Giao diện vẫn nhìn thấy trạng thái mô phỏng nội bộ để đối chiếu.
- Tất cả ao dùng AI và cho phép chỉnh tay. Người dùng có thể đổi thời lượng trong giới hạn cài sẵn. Giao diện không thay đổi sàn, trần, bước tự động hay thời gian chờ tôm ăn. Mức cám dư 0 cho phép tăng một bước khi có bằng chứng đã cấp, 1 giữ nguyên, 2–3 giảm một bước. Mức bệnh dương hoặc thiếu dữ liệu giữ nguyên mức cho ăn và báo cần xem lại. Điểm bệnh chỉ là cảnh báo hình ảnh. Mức 0 khác dữ liệu thiếu. Người thao tác trong nhật ký là tên cấu hình để thử, chưa phải xác thực hay phân quyền vận hành thực.
- Chỉ dùng trên dữ liệu mô phỏng, chưa tích hợp camera thật hoặc đầu ra điện. Để nạp chương trình cho ăn cùng quạt cần kiểm tài nguyên tại tủ trước khi dùng chế độ ghép.
- Từ thư mục mẫu chạy `node --test simulation.test.cjs`. Lệnh `node build-sample.cjs` dùng Node 24 để tạo lại tệp mẫu SQLite trong thư mục nguồn.
