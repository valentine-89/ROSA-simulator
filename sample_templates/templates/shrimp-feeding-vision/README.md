# Cho tôm ăn · AI Vision

Mẫu dashboard riêng tư cho tối đa bốn ao trên hai IO Pro. Gói gồm trang, cài đặt, mẫu SQLite, tệp kiểm thử và bộ hàm V-logic thử nghiệm. Không cần cài dịch vụ mới trong ROSA.

## Nạp vào ứng dụng

1. Trong ROSA, vào **Mẫu trang → Import template ZIP**, chọn nguyên tệp ZIP xuất từ ROSA Simulator. Khi mẫu đã có trong thư viện ROSA, có thể chọn trực tiếp **Cho tôm ăn · AI Vision**.
2. Mở cài đặt, điền tên trại, tên người thao tác, các ao và mã camera. A1, A2 thuộc IO A. B1, B2 thuộc IO B. Bỏ chọn ao chưa dùng. Device key A để trống sẽ lấy thiết bị hiện tại. Nếu dùng B, nhập Device key thứ hai trong ứng dụng riêng. Không đưa khóa thật vào ZIP hay trang công khai.
3. Lưu trang. Các thẻ đọc Telemetry ngay cả khi chưa cài dữ liệu nhá. Nếu nạp từ thư viện, chọn **Database mẫu → Gộp**. Khi dùng ZIP, trình nhập chỉ đưa trang và giao diện cài đặt vào ứng dụng. Để cài lịch sử, giải nén riêng `sample_templates/templates/shrimp-feeding-vision/install.sql`, chạy trong trình biên tập SQLite của thiết bị đang mở trang. Tệp tạo bảng, chỉ mục và bốn macro còn thiếu. Không xóa dữ liệu, không thay macro trùng tên. `sample.sqlite` là cơ sở dữ liệu rỗng tương ứng.
4. Giữ **Bỏ qua** ở bước nạp chương trình khi làm việc trên IO vận hành. `shrimp-feeding-vision.iodata` chỉ chứa hàm kiểm thử N60, N64, N65, N68–71. Không tự chạy động cơ, chưa có trình nhận N63 tại tủ. Cần đối chiếu vùng chương trình với tủ trước mọi lần nạp.

## Vận hành

- **Lịch sử đọc nhá** mở 13 lần gần nhất của đúng ao và camera. Bấm ảnh để phóng to, bấm thời gian để xem chi tiết. Mức rải là số giây lúc chụp. Cám dư và cảnh báo bệnh dùng thang 0–3, chiều dài tôm dùng mm. Dấu gạch biểu thị thiếu số liệu.
- Bấm ô kết quả có hình bút chì để sửa lần mới nhất. Sửa hoặc bỏ ghi đè đều phải nhập lý do. Kết quả gốc, lần sửa và dữ liệu đến muộn được phân biệt. Tên người thao tác trong cấu hình là nhãn ghi chú, quyền truy cập thuộc phiên ROSA.
- **Chỉnh cho ăn** cho đặt thời lượng trong giới hạn IO, cường độ đẩy cám và đĩa rải, giờ bắt đầu và kết thúc, chu kỳ, số lượt giữa hai lần đọc. Khi đang chờ IO, số giây hiện tại vẫn theo dữ liệu IO. Nhật ký lệnh trên trang thuộc phiên xem hiện tại. Lịch sử nhá và ghi đè nằm trong SQLite.

## Kết nối

Dùng dashboard riêng tư với `<<sessionid>>`, `<<syncid>>`, API `iotelemetry` GET và `stream`. Cấu hình trong `setup_vi.html` dùng `DashboardSetupBridge`. Trang không tự phát Telemetry. Mỗi thiết bị gửi các trường dưới đây. Thay i bằng số ao từ 1 đến 4. Tên đầy đủ có dạng `P1_T`, `P3_count`.

| Trường | Ý nghĩa |
|---|---|
| Pi_T, Pi_count, Pi_N | Số giây rải, lượt hoàn tất, số lượt giữa hai lần đọc |
| Pi_start, Pi_end, Pi_period, Pi_next | Giờ bắt đầu, giờ kết thúc, chu kỳ, lượt kế. Giờ tính bằng giây từ đầu ngày tại ao, chu kỳ tính bằng giây |
| Pi_feed, Pi_scatter | Vị trí đặt hai động cơ, 1–100 |
| Pi_min, Pi_max, Pi_rest, Pi_step | Sàn và trần thời lượng, thời gian chờ ăn, bước tự động. Đơn vị giây |
| Pi_state, Pi_stop, Link | Tên trạng thái, ON khi tạm dừng, Link OFF khi mất kết nối |
| Pi_rev, Pi_ready | Phiên bản đã áp và dấu hiệu hỗ trợ giao thức FEED1 |

FEED1 là quy ước của mẫu này. Chỉ thiết bị đã triển khai bộ nhận và phản hồi tương ứng mới được báo sẵn sàng. Lệnh đi qua kênh lệnh riêng của ROSA như mẫu ao ba pha. Cú pháp đề xuất `N63,kênh,"SET",rev,T,feed,scatter,period,N,start,end` hoặc `N63,kênh,"STOP",rev` và `N63,kênh,"RESUME",rev`. Kênh 1 hoặc 2 tính trong mỗi IO. Chỉ xác nhận khi có phiên bản mới và dữ liệu khớp. IO giữ lịch và liên động độc lập. Trang khóa ghi khi không đủ dữ liệu, chưa có FEED1 hoặc dữ liệu quá 120 giây.

Vision hoặc tác vụ có quyền ghi kết quả vào macro `shrimp-observe` qua API `data` của thiết bị lưu hồ sơ. Kết quả không đi qua IO điều khiển. Dùng thời điểm chụp Unix giây, khóa capture duy nhất mỗi lần và cùng mã khi gửi kết quả đến muộn. Ví dụ cấu trúc cho bên tích hợp

```json
{
  "macro":"shrimp-observe","device":"IOPROA","pond":1,"camera":"CAM01",
  "capture":"CAM01-001","taken":1797331200,"status":"ok",
  "observation":"{\"seconds\":17,\"image\":\"\",\"raw\":{\"leftover_level\":2,\"shrimp_length_mm\":84,\"disease_level\":0}}"
}
```

Giá trị status gồm `waiting`, `lost`, `offline`, `unclear`, `ok`. Khi chưa có số liệu, dùng đối tượng raw rỗng hoặc null cho trường chưa rõ. Ảnh dùng liên kết HTTPS, đường dẫn cùng nguồn hoặc data URI PNG, JPEG, WebP. Chỉ dùng nguồn tin cậy. `shrimp-latest` đọc lần mới nhất cho các ao bằng một truy vấn. `shrimp-history` đọc lịch sử. `shrimp-correct` kiểm tra đúng phiên bản trước khi ghi. Không đưa mật khẩu camera hoặc khóa dịch vụ Vision vào trang.

## Thử trong ROSA Simulator

1. Mở [ROSA Simulator](http://localhost:4177), chọn mẫu, chọn nạp database theo chế độ gộp, bấm biểu tượng mắt **Xem thử**. Mở mẫu bằng khung xem để Simulator nhận lệnh qua shim của hệ thống.
2. Dùng **Field mặc định** để thử số giây, bộ đếm và N của IOPROA@simulate và IOPROB@simulate. Đặt min và max bằng nhau khi thử số nguyên cố định. Dừng bộ phát của trường nếu muốn dùng dữ liệu từ bộ thử ở bước 3.
3. Để thử đủ cấu hình, lịch sử và lệnh, mở thư mục mẫu, chạy `node simulator.cjs 4177` bằng Node 24 trên máy có Simulator. Chương trình chỉ kết nối loopback, phát dữ liệu thử vào hai IO ảo và ảnh minh họa vào database thử. Mỗi lần nhập số giây, bộ thử xử lý lệnh mới trong **Nhật ký lệnh** rồi tiến đồng hồ. Nhập 300 để qua một lượt mặc định. Enter trống để kết thúc. ROSA Simulator ghi nhận lệnh, không chạy firmware V-logic.
4. Kiểm thử `node --test feeding.test.cjs simulation.test.cjs`. Dùng `node build-sample.cjs` khi cần tạo lại hai tệp cài đặt từ mã nguồn.

Chức năng tự điều chỉnh theo từng bước đã được thử trong bộ mô phỏng. Để chạy ao thật cần kết nối tác vụ Vision, điều phối tự động và chương trình IO tại tủ. Không dùng trình duyệt làm bộ lập lịch cho ăn.
