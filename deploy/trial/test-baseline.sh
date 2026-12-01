#!/usr/bin/env bash
set -euo pipefail

image=${1:-basjoo-trial-backend:b1-20261201}
case "$image" in
  basjoo-trial-backend:b0-20261130|basjoo-trial-backend:b1-20261201) ;;
  *) printf 'Refusing an unexpected image\n' >&2; exit 2 ;;
esac
docker=(sudo -n docker --host unix:///var/run/docker.sock)
qname=basjoo-b1-test-qdrant
qcreated=false
cleanup() {
  if "$qcreated"; then
    "${docker[@]}" stop --time 5 "$qname" >/dev/null
  fi
}
trap cleanup EXIT
if "${docker[@]}" container inspect "$qname" >/dev/null 2>&1; then
  printf 'Test container already exists; refusing to touch it\n' >&2
  exit 2
fi

# No host volumes, no external network, and no real credential environment.
"${docker[@]}" run -d --rm --name "$qname" --network none \
  --cgroup-parent basjoo-trial.slice --cpus 0.5 --memory 256m \
  --memory-swap 384m --pids-limit 128 \
  --tmpfs /qdrant/storage:rw,size=128m \
  --tmpfs /qdrant/snapshots:rw,size=32m \
  -e QDRANT__TELEMETRY_DISABLED=true \
  sha256:d277592721d2e3b73f9b797b53cf05e6a5bb2134f6d13fdbda4ca51782afbcac >/dev/null
qcreated=true
ready=false
for attempt in {1..30}; do
  if "${docker[@]}" exec "$qname" bash -lc \
    "exec 3<>/dev/tcp/127.0.0.1/6333; printf 'GET /readyz HTTP/1.1\r\nHost: localhost\r\n\r\n' >&3; timeout 5 grep -q '200 OK' <&3" 2>/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
"$ready" || { printf 'Temporary Qdrant failed readiness\n' >&2; exit 1; }

"${docker[@]}" run --rm --network "container:$qname" --read-only \
  --cgroup-parent basjoo-trial.slice --cpus 0.5 --memory 512m \
  --memory-swap 640m --pids-limit 128 \
  --tmpfs /tmp:rw,size=64m,mode=1777 \
  --tmpfs /app/.pytest_dbs:rw,size=128m,mode=1777 \
  --tmpfs /app/.pytest_uploads:rw,size=32m,mode=1777 \
  --tmpfs /app/data:rw,size=16m,mode=1777 \
  -e BASJOO_TEST_MODE=1 -e PYTHONDONTWRITEBYTECODE=1 \
  -e PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 \
  -e DATABASE_URL=sqlite:////tmp/b1-test.db \
  -e SECRET_KEY=b1-synthetic-test-only-not-production \
  -e DEFAULT_AGENT_ID=agt_000000000b11 \
  -e SECRET_KEY_FILE=/tmp/b1-secret.key \
  -e ENCRYPTION_KEY_FILE=/tmp/b1-encryption.key \
  -e REDIS_URL=redis://127.0.0.1:16379/0 \
  -e QDRANT_URL=http://127.0.0.1:6333 \
  --entrypoint python "$image" -m pytest -p pytest_asyncio.plugin \
  -p no:cacheprovider tests/test_qdrant_dimension_guard.py \
  tests/test_kb_retrieval.py tests/test_embedding_key_from_kb.py \
  tests/test_keyword_fallback.py -q --tb=short
