#!/bin/sh
set -eu
if [ "${SSH_ORIGINAL_COMMAND:-}" != "catalog-v1" ]; then
    echo PUBLIC_CATALOG_COMMAND_DENIED >&2
    exit 126
fi
base=/home/ubuntu/basjoo-trial/catalog-sync
exec /usr/bin/flock -n "$base/.receiver-process.lock" /usr/bin/timeout --kill-after=5s 40s /usr/bin/sudo -n /usr/bin/docker run --rm -i \
    --network none --read-only --log-driver none --cpus .25 --memory 192m --pids-limit 64 \
    --cap-drop ALL --security-opt no-new-privileges --user 1000:999 \
    --tmpfs /tmp:rw,noexec,nosuid,size=16m \
    --mount type=bind,src="$base/catalog_receiver.py",dst=/opt/catalog_receiver.py,readonly \
    --mount type=bind,src="$base/vynx_catalog.py",dst=/opt/vynx_catalog.py,readonly \
    --mount type=bind,src="$base/data",dst=/catalog \
    --entrypoint python sha256:2d5330c89594a9e6ef016dc659a7711ed37b45d8393247b8e5364a3684e39094 \
    -I /opt/catalog_receiver.py --schema-file /opt/vynx_catalog.py --directory /catalog \
    --agent-id agt_bf652d192eb5 --workspace-id 2
