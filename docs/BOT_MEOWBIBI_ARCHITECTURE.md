# Kiến trúc Bot-MeowBibi

Mốc mô tả: 02/12/2026. Tài liệu mô tả thành phần kỹ thuật, liên kết với Vynx và
phạm vi nghiệm thu; không công bố secrets hay dữ liệu khách hàng.

## 1. Ranh giới hệ thống

Bot-MeowBibi là phân hệ trợ lý thông minh liên kết với VYNXCLOUD. Website PHP/MySQL
là hệ thống nghiệp vụ độc lập. Backend AI không kết nối trực tiếp MySQL để tự quyết
định quyền hoặc sửa đơn hàng. Website và hệ thống AI trao đổi qua các contract riêng.

Xem thêm [đặc tả chức năng](MEOWBIBI_FUNCTIONAL_SPEC.md) và
[bộ sơ đồ chi tiết](MEOWBIBI_DIAGRAMS.md).

| Thành phần | Trách nhiệm | Không được tự suy ra |
| --- | --- | --- |
| Vynx PHP | Phiên đăng nhập, ca trực, quota, bridge, nghiệp vụ | Quyền từ lời khách hoặc output model |
| FastAPI | Agent, phiên AI, history, retrieval, provider, kiểm phản hồi | Trạng thái VPS và thanh toán khi chưa có nguồn |
| Catalog exporter/receiver | Chỉ dữ liệu public, schema chặt, TTL, binding | Dữ liệu khách hàng hoặc provider quyền rộng |
| SQLite | Workspace, agent, history và dữ liệu ứng dụng AI | Thay thế ledger nghiệp vụ MySQL |
| Qdrant / embedding | Truy xuất kiến thức theo KB/workspace | Xác minh quyền, tồn kho hay thanh toán |
| Dashboard / widget | Giao diện, hiển thị, gửi yêu cầu | Cấp quyền chỉ bằng trạng thái trình duyệt |

## 2. Luồng chat hỗ trợ

```mermaid
sequenceDiagram
    actor C as Khách
    participant W as Vynx PHP
    participant A as FastAPI
    participant K as Knowledge / Catalog
    participant L as LLM provider
    C->>W: Gửi tin nhắn trong khung hỗ trợ
    W->>W: Kiểm phiên, CSRF, visit, ca trực và quota
    alt Nhân viên đang trực
        W-->>C: Luồng hỗ trợ của nhân viên
    else AI được phép hỗ trợ
        W->>A: Payload server-to-server theo bridge hiện có
        A->>A: Kiểm agent, origin, identity và lịch sử đúng phiên
        A->>K: Lấy nguồn liên quan và catalog nếu cần
        K-->>A: Context có phạm vi và thời hạn
        A->>L: Yêu cầu + context + hướng dẫn trả lời
        L-->>A: Câu trả lời sinh bởi model
        A->>A: Kiểm liên kết, định dạng và thời hạn catalog
        A-->>W: SSE / kết quả chat theo contract
        W-->>C: Hiển thị dưới danh tính bot
    end
```

`POST /api/v1/chat/stream` và `POST /api/v1/chat` dùng logic chuẩn bị context chung.
SSE không có nghĩa website Vynx phải chuyển nguyên giao thức đó tới browser; bridge
PHP hiện có kiểm tra/phân tích kết quả rồi trả theo contract của khung chat Vynx.

Lịch sử hội thoại là ngữ cảnh, không phải bằng chứng giá hoặc quyền. Token tích hợp
không được mặc định tương đương tài khoản admin. Bot không được nói đã restart,
hoàn tiền hoặc chuyển nhân viên khi backend chưa xác nhận hành động đó.

## 3. Luồng catalog public

```mermaid
flowchart TD
    S[Nguồn bán hàng Vynx] --> E[Exporter PHP - provider read không tự bật]
    E --> T[Scheduled task mỗi 2 phút]
    T -->|SSH key chỉ được gọi receiver| R[Container receiver giới hạn tài nguyên]
    R --> V[Kiểm schema, agent/workspace, public scope và timestamp]
    V -->|Hợp lệ| P[Publish file nguyên tử]
    V -->|Không hợp lệ| X[Từ chối, giữ bản trước]
    P --> F[Thư mục catalog ngoài webroot]
    F -->|Mount read-only| A[API worker UID 999]
    A --> C[Context tư vấn có tên, giá, chu kỳ và nhãn thật/DEMO]
```

Snapshot có hiệu lực tối đa 300 giây; không sửa thời gian quan sát để làm mới dữ
liệu cũ. Receiver không có network hay mount database ứng dụng. Thư mục dữ liệu
`1000:999/0750`, file đã xác minh `1000:999/0640`; staging giữ private. Kiểm thử
phải chạy với UID worker thật và sau các lần atomic replacement, không chỉ bằng root.

`price_vnd` là tổng giá tham khảo cho `billing_months`, không mặc định là giá thanh
toán cuối cùng. Giá theo năm không được biến thành lời hứa có thanh toán theo tháng.
DEMO không phải cấp VPS/Hosting thật. `unknown` không đồng nghĩa còn hàng. Khi hết
hàng, bot vẫn có thể nêu tên/giá tham khảo nếu khách hỏi, nhưng phải ghi đúng trạng thái.

Tác vụ hiện hành không tự cấp quyền provider/live. Đổi chế độ kinh doanh có thể
khiến exporter từ chối; phải kiểm quyền, nguồn, hạn dùng và tính tương thích trước khi mở.

## 4. Knowledge và RAG

MeowBibi có pipeline tài liệu/URL, chunking, embedding và Qdrant. KB được
gắn với agent nhưng có vòng đời riêng; embedding config thuộc KB. Mỗi KB có collection
riêng và dữ liệu được giới hạn theo workspace.

Hướng dẫn công khai, catalog, lịch sử chat và dữ liệu tài khoản là các loại nguồn
khác nhau. Không nạp báo cáo quản trị vào KB công khai hoặc lưu dữ liệu của khách
thành kiến thức chung. Không dùng lời model ở lượt trước làm nguồn giá cho lượt sau.

Cập nhật tài liệu/catalog là cập nhật nguồn tham chiếu, **không phải fine-tuning trọng
số Gemini**. Dịch vụ refresh hướng dẫn có timer riêng; việc quản trị URL/nguồn vẫn
cần allowlist, review và kiểm tra nội dung theo chính sách hiện hành.

## 5. Bảo vệ dữ liệu và quyền

| Rủi ro | Cách kiểm soát / giới hạn |
| --- | --- |
| Trộn phiên khách | Identity/session binding, kiểm ownership và regression tests |
| Link nội bộ lọt ra chat khách | Registry link khách, kiểm output, không công khai route admin |
| Catalog cũ hoặc sai workspace | Schema strict, binding, timestamp, từ chối bản không hợp lệ |
| Worker không đọc được file mới | Group-read giới hạn + test UID thật qua nhiều lần thay file |
| Kết luận đã thao tác khi chưa có tool | Chính sách hội thoại; chưa bật công cụ ghi |
| Lộ dữ liệu khi đưa source lên Git | Ignore runtime, review index, quét pattern, giữ secrets ngoài repo |

Các cơ chế trên không phải chứng nhận bảo mật toàn hệ thống. SSRF, reverse proxy,
authentication, retention, quyền provider và cấu hình triển khai vẫn cần kiểm tra
theo môi trường. Không xem test mock pass là chứng minh provider hoặc endpoint thật an toàn.

## 6. Phạm vi kiểm chứng

Release catalog đã có 429 test backend được chọn chạy trên source/fixture cách ly,
15 test quyền receiver và 2 lượt hội thoại thật: một lượt qua website/PHP và một lượt
ASGI tiếp nối cùng phiên bằng tiếng Anh. Có đối chiếu tên/giá/cấu hình/DEMO/tồn kho
với snapshot public, cùng health và rollback trước phát hành.

Giới hạn: không phải toàn bộ test repository; không chứng minh mọi tình huống đều
đúng, không phải tải production, không phải nghiệm thu cpanel hoặc Gemini Function
Calling của bot. Khách đã kiểm tra thủ công luồng hỗ trợ nhưng đây không phải
bộ kiểm định độc lập toàn diện.

## 7. Hướng phát triển chưa triển khai

Ưu tiên tra cứu danh sách VPS và trạng thái của đúng chủ tài khoản, sau đó báo cáo
admin theo quyền. Tái sử dụng facade/contract của Vynx nếu phù hợp. Meow-AI cũ có
nền tảng tool TypeScript trong repository khác; không được coi nó là đã tích hợp bản hiện hành.

Một thao tác restart DEMO có xác nhận có thể là phạm vi demo tiếp theo sau khi
được duyệt, có kiểm quyền, audit, chống lặp và xác minh kết quả. Chưa mở reinstall,
xóa hàng loạt, shell tự do, tài chính tự động hoặc trí nhớ dùng chung xuyên khách.
