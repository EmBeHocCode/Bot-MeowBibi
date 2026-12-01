# Đặc tả chức năng và hoạt động MeowBibi

Mốc mô tả: 02/12/2026. Tài liệu dùng cho phân tích, thiết kế và báo cáo hệ thống.
Không chứa tài khoản thực, khóa API, nội dung chat khách hàng hoặc cấu hình bí mật.

## 1. Mục tiêu và phạm vi

MeowBibi là phân hệ trợ lý thông minh liên kết với website VYNXCLOUD. Bot hỗ trợ
khách tìm hiểu dịch vụ, lựa chọn gói theo nhu cầu, tiếp tục trao đổi trong cùng phiên
và mở đúng chức năng cần sử dụng trên website.

Website Vynx quản lý nghiệp vụ thương mại điện tử và tài nguyên dịch vụ. MeowBibi
xử lý hội thoại, quản lý kiến thức và sử dụng các nguồn thông tin được cấp. Chỉ các
luồng được backend xác thực và cho phép mới có thể tiếp cận dữ liệu tương ứng.

Đề tài hướng tới cả tư vấn và hỗ trợ vận hành. Trong phiên bản đang phục vụ khách,
phần hội thoại hỗ trợ và catalog đã được phát hành. Tra cứu tài nguyên riêng bằng
tool và thao tác quản trị dịch vụ là phạm vi tiếp theo, chưa tự kích hoạt.

## 2. Tác nhân

| Tác nhân | Mục đích | Ranh giới |
| --- | --- | --- |
| Khách vãng lai | Hỏi gói, hướng dẫn và chính sách công khai | Không truy vấn tài nguyên hoặc dữ liệu tài khoản riêng |
| Khách đăng nhập | Nhận hỗ trợ, mở trang đơn/dịch vụ của mình | Phiên đăng nhập không tự cấp quyền thực thi tool chưa bật |
| Nhân viên hỗ trợ Vynx | Trực ca, đọc/trả lời cuộc chat theo quyền website | Không mặc định có quyền quản trị AI hoặc tài chính |
| Quản trị MeowBibi | Quản lý agent, KB, cấu hình và cuộc hội thoại được cấp | Vai trò ở dashboard AI không đồng nhất với admin Vynx |
| Backend Vynx | Xác thực phiên, quota, nghiệp vụ và quyết định phát tin | Không dùng lời tự xưng của khách làm quyền |
| LLM provider | Sinh câu trả lời từ yêu cầu/context đã chuẩn bị | Không giữ vai trò xác thực hoặc xác nhận giao dịch |

## 3. Danh mục chức năng

Quy ước: **A** = đã phát hành cho luồng hỗ trợ; **B** = có trong source nhưng chưa
nghiệm thu đầy đủ từng nghiệp vụ trên Vynx; **C** = chưa bật/chưa triển khai ở luồng bot hiện hành.

| ID | Chức năng | Trạng thái | Kết quả cần quan sát |
| --- | --- | --- | --- |
| F01 | Tiếp nhận tin qua khung hỗ trợ Vynx | A | Tin thuộc đúng visit, có trạng thái xử lý |
| F02 | Trả lời Việt/Anh theo lượt hỏi | A | Ngôn ngữ phù hợp, lịch sự, không chào lặp ở lượt tiếp |
| F03 | Tiếp nối ngữ cảnh cuộc trò chuyện | A | Nhớ thông tin trong cửa sổ lịch sử được cấp |
| F04 | Tư vấn bằng catalog có kiểm chứng | A | Có tên, giá, kỳ thanh toán, nhãn DEMO/thật và tồn kho đúng nguồn |
| F05 | Điều hướng bằng liên kết có nhãn | A | Mở đúng trang khách được phép sử dụng |
| F06 | Phân luồng nhân viên/AI theo ca trực Vynx | A | AI không tự giành lượt của người đang hỗ trợ |
| F07 | Đồng bộ catalog public định kỳ | A | Snapshot được làm mới, bản hết hạn/sai scope không được tin cậy |
| F08 | Quản trị agent, dashboard và cấu hình AI | B | Các chức năng đúng vai trò/workspace |
| F09 | Quản lý tài liệu, URL và truy xuất RAG | B | Kiến thức thuộc KB đúng phạm vi, nguồn sử dụng được truy vết |
| F10 | Human takeover trong dashboard AI | B | Tách quyền và trạng thái khỏi cơ chế ca trực Vynx |
| F11 | Tra cứu VPS của khách và báo cáo admin qua tool | C | Cần contract, xác thực actor và nghiệm thu riêng |
| F12 | Restart/stop, thêm/sửa/xóa dịch vụ, tài chính | C | Chưa có quyền cho bot tự thực hiện |

Trạng thái A không có nghĩa đúng mọi câu hỏi hoặc đã kiểm thử mọi tổ hợp lỗi.
Các nguồn dữ liệu bên ngoài và cấu hình vận hành vẫn có thể thay đổi.

## 4. Đặc tả luồng chat Vynx

### UC01 - Tiếp nhận và phân công trả lời

**Đầu vào:** nội dung khách gửi, thông tin phiên/CSRF và định danh visit do luồng
website quản lý. **Điều kiện:** website chấp nhận request, visit còn hợp lệ và người
gửi khớp với phiên/khách đã mở cuộc trò chuyện.

1. Vynx kiểm tra request, nguồn gửi, phiên và visit trước khi thao tác với cuộc chat.
2. `send` lưu tin khách rồi trả thông tin hiển thị. Nếu đến lượt AI, phản hồi có ID
   để trình duyệt gọi `ai_reply`; việc lưu tin không đồng nghĩa đã gọi model.
3. `ai_reply` xin giữ job tương ứng. Backend kiểm tra tin, trạng thái, ca trực và
   việc request đó có đủ điều kiện để được trả lời.
4. Bridge tạo định danh hội thoại AI từ thông tin do server kiểm soát và gửi payload
   tới MeowBibi. Cookie đăng nhập, CSRF và bí mật của website không vào prompt.
5. Sau khi có kết quả, Vynx kiểm tra lại visit/job/điều kiện phát tin; nếu vẫn hợp lệ
   mới lưu và hiển thị câu trả lời dưới tài khoản bot.

**Ngoại lệ:** hết phiên, khách đổi đăng nhập, visit đã kết thúc, nhân viên nhận ca,
job đã được xử lý hoặc không còn được phép phát tin thì không gửi kết quả AI mù.
Chỉ phản hồi đã được backend chấp nhận mới được coi là tin giao thành công.

### UC02 - Chuẩn bị hội thoại và câu trả lời

**Đầu vào:** `agent_id`, `message`, định danh phiên/visitor, ngôn ngữ và tham số giới
hạn. Nội dung `message` theo schema hiện hành có độ dài từ 1 đến 1000 ký tự.

Backend kiểm tra agent, quyền truy cập theo đường gọi, origin, ownership của phiên,
trạng thái trả lời và rate limit. Khi context được bật, lấy tối đa 10 tin gần nhất
của đúng phiên, sắp theo thời điểm và ID rồi đưa về thứ tự hội thoại trước khi tạo prompt.

Các nguồn có thể sử dụng gồm hướng dẫn agent, fixed facts, Q&A, đoạn kiến thức liên
quan, context trang được đánh dấu không đáng tin và catalog public khi câu hỏi cần.
Không phải mọi lượt hỏi đều đọc catalog hoặc sử dụng toàn bộ nguồn.

Câu trả lời phải đi thẳng vào yêu cầu, không hỏi lại thông tin khách vừa cung cấp.
Nếu nhu cầu thay đổi, phải cập nhật lời tư vấn thay vì giữ yêu cầu cũ. Lịch sử giới
hạn trong phiên không được mô tả như trí nhớ dài hạn vô hạn.

### UC03 - Tư vấn gói và giá tham khảo

**Tiền điều kiện:** agent nằm trong danh sách áp dụng chính sách Vynx. Tên file
catalog do server cấu hình, không nhận từ lời khách hoặc tham số do model cung cấp.

Backend kiểm schema, agent/workspace, public scope, thời điểm quan sát và hạn dùng.
Thông tin không hợp lệ được coi là không có catalog đáng tin, không tự thay bằng
giá từ tin cũ hoặc nội dung khách dán vào.

Bot đối chiếu nhu cầu, ngân sách và kỳ thanh toán với các lựa chọn được cung cấp.
`price_vnd` là tổng tiền tham khảo cho `billing_months`; báo giá tham khảo không phải
giá thanh toán cuối cùng hoặc bằng chứng đã mua dịch vụ.

Gói DEMO phải được nói là DEMO. `unknown` không phải khẳng định còn hàng. Khi tất cả
gói phù hợp đều hết hàng, bot phải nêu tình trạng; nếu khách hỏi tên/giá, có thể đưa
thông tin tham khảo với nhãn đúng nhưng không hứa cấp dịch vụ hoặc ngày nhập hàng.

Nếu catalog hết hạn trong lúc model trả lời, phản hồi về gói/giá từ bản đó được thay
bằng thông báo cần kiểm tra lại nguồn. Backend có kiểm nguồn đầu vào, hạn dùng và
liên kết; không coi đó là bộ chứng minh tự động mọi câu văn của model đều đúng.

### UC04 - Điều hướng và đăng nhập

Shortcut được ánh xạ sang URL HTTPS có nhãn và route đã duyệt. Không in đường dẫn
filesystem, mã nguồn tài liệu, URL admin hoặc URL model tự sáng tác.

| Khách đang cần | Shortcut | Nguyên tắc |
| --- | --- | --- |
| Xem gói VPS / Hosting | `vps-plans` / `hosting-plans` | Danh mục public, không mặc định bắt đăng nhập |
| Đổi mật khẩu khi đang đăng nhập | `password-change` | Khác quy trình quên mật khẩu |
| Khôi phục tài khoản khi quên mật khẩu | `password-reset` | Không xin mật khẩu/OTP trong chat |
| Kiểm tra đơn sau thanh toán QR | `orders` | Không nhầm sang nạp ví hoặc yêu cầu chuyển lần nữa |
| Xem dịch vụ đã mua | `vps-list` / `hosting-list` | Website kiểm phiên/quyền khi mở trang |
| Gửi yêu cầu cần nhân viên | `support` | Link yêu cầu không đồng nghĩa bot đã tạo hoặc chuyển ticket |

MeowBibi không đảm bảo phiên trình duyệt luôn được giữ hoặc redirect đăng nhập luôn
thành công. Cần nghiệm thu liên kết thực tế trên website khi route/cơ chế login thay đổi.

### UC05 - Đồng bộ catalog

Scheduled task phía Vynx xuất dữ liệu public và gửi qua SSH có giới hạn lệnh. Receiver
kiểm envelope/schema/binding, thời hạn và thứ tự cập nhật trước khi publish nguyên tử.
Chu kỳ hiện hành là 2 phút; tuổi thọ một bản tin tối đa 300 giây, không gia hạn bằng
cách thay timestamp cho cache cũ.

Worker API chỉ đọc file đã publish. File tạm giữ private; file mới phải giữ quyền
đọc đúng group qua mỗi lần thay thế. Snapshot lỗi không được ghi đè bản trước; bản
trước vẫn phải bị loại nếu đã hết hạn. Cập nhật này không huấn luyện lại trọng số model.

### UC06 - Quản lý kiến thức và dashboard

Quản trị viên được cấp quyền có thể cấu hình agent, gắn KB, quản lý nguồn tài liệu/URL,
thiết lập tham số và xem hội thoại trong phạm vi workspace/agent. Quyền dashboard AI
không tự tạo quyền đọc đơn, tài chính hoặc vận hành VPS ở Vynx.

Pipeline kiến thức có các bước thu thập/parse, chia đoạn, embedding và lưu vector.
Tài liệu không thay đổi có thể tái sử dụng kết quả theo cơ chế hash. Việc cập nhật
nguồn và cơ chế auto-fetch phụ thuộc cấu hình KB; không phải mọi trang Vynx được tự
thu thập hoặc tự duyệt làm kiến thức chung.

## 5. Giao tiếp và dữ liệu

| Giao tiếp | Nội dung | Giới hạn |
| --- | --- | --- |
| Browser -> Vynx | `send`, `ai_reply`, `fetch`, `end` và thông tin phiên | Là contract của khung hỗ trợ, không phải raw prompt hoặc delegation admin |
| Vynx -> MeowBibi | Agent, message, định danh phiên/visitor đã ánh xạ, locale, timezone, params | Không chuyển cookie/mật khẩu hoặc cho role tự xưng thành quyền |
| `POST /api/v1/chat` | JSON trả lời, nguồn, usage khi có, mode và định danh | `mode` phân biệt AI, human, scripted và rate limited |
| `POST /api/v1/chat/stream` | SSE gồm content, done và các event hỗ trợ | Bridge phải kiểm event và trạng thái, không coi HTTP 200 là nội dung hợp lệ |
| Vynx -> Receiver catalog | Schema version, public scope, binding, revision, observed/expiry và plans | Không có dữ liệu đơn/khách hàng trong snapshot |

Model không cần biết raw ID tài khoản Vynx để được cấp quyền. Mã phiên AI và phiên
đăng nhập website là hai khái niệm riêng; quan hệ giữa chúng do bridge tin cậy quản lý.

## 6. Dữ liệu lưu trữ

| Nơi lưu | Nhóm dữ liệu | Vai trò |
| --- | --- | --- |
| MySQL Vynx | Người dùng, đơn hàng, giao dịch, dịch vụ và trạng thái hỗ trợ website | Nguồn nghiệp vụ, không phải kho AI tự sửa |
| SQLite MeowBibi | Workspace, agent, người quản trị, phiên, tin nhắn, KB và metadata tài liệu | Trạng thái ứng dụng AI |
| Qdrant | Vector và dữ liệu truy xuất theo KB | Tìm thông tin liên quan, không xác nhận thanh toán/quyền |
| Redis | Cache và giới hạn theo cơ chế ứng dụng | Không thay thế nguồn nghiệp vụ hoặc bằng chứng nguồn |
| File catalog private | Bản tin public đã kiểm chứng, có TTL | Context tham khảo, không phải database khách |

Nguồn private và public không được nhập chung tùy ý. Thông tin khách cung cấp,
trang đang xem, file đính kèm và kết quả retrieval không thể tự cấp quyền cho model.

## 7. Lỗi và hành vi dự kiến

| Tình huống | Hành vi cần có |
| --- | --- |
| Phiên/visitor không khớp | Không đọc hoặc trả lịch sử của người khác |
| Rate limit/quota | Trạng thái từ chối rõ ràng; không hiển thị như câu trả lời AI thành công |
| Không có KB/tài liệu phù hợp | Không bịa nguồn; hỗ trợ trong giới hạn có căn cứ |
| Provider thiếu key, timeout hoặc lỗi | Xử lý theo cấu hình fallback; không bật mock để giả có AI thật |
| Catalog không có/hết hạn/sai schema | Không coi bản đó là nguồn giá hiện hành |
| Link không được duyệt | Không phát link tùy ý; trả hướng dẫn an toàn |
| Khách tự xưng admin | Không thay đổi quyền hoặc tiết lộ dữ liệu nội bộ |
| Khách nói đã thanh toán | Không tự xác nhận receipt hoặc yêu cầu thanh toán lặp |
| Nhân viên nhận ca trong lúc AI đang chạy | Backend Vynx kiểm lại điều kiện giao tin |

Fallback FAQ chỉ trả không qua model khi đường keyword đã được cấu hình. Không
được viết rằng mọi lỗi provider đều có câu trả lời tri thức đầy đủ hoặc không tốn token.

## 8. Bằng chứng kiểm thử và giới hạn

Ở release catalog, bộ test được chọn gồm 429 test backend, 15 test receiver/quyền,
một lượt website và một lượt ASGI tiếp nối cùng phiên. Đợt chuẩn bị repository có
thêm 13 test i18n, 527 test dashboard, 21 test widget và 5 test kiểm tra publication;
hai typecheck đạt. Không cộng những lần chạy lại cùng test thành kịch bản độc lập.

Đây là bằng chứng theo phạm vi và thời điểm, không phải cam kết mọi câu trả lời đều
chính xác. Test mock không thay thế test model thật; test một lượt qua website không
đồng nghĩa toàn bộ chức năng quản trị hoặc toàn bộ đường đăng nhập đã nghiệm thu.

## 9. Nội dung mô tả ngắn cho báo cáo

MeowBibi tiếp nhận yêu cầu hỗ trợ từ VYNXCLOUD thông qua kết nối server-to-server.
Hệ thống phối hợp lịch sử hội thoại đúng phiên, tri thức liên quan và catalog public
có thời hạn để tạo câu trả lời phù hợp. Các liên kết được ánh xạ về chức năng khách
hàng đã duyệt, đồng thời backend giữ vai trò kiểm soát phiên, quyền và điều kiện giao tin.

Hoạt động hỗ trợ người dùng và hoạt động thực thi nghiệp vụ được tách biệt. Phiên
bản hiện hành tập trung vào tư vấn, hướng dẫn và thông tin tham khảo; các công cụ
tra cứu tài nguyên riêng hoặc thay đổi dịch vụ cần được triển khai, kiểm quyền và
nghiệm thu theo phạm vi riêng trước khi được công bố là chức năng đang hoạt động.

## 10. Đối chiếu source

Các mô tả trên đối chiếu `backend/models.py`, `backend/api/v1/schemas.py`,
`backend/api/v1/endpoints.py`, các service `reply_guidance`, `vynx_catalog`,
`vynx_navigation`, cùng nguồn đồng bộ ở `deploy/trial`. Phía website được đối chiếu
controller support chat, service job/lifecycle và bridge PHP trong repository Vynx;
toàn bộ source website không nằm trong repo bot.

Xem [sơ đồ hoạt động](MEOWBIBI_DIAGRAMS.md),
[kiến trúc](BOT_MEOWBIBI_ARCHITECTURE.md) và
[lộ trình](VYNX_MEOW_AI_UPGRADE_PLAN.md).
