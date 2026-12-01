#!/bin/sh
set -eu
base=/home/ubuntu/basjoo-trial
archive=$base/basjoo-time-20261201.tgz
release=$base/releases/time-20261201
expected=83d05a9ee6a4e057abb715efde72c3942125c91b506c9a974b600d75ed4a8127
[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(sha256sum "$archive" | cut -d' ' -f1)" = "$expected" ]
[ ! -e "$release" ]
mkdir -p "$release/ready"
tar -xzf "$archive" -C "$release/ready"
cd "$release/ready"
sudo -n docker --host unix:///var/run/docker.sock build --network none --pull=false \
  -f deploy/trial/timezone.Dockerfile -t basjoo-trial-web:time-20261201 .
sudo -n docker --host unix:///var/run/docker.sock run -d --name basjoo-trial-web-time-check \
  --label basjoo.trial-test=timezone --network basjoo-trial_trial --cgroup-parent basjoo-trial.slice \
  --memory 96m --memory-swap 128m --cpus .25 --restart no \
  --log-opt max-size=5m --log-opt max-file=2 basjoo-trial-web:time-20261201
sleep 3
sudo -n docker --host unix:///var/run/docker.sock exec basjoo-trial-web-time-check \
  wget -qO- http://127.0.0.1:8080/health
sudo -n docker --host unix:///var/run/docker.sock exec basjoo-trial-web-time-check \
  sh -c 'grep -q Asia/Ho_Chi_Minh /usr/share/nginx/html/assets/index-*.js'
echo 'Timezone web candidate healthy; existing services not replaced.'
