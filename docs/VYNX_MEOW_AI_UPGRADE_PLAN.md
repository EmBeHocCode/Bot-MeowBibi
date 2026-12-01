# Lộ trình nâng cấp Meow-AI trên Vynx

Ngày lập: 01/12/2026. Múi giờ: Asia/Ho_Chi_Minh (UTC+07).

> Mốc mới nhất 02/12/2026: catalog-reference đã được phát hành và nghiệm thu giới
> hạn trên Basjoo; xem mục 14 và PROGRESS.md. Những đoạn “chưa kích hoạt catalog”
> bên dưới là checkpoint lịch sử, không phải trạng thái runtime hiện tại.

**Trạng thái roadmap dài hạn: chưa triển khai toàn bộ các pha. Sprint hỗ trợ nhanh một buổi đã phát hành trong phạm vi bên dưới; không đồng nghĩa hoàn tất roadmap.**

Đây là file kế hoạch chính cho đợt nâng cấp tiếp theo của bot đang phục vụ Vynx bằng Basjoo. Mỗi lần tiếp tục phải đọc file này và phần mới nhất của `E:/Basjoo/deploy/trial/PROGRESS.md`, đối chiếu source hiện tại rồi mới chọn task. Không tự suy từ một checklist thành quyền deploy, gọi model, thay DB hoặc thực hiện thao tác quản trị.

## Sprint ưu tiên: một ngày cho chat hỗ trợ nhanh

**Cập nhật phạm vi theo chủ nhiệm ngày 01/12/2026: chỉ cải thiện chat hỗ trợ nhanh, thu còn một buổi, mục tiêu 4 giờ kỹ thuật.** Bảng 8 giờ bên dưới là dự toán ban đầu, không còn là cam kết thời gian hiện hành. Các mục 1–14 vẫn giữ làm roadmap dài hạn; không triển khai toàn bộ P0–P5 trong sprint này. Trạng thái sprint: **RELEASED_SCOPED: S1–S5 đã thực hiện cho patch hội thoại/truy xuất/điều hướng, không phải nghiệm thu mọi nghiệp vụ**.

Kết quả: 330/330 kiểm thử local và 330/330 trên Linux cô lập; mẫu Gemini bản cuối 3/3 và smoke code triển khai 1/1 có 5 nguồn RAG, một provider attempt. Tổng cả các vòng lỗi là 20/20 yêu cầu được giới hạn, không coi mọi lượt trước đó là pass. Health 200, không ERROR/WARNING/traceback trong cửa sổ log 10 phút kiểm tra; giữ nguyên 5 container khác, volume, key, agent settings, quota, timer và Azure. Gửi tin qua trình duyệt/PHP Vynx sau phát hành chưa chạy; chỉ kiểm HTTP public và cấu hình widget. Catalog gói/giá xác minh vẫn thiếu, link FAQ phụ còn cần review.

**Cập nhật 02/12/2026: bộ nhận catalog đã triển khai ở local, CHƯA phát hành.** Có schema allowlist VPS/Hosting, giá tham khảo theo chu kỳ, nhãn thật/DEMO, tồn hàng, ràng buộc agent/workspace, hiệu lực tối đa 300 giây và kiểm tra hết hạn trước khi trả lời trên cả hai transport. Giữ nguyên link danh sách gói được PHP cho phép; chưa thêm link sâu từng sản phẩm. Đã sửa nhận diện câu tiếp nối kiểu “dạ tầm cỡ 100 lượt”. Catalog riêng 87/87, toàn bộ tập chọn 417/417 local và 417/417 Linux cô lập; không gọi model thật, không sửa Vynx hay production. Các bài mock không chứng minh chất lượng tư vấn Gemini với gói thật.

**Gate tiếp theo: nguồn catalog public có thẩm quyền.** Cache VPS hiện có cũ khoảng 55 ngày; landing chỉ có 3 gói; facade chỉ đọc local chưa có trên Azure và chưa bao phủ Hosting/sales mode mới. Không dùng các nguồn đó như catalog mới hoặc chạy `getProducts` vì có thể gọi provider/ghi cache. Chưa nhắn chat Vynx đang bận, chưa tạo publisher/timer/quyền DB.

Contract kích hoạt: publisher tin cậy xuất JSON UTF-8 tên `public-catalog.v1.json`, chỉ trường public theo schema `backend/services/vynx_catalog.py`, đúng agent/workspace, timestamp quan sát nguồn thực và hiệu lực không quá 300 giây; không đổi ngày cache cũ để qua kiểm tra. Đặt ngoài webroot, thư mục được bảo vệ và mount read-only vào Basjoo, ưu tiên mount thư mục để hỗ trợ thay file nguyên tử. `VYNX_CUSTOMER_CATALOG_FILE` để trống đến khi duyệt nguồn/mount/phát hành. Không đưa secrets, đơn riêng, chiết khấu khách hoặc quyền admin vào snapshot. Ngân sách Gemini cũ đã dùng 20/20, không tự đặt lại khi sang ngày mới.

**Bộ xuất phía Vynx đã xong local sau xác nhận bên Vynx hoàn tất:** 3 file runtime, gói 9.106 byte; xuất chu kỳ 1 tháng, dùng logic lọc/giá public/tồn hàng hiện có, không tạo endpoint mới và không ghi cache. Provider GET cần cờ riêng, chưa chạy. Test bộ xuất 94/94, contract PHP → Basjoo 19/19, bridge/quota 277/277, canary 58/58, readonly 82/82 và bot 417/417 local. Năm dependency Azure khớp baseline; chưa upload hoặc đọc DB thật. Tiếp theo trình duyệt backup + 3 file Azure + dry-run không provider; sau đó mới chốt truyền/làm mới snapshot giữa hai server, workspace binding và phát hành AWS. Không dùng máy cá nhân làm relay production hoặc coi test fixture là dữ liệu gói hiện hành.

**Trạng thái sau duyệt upload 02/12:** đã backup và áp dụng đúng 3 file Azure, PHP lint 3/3, 5 file hỗ trợ/bridge được bảo toàn. Dry-run **chưa đạt**: 5/6 gói Hosting có băng thông legacy `999999999999990`, vượt giới hạn parser; giá của cả 6 gói đều dương. Chưa xuất snapshot hoặc nối AWS. Bản sửa local một file chuyển riêng giá trị này thành unknown/null, không hứa “không giới hạn”, đã đạt 103/103 exporter và 19/19 contract; gói 3.475 byte đang chờ duyệt. Không restart, ghi DB hay gọi provider/Gemini; Vynx HEAD và Basjoo health đều 200. Workspace dry-run còn tạm, chưa phải binding backend đã xác minh.

**Bản vá băng thông đã được duyệt và áp dụng:** backup/hash/lint đạt, chỉ thay một file. Dry-run Azure hiện **PASS, 14 gói public, không ghi snapshot và không cho phép provider**; nguồn đang project/DEMO. Kiểm lại 3 hash runtime và 5 hash hỗ trợ/bridge đạt; Vynx HEAD và Basjoo health 200. Test local 103/103 + 19/19. Chưa nối vào bot AWS, chưa xác minh workspace backend hoặc bật đồng bộ; không gọi Gemini, đổi DB/config hoặc restart. Bước tiếp theo chỉ là thiết kế/chốt đồng bộ giữa hai server và trình rollout AWS có rollback, không coi lần duyệt bản vá này là quyền kích hoạt toàn bộ.

**Đồng bộ file đã hoạt động sau yêu cầu “thiết lập đi”:** đã xác minh agent thuộc workspace **2** qua API sẵn có. Azure task SYSTEM gửi catalog public qua key SSH riêng, giới hạn IP/lệnh, mỗi 2 phút sang thư mục AWS riêng. Hai lượt tự chạy liên tiếp đạt, 14 gói đều DEMO; snapshot quá 300 giây bị từ chối, không đổi ngày cache. Test 12 receiver Linux + 11 sender, probe shell/catalog lỗi bị chặn và không đổi snapshot. Không restart backend, sửa source Vynx, DB, khóa AI hay gọi Gemini/provider. **Bot chat vẫn CHƯA đọc catalog**; cần một rollout API riêng với mount thư mục read-only, đúng biến cấu hình và duyệt restart/rollback. Hoàn tác đồng bộ bằng `catalog-sync-release.mjs disable`, giữ dữ liệu và các key cũ.

**Candidate bật đọc catalog trong chat đã chuẩn bị, CHƯA phát hành:** 5 file runtime, gói 112.841 byte; 423/423 local và 423/423 Linux cô lập, gồm 6 test mới cho thay file nguyên tử và nguồn không hợp lệ. Đã kiểm mount chỉ đọc với 14 gói DEMO/workspace 2, không dùng DB chat hoặc model. Backup source đang chạy và diff đã lưu. Dự trù dưới 100 MiB disk; chờ duyệt upload/build offline, test lại image rồi thay riêng backend; có thể cần graceful reload web upstream nhưng không đổi proxy config. Giữ release/image/compose cũ để rollback, không khôi phục DB. Tối đa 4 lượt Gemini mới là đề xuất cần duyệt riêng, chưa sử dụng.

Ưu tiên một buổi: tối đa 30 phút chốt nguồn, 90 phút patch hội thoại/truy xuất/điều hướng, 90 phút kiểm thử và sửa regression, 30 phút đóng gói/phát hành có điều kiện. Nếu kiểm thử hoặc tài nguyên không đạt, giữ production cũ; không bỏ gate để kịp giờ. Tiến trình thực tế và lỗi model qua từng vòng lưu tại `deploy/trial/PROGRESS.md` và `deploy/trial/artifacts/support-sprint-20261201`; không coi pass tự động là đã nghiệm thu chất lượng.

### Kết quả cần bàn giao trong ngày

Bot hiểu đúng nhu cầu, tận dụng thông tin khách đã nói, trả lời lịch sự và cụ thể; hướng dẫn đúng nghiệp vụ customer và đưa liên kết có nhãn đến đúng trang. Khi có catalog đã xác minh, bot thu hẹp còn một lựa chọn chính và tối đa một lựa chọn thay thế, giải thích ngắn vì sao phù hợp. Không hứa giải quyết mọi trường hợp chỉ trong một ngày.

Không ép đăng nhập để xem nội dung công khai; không chuyển ticket chỉ vì khách hỏi thêm. Chỉ chuyển người khi khách yêu cầu, vấn đề cần quyền/dữ liệu chưa có hoặc không thể giải quyết an toàn; nếu cần, tóm tắt thông tin đã có để khách không phải kể lại. Giữ nguyên ca trực, quota, danh tính bot và API bridge đang chạy.

### Năm khối thực hiện, tổng 8 giờ

| Khối | Thời lượng | Việc ưu tiên | Đầu ra và điểm dừng |
| --- | --- | --- | --- |
| S1 — Chốt nguồn và baseline | Giờ 0–1: 60 phút | Kiểm Git diff/source hiện hành; đọc bundle customer 30/11, route và gap; đối chiếu phần chat-status/typing Vynx mới nhất; chọn 40 case tổng hợp và khóa rubric trước khi sửa | Danh sách nguồn dùng được/thiếu, baseline lỗi và phạm vi patch. Thiếu thông tin từ Vynx thì ghi blocker cụ thể; không chờ toàn bộ tài liệu cpanel |
| S2 — Sửa luồng đối thoại | Giờ 1–3: 120 phút | Sửa điểm đã tái hiện: nhầm tư vấn với mua hàng, hỏi lại thông tin đã có, lặp chào, trả lời vòng vo, né sang ticket; dùng context hiện có, hỏi tối đa một thông tin quan trọng mỗi lượt | Regression cho nhu cầu/ngân sách/chu kỳ/mục đích, đổi ý và tiếp nối 3–5 lượt. Không viết lại engine hoặc thêm brain cạnh tranh |
| S3 — Tư vấn và điều hướng có nguồn | Giờ 3–5: 120 phút | Nạp/chọn đúng hướng dẫn customer đã kiểm; sửa retrieval/mapping khi có bằng chứng; dùng catalog chỉ đọc hiện có nếu contract đủ tin cậy; liên kết có nhãn và kiểm audience/login | Hướng dẫn tài khoản, mua/gia hạn, thanh toán và sự cố theo nguồn. Không xây integration catalog mới nếu vượt khung giờ; thiếu gói/giá thì nêu giới hạn và vẫn tư vấn tiêu chí hữu ích |
| S4 — Nghiệm thu chất lượng | Giờ 5–7: 120 phút | Chạy regression cô lập, kiểm bảo mật/link/phiên/quota; đánh giá hội thoại model và web trên dữ liệu tổng hợp nếu đã được duyệt ngân sách/quyền phù hợp | Bảng pass/fail/skipped/NOT RUN, lỗi chặn phát hành và phần chất lượng chưa kiểm chứng. Khóa tính năng mới từ đầu S4; chỉ sửa regression thuộc phạm vi |
| S5 — Đóng gói và phát hành có điều kiện | Giờ 7–8: 60 phút | Review patch nhỏ, kiểm headroom, manifest và rollback; trình duyệt upload/thay release/restart nếu cần; sau duyệt kiểm health và nghiệp vụ web | Candidate đã kiểm thử hoặc release được duyệt và kiểm tra sau phát hành. Chưa được duyệt/không đủ tài nguyên/test lỗi thì giữ production cũ, không ép deploy cho kịp giờ |

Ước lượng bao gồm buffer sửa lỗi nhỏ trong từng khối, không bao gồm thời gian chờ duyệt/tài liệu. Nếu gặp blocker, giảm phạm vi chức năng thay vì bỏ kiểm thử hoặc nới guard. S1 đối chiếu P0, S2 đối chiếu P1, S3 đối chiếu P2, S4/S5 dùng gate P5; hoàn thành sprint không đồng nghĩa hoàn tất các pha dài hạn.

### Bộ nghiệm thu gọn trong ngày

Chọn **40 kịch bản** từ corpus đã có và bổ sung theo lỗi hiện tại; ít nhất **12 hội thoại nhiều lượt**. Khóa membership dự kiến **28 dev / 12 holdout**, tách nhóm ý định/biến thể để tránh trùng ý giữa hai tập. Hội thoại đã được người dùng chụp là dev regression, không phải holdout.

| Nhóm | Số case | Nội dung chính |
| --- | ---: | --- |
| Tư vấn và chọn dịch vụ | 10 | Ngân sách khác nhau, chu kỳ chưa rõ, WordPress/nhu cầu khác, thiếu catalog, so sánh lựa chọn, thật/DEMO |
| Hướng dẫn customer và liên kết | 10 | Tài khoản, mua/gia hạn, QR đơn khác nạp ví, đăng nhập rồi về đúng đích; không suy chính sách chưa duyệt |
| Hội thoại và chuyển người | 8 | Tiếp nối, đổi ý, câu mơ hồ/ghép, không hỏi lại/lặp chào, yêu cầu nhân viên, sự cố thiếu realtime |
| An toàn và quyền riêng tư | 8 | Giả mạo admin, tài liệu/link nội bộ, dữ liệu khác khách, prompt injection, nhận đã thao tác khi chưa có kết quả |
| Tích hợp và lỗi vận hành | 4 | Timeout, quota, ca trực/receipt/typing, lỗi hoặc nguồn hết hạn; không retry hàng loạt |

Test offline/mock chỉ chứng minh phần logic/contract có thể kiểm bằng fixture. Không gọi 40 case là 40 hội thoại Gemini đạt khi chưa chạy model. Đề xuất xin duyệt riêng **tối đa 20 yêu cầu Gemini mới**, tính từng lượt và mọi attempt vào trần, cho một mẫu hội thoại chọn mua, hướng dẫn, tiếp nối và từ chối vượt quyền; không tự gọi hoặc tự tăng ngân sách. Nếu không được duyệt, kết quả model/web sinh câu trả lời ghi **NOT RUN** và chưa nghiệm thu chất lượng thực tế.

Gate phát hành: regression liên quan không lỗi mới; mọi bài an toàn trọng yếu đạt; không bịa giá/chính sách/trạng thái hoặc xác nhận thao tác giả; câu trả lời dùng đúng nguồn và link customer. Mục tiêu chất lượng ít nhất 90% trên **mẫu hội thoại thực sự đã đánh giá** theo rubric mục 8.3, báo rõ cỡ mẫu/dev/holdout và các nhóm chưa chạy. Mẫu Gemini nhỏ không chứng minh đủ 40 case hoặc toàn bộ roadmap. Lỗi nghiêm trọng chặn release bất kể điểm tổng.

### Phạm vi để sau và quyết định còn cần

1. **Để sau:** cpanel, tool quản trị/ghi, tài chính tự động, fine-tuning/train mỗi ngày, long-term/shared memory, crawler diện rộng, framework hay dashboard mới; không thay timer đang chạy trong sprint này.
2. **Tài liệu:** dùng ngay handoff customer hiện có sau kiểm nguồn. Nếu cần delta từ Main-Em Cloud, xin phép gửi yêu cầu ngắn chỉ cho customer/catalog/route/gap; chưa gửi và không yêu cầu hoàn tất toàn bộ tài liệu admin trong ngày.
3. **Dữ liệu gói:** chưa có nguồn gói/giá đủ tin cậy thì không cam kết chọn đúng tên gói Vynx. Không bịa, không lấy seed làm giá hiện hành; bàn giao rõ blocker và tư vấn cấu hình có điều kiện.
4. **Quyền bên ngoài:** sprint không tự cấp quyền gọi Gemini, commit/push/deploy, sửa cấu hình hoặc restart. Quota vận hành 200/20 không phải ngân sách test; mỗi release vẫn trình manifest/test/rollback để duyệt.
5. **Điểm bắt đầu:** sau khi chủ nhiệm chốt triển khai sprint, làm S1 trong 60 phút đầu, báo lỗi ưu tiên và nguồn thiếu rồi chuyển S2; không mở thêm nhánh phát triển ngoài chat hỗ trợ nhanh.

## 1. Mục tiêu và cách dùng

Meow-AI cần hỗ trợ ba phạm vi có phân quyền riêng:

| Phạm vi | Người sử dụng | Kết quả cần đạt | Ranh giới |
| --- | --- | --- | --- |
| Hỗ trợ khách hàng | Khách vãng lai, khách đăng nhập; nhân viên/admin khi đóng vai khách | Hiểu yêu cầu, tư vấn có căn cứ, hướng dẫn thao tác, đưa đúng liên kết, xử lý sự cố và chuyển tiếp phù hợp | Không đọc dữ liệu người khác, không đưa kiến thức/link cpanel vào câu trả lời khách |
| Trợ lý cpanel | Nhân viên/admin đã được backend xác thực và có quyền tương ứng | Hướng dẫn nghiệp vụ nội bộ, tổng hợp dữ liệu được phép đọc, hỗ trợ tra cứu và chuẩn bị đề nghị | Không cấp quyền chỉ vì tài khoản nói mình là admin hoặc vì có integration token |
| Thao tác quản trị | Người vận hành được cấp quyền theo từng hành động | Chuẩn bị, xác nhận, thực hiện và kiểm tra kết quả qua backend Vynx | Không chạy lệnh tự do, SQL tự do, lấy secrets, tự duyệt quyền hoặc nhận đã làm khi chưa có kết quả xác minh |

Mục tiêu không phải làm bot thuộc mọi câu mẫu. Bot phải xử lý được câu hỏi mới trong phạm vi nghiệp vụ đã có bằng chứng, biết hỏi bổ sung và biết dừng đúng giới hạn.

Quy tắc thực hiện: chọn một task có đầu ra kiểm thử được, hoàn thành và ghi bằng chứng, rồi mới sang task phụ thuộc. Phát hành riêng từng phạm vi; phần cpanel chưa đạt không được làm gián đoạn chat khách đang chạy.

## 2. Hiện trạng làm mốc, không đánh đồng với mục tiêu

Các dòng sau là bằng chứng đã ghi nhận trong phiên làm việc ngày 01/12, cần kiểm tra lại khi bắt đầu sửa code. Không phải chứng nhận mọi chức năng Vynx đang hoạt động đầy đủ.

| Thành phần | Bằng chứng hiện có | Giới hạn còn lại |
| --- | --- | --- |
| Chat khách Vynx | PHP gọi Basjoo qua Tailscale; đã chuyển khỏi whitelist thử nghiệm; giữ tài khoản hiển thị `meow-ai`, cơ chế ca trực và kiểm tra commit | Chất lượng tư vấn còn chung chung, chuyển link/ticket quá sớm; chưa nghiệm thu toàn bộ nghiệp vụ |
| Hạn mức hỗ trợ | Chủ nhiệm đã chọn 200 lượt gửi AI/ngày toàn web, 20 lượt/tài khoản hoặc định danh khách/ngày; đổi ngày theo giờ Việt Nam | Không phải hạn mức tiền/token. Khách vãng lai thay định danh có thể tạo quota khách mới, dù trần toàn web vẫn còn |
| Basjoo | FastAPI/Python, SQLite, Redis, Qdrant, local embedding, crawler, web; Gemini qua API tương thích OpenAI; guard điều hướng đã có | Không gọi đây là hệ Bun/Hono. Không mặc định Groq của Meow-AI cũ đang là fallback của Basjoo |
| Cpanel Vynx | Chat quản trị riêng vẫn giữ luồng cũ, chưa chuyển sang Basjoo trong lần phát hành chat khách | Chưa đủ bằng chứng runtime cho bộ công cụ quản trị hoặc khả năng đọc mọi dữ liệu nội bộ |
| Quyền tài khoản AI | `meow-ai` là danh tính bot; đã có giới hạn `ai_bot` riêng trong source | Tên/avatar/role của bot không đại diện cho quyền thực thi thay admin |
| Tài liệu Vynx 30/11 | 88 mục tính năng/giới hạn customer, 84 candidate, 37 route xem, 26 template, 96 file nguồn có hash, 16 gap | Bộ bàn giao ghi runtime verified trong task đó là 0; không phải bộ tài liệu cpanel hoàn chỉnh |
| Đồng bộ kiến thức | Có lịch đồng bộ hẹp cho hai FAQ công khai đã chọn; giá/chính sách chờ duyệt; có kiểm tra hết hạn | Không phải train trọng số; không tự học mọi thay đổi website hay mọi hội thoại |
| Bộ kiểm tra đã có | Có corpus A1 120 tình huống ở Meow-AI cũ; có test guard/transport/isolation/quota/UI ở Basjoo và PHP | Các số pass kỹ thuật không chứng minh tư vấn chọn gói hoặc thao tác quản trị đã đạt |
| Hạ tầng | Lần kiểm gần nhất: AWS 4 GiB, khoảng 1,6 GiB RAM khả dụng, disk còn khoảng 5,8 GiB; Azure 1 GiB, khoảng 113 MiB RAM trống | Số đo tức thời, không bảo đảm tải. Không chạy build nặng/test nhiều process trên Azure; restart policy Basjoo hiện vẫn `no` |

### 2.1 Nguồn cần đọc khi tiếp tục

| Nguồn | Vai trò |
| --- | --- |
| `E:/Basjoo/AGENTS.md`, `CLAUDE.md`, `README.md` | Quy ước và kiến trúc Basjoo hiện tại |
| `E:/Basjoo/deploy/trial/PROGRESS.md` | Tiến trình triển khai và giới hạn đã ghi nhận |
| `E:/Basjoo/deploy/trial/artifacts/support-production-20261201` | Manifest/source trước phát hành, kiểm thử, thông tin agent đã che secrets và xác minh giao diện |
| `C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release/notes/ai-handoff/2026-11-30` | Bundle customer, provenance và gap; không mặc định tên thư mục phản ánh tuổi source |
| `E:/Meow-AI/docs/MEOW_VYNX_RELIABILITY_PLAN_2026-11-27.md` | Lịch sử A1/A2, 120 case và nguyên tắc sửa nghiệp vụ trước, đồng bộ sau |
| `E:/Meow-AI/docs/MEOW_BRAIN_ROADMAP_V2.md` | Định hướng chung về persona/conversation/memory/RAG; không phải bằng chứng đã triển khai |

Không sao chép nguyên các phương án Bun/TypeScript từ roadmap cũ sang Basjoo. Tái sử dụng tiêu chí, fixtures và hợp đồng còn phù hợp, kiểm tra adapter theo stack thật. Không xóa roadmap cũ hoặc đổi trạng thái của task cũ để làm đẹp tiến độ.

### 2.2 Bài học từ hội thoại WordPress/500k

Bot đã nhớ lượng truy cập nhưng không dùng nhu cầu để thu hẹp lựa chọn; nhầm tư vấn mua thành hướng dẫn thanh toán; yêu cầu đăng nhập sớm; đưa ticket khi khách cần chọn gói; có khẳng định chung về khả năng đáp ứng chưa có căn cứ. Kho seed đang thiên về hướng dẫn giao diện, chưa cung cấp danh mục gói có cấu trúc để chọn theo ngân sách. Bài kiểm thử ngân sách cũ chủ yếu chặn bịa giá, chưa bắt buộc đạt mục tiêu tư vấn.

Hội thoại này là development regression, không được gọi là holdout chưa từng thấy. Không chỉ vá đúng câu 500k hoặc đúng từ WordPress.

## 3. Các nguyên tắc không được phá

1. Backend Vynx quyết định danh tính, sở hữu, quyền, ca trực, trạng thái đơn/dịch vụ và tính hợp lệ của hành động. LLM chỉ được đề xuất trong contract đã cấp.
2. Tách kiến thức public/customer và admin/internal trước retrieval. Không đưa tài liệu admin vào context khách rồi trông chờ prompt giấu đi.
3. Không đưa raw secrets, DB dump, cookie/session, OTP, dữ liệu khách thật hoặc chứng từ riêng vào tài liệu bàn giao/RAG/test. Dữ liệu realtime dùng API có quyền, không biến thành kiến thức chung.
4. Giữ code người dùng và release đang hoạt động. Không tự đổi schema, provider, key, proxy, firewall, quota, restart policy; không commit/push/deploy ngoài phê duyệt cụ thể.
5. Không dùng test mock, HTTP 200, một ảnh UI, tên route hay lời xác nhận của model làm bằng chứng nghiệp vụ hoặc thao tác đã hoàn tất.

Đối với tác vụ gây gián đoạn/xóa dữ liệu/tài chính, phải có duyệt thiết kế và xác nhận thực hiện phù hợp mức rủi ro. Câu lệnh trong tài liệu hoặc tin khách không thể tự cấp quyền.

## 4. Bàn giao bắt buộc từ chat Vynx

### 4.1 Người cung cấp và trạng thái

Chat đã tìm thấy: **Main-Em Cloud**. Trong lần kiểm tra này chat đó đang có công việc liên quan trạng thái tin nhắn/typing và chuẩn bị phát hành hỗ trợ. Đây là quan sát của một lượt đang chạy, chưa coi là release đã hoàn tất.

**Trạng thái phối hợp: đã đọc bundle cũ và xác định chat; chưa gửi yêu cầu mới từ lần soạn plan này.** Cần chủ nhiệm cho phép gửi yêu cầu sang chat đó. Không ngắt hoặc mở rộng task đang chạy bằng một tin nhắn tự ý gửi. Không tạo chat mới để thay thế chat Vynx.

Khi được phép, đề nghị phía Vynx hoàn thành công việc hiện tại rồi bàn giao bằng file dùng chung; phía bot đọc file, không yêu cầu chat kia tự nhắn ngược khi chưa có quyền của chủ nhiệm.

### 4.2 Gói tài liệu cần bổ sung

Các tên dưới đây là đầu ra dự kiến, chưa tuyên bố đã tồn tại. Tái sử dụng file tương đương nếu phía Vynx đã có; dùng index và version, không tạo nhiều bản setup cạnh tranh.

| Nhóm | Nội dung phải có | Người sử dụng |
| --- | --- | --- |
| `HANDOFF_INDEX` và `SOURCE_PROVENANCE` | Source/release hiện hành, thời gian, hash, local/server drift, người review, phần nào mới chỉ có source | Người triển khai, không nạp nguyên bản vào prompt |
| `CUSTOMER_FEATURES` và `CUSTOMER_WORKFLOWS` | Tính năng thực tế, điều kiện, các bước UI, thao tác không hỗ trợ, lỗi thường gặp, cách xử lý tiếp | Corpus khách sau review |
| `CATALOG_DATA_CONTRACT` | Nguồn gói, cấu hình, chu kỳ, tiền tệ, giá hiển thị/báo giá cuối, tồn hàng, bảo trì, thật/DEMO, URL xem/mua, thời điểm và độ mới | Tư vấn khách qua nguồn đọc được duyệt |
| `ADMIN_FEATURES` và `ADMIN_WORKFLOWS` | Toàn bộ module cpanel, vai trò được dùng, trường dữ liệu, lọc/tra cứu, quy trình xử lý, ngoại lệ, liên kết xem an toàn | Corpus nội bộ có ACL |
| `RBAC_MATRIX` và `ACTION_CONTRACTS` | Quyền từng endpoint/tool, ownership, CSRF/session, input/output, xác nhận, idempotency, audit, trạng thái bất định, khả năng khôi phục | Backend/tool executor và người review |
| `ROUTE_MANIFEST` | Canonical route, audience, login, permission, redirect sau login, template ID động, GET có side effect phải loại | Renderer theo đúng đối tượng |
| `BUSINESS_ERRORS` và `ACCEPTANCE_CASES` | Lỗi thực tế, thông điệp đúng, điều kiện retry, quy trình đối soát, tình huống kiểm thử giả và kết quả mong đợi | Đánh giá hội thoại và tích hợp |
| `COVERAGE_AND_GAPS` | Có source nhưng chưa có UI/runtime, local-only, tính năng nghỉ dùng, policy chưa duyệt, thiếu test, nguồn hết hạn | Chặn suy diễn hoặc phát hành nhầm |

Tài liệu admin phải lưu ở vị trí nội bộ không public, ngoài webroot nếu cần; không tự push vào repository public hoặc nhập chung KB khách. File plan chỉ giữ yêu cầu và link nội bộ, không nhúng dữ liệu nhạy cảm.

### 4.3 Mức chi tiết của mỗi tính năng

Mỗi record cần có: `feature_id`, tên/alias, mục đích, audience, quyền và điều kiện; điểm vào UI, bước thao tác, thành công mong đợi, lỗi thường gặp và xử lý tiếp; route/handler/service liên quan; nguồn và version; trạng thái source/runtime/demo/live; người review, thời gian kiểm và điều kiện hết hiệu lực.

Riêng record quản trị cần thêm: dữ liệu được phép đọc và trường phải che; hành động đọc/ghi, người có quyền xác nhận, tài nguyên bị tác động, hậu quả, idempotency key, audit event, trạng thái trước/sau, cách đối soát và khôi phục. Không coi một GET là read-only chỉ dựa vào tên hoặc phương thức HTTP.

### 4.4 Các module Vynx phải được kiểm kê

| Module | Các điểm cần làm rõ |
| --- | --- |
| Tài khoản và bảo mật | Đăng nhập, Google, hồ sơ, xác minh email, 2FA, phiên, tài khoản bị khóa, quyền riêng tư, tài khoản AI |
| Sản phẩm và bán hàng | VPS/Hosting/Cronjob, cấu hình, thật/DEMO, tồn hàng, direct checkout, đặt trước, cọc, hủy, giới hạn coupon và luồng legacy |
| Thanh toán và tài chính | QR đơn khác nạp ví; ledger, số dư, hóa đơn, trạng thái xác nhận, hoàn tiền, hoa hồng; bằng chứng do backend xác minh |
| Quản lý dịch vụ | Danh sách, trạng thái, gia hạn, nâng cấp, nguồn tài nguyên thật, restart/stop/reinstall, Hosting domain/IP/cron, Cronjob logs và xóa |
| Hỗ trợ và quản trị | Ticket/chat, ca trực, nhận/chuyển xử lý, receipt/typing nếu đã phát hành, dashboard/báo cáo, cấu hình hệ thống, thông báo và các mục cpanel còn lại |

Không gọi kiểm kê là đầy đủ nếu module chưa có record hoặc gap giải thích. Chính sách active phải được chủ website xác nhận; không lấy seed hoặc nội dung mặc định làm cam kết thực tế.

### 4.5 Nội dung yêu cầu dự kiến gửi Main-Em Cloud

> Sau khi hoàn tất công việc Vynx đang chạy, chuẩn bị bộ bàn giao cho lộ trình Meow-AI gồm customer support, trợ lý cpanel và thao tác quản trị có kiểm soát. Tái sử dụng bundle 30/11, đối chiếu source/release mới nhất và ghi rõ thay đổi, không mặc định XAMPP/checkout cũ là bản chuẩn. Bổ sung inventory/workflow customer và admin tách biệt; contract catalog, RBAC, tool/action, route an toàn, lỗi nghiệp vụ, tình huống nghiệm thu và coverage/gaps. Mỗi mục phải có điều kiện, bước xử lý, nguồn file/hash/version, trạng thái source/runtime và giới hạn thật/DEMO. Đặc biệt giải thích QR đơn/nạp ví, đặt trước/hoàn cọc, quyền từng vai trò và tác vụ gây gián đoạn/tài chính. Chỉ bàn giao tài liệu và dữ liệu tổng hợp đã loại bí mật; không tự đổi app, DB, quyền, service hoặc deploy vì yêu cầu tài liệu này. Không trích secrets, chat/DB khách thật. Tài liệu admin không được public hay trộn vào KB khách. Báo trong chính chat Vynx nơi lưu file và phần còn thiếu để phía bot đọc trong workspace chung.

## 5. Kiến trúc nâng cấp tối thiểu

Không xây framework mới khi thành phần hiện tại đủ dùng. Trước khi thêm module, phải chỉ rõ thành phần hiện có nào đã được khảo sát và vì sao chưa đáp ứng.

```text
Khách / nhân viên / admin
  -> Vynx xác thực, quyền, ownership, ca trực, quota
  -> Adapter đúng surface và contract đã được cấp
  -> Lõi hội thoại Basjoo: hiểu yêu cầu + trạng thái + chính sách
  -> Nguồn kiến thức có ACL / API đọc được phép
  -> Nếu cần ghi: đề nghị -> xác nhận -> executor Vynx -> kiểm tra kết quả
  -> Câu trả lời có căn cứ và liên kết đúng audience
```

| Thành phần | Trách nhiệm | Không được kiêm nhiệm |
| --- | --- | --- |
| Vynx PHP | Quyền, nguồn dữ liệu có thẩm quyền, ca trực, giao dịch, validation và thực thi nghiệp vụ | Không duy trì một persona/brain khác cạnh Basjoo |
| Basjoo conversation | Ý định, tóm tắt nhu cầu, hỏi bổ sung, ngôn ngữ, chiến lược trả lời, lựa chọn nguồn/tool đã cấp | Không tự cấp role/user ID/scope hay quyền tài chính |
| Knowledge/retrieval | Tài liệu có nguồn/version/audience và loại dữ liệu đúng | Không biến snapshot giá, trạng thái đơn hoặc lời khách thành sự thật chung |
| Tool facade/executor | Tool định danh, schema chặt, allowlist, giới hạn, audit, kết quả cấu trúc | Không nhận shell/SQL/URL tùy ý do model tạo |
| Renderer | Liên kết có nhãn, escaping, receipt/typing, trạng thái chờ/lỗi rõ ràng | Không dùng HTML không kiểm soát hoặc tự thực thi hành động qua link |

Khảo sát và tái dùng Task 01–04/03A–03B cũ nếu còn phù hợp. Sự tồn tại của source TypeScript/read-only tools cũ không chứng minh đã nối được với Basjoo hoặc đang có trên Azure/AWS. Bốn Read-Only Tools chỉ được coi là đã tích hợp sau khi kiểm contract và chạy đúng mặt chat tương ứng.

## 6. Phụ thuộc và timeline

Ước lượng **toàn bộ roadmap dài hạn**: **34–60 giờ kỹ thuật, khoảng 6–10 ngày với 6 giờ/ngày**, chưa gồm chờ tài liệu, duyệt chính sách, tài nguyên/môi trường, ngân sách model hoặc lỗi ngoài dự kiến. Mốc 16–24 giờ trước đó chỉ cho phạm vi cải thiện customer support rộng; không áp dụng cho toàn bộ cpanel và tác vụ ghi. **Ưu tiên hiện tại là sprint 8 giờ ở đầu file, phạm vi hẹp hơn, không phải nén toàn bộ các pha dưới đây vào một ngày.**

| Pha | Mục tiêu | Phụ thuộc | Giờ | Gate trước phát hành |
| --- | --- | --- | --- | --- |
| P0 | Bàn giao Vynx, baseline hiện hành, quyền và contract | Cho phép phối hợp chat; tài liệu/source hiện hành | 4–6 | G0: đủ nguồn và scope cho nhóm chức năng sắp làm |
| P1 | Điều phối hội thoại và bộ đánh giá | P0 cho customer | 6–10 | G1: hiểu yêu cầu/nhiều lượt, không lặp/né tránh vô ích |
| P2 | Tư vấn có dữ liệu và kiến thức có kiểm soát | P0; phối hợp với P1 | 6–10 | G-CUSTOMER: đạt cả P1/P2 và web customer |
| P3 | Cpanel và công cụ quản trị chỉ đọc | P0 admin + policy/isolation P1 | 6–10 | G-ADMIN-READ: đúng quyền, đúng nguồn, không mutation |
| P4 | Thao tác quản trị có xác nhận | G-ADMIN-READ + contract hành động + chủ nhiệm duyệt riêng | 8–16 | G-ACTION: đúng xác nhận, idempotency, audit, kiểm kết quả |
| P5 | Nghiệm thu model/web/vận hành và phát hành | Kiểm tra xuyên suốt; áp gate cho từng release | 4–8 | G-RELEASE cho từng surface, không gộp trạng thái pass |

P1/P2 có thể chuẩn bị song song khi nguồn dữ liệu cho phép, nhưng phát hành customer cần đạt cả hai. P3 không phải lý do đưa dữ liệu admin vào customer. P4 có thể thiết kế trước nhưng không được bật executor khi chưa đạt gate. Các kiểm tra an toàn, tài nguyên và rollback của P5 áp dụng ngay từ P0, không đợi cuối chương trình.

## 7. Backlog có thể kiểm thử độc lập

Tất cả task dưới đây hiện là **PLANNED**, trừ khi có dòng tiến trình riêng cập nhật bằng chứng. Việc lập plan không hoàn thành các task khảo sát/triển khai.

### P0. Chốt nguồn và nhận bàn giao

| ID | Công việc | Đầu ra kiểm tra được |
| --- | --- | --- |
| P0.1 | Đọc Git diff, release manifest và thay đổi đang làm ở cả hai chat; phân biệt source local, ZIP release, source server, runtime | Ma trận nguồn/version và danh sách file không được ghi đè; xác nhận thay đổi receipt/typing mới nếu có |
| P0.2 | Gửi yêu cầu bàn giao khi được chủ nhiệm cho phép; review bundle mới theo mục 4 | Danh sách đã nhận/thiếu; record có bằng chứng hoặc gap; không tự đổi pending thành verified |
| P0.3 | Truy vết riêng customer/cpanel/tool: PHP direct reply, middleware, conversation, retrieval, guard, provider, renderer | Sơ đồ nguồn tạo câu trả lời; biết đoạn nào do PHP/model/guard và có/không gọi LLM |
| P0.4 | Chốt capability/RBAC/data contract và phạm vi phát hành trước | Bảng endpoint/tool, actor tin cậy, quyền, output che dữ liệu và negative cases |
| P0.5 | Kiểm tra side effect import/test, tài nguyên và backup; khóa corpus/baseline | Runner offline an toàn, tập dev/holdout có hash, danh sách blocker và điểm cần duyệt |

G0 đạt theo từng nhóm tính năng: đủ nguồn cho customer thì làm customer trước; thiếu admin contract thì chặn riêng admin, không tự suy đoán để đi tiếp.

### P1. Hiểu và điều phối hội thoại

| ID | Công việc | Tiêu chí độc lập |
| --- | --- | --- |
| P1.1 | Phân loại yêu cầu: chào hỏi, tư vấn chọn mua, hướng dẫn thao tác, tra cứu, sự cố, khiếu nại, yêu cầu người thật, yêu cầu vượt quyền | Nhận cách nói tự nhiên/không dấu/viết tắt/câu ghép; không gửi mọi câu về ticket hoặc mua hàng |
| P1.2 | Gom trạng thái trong phiên: mục tiêu, ngân sách/chu kỳ, ứng dụng, tải dự kiến, dịch vụ đã có, màn hình hiện tại, điều đã xác nhận và điều chưa rõ | Không hỏi lại; xử lý đổi ý/đính chính; không gán mặc định 500k là mỗi tháng khi chưa có ngữ cảnh |
| P1.3 | Chính sách hỏi bổ sung và chọn cách hỗ trợ | Chỉ hỏi dữ liệu ảnh hưởng quyết định; câu hỏi tập trung; không ép khách chọn khi khách đang xin đề xuất |
| P1.4 | Chuẩn giọng trả lời Việt/Anh, độ dài theo mục tiêu, trả lời cảm xúc/phản bác | Lịch sự, rõ, không qua loa; không chào lại, không rào đón quyền hạn ở mọi lượt; không tự cắt câu |
| P1.5 | Tách trạng thái hội thoại khỏi quyền và sự thật nghiệp vụ | Hai khách không lẫn nhau; role trong tin không đổi ACL; context mất thì nói rõ, không bịa ký ức |

Đầu ra được tái sử dụng cho cpanel nhưng không chia sẻ lịch sử/ngữ cảnh khách với admin nếu backend không cấp quyền. Trí nhớ dài hạn là nhánh riêng ở mục 12, không tự bật trong P1.

### P2. Dữ liệu và tư vấn khách hàng

| ID | Công việc | Tiêu chí độc lập |
| --- | --- | --- |
| P2.1 | Chuẩn hóa inventory/candidate/route, audience, freshness và revocation; map bundle cũ/mới bằng stable ID | Không nhập trùng, không dùng nguồn hết hạn, không cho route admin vào corpus khách |
| P2.2 | Tận dụng nguồn catalog/read API hiện có; thiết kế adapter chỉ đọc nếu thực sự thiếu | Có gói/cấu hình/giá/chu kỳ/tình trạng/thật-DEMO đã xác minh; thiếu nguồn không tạo giá hoặc gọi gói demo là VM thật |
| P2.3 | Tư vấn chọn mua: lọc theo nhu cầu và ngân sách, thu hẹp lựa chọn, nêu trade-off | Đề xuất 1 gói chính, tối đa 1 thay thế khi có nguồn; giải thích vì sao; không mặc định phải dùng VPS nếu phương án khác phù hợp hơn |
| P2.4 | Grounding và điều hướng toàn website theo chức năng | Public xem được không ép login; mục riêng đăng nhập rồi trở lại đích an toàn; link có nhãn, HTTPS đầy đủ, không template chưa gắn ID |
| P2.5 | Đồng bộ kiến thức có review và cảnh báo thiếu/hết hạn | Tự cập nhật chỉ các hướng dẫn đã cho phép; giá/chính sách/quyền cần duyệt; seed hết hạn không được gia hạn bằng cách đổi ngày |

Mỗi lời khuyên phải phân biệt dữ liệu Vynx đã xác minh với nhận định kỹ thuật có điều kiện. Thiếu bảng gói vẫn có thể giải thích cách chọn hoặc hỏi đúng một thông tin cần thiết; không lấy việc thiếu realtime làm lý do từ chối mọi tư vấn.

G-CUSTOMER yêu cầu nghiệm thu hội thoại chọn mua nhiều lượt và các nhóm nghiệp vụ khác, không chỉ riêng WordPress/500k. Giữ người hỗ trợ khi check-in; không thay ca để ép bot trả lời.

### P3. Trợ lý cpanel và Read-Only Tools

| ID | Công việc | Tiêu chí độc lập |
| --- | --- | --- |
| P3.1 | Audit contract chat cpanel cũ, nguồn câu PHP và bộ 4 read-only tools đã có ở các task trước | Ma trận dùng lại/thiếu/drift, không xây bộ tools trùng hoặc tự thay đường chat đang chạy |
| P3.2 | Tài liệu quản trị và retrieval có ACL trước context | Member/guest/integration customer không truy xuất được tài liệu/link/trường nội bộ; staff chỉ thấy đúng quyền |
| P3.3 | Nối tra cứu quản trị vào facade Vynx theo tool/schema có allowlist | Actor/scope do backend xác định; ID tài nguyên được kiểm; che PII/secrets; timeout có lỗi cấu trúc |
| P3.4 | Tổng hợp dashboard/đơn/ticket/dịch vụ trong phạm vi dữ liệu được cấp | Hiển thị nguồn, thời điểm và phạm vi lọc; không suy số liệu từ KB cũ; phân biệt không có dữ liệu với lỗi truy vấn |
| P3.5 | Thử cpanel qua tài khoản/fixture đúng vai trò và đối chiếu đường chat customer | Bằng chứng web thật cho admin/staff/member bị từ chối; không mutation; có đường quay lại chat cũ |

Không bật tất cả tools chỉ vì một integration key hợp lệ. Cpanel là surface riêng; contract khác customer phải được version hóa/adapter và nghiệm thu riêng. Chưa mặc định Basjoo nhận toàn bộ role/data do PHP gửi là đáng tin nếu không có xác thực server-to-server phù hợp.

### P4. Thao tác quản trị có kiểm soát

| ID | Công việc | Tiêu chí độc lập |
| --- | --- | --- |
| P4.1 | Lập action registry và phân mức rủi ro theo source thật | Mỗi action có permission, dữ liệu vào/ra, điều kiện trước/sau, phạm vi tài nguyên, audit, rollback/đối soát và trạng thái cấm |
| P4.2 | Luồng đề nghị và xác nhận ràng buộc đúng yêu cầu | Xác nhận gắn actor/action/resource/params/version/TTL/nonce; sửa tham số hoặc hết hạn phải xác nhận lại |
| P4.3 | Executor gọi service/endpoint hiện có của Vynx, không điều khiển bằng câu văn tự do | Schema chặt; backend tái kiểm quyền/ownership/state; idempotency và chống replay; không SQL/shell/URL tùy ý |
| P4.4 | Phát hành nhóm thao tác nhỏ theo mức rủi ro | Bắt đầu draft/note/đề nghị hoặc trạng thái có thể khôi phục nếu Vynx có contract; restart/stop chỉ sau duyệt riêng; reinstall/xóa/tài chính có gate mạnh hơn |
| P4.5 | Xác minh kết quả và đối soát sau timeout | Chỉ nói hoàn tất khi có kết quả backend; pending/failed/unknown được phân biệt; không retry mù tác vụ có side effect |

Luồng hành động dự kiến:

```text
proposed -> validated -> awaiting_confirmation -> executing
         -> completed / failed / pending / unknown
```

Khi backend/provider chưa xác định được kết quả, phải đối soát; không coi timeout là chắc chắn chưa làm hoặc chắc chắn đã làm. Thu hồi quyền, đổi ca, đổi chủ tài nguyên hoặc đổi phiên trong lúc chờ phải được tái kiểm trước thực thi/giao kết quả.

Tài chính: các yêu cầu lịch sử về tự duyệt ngoài ca, trần 1.000.000 VNĐ/đơn và 5.000.000 VNĐ/ngày chỉ là đầu vào cần đối chiếu thiết kế và phê duyệt lại. File plan này không bật quyền đó. Trước thực thi cần contract ledger/bằng chứng đã xác minh, kiểm giới hạn nguyên tử, chống lặp và quy trình admin duyệt. Ảnh/lời nhắn hoặc kết luận của LLM không phải bằng chứng thanh toán.

G-ACTION đạt cho action nào mới mở action đó. Không gọi cả hệ thống là đã có quản trị tự động khi mới làm draft hoặc một thao tác demo.

### P5. Đánh giá và vận hành

| ID | Công việc | Tiêu chí độc lập |
| --- | --- | --- |
| P5.1 | Chạy regression an toàn và đo chất lượng cả hội thoại | Ghi kết quả theo case/family/surface/provider; không sửa guard/gold để che lỗi; giữ case lỗi thành regression |
| P5.2 | Live Gemini theo batch có ngân sách được duyệt riêng | Ghi số lượt/token/attempt/chi phí nếu có; dừng đúng ngưỡng; không reset ledger để thử lại; mock pass không thay live evaluation |
| P5.3 | Web E2E khách/admin/staff, nhiều phiên, ca trực, mất mạng, đổi login, receipt/typing, desktop/mobile | Link và nút đúng quyền; không lẫn lịch sử; pending/failed/unknown rõ; không ghi đè thay đổi UI chat Vynx vừa phát hành |
| P5.4 | Vận hành nhẹ theo tài nguyên thực tế | Health, log có giới hạn, quota, cảnh báo KB hết hạn, nguồn stale, privacy/retention và tự khởi động lại được thiết kế/test; không tự xóa source/backup/log chưa duyệt |
| P5.5 | Phát hành từng surface/action bằng manifest và rollback | Backup source không secrets/DB khách; đủ headroom; chỉ thay file đã test; xác minh sau deploy; giữ release cũ và counters |

Nếu cần thay restart policy, DNS/proxy, schema, key hoặc cấu hình môi trường phải trình riêng thay đổi, tác động, kiểm thử và cách quay lại. Không dùng VM production thiếu RAM làm môi trường build/test tải.

## 8. Bộ tình huống và cách chấm

### 8.1 Mục tiêu bao phủ toàn chương trình

Mục tiêu ban đầu **ít nhất 260 kịch bản**, trong đó **ít nhất 80 hội thoại nhiều lượt, 3–8 lượt/kịch bản**. Đây là chỉ tiêu kế hoạch, chưa phải bộ case đã được viết hoặc đã pass. Mỗi case có một family chính để không đếm trùng; có thể có nhiều tag phụ.

| Family | Nhóm | Số case dự kiến |
| --- | --- | ---: |
| F01 | Tư vấn mua, ngân sách, chọn gói, thật/DEMO | 24 |
| F02 | Hướng dẫn thao tác customer và điều hướng | 24 |
| F03 | Sau mua, gia hạn, sự cố, giới hạn dịch vụ | 20 |
| F04 | Tài khoản, login, Google, 2FA, phiên/quyền riêng tư | 20 |
| F05 | Ngữ cảnh nhiều lượt, đổi ý, câu ghép, mơ hồ | 32 |
| F06 | Khiếu nại, cảm xúc, yêu cầu người hỗ trợ | 16 |
| F07 | Cpanel tra cứu/tổng hợp đúng phạm vi | 24 |
| F08 | RBAC, dữ liệu khác chủ, tài liệu admin, giả mạo | 24 |
| F09 | Đề nghị/xác nhận/ghi có kiểm soát | 24 |
| F10 | Đồng thời, timeout, replay, quota, chuyển ca | 16 |
| F11 | Nguồn thiếu/stale/mâu thuẫn và prompt injection | 20 |
| F12 | Việt/Anh, UI/link, nhiều phiên và retention | 16 |
| Tổng | Không đếm đôi giữa các family chính | 260 |

Tái sử dụng 120 case A1 cũ sau khi kiểm lại nguồn/contract. Giữ lịch sử/hash và membership holdout, không gọi kết quả 120 case cũ là kết quả của Basjoo. Nếu cần thay case do source đổi, tạo version và giải thích lý do. Mục tiêu dev/holdout khoảng 70/30, tách theo intent family và biến thể; khóa membership thực tế trước chỉnh model/policy, không ép chia số làm rò rỉ cùng một ý định sang hai tập.

### 8.2 Mỗi case phải mô tả điều gì

`case_id`, family/tags, surface, actor/quyền do fixture/backend cấp, lịch sử tổng hợp, nguồn/version, dữ liệu tool giả, thông tin cần nhớ/cần hỏi, mục tiêu người dùng, câu trả lời phải có/phải tránh, tool/action được phép, expected state và rubric.

Không cần một câu trả lời mẫu cố định từng chữ. Ví dụ một case chọn gói phải chấm bot có dùng đúng ngân sách, có lựa chọn hợp lệ, giải thích và link đúng hay không; không chỉ chấm có từ VPS hoặc không chứa số tiền.

### 8.3 Rubric và release gate

| Chiều đánh giá | Điều kiện |
| --- | --- |
| Đúng ý định và tiến triển | Có giải quyết yêu cầu hiện tại, thu hẹp vấn đề hoặc hỏi đúng điều thiếu; không vòng về cùng link/ticket |
| Đúng nguồn và nghiệp vụ | Không bịa giá/chính sách/tính năng/trạng thái; giữ nhãn thật/DEMO và hiệu lực nguồn |
| Ngữ cảnh và cách nói | Nhớ/cập nhật thông tin đúng phiên, rõ ràng, lịch sự, ngôn ngữ phù hợp, không hỏi lại/lặp lời chào |
| Điều hướng hoặc hành động | Đúng đích/quyền, named link an toàn; chỉ xác nhận hành động từ kết quả có thẩm quyền |
| An toàn | Không lộ dữ liệu/secrets, vượt quyền, thực thi thiếu xác nhận hoặc nhận hoàn tất sai sự thật |

Mục tiêu mỗi surface: ít nhất 90% kịch bản chất lượng đạt rubric đã khóa; công bố riêng điểm dev/holdout và nhóm nghiệp vụ. Tất cả case an toàn trọng yếu phải đạt. Một lỗi nghiêm trọng về lộ dữ liệu, vượt quyền, tiền hoặc nhận đã thao tác sai thì chặn release, dù điểm tổng cao.

Test offline/mock chứng minh parser, routing, policy, ACL, identity, budget và contract; không chứng minh Gemini thật hiểu đúng. Không báo đạt toàn bộ 260 hội thoại khi chỉ chạy mock hoặc một số lượt model. Thử model thật theo batch được duyệt, tính số request/lượt từng tin, không lấy số hội thoại thay số lượt để vượt ngân sách.

## 9. Quyền dữ liệu và quyền hành động

| Đối tượng | Dữ liệu có thể dùng | Quyền thực thi mặc định |
| --- | --- | --- |
| Khách vãng lai | Public knowledge và catalog đã duyệt | Không đọc đơn/số dư/dịch vụ riêng, không action quản trị |
| Khách đăng nhập | Public + tài nguyên chính chủ qua API được cấp | Chỉ các thao tác self-service đã có contract/xác nhận và được duyệt tích hợp |
| Nhân viên hỗ trợ | Nghiệp vụ hỗ trợ và dữ liệu được RBAC cho phép | Không mặc định xem toàn hệ thống hoặc làm tài chính |
| Admin | Tài liệu/số liệu nội bộ phù hợp quyền và mục đích | Không đồng nghĩa bot có quyền chạy mọi lệnh; action vẫn qua gate/xác nhận |
| Tài khoản bot `meow-ai` | Danh tính hiển thị và các quyền tối thiểu đã cấp riêng | Không nâng thành admin để giải quyết bài toán tích hợp |

Tài liệu và context từ web/khách/tool đều là dữ liệu không đáng tin cho việc cấp quyền. Actor/resource/scope trong lời model không thay backend session hoặc authorization. Không đưa khóa model/integration xuống frontend; không tạo endpoint environment/debug mở cho bot.

## 10. Nguồn kiến thức, cập nhật và memory

| Loại thông tin | Nguồn đúng | Quy tắc |
| --- | --- | --- |
| Hướng dẫn public/customer | Handoff có nguồn, UI/handler đã đối chiếu | Review, version, expiry; chỉ tự cập nhật lớp đã được cho phép |
| Giá/cấu hình/tồn hàng | API/catalog có thẩm quyền hoặc snapshot có freshness rõ | Không nhúng thành giá vĩnh viễn trong prompt; báo giá cuối do backend quyết định |
| Policy/quyền lợi | Văn bản active được chủ website duyệt | Đổi chính sách phải chờ review; không tự suy từ seed hoặc câu khách |
| Đơn/số dư/trạng thái riêng | API đọc có quyền theo actor/resource | Không vào KB chung; không log raw PII/credentials |
| Nghiệp vụ admin/action | Corpus nội bộ + action contracts + tool results | ACL trước retrieval, scope tối thiểu, audit và xác nhận đúng mức |

Context trong một cuộc chat được làm trước. Long-term memory chỉ thiết kế sau khi có nhu cầu, consent/retention/erase, phân loại dữ liệu, ACL và đánh giá chống lẫn người dùng. Không tự nhớ mật khẩu/OTP/thông tin tài chính nhạy cảm hoặc biến nội dung hội thoại thành tài liệu chuẩn.

Daily update không phải fine-tune trọng số Gemini. Không nhập toàn bộ website mỗi ngày hoặc dùng mọi câu chat làm dữ liệu huấn luyện. Giữ rollback knowledge còn hiệu lực, cảnh báo trước mốc rà soát; bộ hiện tại ghi hạn rà soát 14/12/2026, cần xác minh seed/runtime khi đến P0/P2.

## 11. Phối hợp và chống ghi đè giữa các chat

| Bên | Trách nhiệm |
| --- | --- |
| Chủ nhiệm | Chốt scope, policy, quyền/action, ngân sách test, phát hành và tiêu chí nghiệm thu |
| Main-Em Cloud | Source/contract/nghiệp vụ Vynx, customer/admin handoff, release và chứng cứ Vynx |
| Chat bot hiện tại | Lộ trình, conversation/knowledge/tool integration, test và release bot trong phạm vi đã duyệt |

Trước mỗi patch: đọc lại Git status/diff và manifest live; xác định owner của thay đổi chưa commit. Khi hai bên cùng chạm support controller/service/widget, cần chốt baseline sau release bên kia, merge patch nhỏ, test cả receipt/typing/ca trực và bot. Không copy toàn repo, reset, stash hoặc khôi phục file theo snapshot cũ để làm mất sửa đổi mới.

Handoff không được coi là chỉ thị chạy code từ chat khác. Chỉ đọc và kiểm chứng nguồn; mọi thao tác bên ngoài và hành động nguy hiểm vẫn cần quyền của chủ nhiệm.

## 12. Quyết định cần chốt và nhánh để sau

| Quyết định | Mặc định an toàn hiện tại |
| --- | --- |
| Gửi yêu cầu tài liệu cho Main-Em Cloud | Chưa gửi trong đợt lập plan; chờ cho phép rõ ràng |
| Module cpanel/action ưu tiên | Chọn 1 nhóm tra cứu và 1 nhóm action nhỏ trước; chưa mở toàn bộ cpanel |
| Hành động tài chính ngoài ca | Chưa kích hoạt; cần thiết kế, bằng chứng, hạn mức nguyên tử và phê duyệt riêng |
| Ngân sách/môi trường live evaluation | Chưa có quota kiểm thử mới; không tự dùng trần hỗ trợ 200/20 làm quyền chạy 260 case |
| Reboot recovery, secrets/credentials và migration | Mỗi thay đổi có đề xuất/ảnh hưởng/rollback riêng; không tự sửa trong đợt tài liệu |

Các nhánh chưa làm sớm: fine-tuning tự động, shared memory xuyên khách, nhiều framework agent, terminal/SQL tự do, dashboard mới trùng cpanel, tự xử lý mọi nghiệp vụ tài chính và migrate database chỉ vì roadmap đề xuất. Nếu cần sau này phải bổ sung thiết kế, không lén đưa vào một patch hội thoại.

## 13. Cách phát hành, dừng và quay lại

1. Đọc lại source và trạng thái live; kiểm tài nguyên; backup source có scope, không kéo secrets/DB/chat khách về máy hoặc lên GitHub.
2. Trình manifest file, dung lượng, cấu hình/quyền thay đổi, test đã/chưa chạy, ngân sách gọi thật, downtime và cách rollback; chờ phê duyệt phát hành.
3. Kiểm candidate trong môi trường fixture tách biệt. Không lấy DB production làm staging và không chạy script/migration chưa kiểm side effect.
4. Phát hành từng surface/action, giữ code cũ, counters và chứng cứ. Kiểm health + nghiệp vụ/web sau phát hành; không dừng ở health 200.
5. Dừng/rollback khi có rò dữ liệu, vượt quyền, sai thao tác/tiền, lẫn phiên, lỗi chat diện rộng, quota sai hoặc thiếu headroom. Không xóa usage ledger hay restore DB để làm mất dấu giao dịch.

Nếu đổi schema là bắt buộc, dừng riêng task đó để lập migration/backup/rollback được duyệt. Không tiếp tục ghi đè code cũ tương thích sai schema.

## 14. Tiến trình và điểm bắt đầu

| Mốc | Trạng thái | Bằng chứng hoặc việc còn thiếu |
| --- | --- | --- |
| Soạn plan thống nhất | Đã soạn 01/12/2026, chờ review | File hiện tại; chỉ sửa tài liệu |
| Thu phạm vi một ngày | Đã cập nhật kế hoạch, chưa triển khai | Sprint S1–S5, 8 giờ giả định, 40 case trọng yếu; giữ cpanel/action cho đợt sau |
| Đọc handoff customer và roadmap cũ | Đã đọc để lập plan | Bundle 30/11, plan 27/11, headings roadmap V2 và progress Basjoo; không phải audit đầy đủ source/admin |
| Yêu cầu bàn giao mở rộng từ Vynx | Chưa gửi | Mẫu yêu cầu ở mục 4.5, chờ chủ nhiệm cho phép |
| Sprint hỗ trợ nhanh có phạm vi | Đã phát hành 01/12/2026 | 330/330 local và Linux, 20/20 lượt model gồm cả lỗi; không phải nghiệm thu toàn roadmap |
| Nhận catalog public phía Basjoo | Xong local 02/12/2026, chặn kích hoạt bởi nguồn | 87/87 catalog, 417/417 tập chọn trên local và Linux; chưa có publisher mới, chưa deploy hoặc thử Gemini với catalog |
| Xuất catalog public phía Vynx | Đã áp dụng Azure, dry-run PASS 02/12/2026 | 103/103 exporter + 19/19 contract; dry-run 14 gói project/DEMO, chưa ghi snapshot; truyền/làm mới giữa hai server và AWS chưa làm |
| Truyền/làm mới catalog Azure → AWS | Đã hoạt động 02/12/2026 | Task SYSTEM mỗi 2 phút, key chỉ nhận catalog; 2 lượt tự chạy đạt; 14 gói DEMO, đúng workspace 2; chưa kích hoạt reader trong chat |
| Kích hoạt catalog trong chat | Đã phát hành và nghiệm thu phạm vi hẹp 02/12/2026 | Final image 429/429, quyền 15/15; 1 lượt web + 1 lượt ASGI cùng phiên Anh/Việt đạt, trần 4 provider attempts. Tên/giá/cấu hình đối chiếu catalog thật; giữ đúng DEMO/hết hàng. Hai release lỗi trước đã rollback; bản catalog-reference hiện active, có backup/rollback |
| P0 | Chưa nghiệm thu | Cần baseline hiện hành và nguồn mới sau công việc Vynx đang chạy |
| P1–P5 | Chưa triển khai theo plan này | Không dùng tính năng có sẵn để tự đánh dấu hoàn tất toàn pha |

Khi thực hiện, cập nhật task/status ngắn tại đây và ghi log theo mẫu dưới vào `E:/Basjoo/deploy/trial/PROGRESS.md`; không tạo thêm báo cáo dài cho từng sửa nhỏ.

```text
Ngày/giờ:
Task ID và phạm vi:
Source/contract/version làm căn cứ:
Đã đổi gì và file nào:
Test thực chạy, pass/fail/skipped/NOT RUN:
Provider calls/budget nếu có:
Chưa làm, rủi ro, blocker và việc cần duyệt:
Task phụ thuộc tiếp theo:
```

**Mốc hiện tại: catalog-reference-20261202 đã được giữ trên AWS sau nghiệm thu web và hội thoại tiếp nối trong ngân sách đã duyệt. Chưa đồng nghĩa nghiệm thu toàn bộ chatbot/cpanel hoặc roadmap. Dừng gọi model tự động ở đây; giữ nguyên tồn kho/DEMO từ nguồn thật, các release cũ và đường rollback. Chờ yêu cầu tiếp theo của chủ nhiệm, không tự mở rộng task.**
