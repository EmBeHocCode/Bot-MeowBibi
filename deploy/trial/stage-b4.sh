#!/usr/bin/env bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
base=/home/ubuntu/basjoo-trial
release=$base/releases/b4-20261201
archive=$base/basjoo-b4-20261201.tgz
expected=a58c70e3e1eaf6c37428b60b960512c9c88f1c8abf47ecbcfcffde250568ca24
[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(sha256sum "$archive" | cut -d' ' -f1)" = "$expected" ]
[ ! -e "$release" ]
[ "$(readlink "$base/current")" = "$base/releases/time-20261201/ready" ]
mkdir -p "$release/ready"
tar -xzf "$archive" -C "$release/ready"
cd "$release/ready"
"${d[@]}" build --network none --pull=false -f deploy/trial/b4-backend.Dockerfile -t basjoo-trial-backend:b4-20261201 .
"${d[@]}" build --network none --pull=false -f deploy/trial/b4-web.Dockerfile -t basjoo-trial-web:b4-20261201 .
printf 'B4 images built offline; existing services unchanged.\n'
