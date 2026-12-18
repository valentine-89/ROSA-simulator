# Cho tôm ăn · AI Vision

Bốn ao dùng chung **một IO Pro**. IO tự chạy lịch ban ngày, nâng hạ nhá và điều khiển hai động cơ từng ao. ROSA lưu ảnh, kết quả và lịch sử sửa. ROSA gửi số ao cùng ba giá trị gồm cám dư, chiều dài tôm tính bằng mm và mức dấu hiệu bệnh.

## Thử trong ROSA Simulator

Tại thư mục gốc mã nguồn ROSA Simulator, dùng Node 24 có các phụ thuộc native của Simulator và chạy

```sh
node --no-node-snapshot sample_templates/templates/shrimp-feeding-vision/preview.cjs 4178
```

Mở http://127.0.0.1:4178/ → **Cho tôm ăn · AI Vision** → nút xem hình mắt. Lệnh tạo phiên thử riêng khi chưa có dữ liệu, dùng IO123abcd@simulate và SIM_SYNC. Có thể truyền một cổng trống khác sau preview.cjs để tạo phiên thử riêng. Ctrl+C dừng máy chủ và bộ phát cùng lúc. Khi khởi động lại, lịch mô phỏng bắt đầu lại buổi sáng, lịch sử SQLite được giữ.

| Ao | U267 đẩy / đĩa | U567 STEP1 | Camera | Nhận số đo | Kịch bản mặc định khi chạy preview |
|---|---|---|---|---|---|
| 01 | O121.1 / .2 | I131 / O131 | CAM01 | `N72,1,…` | Sau 4 lượt, dư cám, kết quả sau 5 giây |
| 02 | O122.1 / .2 | I132 / O132 | CAM02 | `N72,2,…` | Sau 4 lượt, mất kết quả |
| 03 | O123.1 / .2 | I133 / O133 | CAM03 | `N72,3,…` | Sau 8 lượt, không đo được cỡ tôm |
| 04 | O124.1 / .2 | I134 / O134 | CAM04 | `N72,4,…` | Mỗi lượt, hết cám, kết quả sau 60 giây |

Đồng hồ thiết bị chạy nhanh khoảng 8 lần. Dữ liệu bắt đầu lúc 06:21. Khi hết giờ ban ngày, lịch nghỉ tới sáng. Ảnh là hình minh họa, lịch sử và lệnh đi qua chính ROSA Simulator. Trình mô phỏng dùng JavaScript thay IO và ngoại vi. Bộ thực thi V-logic được kiểm riêng bằng test-io.py.

- **Chỉnh cho ăn** đổi số giây, hai thanh trượt cường độ, giờ rải, chu kỳ, số lượt giữa hai lần đọc và **Độ sâu thả nhá**. Ô độ sâu hiện ngay dưới hai thanh trượt. Mức tối thiểu, tối đa, bước thay đổi và hành trình tối đa do IO cung cấp.
- **Lịch sử đọc nhá** mở bảng từng ao. Bấm ảnh để phóng to. Bút chì ghi đè kết quả mới nhất, giữ bản gốc và lý do. Ghi đè không tự đảo một điều chỉnh IO đã thực hiện. Dùng **Chỉnh cho ăn** khi muốn đổi liều hiện tại.
- **Tạm dừng** gửi lệnh về 0 cho hai núm U267 và ngăn lượt tiếp theo. Vẫn có thể bấm khi đang chờ xác nhận chỉnh cấu hình. Đặt 0 giây ngừng rải cho tới khi đặt lại thời lượng dương.
- Nếu sau 12 giây chưa nhận xác nhận, dashboard thông báo, đọc lại telemetry và bỏ khóa chờ của lệnh đó. Chỉ chỉnh được khi ao còn đủ dữ liệu hợp lệ. Dashboard giữ giá trị IO đã báo và không tự gửi lại lệnh.

## Độ sâu và đèn flash

- **Chỉnh cho ăn → Độ sâu thả nhá** chỉ có một ô nhập số nguyên. Nhân viên cân chỉnh theo từng ao. Nhập `2456` rồi xác nhận thì ROSA gửi nguyên giá trị `2456` ở cuối lệnh N63. IO dùng giá trị này làm vị trí hạ ở lần vận hành kế tiếp.
- Phía SightCount Vision cần bản có xử lý flash khi nhận yêu cầu đọc nhá qua API compact. ROSA gửi flash=false theo hợp đồng lệnh trang. Vision đối chiếu callback ROSA được phép, nguồn backend, run_id và tên nha-01…nha-04 rồi gửi flash=true tới camera WebSocket. Nếu camera thiếu khả năng flash hoặc khung ảnh không về trong 5 giây kể từ khi Vision nhận xử lý, bỏ kết quả. Phân tích AI có hạn riêng. Trường flash_requested=true trên kết quả xác nhận lệnh bật đèn đã gửi, không xác nhận đèn thực sự sáng. Cờ này chỉ dùng ở ROSA và Vision.
- Ví dụ IO kéo nhá 06:19:20, báo sẵn sàng 06:19:30, camera chụp có flash 06:19:34, hạ 06:19:50 và rải 06:20:00. IO dùng thời gian giữ cố định, không có đường xác nhận chụp xong riêng. Nếu ảnh muộn, không chỉnh liều.

## Nạp mẫu vào ứng dụng

Dùng ứng dụng thử mới với database và chương trình IO cùng phiên bản. Gộp vào ứng dụng đã nạp mẫu cũ sẽ giữ lại các định nghĩa trùng tên.

1. Dùng mẫu trong thư viện, chọn đúng IO và SyncID. Cài trang và database mẫu vào ứng dụng thử riêng. ZIP xuất từ Simulator cũng dùng được với **Import template ZIP**, trình nhập này chỉ nạp dashboard và giao diện thiết lập. Khi nhập ZIP, cần cài riêng sample.sqlite hoặc chạy install.sql sau khi thay `<<syncid>>` bằng SyncID đích. SQL dùng INSERT OR IGNORE, không nâng cấp các định nghĩa trùng tên. Kiểm tra xung đột trước khi gộp dữ liệu.
2. Trong **Thiết lập** đặt tên trại, người ghi đè và tên ao. CAM01–CAM04 là các mã cố định của mẫu. Dùng **Hiện ao** để chọn thẻ hiển thị và **Bật camera** để cho phép chụp từng ao, độc lập với lịch rải. Chỉ nhập **Khóa API camera** khi thêm hoặc đổi khóa. Để trống để giữ khóa hiện có. Khi nạp mới, chọn **Database mẫu → Gộp** nếu ứng dụng đã có dữ liệu. ROSA lưu thay đổi camera sau khi nạp database. Khi chỉnh trang, dùng **Thiết lập** để đổi khóa hoặc bật tắt camera. Nếu thiếu dữ liệu camera, chọn **Gộp database mẫu** trong Thiết lập và kiểm tra IOID trước khi đồng ý. Mẫu xuất ra không có khóa. Trạng thái **Đã cài** chỉ xác nhận lưu khóa. Vision cần cung cấp đúng ba mã ở phần dưới, ảnh đã lưu và thời điểm chụp. Chưa xác nhận mô hình đo tôm theo thước 10 cm trên camera thực tế.
3. Cấu hình và phát hành năm backend cùng IO và SyncID. Chỉ cho phép gọi ngoài nha-01…nha-04, dùng HTTPS, Basic và khóa riêng. gui-nha chỉ nhận công việc nội bộ của dịch vụ ai-count. Dùng khóa riêng từng đường /bw/ trong tủ. Không ghi khóa thật vào gói mẫu.
4. Tạm dừng các ao, kiểm tra thiết bị và đối chiếu vùng địa chỉ trước khi chọn **Thiết bị mẫu → Gộp**. Gói `shrimp-feeding-vision.iodata` gồm 7 nhóm, 20 chương trình và 25 biến toàn cục. Chỉ #803 có giá trị do ROSA ghi khi nạp. Đặt riêng #804…807 tại IO theo mẫu `https://io:<BACKEND_KEY>@rosa.technology/bw/<IOID>/nha-01` đến nha-04. Ô trống sẽ bỏ qua yêu cầu camera.
5. Khi vừa nạp và chưa có dữ liệu, bấm **Khởi tạo IO** hoặc chạy `N61` một lần trong IOeasy. Khi cấp nguồn, sự kiện `I99-1` gọi N60, sau 5 giây N60 tự gọi N61. N61 chạy bốn tiến trình N80, mỗi ao một tiến trình. Khi lịch đang chạy, gọi N61 lần nữa chỉ yêu cầu các ao gửi trạng thái.
6. Ao mới ở trạng thái **Tạm dừng**. Kiểm tra chiều quay, bảo vệ, vị trí hạ thực và giá trị **Độ sâu thả nhá** trước khi bấm **Tiếp tục**. Trước khi cho chạy, IO kiểm tra hai núm U267 ở 0 ± 1, U567 báo STOPPED và hai bộ đếm đúng vị trí hạ. Khi có điện lại, ao đã bật chỉ tiếp tục nếu đạt kiểm tra. Ao đã tạm dừng vẫn giữ nguyên.

## Chương trình V-logic

| Nhóm | Chương trình | Công việc |
|---|---|---|
| 60 | N60–62, N64 | Khởi động, địa chỉ, một lịch cho mỗi ao |
| 63 | N63, N77, N79 | Lưu cài đặt, dừng, tiếp tục |
| 80 | N80, N82–83 | Mốc rải, kiểm tra động cơ và ngắt khi lỗi |
| 84 | N84–87 | Kéo, chờ chụp và hạ nhá |
| 88 | N88–91 | Đẩy cám và quay đĩa |
| 72 | N72 | Nhận số ao và ba số đo, chỉnh liều tuần tự (chế độ 1) |
| 92 | N92 | Gửi trạng thái hoặc yêu cầu chụp (chế độ 2) |

Theo [tài liệu V-logic IOeasy](https://docs.google.com/document/d/1Rx0ulfijRX0DYgcNzH6gDwYnweCkM3DntK4FPTRVsXg/edit?usp=sharing), các biến cục bộ thuộc từng tiến trình. `D6,#20,N64,#1` lấy địa chỉ cho ao #1 vào #20…27. Ví dụ với ao 2, `##20.2` là số giây rải ở #1121.2, `O#25.2` là đĩa O122.2 và `O#26` là trục O132. Chỉ N63 và N72 trả lời lệnh từ bên ngoài.

| Biến cục bộ | Ao 1 | Ao 2 | Ao 3 | Ao 4 | Nội dung theo thứ tự |
|---|---|---|---|---|---|
| #20 | #1101 | #1121 | #1141 | #1161 | Phiên bản, giây, đẩy, đĩa, chu kỳ, N, mở, đóng, độ sâu, tạm dừng |
| #21 | #1102 | #1122 | #1142 | #1162 | Tối thiểu, tối đa, bước, chờ ăn, độ sâu tối đa |
| #22 | #201 | #221 | #241 | #261 | Trạng thái, lượt, rải cuối, giây đã rải, bận, cần gửi, lỗi, lượt tới, vị trí hạ |
| #23 | #202 | #222 | #242 | #262 | Ưu tiên chỉnh tay đến lần chụp kế tiếp |
| #24 | #203 | #223 | #243 | #263 | Thời điểm bật hai kênh, 0 khi đã tắt |
| #25 | 121 | 122 | 123 | 124 | U267 |
| #26 | 131 | 132 | 133 | 134 | U567 |
| #27 | #804 | #805 | #806 | #807 | URL gọi ROSA |

N62 chỉ đặt mặc định khi ô cấu hình còn trống. Ví dụ ao 1 có `#1101 = 1,17,60,70,300,4,21600,64800,2000,ON` và `#1102 = 0,22,1,180,6000`. Cờ ON là tạm dừng. Độ sâu mặc định ao 2–4 lần lượt là 2100, 2200, 2300. Cân chỉnh tại tủ. Hai mức chạy từ 45 đến 100, lệnh 0 dùng để tắt. Đặt giới hạn tại IO. Thời lượng rải có thể về 0 nếu mức tối thiểu là 0.

## Luồng hoạt động

- N80 tính mốc rải từ giờ bắt đầu và chu kỳ. Ví dụ từ 06:00 cứ 5 phút, đặt 17 giây thì hai kênh nhận lệnh bật lúc 06:00:00, tắt lúc 06:00:17 và bật lại lúc 06:05:00. Thời gian rải nằm trong chu kỳ.
- N89 chốt số giây và hai mức động cơ lúc bắt đầu. N82 đọc phản hồi song song. Hết thời gian, N90 tắt cả hai kênh. Chỉ tính lượt đã hoàn tất. Nếu thời gian ăn chưa đủ, IO bỏ lần đọc nhá và giữ lịch rải.
- Đủ N lượt và đủ thời gian ăn, N84–87 phát GOHOME trước lượt kế 40 giây. Xác nhận STOPPED và 0/0, đợi yên 1 giây. `D5N92,#1,#904,##22.4` gọi chụp ở tiến trình riêng. Giữ 20 giây kể từ lúc gọi chụp rồi hạ về vị trí tuyệt đối đã chốt. Kẹt cơ cấu khóa riêng ao lỗi. Mất camera hoặc AI không khóa lịch.
- ROSA dùng rosa.page.command với đích ai-count. Macro shrimp-ai-result ghi lịch sử và hàng đợi trong một giao dịch. Sau khi ghi thành công, gui-nha lấy quyền gửi một lần bằng shrimp-claim rồi gọi rosa.iot.command. Trên Simulator, callback chạy đồng bộ, nên backend nha-0x thực hiện bước gửi sau callback giả. Không có dịch vụ ngoài mô phỏng được gọi.
- ROSA kiểm tra đúng camera, phiên bản, lệnh flash và thời điểm ảnh từ khi sẵn sàng đến trước giây thứ 19 (chừa một giây trước khi hạ) và ba mã nguyên leftover_level 0–3, shrimp_length_mm 1–999, disease_level 0–3. Dữ liệu thiếu, cũ, đã sửa hoặc sai phạm vi không được tự áp dụng. ROSA loại kết quả trùng, quá hạn trước khi gửi. IO xử lý từng lệnh `N72,ao,dư,mm,bệnh` theo thứ tự nhận. Không gửi lại thủ công một kết quả đã dùng.
- Ví dụ `N72,1,2,85,0` giảm một bước cho ao 1. Dư 0 tăng một bước, 1 giữ, 2–3 giảm một bước. Dấu hiệu bệnh khác 0 giữ liều để kiểm tra. Giới hạn thời lượng theo hai mức đã cài. Lượt đang chạy giữ số giây đã chốt. Cài đặt tay được ưu tiên đến lần chụp mới. `D5N92,#1` gửi trạng thái để dashboard xác nhận.

## Kiểm tra ngoại vi trước khi chạy

Theo HDSD U267 và U567, ví dụ ao 01. Các ao khác dùng địa chỉ trong bảng trên. Kiểm tra cơ khí, chiều quay và bộ ngắt độc lập tại tủ trước khi bật lịch.

| Bước | Điều kiện và lệnh |
|---|---|
| Cho phép chạy | Hai động cơ đã dừng. `O121.1` và `O121.2` đều báo `IDLE` ở mức 0–1. `I131` báo `STOPPED` và `O131` có hai số cùng bằng độ sâu đã hiệu chuẩn. Sau đó IO gửi `O131'T'` để bật EN theo sơ đồ driver mẫu. |
| Rải | IO gửi liền hai lệnh `O121.2'70'` và `O121.1'60'`. N89 dùng `W#2` để chờ số giây đã chốt. |
| Kết thúc | Gửi `O121.1'0'` và `O121.2'0'` liền nhau, rồi xác nhận hai kênh về 0. Tạm dừng ngắt ngay cả hai kênh và không tính lượt dở dang. |
| Kéo nhá | Xác nhận trục đang dừng ở đích hạ đã đạt lần trước, gửi `O131'GOHOME'` một lần. Kiểm tra `STOPPED` và `0/0` trước khi chụp và trước khi hạ. HOME đang đóng có thể trả `STOPPED` cùng bộ đếm cũ. |
| Hạ nhá | Ví dụ `O131'2777'` một lần. Đợi `STOPPED` và `2777/2777`. Đổi độ sâu lúc nhá đang chạy sẽ áp dụng ở chu trình kế. |

**U267**. Người cài chịu trách nhiệm chọn giờ, chu kỳ và cường độ phù hợp với máy. Nút chỉnh có độ trễ cơ khí. Kiểm tra lượng cám thực tế khi hai kênh cùng nhận lệnh. IO có thể đọc phản hồi tối đa 20 lần cách nhau 0,2 giây. Khi phát hiện kẹt, lỗi ADC hoặc không đạt mức, IO yêu cầu hai núm về 0 và khóa ao. `IDLE` chỉ xác nhận núm đứng yên. Số cuối là dòng cảm biến 4–20 mA. Khi mất liên lạc hoặc núm kẹt, động cơ có thể vẫn chạy. Dùng bộ ngắt độc lập, kiểm tra hai núm và động cơ trước khi cấp điện lại.

**U567**. Dùng STEP1, DES1 và HOME1 thường hở nối I4 xuống GND. Xác nhận mức EN và chiều lùi về HOME, `MODE=0`, `CLOSED_CIRCLE=0`, `ANTI_TENSION=0`. Kiểm tra hành trình phù hợp thời gian chờ kéo và hạ của mẫu. Lỗi hành trình dẫn đến `O131'STOP'` và khóa ao. STOP có thể gán bộ đếm bằng đích cũ. Phải lấy lại HOME dưới giám sát, kiểm tra vị trí hạ và khởi động lại có kiểm soát trước khi bật lại lịch. Không dùng `F` để dừng xung hoặc HOME2 để lấy mốc.

## Kiểm thử mã nguồn

Trong thư mục mẫu chạy `node --test *.test.cjs`. Dùng `node build-sample.cjs` và `node build-io.cjs` để tái tạo dữ liệu mẫu sau khi sửa nguồn. Trong WSL với mã IO-luckfox và vsys-server-iot-control dưới HOME, chạy `SHRIMP_TEST=all python3 test-io.py` để thử cùng bộ thực thi IO Pro và bus giả. Các bài thử này không điều khiển phần cứng.
