# Cập nhật báo cáo đồ án: Meow-AI và Bot-MeowBibi

Mốc source và kết quả mô tả: 02/12/2026. Tài liệu này là hướng dẫn và nội dung nền;
chưa sửa bản Word/PDF cũ vì bản báo cáo đó chưa được cung cấp trong task hiện tại.

## 1. Có cần sửa báo cáo cũ không?

**Có, cần cập nhật các phần phụ thuộc kiến trúc và kết quả triển khai.** Không cần
viết lại toàn bộ phần lý do chọn đề tài, yêu cầu khách hàng hoặc nghiệp vụ Vynx còn đúng.
Không chỉ tìm/thay tên Meow-AI thành MeowBibi trong toàn báo cáo.

| Nội dung cũ | Cách cập nhật |
| --- | --- |
| Mục tiêu website Cloud VPS và trợ lý thông minh | Giữ mục tiêu, đối chiếu lại phạm vi nghiệm thu |
| Bun + TypeScript + Hono là backend bot hiện hành | Trình bày là phương án/phiên bản Meow-AI trước; backend đang tích hợp là Python + FastAPI trên Basjoo |
| Dashboard Next.js | Dashboard hiện tại là React + Vite; tên thư mục `frontend-nextjs` không chứng minh dùng Next.js |
| SQLite + Drizzle + sqlite-vec áp dụng cho bot đang chạy | Không áp sang Basjoo; mô tả SQLAlchemy/aiosqlite + SQLite, Qdrant và Redis đúng vai trò |
| Gemini/Groq fallback của Meow-AI cũ | Tách khỏi provider của agent Basjoo; không khẳng định Groq fallback đang hoạt động nếu chưa kiểm chứng |
| Sơ đồ tích hợp Vynx và cơ sở dữ liệu | Cập nhật PHP/MySQL nghiệp vụ, FastAPI/SQLite ứng dụng AI, Qdrant và bridge server-to-server |
| “Train AI tự động mỗi ngày” | Đổi thành cập nhật nguồn tài liệu/catalog; chưa huấn luyện lại trọng số model |
| Bot đã có toàn quyền CRUD/tài chính | Đổi thành hướng phát triển có kiểm soát; chưa bật trong bản hiện hành |
| Tỷ lệ phần trăm hoàn thành | Dùng checklist và bằng chứng nghiệm thu; không lấy tỷ lệ trình bày thay cho test |

## 2. Đoạn mô tả có thể sử dụng

Trong đề tài VYNXCLOUD, phân hệ trợ lý thông minh được tích hợp nhằm hỗ trợ khách
hàng tìm hiểu và lựa chọn dịch vụ Cloud VPS, hướng dẫn thao tác trên website và
giảm công việc lặp lại của bộ phận hỗ trợ. Phiên bản Bot-MeowBibi được xây dựng
bằng cách kế thừa nền tảng mã nguồn mở Basjoo và phát triển các thành phần tích hợp
phù hợp với hệ thống nghiệp vụ Vynx.

Website sử dụng PHP và MySQL để quản lý tài khoản, sản phẩm, đơn hàng và dịch vụ.
Backend trợ lý sử dụng Python/FastAPI, SQLite cho dữ liệu ứng dụng AI, Qdrant cho
truy xuất vector và Redis cho các nhu cầu cache/rate limiting của nền tảng.
Dashboard sử dụng React, TypeScript và Vite. Model ngôn ngữ được gọi thông qua
provider đã cấu hình; không thực hiện huấn luyện mô hình nền từ đầu.

Phần tùy chỉnh tập trung vào hội thoại Việt/Anh, điều hướng đúng chức năng,
khai thác catalog được backend xác minh, phân biệt DEMO với dịch vụ thật, kiểm
tra thời hạn dữ liệu và bảo vệ ranh giới giữa kiến thức công khai với dữ liệu riêng.
Tích hợp được phát hành theo từng phạm vi, có kiểm thử bằng fixture cách ly,
nghiệm thu giới hạn với model thật và đường rollback khi không đạt yêu cầu.

## 3. Phần kế thừa và phần đóng góp

| Nhóm | Nội dung |
| --- | --- |
| Basjoo kế thừa | FastAPI, dashboard, agent/workspace, knowledge base, RAG, widget, SSE, human takeover và nhiều module quản trị nền tảng |
| Tích hợp Vynx | Kết nối server-to-server, danh tính hiển thị bot, ca trực và chính sách giới hạn yêu cầu phía website; phần PHP nằm ở repository Vynx |
| Tùy chỉnh bot | Response guidance, truy vấn tiếp nối, kiểm liên kết, catalog validator/context, bản địa hóa Việt/Anh và thời gian chat |
| Đồng bộ/vận hành | Exporter/receiver nguồn public, giới hạn SSH, TTL/binding, publication nguyên tử, quyền đọc worker, release và rollback |
| Kiểm thử | Fixture tổng hợp, regression policy/link/catalog/identity, kiểm quyền file theo UID thực và nghiệm thu hội thoại có ngân sách |

Giữ MIT License và copyright của haoyiyin/Basjoo. Trong báo cáo cần ghi nguồn
repository nền tảng, mô tả phần sử dụng lại và chứng minh các thay đổi riêng; không
nhận toàn bộ nền tảng kế thừa là thành quả viết mới của nhóm.

## 4. Sơ đồ nên đưa vào báo cáo

Sử dụng sơ đồ kiến trúc và sequence diagram tại
[BOT_MEOWBIBI_ARCHITECTURE.md](BOT_MEOWBIBI_ARCHITECTURE.md), gồm:

1. Website PHP/MySQL, backend AI, provider, SQLite, Qdrant và Redis.
2. Luồng khách gửi tin, kiểm phiên/quyền/ca trực, lấy nguồn và trả lời.
3. Luồng đồng bộ catalog public giữa hai server và mount chỉ đọc.
4. Luồng quản trị/tool có xác nhận đặt trong mục thiết kế tương lai, chưa gắn nhãn đã triển khai.

Không đưa địa chỉ truy cập nội bộ, API key, private key, cookie hoặc cấu hình thực
vào hình. Database nghiệp vụ và database AI phải được vẽ thành hai thành phần riêng.

## 5. Kết quả và giới hạn cần ghi trung thực

| Bằng chứng đã ghi nhận | Ý nghĩa và giới hạn |
| --- | --- |
| 429 test backend được chọn | Regression cho phạm vi tích hợp, không phải toàn bộ test repository |
| 15 test quyền receiver | UID worker đọc được, không ghi được; user khác bị chặn; kiểm qua nhiều lần thay file |
| 1 lượt website + 1 lượt ASGI tiếp nối | Nghiệm thu giới hạn Việt/Anh, context, tên/giá/cấu hình, DEMO/tồn kho và link |
| Snapshot public cập nhật định kỳ | Bot dùng nguồn backend có thời hạn; không phải training trọng số |
| Backup và rollback | Các bản không đạt đã được quay về; không lấy health HTTP 200 thay cho nghiệm thu câu trả lời |

Phải ghi riêng test mock/offline, model thật, kiểm tra thủ công và chức năng chưa
chạy. Không đổi các con số này thành tỷ lệ đúng chung cho mọi cuộc hội thoại.
Lần commit mới có thể có thêm kiểm thử frontend/widget; ghi lệnh và kết quả riêng,
không cộng những lần chạy lặp của cùng test thành số kịch bản độc lập.

## 6. Phạm vi hoàn thiện đồ án được đề xuất

Phần đã phát hành tập trung vào tư vấn và hỗ trợ khách hàng. Để minh họa rõ hơn
“quản lý vận hành dịch vụ”, giai đoạn sau có thể bổ sung tra cứu VPS theo chủ tài
khoản, báo cáo quản trị theo quyền và một thao tác restart DEMO có xác nhận.

Các mục này cần hợp đồng backend, kiểm quyền/ownership, test chống truy cập chéo,
timeout và audit; không tự kích hoạt chỉ vì đã có source tool ở Meow-AI cũ.
Tài chính tự động, shell tự do, reinstall và xóa hàng loạt không nằm trong phạm vi
nghiệm thu hiện tại. Tiêu chí hoàn tất cuối cùng cần đối chiếu rubric của giảng viên.
