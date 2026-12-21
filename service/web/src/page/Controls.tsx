import {
  type ComponentType, type ReactNode, type SVGProps, useEffect, useLayoutEffect, useRef, useState,
  useSyncExternalStore,
} from 'react';
import type { MapState, WorldMap } from '../map/map';
import { isMiddle, type Point, SCREEN_MIDDLE } from '../map/picks';
import { crosshairOn } from '../map/settings';
import { AreaName } from './Areas';
import { BannerMarkers, BannersButton, BannersList } from './Banners';
import { CameraControls } from './CameraControls';
import { useEvery, useMediaQuery, useOpenPanel } from './hooks';
import { Close, Eye, Keyboard, MapIcon, MapPin, SettingsCog } from './icons';
import { Following, PlayerMarkers, PlayersButton, PlayersList } from './Players';
import { SettingsPanel } from './SettingsPanel';
import {
  CopyLink, hasLayers, LayersButton, LayersPicker, MARKER_KIND_NAMES, MARKER_KINDS, type MarkerKind, Shortcuts,
  shownTimes, TimeButton, TimePicker, ViewPicker,
} from './ViewControls';
import { MapPicker, WorldPanel } from './WorldPanel';

// FRAME_RATE_DELAY is how often the frame rate's shown again, in milliseconds
const FRAME_RATE_DELAY = 500;

// NARROW is the screens that are laid out as a phone's, with most controls along the bottom
const NARROW = '(max-width: 640px)';

// ARROW_INTO is the furthest a popover's arrow points into the button that opened it, from the side
// they're both lined up with, in pixels
const ARROW_INTO = 24;

// ARROW_INSET is the closest a popover's arrow comes to its edge, in pixels, so it's clear of the
// rounded corner
const ARROW_INSET = 20;

// DEFAULT_ACCENT is the colour of selected controls, unless the shown world or map has its own
const DEFAULT_ACCENT = '#a4cc87';

// Opened is which of the panels over the map is open. Phones have one for markers, where wider
// screens have one for players and another for banners.
type Opened = 'maps' | 'players' | 'banners' | 'markers' | 'view' | 'time' | 'layers' | 'shortcuts' | 'settings';


// Tab is one of the tabs along the bottom on a phone, and the panel it opens
interface Tab {
  opens: Opened;
  name: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const TABS: Tab[] = [
  { opens: 'maps', name: 'Maps', icon: MapIcon },
  { opens: 'markers', name: 'Markers', icon: MapPin },
  { opens: 'view', name: 'View', icon: Eye },
  { opens: 'settings', name: 'Settings', icon: SettingsCog },
];

// Controls is everything that's drawn over a map. Only one panel's open at a time.
export function Controls({ map }: { map: WorldMap }) {
  const state = useSyncExternalStore(map.subscribe, () => map.state);
  const narrow = useMediaQuery(NARROW);
  const { opened, toggle, close } = useOpenPanel<Opened>();
  useAccent(state);
  useTitle(state);
  const panels = { map, state, opened, toggle, close };
  return <>
    <Message state={state} />
    <AreaName map={map} />
    <BannerMarkers map={map} state={state} />
    <PlayerMarkers map={map} state={state} />
    <Crosshairs state={state} />
    <div className="corner top-left">
      {/* Who's followed is beside the world, so it's out of the way of the buttons on the right */}
      <div className="top-row">
        <WorldPanel map={map} state={state} open={opened === 'maps'} onOpen={() => toggle('maps')} />
        {!narrow && <Following map={map} state={state} />}
      </div>
      {!narrow && opened === 'maps' && <Popover label="Maps" side="left" opens="down" over>
        <MapPicker map={map} state={state} onPicked={close} />
      </Popover>}
    </div>
    {narrow && <div className="top-middle"><Following map={map} state={state} /></div>}
    {/* Phones open the players and banners from their tab along the bottom */}
    {!narrow && <div className="corner top-right">
      <div className="corner-buttons">
        <BannersButton state={state} open={opened === 'banners'} onClick={() => toggle('banners')} />
        <PlayersButton state={state} open={opened === 'players'} onClick={() => toggle('players')} />
      </div>
      {opened === 'players' && <Popover label="Players" side="right" opens="down">
        <PlayersList map={map} state={state} />
      </Popover>}
      {opened === 'banners' && <Popover label="Banners" side="right" opens="down">
        <BannersList map={map} state={state} />
      </Popover>}
    </div>}
    <CameraControls map={map} state={state} />
    <div className="corner bottom-left">
      <Coordinates map={map} />
      {state.settings.showFrameRate && <FrameRate map={map} />}
    </div>
    {narrow ? <PhoneControls {...panels} /> : <Toolbar {...panels} />}
  </>;
}

// Panels is what the controls along the bottom need, to open and close the panels
interface Panels {
  map: WorldMap;
  state: MapState;
  opened: Opened | undefined;
  toggle: (panel: Opened) => void;
  close: () => void;
}

// Toolbar is the controls in the bottom right of a wider screen, for how the map's shown
function Toolbar({ map, state, opened, toggle, close }: Panels) {
  return <div className="corner bottom-right">
    {opened === 'time' && <Popover label="Time" side="right" opens="up">
      <TimePicker map={map} state={state} onPicked={close} />
    </Popover>}
    {opened === 'layers' && <Popover label="Layers" side="right" opens="up">
      <LayersPicker map={map} state={state} />
    </Popover>}
    {opened === 'shortcuts' && <Popover label="Keyboard shortcuts" side="right" opens="up">
      <Shortcuts />
    </Popover>}
    {opened === 'settings' && <Popover label="Settings" side="right" opens="up">
      <SettingsPanel map={map} state={state} />
    </Popover>}
    <div className="panel toolbar">
      <ViewPicker map={map} state={state} />
      {shownTimes(state).length > 0 && <>
        <span className="divider" />
        <TimeButton state={state} open={opened === 'time'} onClick={() => toggle('time')} />
      </>}
      <span className="divider" />
      <LayersButton state={state} open={opened === 'layers'} onClick={() => toggle('layers')} />
      <CopyLink />
      <button className="icon-button" aria-label="Keyboard shortcuts" title="Keyboard shortcuts"
        aria-expanded={opened === 'shortcuts'} onClick={() => toggle('shortcuts')}>
        <Keyboard aria-hidden="true" />
      </button>
      <button className="icon-button" aria-label="Settings" title="Settings" aria-expanded={opened === 'settings'}
        onClick={() => toggle('settings')}>
        <SettingsCog aria-hidden="true" />
      </button>
    </div>
  </div>;
}

// PhoneControls are the tabs along the bottom of a phone's screen, and the sheet that the open
// one shows above them
function PhoneControls({ map, state, opened, toggle, close }: Panels) {
  // Which kind of markers are listed is kept while the page is open, even when the sheet's closed
  const [listed, setListed] = useState<MarkerKind>('players');
  const open = TABS.find(({ opens }) => opens === opened);
  return <>
    {open && <Sheet title={open.name} onClose={close}>
      {open.opens === 'maps' && <MapPicker map={map} state={state} onPicked={close} />}
      {open.opens === 'markers' && <MarkersSheet map={map} state={state} listed={listed} onList={setListed} />}
      {open.opens === 'view' && <ViewSheet map={map} state={state} />}
      {open.opens === 'settings' && <SettingsPanel map={map} state={state} />}
    </Sheet>}
    <nav className="tabs" aria-label="Controls">
      {TABS.map(({ opens, name, icon: Icon }) =>
        <button key={opens} aria-expanded={opened === opens} onClick={() => toggle(opens)}>
          <Icon aria-hidden="true" />{name}
        </button>)}
    </nav>
  </>;
}

// MarkersSheet lists the players or the banners in the shown world, on a phone, with a switch
// between them. The switch is always there, even when there's nothing to list, so it's clear what
// isn't listed.
function MarkersSheet({ map, state, listed, onList }: {
  map: WorldMap;
  state: MapState;
  listed: MarkerKind;
  onList: (kind: MarkerKind) => void;
}) {
  return <div className="markers-sheet">
    <div className="segmented" role="group" aria-label="Markers">
      {MARKER_KINDS.map(kind =>
        <button key={kind} aria-pressed={listed === kind} onClick={() => onList(kind)}>
          {MARKER_KIND_NAMES[kind]}
        </button>)}
    </div>
    {listed === 'players' && <PlayersList map={map} state={state} />}
    {listed === 'banners' && <BannersList map={map} state={state} />}
  </div>;
}

// ViewSheet has how the map's shown, on a phone
function ViewSheet({ map, state }: { map: WorldMap; state: MapState }) {
  return <div className="view-sheet">
    <ViewPicker map={map} state={state} />
    {shownTimes(state).length > 0 && <TimePicker map={map} state={state} />}
    <CopyLink labelled />
    <Shortcuts />
    {hasLayers(state) && <LayersPicker map={map} state={state} />}
  </div>;
}

// Side is the side of the screen that a popover and the button that opened it are lined up with
type Side = 'left' | 'right';

// Popover is a panel that opens over the map from a button in the same corner, below or above it,
// with an arrow pointing at the button. It opens past the panel that the button's in, unless it's
// `over` that panel, when it's pinned just below the button, covering the rest of the panel.
function Popover({ label, side, opens, over = false, children }: {
  label: string;
  side: Side;
  opens: 'down' | 'up';
  over?: boolean;
  children: ReactNode;
}) {
  const popover = useRef<HTMLDivElement>(null);
  // Every time it's drawn, as the button can move, e.g. as the toolbar's buttons change
  useLayoutEffect(() => {
    const element = popover.current;
    const corner = element?.parentElement;
    const opener = corner?.querySelector<HTMLElement>('[aria-expanded="true"]');
    if (!element || !corner || !opener) return;
    if (over) pinBelow(element, corner, opener, side);
    element.style.setProperty('--arrow-at', `${arrowAt(element, opener, side)}px`);
  });
  return <div ref={popover} className="panel popover" role="dialog" aria-label={label} data-side={side}
    data-opens={opens} data-over={over || undefined}>
    <div className="popover-body">{children}</div>
  </div>;
}

// pinBelow places a popover that's over its button's panel just below the button, lined up with the
// button's side, by setting how far they are into the corner they're in
function pinBelow(popover: HTMLElement, corner: HTMLElement, opener: HTMLElement, side: Side) {
  const within = corner.getBoundingClientRect();
  const button = opener.getBoundingClientRect();
  const inset = side === 'left' ? button.left - within.left : within.right - button.right;
  popover.style.setProperty('--below', `${button.bottom - within.top}px`);
  popover.style.setProperty('--inset', `${inset}px`);
}

// arrowAt gives how far in from its side a popover's arrow goes, to point at the button that opened
// it, near the side they're both lined up with
function arrowAt(popover: HTMLElement, opener: HTMLElement, side: Side): number {
  const from = popover.getBoundingClientRect();
  const to = opener.getBoundingClientRect();
  const into = Math.min(to.width / 2, ARROW_INTO);
  const at = side === 'left' ? to.left + into - from.left : from.right - to.right + into;
  return Math.max(ARROW_INSET, at);
}

// Sheet is a panel that comes up from the bottom of a phone's screen
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <div className="panel sheet" role="dialog" aria-label={title}>
    <header>
      <h1>{title}</h1>
      <button className="icon-button" aria-label="Close" onClick={onClose}><Close aria-hidden="true" /></button>
    </header>
    <div className="sheet-body">{children}</div>
  </div>;
}

// useAccent colours selected controls with the shown map's accent, or its world's, with text that
// can be read on it
function useAccent({ world, map }: MapState) {
  const shownMap = world?.maps.find(({ id }) => id === map);
  const accent = shownMap?.accent ?? world?.accent ?? DEFAULT_ACCENT;
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--accent', accent);
    root.setProperty('--on-accent', isLight(accent) ? 'var(--base)' : 'var(--text)');
  }, [accent]);
}

// useTitle names the page's tab after the shown world, or just Scry until one's shown
function useTitle({ world }: MapState) {
  const title = world ? `${world.name} · Scry` : 'Scry';
  useEffect(() => {
    document.title = title;
  }, [title]);
}

// isLight gives whether a colour, as `#rrggbb`, is light enough for dark text to be read on it
function isLight(colour: string): boolean {
  const [red, green, blue] = [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16) / 255);
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue! > 0.4;
}

function Message({ state }: { state: MapState }) {
  const message = messageFor(state);
  return <div className="panel message" role="status" hidden={!message}>{message}</div>;
}

// messageFor gives what to say in the middle of the screen, if anything. Until a world's shown,
// that's that the worlds are loading, or why they couldn't be.
function messageFor({ worlds, world, stage, problem }: MapState): string | undefined {
  if (worlds?.length === 0) return 'There are no worlds to show.';
  if (!world) return problem ? `The worlds couldn't be loaded, so it'll try again soon: ${problem}` : 'Loading…';
  if (world.maps.length === 0) return 'There are no maps to show.';
  if (stage !== 'waiting') return undefined;
  return "This map isn't ready yet. It'll be here once the Minecraft server has sent everything.";
}

// Crosshairs mark what the camera's turning around, and the middle of the screen if the crosshair's
// always shown. One's kept for the middle, and another for a turn's point off it, e.g. where a drag
// started, so each fades out where it is.
function Crosshairs({ state }: { state: MapState }) {
  const { settings, turning, turningAround, turnIsCovered } = state;
  const shownOn = crosshairOn(settings.crosshair);
  if (shownOn === 'never') return undefined;
  const aroundMiddle = isMiddle(turningAround);
  const middleShown = turning ? aroundMiddle : shownOn === 'always';
  return <>
    <Crosshair at={SCREEN_MIDDLE} shown={middleShown} covered={turning && turnIsCovered} />
    {!aroundMiddle && <Crosshair at={turningAround} shown={turning} covered={turnIsCovered} />}
  </>;
}

// Crosshair marks a point on the screen, fading in and out as it's shown and hidden, and fading
// partly if what it marks is covered
function Crosshair({ at: [right, down], shown, covered }: { at: Point; shown: boolean; covered: boolean }) {
  return <div className="crosshair" style={{ translate: `calc(${right}px - 50%) calc(${down}px - 50%)` }}
    data-shown={shown || undefined} data-covered={covered || undefined} aria-hidden="true" />;
}

// Coordinates shows where the block under the pointer or the crosshair is, or only its column if
// the map's seen from straight above
function Coordinates({ map }: { map: WorldMap }) {
  const pointed = useSyncExternalStore(map.subscribeToPointed, map.pointedAt);
  if (!pointed) return undefined;
  const { x, y, z } = pointed;
  return <div className="panel readout" aria-hidden="true">
    <span>X {x}</span>
    {y !== undefined && <span>Y {y}</span>}
    <span>Z {z}</span>
  </div>;
}

// FrameRate shows how many frames the map drew in the last second, and how long the graphics chip
// took to draw each one, if the browser can time it
function FrameRate({ map }: { map: WorldMap }) {
  const framesPerSecond = useEvery(FRAME_RATE_DELAY, () => map.framesPerSecond());
  const gpuTime = map.gpuTime();
  return <div className="panel readout" aria-hidden="true">
    <span>{framesPerSecond} fps</span>
    {gpuTime !== undefined && <span>{gpuTime.toFixed(1)} ms GPU</span>}
  </div>;
}
