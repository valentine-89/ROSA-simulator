# Thanh toán từ lịch sử Kho AI kèm IoT

Chỉ nút **Thanh toán** mới gửi lệnh; mở trang, nạp template và sửa cấu hình không gửi lệnh thanh toán. Cấu hình `paymentCommand` dùng chung cho trang, mặc định `N25`, chỉ có trong form nạp/sửa trang của bản kèm IoT. Bản cơ bản chỉ có Sửa, không có nút, cấu hình hoặc macro thanh toán. Thiết bị nhận lệnh là IOID của `databaseSessionId`; thiết bị phải đã được đăng ký/xác minh trong ROSA. Template không tự tạo logic thu tiền cho N25.

## Lệnh gửi xuống thiết bị

```text
N25,"EVENT_ID","0912345678","SP01,SP02","12,18","2,-2"
```

Sau tên chương trình có đúng **5 tham số**, không có tham số rỗng chen giữa:

1. ID dòng lịch sử `warehouse_events.request_id`, khóa chống lặp cho toàn bộ thanh toán.
2. SĐT đã xác minh của người bấm nút, ROSA chèn từ phiên đăng nhập.
3. Danh sách mã sản phẩm (SKU), sắp theo mã.
4. Danh sách tồn kho tại chính lần kiểm kê đó, cùng thứ tự mã.
5. Danh sách chênh lệch có dấu, cùng thứ tự mã.

Gửi tất cả sản phẩm của dòng. Chênh lệch chưa có mốc so sánh (`NULL`) là một phần tử rỗng trong danh sách; thiết bị phải bỏ qua phần tử đó và phần tử bằng 0 khi tính thanh toán. Phải giữ nguyên vị trí phần tử rỗng khi tách CSV. Ví dụ delta `"2,,0"` có ba phần tử. Không dùng mã sản phẩm chứa dấu phẩy, dấu nháy kép, gạch chéo ngược, dấu `<`, `>` hoặc xuống dòng cho thanh toán.

Nút chỉ hiện khi `status=applied` và có ít nhất một sản phẩm `delta<>0` (không lấy tổng delta để quyết định, vì +2 và -2 có thể triệt tiêu). Lần đầu `delta=NULL`, không chênh lệch, dòng lỗi và dòng `paid` không có nút. Số lượng và chênh lệch được chốt trong `warehouse_payments` khi bấm. Gửi lại dùng cùng lệnh và cùng ID; không tự thử lại khi lỗi mạng. Yêu cầu đang xử lý chỉ được gửi lại từ cùng SĐT đã tạo yêu cầu. Đổi chương trình trong cấu hình chỉ áp dụng cho yêu cầu mới.

## API của thiết bị

Dùng URL/cấu hình IO đã có, không đưa device key hoặc SyncID thật vào tài liệu/chia sẻ công khai:

```text
#801=rosa.technology/api/<<sessionid>>/<<syncid>>
```

### 1. Kiểm tra và đối chiếu dữ liệu trước khi xử lý

```http
POST https://rosa.technology/api/<<sessionid>>/<<syncid>>/data
Content-Type: application/json

{"macro":"warehouse-payment-check","c1":"EVENT_ID"}
```

Dạng API tổng, dùng cùng luồng `data` có sẵn:

```json
{"c1":"data","c2":"warehouse-payment-check","c3":"EVENT_ID"}
```

Ví dụ chương trình IO (`#201` là ID được nhận ở tham số 1; `#211` là vị trí bắt đầu chứa kết quả):

```text
D23,#801,#211,"data","warehouse-payment-check",#201
```

Kết quả macro là một dòng:

- `c1`: `READY` / `PAID` / `NOT_FOUND`.
- `c2`: ID lịch sử.
- `c3`: trạng thái yêu cầu `pending` / `paid`.
- `c4`: SĐT đã tạo yêu cầu.
- `c5`, `c6`, `c7`: danh sách mã, tồn kho, chênh lệch đã chốt.

Thiết bị phải đối chiếu ID, SĐT và cả ba danh sách với lệnh nhận được. `NOT_FOUND` hoặc dữ liệu không khớp: không xử lý thanh toán. `PAID`: không thu lại.

**Chống lặp bắt buộc tại thiết bị/hệ thống thanh toán:** dùng `EVENT_ID` làm idempotency key, ghi bền vững/khóa nguyên tử trước khi xử lý. API check chỉ đọc trạng thái, không phải khóa giao dịch. Hai lệnh cùng ID phải dùng chung một giao dịch, kể cả sau khởi động lại. Nếu đã thu tiền nhưng callback mất, chỉ gửi lại callback với cùng mã giao dịch, không thu lại. Template không tự quyết định đơn giá hoặc chiều thu/chi từ delta âm/dương; N25 xử lý theo nghiệp vụ thiết bị.

### 2. Báo thanh toán hoàn tất

Chỉ gọi sau khi thiết bị đã xác nhận thanh toán thành công:

```http
POST https://rosa.technology/api/<<sessionid>>/<<syncid>>/data
Content-Type: application/json

{"macro":"warehouse-payment-result","c1":"EVENT_ID","c2":"paid","c3":"TXN_001","c4":"Da thanh toan"}
```

- `c1`: ID lịch sử đã được tạo yêu cầu thanh toán.
- `c2`: mã trạng thái, chỉ nhận `paid`.
- `c3`: mã giao dịch ổn định, bắt buộc, tối đa 160 ký tự.
- `c4`: ghi chú tùy chọn, tối đa 500 ký tự; có thể bỏ.

Dạng API tổng:

```json
{"c1":"data","c2":"warehouse-payment-result","c3":"EVENT_ID","c4":"paid","c5":"TXN_001","c6":"Da thanh toan"}
```

```text
D23,#801,#211,"data","warehouse-payment-result",#201,"paid","TXN_001","Da thanh toan"
```

Phản hồi thành công:

```json
[{"c1":"OK","c2":"EVENT_ID","c3":"paid","c4":"TXN_001"}]
```

Gọi lại cùng ID và mã giao dịch trả cùng kết quả, giữ nguyên thời điểm/ghi chú đầu tiên. Cùng ID nhưng mã giao dịch khác bị từ chối. Macro giới hạn theo SyncID của kho, chỉ nhận dòng đã có yêu cầu thanh toán. Không thể tự đánh dấu dòng bất kỳ chỉ bằng ID. Callback cập nhật `warehouse_events.status=paid`, ghi mã giao dịch/ghi chú/thời điểm vào `warehouse_payments`, vô hiệu hóa lệnh đã hoàn tất; không đổi tồn kho, số lượng, delta hoặc SĐT của người đếm/sửa trước đó. SĐT thanh toán lưu riêng trong `warehouse_payments.phone`.

ACK gửi lệnh chưa phải thanh toán xong. Chưa có callback thì dòng vẫn là `applied`, yêu cầu thanh toán là `pending`. Không đổi sang `paid` khi thiết bị báo lỗi hoặc mất kết nối. Không có timeout tự động mở khóa hoặc tự thu lại. Dòng đã chốt thanh toán và các dòng làm mốc ảnh hưởng đến số chênh lệch đã chốt không cho sửa số lượng để tránh đổi giao dịch đang/đã xử lý.

## Mã trạng thái dòng lịch sử

| Mã | Hiển thị |
| --- | --- |
| `applied` | Đã cập nhật |
| `paid` | Đã thanh toán |
| `needs_review` | Cần kiểm tra |
| `stale` | Cấu hình đã đổi |
| `failed` | Đếm lỗi |
| `partial` | Kết quả chưa đủ |
| `busy` | Camera đang bận |
| `unknown` | Chưa xác định |

`pending` chỉ là trạng thái yêu cầu thanh toán trong bảng `warehouse_payments`, không thay thế trạng thái dòng kiểm kê. `succeeded` là mã kết quả từ Vision; callback kho chuyển kết quả hợp lệ thành `applied`. `IMAGE_TOO_DARK` là mã lỗi của ảnh, không phải trạng thái mới.

## API giao diện (tham khảo)

Giao diện đọc SĐT phiên đăng nhập, sau đó gọi `warehouse-payment-prepare` qua `/api/<<sessionid>>/<<syncid>>/data` với `camera_id`, `request_id`, `program`, `phone`. Macro chốt dữ liệu từ SQLite và cấp mã lệnh ngẫu nhiên. Giao diện gọi `POST /api/iot-cmd/IOID/COMMAND_ID` với body `{}`; ROSA yêu cầu SĐT đã xác minh và tự chèn `<<phone>>`. Client không truyền chuỗi lệnh, số lượng hay số điện thoại vào endpoint gửi lệnh. Không công khai mã lệnh nhận được; macro chuẩn bị không được đưa vào allowlist trang QR nhân viên. Thiết bị chỉ cần hai macro check/result ở trên.
