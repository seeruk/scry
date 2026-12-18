import { useEffect, useRef, useState } from 'react';
import type { MapState, WorldMap } from '../map/map';
import { faceAddress, type PlayerStatus } from '../map/status';

// Markers show where the players on the shown map are. They're moved as the map draws them, rather
// than as the state changes, so they keep up with every frame.
export function Markers({ map, state }: { map: WorldMap; state: MapState }) {
  const { world, players } = state;
  const elements = useRef(new Map<string, HTMLElement>());
  useEffect(() => map.subscribeToMarkers(() => {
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

// PlayersButton says whether the shown world's server is online, and how many are playing, and
// opens the list of players
export function PlayersButton({ state, open, onClick }: { state: MapState; open: boolean; onClick: () => void }) {
  const { online, players } = state;
  if (online === undefined) return undefined;
  let label = online ? 'Online' : 'Offline';
  if (players) label += ` · ${players.length} ${players.length === 1 ? 'player' : 'players'}`;
  return <div className="group">
    <button aria-expanded={open} disabled={!players} onClick={onClick}>{label}</button>
  </div>;
}

// PlayersPanel lists who's playing on the shown world's server, to move to or follow. Those who
// can't be shown on a map are greyed out.
export function PlayersPanel({ map, state }: { map: WorldMap; state: MapState }) {
  const { world, players, following } = state;
  if (!world || !players) return undefined;
  return <div className="players" role="group" aria-label="Players">
    {players.length === 0 && <p>Nobody's playing.</p>}
    {players.map(player => {
      const followed = player.id === following;
      return <div key={player.id} className="player" data-unplaced={!player.place || undefined}>
        <Face world={world.id} player={player} />
        <div className="about">
          <span>{player.name}</span>
          <Stats player={player} />
        </div>
        <button aria-label={`Go to ${player.name}`} disabled={!player.place}
          onClick={() => map.goToPlayer(player.id)}>⌖</button>
        <button aria-label={`Follow ${player.name}`} aria-pressed={followed} disabled={!player.place && !followed}
          onClick={() => map.follow(followed ? undefined : player.id)}>📌</button>
      </div>;
    })}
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
    ♥ {roundStat(health + absorption)}{most}
    {absorption > 0 && <>
      {` (${roundStat(health)} `}<span className="absorption" title="Absorption">+ {roundStat(absorption)}</span>)
    </>}
    {armour ? ` · 🛡 ${roundStat(armour)}` : ''}
  </span>;
}

// roundStat rounds a stat to half a point, as the game's hearts show it
function roundStat(value: number): number {
  return Math.round(value * 2) / 2;
}
