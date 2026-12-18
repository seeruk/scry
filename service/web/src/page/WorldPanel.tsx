import type { MapState, WorldMap } from '../map/map';
import type { MapDetails } from '../map/maps';
import type { WorldDetails } from '../map/worlds';
import { useEvery } from './hooks';
import { ChevronDown, Loader, WarningDiamond } from './icons';

// How often the time on the server's read again, in milliseconds, which is less than one of the
// game's minutes, at 20 ticks a second
const CLOCK_DELAY = 500;

const KINDS: Record<MapDetails['kind'], string> = { surface: 'Surface', cave: 'Caves' };

// WorldPanel shows which world and map are shown, whether the world's server is online, and the
// time on it. It opens the list of worlds and maps, if there's more than one to pick from.
export function WorldPanel({ map, state, open, onOpen }: {
  map: WorldMap;
  state: MapState;
  open: boolean;
  onOpen: () => void;
}) {
  const { worlds, world } = state;
  if (!world) return undefined;
  const shownMap = world.maps.find(({ id }) => id === state.map);
  const canPick = (worlds?.length ?? 0) > 1 || world.maps.length > 1;
  const names = <>
    <span className="world-name">{world.name}</span>
    {shownMap && <span className="map-name">
      {shownMap.name}
      {canPick && <ChevronDown className="small" aria-hidden="true" />}
    </span>}
  </>;
  return <div className="panel world-panel">
    {canPick
      ? <button className="names" aria-expanded={open} title="Pick another map" onClick={onOpen}>{names}</button>
      : <div className="names">{names}</div>}
    <ServerStatus map={map} state={state} />
    <Loading state={state} />
  </div>;
}

// ServerStatus says whether the shown world's server is online, or the page has lost its
// connection to the service, and the day and time on the server
function ServerStatus({ map, state: { world, online, connected } }: { map: WorldMap; state: MapState }) {
  if (world?.archived) return <div className="server-status">Archived</div>;
  if (connected === false) {
    return <div className="server-status"><span className="dot" data-state="reconnecting" />Reconnecting</div>;
  }
  if (online === undefined) return undefined;
  if (!online) return <div className="server-status"><span className="dot" data-state="offline" />Offline</div>;
  return <div className="server-status">
    <span className="dot" data-state="online" />Online
    <Clock map={map} />
  </div>;
}

// Clock shows the day and time on the server, as the game does, if the shown map has a day
function Clock({ map }: { map: WorldMap }) {
  const time = useEvery(CLOCK_DELAY, () => map.timeOnServer());
  if (!time) return undefined;
  const { day, hours, minutes, stopped } = time;
  const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return <span className="clock">
    <span aria-hidden="true">·</span> Day {day} <span aria-hidden="true">·</span> {stopped ? 'Time stopped' : clock}
  </span>;
}

// Loading says while the map's loading, and when some of it couldn't be
function Loading({ state: { stage, problem } }: { state: MapState }) {
  if (problem) {
    return <div className="loading" data-problem role="status" title={problem}>
      <WarningDiamond className="small" aria-hidden="true" />Some of the map couldn't load, so it'll try again soon
    </div>;
  }
  if (stage !== 'loading') return undefined;
  return <div className="loading" role="status"><Loader className="small spinner" aria-hidden="true" />Loading</div>;
}

// MapPicker lists the worlds, if there's more than one, then the shown world's maps by their
// dimensions. A dimension with one map only has that map's name, as that's enough to tell it apart.
export function MapPicker({ map, state, onPicked }: { map: WorldMap; state: MapState; onPicked: () => void }) {
  const { worlds, world } = state;
  if (!world || !worlds) return undefined;
  return <div className="picker">
    {worlds.length > 1 && <section aria-label="Worlds">
      <h2>Worlds</h2>
      {worlds.map(each =>
        <button key={each.id} className="row" aria-pressed={each.id === world.id} onClick={() => map.setWorld(each.id)}>
          <span className="row-name">{each.name}</span>
          {each.archived && <span className="tag">Archived</span>}
        </button>)}
    </section>}
    {world.maps.length > 0 && <section aria-label="Maps">
      {worlds.length > 1 && <h2>Maps</h2>}
      {dimensionsOf(world).map(({ id, name, maps }) =>
        <div key={id} className="dimension" role="group" aria-label={name}>
          {maps.length > 1 && <h3>{name}</h3>}
          {maps.map(each =>
            <button key={each.id} className="row" aria-pressed={each.id === state.map}
              onClick={() => {
                map.setMap(each.id);
                onPicked();
              }}>
              <span className="row-name">{each.name}</span>
              <span className="tag">{KINDS[each.kind]}</span>
            </button>)}
        </div>)}
    </section>}
  </div>;
}

// dimensionsOf gives a world's dimensions, each with its maps, in the order of their first maps
function dimensionsOf(world: WorldDetails): { id: string; name: string; maps: MapDetails[] }[] {
  const byId = new Map<string, MapDetails[]>();
  for (const each of world.maps) byId.set(each.dimension, [...byId.get(each.dimension) ?? [], each]);
  return [...byId].map(([id, maps]) => ({ id, name: dimensionName(world, id), maps }));
}

// dimensionName gives the name of one of a world's dimensions, or its ID if the service didn't
// name it
function dimensionName(world: WorldDetails, id: string): string {
  return world.dimensions.find(dimension => dimension.id === id)?.name ?? id;
}
