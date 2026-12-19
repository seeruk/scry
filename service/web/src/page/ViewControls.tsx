import { type ComponentType, Fragment, type SVGProps, useEffect, useState } from 'react';
import type { Time, View } from '../map/address';
import { layerColour } from '../map/areas';
import type { MapState, WorldMap } from '../map/map';
import type { ModLayer } from '../map/mod-layers';
import { isModLayerShown } from '../map/settings';
import { Check, Clock, LayersIcon, Link, Moon, Sun } from './icons';
import { Toggle } from './SettingsPanel';

// How long a link shows as copied, in milliseconds
const COPIED_TIME = 2000;

const VIEWS: { view: View; name: string }[] = [
  { view: 'isometric', name: 'Isometric' },
  { view: 'top-down', name: 'Top-down' },
];

const TIMES: { time: Time; name: string; icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { time: 'live', name: 'Live', icon: Clock },
  { time: 'day', name: 'Day', icon: Sun },
  { time: 'night', name: 'Night', icon: Moon },
];

// The keys and gestures that move the map, as they're listed. Each shortcut's keys are in groups
// that are held together, e.g. Shift with any of W, A, S, and D. Letters for each way to move or
// turn are shown as one key, as in games, so each shortcut fits on a line.
const SHORTCUTS: [keys: string[][], what: string][] = [
  [[['WASD']], 'Move, or the arrow keys'],
  [[['Shift'], ['WASD']], 'Move faster'],
  [[['QE']], 'Turn'],
  [[['Shift'], ['QE']], 'Turn to the next corner'],
  [[['+', '−']], 'Zoom in and out'],
  [[['Esc']], "Close what's open"],
];

const GESTURES: [string, string][] = [
  ['Drag', 'Move'],
  ['Right-drag', 'Turn, or Shift-drag'],
  ['Two-finger twist', 'Turn'],
  ['Scroll, or pinch', 'Zoom'],
];

// ViewPicker switches between the isometric and top-down views
export function ViewPicker({ map, state }: { map: WorldMap; state: MapState }) {
  return <div className="segmented" role="group" aria-label="View">
    {VIEWS.map(({ view, name }) =>
      <button key={view} aria-pressed={state.view === view} onClick={() => map.setView(view)}>{name}</button>)}
  </div>;
}

// MarkerKind is a kind of markers, each of which is a layer that can be shown or hidden
export type MarkerKind = 'players' | 'banners';

export const MARKER_KINDS: MarkerKind[] = ['players', 'banners'];

export const MARKER_KIND_NAMES: Record<MarkerKind, string> = { players: 'Players', banners: 'Banners' };

// markerKinds gives the kinds of markers that the shown world has: players if its server sends
// them, and banners if any have been named
function markerKinds({ players, banners }: MapState): MarkerKind[] {
  const kinds: MarkerKind[] = [];
  if (players) kinds.push('players');
  if (banners?.length) kinds.push('banners');
  return kinds;
}

// ListedModLayer is a layer that another mod puts on the shown world's maps, with its colour
interface ListedModLayer {
  layer: ModLayer;
  colour: string;
}

// listedModLayers gives the layers that other mods put on the shown world's maps, leaving out those
// with no areas, as showing them would show nothing
function listedModLayers({ modLayers = [] }: MapState): ListedModLayer[] {
  return modLayers
    .map((layer, place) => ({ layer, colour: layerColour(layer, place) }))
    .filter(({ layer }) => layer.areas.length > 0);
}

// hasLayers gives whether the shown world has any layers to show or hide
export function hasLayers(state: MapState): boolean {
  return markerKinds(state).length > 0 || listedModLayers(state).length > 0;
}

// LayersButton opens the layers to show or hide, if the shown world has any
export function LayersButton({ state, open, onClick }: { state: MapState; open: boolean; onClick: () => void }) {
  if (!hasLayers(state)) return undefined;
  return <button className="icon-button" aria-label="Layers" title="Layers" aria-expanded={open} onClick={onClick}>
    <LayersIcon aria-hidden="true" />
  </button>;
}

// LayersPicker shows or hides each kind of marker that the shown world has, and each layer that
// other mods put on its maps, under a title. A mod's layer has its colour beside its name.
export function LayersPicker({ map, state }: { map: WorldMap; state: MapState }) {
  return <section className="controls layers" aria-label="Layers">
    <h2>Layers</h2>
    {markerKinds(state).map(kind =>
      <Toggle key={kind} label={MARKER_KIND_NAMES[kind]} checked={state.layers[kind]}
        onChange={shown => map.setLayers({ [kind]: shown })} />)}
    {listedModLayers(state).map(({ layer: { id, name }, colour }) =>
      <Toggle key={id} label={<>{name}<LayerSwatch colour={colour} /></>} checked={isModLayerShown(state.layers, id)}
        onChange={shown => map.setModLayerShown(id, shown)} />)}
  </section>;
}

// LayerSwatch is a square in a layer's colour, as its areas are drawn: tinted, with a solid edge
function LayerSwatch({ colour }: { colour: string }) {
  return <span className="layer-swatch" style={{ borderColor: colour, backgroundColor: `${colour}66` }} />;
}

// shownTimes gives the times of day that can be picked for the shown map, which are none if it has
// no day. An archived world's server isn't running, so it has no live time to follow.
export function shownTimes({ world, map }: MapState): typeof TIMES {
  const hasDay = world?.maps.find(({ id }) => id === map)?.lighting.day !== undefined;
  if (!hasDay) return [];
  return world?.archived ? TIMES.filter(({ time }) => time !== 'live') : TIMES;
}

// TimeButton shows the time of day that the map's drawn at, and opens the times to pick from
export function TimeButton({ state, open, onClick }: { state: MapState; open: boolean; onClick: () => void }) {
  const picked = shownTimes(state).find(({ time }) => time === state.time);
  if (!picked) return undefined;
  const { icon: Icon, name } = picked;
  return <button className="with-icon" aria-expanded={open} aria-label={`Time: ${name}`} title="Time of day"
    onClick={onClick}>
    <Icon className="small" aria-hidden="true" />{name}
  </button>;
}

// TimePicker lists the times of day that the map can be drawn at
export function TimePicker({ map, state, onPicked }: { map: WorldMap; state: MapState; onPicked?: () => void }) {
  return <div className="segmented" role="group" aria-label="Time">
    {shownTimes(state).map(({ time, name, icon: Icon }) =>
      <button key={time} className="with-icon" aria-pressed={state.time === time} onClick={() => {
        map.setTime(time);
        onPicked?.();
      }}>
        <Icon className="small" aria-hidden="true" />{name}
      </button>)}
  </div>;
}

// CopyLink copies the page's address, which has where the camera is, to send to someone. For a
// moment after, it says whether it was copied, as the browser can refuse.
export function CopyLink({ labelled = false }: { labelled?: boolean }) {
  const [copied, setCopied] = useState<boolean | undefined>();
  useEffect(() => {
    if (copied === undefined) return;
    const timer = setTimeout(() => setCopied(undefined), COPIED_TIME);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => setCopied(false));
  const said = copied ? 'Link copied' : "Couldn't copy the link";
  const label = copied === undefined ? 'Copy a link to here' : said;
  // Icons beside text are smaller
  const icon = labelled ? 'small' : undefined;
  return <>
    <button className={labelled ? 'with-icon copy-link' : 'icon-button'} aria-label={labelled ? undefined : label}
      title={label} onClick={() => void copy()}>
      {copied ? <Check className={icon} aria-hidden="true" /> : <Link className={icon} aria-hidden="true" />}
      {labelled && label}
    </button>
    <span className="visually-hidden" role="status">{copied === undefined ? '' : said}</span>
  </>;
}

// Shortcuts lists the keys and gestures that move the map
export function Shortcuts() {
  return <div className="shortcuts">
    <h2>Keys</h2>
    <dl>
      {SHORTCUTS.map(([keys, what]) => <div key={what}>
        <dt>{keys.map((group, at) => <Fragment key={at}>
          {at > 0 && '+'}
          <span className="keys">{group.map(key => <kbd key={key}>{key}</kbd>)}</span>
        </Fragment>)}</dt>
        <dd>{what}</dd>
      </div>)}
    </dl>
    <h2>Mouse and touch</h2>
    <dl>
      {GESTURES.map(([gesture, what]) => <div key={gesture}>
        <dt>{gesture}</dt>
        <dd>{what}</dd>
      </div>)}
    </dl>
  </div>;
}
