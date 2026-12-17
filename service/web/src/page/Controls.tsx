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
  const { worlds, world } = state;
  const hasDay = world?.maps.find(({ id }) => id === state.map)?.lighting.day !== undefined;
  // An archived world's server isn't running, so it has no time to follow
  const shownTimes = world?.archived ? times.filter(({ time }) => time !== 'live') : times;
  const [showSettings, setShowSettings] = useState(false);
  return <>
    <Message state={state} />
    <Crosshair state={state} />
    <Coordinates map={map} />
    {state.settings.showFrameRate && <FrameRate map={map} />}
    {showSettings && <SettingsPanel map={map} state={state} />}
    <div className="controls">
      {worlds && worlds.length > 1 && <div className="group" role="group" aria-label="World">
        {worlds.map(({ id, name }) =>
          <button key={id} aria-pressed={world?.id === id} onClick={() => map.setWorld(id)}>{name}</button>)}
      </div>}
      {world && world.maps.length > 1 && <div className="group" role="group" aria-label="Map">
        {world.maps.map(({ id, name }) =>
          <button key={id} aria-pressed={state.map === id} onClick={() => map.setMap(id)}>{name}</button>)}
      </div>}
      <div className="group" role="group" aria-label="View">
        {views.map(({ view, name }) =>
          <button key={view} aria-pressed={state.view === view} onClick={() => map.setView(view)}>{name}</button>)}
      </div>
      {hasDay && <div className="group" role="group" aria-label="Time">
        {shownTimes.map(({ time, name }) =>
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

function Message({ state }: { state: MapState }) {
  const message = messageFor(state);
  return <div className="message" role="status" hidden={!message}>{message}</div>;
}

function messageFor({ worlds, world, stage, problem }: MapState): string | undefined {
  if (worlds?.length === 0) return 'There are no worlds to show.';
  if (world?.maps.length === 0) return 'There are no maps to show.';
  if (problem) return `Some of the map couldn't be loaded, so it'll try again soon: ${problem}`;
  switch (stage) {
    case 'loading': return 'Loading the map…';
    case 'waiting': return "This map isn't ready yet. It'll be here once the Minecraft server has sent everything.";
    case 'ready': return undefined;
  }
}

// Crosshair marks the middle of the screen, fading in and out as it's shown and hidden
function Crosshair({ state: { settings, turning } }: { state: MapState }) {
  if (settings.crosshair === 'never') return undefined;
  const shown = settings.crosshair === 'always' || turning;
  return <div className="crosshair" data-shown={shown || undefined} aria-hidden="true" />;
}

// Coordinates shows where the block under the pointer or the crosshair is, or only its column if the
// map's seen from straight above
function Coordinates({ map }: { map: WorldMap }) {
  const pointed = useSyncExternalStore(map.subscribeToPointed, map.pointedAt);
  if (!pointed) return undefined;
  const { x, y, z } = pointed;
  return <div className="coordinates" aria-hidden="true">
    <span>X {x}</span>
    {y !== undefined && <span>Y {y}</span>}
    <span>Z {z}</span>
  </div>;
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
