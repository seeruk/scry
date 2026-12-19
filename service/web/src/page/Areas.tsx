import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PlacedArea } from '../map/areas';
import type { WorldMap } from '../map/map';
import type { Point } from '../map/picks';

// EDGE is the closest an area's name comes to the sides of the screen, in CSS pixels
const EDGE = 8;

// AreaName shows the name and description of the area that's pointed at, or was tapped, below
// where it was. It's moved as the map draws it, rather than as the state changes, so it keeps up
// with every frame.
export function AreaName({ map }: { map: WorldMap }) {
  const [named, setNamed] = useState<PlacedArea>();
  const element = useRef<HTMLDivElement>(null);
  const at = useRef<Point>([0, 0]);
  useEffect(() => map.subscribeToMoves(() => {
    const namedArea = map.areaNamed();
    setNamed(namedArea?.area);
    if (!namedArea || !element.current) return;
    at.current = namedArea.at;
    placeName(element.current, namedArea.at);
  }), [map]);
  // Another area's name is placed again once it's there, as it's another width
  useLayoutEffect(() => {
    if (element.current) placeName(element.current, at.current);
  }, [named]);
  return <div className="markers" aria-hidden="true">
    <div ref={element} className="area-name" hidden={!named} style={{ borderLeftColor: named?.colour }}>
      <span className="name">{named?.area.name}</span>
      {named?.area.description && <span className="description">{named.area.description}</span>}
    </div>
  </div>;
}

// placeName moves an area's name to below a point on the screen, measured from its middle, keeping
// it clear of the screen's sides
function placeName(element: HTMLElement, [right, down]: Point) {
  const half = innerWidth / 2 - EDGE, width = element.offsetWidth;
  const left = Math.min(Math.max(right - width / 2, -half), half - width);
  element.style.translate = `${left}px ${down}px`;
}
