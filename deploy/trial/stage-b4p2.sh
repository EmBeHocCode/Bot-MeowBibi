#!/usr/bin/env bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
base=/home/ubuntu/basjoo-trial
archive=$base/basjoo-b4p2-20261201.tgz
release=$base/releases/b4p2-20261201
[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(sha256sum "$archive" | cut -d' ' -f1)" = eee27efccbfd69a40109a75280bb81921cdeaa169fdb0d9c06867bc7ccce8406 ]
[ ! -e "$release" ]
[ "$(readlink "$base/current")" = "$base/releases/b4-20261201/ready" ]
mkdir -p "$release/ready"
tar -xzf "$archive" -C "$release/ready"
cd "$release/ready"
"${d[@]}" build --network none --pull=false -f deploy/trial/b4p2-backend.Dockerfile -t basjoo-trial-backend:b4p2-20261201 .
printf 'Final B4 backend/SDK candidate built; running services unchanged.\n'
