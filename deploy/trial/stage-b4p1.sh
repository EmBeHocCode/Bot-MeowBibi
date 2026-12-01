#!/usr/bin/env bash
set -euo pipefail
d=(sudo -n docker --host unix:///var/run/docker.sock)
base=/home/ubuntu/basjoo-trial
archive=$base/basjoo-b4p1-20261201.tgz
release=$base/releases/b4p1-20261201
[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(sha256sum "$archive" | cut -d' ' -f1)" = 14a8e6bb47809fb096eac394f57f89deff1cfa66c090a80b346c72d3ec79ca37 ]
[ ! -e "$release" ]
[ "$(readlink "$base/current")" = "$base/releases/b4-20261201/ready" ]
mkdir -p "$release/ready"
tar -xzf "$archive" -C "$release/ready"
cd "$release/ready"
"${d[@]}" build --network none --pull=false -f deploy/trial/b4p1-backend.Dockerfile -t basjoo-trial-backend:b4p1-20261201 .
printf 'B4 history candidate built; running services unchanged.\n'
