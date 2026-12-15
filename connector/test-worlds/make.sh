#!/usr/bin/env bash
# Makes the test worlds, and imports them into a store of their own for the service to show. One is
# the game's debug world, with every block state in a grid going east and south from 0, 0. The
# other has scenes for what the grid doesn't show, west of it (see scenes.mcfunction), and the
# Nether and the End around 0, 0, as the game makes them. They're made from the game's files, so
# everything goes in fabric/build/test-worlds, which git leaves out.
set -euo pipefail

connector=$(cd "$(dirname "$0")/.." && pwd)
run=$connector/fabric/build/test-worlds
store=$run/store
service_address=127.0.0.1:8127
service_key=test-worlds
server_port=25598

# The lines the server logs when it's ready, and when it's saved
ready='\[Server thread/INFO\].*Done \('
saved='Saved the game'
# Words in what the game logs for a command that fails
failed='unknown|incorrect|invalid|not loaded|expected|could not|failed'

# fail stops the script with a message
fail() {
  echo "$1" >&2
  exit 1
}

# accept_eula has the developer agree to the Minecraft EULA, which the server and the asset pack
# need, unless they already have
accept_eula() {
  if grep -qs '^eula=true$' "$run/eula.txt"; then return; fi
  echo "The test worlds need a Minecraft server, so you have to agree to the Minecraft EULA"
  echo "(https://aka.ms/MinecraftEULA)."
  read -rp "Do you agree to it? [y/N] " answer
  [[ $answer == [yY]* ]] || fail "The test worlds can't be made without it."
  echo "eula=true" > "$run/eula.txt"
}

# configure_connector points the connector at the service started here
configure_connector() {
  mkdir -p "$run/config/scry"
  cat > "$run/config/scry/config.yml" <<EOF
service:
  address: "http://$service_address/"
  key: "$service_key"
asset_pack:
  accept_minecraft_eula: true
import:
  chunks_per_second: 400
EOF
}

# start_service builds the service, and starts it with an empty store
start_service() {
  echo "Building the service"
  (cd "$connector/../service" && go build -o "$run/scryd" ./cmd/scryd)
  rm -rf "$store"
  SCRY_CONNECTOR_KEY=$service_key SCRY_STORAGE_PATH=$store SCRY_HTTP_ADDRESS=$service_address \
    "$run/scryd" -config= 2> "$run/service.log" &
  service=$!
}

# start_server starts the server with a new world called $1, of the type $2, with $3 as its
# generator settings. Commands can be sent to it with `console`.
start_server() {
  echo "Starting the server with a new $1 world"
  rm -rf "${run:?}/$1"
  cat > "$run/server.properties" <<EOF
server-ip=127.0.0.1
server-port=$server_port
online-mode=false
difficulty=peaceful
spawn-protection=0
pause-when-empty-seconds=-1
level-name=$1
level-type=$2
generator-settings=$3
EOF
  log=$run/$1.log
  rm -f "$run/console"
  mkfifo "$run/console"
  (cd "$connector" && exec ./gradlew -q :fabric:runTestWorlds) < "$run/console" > "$log" 2>&1 &
  server=$!
  exec 3> "$run/console"
  rm "$run/console"
  wait_for "$ready" 0 300
}

# console sends each of its arguments to the server's console, as a command
console() {
  printf '%s\n' "$@" >&3 || true
}

# wait_for waits up to $3 seconds for the server's log to have more than $2 lines matching $1
wait_for() {
  for _ in $(seq "$3"); do
    if (( $(grep -cE "$1" "$log") > $2 )); then return; fi
    kill -0 "$server" 2> /dev/null || fail "The server stopped. Its log is in $log"
    sleep 1
  done
  fail "The server took too long, waiting for '$1'. Its log is in $log"
}

# import_world saves the world, and imports every map. Its arguments are pairs of a map's ID, in the
# order they're imported, and the fewest chunks it must have.
import_world() {
  console "save-all flush"
  wait_for "$saved" 0 120
  local finished=()
  for map in $(seq 1 2 $#); do
    finished+=("$(grep -cE "Finished importing ${!map}," "$log" || true)")
  done
  console "scry import"
  local i=0
  while (( $# > 0 )); do
    local imported="Finished importing $1, after sending [0-9]+ chunks"
    wait_for "$imported" "${finished[i]}" 600
    local sent
    sent=$(grep -oE "$imported" "$log" | tail -1 | grep -oE '[0-9]+ chunks' | grep -oE '[0-9]+')
    (( sent >= $2 )) || fail "Only $sent of at least $2 chunks of $1 were imported. Its log is in $log"
    echo "Imported $sent chunks of $1"
    shift 2
    i=$((i + 1))
  done
}

# stop_server stops the server, and waits for it
stop_server() {
  console stop
  exec 3>&-
  wait "$server" || true
  server=
}

# cleanup stops whatever's still running, e.g. after a failure. The server may have stopped by
# itself, so writing to its console can fail.
cleanup() {
  trap '' PIPE
  if [[ -n ${server:-} ]]; then stop_server 2> /dev/null; fi
  if [[ -n ${service:-} ]]; then kill "$service" 2> /dev/null || true; fi
}

# make_scenes makes the world with the scenes, and imports it
make_scenes() {
  start_server scenes minecraft:flat \
    '{"layers":[{"block":"minecraft:air","height":1}],"biome":"minecraft:plains"}'
  # The scenes are all in these chunks, and the Nether's and the End's are made around 0, 0
  console "forceload add -208 0 -113 79" \
    "execute in minecraft:the_nether run forceload add -128 -128 127 127" \
    "execute in minecraft:the_end run forceload add -128 -128 127 127"
  sleep 20
  local before
  before=$(wc -l < "$log")
  grep -vE '^[[:space:]]*(#|$)' "$connector/test-worlds/scenes.mcfunction" >&3
  # Gives the water and lava time to flow
  sleep 15
  if tail -n +"$((before + 1))" "$log" | grep -iE "$failed"; then
    fail "Some of the scenes' commands failed. Its log is in $log"
  fi
  import_world overworld 30 nether 200 end 200
  stop_server
}

# make_debug makes the debug world, and imports it
make_debug() {
  start_server debug minecraft:debug_all_block_states ''
  # The grid goes up to about 390, 390, in these 1,024 chunks, and each forceload can have 256
  console "forceload add 0 0 255 255" "forceload add 256 0 511 255" \
    "forceload add 0 256 255 511" "forceload add 256 256 511 511"
  sleep 30
  # Its Nether and End haven't been explored, so only the Overworld's waited for
  import_world overworld 1024
  stop_server
}

mkdir -p "$run"
accept_eula
configure_connector
trap cleanup EXIT
start_service
# The scenes go first, as their world has empty chunks around 0, 0 that would cover the grid
make_scenes
make_debug

echo
echo "Done. To see them, build the page, then run this in service/:"
echo "  SCRY_STORAGE_PATH=$store SCRY_CONNECTOR_KEY=$service_key go run ./cmd/scryd -config="
