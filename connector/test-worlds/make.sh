#!/usr/bin/env bash
# Makes the test worlds, and imports them into a store of their own for the service to show. One is
# the game's debug world, with every block state in a grid going east and south from 0, 0. The
# other has scenes for what the grid doesn't show, west of it (see scenes.mcfunction), and the
# Nether and the End around 0, 0, as the game makes them. They're made from the game's files, so
# everything goes in fabric/build/test-worlds, which git leaves out.
#
# With `explore`, it makes a world to explore instead, in a store of its own, as the game makes it
# from a fixed seed, in every dimension, and 2,048 blocks across around 0, 0. With `world` and a
# zip of a world someone's played, it imports that world as it is, in a store of its own too.
#
# The test worlds have a cave map of the Overworld too, as well as the maps the connector has by
# default. They have the areas in layers.json on their maps, and the world to explore has those in
# explore-layers.json, which a mod that only their server has sets through the API.
#
# The server runs the game version in git (`vcsVersion` in settings.gradle.kts). With `--version`
# first, it runs another of the game versions listed there, e.g. `--version 26.4.1`.
set -euo pipefail

# usage stops the script with how to run it
usage() {
  echo "Usage: $0 [--version <game version>] [explore | world <zip of a world>]" >&2
  exit 1
}

connector=$(cd "$(dirname "$0")/.." && pwd)
run=$connector/fabric/build/test-worlds
version=$(sed -nE 's/^ *vcsVersion = "(.+)"$/\1/p' "$connector/settings.gradle.kts")
if [[ ${1:-} == --version ]]; then
  version=${2:-}
  grep -E '^val gameVersions = ' "$connector/settings.gradle.kts" | grep -qF "\"$version\"" || usage
  shift 2
fi
worlds=${1:-tests}
case $worlds in
  tests) store=$run/store world_name="Test worlds" ;;
  explore) store=$run/explore-store world_name="Explore" ;;
  world)
    [[ -f ${2:-} ]] || usage
    zip=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
    store=$run/world-store world_name=$(basename "$zip" .zip)
    ;;
  *) usage ;;
esac
# The service's config, with the store's one world
service_config=$store.yml
service_address=127.0.0.1:8127
service_key=test-worlds
server_port=25598

# The world to explore's seed, and how far it goes from 0, 0 each way, in blocks
explore_seed=20261215
explore_reach=1024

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

# configure_connector points the connector at the service started here, and gives the test worlds
# maps of their own
configure_connector() {
  mkdir -p "$run/config/scry"
  cat > "$run/config/scry/config.yml" <<EOF
service:
  address: "http://$service_address/"
  world: "$worlds"
  key: "$service_key"
asset_pack:
  accept_minecraft_eula: true
import:
  chunks_per_second: 400
EOF
  if [[ $worlds == tests ]]; then
    cat >> "$run/config/scry/config.yml" <<EOF
maps:
  - id: overworld
    name: Overworld
    dimension: minecraft:overworld
    kind: surface
  - id: caves
    name: Caves
    dimension: minecraft:overworld
    kind: cave
  - id: nether
    name: Nether
    dimension: minecraft:the_nether
    kind: cave
  - id: end
    name: End
    dimension: minecraft:the_end
    kind: surface
EOF
  fi
}

# place_layers gives the test worlds' mod the areas to put on the maps of the worlds being made,
# which a played world has none of
place_layers() {
  rm -rf "$run/config/scry-test-worlds"
  local layers
  case $worlds in
    tests) layers=layers.json ;;
    explore) layers=explore-layers.json ;;
    *) return ;;
  esac
  mkdir -p "$run/config/scry-test-worlds"
  cp "$connector/test-worlds/$layers" "$run/config/scry-test-worlds/layers.json"
}

# start_service builds the service, and starts it with an empty store, and a config with its world
start_service() {
  echo "Building the service"
  (cd "$connector/../service" && go build -o "$run/scryd" ./cmd/scryd)
  rm -rf "$store"
  cat > "$service_config" <<EOF
worlds:
  - id: "$worlds"
    name: "$world_name"
    key: "$service_key"
EOF
  SCRY_STORAGE_PATH=$store SCRY_HTTP_ADDRESS=$service_address \
    "$run/scryd" -config="$service_config" 2> "$run/service.log" &
  service=$!
}

# start_server starts the server with a new world called $1, of the type $2, with $3 as its
# generator settings, and $4 as its seed if it's given. With no type, it's started with the world
# that's there instead. Commands can be sent to it with `console`.
start_server() {
  if [[ -n $2 ]]; then
    echo "Starting the server with a new $1 world"
    rm -rf "${run:?}/$1"
  else
    echo "Starting the server with the $1 world"
  fi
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
level-seed=${4:-}
EOF
  log=$run/$1.log
  rm -f "$run/console"
  mkfifo "$run/console"
  (cd "$connector" && exec ./gradlew -q ":fabric:$version:runTestWorlds") < "$run/console" > "$log" 2>&1 &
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

# generate makes the chunks within $explore_reach blocks of 0, 0 in dimension $1, loading a square
# of 256 chunks at a time until they're all made, so the server doesn't keep them all at once
generate() {
  echo "Making $1"
  local x z
  for ((x = -explore_reach; x < explore_reach; x += 256)); do
    for ((z = -explore_reach; z < explore_reach; z += 256)); do
      local square="$x $z $((x + 255)) $((z + 255))"
      console "execute in $1 run forceload add $square"
      wait_until_loaded "$1" "$x" "$z"
      console "execute in $1 run forceload remove $square"
    done
  done
}

# wait_until_loaded waits up to 300 seconds for every chunk in the square of 256 from $2, $3 in
# dimension $1 to be loaded. It asks the server to check them all each second, until it says so.
wait_until_loaded() {
  local check="execute in $1" cx cz
  for ((cx = $2; cx < $2 + 256; cx += 16)); do
    for ((cz = $3; cz < $3 + 256; cz += 16)); do check+=" if loaded $cx 0 $cz"; done
  done
  local loaded="Loaded $1 $2 $3"
  for _ in $(seq 300); do
    console "$check run say $loaded"
    sleep 1
    if grep -qF "$loaded" "$log"; then return; fi
    kill -0 "$server" 2> /dev/null || fail "The server stopped. Its log is in $log"
  done
  fail "The server took too long to make $1 around $2, $3. Its log is in $log"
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
    wait_for "$imported" "${finished[i]}" 3600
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
  console "forceload add -208 0 -113 207" \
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
  import_world overworld 30 caves 30 nether 200 end 200
  stop_server
}

# make_debug makes the debug world, and imports it
make_debug() {
  start_server debug minecraft:debug_all_block_states ''
  # The grid goes up to about 390, 390, in these 1,024 chunks, and each forceload can have 256
  console "forceload add 0 0 255 255" "forceload add 256 0 511 255" \
    "forceload add 0 256 255 511" "forceload add 256 256 511 511"
  sleep 30
  # Its Nether and End haven't been explored, so only the Overworld's maps are waited for
  import_world overworld 1024 caves 1024
  stop_server
}

# make_explore makes the world to explore, and imports it
make_explore() {
  start_server explore minecraft:normal '' "$explore_seed"
  generate minecraft:overworld
  generate minecraft:the_nether
  generate minecraft:the_end
  import_world overworld 16384 nether 16384 end 16384
  stop_server
}

# make_world unpacks the world in $zip, and imports it. The world's files can be at the top of the
# zip, or in a folder in it. Its data packs are left out, as ones made for older versions stop the
# server opening it, and the map doesn't need them.
make_world() {
  echo "Unpacking $zip"
  rm -rf "${run:?}/played"
  mkdir -p "$run/played"
  unzip -q "$zip" -d "$run/played"
  local found
  found=$(find "$run/played" -maxdepth 2 -name level.dat -print -quit)
  [[ -n $found ]] || fail "There's no level.dat in $zip, so it isn't a world"
  if [[ $found != "$run/played/level.dat" ]]; then
    mv "$run/played" "$run/unpacked"
    mv "$(dirname "${found/#"$run/played"/"$run/unpacked"}")" "$run/played"
    rm -rf "$run/unpacked"
  fi
  rm -rf "$run/played/datapacks"
  start_server played '' ''
  import_world overworld 1 nether 0 end 0
  stop_server
}

mkdir -p "$run"
accept_eula
configure_connector
place_layers
trap cleanup EXIT
start_service
case $worlds in
  explore) make_explore ;;
  world) make_world ;;
  *)
    # The scenes go first, as their world has empty chunks around 0, 0 that would cover the grid
    make_scenes
    make_debug
    ;;
esac

echo
echo "Done. To see them, build the page, then run this in service/:"
echo "  SCRY_STORAGE_PATH=$store go run ./cmd/scryd -config=$service_config"
