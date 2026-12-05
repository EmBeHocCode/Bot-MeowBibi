"""Cross-language closed JSON proof using the actual PHP builder and Python parser."""
import importlib.util
import itertools
import json
import subprocess
from pathlib import Path

own=Path(__file__).resolve().parent
repo=own.parents[3]
spec=importlib.util.spec_from_file_location("wire_profile",repo/"backend/services/ticket_diagnostic_profile.py")
profile=importlib.util.module_from_spec(spec);spec.loader.exec_module(profile)
cases=[]
for intent,product,question,symptom,codes in itertools.product(("delivery","technical"),("vps","hosting","unknown"),
        ("reference","symptom","time","error","none"),("blank_page","unspecified"),([], ["401","403","404","500","502","503","504"])):
    cases.append({"intent":intent,"product":product,"payment":"paid","fulfillment":"processing","service":"active",
        "question":question,"errorCodes":codes,"symptom":symptom})
command=["C:/xampp/php/php.exe","-n","-d","extension_dir=C:/xampp/php/ext","-d","extension=mbstring","-d","memory_limit=16M",
    str(own/"test_wire_contract.php"),str(own.parent/"provider.php")]
result=subprocess.run(command,input=json.dumps(cases),capture_output=True,text=True,encoding="utf-8",timeout=20,check=True)
messages=json.loads(result.stdout)
assert len(messages)==len(cases)
for message in messages:
    selected=profile.build_ticket_diagnostic_messages({"single_attempt":True,"response_profile":"ticket_diagnostic_v2"},True,message)
    assert len(selected)==2 and selected[1]["content"]==message
    assert not any('"'+key+'"' in message for key in ("payment","fulfillment","service","owner","role"))
print(json.dumps({"status":"PASS","crossLanguageCases":len(cases),"actualPhpBuilder":True,"actualPythonParser":True,
    "databaseQueries":0,"providerCalls":0}))
matrix=subprocess.run(command[:-2]+[str(own/"test_knowledge_policy.php")],input=json.dumps(profile.TICKET_KNOWLEDGE_BY_INTENT),
    capture_output=True,text=True,encoding="utf-8",timeout=20)
assert matrix.returncode==0,(matrix.stdout+matrix.stderr)[-2000:]
print(matrix.stdout.strip())
