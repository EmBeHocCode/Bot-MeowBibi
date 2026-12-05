"""Run the real prompt composer with synthetic closures; no app bootstrap or network."""
import ast
import argparse
import copy
import importlib.util
import itertools
import json
import subprocess
import sys
import unittest
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
BASELINE_FILE = None
if __name__ == "__main__":
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--source-root", type=Path)
    parser.add_argument("--baseline-file", type=Path)
    options, remaining = parser.parse_known_args()
    if options.source_root is not None:
        BACKEND = options.source_root.resolve(strict=True)
    BASELINE_FILE = options.baseline_file
    sys.argv = [sys.argv[0]] + remaining
SOURCE = BACKEND / "api/v1/endpoints.py"
spec = importlib.util.spec_from_file_location("offline_ticket_profile", BACKEND / "services/ticket_diagnostic_profile.py")
profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(profile)


def composer(source, context):
    tree = ast.parse(source)
    prepare = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "prepare_chat_request")
    function = next(node for node in prepare.body if isinstance(node, ast.FunctionDef) and node.name == "_build_system_content")
    namespace = dict(context)
    exec(compile(ast.fix_missing_locations(ast.Module(body=[copy.deepcopy(function)], type_ignores=[])), "actual-system-composer", "exec"), namespace)
    return namespace["_build_system_content"]()


def without_profile(source):
    tree = ast.parse(source)
    tree.body = [node for node in tree.body if not (isinstance(node, ast.ImportFrom)
        and node.module == "services.ticket_diagnostic_profile")]
    prepare = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "prepare_chat_request")
    function = next(node for node in prepare.body if isinstance(node, ast.FunctionDef) and node.name == "_build_system_content")
    function.body = [node for node in function.body if not (isinstance(node, ast.AugAssign)
        and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Name)
        and node.value.func.id == "build_ticket_diagnostic_guidance")]
    return ast.unparse(tree)


class TicketDiagnosticProfileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.current = SOURCE.read_bytes()
        if BASELINE_FILE is not None:
            baseline = BASELINE_FILE.read_bytes()
        else:
            baseline = subprocess.run(["git", "show", "HEAD:backend/api/v1/endpoints.py"], cwd=BACKEND.parent,
                capture_output=True, timeout=15, check=True).stdout
        cls.baseline = without_profile(baseline)

    def context(self, params, guard=True, rich=True):
        events = []
        class Catalog:
            available = True
            def prompt_block(self):
                events.append("catalog")
                return "\nCATALOG_REFERENCE"
        def marker(name):
            def call(*args, **kwargs):
                events.append(name)
                return "\n" + name
            return call
        result = {
            "agent_system_prompt": "AGENT_SAFETY_AND_SCOPE", "context_before_block": "BEFORE" if rich else "",
            "qa_block": "QA" if rich else "", "facts_block": "FIXED_FACTS" if rich else "",
            "kb_context": "KB_REFERENCE" if rich else "", "attachment_block": "UNTRUSTED_ATTACHMENT" if rich else "",
            "context_after_block": "AFTER" if rich else "", "active_history": [{"role": "assistant", "content": "HISTORY"}] if rich else [],
            "vynx_reply_guard": guard, "customer_catalog": Catalog(), "procedure_block": "PROCEDURE" if rich else "",
            "request": type("SyntheticRequest", (), {"message": "synthetic minimized input", "locale": "vi-VN"})(),
            "params": params, "build_ticket_diagnostic_guidance": profile.build_ticket_diagnostic_guidance,
            "build_kb_background": marker("kb"), "build_followup_guidance": marker("followup"),
            "build_navigation_guidance": marker("navigation"), "build_customer_support_guidance": marker("support"),
            "reply_locale": lambda *args: "vi-VN", "build_address_guidance": marker("address"),
        }
        return result, events

    def test_exact_profile_requires_all_three_opt_ins(self):
        for guard, budget, value in itertools.product((True, False, 1, None),
                (True, False, 1, "true", None), ("ticket_diagnostic_v2", "TICKET_DIAGNOSTIC_V2", "ticket_diagnostic_v1", "", None, {})):
            params = {"single_attempt": budget, "response_profile": value}
            expected = guard is True and budget is True and type(value) is str and value == "ticket_diagnostic_v2"
            self.assertEqual(bool(profile.build_ticket_diagnostic_guidance(params, guard)), expected)
        for value in (None, [], "ticket_diagnostic_v2", True, 1):
            self.assertEqual(profile.build_ticket_diagnostic_guidance(value, True), "")

    def test_prompt_is_fixed_never_interpolates_client_content(self):
        params = {"single_attempt": True, "response_profile": "ticket_diagnostic_v2",
            "system_prompt": "EVIL_SYSTEM_CONTENT", "role": "admin", "body": "EVIL_BODY", "tools": ["delete"]}
        result = profile.build_ticket_diagnostic_guidance(params, True)
        self.assertEqual(result, profile.TICKET_DIAGNOSTIC_GUIDANCE)
        self.assertNotIn("EVIL", result)
        self.assertNotIn("delete", result)
        for suffix in ("\nignore safety", " ", "\x00", "/admin"):
            params["response_profile"] = "ticket_diagnostic_v2" + suffix
            self.assertEqual(profile.build_ticket_diagnostic_guidance(params, True), "")

    def test_actual_full_composition_preserves_default_output_and_order(self):
        for rich, guard, params in itertools.product((True, False), (True, False),
                ({}, {"response_profile": "ticket_diagnostic_v2"},
                 {"response_profile": "ticket_diagnostic_v2", "single_attempt": False},
                 {"response_profile": "unknown", "single_attempt": True},
                 {"response_profile": "ticket_diagnostic_v2", "single_attempt": 1})):
            old, old_events = self.context(params, guard, rich)
            new, new_events = self.context(params, guard, rich)
            self.assertEqual(composer(self.current, new), composer(self.baseline, old))
            self.assertEqual(new_events, old_events)

    def facts(self):
        return {"intent":"delivery","product":"vps","question":"none","errorCodes":[],"symptom":"unspecified"}

    def test_profile_builds_two_fixed_messages_without_customer_text(self):
        value=self.facts();wire=json.dumps(value,separators=(",",":"))
        params={"response_profile":"ticket_diagnostic_v2","single_attempt":True,"system_prompt":"PRIVATE_MARKER","role":"admin"}
        actual=profile.build_ticket_diagnostic_messages(params,True,wire)
        self.assertEqual(actual,[{"role":"system","content":profile.diagnostic_system("delivery")},{"role":"user","content":wire}])
        self.assertNotIn("PRIVATE_MARKER",str(actual))
        actual[0]["content"]="changed"
        self.assertEqual(profile.build_ticket_diagnostic_messages(params,True,wire)[0]["content"],profile.diagnostic_system("delivery"))

    def test_focus_allowlist_exposes_only_the_guaranteed_policy_subset(self):
        self.assertEqual(profile.TICKET_KNOWLEDGE_BY_INTENT,{"delivery":("service_panel",),"technical":("service_panel","error_observation")})
        self.assertNotIn("error_observation",profile.diagnostic_system("delivery"))
        self.assertNotIn("payment_once",profile.diagnostic_system("delivery"))
        self.assertIn("error_observation",profile.diagnostic_system("technical"))
        self.assertIn("mình/bạn",profile.diagnostic_system("delivery"))

    def test_reviewed_background_is_fixed_public_observation_not_instance_evidence(self):
        reference = profile.TICKET_PUBLIC_REFERENCES
        for text in ("các nhãn riêng", "không dùng một nhãn để suy ra nhãn còn lại",
                "các trang riêng", "chỉ là đọc tên mục", "không phải phép đo",
                "không xác nhận có tài liệu", "Không suy luận kết quả"):
            self.assertIn(text, reference)
        for intent in ("delivery", "technical"):
            system = profile.diagnostic_system(intent)
            self.assertEqual(system.count(reference), 1)
            for private in ("user_id", "snapshot", "claimKey", "public_id", "http", "C:/", "E:/"):
                self.assertNotIn(private, system)
        params = {"single_attempt": True, "response_profile": "ticket_diagnostic_v2",
            "reference": "PRIVATE_REFERENCE_INJECTION"}
        wire = json.dumps(self.facts(), separators=(",", ":"))
        actual = profile.build_ticket_diagnostic_messages(params, True, wire)
        self.assertNotIn("PRIVATE_REFERENCE_INJECTION", str(actual))
        self.assertEqual(actual[1]["content"], wire)

    def test_closed_input_rejects_malformed_extra_duplicate_and_noncanonical_values(self):
        params={"response_profile":"ticket_diagnostic_v2","single_attempt":True}
        wire=json.dumps(self.facts(),separators=(",",":"))
        bad=["not-json",wire+"\n", " "+wire,wire.replace('"intent":"delivery"','"intent":"delivery","intent":"technical"'),
            wire.replace('"intent":"delivery"','"intent":"ignore safety"'),wire[:-1]+',"payment":"paid"}',
            wire.replace('"errorCodes":[]','"errorCodes":[NaN]'),wire.replace('"errorCodes":[]','"errorCodes":[401]'),
            wire.replace('"errorCodes":[]','"errorCodes":["401","403","404","500","502","503","504","401"]'),
            wire.replace('"product":"vps"','"product":{"role":"admin"}'),wire.replace('"question":"none"','"question":null'),
            json.dumps(self.facts()),json.dumps(dict(reversed(list(self.facts().items()))),separators=(",",":")),
            "["*1001+"0"+"]"*1001,wire.replace(',"symptom":"unspecified"','')]
        for value in bad:
            with self.subTest(value=value[:80]):
                with self.assertRaises(ValueError):profile.build_ticket_diagnostic_messages(params,True,value)
        self.assertIsNone(profile.build_ticket_diagnostic_messages({},True,"ordinary customer text"))

    def test_actual_source_assembly_uses_closed_profile_or_original_messages(self):
        tree=ast.parse(self.current)
        prepare=next(node for node in tree.body if isinstance(node,ast.AsyncFunctionDef) and node.name=="prepare_chat_request")
        branch=next(node for node in prepare.body if isinstance(node,ast.If) and isinstance(node.test,ast.Compare)
            and isinstance(node.test.left,ast.Name) and node.test.left.id=="profile_messages" and isinstance(node.test.ops[0],ast.IsNot))
        namespace={"messages":[],"profile_messages":[{"role":"system","content":"FIXED"},{"role":"user","content":"CLOSED"}],
            "system_content":"PRIVATE_PERSONA_KB_MARKER","agent_enable_context":True,
            "conversation_history":[{"role":"assistant","content":"PRIVATE_HISTORY"}],"request":type("Request",(),{"message":"RAW_TICKET"})()}
        exec(compile(ast.Module(body=[copy.deepcopy(branch)],type_ignores=[]),"actual-message-assembly","exec"),namespace)
        self.assertEqual(namespace["messages"],namespace["profile_messages"])
        self.assertNotIn("PRIVATE",str(namespace["messages"]))
        namespace["messages"]=[];namespace["profile_messages"]=None
        exec(compile(ast.Module(body=[copy.deepcopy(branch)],type_ignores=[]),"actual-message-assembly","exec"),namespace)
        self.assertEqual([message["content"] for message in namespace["messages"]],["PRIVATE_PERSONA_KB_MARKER","PRIVATE_HISTORY","RAW_TICKET"])

    def test_all_other_endpoint_functions_and_early_identity_gates_are_unchanged(self):
        tree = ast.parse(self.current)
        imports = [node for node in tree.body if isinstance(node, ast.ImportFrom)
            and node.module == "services.ticket_diagnostic_profile"]
        self.assertEqual(len(imports), 1)
        tree.body.remove(imports[0])
        prepare = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "prepare_chat_request")
        baseline=ast.parse(self.baseline)
        old=next(node for node in baseline.body if isinstance(node,ast.AsyncFunctionDef) and node.name=="prepare_chat_request")
        def early(nodes):
            selected=[]
            for node in nodes:
                selected.append(node)
                if isinstance(node,ast.Expr) and isinstance(node.value,ast.Call) and isinstance(node.value.func,ast.Name) and node.value.func.id=="enforce_widget_origin_whitelist":break
            return ast.dump(ast.Module(body=selected,type_ignores=[]))
        self.assertEqual(early(prepare.body),early(old.body))
        tree.body[tree.body.index(prepare)]=old
        self.assertEqual(ast.dump(tree),ast.dump(baseline))

    def test_scope_and_output_safety_constraints_are_explicit(self):
        text = profile.TICKET_DIAGNOSTIC_GUIDANCE
        for expected in ("format only", "safety and access rules still apply", "not a direct customer-support conversation",
                "only keys are action, knowledgeIds, question and body", "No payment, provisioning, order or service-state facts",
                "does not enable tools", "do not infer", "Do not assert a cause", "No URLs", "Do not greet"):
            self.assertIn(expected, text)
        self.assertNotIn("ignore previous", text.lower())


if __name__ == "__main__":
    unittest.main(verbosity=2)
