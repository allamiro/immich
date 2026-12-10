#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
project=${SMOKE_PROJECT:-allamiro-hardened-smoke}
address=${SMOKE_ADDRESS:-127.0.0.1}
port=${SMOKE_PORT:-2283}
timeout_seconds=${SMOKE_TIMEOUT:-600}
keep=${SMOKE_KEEP:-0}
extra_files=("$@")

services=(immich-server immich-machine-learning database redis)
internal_services=(immich-machine-learning database redis)
admin_email=admin@example.com
admin_password=$(openssl rand -hex 16)
failures=0

for tool in docker curl jq openssl; do
  command -v "$tool" > /dev/null || { echo "missing tool: $tool" >&2; exit 2; }
done

work=$(mktemp -d)
chmod 0755 "$work"

compose() {
  local files=(-f "$here/docker-compose.yml" -f "$work/smoke.override.yml")
  local file
  for file in "${extra_files[@]+"${extra_files[@]}"}"; do
    files+=(-f "$file")
  done
  docker compose -p "$project" --project-directory "$work" "${files[@]}" "$@"
}

cleanup() {
  local status=$?
  if [[ $status -ne 0 ]]; then
    compose ps -a || true
    compose logs --no-color --tail 80 || true
  fi
  if [[ "$keep" == 1 ]]; then
    echo "kept project $project in $work"
  else
    compose down -v --remove-orphans > /dev/null 2>&1 || true
    rm -rf "$work"
  fi
  exit "$status"
}
trap cleanup EXIT

pass() { echo "PASS $*"; }
fail() { echo "FAIL $*"; failures=$((failures + 1)); }
check() {
  local description=$1 expected=$2 actual=$3
  if [[ "$actual" == "$expected" ]]; then pass "$description: $actual"; else fail "$description: expected '$expected', got '$actual'"; fi
}

set_env() {
  local key=$1 value=$2
  if grep -q "^${key}=" "$work/.env"; then
    sed -i.bak "s|^${key}=.*|${key}=${value}|" "$work/.env" && rm -f "$work/.env.bak"
  else
    echo "${key}=${value}" >> "$work/.env"
  fi
}

cp "$here/example.env" "$work/.env"
set_env UPLOAD_LOCATION smoke-library
set_env DB_DATA_LOCATION smoke-postgres
set_env PUBLISH_ADDRESS "$address"
set_env PUBLISH_PORT "$port"
[[ -z "${ALLAMIRO_VERSION:-}" ]] || set_env ALLAMIRO_VERSION "$ALLAMIRO_VERSION"
[[ -z "${IMMICH_VERSION:-}" ]] || set_env IMMICH_VERSION "$IMMICH_VERSION"
mkdir -p "$work/secrets"
openssl rand -hex 24 > "$work/secrets/db_password"
chmod 0644 "$work/secrets/db_password"
cat > "$work/smoke.override.yml" << 'EOF'
volumes:
  smoke-library:
  smoke-postgres:
EOF

app_uid=$(grep '^APP_UID=' "$work/.env" | cut -d= -f2)
app_gid=$(grep '^APP_GID=' "$work/.env" | cut -d= -f2)
server_image="ghcr.io/allamiro/allamiro-photos-server:$(grep '^ALLAMIRO_VERSION=' "$work/.env" | cut -d= -f2)"
echo "project $project, server $server_image, ML $(grep '^IMMICH_VERSION=' "$work/.env" | cut -d= -f2), http://$address:$port"

container() { compose ps -a -q "$1"; }

network_internal_flags() {
  docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$1" | grep . |
    xargs docker network inspect -f '{{.Internal}}'
}

wait_healthy() {
  local deadline=$((SECONDS + timeout_seconds)) service id state health pending
  while true; do
    pending=0
    for service in "${services[@]}"; do
      id=$(container "$service")
      if [[ -z "$id" ]]; then pending=1; continue; fi
      state=$(docker inspect -f '{{.State.Status}}' "$id")
      health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id")
      if [[ "$state" == exited || "$health" == unhealthy ]]; then
        echo "$service is $state/$health" >&2
        return 1
      fi
      [[ "$health" == healthy ]] || pending=1
    done
    [[ $pending -eq 1 ]] || return 0
    if [[ $SECONDS -ge $deadline ]]; then
      echo "services not healthy after ${timeout_seconds}s" >&2
      return 1
    fi
    sleep 5
  done
}

api() {
  local method=$1 path=$2
  shift 2
  curl -fsS -X "$method" "http://$address:$port/api$path" "$@"
}

login() {
  api POST /auth/login -H 'Content-Type: application/json' \
    -d "$(jq -n --arg email "$admin_email" --arg password "$admin_password" '{email: $email, password: $password}')" |
    jq -er .accessToken
}

check_thumbnails() {
  local token=$1 asset_id=$2 size type
  for size in thumbnail preview; do
    type=$(curl -fsS -o /dev/null -w '%{content_type}' -H "Authorization: Bearer $token" \
      "http://$address:$port/api/assets/$asset_id/thumbnail?size=$size")
    if [[ "$type" == image/* ]]; then pass "$size served as $type"; else fail "$size served as '$type'"; fi
  done
}

compose up -d --quiet-pull
wait_healthy
pass "all services healthy"
check "prepare-volumes exit code" 0 "$(docker inspect -f '{{.State.ExitCode}}' "$(container prepare-volumes)")"

for service in "${services[@]}" prepare-volumes; do
  id=$(container "$service")
  check "$service read-only root" true "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' "$id")"
  check "$service CapDrop" '["ALL"]' "$(docker inspect -f '{{json .HostConfig.CapDrop}}' "$id")"
  check "$service no-new-privileges" true "$(docker inspect -f '{{json .HostConfig.SecurityOpt}}' "$id" | jq 'index("no-new-privileges:true") != null')"
  check "$service log rotation" true "$(docker inspect -f '{{json .HostConfig.LogConfig}}' "$id" | jq '.Type == "json-file" and (.Config["max-size"] | length > 0) and (.Config["max-file"] | length > 0)')"
  check "$service limits" true "$(docker inspect -f '{{json .HostConfig}}' "$id" | jq '.Memory > 0 and .NanoCpus > 0 and .PidsLimit > 0')"
done

check "prepare-volumes CapAdd" '["CHOWN"]' "$(docker inspect -f '{{json .HostConfig.CapAdd}}' "$(container prepare-volumes)" | jq -c 'map(sub("^CAP_"; ""))')"
check "prepare-volumes network" none "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$(container prepare-volumes)")"
for service in "${services[@]}"; do
  check "$service CapAdd" null "$(docker inspect -f '{{json .HostConfig.CapAdd}}' "$(container "$service")")"
done

check "immich-server user" "$app_uid:$app_gid" "$(docker inspect -f '{{.Config.User}}' "$(container immich-server)")"
check "immich-machine-learning user" "$app_uid:$app_gid" "$(docker inspect -f '{{.Config.User}}' "$(container immich-machine-learning)")"
check "database user" 999:999 "$(docker inspect -f '{{.Config.User}}' "$(container database)")"
check "redis user" 999:999 "$(docker inspect -f '{{.Config.User}}' "$(container redis)")"
for service in "${services[@]}"; do
  root_processes=$(docker top "$(container "$service")" -eo pid,uid | awk 'NR > 1 && $2 == 0' | wc -l | tr -d ' ')
  check "$service processes running as uid 0" 0 "$root_processes"
done

for service in "${services[@]}"; do
  id=$(container "$service")
  if grep -q 'Read-only file system' <<< "$(docker exec "$id" sh -c 'touch /smoke-write-probe' 2>&1 || true)"; then
    pass "$service root filesystem is read-only"
  else
    fail "$service root filesystem did not refuse a write as read-only"
  fi
done

if docker exec "$(container immich-machine-learning)" sh -c 'touch /cache/.smoke-probe && rm /cache/.smoke-probe'; then
  pass "immich-machine-learning can write its model cache"
else
  fail "immich-machine-learning cannot write its model cache"
fi

server_id=$(container immich-server)
check "immich-server published ports" "[{\"HostIp\":\"$address\",\"HostPort\":\"$port\"}]" \
  "$(docker inspect -f '{{json .HostConfig.PortBindings}}' "$server_id" | jq -c '.["2283/tcp"] | map({HostIp, HostPort})')"
check "immich-server networks with internet access" 1 "$(network_internal_flags "$server_id" | grep -c false || true)"
for service in "${internal_services[@]}"; do
  id=$(container "$service")
  check "$service published ports" '{}' "$(docker inspect -f '{{json .HostConfig.PortBindings}}' "$id")"
  check "$service networks all internal" true "$(network_internal_flags "$id" | sort -u | tr -d '\n')"
done

if docker exec "$(container database)" bash -c 'timeout 5 bash -c "< /dev/tcp/1.1.1.1/443"' 2> /dev/null; then
  fail "database reached the internet"
else
  pass "database cannot reach the internet"
fi
if docker exec "$(container immich-machine-learning)" python3 -c 'import socket; socket.create_connection(("1.1.1.1", 443), 5)' 2> /dev/null; then
  fail "immich-machine-learning reached the internet"
else
  pass "immich-machine-learning cannot reach the internet"
fi
if docker exec "$(container immich-machine-learning)" python3 -c 'import socket; socket.create_connection(("database", 5432), 5)' 2> /dev/null; then
  fail "immich-machine-learning reached the database"
else
  pass "immich-machine-learning cannot reach the database"
fi

api POST /auth/admin-sign-up -H 'Content-Type: application/json' \
  -d "$(jq -n --arg email "$admin_email" --arg password "$admin_password" '{email: $email, password: $password, name: "Smoke Admin"}')" > /dev/null
token=$(login)
pass "admin created and logged in"

api GET /system-config -H "Authorization: Bearer $token" | jq '.machineLearning.enabled = false' |
  api PUT /system-config -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d @- > /dev/null
pass "machine learning jobs disabled for the upload"

docker run --rm --network none --user "$(id -u):$(id -g)" -v "$work:/out" --entrypoint ffmpeg "$server_image" \
  -loglevel error -f lavfi -i testsrc2=size=1600x1200 -frames:v 1 /out/smoke.jpg
now=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
asset_id=$(api POST /assets -H "Authorization: Bearer $token" \
  -F "assetData=@$work/smoke.jpg" --form-string "fileCreatedAt=$now" --form-string "fileModifiedAt=$now" | jq -er .id)
pass "uploaded asset $asset_id"

deadline=$((SECONDS + 180))
until [[ "$(api GET "/assets/$asset_id" -H "Authorization: Bearer $token" | jq -r '.thumbhash // empty')" != "" ]]; do
  if [[ $SECONDS -ge $deadline ]]; then
    fail "thumbnail of $asset_id not generated within 180s"
    break
  fi
  sleep 3
done
check_thumbnails "$token" "$asset_id"
original_path=$(api GET "/assets/$asset_id" -H "Authorization: Bearer $token" | jq -er .originalPath)
check "owner of the uploaded original" "$app_uid:$app_gid" "$(docker exec "$server_id" stat -c %u:%g "$original_path")"

compose down
compose up -d --quiet-pull
wait_healthy
pass "services healthy after the stack was recreated"
token=$(login)
check "asset after recreate" "$asset_id" "$(api GET "/assets/$asset_id" -H "Authorization: Bearer $token" | jq -r .id)"
check_thumbnails "$token" "$asset_id"

denied=$(compose logs --no-color 2>&1 | grep -ciE 'read-only file system|EROFS|EACCES|permission denied|operation not permitted' || true)
check "permission errors in the logs" 0 "$denied"

if [[ $failures -gt 0 ]]; then
  echo "$failures check(s) failed"
  exit 1
fi
echo "all checks passed"
