# Ticket chuyên sâu

Source worker riêng cho ticket Console mới của Vynx. Không phải toàn bộ website,
không phải công cụ sửa VPS hoặc xử lý tài chính. Build mặc định **AI OFF**.

## Phạm vi

- Claim bền trước khi gọi AI; không tự thử lại sau timeout hoặc kết quả không chắc chắn.
- Chỉ tra cứu đơn/dịch vụ thuộc chủ ticket; xác minh lại snapshot và role trước khi ghi.
- Trạng thái nghiệp vụ do PHP ghép từ DB, không giao cho model phán đoán.
- Model chỉ nhận năm trường enum: intent, product, question, errorCodes, symptom.
- Giữ ticket OPEN; gặp thông tin nhạy cảm, thao tác thay đổi hoặc tình huống không đủ căn cứ thì chuyển người hỗ trợ.

## Build và kiểm thử

```powershell
python build.py --tag example-off
python run-tests.py artifacts/runtime-example-off --php C:/xampp/php/php.exe
```

Chỉ dẫn trên chạy từ thư mục này. Cần PHP mbstring; test không cần DB/curl/provider.
`--models-on` chỉ tạo manifest opt-in, không bật worker hay sửa server.
Các dependencies trong `baseline/`, `lib/`, `tests/fixtures/` được pin byte trong
`source-provenance.json`; không đổi EOL khi chuyển máy.

## Nghiệm thu 06/12/2026

Backend writer W3 đã qua test HTTP/SSE cách ly và được phát hành riêng.
Đợt mới dùng đúng 3 lượt Gemini dữ liệu giả: VPS bàn giao, Hosting bàn giao và
kỹ thuật VPS đều được chấp nhận bởi parser/guard hiện hành. Không chứng minh mọi
câu trả lời tương lai đều đúng. Các đợt thất bại trước vẫn được lưu, không tính lại là pass.

Worker OFF/ON: cùng 20 file runtime, 13 pin source Vynx; chỉ khác cờ model.
Việc kích hoạt Windows/Azure cần bằng chứng riêng, bảo toàn watermark, claim key,
cursor và lịch chạy; không chạy lại initializer hoặc quét bù ticket cũ.
Xem `PROGRESS.md` để biết trạng thái triển khai thực tế.

Không publish config, khóa, DB, transcript, gói deploy hoặc log runtime.
Các script `backend-overlay/` gắn baseline release cụ thể, không phải lệnh deploy
dùng chung và không được chạy hàng loạt từ một clone mới.
