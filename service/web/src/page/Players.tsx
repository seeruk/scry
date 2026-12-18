import { useEffect, useRef, useState } from 'react';
import type { MapState, WorldMap } from '../map/map';
import { faceAddress, type PlayerStatus } from '../map/status';
import type { WorldDetails } from '../map/worlds';
import { Close, Gps, Heart, MapPin, Shield, Users } from './icons';

// Markers show where the players on the shown map are. They're moved as the map draws them, rather
// than as the state changes, so they keep up with every frame.
export function Markers({ map, state }: { map: WorldMap; state: MapState }) {
  const { world, players } = state;
  const elements = useRef(new Map<string, HTMLElement>());
  useEffect(() => map.subscribeToMoves(() => {
    const placed = new Map(map.markersOnMap().map(marker => [marker.id, marker]));
    for (const [id, element] of elements.current) {
      const marker = placed.get(id);
      element.hidden = !marker;
      if (!marker) continue;
      element.style.translate = `calc(${marker.at[0]}px - 50%) calc(${marker.at[1]}px - 50%)`;
      element.toggleAttribute('data-covered', marker.covered);
      element.toggleAttribute('data-named', marker.named);
    }
  }), [map]);
  if (!world || !players) return undefined;
  return <div className="markers" aria-hidden="true">
    {players.map(player =>
      <div key={player.id} className="marker" hidden
        ref={element => {
          if (element) elements.current.set(player.id, element);
          else elements.current.delete(player.id);
        }}>
        <Face world={world.id} player={player} />
        <span className="name">{player.name}</span>
      </div>)}
  </div>;
}

// MOST_FACES is the most faces that the players' button shows
const MOST_FACES = 3;

// PlayersButton shows the faces of some of the players on the shown world's server, and how many
// there are, and opens the list of them
export function PlayersButton({ state, open, onClick }: { state: MapState; open: boolean; onClick: () => void }) {
  const { world, players } = state;
  if (!world || !players) return undefined;
  return <button className="panel players-button" aria-expanded={open}
    aria-label={`${players.length} ${players.length === 1 ? 'player' : 'players'}: show who's playing`}
    onClick={onClick}>
    {players.length > 0
      ? <span className="faces" aria-hidden="true">
        {players.slice(0, MOST_FACES).map(player => <Face key={player.id} world={world.id} player={player} />)}
      </span>
      : <Users aria-hidden="true" />}
    <span>Players</span>
    <span className="count">{players.length}</span>
  </button>;
}

// PlayersList lists who's playing on the shown world's server, by the dimension they're in, to go
// to or follow. Those who can't be shown on a map are greyed out, together at the end.
export function PlayersList({ map, state }: { map: WorldMap; state: MapState }) {
  const { world, players } = state;
  if (!world || !players) return undefined;
  if (players.length === 0) return <p className="empty">Nobody's playing.</p>;
  return <div className="players">
    {groupsOf(world, players).map(({ id, name, players }) =>
      <section key={id} aria-label={name}>
        <h2>{name}</h2>
        {players.map(player => <PlayerRow key={player.id} map={map} state={state} player={player} />)}
      </section>)}
  </div>;
}

// PlayerRow is one of the players in the list
function PlayerRow({ map, state: { world, following }, player }: {
  map: WorldMap;
  state: MapState;
  player: PlayerStatus;
}) {
  const followed = player.id === following;
  if (!world) return undefined;
  return <div className="player" data-unplaced={!player.place || undefined}>
    <Face world={world.id} player={player} />
    <div className="about">
      <span className="player-name">{player.name}</span>
      <Stats player={player} />
    </div>
    <button className="icon-button" aria-label={`Go to ${player.name}`} title="Go to them"
      disabled={!player.place} onClick={() => map.goToPlayer(player.id)}>
      <Gps aria-hidden="true" />
    </button>
    <button className="icon-button" aria-label={`Follow ${player.name}`} title="Follow them" aria-pressed={followed}
      disabled={!player.place && !followed} onClick={() => map.follow(followed ? undefined : player.id)}>
      <MapPin aria-hidden="true" />
    </button>
  </div>;
}

// PlayerGroup is the players in a dimension, by its ID and name
interface PlayerGroup {
  id: string;
  name: string;
  players: PlayerStatus[];
}

// groupsOf puts players in groups by the dimensions they're in, in the order of the world's
// dimensions, then a group of those who can't be shown on a map
function groupsOf(world: WorldDetails, players: PlayerStatus[]): PlayerGroup[] {
  const groups = world.dimensions.map(({ id, name }) => ({
    id, name, players: players.filter(player => player.place?.dimension === id),
  }));
  const elsewhere = players.filter(({ place }) => !world.dimensions.some(({ id }) => id === place?.dimension));
  groups.push({ id: '', name: 'Elsewhere', players: elsewhere });
  return groups.filter(group => group.players.length > 0);
}

// Following shows who the camera's following, if it's following anyone, with a button to stop
export function Following({ map, state: { world, players, following } }: { map: WorldMap; state: MapState }) {
  const player = players?.find(({ id }) => id === following);
  if (!world || !player) return undefined;
  return <div className="panel following" role="status">
    <Face world={world.id} player={player} />
    <span>Following <strong>{player.name}</strong></span>
    <button className="icon-button" aria-label="Stop following" title="Stop following"
      onClick={() => map.follow(undefined)}>
      <Close aria-hidden="true" />
    </button>
  </div>;
}

// Face is a player's face, or a square in their colour with their initial if it has none, or it
// can't be loaded
function Face({ world, player: { name, colour, face } }: { world: string; player: PlayerStatus }) {
  const [failed, setFailed] = useState(false);
  const style = { borderColor: colour, backgroundColor: colour };
  if (!face || failed) return <span className="face" style={style}>{name.slice(0, 1).toUpperCase()}</span>;
  return <img className="face" style={style} src={faceAddress(world, face)} alt="" onError={() => setFailed(true)} />;
}

// Stats shows a player's health and armour, if they're shown. Absorption hearts are counted in
// their health, which is then split into their own health and their absorption, in gold, as the
// game draws it.
function Stats({ player: { stats } }: { player: PlayerStatus }) {
  const { health, max_health: maxHealth, absorption = 0, armour } = stats ?? {};
  if (health === undefined) return undefined;
  const most = maxHealth === undefined ? '' : ` / ${roundStat(maxHealth + absorption)}`;
  return <span className="stats">
    <span className="stat" title="Health">
      <Heart className="small heart" role="img" aria-label="Health" />
      <span>
        {roundStat(health + absorption)}{most}
        {absorption > 0 && <>
          {` (${roundStat(health)} `}<span className="absorption" title="Absorption">+ {roundStat(absorption)}</span>)
        </>}
      </span>
    </span>
    {armour ? <span className="stat" title="Armour">
      <Shield className="small" role="img" aria-label="Armour" />{roundStat(armour)}
    </span> : undefined}
  </span>;
}

// roundStat rounds a stat to half a point, as the game's hearts show it
function roundStat(value: number): number {
  return Math.round(value * 2) / 2;
}
