# Bot-MeowBibi

**Bot-MeowBibi** là phân hệ trợ lý thông minh của **VYNXCLOUD**, tiếp nhận câu hỏi,
tư vấn dịch vụ Cloud VPS/Hosting, hướng dẫn thao tác và cung cấp thông tin có căn cứ
ngay trong khung chat hỗ trợ của website.

**Đề tài:** Xây dựng website thương mại điện tử cung cấp dịch vụ Cloud VPS có trợ lý
thông minh hỗ trợ tư vấn khách hàng và quản lý vận hành dịch vụ.

Phân hệ gồm backend hội thoại, dashboard quản trị AI, kho tri thức, bộ tiếp nhận
catalog và các thành phần liên kết với Vynx. Tài khoản bot trên website có danh tính
hiển thị riêng; tên repository không tự thay đổi tên tài khoản hoặc cấu hình vận hành.

## Mục lục báo cáo

| Nội dung cần trình bày | Tài liệu |
| --- | --- |
| Mục tiêu, vai trò, kiến trúc và công nghệ | README này và [kiến trúc hệ thống](docs/BOT_MEOWBIBI_ARCHITECTURE.md) |
| Chức năng, tác nhân, tiền điều kiện, xử lý và kết quả | [Đặc tả chức năng](docs/MEOWBIBI_FUNCTIONAL_SPEC.md) |
| Use case, activity, sequence, dữ liệu và triển khai | [Bộ sơ đồ hoạt động](docs/MEOWBIBI_DIAGRAMS.md) |
| Phạm vi đã nghiệm thu, giới hạn và hướng phát triển | Các bảng hiện trạng và [lộ trình](docs/VYNX_MEOW_AI_UPGRADE_PLAN.md) |
| Đối chiếu nội dung báo cáo phiên bản trước | [Hướng dẫn cập nhật báo cáo](docs/BAO_CAO_CAP_NHAT.md) |

## Trạng thái

Mốc đối chiếu: **02/12/2026**. Các kết quả dưới đây là kết quả của những đợt kiểm thử
đã ghi nhận, không tự chứng minh một bản clone mới đã được cấu hình hoặc nghiệm thu.

| Chức năng | Hiện trạng |
| --- | --- |
| Chat hỗ trợ Vynx qua PHP bridge | Đã triển khai, được kiểm thử qua website |
| Hội thoại Việt/Anh, link có nhãn, tiếp nối ngữ cảnh | Đã tùy chỉnh và kiểm thử trong phạm vi hỗ trợ khách |
| Tên gói, giá tham khảo, chu kỳ, cấu hình, DEMO/thật, tồn kho | Có nguồn catalog được backend kiểm chứng |
| Đồng bộ catalog giữa hai server | Chu kỳ 2 phút, bản tin có hiệu lực tối đa 300 giây |
| Dashboard, workspace, knowledge base, RAG, SSE, human takeover | Có trong hệ thống; không đồng nghĩa mọi luồng đã nghiệm thu trên Vynx |
| Tiếng Việt/Anh và hiển thị thời gian Việt Nam | Có phần tùy chỉnh giao diện và regression tests |
| Tra cứu VPS riêng của khách, báo cáo admin qua Function Calling | Chưa kích hoạt trong bản chat hiện hành |
| Restart/stop/reinstall, thêm/sửa/xóa dịch vụ, tài chính tự động | Chưa bật cho bot |

Catalog hiện không tự cấp quyền gọi nhà cung cấp thật. Khi chuyển chế độ kinh doanh
sang provider/live, phải kiểm tra lại adapter, quyền đọc và phát hành có kiểm thử;
không chỉ thay nhãn DEMO. Snapshot giá không phải xác nhận thanh toán hay cam kết cấp dịch vụ.

## Kiến trúc

```mermaid
flowchart LR
    Customer[Khách hàng] --> Vynx[Vynx PHP - Azure]
    Vynx --> Business[(MySQL nghiệp vụ)]
    Vynx -->|Server-to-server qua Tailscale| API[Bot-MeowBibi - FastAPI - AWS]
    Console[Dashboard React / Vite] --> API
    API --> Model[Gemini / provider được cấu hình]
    API --> AppDB[(SQLite ứng dụng AI)]
    API --> Search[Retrieval / knowledge base]
    Search --> Vectors[(Qdrant)]
    Search --> Embedding[Embedding provider]
    API --> Redis[Redis - cache / rate limit]
    Vynx --> Export[Exporter catalog public]
    Export -->|SSH key giới hạn lệnh| Receiver[Receiver - kiểm schema và thời hạn]
    Receiver --> Snapshot[JSON ngoài webroot]
    Snapshot -->|Mount chỉ đọc| API
```

Vynx quản lý xác thực, quyền, dữ liệu nghiệp vụ và ca trực. Bot xử lý hội thoại,
truy xuất nguồn được cấp và tạo câu trả lời. **LLM không phải nơi quyết định quyền.**

## Hoạt động của một lượt hỗ trợ

1. Khách gửi tin; Vynx kiểm tra phiên, CSRF, visit và người đang phụ trách hỗ trợ.
2. Vynx lưu tin và trả trạng thái cho giao diện. Khi đến lượt AI, giao diện yêu cầu
   câu trả lời riêng; backend giữ job để tránh xử lý trùng.
3. Bridge ánh xạ danh tính/phiên sang định danh hội thoại AI và gửi yêu cầu server-to-server.
   Cookie, mật khẩu và thông tin xác thực của Vynx không được đưa vào câu hỏi cho model.
4. MeowBibi kiểm tra agent/phiên, lấy lịch sử đúng khách, tìm kiến thức liên quan và
   đọc catalog còn hiệu lực nếu câu hỏi cần gói/giá/cấu hình.
5. Model sinh câu trả lời. Backend kiểm liên kết và hiệu lực nguồn; PHP kiểm lại job,
   visit và ca trực trước khi phát tin dưới danh tính bot.

Nhánh nhân viên trực không bị ép chuyển sang AI. Không có dữ liệu kiểm chứng thì
bot phải nói rõ giới hạn, không tự xác nhận đơn đã thanh toán hoặc VPS đã được sửa.
Chi tiết và các nhánh lỗi nằm trong [đặc tả xử lý](docs/MEOWBIBI_FUNCTIONAL_SPEC.md).

## Công nghệ

| Phần | Công nghệ |
| --- | --- |
| Backend AI | Python, FastAPI, SQLAlchemy async, aiosqlite |
| Dashboard | React, TypeScript, Vite; tên thư mục kỹ thuật là `frontend-nextjs` |
| Widget nhúng | TypeScript, esbuild |
| Dữ liệu AI / vector / cache | SQLite / Qdrant / Redis |
| Thu thập tài liệu | Dịch vụ crawl4ai, thư mục `scrapling-service` |
| Triển khai | Docker Compose, Nginx; kết nối server qua Tailscale |
| Website nghiệp vụ | PHP + MySQL trong repository Vynx riêng |

## Thư mục chính

| Đường dẫn | Vai trò |
| --- | --- |
| `backend/api/v1/endpoints.py` | Chuẩn bị lượt chat và hai transport chat/SSE |
| `backend/services/reply_guidance.py` | Chính sách trả lời, truy vấn tiếp nối và ranh giới dữ liệu |
| `backend/services/vynx_catalog.py` | Schema, kiểm tra và tạo context catalog |
| `backend/services/vynx_navigation.py` | Shortcut, kiểm liên kết và xử lý câu trả lời |
| `frontend-nextjs/` | Dashboard quản trị MeowBibi |
| `widget/` | Widget nhúng và bản địa hóa |
| `deploy/trial/` | Nguồn đồng bộ và script vận hành theo từng đợt |
| `docs/` | Kiến trúc, hướng dẫn báo cáo và lộ trình hiện hành |

`deploy/trial` vẫn là tên thư mục lịch sử. Một số script là hồ sơ của release cũ,
phụ thuộc manifest/approval/image ngoài Git. **Không chạy chúng hàng loạt trên server.**

## Chạy ở môi trường phát triển

Cần Git và Docker Engine/Desktop có Compose. Đọc cấu hình, dung lượng và cổng trước
khi build; không dùng các bước này như lệnh nâng cấp production hiện có.

```sh
git clone https://github.com/EmBeHocCode/Bot-MeowBibi.git
cd Bot-MeowBibi
```

Tạo `.env` từ `.env.example` ở máy phát triển và cấu hình giá trị riêng. Không đưa file
này vào Git. Sau khi kiểm tra cấu hình, có thể dùng project name riêng để tách volume:

```sh
docker compose -p meowbibi-local --profile dev up -d --build
```

Không đổi tên project/volume của bản đang chạy để áp dụng tên repository mới.
Bản clone không có tài khoản, API key, database, knowledge đã nạp hoặc cấu hình Vynx.
Cần cấu hình agent/provider và tích hợp Vynx riêng; source PHP của toàn website không nằm ở đây.

## Kiểm thử

### Kiến Thức Quản Trị (Đã Phát Hành Phạm Vi Hướng Dẫn)

Đợt 02/12 đối chiếu 43 trang, 15 controller và 64 route quản trị; tuyển chọn
35 mục hướng dẫn chỉ đọc từ 41 nhóm chức năng. Nội dung lọc theo quyền hiện tại,
chỉ dẫn trang xem và bước kiểm tra, không cấp quyền thao tác cho model. Bộ tài liệu
quản trị tách khỏi hỗ trợ công khai, không chứa dữ liệu khách hoặc báo cáo tài chính.

Đã có cơ chế xác minh lại hash nguồn và gia hạn tài liệu đã duyệt tối đa 48 giờ.
Nguồn thay đổi chuyển sang chờ rà soát, không tự học từ chat hay tự duyệt nội dung.
Đây là cập nhật tài liệu có kiểm soát, **không phải huấn luyện lại Gemini**.

**Đã áp dụng trên Azure ngày 02/12/2026:** bốn file PHP của release
`0a0de758576dfc6b`, qua SCP và script riêng được kiểm hash. Dry-run xác minh
106 nguồn với `writes=0`; kiểm tra source đang chạy đạt 74 ca giả lập, không dùng
DB thật/model. Không restart hoặc đổi DB, key hay proxy. Chưa nghiệm thu hội thoại
đăng nhập qua trình duyệt trong đợt này.

Task `VynxAdminReferenceRefresh` chạy khoảng **03:15 giờ Việt Nam hằng ngày**,
giới hạn PHP 16 MiB/60 giây/một phiên, đã chạy thử thành công. Nó chỉ gia hạn khi
nguồn đã duyệt còn khớp; nguồn thay đổi chờ rà soát, không tự xuất dữ liệu mới.
Rollback cần tắt riêng task này, vô hiệu cấu hình mới và khôi phục hai file gốc
từ backup có hash. Không xóa DB hoặc các phiên chat.

Hướng dẫn được PHP cPanel trả trực tiếp trước bridge Meow-AI cũ; **không phải
chuyển toàn cPanel sang MeowBibi/P3**. Tra cứu số liệu thật P3, quản trị tự động
và workflow ghi dữ liệu vẫn chưa bật. Bản phát hành đã có
[deployment record phạm vi admin-guidance](https://github.com/EmBeHocCode/vynx/actions/runs/46923617215),
không phải xác nhận deploy toàn website. Tiến độ chi tiết: `deploy/trial/PROGRESS.md`.

### Tra cứu quản trị P3 (Local/Staging, Chưa Phát Hành)

MVP dùng Console Vynx hiện có và contract `POST /api/internal/vynx-read-chat`.
Chỉ có `get_monthly_sales`: số giao dịch/doanh số VPS live mua, gia hạn, nâng cấp
đã đối chiếu. Không phải lợi nhuận, nạp ví hoặc tổng doanh thu Commerce/Hosting.
Quyền `finance.view` do gateway PHP xác minh từ phiên và RBAC hiện hành; không
suy quyền từ role, user ID, lời nhắn, token dashboard hoặc integration token.

Endpoint staging mặc định tắt; `APP_ENV=production` luôn từ chối endpoint này. Cấu hình server riêng cần:

| Biến | Vai trò |
| --- | --- |
| `VYNX_ADMIN_READ_ENABLED=1`, `APP_ENV=test` hoặc `staging` | Mở đúng môi trường thử |
| `MEOW_STAGING_CHAT_KEY`, `MEOW_READ_S2S_KEY` | Hai secret riêng, 32–256 ký tự ASCII không khoảng trắng; khác nhau và khác khóa bridge/admin |
| `VYNX_READ_ORIGIN` | HTTPS origin Vynx cố định, được URL safety chấp nhận; không path/query/credentials/IP literal |
| `VYNX_ADMIN_READ_AGENT_ID`, `VYNX_ADMIN_READ_WORKSPACE_ID` | Agent Gemini đang hoạt động và workspace do server chọn; không sửa cấu hình agent support |

PHP vẫn dùng gateway/factory và các cờ staging đã có. Chưa thay route, proxy,
factory, grants hay cấu hình production. Callback cần DB fixture/staging riêng,
SELECT từng bảng được phép, kho vé ngoài webroot và HTTPS được hai backend nhận
diện đúng. Vé một lần, TTL 60 giây; mỗi lượt tối đa 45 giây, một lần chọn tool,
một lần đọc, không retry. Hai lượt đồng thời là giới hạn **mỗi process** của MVP.
Không lưu báo cáo vào memory/RAG/chat công khai; Console PHP giữ trách nhiệm
kiểm quyền lần cuối và lưu hội thoại riêng. Lịch sử riêng do PHP gửi vẫn có thể
chứa câu trả lời trước; snapshot mới không gửi lại cho model để diễn giải số liệu.

Kiểm thử liên thông cách ly, không gọi Gemini thật:

```sh
python -I deploy/trial/run-support-offline.py --vynx-fixture-root /path/to/vynx --php-binary /path/to/php tests/test_vynx_admin_read.py tests/test_vynx_admin_api.py tests/test_readonly_tool_selection.py tests/test_vynx_admin_php.py
```

Runner chỉ sao chép allowlist source/CLI PHP và dùng SQLite tạm. Không cung cấp hai
tham số PHP thì bài liên thông được **skip**, không được coi là pass.

Ngày 02/12/2026, P3 đã được nghiệm thu trên **stack AWS cách ly, dữ liệu giả**:
33 kiểm tra HTTPS ban đầu, 69 kiểm tra trạng thái/phân quyền bổ sung, 4 lượt
Gemini thật và giao diện desktop/mobile. Adapter trạng thái chỉ dành cho staging;
GET không cấp ticket hoặc gọi AI. Kết quả này không nghiệm thu dữ liệu, tài khoản
hoặc cấu hình production. P3 **chưa phát hành cho khách**. Không bật production
bằng cách đổi `APP_ENV` của website sang staging. Tiến trình và giới hạn còn lại
được ghi trong `deploy/trial/PROGRESS.md`; không chạy lại script live để lặp test.

Nhánh production riêng `/api/internal/vynx-production-read-chat` hiện là **code
chuẩn bị, chưa kích hoạt**: cần `VYNX_PRODUCTION_READ_ENABLED=1`, môi trường
`production`, cặp khóa `MEOW_PRODUCTION_CHAT_KEY` / `MEOW_PRODUCTION_READ_KEY`,
`VYNX_PRODUCTION_READ_ORIGIN` và agent/workspace riêng qua các biến
`VYNX_PRODUCTION_READ_AGENT_ID` / `VYNX_PRODUCTION_READ_WORKSPACE_ID`. Không dùng
khóa/endpoint staging. Azure thiếu RAM cho hai worker PHP nên chưa phát hành;
kiểm thử offline không thay thế nghiệm thu Windows/HTTPS/quyền DB thật.

### Theo Dõi Deployment

Kết nối cPanel cũ tới Meow-AI đã được khôi phục qua Tailscale ngày 02/12/2026,
giữ HTTPS và xác thực server-to-server. Kiểm tra capabilities đạt; đây không phải
bản phát hành công cụ P3/MeowBibi trên dữ liệu thật hoặc nghiệm thu hội thoại mới.

[Deployments](https://github.com/EmBeHocCode/Bot-MeowBibi/deployments) phân biệt
`production`/`staging`, SHA, phạm vi và kết quả từng release. Workflow
[Record verified deployment](https://github.com/EmBeHocCode/Bot-MeowBibi/actions/workflows/record-deployment.yml)
chỉ ghi nhận sau khi người triển khai đối chiếu manifest và health trên server;
không SSH, không tự deploy khi push, không giữ khóa VPS. Bản ghi thành công yêu
cầu SHA đầy đủ, checksum manifest và xác nhận `SERVER_VERIFIED`. Log workflow là
biên nhận của người vận hành, không phải một phép kiểm tra VPS tự động. Không tạo
lịch sử production cũ khi chưa xác minh được phiên bản thực tế.

### Bộ Kiểm Thử Hiện Có

Các lệnh sau dùng dependency đã cài ở môi trường phát triển:

```sh
node scripts/check-publication.mjs
cd frontend-nextjs
npm run typecheck
npm run test
```

Backend có runner cách ly source, database tạm và chặn mạng; gọi bằng Python của venv
đã cài `backend/requirements.txt`:

```sh
python -I deploy/trial/run-support-offline.py
```

Không chạy startup/migration, E2E tự dựng Docker, kiểm thử provider hay script deploy
chỉ để kiểm tra một bản commit. Live evaluation cần ngân sách và quyền riêng.

Mốc release catalog đã ghi nhận: **429 test backend được chọn**, **15 test quyền
catalog**, một lượt website và một lượt ASGI tiếp nối cùng phiên. Đây không phải số
test của toàn repository. Bộ kiểm thử frontend/widget và kiểm tra Git publication
được ghi riêng trong tiến trình công việc.

## Tài liệu báo cáo

- [Kiến trúc và luồng xử lý](docs/BOT_MEOWBIBI_ARCHITECTURE.md).
- [Đặc tả chức năng và kịch bản nghiệp vụ](docs/MEOWBIBI_FUNCTIONAL_SPEC.md).
- [Bộ sơ đồ hệ thống](docs/MEOWBIBI_DIAGRAMS.md).
- [Cập nhật báo cáo từ Meow-AI sang Bot-MeowBibi](docs/BAO_CAO_CAP_NHAT.md).
- [Lộ trình hiện hành](docs/VYNX_MEOW_AI_UPGRADE_PLAN.md).
- [Tiến trình triển khai](deploy/trial/PROGRESS.md).
- [Tài liệu Basjoo gốc](README.upstream.md).

## Bảo mật và ghi nhận nguồn

Không commit `.env`, API key, private key, dữ liệu khách hàng, database, chat thật,
volume, bản backup hoặc artifact triển khai. Chỉ mẫu cấu hình không bí mật được đưa lên Git.
Kiểm tra publication theo pattern không thay thế hoàn toàn review thủ công.

Giữ nguyên [MIT License](LICENSE), copyright tác giả Basjoo và lịch sử upstream.
Các chức năng và kết quả kỹ thuật của MeowBibi được mô tả trong bộ tài liệu phía trên.
