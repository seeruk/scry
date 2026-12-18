import { useEffect, useRef } from 'react';
import type { MapState, WorldMap } from '../map/map';
import { ArrowUp, Minus, Plus, Redo, Undo } from './icons';

const ZOOM_STEP = 1.5;

// CameraControls are the compass, and buttons to zoom and to turn the map to the next corner
export function CameraControls({ map, state }: { map: WorldMap; state: MapState }) {
  const isometric = state.view === 'isometric';
  return <div className="camera-controls">
    <Compass map={map} turns={isometric} />
    <div className="panel stack" role="group" aria-label="Zoom">
      <button className="icon-button" aria-label="Zoom in" title="Zoom in (+)" disabled={!state.canZoomIn}
        onClick={() => map.stepZoomBy(ZOOM_STEP)}><Plus aria-hidden="true" /></button>
      <button className="icon-button" aria-label="Zoom out" title="Zoom out (−)" disabled={!state.canZoomOut}
        onClick={() => map.stepZoomBy(1 / ZOOM_STEP)}><Minus aria-hidden="true" /></button>
    </div>
    {isometric && <div className="panel stack" role="group" aria-label="Turn">
      <button className="icon-button" aria-label="Turn left" title="Turn left (Shift + Q)"
        onClick={() => map.turnToNextCorner(-1)}><Undo aria-hidden="true" /></button>
      <button className="icon-button" aria-label="Turn right" title="Turn right (Shift + E)"
        onClick={() => map.turnToNextCorner(1)}><Redo aria-hidden="true" /></button>
    </div>}
  </div>;
}

// Compass points north, along the ground as it's drawn, turning as the map's drawn rather than as
// the state changes, so it keeps up with every frame. If the map can turn, it's a button that turns
// the map back to the corner it starts at.
function Compass({ map, turns }: { map: WorldMap; turns: boolean }) {
  const needle = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let shown: number | undefined;
    const point = () => {
      const north = map.north();
      if (!needle.current || north === shown) return;
      needle.current.style.rotate = `${north}rad`;
      shown = north;
    };
    point();
    return map.subscribeToMoves(point);
    // The needle's another element once the map can or can't turn
  }, [map, turns]);
  const face = <span ref={needle} className="needle" aria-hidden="true">
    <span className="north">N</span>
    <ArrowUp />
  </span>;
  if (!turns) return <div className="panel compass" role="img" aria-label="North is up">{face}</div>;
  return <button className="panel compass" aria-label="Turn back to the start" title="Turn back to the start"
    onClick={() => map.turnToStart()}>{face}</button>;
}
