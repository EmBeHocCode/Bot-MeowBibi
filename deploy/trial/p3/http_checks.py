"""HTTP acceptance of the real isolated PHP Console; provider calls remain off."""
import json
import os
import re
import ssl
import sys
from html.parser import HTMLParser
import http.cookiejar
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://p3.vynx.invalid:9443"
INPUT = json.load(sys.stdin)
CONTEXT = ssl.create_default_context(cafile="/p3-trust/ca-bundle.pem")
CHECKS = []
DIAGNOSTIC = {}


def check(condition, label):
    if not condition:
        raise RuntimeError(label)
    CHECKS.append(label)


class Csrf(HTMLParser):
    token = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "input" and attrs.get("name") == "csrf_token":
            self.token = attrs.get("value")


def client():
    return urllib.request.build_opener(urllib.request.HTTPSHandler(context=CONTEXT),
                                      urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def request(opener, path, data=None, headers=None):
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    try:
        with opener.open(urllib.request.Request(BASE + path, data=body, headers=headers or {}), timeout=50) as response:
            return response.status, response.read().decode("utf-8"), response.geturl()
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8"), error.geturl()


def login(role):
    opener = client()
    status, html, _url = request(opener, "/p3/login")
    parser = Csrf()
    parser.feed(html)
    check(status == 200 and bool(parser.token), role + "_login_form")
    status, html, _url = request(opener, "/p3/login", {"csrf_token": parser.token, "username": "p3_" + role,
                                                      "password": INPUT["login_password"]})
    # Member may follow an intentional forbidden Console redirect to a blocked
    # route. The subsequent authenticated API check is the actual permission gate.
    check(status in {200, 403, 404}, role + "_login_http_" + str(status))
    return opener


def api(opener, action, *, csrf=None, **fields):
    if csrf is None:
        query = urllib.parse.urlencode({"action": action, **fields})
        status, raw, _url = request(opener, "/model/admin/meow-ai?" + query)
    else:
        status, raw, _url = request(opener, "/model/admin/meow-ai", {"action": action, "csrf_token": csrf, **fields})
    try:
        data = json.loads(raw)
    except ValueError:
        data = None
    return status, data, raw


def console_csrf(opener):
    status, html, _url = request(opener, "/cpanel/meow-ai")
    token = re.search(r'data-csrf="([^"]+)"', html)
    check(status == 200 and bool(token), "real_console_render_csrf")
    check("/assets/js/meow-ai-admin.js" in html, "real_console_javascript")
    return token[1]


try:
    guest = client()
    status, data, _raw = api(guest, "state")
    check(status in {401, 403}, "guest_admin_api_denied")
    for path in ("/config.php", "/.env", "/backend/bootstrap/init.php", "/model/admin/users"):
        check(request(guest, path)[0] == 404, "private_route_denied_" + path)
    check(request(guest, "/api/meow-read/consume", {}, {"Authorization": "Bearer invalid"})[0] == 403,
          "callback_wrong_key_denied")
    # Never pass a test flag or a fake model to the deployed API.
    check(request(guest, "/api/internal/vynx-read-chat", {}, {"Authorization": "Bearer " + INPUT["read_key"]})[0] == 403,
          "read_key_not_chat_authority")

    admin = login("admin")
    token = console_csrf(admin)
    status, state, _raw = api(admin, "state")
    check(status == 200 and state["storage_ready"] and state["settings"]["enabled"], "console_state_ready")
    status, _data, _raw = api(admin, "create", csrf="wrong-csrf")
    check(status == 403, "csrf_rejected")
    status, created, _raw = api(admin, "create", csrf=token)
    check(status == 200 and created["status"] == "success", "admin_room_created")
    room = created["id"]
    status, _data, _raw = api(admin, "delete", csrf=token, id=room)
    check(status == 403, "mutation_action_blocked")
    status, sent, _raw = api(admin, "send", csrf=token, id=room, message="Doanh số VPS tháng 11/2026?")
    DIAGNOSTIC["send_status"] = status
    DIAGNOSTIC["send_result"] = sent.get("status") if isinstance(sent, dict) else "non-json"
    check(status == 200 and sent["status"] == "success", "https_php_python_gateway_turn")
    status, messages, _raw = api(admin, "messages", id=room)
    check(status == 200 and len(messages["messages"]) == 2, "console_turn_persisted")
    assistant = messages["messages"][-1]["content"]
    check("225.000" not in assistant and "chưa" in assistant.lower(), "unarmed_no_fabricated_sales")
    check("tháng 11/2026" in messages["messages"][0]["content"], "user_message_preserved")

    other = login("other")
    status, _data, _raw = api(other, "messages", id=room)
    check(status == 404, "other_admin_room_isolation")
    member = login("member")
    status, _data, _raw = api(member, "state")
    check(status == 403, "member_admin_chat_denied")
    staff = login("staff")
    status, state, _raw = api(staff, "state")
    check(status == 200 and state["can_manage"] is False, "staff_current_rbac_not_system_write")
    # Source code grants finance.view to staff/sp_admin in admin chat; keep that
    # matrix rather than silently changing roles for the MVP.
    token_staff = console_csrf(staff)
    status, created_staff, _raw = api(staff, "create", csrf=token_staff)
    check(status == 200, "staff_room_with_existing_ai_chat")
    status, sent_staff, _raw = api(staff, "send", csrf=token_staff, id=created_staff["id"], message="Doanh số VPS tháng 11/2026?")
    check(status == 200 and sent_staff["status"] == "success", "staff_gateway_existing_finance_permission")
    status, _data, _raw = api(staff, "messages", id=room)
    check(status == 404, "staff_cannot_read_admin_room")
    print(json.dumps({"passed": len(CHECKS), "checks": CHECKS, "model_calls": 0, "https_verified": True}))
except Exception as error:
    code = str(error) if isinstance(error, RuntimeError) and len(str(error)) < 100 else type(error).__name__
    print(json.dumps({"passed": len(CHECKS), "failed": code, "diagnostic": DIAGNOSTIC, "model_calls": 0}))
    raise SystemExit(1)
