import { useState } from 'react';
import type { MapState, WorldMap } from '../map/map';
import { faceAddress, type PlayerStatus } from '../map/status';
import type { WorldDetails } from '../map/worlds';
import { useMarkers } from './hooks';
import { Close, Gps, Heart, MapPin, Users } from './icons';

// PlayerMarkers show where the players on the shown map are, while players are shown
export function PlayerMarkers({ map, state }: { map: WorldMap; state: MapState }) {
  const { world, players, layers } = state;
  const markerRef = useMarkers(map);
  if (!world || !players || !layers.players) return undefined;
  return <div className="markers" aria-hidden="true">
    {players.map(player =>
      <div key={player.id} className="marker" hidden ref={markerRef(player.id)}>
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
  return <button className="panel markers-button" aria-expanded={open}
    aria-label={`${players.length} ${players.length === 1 ? 'player' : 'players'}: show who's playing`}
    onClick={onClick}>
    {players.length > 0
      ? <span className="faces" aria-hidden="true">
        {players.slice(0, MOST_FACES).map(player => <Face key={player.id} world={world.id} player={player} />)}
      </span>
      : <Users aria-hidden="true" />}
    <span className="name">Players</span>
    <span className="count">{players.length}</span>
  </button>;
}

// PlayersList lists who's playing on the shown world's server, by the dimension they're in, to go
// to or follow, or says why nobody's listed. Those who can't be shown on a map are greyed out,
// together at the end.
export function PlayersList({ map, state }: { map: WorldMap; state: MapState }) {
  const { world, online, players } = state;
  if (!world) return undefined;
  if (world.archived) return <p className="empty">Nobody plays on this world any more.</p>;
  if (online === undefined) return undefined;
  if (!online) return <p className="empty">The server's offline.</p>;
  if (!players) return <p className="empty">This world's players aren't shown.</p>;
  if (players.length === 0) return <p className="empty">Nobody's playing.</p>;
  return <div className="marker-list">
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
  return <div className="marker-row" data-unplaced={!player.place || undefined}>
    <Face world={world.id} player={player} />
    <div className="about">
      <span className="row-name">{player.name}</span>
      <Health player={player} />
    </div>
    <div className="row-buttons">
      <button className="icon-button" aria-label={`Go to ${player.name}`} title="Go to them"
        disabled={!player.place} onClick={() => map.goToPlayer(player.id)}>
        <Gps aria-hidden="true" />
      </button>
      <button className="icon-button" aria-label={`Follow ${player.name}`} title="Follow them"
        aria-pressed={followed} disabled={!player.place && !followed}
        onClick={() => map.follow(followed ? undefined : player.id)}>
        <MapPin aria-hidden="true" />
      </button>
    </div>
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

// Health shows a player's health, if it's shown. Absorption hearts are counted in their health,
// which is then split into their own health and their absorption, in gold, as the game draws it.
function Health({ player: { stats } }: { player: PlayerStatus }) {
  const { health, max_health: maxHealth, absorption = 0 } = stats ?? {};
  if (health === undefined) return undefined;
  const most = maxHealth === undefined ? '' : ` / ${roundStat(maxHealth + absorption)}`;
  return <span className="stat" title="Health">
    <Heart className="small heart" role="img" aria-label="Health" />
    <span>
      {roundStat(health + absorption)}{most}
      {absorption > 0 && <>
        {` (${roundStat(health)} `}<span className="absorption" title="Absorption">+ {roundStat(absorption)}</span>)
      </>}
    </span>
  </span>;
}

// roundStat rounds a stat to half a point, as the game's hearts show it
function roundStat(value: number): number {
  return Math.round(value * 2) / 2;
}
