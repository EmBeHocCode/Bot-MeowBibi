"""Strict HTTPS state acceptance; no chat sends, tool reads or model calls."""
import http.cookiejar
import json
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://p3.vynx.invalid:9443"
INPUT = json.load(sys.stdin)
TLS = ssl.create_default_context(cafile="/p3-trust/ca-bundle.pem")
CHECKS = []


def check(value, label):
    if not value:
        raise RuntimeError(label)
    CHECKS.append(label)


def client():
    return urllib.request.build_opener(urllib.request.HTTPSHandler(context=TLS),
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def request(opener, path, data=None):
    body = None if data is None else urllib.parse.urlencode(data).encode()
    try:
        response = opener.open(BASE + path, body, timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.code, response.read().decode("utf-8"), response.headers


def state(opener, query="action=state"):
    status, raw, headers = request(opener, "/model/admin/meow-ai?" + query)
    data = json.loads(raw)
    check("no-store" in headers.get("Cache-Control", ""), "state_private_no_store")
    check(headers.get("X-Content-Type-Options") == "nosniff", "state_nosniff")
    check(INPUT["login_password"] not in raw and "/p3-php-private" not in raw
          and not re.search(r"ticket|delegation|password|api_key|read_key", raw, re.I), "state_no_private_material")
    return status, data


def login(role):
    opener = client()
    status, html, _ = request(opener, "/p3/login")
    csrf = re.search(r'name="csrf_token"[^>]*value="([^"]+)"', html)
    check(status == 200 and csrf is not None, role + "_login_form")
    status, _, _ = request(opener, "/p3/login", {"csrf_token": csrf[1],
        "username": "p3_" + role, "password": INPUT["login_password"]})
    check(status in {200, 403, 404}, role + "_login")
    return opener


try:
    status, denied = state(client())
    check(status in {401, 403} and denied["status"] == "error", "guest_denied")
    for role in ["admin", "staff", "sp_admin", "member"]:
        opener = login(role)
        status, data = state(opener)
        if role == "member":
            check(status == 403, "member_denied")
            continue
        manage = role == "admin"
        check(status == 200 and data["status"] == "success", role + "_state_success")
        check(data["configured"] is True and data["storage_ready"] is True, role + "_honest_staging_readiness")
        check(data["can_manage"] is manage, role + "_unchanged_rbac")
        expected = {"status", "configured", "storage_ready", "settings", "participants", "can_manage"}
        check(set(data) == expected | ({"duty"} if manage else set()), role + "_exact_response_keys")
        if not manage:
            check(set(data["settings"]) == {"enabled", "max_message"}, role + "_settings_filtered")
        status, default = state(opener, "")
        check(status == 200 and default["configured"], role + "_default_state")
        status, forged = state(opener, "action=state&role=admin&user_id=101&configured=1")
        check(status == 200 and forged["can_manage"] is manage, role + "_browser_identity_ignored")
        status, raw, _ = request(opener, "/model/admin/meow-ai", {"action": "create", "csrf_token": "wrong"})
        check(status == 403, role + "_csrf_still_required")
        status, _, _ = request(opener, "/model/admin/meow-ai?action=connection")
        check(status == 403, role + "_legacy_mutation_blocked")
    print(json.dumps({"passed": len(CHECKS), "checks": CHECKS, "https_verified": True,
        "model_calls": 0, "chat_sends": 0}))
except Exception as error:
    label = str(error) if isinstance(error, RuntimeError) and len(str(error)) < 100 else type(error).__name__
    print(json.dumps({"passed": len(CHECKS), "failed": label, "model_calls": 0}))
    raise SystemExit(1)
