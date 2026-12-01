# B1 trial operations

> Historical B1/B2 runbook, not the current release/rollback target. Read the
> latest PROGRESS.md entries and repository README before using any commands.
> Retained image names and artifact approvals below must not be reused blindly.

AWS: `/home/ubuntu/basjoo-trial/current` points to the selected source release.
The original `/home/ubuntu/basjoo-trial/release` and B0 image are retained.
Commands below affect only the isolated `basjoo-trial` Compose project.

## Update or restart the backend only

```sh
cd /home/ubuntu/basjoo-trial/current
sudo -n docker --host unix:///var/run/docker.sock compose -f deploy/trial/compose.yaml up -d --no-build --no-deps --pull never backend
sudo -n docker --host unix:///var/run/docker.sock compose -f deploy/trial/compose.yaml ps
# Once backend is healthy, refresh only the trial proxy's upstream DNS:
sudo -n docker --host unix:///var/run/docker.sock exec basjoo-trial-web-1 nginx -s reload
curl -fsS http://100.116.247.49:8085/health
```

## Roll back B1 to B0

```sh
cd /home/ubuntu/basjoo-trial/current
sudo -n docker --host unix:///var/run/docker.sock compose -f deploy/trial/compose.yaml -f deploy/trial/compose.rollback.yaml up -d --no-build --no-deps --pull never backend
# Once backend is healthy:
sudo -n docker --host unix:///var/run/docker.sock exec basjoo-trial-web-1 nginx -s reload
curl -fsS http://100.116.247.49:8085/health
```

B0 and B1 use the same application code/schema, except the Qdrant client pin.
Do not restore/reset a database, regenerate keys, or remove volumes for rollback.
Existing runtime volumes hold data and credentials and are NOT in source archives.
Never run `down -v` or prune rollback images. `restart: no` remains intentional.

## Reproduce isolated tests

```sh
bash deploy/trial/test-baseline.sh basjoo-trial-backend:b1-20261201
```

The test runner uses temporary SQLite, Qdrant tmpfs and a network namespace with
no external network. It does not attach any application runtime volume.
`runtime-lock.json` records image IDs and installed package versions. Rebuilding
from registry tags alone is not an exact substitute for those retained images.

## B2 web rollback

```sh
cd /home/ubuntu/basjoo-trial/current
sudo -n docker --host unix:///var/run/docker.sock compose -f deploy/trial/compose.yaml -f deploy/trial/compose.rollback-web.yaml up -d --no-build --no-deps --pull never web
```

This changes only the trial web image, not the API image or data volumes. To stop
paid AI calls, pause only Gemini Demo in the Agents screen; do not stop Meow-AI.
