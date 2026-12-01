#!/usr/bin/env bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
ready=/home/ubuntu/basjoo-trial/releases/b4-20261201/ready
image=basjoo-trial-backend:b4-20261201
extra=()
selection=(tests/test_qdrant_dimension_guard.py tests/test_kb_retrieval.py
  tests/test_embedding_key_from_kb.py tests/test_keyword_fallback.py
  tests/test_fixed_facts_prompt.py tests/test_qa_items.py
  tests/test_i18n_catalog.py tests/test_reply_guidance_prompt.py
  tests/test_escalation_rules_prompt.py tests/test_auth_regression.py
  tests/test_visitor_identity.py tests/test_chat_stream_slow_first_token.py)
case "${1:-b4}" in
  b4) ;;
  history-red)
    extra=(--mount type=bind,src=/home/ubuntu/basjoo-trial/b4-history-test.py,dst=/history-test.py,readonly)
    selection=(tests/test_reply_guidance_prompt.py -k equal_timestamp)
    ;;
  b4p1)
    ready=/home/ubuntu/basjoo-trial/releases/b4p1-20261201/ready
    image=basjoo-trial-backend:b4p1-20261201
    ;;
  b4p2)
    ready=/home/ubuntu/basjoo-trial/releases/b4p2-20261201/ready
    image=basjoo-trial-backend:b4p2-20261201
    ;;
  quality|quality-release)
    ready=/home/ubuntu/basjoo-trial/releases/b4p2-20261201/ready
    image=basjoo-trial-backend:b4p2-20261201
    extra=(--mount type=bind,src=/home/ubuntu/basjoo-trial/checks/quality-20261201/overlay,dst=/overlay,readonly)
    if [ "$1" = quality-release ]; then
      ready=/home/ubuntu/basjoo-trial/releases/quality-20261201/ready
      image=basjoo-trial-backend:quality-20261201
      extra=()
    fi
    selection+=(tests/test_vynx_navigation.py tests/test_vynx_navigation_chat.py
      tests/test_llm_service.py tests/test_provider_default_models.py)
    ;;
  *) exit 2 ;;
esac
q=basjoo-b4-test-qdrant
r=basjoo-b4-test-redis
qcreated=false
rcreated=false
cleanup() {
  if "$rcreated"; then "${d[@]}" stop --time 3 "$r" >/dev/null; fi
  if "$qcreated"; then "${d[@]}" stop --time 3 "$q" >/dev/null; fi
}
trap cleanup EXIT
for name in "$q" "$r"; do
  if "${d[@]}" container inspect "$name" >/dev/null 2>&1; then
    printf 'Test container exists; refusing to touch it\n' >&2; exit 2
  fi
done
"${d[@]}" run -d --rm --name "$q" --network none \
  --cgroup-parent basjoo-trial.slice --cpus .4 --memory 256m --memory-swap 384m --pids-limit 128 \
  --tmpfs /qdrant/storage:rw,size=128m --tmpfs /qdrant/snapshots:rw,size=32m \
  -e QDRANT__TELEMETRY_DISABLED=true \
  sha256:d277592721d2e3b73f9b797b53cf05e6a5bb2134f6d13fdbda4ca51782afbcac >/dev/null
qcreated=true
"${d[@]}" run -d --rm --name "$r" --network "container:$q" \
  --cgroup-parent basjoo-trial.slice --cpus .1 --memory 64m --memory-swap 96m --pids-limit 64 \
  --tmpfs /data:rw,size=32m \
  sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe \
  redis-server --save '' --appendonly no >/dev/null
rcreated=true
ready_q=false
for attempt in {1..30}; do
  if "${d[@]}" exec "$q" bash -lc \
    "exec 3<>/dev/tcp/127.0.0.1/6333; printf 'GET /readyz HTTP/1.1\r\nHost: localhost\r\n\r\n' >&3; timeout 5 grep -q '200 OK' <&3" 2>/dev/null; then
    ready_q=true; break
  fi
  sleep 1
done
"$ready_q"
[ "$("${d[@]}" exec "$r" redis-cli ping)" = PONG ]
# The only bind is reviewed source, read-only. Every data path is tmpfs.
# Redis and Qdrant share a network-none namespace, not the trial network.
"${d[@]}" run --rm --network "container:$q" --read-only \
  --cgroup-parent basjoo-trial.slice --cpus .5 --memory 512m --memory-swap 640m --pids-limit 128 \
  --mount "type=bind,src=$ready/backend,dst=/source,readonly" --workdir /candidate \
  "${extra[@]}" \
  --tmpfs /tmp:rw,size=64m,mode=1777 --tmpfs /app/data:rw,size=16m,mode=1777 \
  --tmpfs /candidate:rw,size=192m,mode=1777 \
  -e BASJOO_TEST_MODE=1 -e PYTHONDONTWRITEBYTECODE=1 -e PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 \
  -e DATABASE_URL=sqlite:////tmp/b4-synthetic.db -e SECRET_KEY=b4-synthetic-test-only \
  -e DEFAULT_AGENT_ID=agt_000000000b44 -e SECRET_KEY_FILE=/tmp/b4-secret.key \
  -e ENCRYPTION_KEY_FILE=/tmp/b4-encryption.key -e REDIS_URL=redis://127.0.0.1:6379/0 \
  -e QDRANT_URL=http://127.0.0.1:6333 \
  --entrypoint sh "$image" \
  -c 'set -eu; cp -R /source/. /candidate/; if [ -f /history-test.py ]; then cp /history-test.py /candidate/tests/test_reply_guidance_prompt.py; fi; if [ -d /overlay/backend ]; then cp -R /overlay/backend/. /candidate/; fi; exec python -m pytest "$@"' b4-tests \
  -p pytest_asyncio.plugin -p no:cacheprovider -q --tb=short \
  "${selection[@]}"
