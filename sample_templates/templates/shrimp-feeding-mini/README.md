# Cho tôm ăn · IO Mini AVR IO262

**Một ao dùng một IO262.** Mỗi IO chạy độc lập, cùng một chương trình N1–N9. Dashboard dùng danh sách Device key như mẫu ao 3 pha.

| Ngoại vi | Địa chỉ cố định |
|---|---|
| U267 đẩy cám | `O101.1` |
| U267 quay đĩa | `O101.2` |
| U567 kéo nhá, ngõ 1 | `O102` và `I102` |

## Nạp mẫu

1. Chọn **Giám sát ao nuôi thủy sản → Cho tôm ăn · IO Mini**. Nạp dashboard, database và thiết bị mẫu vào IO mới của ao đầu tiên. Mẫu này dùng riêng N1–N9 và các biến toàn cục bên dưới. Kiểm tra xung đột trước khi nạp. Không gộp với database cho ăn IO Pro vì ROSA sẽ giữ lệnh cũ trùng tên.
2. Nhập **Device key** dạng `IOID@APIKEY`, **SyncID tính phí chung** và **Khóa API camera**. Dùng đúng IO và SyncID đã chọn để nạp mẫu. ROSA điền `#801` bằng `rosa.technology/api/<<sessionid>>/<<syncid>>`.
3. Khi lưu, mẫu ghi khóa vào CAM01, tự bật và phát hành `ket-qua-nha` nội bộ cho IO đó. Nếu mất kết nối giữa chừng, mở **Sửa trang** và lưu lại. Để trống ô khóa để giữ khóa đã lưu. Mẫu báo lỗi nếu backend cần kích hoạt đã bị sửa khác bản mẫu.
4. IO mới nạp đủ biến mẫu ở trạng thái **OFF**. Mẫu khởi chạy N1 nếu chương trình chưa chạy và còn đúng cấu hình mặc định. Khi có điện lại, N1 tự khởi tạo sau 5 giây. Kiểm tra chiều quay, công tắc HOME và độ sâu trước khi bật **ON**.
5. Dùng **Thêm ao** cho mỗi IO đã nạp chương trình. Mỗi ao có Device key và khóa camera riêng. Nếu thiếu database trên IO bổ sung, chọn **Gộp database mẫu**. Xóa ao chỉ gỡ card. Tạm dừng ao trước khi kết thúc vụ.

## V-Logic

Bật **Trả kết quả khi gọi** cho N3 (lệnh dashboard) và N6 (nhận số đo từ ROSA). Khi đọc chương trình bằng `N3?` và `N6?`, kiểm tra có `N3^=` và `N6^=`. N1 chạy nền liên tục, giữ chế độ này tắt. Công cụ tạo mẫu tự bật cho chương trình có lệnh `D9`.

Simulator dùng `feeding.js` và `dashboard.js` với telemetry `MINI4`. Hai mốc giờ đều là timestamp Unix theo giây. Khi nâng cấp, cập nhật N3, N4 và chuyển cả `#1001.6`, `#1001.7` về cùng ngày tại ao. Dashboard chỉ điều khiển bản MINI4.

`N3,"SET",17,60,70,300,4,1780268400,1780311600,2000,3` đặt lịch 06:00–18:00 ngày 01/06/2026 ở UTC+7. Dashboard tính hai mốc theo ngày và múi giờ của IO (`now=#904`, `tz=#914`). Bấm ON gửi ngay `N3,"RESUME"`, bấm OFF gửi ngay `N3,"STOP"`. OFF dừng lịch, cắt hai động cơ rải và hạ nhá. IO tiếp tục gửi trạng thái mỗi 40 giây. Giá trị `run` lấy trực tiếp từ N4. Khi bật, N4 chạy liên tục. Dashboard so sánh thời gian của IO với hai mốc để hiển thị trạng thái chờ giờ ăn.

Bấm **Đọc nhá** để gửi ngay `N3,"READ"`. Khi OFF, IO chỉ kéo, chụp và hạ nhá, giữ nguyên liều và trạng thái tắt. Đọc tay giữ nguyên bộ đếm lượt rải. Khi đang rải hoặc đang kéo nhá, IO từ chối lượt đọc mới. Nút **Chỉnh cho ăn** luôn mở cài đặt giữa màn hình. Khi mất kết nối, có thể xem thông số gần nhất. Bấm **Lưu thay đổi** khi IO kết nối để gửi cài đặt mới. Dashboard xác nhận khi telemetry khớp cài đặt. Hai mốc giờ gửi dưới dạng số nguyên. Thời lượng rải và chu kỳ vẫn tính bằng giây.


| N | Công việc |
|---|---|
| 1 | Khởi tạo và gửi trạng thái mỗi 40 giây |
| 2 | Dừng N4, N5, N7, N8 bằng D14, tắt O101.1, O101.2 và hạ O102 |
| 3 | Nhận SET, STOP, RESUME và READ từ dashboard |
| 4 | So sánh `#904` với `#1001.6` và `#1001.7` mỗi giây |
| 5 | Gửi `GOHOME`, chỉ gửi `SETHOME` khi hết 30 giây chờ, chụp và hạ sau 20 giây |
| 6 | Nhận `N6,dư,mm,"nhận xét"` từ ROSA và chỉnh thời gian theo bước |
| 7 | Bật hai động cơ, chờ đủ thời gian và tắt |
| 8 | Tự đọc `#1001.1`, `#904` và gọi `ai-count` qua #801 |
| 9 | Gửi telemetry và trạng thái N4 qua #801 |

N5 gửi `D4O102,"GOHOME"` rồi chờ `W30I102-1`. Có sự kiện dừng DES1 thì `#100` bằng 0. Nếu hết 30 giây mà chưa có sự kiện, `#100` bằng 1. N5 gửi `D4O102,"SETHOME"` trước khi yêu cầu ảnh và báo `HOME TIMEOUT`. Với cả lịch tự động và đọc tay, hai trường hợp đều gọi chụp một lần, chờ 20 giây rồi gửi `D4O102,#1001.8`. Nếu đổi độ sâu trong lúc kéo hoặc chờ chụp, ngay lần hạ này sẽ dùng giá trị mới. Lịch rải tiếp tục. Chỉ thao tác tạm dừng của người dùng mới khóa lịch.

**Cài công tắc HOME của U567**. Nạp firmware hỗ trợ `SETHOME` trước khi dùng N5 mới. Đọc `O102'HOME_NC'` để xem cấu hình trục 1. Dùng `O102'HOME_NC=0'` cho tiếp điểm thường hở (mặc định) hoặc `O102'HOME_NC=1'` cho tiếp điểm thường đóng. Cài đặt lưu riêng theo trục. Với NC, hở dây cũng được hiểu là đã chạm HOME.

**Khi hết thời gian chờ**, U567 nhận `SETHOME` sẽ dừng phát xung và gán cả vị trí hiện tại lẫn đích bằng 0, giữ nguyên EN và không phát thêm sự kiện DES. Mốc này có thể khác HOME cơ khí. N5 vẫn chụp và hạ theo độ sâu cài đặt kể cả khi U567 mất liên lạc. Kiểm tra cữ hành trình độc lập và nguyên nhân timeout trước khi chạy thử có tải.

Chỉ đặt một khung giờ trong ngày, giờ mở sớm hơn giờ đóng. N3 lưu nguyên hai timestamp từ dashboard. Hết buổi, N4 cộng 86.400 giây vào biến cục bộ `#1` để chờ buổi kế tiếp. Hai mốc trong `#1001` giữ nguyên. Biến `#2` là số giây còn lại tới lượt rải. Lịch tự lặp khi đóng dashboard. Từ giờ tắt trở đi IO không bắt đầu lượt mới. Lượt đang rải vẫn chạy đủ thời lượng.

N4 tính lượt kế bằng `D4#101.5,#904+#1001.4`. Nếu lượt đó trùng hoặc qua giờ tắt, IO bỏ lần kéo nhá tự động và dashboard hiển thị giờ mở kế tiếp. Với chu kỳ 300 giây, N4 gọi N7, kiểm tra từng giây và gọi N5 trước lượt kế 60 giây nếu đủ lượt. N7 chốt thời lượng bằng `D4#1,#1001.1`, ghi `D4#101.3,#1`, bật hai động cơ rồi chờ `W#1` trước khi tắt. Lệnh W của AVR 4.5.1 chỉ đọc biến đơn. Đổi liều giữa lượt chỉ áp dụng từ lượt kế. Khi có điện lại hoặc bật ON giữa khung giờ ăn, IO chờ một chu kỳ trước khi rải.

`#1001` lưu số giây rải, mức đẩy, mức đĩa, chu kỳ, số lượt, giờ mở và giờ tắt Unix (giây), độ sâu và trạng thái tạm dừng. Mặc định 17 giây mỗi 5 phút từ 06:00 đến trước 18:00. Sau ít nhất 4 lượt, IO kéo nhá trước lượt kế 60 giây. Chọn chu kỳ đủ dài cho thời gian ăn và kéo nhá. Chu kỳ 60 giây chỉ rải.

`#1002` mặc định `0,22,1,6000,3` gồm tối thiểu, tối đa, bước chỉnh, giới hạn độ sâu và số lần dư mức 1 liên tiếp. `#101` lưu trạng thái chạy. `#102` ưu tiên chỉnh tay đến lần chụp mới. Giá trị độ sâu gửi nguyên số. Đặt 0 giây rải để nghỉ, chỉnh lên lại bằng tay.

ROSA lưu ảnh và kết quả trước khi gửi `N6,dư,mm,"nhận xét"`. Khi thiếu nhận xét, lịch sử hiện `—` và IO nhận chuỗi rỗng `""`. Chỉ cám dư quyết định mức chỉnh. Vẫn kiểm tra ảnh, thước đo và thời gian chụp.

| Cám dư | Số kết quả hợp lệ liên tiếp cùng mức | Điều chỉnh |
|---|---:|---|
| 0 | 2 | Tăng 1 bước |
| 1 | `#1002.5` (mặc định 3) | Giảm 1 bước |
| 2 | 1 | Giảm 1 bước |
| 3 | 1 | Giảm 2 bước |

Trong **Cài đặt → Lịch rải và đọc nhá**, **Giảm khi dư mức 1 liên tiếp** nhận 1–1440 lần. N3 lưu tham số cuối vào `#1002.5`. Dashboard chờ N9 báo đúng `L1` trước khi xác nhận. IO chưa báo `L1` vẫn dùng lệnh SET cũ và ẩn ô này. **Đọc nhá sau** vẫn tính theo số lượt rải.

`#103` lưu chuỗi riêng của ao. Đếm lại sau khi đủ số lần, khi đổi mức, lưu cài đặt hoặc bật lại. Nếu thiếu cám dư hoặc kết quả không hợp lệ thì bỏ lượt đó. Mỗi bước là `#1002.3` giây, giới hạn bởi `#1002.1` và `#1002.2`. Khi liều bằng 0 cần chỉnh lên bằng tay.

Trong **Lịch sử đọc nhá**, dùng **Trước** và **Sau** để chuyển trang, mỗi trang 10 lượt. Mở lại để thấy ảnh mới. Chọn ảnh để phóng to hoặc chọn thời gian để sửa kết quả của lần đọc đó. Ảnh nhá rộng bằng card, vừa khung 4:3. Bên dưới là **Cám dư**, **Cỡ tôm** và **Tình trạng**. Ao dùng `disease_level` dạng chữ, tối đa 240 ký tự. Mức số cũ hiện `—`. Chỉ bản sao cho IO được lọc ký tự điều khiển, dấu phân cách và rút còn 76 ký tự. Ghi chú khi sửa là tùy chọn. Sửa kết quả chỉ đổi bản ghi, giữ nguyên liều hiện tại. Dùng **Chỉnh cho ăn** để đổi liều đang chạy. Khi IO xác nhận bằng telemetry mới, dashboard cập nhật card.

## Nhận kết quả

`D23,#801,,"ai-count","CAM01","ket-qua-nha",1,#1001.1,#904`

`c4=1` yêu cầu flash. `c5` lấy số giây rải đang lưu ở `#1001.1` khi N8 yêu cầu chụp, kể cả khi đọc tay trước lượt đầu hoặc khi OFF. Lịch sử giữ mức này dù đổi cài đặt trong lúc chờ AI. `c6` là thời điểm IO sẵn sàng chụp theo giây Unix. ROSA chỉ chuyển tới backend đã cấp quyền cho CAM01. Vision gửi kết quả về `/api/services/vision/callback`. Mỗi mã yêu cầu có một lượt backend, gọi `shrimp-record` để lưu lịch sử trước khi gửi `N6,dư,mm,"nhận xét"`. Ảnh chụp sau khi đã chờ 19 giây hoặc thiếu xác nhận lệnh flash sẽ được ghi là không rõ. Khi ROSA chưa nhận được kết quả cuối, chưa có dòng lịch sử.

## ROSA Simulator

Chạy trong thư mục ROSA-simulator bằng Node 24 với phụ thuộc của Simulator.

```sh
node --no-node-snapshot sample_templates/templates/shrimp-feeding-mini/preview.cjs 4179
```

Mở http://127.0.0.1:4179, chọn **Cho tôm ăn · IO Mini** rồi bấm **Preview**. Bốn IO mô phỏng IO2620001–IO2620004 chạy nhanh khoảng 8 lần, có ảnh minh họa, kết quả nhanh, mất, không rõ và chậm. Dùng **Setup GUI** để thử thêm hoặc gỡ ao. Gói xuất từ Simulator dùng cho chức năng nhập ZIP của ROSA. Khi nhập ZIP, nạp riêng database và chương trình cho từng IO.

Trong thư mục mẫu, chạy `node build-io.cjs`, `node build-sample.cjs` và `node --test *.test.cjs`. Từ WSL có source IO-luckfox và vsys-server-iot-control, chạy `SHRIMP_TEST=all python3 test-io.py` để thử chương trình trên bộ thực thi máy tính với bus và máy chủ giả lập. Thử nghiệm không xác nhận truyền thông modem, đèn flash hay hành trình thiết bị thật.
