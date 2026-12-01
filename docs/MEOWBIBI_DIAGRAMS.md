# Bộ sơ đồ hoạt động MeowBibi

Mốc mô tả: 02/12/2026. Sơ đồ là mô hình hóa các thành phần/luồng trong source,
không phải ảnh chụp trạng thái server. Phạm vi nghiệm thu nằm trong
[đặc tả chức năng](MEOWBIBI_FUNCTIONAL_SPEC.md). Không có bí mật hoặc dữ liệu khách thật.

| Sơ đồ | Dùng trong báo cáo | Phạm vi |
| --- | --- | --- |
| 1. Tác nhân và chức năng | Phân tích yêu cầu/use case | Chức năng hỗ trợ và quản trị AI hiện có |
| 2. Hoạt động xử lý một tin | Thiết kế xử lý/activity | Gating, context và phát phản hồi |
| 3. Trình tự tích hợp Vynx | Thiết kế tích hợp/sequence | Hai request browser, job và kiểm lại trước phát tin |
| 4. Tiếp nhận và truy xuất kiến thức | Thiết kế RAG | Luồng có điều kiện cấu hình KB/provider |
| 5. Mô hình dữ liệu AI | Thiết kế dữ liệu/ERD | Tập bảng chính, không phải toàn bộ schema |
| 6. Mô hình triển khai | Thiết kế hạ tầng/deployment | Azure, AWS và kết nối ngoài |
| 7. Trình tự đồng bộ catalog | Thiết kế đồng bộ/sequence | Validation, publication và đọc theo TTL |

Các sơ đồ kiến trúc mức tổng thể và luồng chat rút gọn còn có tại
[README](../README.md) và [tài liệu kiến trúc](BOT_MEOWBIBI_ARCHITECTURE.md).

## 1. Tác nhân và chức năng

Sử dụng flowchart để biểu diễn use case, tương thích với các trình hiển thị Mermaid
phổ biến. Đây không phải tuyên bố một UML use-case engine cụ thể đã được sử dụng.

```mermaid
flowchart LR
    Guest[Khách vãng lai]
    Member[Khách đăng nhập]
    Staff[Nhân viên hỗ trợ Vynx]
    Admin[Quản trị MeowBibi]
    subgraph Product[Phân hệ hỗ trợ MeowBibi và liên kết Vynx]
        Advice([Tư vấn VPS / Hosting])
        Guide([Hướng dẫn sử dụng website])
        Continue([Trao đổi nhiều lượt])
        Navigate([Mở liên kết chức năng phù hợp])
        Duty([Phân công nhân viên / AI])
        Human([Phản hồi của nhân viên theo quyền Vynx])
        Configure([Quản lý agent và cấu hình])
        Knowledge([Quản lý kho tri thức])
        Sessions([Xem cuộc hội thoại theo quyền AI])
    end
    Guest --> Advice
    Guest --> Guide
    Guest --> Continue
    Member --> Advice
    Member --> Guide
    Member --> Continue
    Member --> Navigate
    Guest --> Navigate
    Staff --> Duty
    Staff --> Human
    Admin --> Configure
    Admin --> Knowledge
    Admin --> Sessions
```

Điều hướng tới trang riêng không có nghĩa bot đọc được dữ liệu riêng. Quản trị AI
và quản trị Vynx là hai phạm vi quyền khác nhau. Tra cứu VPS bằng tool, thay đổi
dịch vụ và tài chính tự động không được vẽ như use case đã bật.

## 2. Hoạt động xử lý một tin

```mermaid
flowchart TD
    Begin([Khách gửi tin]) --> Check{Phiên / CSRF / visit hợp lệ?}
    Check -->|Không| Reject[Trả lỗi, không gọi AI]
    Check -->|Có| Save[Lưu tin khách và xác định người phụ trách]
    Save --> Duty{Đến lượt AI?}
    Duty -->|Không| Human[Giữ luồng nhân viên]
    Duty -->|Có| Request[Browser gửi yêu cầu ai_reply]
    Request --> Reserve{Job và quota hợp lệ?}
    Reserve -->|Không| Restricted[Trả trạng thái từ chối / không giao AI]
    Reserve -->|Có| Prepare[Ánh xạ phiên và chuẩn bị context]
    Prepare --> Context[Lịch sử đúng phiên và kiến thức liên quan]
    Context --> Need{Câu hỏi cần catalog?}
    Need -->|Có| Catalog{Snapshot còn hạn và đúng binding?}
    Need -->|Không| Prompt[Tạo messages cho provider]
    Catalog -->|Có| Facts[Đưa dữ liệu public đã xác minh vào context]
    Catalog -->|Không| Unknown[Đánh dấu không có catalog đáng tin]
    Facts --> Prompt
    Unknown --> Prompt
    Prompt --> Generate{Provider trả lời được?}
    Generate -->|Không| Fallback[Xử lý lỗi / fallback theo cấu hình]
    Generate -->|Có| Output[Kiểm liên kết và hạn dùng catalog]
    Fallback --> Finalize[Backend Vynx kiểm lại điều kiện giao tin]
    Output --> Finalize
    Finalize --> Deliver{Visit / job / ca trực vẫn phù hợp?}
    Deliver -->|Có| Show[Lưu và hiển thị dưới danh tính bot]
    Deliver -->|Không| Cancel[Không phát kết quả đã không còn hợp lệ]
    Show --> End([Kết thúc lượt])
    Cancel --> End
    Reject --> End
    Human --> End
    Restricted --> End
```

Nhánh FAQ không gọi model chỉ được đi khi đã cấu hình đường keyword phù hợp.
Không đủ nguồn không được biến thành thông tin chắc chắn; HTTP thành công không
thay thế việc kiểm mode và trạng thái ứng dụng.

## 3. Trình tự tích hợp Vynx

```mermaid
sequenceDiagram
    actor Customer as Khách
    participant Browser as Khung chat
    participant PHP as Vynx PHP
    participant Jobs as Kho job và tin Vynx
    participant AI as MeowBibi API
    participant Model as LLM provider
    Customer->>Browser: Nhập và gửi tin
    Browser->>PHP: action send + thông tin phiên
    PHP->>PHP: Kiểm phiên, CSRF, visit và ca trực
    PHP->>Jobs: Lưu tin khách
    PHP-->>Browser: Tin đã lưu và ID cần trả lời nếu đến lượt AI
    alt Đến lượt AI
        Browser->>PHP: action ai_reply với ID đã nhận
        PHP->>Jobs: Giữ job và kiểm trạng thái
        PHP->>PHP: Kiểm quota và ánh xạ danh tính hội thoại
        PHP->>AI: Message, agent, session, visitor, locale, params
        AI->>AI: Kiểm agent, ownership, history và nguồn
        AI->>Model: Messages với context được cấp
        Model-->>AI: Câu trả lời
        AI->>AI: Kiểm phản hồi và liên kết
        AI-->>PHP: Kết quả theo contract
        PHP->>Jobs: Kiểm lại job, visit và điều kiện giao tin
        alt Vẫn được phép giao
            PHP->>Jobs: Lưu tin bot
            PHP-->>Browser: Phản hồi ai_delivered
            Browser-->>Customer: Hiển thị câu trả lời
        else Không còn được phép giao
            PHP-->>Browser: Không phát phản hồi đã bị vô hiệu
        end
    else Nhân viên phụ trách
        PHP-->>Browser: Duy trì luồng hỗ trợ người thật
    end
```

Đây là trình tự logic, không phải định nghĩa mọi transaction hoặc connection.
Bridge hiện có thể nhận SSE ở phía server trong khi trình duyệt dùng contract
support-chat của Vynx; không được vẽ browser tự giữ API key của model.

## 4. Tiếp nhận và truy xuất kiến thức

```mermaid
flowchart LR
    Admin[Quản trị được cấp quyền] --> Source[Tài liệu hoặc URL được phép]
    Source --> Parse[Parse / fetch nội dung]
    Parse --> Split[Chia đoạn và tính metadata]
    Split --> Embed[Embedding provider của KB]
    Embed --> Q[(Qdrant theo KB)]
    Split --> Meta[(SQLite metadata tài liệu / chunk)]
    User[Câu hỏi của khách] --> Query[Truy vấn liên quan theo ngữ cảnh đúng phiên]
    Query --> Retrieve[Q&A / retrieval nếu được cấu hình]
    Q --> Retrieve
    Retrieve --> Filter[Lọc theo KB, workspace và ngưỡng]
    Filter --> Prompt[Context để model trả lời]
```

Luồng ingest và luồng query là hai quá trình riêng. Sơ đồ không có nghĩa mọi lượt
chat đều ingest tài liệu, gọi embedding hoặc retrieval thành công. Không biến
nội dung khách gửi thành kiến thức dùng chung tự động.

## 5. Mô hình dữ liệu AI

ERD mô tả tập bảng chính từ `backend/models.py`, lược bỏ trường bí mật và những
bảng phụ không cần cho luồng phân tích này. Không tạo migration hoặc thay schema.

```mermaid
erDiagram
    workspaces ||--o{ agents : contains
    workspaces ||--o{ knowledge_bases : contains
    workspaces |o--o{ admin_users : scopes
    admin_users ||--o{ agent_members : assigned
    agents ||--o{ agent_members : grants
    knowledge_bases |o--o| agents : optional_binding
    agents ||--o{ chat_sessions : owns
    chat_sessions ||--o{ chat_messages : contains
    knowledge_bases ||--o{ url_sources : sources
    knowledge_bases ||--o{ kb_documents : contains
    knowledge_bases ||--o{ kb_chunks : indexes
    kb_documents ||--o{ kb_chunks : contains
    workspaces {
        int id PK
        string name
    }
    agents {
        string id PK
        int workspace_id FK
        string kb_id FK,UK
        string name
        string model
        boolean is_active
    }
    knowledge_bases {
        string id PK
        int workspace_id FK
        string name
        string qdrant_collection UK
        string embedding_model
        string status
    }
    url_sources {
        int id PK
        string kb_id FK
        string url
        string status
    }
    kb_documents {
        string id PK
        string kb_id FK
        string filename
        string status
        int chunk_count
    }
    kb_chunks {
        string id PK
        string kb_id FK
        string doc_id FK
        string vector_id
        int chunk_index
    }
    chat_sessions {
        string id PK
        string agent_id FK
        string session_id
        string visitor_id
        string status
        string mode
    }
    chat_messages {
        int id PK
        string session_id FK
        string role
        string content
        string mode
    }
    admin_users {
        int id PK
        int workspace_id FK
        string role
    }
    agent_members {
        int id PK
        string agent_id FK
        int admin_user_id FK
    }
```

`agents.kb_id` có thể rỗng và unique khi có giá trị: một agent có tối đa một KB,
một KB có tối đa một agent gắn. KB có thể tồn tại độc lập. `chat_messages.session_id`
tham chiếu `chat_sessions.id`, không phải trường `chat_sessions.session_id` dùng ở
API; hai loại ID không được nhập làm một. FK workspace của admin có thể null.

ERD này không bao gồm MySQL nghiệp vụ Vynx. Không có đường FK trực tiếp từ database
AI sang MySQL; liên kết nghiệp vụ đi qua backend/API.

## 6. Mô hình triển khai

```mermaid
flowchart LR
    Browser[Trình duyệt khách]
    Operator[Người quản trị AI]
    subgraph Azure[Server website Vynx]
        Site[Web server và PHP]
        MySQL[(MySQL nghiệp vụ)]
        Task[Scheduled task catalog]
        Site --> MySQL
        Site --> Task
    end
    subgraph AWS[Server MeowBibi]
        Web[Web container - Nginx và dashboard]
        API[Backend container - FastAPI]
        AppData[(Volume SQLite / dữ liệu ứng dụng)]
        Redis[Redis container]
        Qdrant[Qdrant container]
        Embed[Local embedding container]
        Crawl[Crawler container]
        Receiver[Receiver catalog giới hạn tài nguyên]
        Catalog[File catalog ngoài webroot]
        Web --> API
        API --> AppData
        API --> Redis
        API --> Qdrant
        API --> Embed
        API --> Crawl
        Receiver --> Catalog
        Catalog -->|Mount chỉ đọc| API
    end
    Browser -->|HTTPS| Site
    Operator -->|Truy cập quản trị được bảo vệ| Web
    Site -->|Server-to-server qua Tailscale| Web
    Task -->|SSH chỉ nhận catalog| Receiver
    API -->|API model| Provider[LLM provider]
```

Không đưa IP nội bộ, khóa truy cập hoặc giá trị secret vào sơ đồ. Receiver là
container ngắn hạn theo lượt đồng bộ, không phải container ứng dụng thứ bảy luôn chạy.
Các volume được giữ khi thay image; đổi tên repository không phải đổi tên volume.

## 7. Trình tự đồng bộ catalog

```mermaid
sequenceDiagram
    participant T as Scheduled task Vynx
    participant E as Public exporter
    participant R as Receiver
    participant F as File catalog
    participant A as API worker
    T->>E: Yêu cầu dữ liệu public, không tự bật provider read
    E-->>T: Snapshot có binding, revision và timestamp
    T->>R: Gửi bằng SSH key bị giới hạn lệnh
    R->>R: Giữ khóa, kiểm schema, scope, TTL và thứ tự
    alt Snapshot hợp lệ
        R->>R: Ghi staging private và xác minh
        R->>F: Publish nguyên tử, giữ đúng group-read
        R-->>T: ACK đúng revision và số gói
    else Snapshot không hợp lệ
        R-->>T: Từ chối, không thay file đang có
    end
    A->>F: Đọc khi câu hỏi cần catalog
    A->>A: Kiểm lại agent/workspace và hạn dùng
    alt Bản tin còn hiệu lực
        A->>A: Chuẩn bị context tham khảo
    else Không có bản hợp lệ
        A->>A: Không sử dụng bản cũ làm nguồn giá hiện hành
    end
```

ACK thành công không chứng minh model đã dùng đúng dữ liệu. Cần kiểm quyền worker,
đọc sau lần thay file tiếp theo và kiểm thử câu trả lời qua luồng website.

## Cách đưa vào báo cáo

Các khối Mermaid có thể được hiển thị bằng công cụ hỗ trợ Mermaid rồi xuất ảnh/SVG
để chèn vào Word. Giữ caption, tên tác nhân, ranh giới dữ liệu và chú thích phạm vi.
Không biến sơ đồ thiết kế thành bằng chứng một chức năng đã nghiệm thu.

Quy ước ký hiệu ERD tham chiếu [tài liệu Mermaid](https://mermaid.js.org/syntax/entityRelationshipDiagram.html).
Các quan hệ và tên trường được đối chiếu source; hình vẽ không thay thế schema đầy đủ.
