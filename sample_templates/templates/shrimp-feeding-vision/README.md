# Cho tôm ăn · AI Vision

Bốn ao dùng chung **một IO Pro**. IO tự chạy lịch ban ngày, nâng hạ nhá và điều khiển hai động cơ từng ao. ROSA lưu ảnh, kết quả và lịch sử sửa. Mỗi bản sao trả về chỉ chứa cám dư, chiều dài tôm tính bằng mm và mức dấu hiệu bệnh.

## Thử trong ROSA Simulator

Tại thư mục gốc mã nguồn ROSA Simulator, dùng Node 24 có các phụ thuộc native của Simulator và chạy

```sh
node --no-node-snapshot sample_templates/templates/shrimp-feeding-vision/preview.cjs
```

Mở http://127.0.0.1:4177/ → **Cho tôm ăn · AI Vision** → nút xem hình mắt. Lệnh tạo phiên thử riêng khi chưa có dữ liệu, dùng IO123abcd@simulate và SIM_SYNC. Có thể truyền một cổng trống khác sau preview.cjs để tạo phiên thử riêng. Ctrl+C dừng máy chủ và bộ phát cùng lúc. Khi khởi động lại, lịch mô phỏng bắt đầu lại buổi sáng, lịch sử SQLite được giữ.

| Ao | U267 đẩy / đĩa | U567 STEP1 | Camera | Nhận số đo | Kịch bản mặc định khi chạy preview |
|---|---|---|---|---|---|
| 01 | O121.1 / .2 | I131 / O131 | CAM01 | N72 | Sau 4 lượt, dư cám, kết quả sau 5 giây |
| 02 | O122.1 / .2 | I132 / O132 | CAM02 | N73 | Sau 4 lượt, mất kết quả |
| 03 | O123.1 / .2 | I133 / O133 | CAM03 | N74 | Sau 8 lượt, không đo được cỡ tôm |
| 04 | O124.1 / .2 | I134 / O134 | CAM04 | N75 | Mỗi lượt, hết cám, kết quả sau 60 giây |

Đồng hồ thiết bị chạy nhanh khoảng 8 lần. Dữ liệu bắt đầu lúc 06:21. Khi hết giờ ban ngày, lịch nghỉ tới sáng. Ảnh là hình minh họa, lịch sử và lệnh đi qua chính ROSA Simulator. Trình mô phỏng dùng JavaScript thay IO và ngoại vi. Bộ thực thi V-logic được kiểm riêng bằng test-io.py.

- **Chỉnh cho ăn** đổi số giây, hai thanh trượt cường độ, giờ rải, chu kỳ, số lượt giữa hai lần đọc và vị trí hạ. Mức tối thiểu, tối đa, bước thay đổi và hành trình tối đa do IO cung cấp.
- **Lịch sử đọc nhá** mở bảng từng ao. Bấm ảnh để phóng to. Bút chì ghi đè kết quả mới nhất, giữ bản gốc và lý do. Ghi đè không tự đảo một điều chỉnh IO đã thực hiện. Dùng **Chỉnh cho ăn** khi muốn đổi liều hiện tại.
- **Tạm dừng** dừng hai động cơ của ao. Đặt 0 giây ngừng rải cho tới khi đặt lại thời lượng dương.

## Nạp mẫu vào ứng dụng

1. Dùng mẫu trong thư viện, chọn đúng IO và SyncID. Cài trang và database mẫu vào ứng dụng thử riêng. ZIP xuất từ Simulator cũng dùng được với **Import template ZIP**, trình nhập này chỉ nạp dashboard và giao diện thiết lập. Khi nhập ZIP, cần cài riêng sample.sqlite hoặc chạy install.sql sau khi thay `<<syncid>>` bằng SyncID đích. SQL dùng INSERT OR IGNORE, không nâng cấp các định nghĩa trùng tên. Kiểm tra xung đột trước khi gộp dữ liệu.
2. Trong **Thiết lập** đặt tên trại, người ghi đè và tên ao. CAM01–CAM04 là các mã cố định của mẫu. Bật/tắt thẻ chỉ đổi hiển thị. Đặt khóa camera thật tương ứng trong system_ai_cameras, tăng revision khi đổi cấu hình. Khóa để trống trong mẫu. Vision cần cung cấp đúng ba mã ở phần dưới, ảnh đã lưu và thời điểm chụp. Chưa xác nhận mô hình đo tôm theo thước 10 cm trên camera thực tế.
3. Cấu hình và phát hành năm backend cùng IO và SyncID. Chỉ cho phép gọi ngoài nha-01…nha-04, dùng HTTPS, Basic và khóa riêng. gui-nha chỉ nhận công việc nội bộ của dịch vụ ai-count. Dùng khóa riêng từng đường /bw/ trong tủ. Không ghi khóa thật vào gói mẫu.
4. Gói shrimp-feeding-vision.iodata có 36 chương trình nhóm 60. Chỉ dùng chế độ gộp sau khi rà vùng tài nguyên của tủ. Dùng riêng #803 cho telemetry và cấu hình tại tủ #804…807 theo mẫu `https://io:<BACKEND_KEY>@rosa.technology/bw/<IOID>/nha-01` đến nha-04. Chưa cấu hình #804…807 thì IO không gọi chụp. Không nạp lên thiết bị vận hành khi chưa kiểm chứng chiều quay, ngõ dừng, hành trình, bảo vệ và phản hồi.
5. Cấu hình mẫu cho ao 1 trên bàn thử đã hiệu chuẩn, chỉ cho phép khởi động sau khi kiểm tra cơ khí. Ao 2, 3, 4 cộng lần lượt 20, 40, 60 vào địa chỉ hai ô. Dùng đúng xung đã đo cho từng ao.

```text
#1101 = 1,17,60,70,300,4,21600,64800,2000,OFF
#1102 = 0,22,1,180,6000
N63,1,"ARM","CHECKED"
```

Dòng 1 gồm phiên bản, giây rải, mức đẩy, mức đĩa, chu kỳ giây, N, giây mở và đóng từ đầu ngày, xung hạ tuyệt đối và cờ dừng. Dòng 2 gồm tối thiểu, tối đa, bước giây, thời gian tôm ăn tối thiểu và trần số xung. Mức chạy U267 mẫu từ 45 đến 100. Giá trị 0 được dùng khi tắt động cơ. Sau khi khởi động lại phải kiểm tra và ARM lại từng ao. Trạng thái bước phải STOPPED, vị trí hiện tại và đích bằng vị trí hạ. Vùng RAM dùng #201…280. N60, N64–65, N68–71 là các hàm kiểm thử riêng. N63 và N72–99 xử lý vận hành.

## Luồng hoạt động

- N80–83 giữ đồng hồ riêng từng ao. N88–91 chạy đĩa, đợi ổn định và lấy đà 2 giây, đẩy cám trong thời lượng đã chốt, tắt đẩy rồi chạy vét 3 giây. Chỉ cộng lượt khi hoàn tất. Phản hồi U267 xác nhận vị trí núm, chưa đo lượng cám thực.
- Đủ N lượt và đủ thời gian ăn, N84–87 phát GOHOME trước lượt kế 20 giây. Xác nhận STOPPED và 0/0, đợi yên 1 giây. N96–99 gửi D23 song song. Giữ 3 giây rồi hạ về vị trí tuyệt đối đã chốt. Kẹt cơ cấu khóa riêng ao lỗi. Mất camera hoặc AI không khóa lịch.
- ROSA dùng rosa.page.command với đích ai-count. Macro shrimp-ai-result ghi lịch sử và hàng đợi trong một giao dịch. Sau khi ghi thành công, gui-nha lấy quyền gửi một lần bằng shrimp-claim rồi gọi rosa.iot.command. Trên Simulator, callback chạy đồng bộ, nên backend nha-0x thực hiện bước gửi sau callback giả. Không có dịch vụ ngoài mô phỏng được gọi.
- ROSA kiểm tra đúng camera, phiên bản, thời điểm ảnh trong 3 giây giữ nhá và ba mã nguyên leftover_level 0–3, shrimp_length_mm 1–999, disease_level 0–3. Dữ liệu thiếu, cũ, đã sửa hoặc sai phạm vi không được tự áp dụng. IO chỉ nhận một lần trong 90 giây kể từ lúc sẵn sàng, với phiên bản cấu hình chưa đổi. Vì không gửi mã yêu cầu xuống IO, cần tránh phát lại lệnh cũ ở cửa sổ mới.
- Dư 0 tăng một bước sau lượt rải thành công, 1 giữ, 2–3 giảm một bước. Dấu hiệu bệnh khác 0 giữ liều để kiểm tra. Giới hạn thời lượng theo hai mức đã cài. Lượt đang chạy giữ số giây đã chốt. Dashboard xác nhận thay đổi qua telemetry N92–95.

## Kiểm thử mã nguồn

Trong thư mục mẫu chạy `node --test *.test.cjs`. Dùng `node build-sample.cjs` và `node build-io.cjs` để tái tạo dữ liệu mẫu sau khi sửa nguồn. Trong WSL với mã IO-luckfox và vsys-server-iot-control dưới HOME, chạy `SHRIMP_TEST=all python3 test-io.py` để thử cùng bộ thực thi IO Pro và bus giả. Các bài thử này không điều khiển phần cứng.
