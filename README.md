# Bot-MeowBibi

Trợ lý AI hỗ trợ khách hàng cho **VYNXCLOUD**, phát triển trên nền tảng mã nguồn mở
[Basjoo](https://github.com/haoyiyin/basjoo). Đây là repository của nhánh tích hợp
và tùy chỉnh, không phải một hệ thống AI được viết hoàn toàn từ đầu.

**Đề tài:** Xây dựng website thương mại điện tử cung cấp dịch vụ Cloud VPS có trợ lý
thông minh hỗ trợ tư vấn khách hàng và quản lý vận hành dịch vụ.

Tên repository là Bot-MeowBibi. Tài khoản bot hiển thị trên Vynx, tên package,
Compose project và volume Basjoo được giữ nguyên để bảo toàn tương thích/dữ liệu.

## Trạng thái

Mốc đối chiếu: **02/12/2026**. Các kết quả dưới đây là kết quả của những đợt kiểm thử
đã ghi nhận, không tự chứng minh một bản clone mới đã được cấu hình hoặc nghiệm thu.

| Chức năng | Hiện trạng |
| --- | --- |
| Chat hỗ trợ Vynx qua PHP bridge | Đã triển khai, được kiểm thử qua website |
| Hội thoại Việt/Anh, link có nhãn, tiếp nối ngữ cảnh | Đã tùy chỉnh và kiểm thử trong phạm vi hỗ trợ khách |
| Tên gói, giá tham khảo, chu kỳ, cấu hình, DEMO/thật, tồn kho | Có nguồn catalog được backend kiểm chứng |
| Đồng bộ catalog giữa hai server | Chu kỳ 2 phút, bản tin có hiệu lực tối đa 300 giây |
| Dashboard, workspace, knowledge base, RAG, SSE, human takeover | Năng lực kế thừa Basjoo; không đồng nghĩa mọi luồng đã nghiệm thu trên Vynx |
| Tiếng Việt/Anh và hiển thị thời gian Việt Nam | Có phần tùy chỉnh giao diện và regression tests |
| Tra cứu VPS riêng của khách, báo cáo admin qua Function Calling | Chưa kích hoạt trong bản chat Basjoo hiện hành |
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

## Công nghệ

| Phần | Công nghệ |
| --- | --- |
| Backend AI | Python, FastAPI, SQLAlchemy async, aiosqlite |
| Dashboard | React, TypeScript, Vite; thư mục `frontend-nextjs` là tên kế thừa |
| Widget nhúng | TypeScript, esbuild |
| Dữ liệu AI / vector / cache | SQLite / Qdrant / Redis |
| Thu thập tài liệu | Dịch vụ crawl4ai kế thừa, thư mục `scrapling-service` |
| Triển khai | Docker Compose, Nginx; kết nối server qua Tailscale |
| Website nghiệp vụ | PHP + MySQL trong repository Vynx riêng |

## Thư mục chính

| Đường dẫn | Vai trò |
| --- | --- |
| `backend/api/v1/endpoints.py` | Chuẩn bị lượt chat và hai transport chat/SSE |
| `backend/services/reply_guidance.py` | Chính sách trả lời, truy vấn tiếp nối và ranh giới dữ liệu |
| `backend/services/vynx_catalog.py` | Schema, kiểm tra và tạo context catalog |
| `backend/services/vynx_navigation.py` | Shortcut, kiểm liên kết và xử lý câu trả lời |
| `frontend-nextjs/` | Dashboard quản trị Basjoo được tùy chỉnh |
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
- [Cập nhật báo cáo từ Meow-AI sang Bot-MeowBibi](docs/BAO_CAO_CAP_NHAT.md).
- [Lộ trình hiện hành](docs/VYNX_MEOW_AI_UPGRADE_PLAN.md).
- [Tiến trình triển khai](deploy/trial/PROGRESS.md).
- [Tài liệu Basjoo gốc](README.upstream.md).

## Bảo mật và ghi nhận nguồn

Không commit `.env`, API key, private key, dữ liệu khách hàng, database, chat thật,
volume, bản backup hoặc artifact triển khai. Chỉ mẫu cấu hình không bí mật được đưa lên Git.
Kiểm tra publication theo pattern không thay thế hoàn toàn review thủ công.

Giữ nguyên [MIT License](LICENSE), copyright tác giả Basjoo và lịch sử upstream.
Phần đóng góp của nhánh này là tích hợp Vynx, đồng bộ catalog có kiểm soát, điều hướng,
chính sách hội thoại, bản địa hóa, kiểm thử và quy trình phát hành tương ứng.
