#!/bin/sh
set -eu
root=/home/ubuntu/basjoo-trial/b3
systemctl show basjoo-vynx-guides.service -p Result -p ExecMainStatus
systemctl show basjoo-vynx-guides.timer -p ActiveState -p NextElapseUSecRealtime
cat "$root/state/last-run.json"
printf '\n'
sudo -n docker --host unix:///var/run/docker.sock ps --filter label=com.docker.compose.project=basjoo-trial --format '{{.Names}} {{.ID}} {{.Status}}'
sudo -n docker --host unix:///var/run/docker.sock logs --since 2026-11-30T20:45:30Z basjoo-trial-backend-1 2>&1 | awk '
 /HTTP Request: POST https:\/\/generativelanguage.googleapis.com\/v1beta\/openai\/chat\/completions/ {calls++}
 /Retrying request/ {retries++}
 /Traceback|ERROR/ {errors++}
 END {printf "B3 provider POST log lines=%d retries=%d error-matches=%d\n",calls,retries,errors}'
df -B1 /
free -m
