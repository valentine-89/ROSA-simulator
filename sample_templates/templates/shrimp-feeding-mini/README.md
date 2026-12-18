# Cho tôm ăn · IO Mini AVR IO262

**Một ao dùng một IO262.** Mỗi IO chạy độc lập, cùng một chương trình N1–N8. Dashboard dùng danh sách Device key như mẫu ao 3 pha.

| Ngoại vi | Địa chỉ cố định |
|---|---|
| U267 đẩy cám | `O101.1` |
| U267 quay đĩa | `O101.2` |
| U567 kéo nhá, ngõ 1 | `O102` và `I102` |

## Nạp mẫu

1. Chọn **Giám sát ao nuôi thủy sản → Cho tôm ăn · IO Mini**. Nạp dashboard, database và thiết bị mẫu vào IO mới của ao đầu tiên. Mẫu này dùng riêng N1–N8 và các biến toàn cục bên dưới. Kiểm tra xung đột trước khi nạp. Không gộp với database cho ăn IO Pro vì ROSA sẽ giữ lệnh cũ trùng tên.
2. Trong **Thiết lập** nhập tên ao, Device key dạng `IOID@APIKEY` và khóa API camera. Để trống khóa camera nếu muốn giữ khóa hiện có. **Thêm ao** tạo một card mới. Mỗi ao dùng Device key riêng và cùng SyncID của dashboard. Nếu IO mới chưa có database, bấm **Gộp database mẫu** ở dòng của ao đó. Xóa dòng chỉ gỡ card, lịch trên IO vẫn chạy. Nếu kết thúc vụ, tạm dừng ao trước.
3. Với từng IO, nạp `shrimp-feeding-mini.iodata` bằng ROSA để `#801` nhận đúng Device key và SyncID của IO đó. Khi nạp thủ công, thay các biến giữ chỗ. Cấu hình và phát hành hai backend trên từng IO. Chỉ `nha-01` cho phép gọi ngoài bằng API key. `gui-nha` nhận việc nội bộ. Mỗi database có một `CAM01` và lịch sử riêng.
4. Đặt `#802` trên từng IO theo mẫu `https://rosa.technology/bw/<IOID>/nha-01,X-API-Key: <BACKEND_KEY>`. Đây là khóa backend, khác khóa camera. Để trống để bỏ qua yêu cầu chụp. Đồng bộ giờ IO, kiểm tra mạng và quyền gọi backend.
5. Chạy `N2` hoặc **Khởi tạo IO** trên card. Khi cấp điện, `N1` tự gọi `N2` sau 5 giây. Ao mới **Tạm dừng**. Kiểm tra chiều quay, công tắc HOME, cữ hành trình và độ sâu thả trước khi **Tiếp tục**.

## V-Logic

| N | Công việc |
|---|---|
| 1, 2 | Khởi động, đọc cài đặt và chạy lịch |
| 3 | Nhận SET, STOP hoặc RESUME từ dashboard |
| 4 | Chạy theo lịch và số lượt rải đã hoàn thành |
| 5 | GOHOME, chờ HOME tối đa 30 giây, gọi chụp kể cả khi hết hạn, chờ 20 giây rồi hạ tới vị trí đã chốt |
| 6 | Nhận `N6,dư,mm,bệnh` từ ROSA và chỉnh thời gian theo bước |
| 7 | Bật hai động cơ, chờ đủ thời gian và tắt |
| 8 | Gửi telemetry hoặc gọi `nha-01` bằng D23 |

`#1001` lưu phiên bản, số giây rải, mức đẩy, mức đĩa, chu kỳ, số lượt, giờ mở và đóng tính theo giây trong ngày, độ sâu và trạng thái tạm dừng. Mặc định 17 giây mỗi 5 phút từ 06:00 đến trước 18:00. Sau ít nhất 4 lượt và đủ thời gian ăn, IO kéo nhá trước lượt kế 60 giây. Chọn chu kỳ đủ dài cho thời gian ăn và kéo nhá. Chu kỳ 60 giây chỉ rải.

`#1002` mặc định `0,22,1,180,6000` gồm tối thiểu, tối đa, bước chỉnh, thời gian chờ ăn từ lúc rải xong và giới hạn độ sâu. `#101` lưu trạng thái chạy. `#102` ưu tiên chỉnh tay đến lần chụp mới. Giá trị độ sâu gửi nguyên số. Đặt 0 giây rải để nghỉ, chỉnh lên lại bằng tay.

ROSA lưu ảnh và ba số đo trước khi gửi một bản sao về chính IO đó. Dư mức 0 tăng một bước, 1 giữ, 2–3 giảm một bước. Có dấu hiệu bệnh hoặc ảnh thiếu dữ liệu thì giữ liều. Mất camera vẫn chạy lịch. **Lịch sử đọc nhá** mở bảng và ảnh phóng to. Sửa kết quả chỉ đổi bản ghi. Dùng **Chỉnh cho ăn** để đổi liều đang chạy. Khi IO xác nhận bằng telemetry mới, dashboard cập nhật card.

## ROSA Simulator

Chạy trong thư mục ROSA-simulator bằng Node 24 với phụ thuộc của Simulator.

```sh
node --no-node-snapshot sample_templates/templates/shrimp-feeding-mini/preview.cjs 4178
```

Mở http://127.0.0.1:4178, chọn **Cho tôm ăn · IO Mini** rồi bấm **Preview**. Bốn IO mô phỏng IO2620001–IO2620004 chạy nhanh khoảng 8 lần, có ảnh minh họa, kết quả nhanh, mất, không rõ và chậm. Dùng **Setup GUI** để thử thêm hoặc gỡ ao. Gói xuất từ Simulator dùng cho chức năng nhập ZIP của ROSA. Khi nhập ZIP, nạp riêng database và chương trình cho từng IO.

Trong thư mục mẫu, chạy `node build-io.cjs`, `node build-sample.cjs` và `node --test *.test.cjs`. Từ WSL có source IO-luckfox và vsys-server-iot-control, chạy `SHRIMP_TEST=all python3 test-io.py` để thử chương trình trên bộ thực thi máy tính với bus và máy chủ giả lập. Thử nghiệm không xác nhận truyền thông modem, đèn flash hay hành trình thiết bị thật.
