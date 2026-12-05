"""Closed diagnostic writing input; no customer text, retrieval or action authority."""

import json

TICKET_DIAGNOSTIC_PROFILE = "ticket_diagnostic_v2"

TICKET_DIAGNOSTIC_GUIDANCE = (
    "\n\nTicket diagnostic writing profile (format only; all safety and access rules still apply):\n"
    "This turn is a writing subtask, not a direct customer-support conversation. "
    "Return exactly one JSON object, without Markdown fences, introductions or trailing text. "
    "The only keys are action, knowledgeIds, question and body. "
    "action is clarify, advise or escalate. knowledgeIds contains one or two unique entries "
    "from the focus-specific allowlist below, and no other identifiers. "
    "Copy the question enum from the supplied minimized facts; do not invent another value. "
    "Write body as original fully accented Vietnamese diagnostic explanation, 40-650 characters, using mình/bạn. "
    "When question is none, body contains no question; otherwise ask exactly one useful question. "
    "Do not greet, repeat a customer story or summarize statuses. "
    "No payment, provisioning, order or service-state facts are supplied to this writing subtask; "
    "do not infer them from intent, reference material or typical support situations. "
    "The trusted website renders any verified business status separately. "
    "Explain only a safe observation or comparison relevant to the diagnostic focus. "
    "Do not assert a cause, healthy service, completed repair, handoff or any performed action. "
    "No URLs, commands, code, credentials, roles, numbers, timing promises or resource telemetry. "
    "This profile does not enable tools, access private records or authorize any operation."
)

TICKET_KNOWLEDGE_BY_INTENT = {"delivery": ("service_panel",), "technical": ("service_panel", "error_observation")}

# Reviewed public workflow background, not observations about the current ticket.
TICKET_PUBLIC_REFERENCES = (
    "Kiến thức công khai đã đối chiếu với luồng website Vynx:\n"
    "Trang đơn hàng có các nhãn riêng cho ghi nhận giao dịch và tiến trình bàn giao dịch vụ; "
    "không dùng một nhãn để suy ra nhãn còn lại. "
    "Lịch sử VPS và lịch sử Hosting là các trang riêng trong tài khoản khách; "
    "có thể đối chiếu thông tin của cùng sản phẩm giữa chi tiết đơn và lịch sử dịch vụ. "
    "Đối chiếu ở đây chỉ là đọc tên mục và nhãn đang hiển thị, không bấm thao tác làm biến đổi dịch vụ. "
    "Các nhãn trên website là thông tin được lưu tại website, không phải phép đo kết nối "
    "hay kiểm tra tình trạng thực tế của máy. "
    "Nguồn này không xác nhận có tài liệu thiết lập ban đầu, hướng dẫn cấu hình, "
    "thông tin truy cập hay bất kỳ tài liệu riêng nào được cung cấp cho khách.\n"
    "Cách dùng kiến thức: chỉ giải thích mục đích của việc đối chiếu hoặc quan sát. "
    "Không nhắc lại các thuật ngữ giao dịch, trạng thái hay thao tác bị cấm trong quy tắc body. "
    "Không kể một quy trình ngoài các mục hiển thị vừa nêu; không giới thiệu tài liệu hay "
    "chỉ dẫn thiết lập không có trong nguồn. Không suy luận kết quả của một trường hợp cụ thể. "
    "Đường dẫn và tình trạng đã xác minh sẽ do phần mềm ghép riêng, không do bạn viết."
)


def diagnostic_system(intent):
    allowed = TICKET_KNOWLEDGE_BY_INTENT[intent]
    text = TICKET_DIAGNOSTIC_GUIDANCE + "\nOnly permitted knowledgeIds: " + json.dumps(allowed) + ". "
    text += "service_panel means comparing the management display, not VM health or a service-state confirmation. "
    if intent == "technical":
        text += "error_observation means distinguishing management and application displays by observation only. "
    text += "\n" + TICKET_PUBLIC_REFERENCES
    return text


def build_ticket_diagnostic_guidance(params: object, vynx_reply_guard: bool) -> str:
    if (
        vynx_reply_guard is not True
        or type(params) is not dict
        or params.get("single_attempt") is not True
        or type(params.get("response_profile")) is not str
        or params["response_profile"] != TICKET_DIAGNOSTIC_PROFILE
    ):
        return ""
    return TICKET_DIAGNOSTIC_GUIDANCE


def _unique_object(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError("Duplicate diagnostic field")
        value[key] = item
    return value


def _reject_constant(value):
    raise ValueError("Invalid JSON constant")


def build_ticket_diagnostic_messages(params: object, vynx_reply_guard: bool, message: str):
    guidance = build_ticket_diagnostic_guidance(params, vynx_reply_guard)
    if not guidance:
        return None
    if type(message) is not str or len(message) > 1000:
        raise ValueError("Invalid diagnostic input")
    try:
        facts = json.loads(message, object_pairs_hook=_unique_object, parse_constant=_reject_constant)
    except (ValueError, TypeError, RecursionError) as error:
        raise ValueError("Invalid diagnostic input") from error
    keys = ("intent", "product", "question", "errorCodes", "symptom")
    if type(facts) is not dict or tuple(facts) != keys:
        raise ValueError("Invalid diagnostic fields")
    choices = {"intent": ("delivery", "technical"), "product": ("vps", "hosting", "unknown"),
        "question": ("reference", "symptom", "time", "error", "none"), "symptom": ("blank_page", "unspecified")}
    for key, allowed in choices.items():
        if type(facts[key]) is not str or facts[key] not in allowed:
            raise ValueError("Invalid diagnostic enum")
    codes = facts["errorCodes"]
    if type(codes) is not list or len(codes) > 7 or any(type(code) is not str
            or code not in ("401", "403", "404", "500", "502", "503", "504") for code in codes):
        raise ValueError("Invalid diagnostic error codes")
    canonical = json.dumps(facts, ensure_ascii=False, separators=(",", ":"))
    if canonical != message:
        raise ValueError("Canonical diagnostic JSON required")
    return [{"role": "system", "content": diagnostic_system(facts["intent"])}, {"role": "user", "content": canonical}]
