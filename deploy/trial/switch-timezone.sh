#!/bin/bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
base=/home/ubuntu/basjoo-trial
ready=$base/releases/time-20261201/ready
old=$base/releases/b2-20261201/ready
rollback() {
  "${d[@]}" compose -f "$old/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never web
  if [ -L "$base/current" ]; then ln -s "$old" "$base/rollback-time-20261201"; mv -Tf "$base/rollback-time-20261201" "$base/current"; fi
}
trap 'rollback' ERR
"${d[@]}" compose -f "$ready/deploy/trial/compose.yaml" up -d --no-deps --no-build --pull never web
healthy=false
for attempt in {1..20}; do
  if [ "$("${d[@]}" inspect basjoo-trial-web-1 --format '{{.State.Health.Status}}')" = healthy ]; then healthy=true; break; fi
  sleep 2
done
"$healthy"
curl -fsS http://100.116.247.49:8085/health
"${d[@]}" exec basjoo-trial-web-1 sh -c 'grep -q Asia/Ho_Chi_Minh /usr/share/nginx/html/assets/index-*.js'
[ -L "$base/current" ]
ln -s "$ready" "$base/current-time-20261201"
mv -Tf "$base/current-time-20261201" "$base/current"
trap - ERR
# This is our temporary candidate with no volumes, not an existing application container.
[ "$("${d[@]}" inspect basjoo-trial-web-time-check --format '{{index .Config.Labels "basjoo.trial-test"}}')" = timezone ]
"${d[@]}" stop basjoo-trial-web-time-check
"${d[@]}" rm basjoo-trial-web-time-check
echo 'Only trial web switched; B2 image and release retained.'
