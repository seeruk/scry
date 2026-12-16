import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Time, View } from '../map/address';
import type { MapState, WorldMap } from '../map/map';
import { SettingsPanel } from './SettingsPanel';

const ZOOM_STEP = 1.5;

// FRAME_RATE_DELAY is how often the frame rate's shown again, in milliseconds
const FRAME_RATE_DELAY = 500;

const views: { view: View; name: string }[] = [
  { view: 'isometric', name: 'Isometric' },
  { view: 'top-down', name: 'Top-down' },
];

const times: { time: Time; name: string }[] = [
  { time: 'live', name: 'Live' },
  { time: 'day', name: 'Day' },
  { time: 'night', name: 'Night' },
];

// Controls is everything that's drawn over a map
export function Controls({ map }: { map: WorldMap }) {
  const state = useSyncExternalStore(map.subscribe, () => map.state);
  const hasDay = state.maps?.find(({ id }) => id === state.map)?.lighting?.day !== undefined;
  const [showSettings, setShowSettings] = useState(false);
  return <>
    <Message state={state} />
    {state.settings.showFrameRate && <FrameRate map={map} />}
    {showSettings && <SettingsPanel map={map} state={state} />}
    <div className="controls">
      {state.maps && state.maps.length > 1 && <div className="group" role="group" aria-label="Map">
        {state.maps.map(({ id, name }) =>
          <button key={id} aria-pressed={state.map === id} onClick={() => map.setMap(id)}>{name}</button>)}
      </div>}
      <div className="group" role="group" aria-label="View">
        {views.map(({ view, name }) =>
          <button key={view} aria-pressed={state.view === view} onClick={() => map.setView(view)}>{name}</button>)}
      </div>
      {hasDay && <div className="group" role="group" aria-label="Time">
        {times.map(({ time, name }) =>
          <button key={time} aria-pressed={state.time === time} onClick={() => map.setTime(time)}>{name}</button>)}
      </div>}
      {state.view === 'isometric' && <div className="group" role="group" aria-label="Turn">
        <button aria-label="Turn left" onClick={() => map.turnToNextCorner(-1)}>↺</button>
        <button aria-label="Turn right" onClick={() => map.turnToNextCorner(1)}>↻</button>
      </div>}
      <div className="group" role="group" aria-label="Zoom">
        <button aria-label="Zoom out" disabled={!state.canZoomOut}
          onClick={() => map.zoomBy(1 / ZOOM_STEP)}>−</button>
        <button aria-label="Zoom in" disabled={!state.canZoomIn} onClick={() => map.zoomBy(ZOOM_STEP)}>+</button>
      </div>
      <div className="group">
        <button aria-label="Settings" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)}>
          ⚙
        </button>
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

// FrameRate shows how many frames the map drew in the last second, and how long the graphics chip
// took to draw each one, if the browser can time it
function FrameRate({ map }: { map: WorldMap }) {
  const [framesPerSecond, setFramesPerSecond] = useState(() => map.framesPerSecond());
  const [gpuTime, setGpuTime] = useState(() => map.gpuTime());
  useEffect(() => {
    const timer = setInterval(() => {
      setFramesPerSecond(map.framesPerSecond());
      setGpuTime(map.gpuTime());
    }, FRAME_RATE_DELAY);
    return () => clearInterval(timer);
  }, [map]);
  const gpu = gpuTime === undefined ? '' : `, ${gpuTime.toFixed(1)} ms on the GPU`;
  return <div className="frame-rate" aria-hidden="true">{framesPerSecond} fps{gpu}</div>;
}
