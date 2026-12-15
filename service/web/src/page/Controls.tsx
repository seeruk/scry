import { useSyncExternalStore } from 'react';
import type { View } from '../map/address';
import type { MapState, WorldMap } from '../map/map';

const ZOOM_STEP = 1.5;

const views: { view: View; name: string }[] = [
  { view: 'isometric', name: 'Isometric' },
  { view: 'top-down', name: 'Top-down' },
];

// Controls is everything that's drawn over a map
export function Controls({ map }: { map: WorldMap }) {
  const state = useSyncExternalStore(map.subscribe, () => map.state);
  return <>
    <Message state={state} />
    <div className="controls">
      {state.maps && state.maps.length > 1 && <div className="group" role="group" aria-label="Map">
        {state.maps.map(({ id, name }) =>
          <button key={id} aria-pressed={state.map === id} onClick={() => map.setMap(id)}>{name}</button>)}
      </div>}
      <div className="group" role="group" aria-label="View">
        {views.map(({ view, name }) =>
          <button key={view} aria-pressed={state.view === view} onClick={() => map.setView(view)}>{name}</button>)}
      </div>
      {state.view === 'isometric' && <div className="group" role="group" aria-label="Turn">
        <button aria-label="Turn left" onClick={() => map.turnToNextCorner(-1)}>↺</button>
        <button aria-label="Turn right" onClick={() => map.turnToNextCorner(1)}>↻</button>
      </div>}
      <div className="group" role="group" aria-label="Zoom">
        <button aria-label="Zoom out" disabled={!state.canZoomOut}
          onClick={() => map.zoomBy(1 / ZOOM_STEP)}>−</button>
        <button aria-label="Zoom in" disabled={!state.canZoomIn} onClick={() => map.zoomBy(ZOOM_STEP)}>+</button>
      </div>
    </div>
  </>;
}

function Message({ state: { maps, stage, problem } }: { state: MapState }) {
  const message = maps?.length === 0 ? 'There are no maps to show.' : messageFor(stage, problem);
  return <div className="message" role="status" hidden={!message}>{message}</div>;
}

function messageFor(stage: MapState['stage'], problem: string | undefined): string | undefined {
  if (problem) return `Some of the map couldn't be loaded, so it'll try again soon: ${problem}`;
  switch (stage) {
    case 'loading': return 'Loading the map…';
    case 'waiting': return "This map isn't ready yet. It'll be here once the Minecraft server has sent everything.";
    case 'ready': return undefined;
  }
}
