import type { DrawnLooks } from '../looks/looks';
import type { TilePos } from '../tile/mesh';
import type { Reply, Request } from '../tile/worker';
import { type Place, readPlace, type Time, type View, writePlace } from './address';
import { areaAt, type PlacedArea, placeAreas } from './areas';
import { fetchBanners, type NamedBanner } from './banners';
import { type Angle, Camera, GROUND, MAX_ZOOM, MIN_ZOOM, nextCorner, type Ray } from './camera';
import { type Change, ChangeStream } from './changes';
import { type ClockTime, Clocks, type DayTime, dayTimeOf } from './clocks';
import { listenForGestures, listenForPointing, listenForTaps } from './gestures';
import { Glides } from './glides';
import { type Light, type Lighting, lightAt, mixLight, pinnedTicks } from './lighting';
import { backgroundOf, type MapDetails, samePlace } from './maps';
import { isLowOnMemory } from './memory';
import { fetchModLayers, type ModLayer } from './mod-layers';
import {
  frameAim, FrameCounter, leastFrameTime, measureScreenFrame, ReliefZoomFinder, ResolutionFinder, STILL,
} from './pace';
import { easedHeight, type Found, heightNear, isMiddle, type Point, SCREEN_MIDDLE } from './picks';
import { Reliefs } from './reliefs';
import { MOST_PICKED, type PickedBlock, Renderer } from './renderer';
import {
  crosshairOn, isModLayerShown, keepFoundReliefZoom, keepFoundResolution, keepLayers, keepSettings, type Layers,
  readFoundReliefZoom, readFoundResolution, readLayers, readSettings, type Resolution, type Settings,
} from './settings';
import type { PlayerPlace, PlayerStatus, WorldStatus } from './status';
import { Tiles } from './tiles';
import { workerCount, Workers } from './workers';
import type { WorldDetails } from './worlds';

const ANGLES: Record<View, Angle> = {
  isometric: { yaw: Math.PI / 4, pitch: Math.PI / 6 },
  'top-down': { yaw: 0, pitch: Math.PI / 2 },
};

// A degree, in radians
const DEGREE = Math.PI / 180;

// How long the camera takes to move to another angle, in milliseconds
const SWING_TIME = 350;
// How long the camera takes to zoom a step, in milliseconds
const ZOOM_STEP_TIME = 250;

// How long a point the map was zoomed or turned around is picked for after, in milliseconds
const AROUND_PICK_TIME = 1000;

// How long the camera counts as turning for after it last turned, in milliseconds
const TURNING_TIME = 600;

// How far the surface at a turn's point can be from the height it's turning around before it counts
// as covered, in blocks
const COVERED_GAP = 0.25;

// How long the map has to keep still for before its place is put in the address, in milliseconds.
// Safari stops pages from changing theirs too often.
const ADDRESS_DELAY = 250;

// How long to wait before asking again for the list of worlds, or what maps are drawn with, in ms
const RETRY_DELAY = 10_000;

// How long the light takes to fade when the time jumps on the server, or when it's changed on the
// page, in milliseconds
const JUMP_FADE_TIME = 3000;
const PICKED_FADE_TIME = 500;

// How far a clock can be from where it was thought to be before the light fades to the new time,
// rather than going straight there, in ticks
const MOST_TICKS_OUT = 100;

// How often to draw the map again as its day goes by, in milliseconds
const DAY_REDRAW_DELAY = 1000;

// How much earlier than the frame rate a frame can come, in milliseconds
const EARLY_FRAME = 4;

// How far above a player's feet their marker is, in blocks: as high as their eyes are in the game
const EYE_HEIGHT = 1.62;

// How far above the bottom of a banner's block its marker is, in blocks: the middle of the block
const BANNER_HEIGHT = 0.5;

// How far in front of what's marked a block has to be to cover its marker, in blocks
const COVERING_GAP = 1;

// How far in front of an area's box a block has to be to hide it, in blocks, as the height of the
// block's surface is rounded when it's picked
const HIDING_GAP = 0.05;

// How far inside an area's box a place found on it is put, in blocks, so it's in one of the area's
// blocks
const INSIDE_BOX = 0.01;

// How often markers are checked for being covered while they glide, in milliseconds
const MARKER_PICK_DELAY = 250;

// How close the pointer has to be to a marker to point at it, and a finger's tap to tap it, in CSS
// pixels. A finger can be further away, as it covers what it's tapping.
const MARKER_REACH = 14;
const TAP_REACH = 24;

// Where the camera goes in a map it hasn't been to, or in another world, which is its middle
const MIDDLE = { x: 0, z: 0 };

// SHOW_MISSING is whether blocks that the asset pack doesn't have are drawn, which is only for
// debugging, from `?debug=missing` in the page's address
const SHOW_MISSING = new URLSearchParams(location.search).get('debug') === 'missing';

// MapState is what the controls around a map need to know about it. It's replaced when it changes.
export interface MapState {
  // worlds is the worlds that can be shown, which is undefined until the list's loaded
  worlds: WorldDetails[] | undefined;
  // world is the one that's shown, and map is the ID of its map that's shown, if it has any
  world: WorldDetails | undefined;
  map: string | undefined;
  view: View;
  time: Time;
  canZoomIn: boolean;
  canZoomOut: boolean;
  settings: Settings;
  // reliefZoom is how far out blocks are drawn, which is found for the device if it's set to `auto`
  reliefZoom: number;
  // resolution is how many of the screen's pixels are drawn, which is found for the device if it's
  // set to `auto`
  resolution: Resolution;
  // screenFrameRate is how many frames a second the screen shows, once it's been measured
  screenFrameRate: number | undefined;
  // stage is `waiting` while the service doesn't have what the world's maps are drawn with yet
  stage: 'loading' | 'waiting' | 'ready';
  // problem is why something couldn't be loaded, if it's still missing
  problem: string | undefined;
  // turning is whether the camera's turning, or just has, and turningAround is the point on the
  // screen it's turning around, or last turned around. turnIsCovered is whether something's come in
  // front of what it's turning around.
  turning: boolean;
  turningAround: Point;
  turnIsCovered: boolean;
  // online is whether the shown world's server is running, which is undefined until it's known, and
  // for an archived world
  online: boolean | undefined;
  // connected is whether the page is following the shown world's changes and status, which is
  // undefined until it's first tried, and for an archived world
  connected: boolean | undefined;
  // players is who's playing on the shown world's server, which is undefined if they aren't shown
  players: PlayerStatus[] | undefined;
  // banners is the named banners on the shown world's maps, sorted by name, which is undefined
  // until they're loaded
  banners: NamedBanner[] | undefined;
  // modLayers is the layers that other mods put on the shown world's maps, which is undefined until
  // they're loaded
  modLayers: ModLayer[] | undefined;
  // layers is which layers are shown on the map
  layers: Layers;
  // following is the ID of the player the camera follows, if it follows one
  following: string | undefined;
}

// Marker is where a player's or banner's marker is on the screen, by the player's or banner's ID,
// and whether something's in front of what it marks. Its name is shown if it's pointed at, tapped
// or clicked, followed, or a banner that's just been gone to.
export interface Marker {
  id: string;
  at: Point;
  covered: boolean;
  named: boolean;
}

// NamedArea is the area whose name is shown, as it's pointed at, or was tapped, and where on the
// screen it's shown
export interface NamedArea {
  area: PlacedArea;
  at: Point;
}

// TimeOnServer is the day and time on the server, as the game shows it, and whether its clock's
// stopped
export interface TimeOnServer extends DayTime {
  stopped: boolean;
}

// Pointed is the block under the pointer, or only its column if the map's seen from straight above,
// with no Y
export interface Pointed {
  x: number;
  y: number | undefined;
  z: number;
}

// Spot is a point on the screen that's picked: the pointer, the middle of the screen, the point the
// map was last zoomed or turned around, where a finger tapped an area, or a marker, with its ID
type Spot =
  | { kind: 'pointer' | 'middle' | 'around' | 'area'; at: Point }
  | { kind: 'marker'; at: Point; marker: string };

// SPOTS_WITHOUT_MARKERS is how many spots there can be that aren't markers
const SPOTS_WITHOUT_MARKERS = 4;

// Position is a point in the world, in blocks
type Position = [x: number, y: number, z: number];

// Shown is a map that's being shown, with its tiles and reliefs
interface Shown {
  map: MapDetails;
  tiles: Tiles;
  reliefs: Reliefs;
}

// WorldMap draws a world's map on a canvas, and moves it as the visitor does. It starts at the
// place in the page's address, and keeps the address up to date.
export class WorldMap {
  state: MapState;

  private readonly camera = new Camera();
  private readonly renderer: Renderer;
  // shown is undefined until the list of worlds is loaded, or if the shown world has no maps
  private shown: Shown | undefined;
  // wanted is the IDs of the world and map in the page's address, until the list of worlds loads
  private wanted: Pick<Place, 'world' | 'map'> = { world: undefined, map: undefined };
  private readonly workers = new Workers(
    workerCount(navigator.hardwareConcurrency, isLowOnMemory()),
    () => new Worker(new URL('../tile/worker.ts', import.meta.url), { type: 'module' }),
    reply => this.receive(reply),
  );
  private readonly listeners = new Set<() => void>();
  // places has where the camera was in each of the shown world's maps it's left, by the map's ID
  private readonly places = new Map<string, { x: number; z: number }>();
  // swing is the camera swinging round to another angle, around what's at the height `around` in
  // the middle of the screen
  private swing: { from: Angle; to: Angle; around: number; start: number } | undefined;
  // isometricYaw is the yaw that the isometric view was last turned to, which it goes back to from
  // the top-down view
  private isometricYaw = ANGLES.isometric.yaw;
  // zoomStep is the camera zooming from one zoom to another, around what's at the height `around`
  // in the middle of the screen
  private zoomStep: { from: number; to: number; around: number; start: number } | undefined;
  // clocks has the times on the clocks of the shown world's server, and glides where its players
  // are drawn
  private clocks = new Clocks();
  private glides = new Glides();
  // markers are where the shown map's markers are on the screen, markerPlaces where what they mark
  // is in the world, by their IDs, and covered has the IDs of those that something's in front of
  private markers: Marker[] = [];
  private markerPlaces = new Map<string, Position>();
  // areas are the areas on the shown map, from the layers that are shown, in the order they're
  // drawn
  private areas: PlacedArea[] = [];
  // areaTap is where a finger last tapped to name an area, until the next tap, and the place on
  // the surface it tapped, which is undefined until that's been picked. namedArea is the area
  // whose name is shown, if there is one.
  private areaTap: { at: Point; place: Position | undefined } | undefined;
  private namedArea: NamedArea | undefined;
  private covered = new Set<string>();
  // tapped is the ID of the marker that was last tapped or clicked, and namedBanner the banner that
  // was last gone to, until the map's moved, if there are any
  private tapped: string | undefined;
  private namedBanner: string | undefined;
  private readonly moveListeners = new Set<() => void>();
  // markerFrame is the frame that markers are moved on, and lastPick is when the spots, with the
  // markers on the screen, were last picked, in milliseconds
  private markerFrame: number | undefined;
  private lastPick = -Infinity;
  // changes follows the changes to the shown world, unless it's archived
  private changes: ChangeStream | undefined;
  private readonly reliefZoomFinder = new ReliefZoomFinder(readFoundReliefZoom());
  private readonly resolutionFinder = new ResolutionFinder(readFoundResolution());
  // screenFrame is how long the screen shows each frame for, in milliseconds
  private screenFrame = 1000 / 60;
  private readonly frames = new FrameCounter();
  // lastDrawn is when the map was last drawn, and lastMoved when the camera was last moved, in
  // milliseconds
  private lastDrawn = -Infinity;
  private lastMoved = -Infinity;
  // addedSinceDrawn is whether anything's been added to the graphics chip since the map was last
  // drawn
  private addedSinceDrawn = false;
  private drawnLight: Light | undefined;
  private fade: { from: Light; start: number; time: number } | undefined;
  private frame: number | undefined;
  private dayTimer: ReturnType<typeof setTimeout> | undefined;
  // pickedTime is the time of day the visitor picked, which is `live` if they haven't. It can
  // differ from the time that's shown, as an archived world can't show the time on its server.
  private pickedTime: Time = 'live';
  private addressTimer: ReturnType<typeof setTimeout> | undefined;
  // pointer is where the mouse is over the map, and pointed is what's under it, if there's anything
  private pointer: Point | undefined;
  private pointed: Pointed | undefined;
  private readonly pointedListeners = new Set<() => void>();
  // around is the point the map was last zoomed or turned around, if it's not the middle of the
  // screen, e.g. between the fingers of a pinch, and when it stops being picked
  private around: { at: Point; until: number } | undefined;
  // found is what the last pick found, and picking is the spots that are being picked
  private found: Found[] = [];
  // pointerBlock is the block that the last pick found under the pointer, if it found one
  private pointerBlock: PickedBlock | undefined;
  private picking: Spot[] = [];
  // pickWanted is whether the spots have to be picked again, as they or the map have moved, and
  // pickFrame is the frame that they're picked on, or checked for on the graphics chip
  private pickWanted = false;
  private pickFrame: number | undefined;
  // turnHeight is the height the camera turns around at the last turn's point on the screen, and
  // when it was last eased, in milliseconds. It eases towards `target`, the height that was found
  // at the point when the turn started, or when the map last moved under it.
  private turnHeight: { height: number; point: Point; at: number; target: number | undefined } = {
    height: GROUND, point: SCREEN_MIDDLE, at: -Infinity, target: undefined,
  };
  private turningTimer: ReturnType<typeof setTimeout> | undefined;

  // Throws if the browser can't draw maps
  constructor(canvas: HTMLCanvasElement) {
    const settings = readSettings();
    this.state = {
      worlds: undefined, world: undefined, map: undefined, view: 'isometric', time: 'live',
      canZoomIn: true, canZoomOut: true,
      settings, reliefZoom: this.reliefZoomFor(settings), resolution: this.resolutionFor(settings),
      screenFrameRate: undefined, stage: 'loading', problem: undefined,
      turning: false, turningAround: SCREEN_MIDDLE, turnIsCovered: false,
      online: undefined, connected: undefined, players: undefined, banners: undefined, modLayers: undefined,
      layers: readLayers(), following: undefined,
    };
    this.camera.reliefZoom = this.state.reliefZoom;
    void measureScreenFrame().then(time => {
      if (time === undefined) return;
      this.screenFrame = time;
      this.changeState({ screenFrameRate: Math.round(1000 / time) });
    });
    this.renderer = new Renderer(canvas, settings, this.state.resolution);
    this.ask({ kind: 'worlds' });

    this.goTo(readPlace(location.hash));
    addEventListener('hashchange', () => this.goTo(readPlace(location.hash)));
    document.addEventListener('visibilitychange', () => this.followChangesIfVisible());
    new ResizeObserver(() => this.resize(canvas)).observe(canvas);
    listenForGestures(canvas, this);
    listenForPointing(canvas, pointer => this.pointAt(pointer));
    listenForTaps(canvas, (at, finger) => this.tapAt(at, finger));
    // Phones can take the graphics chip away from a page that's in the background. The address has
    // where the map was, so starting again is enough.
    canvas.addEventListener('webglcontextlost', event => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => location.reload());
  }

  // subscribe calls a listener whenever the state changes, until the function it gives is called
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // subscribeToPointed calls a listener whenever what's under the pointer changes, until the
  // function it gives is called
  subscribeToPointed = (listener: () => void): (() => void) => {
    this.pointedListeners.add(listener);
    return () => this.pointedListeners.delete(listener);
  };

  // pointedAt gives what's under the pointer, if there's anything
  pointedAt = (): Pointed | undefined => this.pointed;

  // subscribeToMoves calls a listener whenever the map's drawn, or its markers move, until the
  // function it gives back is called
  subscribeToMoves = (listener: () => void): (() => void) => {
    this.moveListeners.add(listener);
    return () => this.moveListeners.delete(listener);
  };

  // markersOnMap gives where the shown map's markers are on the screen
  markersOnMap = (): readonly Marker[] => this.markers;

  // areaNamed gives the area whose name is shown, if there is one
  areaNamed = (): NamedArea | undefined => this.namedArea;

  // north gives which way north is on the screen, along the ground, in radians clockwise from up
  north(): number {
    const { x, z } = this.camera;
    const [right, down] = this.camera.screenPointOf(x, GROUND, z - 1);
    return Math.atan2(right, -down);
  }

  // timeOnServer gives the day and time on the shown world's server, in the shown map's dimension.
  // It's undefined if the map has no day, or the time on the server isn't known.
  timeOnServer(): TimeOnServer | undefined {
    const day = this.shown?.map.lighting.day;
    const ticks = this.clockTicks(performance.now());
    if (!day || ticks === undefined) return undefined;
    return { ...dayTimeOf(ticks, day.ticks), stopped: this.clocks.isStopped(day.clock) };
  }

  // framesPerSecond gives how many frames were drawn in the last second. The map's only drawn while
  // something on it changes, so it's 0 while it's still.
  framesPerSecond(): number {
    return this.frames.perSecond(performance.now());
  }

  // gpuTime gives how long the graphics chip took to draw each frame in the last second, on
  // average, in milliseconds. It's undefined if none were timed, e.g. as the browser can't.
  gpuTime(): number | undefined {
    return this.renderer.timer.averageTime(performance.now());
  }

  // pan moves the map across the screen by some pixels, stops following a player, and stops naming
  // the banner that was gone to
  pan(right: number, down: number) {
    this.follow(undefined);
    this.namedBanner = undefined;
    this.zoomStep = undefined;
    this.forgetTurnTarget();
    this.camera.pan(right, down);
    this.updateAfterMove();
  }

  // zoomBy zooms in by a factor, or out if it's under 1, around what's at a point from the screen's
  // middle
  zoomBy(factor: number, right = 0, down = 0) {
    this.zoomStep = undefined;
    this.forgetTurnTarget();
    const point: Point = [right, down];
    this.pickAround(point);
    this.camera.zoomBy(factor, right, down, heightNear(this.found, point));
    this.updateAfterMove();
  }

  // stepZoomBy zooms in by a factor, or out if it's under 1, around what's in the middle of the
  // screen, easing there over a moment. Zooming again before it's there zooms on from where it was
  // going.
  stepZoomBy(factor: number) {
    const to = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (this.zoomStep?.to ?? this.camera.zoom) * factor));
    const around = this.zoomStep?.around ?? heightNear(this.found, SCREEN_MIDDLE) ?? GROUND;
    this.zoomStep = { from: this.camera.zoom, to, around, start: performance.now() };
    this.redraw();
  }

  // turnBy turns the map around what's at a point from the screen's middle, which is the same array
  // for the whole of a turn. It goes around the height of what was there when the turn started,
  // even if that's covered up as it turns. The top-down view always has north at the top, so it
  // doesn't turn.
  turnBy(radians: number, around: Point) {
    if (this.state.view === 'top-down') return;
    // It might not have finished tipping over from the top-down view
    this.swing = undefined;
    this.pickAround(around);
    this.easeTurnHeight(around, performance.now());
    const angle = { yaw: this.camera.yaw + radians, pitch: ANGLES.isometric.pitch };
    this.camera.turnTo(angle, ...around, this.turnHeight.height);
    this.markTurning();
    this.updateAfterMove();
  }

  // turnToNextCorner swings the camera round to the nearest corner in a direction, so going back
  // from just past a corner goes to that corner. The map turns clockwise on the screen if
  // `direction` is 1, or anticlockwise if it's -1. The top-down view doesn't turn.
  turnToNextCorner(direction: 1 | -1) {
    if (this.state.view === 'top-down') return;
    const from = (this.swing?.to ?? this.camera).yaw;
    this.swingTo({ yaw: nextCorner(from, direction), pitch: ANGLES.isometric.pitch });
    this.updateAfterMove();
  }

  // turnToStart swings the camera round to the corner it starts at. The top-down view doesn't turn.
  turnToStart() {
    if (this.state.view === 'top-down') return;
    this.swingTo({ yaw: nearestTurnOf(ANGLES.isometric.yaw, this.camera.yaw), pitch: ANGLES.isometric.pitch });
    this.updateAfterMove();
  }

  // setWorld shows another world, at the middle of one of its maps, or its first, and stops
  // following a player
  setWorld(id: string, mapId?: string) {
    if (id === this.state.world?.id) return;
    this.follow(undefined);
    this.namedBanner = undefined;
    this.showFromList({ world: id, map: mapId });
    this.camera.moveTo(MIDDLE.x, MIDDLE.z);
    this.updateAfterMove();
  }

  // setMap shows another of the world's maps. In a map of the same dimension, the camera's at the
  // same place. In another dimension, it's back where it was last in that map, or at its middle,
  // unless the settings say to go to the same place. It stops following a player, and naming the
  // banner that was gone to.
  setMap(id: string) {
    const { world } = this.state;
    const map = world?.maps.find(map => map.id === id);
    if (!world || !map || map === this.shown?.map) return;
    this.follow(undefined);
    this.namedBanner = undefined;
    const to = this.shown && this.placeIn(map, this.shown.map);
    this.switchMap(world, map);
    if (to) this.camera.moveTo(to.x, to.z);
    this.updateAfterMove();
  }

  // follow keeps a player in the middle of the screen, switching to their dimension's map as they
  // go, until the map's moved or switched by the visitor, or they're no longer on the server. It
  // shows players if they're hidden, or stops following if `id` is undefined.
  follow(id: string | undefined) {
    if (id === this.state.following) return;
    if (id) this.setLayers({ players: true });
    this.changeState({ following: id });
    this.writeAddressSoon();
    this.redraw();
  }

  // goToPlayer moves the camera to a player, switching to their dimension's map, and stops
  // following another. It shows players if they're hidden.
  goToPlayer(id: string) {
    const place = this.glides.placeAt(id, performance.now());
    if (!place) return;
    if (id !== this.state.following) this.follow(undefined);
    this.setLayers({ players: true });
    this.moveToPlace(place);
    this.updateAfterMove();
  }

  // goToBanner moves the camera to a banner, on the shown map if it's on it, or else the first
  // surface map it's on, or else its first map. It names the banner until the map's moved, stops
  // following a player, and shows banners if they're hidden.
  goToBanner(banner: NamedBanner) {
    const { world } = this.state;
    const maps = world?.maps.filter(map => banner.maps.includes(map.id)) ?? [];
    const map = maps.find(map => map === this.shown?.map) ?? maps.find(map => map.kind === 'surface') ?? maps[0];
    if (!world || !map) return;
    this.follow(undefined);
    this.setLayers({ banners: true });
    if (map !== this.shown?.map) this.switchMap(world, map);
    this.camera.centreOn(...bannerPoint(banner));
    this.namedBanner = banner.id;
    this.updateAfterMove();
  }

  // setLayers shows or hides layers, and keeps which are shown in the browser
  setLayers(changes: Partial<Layers>) {
    const kinds = Object.keys(changes) as (keyof Layers)[];
    if (kinds.every(kind => this.state.layers[kind] === changes[kind])) return;
    const layers = { ...this.state.layers, ...changes };
    keepLayers(layers);
    this.changeState({ layers });
    if (changes.mods) this.showAreas();
    this.moveMarkersSoon();
  }

  // setModLayerShown shows or hides a layer that another mod puts on maps, by its ID, and keeps
  // which are shown in the browser
  setModLayerShown(id: string, shown: boolean) {
    if (isModLayerShown(this.state.layers, id) === shown) return;
    this.setLayers({ mods: { ...this.state.layers.mods, [id]: shown } });
  }

  // setView swings the camera round to a view. The isometric view goes back to how it was turned
  // before the top-down view.
  setView(view: View) {
    if (view === this.state.view) return;
    if (view === 'top-down') this.isometricYaw = (this.swing?.to ?? this.camera).yaw;
    this.changeState({ view });
    const yaw = view === 'isometric' ? this.isometricYaw : ANGLES[view].yaw;
    // The shortest way round, as it could have been turned more than once
    this.swingTo({ yaw: nearestTurnOf(yaw, this.camera.yaw), pitch: ANGLES[view].pitch });
    this.updateAfterMove();
  }

  // setSettings changes how the map's drawn, and keeps the settings in the browser. Anti-aliasing
  // can only be changed by loading the page again.
  setSettings(changes: Partial<Settings>) {
    const was = this.state.settings, settings = { ...was, ...changes };
    keepSettings(settings);
    if (settings.antialiasing !== was.antialiasing) {
      location.reload();
      return;
    }
    this.changeState({ settings });
    if (settings.resolution === 'auto' && was.resolution !== 'auto') this.resolutionFinder.restart();
    this.renderer.setSmoothEdges(settings.smoothEdges);
    this.useReliefZoom(this.reliefZoomFor(settings));
    this.useResolution(this.resolutionFor(settings));
    if (settings.smoothLighting !== was.smoothLighting) this.rebuildTiles();
    this.updateAfterMove();
  }

  // setTime shows the map at the time of day the visitor picked, fading to it, and keeps it for the
  // other worlds. An archived world can't be shown at the time on its server.
  setTime(time: Time) {
    if (time !== this.timeIn(this.state.world, time)) return;
    this.pickedTime = time;
    if (time !== this.state.time) {
      this.fadeLight(PICKED_FADE_TIME);
      this.changeState({ time });
    }
    this.updateAfterMove();
  }

  private goTo({ world, map, x, z, zoom, view, rotation, time, follow }: Place) {
    this.changeState({ following: follow });
    this.showFromList({ world, map });
    this.camera.moveTo(x, z);
    this.camera.zoom = zoom;
    this.zoomStep = undefined;
    this.swing = undefined;
    this.isometricYaw = rotation * DEGREE;
    this.camera.yaw = view === 'isometric' ? this.isometricYaw : ANGLES[view].yaw;
    this.camera.pitch = ANGLES[view].pitch;
    this.pickedTime = time;
    this.changeState({ view, time: this.timeIn(this.state.world, time) });
    this.updateAfterMove();
  }

  // The time a world can be shown at, which is the day instead of the time on the server for an
  // archived world
  private timeIn(world: WorldDetails | undefined, time: Time): Time {
    return world?.archived && time === 'live' ? 'day' : time;
  }

  // Where the camera goes in a map that's switched to from another. The same place is the middle if
  // their dimensions aren't linked.
  private placeIn(map: MapDetails, from: MapDetails): { x: number; z: number } {
    if (map.dimension === from.dimension || this.state.settings.switchMapsTo === 'same-place') {
      return samePlace(from, map, this.camera.x, this.camera.z) ?? MIDDLE;
    }
    return this.places.get(map.id) ?? MIDDLE;
  }

  // Shows the world with an ID, or the first if it's not in the list, and its map with an ID, or
  // its first. If the list hasn't loaded yet, that's done once it has.
  private showFromList(wanted: Pick<Place, 'world' | 'map'>) {
    const { worlds } = this.state;
    if (!worlds) {
      this.wanted = wanted;
      return;
    }
    const world = worlds.find(world => world.id === wanted.world) ?? worlds[0];
    if (!world) return;
    if (world !== this.state.world) this.enter(world);
    const map = world.maps.find(map => map.id === wanted.map) ?? world.maps[0];
    if (map && map !== this.shown?.map) this.show(world, map);
  }

  // Switches to another world, forgetting the one that was shown, and asks for what its maps are
  // drawn with. None of its maps are shown yet.
  private enter(world: WorldDetails) {
    this.hide();
    this.places.clear();
    this.clocks = new Clocks();
    this.glides = new Glides();
    this.covered.clear();
    this.changes?.close();
    this.changes = world.archived ? undefined : new ChangeStream(
      world.id, change => this.receiveChange(change), status => this.receiveStatus(status),
      connected => this.changeState({ connected }), () => this.loadBanners(world), () => this.loadModLayers(world),
    );
    // An archived world's banners and layers never change, so they're only loaded once
    if (world.archived) {
      this.loadBanners(world);
      this.loadModLayers(world);
    }
    this.followChangesIfVisible();
    this.renderer.removeLooks();
    const time = this.timeIn(world, this.pickedTime);
    this.changeState({
      world, map: undefined, time, stage: 'loading', problem: undefined, online: undefined, connected: undefined,
      players: undefined, banners: undefined, modLayers: undefined,
    });
    this.tapped = undefined;
    this.namedBanner = undefined;
    this.ask({ kind: 'looks', world: world.id });
  }

  // Keeps where the camera is in the shown map, then shows another of the world's maps
  private switchMap(world: WorldDetails, map: MapDetails) {
    if (this.shown) this.places.set(this.shown.map.id, { x: this.camera.x, z: this.camera.z });
    this.show(world, map);
  }

  // Moves the camera so a place is in the middle of the screen, at the height of a player's eyes,
  // switching to a map of its dimension if the shown one isn't. A map of the same kind as the shown
  // one is picked if there is one.
  private moveToPlace({ dimension, x, y, z }: PlayerPlace) {
    const { world } = this.state;
    if (!world) return;
    if (this.shown?.map.dimension !== dimension) {
      const maps = world.maps.filter(map => map.dimension === dimension);
      const map = maps.find(map => map.kind === this.shown?.map.kind) ?? maps[0];
      if (!map) return;
      this.switchMap(world, map);
    }
    this.camera.centreOn(x, y + EYE_HEIGHT, z);
  }

  // Shows a map of a world, forgetting the one that was shown, and where an area was tapped on it
  private show(world: WorldDetails, map: MapDetails) {
    this.hide();
    this.areaTap = undefined;
    this.shown = {
      map,
      tiles: this.tilesOf(world, map),
      reliefs: new Reliefs(this.renderer, pos => this.ask({ kind: 'relief', world: world.id, map: map.id, pos })),
    };
    this.renderer.setBackground(backgroundOf(map.dimension));
    // It's lit as it is now straight away, rather than fading from how the last map was
    this.drawnLight = undefined;
    this.fade = undefined;
    this.changeState({ map: map.id });
    this.showAreas();
    this.redraw();
  }

  // Forgets the map that's shown, if there is one
  private hide() {
    this.shown?.tiles.removeAll();
    this.shown?.reliefs.removeAll();
    this.shown = undefined;
  }

  private tilesOf(world: WorldDetails, map: MapDetails): Tiles {
    const options = { smoothLighting: this.state.settings.smoothLighting, showMissing: SHOW_MISSING };
    // The connector leaves most of what cave culling would hide out of surface maps, so only cave
    // maps are culled
    const culled = map.kind === 'cave';
    const request = (pos: TilePos) =>
      this.ask({ kind: 'tile', world: world.id, map: map.id, pos, options, passages: culled });
    const drop = (pos: TilePos) => this.ask({ kind: 'drop', world: world.id, map: map.id, pos });
    return new Tiles(this.renderer, request, drop, this.workers.tilesAtOnce, culled);
  }

  // Builds the shown map's tiles again, with the settings as they are now
  private rebuildTiles() {
    if (!this.shown || !this.state.world) return;
    this.shown.tiles.removeAll();
    this.shown.tiles = this.tilesOf(this.state.world, this.shown.map);
  }

  // The relief zoom that the settings say, or that's been found for the device
  private reliefZoomFor(settings: Settings): number {
    return settings.reliefZoom === 'auto' ? this.reliefZoomFinder.zoom : settings.reliefZoom;
  }

  private useReliefZoom(zoom: number) {
    this.camera.reliefZoom = zoom;
    this.changeState({ reliefZoom: zoom });
  }

  // The resolution that the settings say, or that's been found for the device
  private resolutionFor(settings: Settings): Resolution {
    return settings.resolution === 'auto' ? this.resolutionFinder.resolution : settings.resolution;
  }

  private useResolution(resolution: Resolution) {
    this.renderer.setResolution(resolution);
    this.changeState({ resolution });
  }

  // Swings the camera from where it's looking to an angle, around what's in the middle of the
  // screen, turning it as far as their yaws are apart, even if that's more than half a turn
  private swingTo(to: Angle) {
    const now = performance.now();
    // Each swing is a turn of its own
    this.easeTurnHeight([0, 0], now);
    const from = { yaw: this.camera.yaw, pitch: this.camera.pitch };
    this.swing = { from, to, around: this.turnHeight.height, start: now };
    this.markTurning();
    this.redraw();
  }

  // Eases `turnHeight` on to a time, for a turn around a point, which is the same array for the
  // whole of the turn. A turn of its own starts at the height that's found at its point, rather
  // than easing to it.
  private easeTurnHeight(point: Point, now: number) {
    const { height, point: last, at, target } = this.turnHeight;
    const isSameTurn = point === last;
    const to = isSameTurn && target !== undefined ? target : heightNear(this.found, point);
    const elapsed = isSameTurn ? now - at : Infinity;
    this.turnHeight = { height: easedHeight(height, to ?? GROUND, elapsed), point, at: now, target: to };
  }

  // Forgets the height that the turn goes around, as the map's moved under its point, so it's
  // found again
  private forgetTurnTarget() {
    this.turnHeight = { ...this.turnHeight, target: undefined };
  }

  // Keeps a point the map's zoomed or turned around picked for a moment, unless it's the middle of
  // the screen, which always is
  private pickAround(point: Point) {
    if (!isMiddle(point)) this.around = { at: point, until: performance.now() + AROUND_PICK_TIME };
  }

  // Says the camera's turning around the last turn's point, until a moment after it last turns
  private markTurning() {
    this.changeState({ turning: true, turningAround: this.turnHeight.point });
    clearTimeout(this.turningTimer);
    this.turningTimer = setTimeout(() => this.changeState({ turning: false }), TURNING_TIME);
  }

  private updateAfterMove() {
    this.lastMoved = performance.now();
    this.changeState({ canZoomIn: this.camera.zoom < MAX_ZOOM, canZoomOut: this.camera.zoom > MIN_ZOOM });
    this.writeAddressSoon();
    this.redraw();
  }

  // Puts where the camera is in the page's address, once it's kept still for a moment
  private writeAddressSoon() {
    clearTimeout(this.addressTimer);
    this.addressTimer = setTimeout(() => {
      const { x, z, zoom } = this.camera;
      const { world, map, view } = this.state;
      // It's where it'll be once it's swung round
      const rotation = (this.swing?.to ?? this.camera).yaw / DEGREE;
      const time = this.pickedTime, follow = this.state.following;
      history.replaceState(null, '', writePlace({ world: world?.id, map, x, z, zoom, view, rotation, time, follow }));
    }, ADDRESS_DELAY);
  }

  private resize(canvas: HTMLCanvasElement) {
    this.camera.width = canvas.clientWidth;
    this.camera.height = canvas.clientHeight;
    this.renderer.resize(canvas.clientWidth, canvas.clientHeight);
    // Resizing clears it, so waiting for the next frame would make it flash
    this.draw(performance.now());
  }

  private changeState(changes: Partial<MapState>) {
    const keys = Object.keys(changes) as (keyof MapState)[];
    if (keys.every(key => this.state[key] === changes[key])) return;
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }

  private ask(request: Request) {
    this.workers.ask(request);
  }

  private receive(reply: Reply) {
    switch (reply.kind) {
      case 'worlds':
        this.receiveWorlds(reply.worlds);
        break;
      case 'looks':
        if (reply.world !== this.state.world?.id) return;
        this.receiveLooks(reply.world, reply.drawn);
        this.addedSinceDrawn = true;
        break;
      case 'tile':
        if (!this.shown || !this.isShown(reply)) return;
        this.shown.tiles.add(reply.pos, reply.tile);
        this.addedSinceDrawn = true;
        this.changeState({ problem: undefined });
        this.redraw();
        break;
      case 'dropped':
        if (!this.shown || !this.isShown(reply)) return;
        this.shown.tiles.forgetDropped(reply.pos);
        this.redraw();
        break;
      case 'relief':
        if (!this.shown || !this.isShown(reply)) return;
        this.shown.reliefs.add(reply.pos, reply.relief);
        this.addedSinceDrawn = true;
        this.changeState({ problem: undefined });
        this.redraw();
        break;
      case 'failed':
        this.changeState({ problem: reply.reason });
        this.retryLater(reply.request);
        this.redraw();
    }
  }

  // isShown is whether a world's map is the one that's shown
  private isShown({ world, map }: { world: string; map: string }): boolean {
    return world === this.state.world?.id && map === this.shown?.map.id;
  }

  // Asks again for what failed. What's for a world or map that's no longer shown is left out.
  private retryLater(request: Request) {
    const { shown } = this;
    switch (request.kind) {
      case 'worlds': setTimeout(() => this.ask({ kind: 'worlds' }), RETRY_DELAY); break;
      case 'looks': this.askForLooksLater(request.world); break;
      case 'tile':
        if (shown && this.isShown(request)) shown.tiles.retryLater(request.pos, () => this.retrySquares());
        break;
      case 'relief':
        if (shown && this.isShown(request)) shown.reliefs.retryLater(request.pos, () => this.retrySquares());
    }
  }

  private receiveWorlds(worlds: WorldDetails[]) {
    this.changeState({ worlds, problem: undefined });
    this.showFromList(this.wanted);
  }

  // Follows the changes to the shown world while the page can be seen. Browsers only have a few
  // connections to each site, so streams in pages in the background would take them up.
  private followChangesIfVisible() {
    if (document.hidden) this.changes?.close();
    else this.changes?.open();
  }

  // Has what's changed in the shown map loaded again
  private receiveChange(change: Change) {
    if (change.map !== this.shown?.map.id) return;
    if (change.kind === 'tiles') {
      for (const pos of change.positions) this.shown.tiles.outdate(pos);
    } else {
      for (const pos of change.positions) this.shown.reliefs.outdate(pos);
    }
    this.redraw();
  }

  // Keeps the shown world's status, and stops following a player who's no longer on the server
  private receiveStatus({ online, clocks, players }: WorldStatus) {
    const now = performance.now();
    this.keepClocks(clocks, now);
    this.glides.set(players ?? [], now);
    const { following } = this.state;
    if (following && !players?.some(({ id }) => id === following)) this.follow(undefined);
    this.changeState({ online, players });
    this.moveMarkersSoon();
  }

  // Loads a world's banners, if it's still shown once they're loaded, or tries again in a while if
  // they can't be
  private loadBanners(world: WorldDetails) {
    fetchBanners(world).then(banners => {
      if (world !== this.state.world) return;
      this.changeState({ banners });
      this.moveMarkersSoon();
    }, () => setTimeout(() => {
      if (world === this.state.world) this.loadBanners(world);
    }, RETRY_DELAY));
  }

  // Loads the layers that other mods put on a world's maps, if it's still shown once they're
  // loaded, or tries again in a while if they can't be
  private loadModLayers(world: WorldDetails) {
    fetchModLayers(world).then(modLayers => {
      if (world !== this.state.world) return;
      this.changeState({ modLayers });
      this.showAreas();
    }, () => setTimeout(() => {
      if (world === this.state.world) this.loadModLayers(world);
    }, RETRY_DELAY));
  }

  // Draws the areas on the shown map, from the layers that are shown
  private showAreas() {
    const { modLayers = [], layers } = this.state;
    const dimension = this.shown?.map.dimension;
    const isShown = ({ id }: ModLayer) => isModLayerShown(layers, id);
    this.areas = dimension === undefined ? [] : placeAreas(modLayers, dimension, isShown);
    this.renderer.setAreas(this.areas);
    this.redraw();
    this.moveMarkersSoon();
  }

  // Keeps the times on the clocks, fading the light if the shown map's clock isn't where it was
  // thought to be
  private keepClocks(times: ClockTime[], now: number) {
    const before = this.clockTicks(now);
    this.clocks.set(times, now);
    const after = this.clockTicks(now);
    const jumped = before !== undefined && after !== undefined && Math.abs(after - before) > MOST_TICKS_OUT;
    if (jumped && this.state.time === 'live') this.fadeLight(JUMP_FADE_TIME);
    this.redraw();
  }

  // The time on the clock that the shown map's day follows, which is undefined if it has no day, or
  // the time isn't known yet
  private clockTicks(now: number): number | undefined {
    const day = this.shown?.map.lighting.day;
    return day && this.clocks.ticks(day.clock, now);
  }

  private receiveLooks(world: string, drawn: DrawnLooks | undefined) {
    if (!drawn) {
      this.changeState({ stage: 'waiting', problem: undefined });
      this.askForLooksLater(world);
      return;
    }
    this.renderer.setLooks(drawn);
    this.changeState({ stage: 'ready', problem: undefined });
    this.redraw();
  }

  // Tiles and reliefs that failed are only asked for again if they're still on the screen, so this
  // also clears the problem in case none are
  private retrySquares() {
    this.changeState({ problem: undefined });
    this.redraw();
  }

  // Asks again for what a world's maps are drawn with, in a while, if it's still shown then
  private askForLooksLater(world: string) {
    setTimeout(() => {
      if (world === this.state.world?.id) this.ask({ kind: 'looks', world });
    }, RETRY_DELAY);
  }

  // Draws the map on the next frame, but no more often than the frame rate that's set
  private redraw() {
    this.frame ??= requestAnimationFrame(now => {
      this.frame = undefined;
      // Frames don't come exactly on time, so they're let through a little early
      if (now - this.lastDrawn < leastFrameTime(this.state.settings.frameRate) - EARLY_FRAME) this.redraw();
      else this.draw(now);
    });
  }

  // pointAt follows the mouse to a point on the map, or to undefined once it's left
  private pointAt(pointer: Point | undefined) {
    this.pointer = pointer;
    this.pickSoon();
    this.moveMarkersSoon();
  }

  // Moves the markers on the next frame, and on each frame after that while players are gliding
  private moveMarkersSoon() {
    this.markerFrame ??= requestAnimationFrame(now => {
      this.markerFrame = undefined;
      this.moveMarkers(now);
      if (this.glides.isGliding(now)) this.moveMarkersSoon();
    });
  }

  // Works out where the shown map's markers are on the screen, and which are named, along with the
  // area that's named. While they move, they're picked again every so often, to find which are
  // covered.
  private moveMarkers(now: number) {
    this.markerPlaces = this.markerPlacesAt(now);
    const { following } = this.state;
    const markers: Marker[] = [];
    for (const [id, place] of this.markerPlaces) {
      const named = id === following || id === this.tapped || id === this.namedBanner;
      markers.push({ id, at: this.camera.screenPointOf(...place), covered: this.covered.has(id), named });
    }
    const pointed = this.pointer && nearestMarker(markers, this.pointer, MARKER_REACH);
    if (pointed) pointed.named = true;
    this.markers = markers;
    this.namedArea = pointed ? undefined : this.areaToName();
    for (const listener of this.moveListeners) listener();
    if (markers.length > 0 && now - this.lastPick >= MARKER_PICK_DELAY) this.pickSoon();
  }

  // Gives where each of the shown map's markers is in the world, by its ID, for the layers that are
  // shown
  private markerPlacesAt(now: number): Map<string, Position> {
    const places = new Map<string, Position>();
    const map = this.shown?.map;
    const { players = [], banners = [], layers } = this.state;
    if (!map) return places;
    if (layers.players) {
      for (const { id } of players) {
        const place = this.glides.placeAt(id, now);
        if (place?.dimension === map.dimension) places.set(id, [place.x, place.y + EYE_HEIGHT, place.z]);
      }
    }
    if (layers.banners) {
      for (const banner of banners) {
        if (banner.maps.includes(map.id)) places.set(banner.id, bannerPoint(banner));
      }
    }
    return places;
  }

  // Gives the area to name: the one under the pointer, if there is one, or else the one where a
  // finger last tapped, with where its name goes on the screen
  private areaToName(): NamedArea | undefined {
    if (this.pointer) {
      const area = this.areaPointedAt(this.pointer);
      if (area) return { area, at: this.pointer };
    }
    const place = this.areaTap?.place;
    if (!place) return undefined;
    const area = areaAt(this.areas, Math.floor(place[0]), Math.floor(place[2]));
    return area && { area, at: this.camera.screenPointOf(...place) };
  }

  // Gives the area under the pointer: the one whose box it's over, unless a block's in front of it,
  // or else the one that the block under it is in
  private areaPointedAt(pointer: Point): PlacedArea | undefined {
    const box = this.boxSeenAt(pointer, this.pointerBlock);
    if (box) return box.area;
    return this.pointed && areaAt(this.areas, this.pointed.x, this.pointed.z);
  }

  // Gives the area whose box is seen at a point on the screen, with a place a tiny way inside it,
  // unless the block that was picked there is in front of it. Seen from straight above, including
  // from reliefs, the column of blocks at the point is in the same area, so no box is looked for.
  private boxSeenAt(at: Point, block: PickedBlock | undefined): { area: PlacedArea; place: Position } | undefined {
    if (this.isFromAbove()) return undefined;
    const ray = this.camera.rayAt(...at);
    const box = this.renderer.areaAlong(ray);
    if (!box) return undefined;
    if (block && distanceToHeight(ray, block.surface) < box.distance - HIDING_GAP) return undefined;
    const { from, way } = ray, along = box.distance + INSIDE_BOX;
    return { area: box.area, place: [from[0] + way[0] * along, from[1] + way[1] * along, from[2] + way[2] * along] };
  }

  // tapAt names the marker nearest where a finger tapped or the mouse clicked, if one's near enough,
  // until another's tapped, or nothing is. A finger that taps no marker names the area it tapped
  // instead, if there is one, until the next tap.
  private tapAt(at: Point, finger: boolean) {
    this.tapped = nearestMarker(this.markers, at, finger ? TAP_REACH : MARKER_REACH)?.id;
    this.areaTap = undefined;
    if (finger && !this.tapped) this.tapArea(at);
    this.moveMarkersSoon();
  }

  // Keeps where a finger tapped to name an area, and finds the surface it tapped. Seen from
  // straight above, only the column of blocks can be told apart, so that's found straight away.
  private tapArea(at: Point) {
    if (!this.isFromAbove()) {
      this.areaTap = { at, place: undefined };
      this.pickSoon();
      return;
    }
    const { x, z } = this.camera.columnAt(...at);
    this.areaTap = { at, place: [x + 0.5, GROUND, z + 0.5] };
  }

  // Picks the spots again soon, as they or the map have moved
  private pickSoon() {
    this.pickWanted = true;
    this.pickFrame ??= requestAnimationFrame(() => this.continuePicking());
  }

  // Finishes the pick on the graphics chip once it's ready, and starts another if one's wanted. It
  // carries on a frame at a time until there's neither, so it never waits for the graphics chip.
  private continuePicking() {
    this.pickFrame = undefined;
    if (this.renderer.isPicking()) {
      if (!this.renderer.pickIsReady()) {
        this.pickFrame = requestAnimationFrame(() => this.continuePicking());
        return;
      }
      this.recordPicked(this.renderer.finishPick());
    }
    if (!this.pickWanted) return;
    this.pickWanted = false;
    this.pick();
    if (this.renderer.isPicking()) this.pickFrame = requestAnimationFrame(() => this.continuePicking());
  }

  // Finds what's at each spot, by starting a pick on the graphics chip. Seen from straight above,
  // only the column under the readout's point is shown, so that's worked out straight away. Nothing
  // can be picked from the map's reliefs, so what was found before is forgotten.
  private pick() {
    const fromAbove = this.isFromAbove();
    const readout = this.readoutPoint();
    if (!readout) this.showPointed(undefined);
    else if (fromAbove) this.showPointed({ ...this.camera.columnAt(...readout), y: undefined });
    if (!this.shown || this.camera.isFlat()) {
      this.found = [];
      this.covered.clear();
      return;
    }
    const now = performance.now();
    this.picking = this.spotsToPick(fromAbove, now);
    this.lastPick = now;
    const { tiles } = this.shown;
    this.renderer.startPick(this.camera, tiles.inView(this.camera), tiles.caves, this.picking.map(({ at }) => at));
  }

  // Gives the spots to pick, which leave out the pointer when only its column is shown. Only the
  // markers on the screen are picked, as many as can be.
  private spotsToPick(fromAbove: boolean, now: number): Spot[] {
    const spots: Spot[] = [{ kind: 'middle', at: SCREEN_MIDDLE }];
    if (this.pointer && !fromAbove) spots.push({ kind: 'pointer', at: this.pointer });
    if (this.around && now < this.around.until) spots.push({ kind: 'around', at: this.around.at });
    if (this.areaTap && !this.areaTap.place) spots.push({ kind: 'area', at: this.areaTap.at });
    const onScreen = this.markers.filter(({ at: [right, down] }) =>
      Math.abs(right) <= this.camera.width / 2 && Math.abs(down) <= this.camera.height / 2);
    for (const { id, at } of onScreen.slice(0, MOST_PICKED - SPOTS_WITHOUT_MARKERS)) {
      spots.push({ kind: 'marker', at, marker: id });
    }
    return spots;
  }

  // isFromAbove is whether the map's seen from straight above, so only the columns of blocks can be
  // told apart
  private isFromAbove(): boolean {
    return this.state.view === 'top-down' || this.camera.isFlat();
  }

  // Gives the point whose coordinates are shown: the pointer, or the middle of the screen if
  // there's no pointer and the crosshair's always shown
  private readoutPoint(): Point | undefined {
    if (this.pointer) return this.pointer;
    return crosshairOn(this.state.settings.crosshair) === 'always' ? SCREEN_MIDDLE : undefined;
  }

  // Keeps what was found at each spot that was picked, and whether it shows the turn's covered.
  // Shows what's at the readout's point if it was one of them, unless only its column is shown.
  private recordPicked(blocks: (PickedBlock | undefined)[]) {
    this.found = this.picking.map(({ at }, i) => ({ at, block: blocks[i] }));
    this.changeState({ turnIsCovered: this.isTurnCovered() });
    this.recordCovered(blocks);
    this.recordAreaTap(blocks);
    const pointer = this.picking.findIndex(({ kind }) => kind === 'pointer');
    this.pointerBlock = pointer >= 0 ? blocks[pointer] : undefined;
    if (!this.readoutPoint() || this.isFromAbove()) return;
    const readout = this.picking.findIndex(({ kind }) => kind === (this.pointer ? 'pointer' : 'middle'));
    if (readout >= 0) this.showPointed(blocks[readout]);
  }

  // Finds whether the surface at the turn's point is no longer the one it's turning around, as
  // something's in front of it
  private isTurnCovered(): boolean {
    const { point, target } = this.turnHeight;
    const seen = heightNear(this.found, point);
    return seen !== undefined && target !== undefined && Math.abs(seen - target) > COVERED_GAP;
  }

  // Keeps which markers were covered by what was picked in front of them, and moves the markers to
  // show it
  private recordCovered(blocks: (PickedBlock | undefined)[]) {
    this.covered.clear();
    this.picking.forEach((spot, i) => {
      if (spot.kind === 'marker' && this.isCovered(spot.marker, blocks[i])) this.covered.add(spot.marker);
    });
    this.moveMarkersSoon();
  }

  // Finds whether a block that was picked at a marker is far enough in front of what it marks to
  // cover it
  private isCovered(marker: string, block: PickedBlock | undefined): boolean {
    const place = this.markerPlaces.get(marker);
    if (!block || !place) return false;
    const { camera } = this;
    const blockTowards = camera.towards(block.x + 0.5, block.y + 0.5, block.z + 0.5);
    return blockTowards - camera.towards(...place) > COVERING_GAP;
  }

  // Keeps where a finger last tapped to name an area: on the area's box seen there, or else on the
  // surface that was picked, forgetting the tap if there's neither. A surface that was picked for
  // an earlier tap is ignored.
  private recordAreaTap(blocks: (PickedBlock | undefined)[]) {
    const tap = this.areaTap;
    const spot = this.picking.findIndex(({ kind, at }) => kind === 'area' && at === tap?.at);
    if (!tap || spot < 0) return;
    const block = blocks[spot];
    const box = this.boxSeenAt(tap.at, block);
    const place: Position | undefined = box ? box.place : block && [block.x + 0.5, block.surface, block.z + 0.5];
    this.areaTap = place && { at: tap.at, place };
    this.moveMarkersSoon();
  }

  // Shows what's under the pointer, and names the area it's in
  private showPointed(pointed: Pointed | undefined) {
    const before = this.pointed;
    if (before?.x === pointed?.x && before?.y === pointed?.y && before?.z === pointed?.z) return;
    this.pointed = pointed;
    for (const listener of this.pointedListeners) listener();
    this.moveMarkersSoon();
  }

  private draw(now: number) {
    const sinceLast = now - this.lastDrawn, added = this.addedSinceDrawn;
    this.lastDrawn = now;
    this.addedSinceDrawn = false;
    this.frames.recordFrame(now);
    this.continueSwing(now);
    this.continueZoomStep(now);
    this.followPlayer(now);
    this.continueFade(now);
    if (this.shown) {
      this.drawnLight = this.lightToDraw(this.shown.map.lighting, now);
      this.renderer.setLight(this.drawnLight);
    }
    this.redrawAsDayGoesBy();
    this.renderer.timer.measure(now, () => this.drawShown());
    this.moveMarkers(now);
    this.pickSoon();
    // A frame after something was added to the graphics chip can be late from adding it, which
    // doesn't say how long drawing takes, so it isn't timed
    if (added) return;
    if (this.camera.isTipping()) this.findReliefZoom(now, sinceLast);
    else if (!this.camera.isFlat()) this.findResolution(now, sinceLast);
  }

  private drawShown() {
    if (!this.shown) this.renderer.clear();
    else if (this.camera.isFlat()) this.drawReliefs(this.shown.reliefs);
    else this.drawTiles(this.shown);
  }

  // Moves the relief zoom to suit the device, if it's set to `auto`, by how late frames of blocks
  // are while the camera's tipping over. The map's drawn on every frame until it's still, so the
  // time between frames is how long the device takes to draw one, not how often it was moved.
  private findReliefZoom(now: number, sinceLast: number) {
    const { settings } = this.state;
    if (settings.reliefZoom !== 'auto') return;
    if (now - this.lastMoved < STILL) this.redraw();
    if (!this.reliefZoomFinder.recordFrame(sinceLast, frameAim(settings.frameRate, this.screenFrame))) return;
    keepFoundReliefZoom(this.reliefZoomFinder.zoom);
    this.useReliefZoom(this.reliefZoomFinder.zoom);
    this.redraw();
  }

  // Changes the resolution to suit the device, if it's set to `auto`, by how late frames of blocks
  // are while the camera's nearer than where it starts tipping over. Further out, the relief zoom
  // is found instead, so the two don't both change for the same frames.
  private findResolution(now: number, sinceLast: number) {
    const { settings } = this.state;
    if (settings.resolution !== 'auto') return;
    if (now - this.lastMoved < STILL) this.redraw();
    if (!this.resolutionFinder.recordFrame(sinceLast, frameAim(settings.frameRate, this.screenFrame))) return;
    keepFoundResolution(this.resolutionFinder.resolution);
    this.useResolution(this.resolutionFinder.resolution);
    this.redraw();
  }

  // While the camera's tipping, the reliefs it switches to are loaded too
  private drawTiles({ tiles, reliefs }: Shown) {
    tiles.caves?.lookFrom(this.camera);
    this.renderer.draw(this.camera, tiles.inView(this.camera), tiles.caves);
    if (this.camera.isTipping()) reliefs.loadForSwitch(this.camera);
    if (this.state.stage !== 'ready') return;
    tiles.forgetFurthest(this.camera);
    tiles.loadInView(this.camera);
  }

  // Reliefs don't need what maps are drawn with, so they can load before it's there
  private drawReliefs(reliefs: Reliefs) {
    this.renderer.drawReliefs(this.camera, reliefs.inView(this.camera));
    reliefs.forgetFurthest(this.camera);
    reliefs.loadInView(this.camera);
  }

  private continueSwing(now: number) {
    if (!this.swing) return;
    const { from, to, around, start } = this.swing;
    const eased = easedFrom(start, now, SWING_TIME);
    const angle = { yaw: from.yaw + (to.yaw - from.yaw) * eased, pitch: from.pitch + (to.pitch - from.pitch) * eased };
    this.camera.turnTo(angle, ...SCREEN_MIDDLE, around);
    if (eased < 1) {
      this.redraw();
      return;
    }
    this.swing = undefined;
    this.markTurning();
    // Swinging round moves the camera too
    this.writeAddressSoon();
  }

  // Zooms the camera on towards where its step is going. It eases through even steps of scale, so
  // zooming in looks the same as zooming out.
  private continueZoomStep(now: number) {
    if (!this.zoomStep) return;
    const { from, to, around, start } = this.zoomStep;
    const eased = easedFrom(start, now, ZOOM_STEP_TIME);
    const zoom = from * (to / from) ** eased;
    this.camera.zoomBy(zoom / this.camera.zoom, ...SCREEN_MIDDLE, around);
    if (eased === 1) this.zoomStep = undefined;
    this.updateAfterMove();
  }

  // Keeps the player that's followed in the middle of the screen, drawing the map again on the next
  // frame while they glide. One without a place is waited for where they were last. The address
  // isn't kept up to date as they go, as it'd never keep still long enough, and has who's followed.
  private followPlayer(now: number) {
    const { following } = this.state;
    const place = following && this.glides.placeAt(following, now);
    if (!place) return;
    this.moveToPlace(place);
    if (this.glides.isGliding(now)) this.redraw();
  }

  // Fades the light from how it was last drawn to how it is, over `time` milliseconds
  private fadeLight(time: number) {
    if (this.drawnLight) this.fade = { from: this.drawnLight, start: performance.now(), time };
    this.redraw();
  }

  private continueFade(now: number) {
    if (this.fade && (reducedMotion() || now - this.fade.start >= this.fade.time)) this.fade = undefined;
  }

  // How a map with `lighting` is lit at a moment, which is part of the way there if it's fading
  private lightToDraw(lighting: Lighting, now: number): Light {
    const light = lightAt(lighting, this.ticksToDraw(now));
    if (!this.fade) return light;
    const done = Math.min(1, Math.max(0, (now - this.fade.start) / this.fade.time));
    return mixLight(this.fade.from, light, done * done * (3 - 2 * done));
  }

  // The tick of its day that the shown map's drawn at. Until the time on the server's known, it's
  // drawn at the pinned day.
  private ticksToDraw(now: number): number {
    const day = this.shown?.map.lighting.day;
    if (!day) return 0;
    if (this.state.time !== 'live') return pinnedTicks(day, this.state.time);
    return this.clocks.ticks(day.clock, now) ?? pinnedTicks(day, 'day');
  }

  // Draws the map again on the next frame while its light's fading, or in a while if it's following
  // the server's clock
  private redrawAsDayGoesBy() {
    if (this.fade) {
      this.redraw();
      return;
    }
    if (this.state.time !== 'live' || !this.shown?.map.lighting.day) return;
    this.dayTimer ??= setTimeout(() => {
      this.dayTimer = undefined;
      this.redraw();
    }, DAY_REDRAW_DELAY);
  }
}

// nearestMarker gives the marker nearest a point on the screen, if one's within `reach` of it
function nearestMarker(markers: Marker[], [right, down]: Point, reach: number): Marker | undefined {
  let nearest: Marker | undefined, nearestDistance = reach;
  for (const marker of markers) {
    const distance = Math.hypot(marker.at[0] - right, marker.at[1] - down);
    if (distance > nearestDistance) continue;
    nearest = marker;
    nearestDistance = distance;
  }
  return nearest;
}

// bannerPoint gives where a banner's marker is in the world
function bannerPoint({ x, y, z }: NamedBanner): Position {
  return [x + 0.5, y + BANNER_HEIGHT, z + 0.5];
}

// nearestTurnOf gives the yaw that looks the same way as `yaw`, a whole number of turns from it,
// that's nearest to `near`
function nearestTurnOf(yaw: number, near: number): number {
  const turn = Math.PI * 2;
  return yaw + Math.round((near - yaw) / turn) * turn;
}

// easedFrom gives how far a move that started at `start`, and takes `time`, is on its way by `now`,
// from 0 to 1, starting and ending slowly. For a visitor who'd rather have less motion, it's
// there at once.
function easedFrom(start: number, now: number, time: number): number {
  const done = reducedMotion() ? 1 : Math.min(1, Math.max(0, (now - start) / time));
  return done * done * (3 - 2 * done);
}

function reducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Gives how far along a ray it is to where it's at a height
function distanceToHeight({ from, way }: Ray, y: number): number {
  return (y - from[1]) / way[1];
}
