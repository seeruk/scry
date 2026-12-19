import { expect, test } from 'vitest';
import { MAX_LEVEL } from '../relief/relief';
import { Camera, GROUND, MAX_ZOOM, MIN_ZOOM, nextCorner } from './camera';

function cameraAt(x: number, z: number, yaw: number, pitch: number): Camera {
  const camera = new Camera();
  Object.assign(camera, { width: 1200, height: 800, zoom: 4, yaw, pitch });
  camera.moveTo(x, z);
  return camera;
}

const topDown = (x = 0, z = 0) => cameraAt(x, z, 0, Math.PI / 2);
const isometric = (x = 0, z = 0) => cameraAt(x, z, Math.PI / 4, Math.PI / 6);

// onScreen gives where a tile's corner is on the screen, in CSS pixels from the middle of it. The
// rest is how far to go from that corner, at sea level, to be somewhere else in the tile.
function onScreen(camera: Camera, tile: { x: number; z: number }, east = 0, up = 0, south = 0) {
  const m = camera.matrix([]), offset = camera.offset(tile);
  const x = offset[0] + east, z = offset[2] + south;
  return {
    right: (m[0]! * x + m[4]! * up + m[8]! * z) * camera.width / 2,
    down: -(m[1]! * x + m[5]! * up + m[9]! * z) * camera.height / 2,
  };
}

// hasBlockOnScreen looks for a tile's blocks on the screen, checking every 8th each way. Most tiles
// are far from the screen, so it checks first whether a tile is past one of the screen's edges.
function hasBlockOnScreen(camera: Camera, tile: { x: number; z: number }, bottom: number, top: number) {
  if (isPastAnEdge(camera, tile, bottom, top)) return false;
  for (let east = 0; east <= 128; east += 8) {
    for (let south = 0; south <= 128; south += 8) {
      for (let y = bottom; y <= top; y += 8) {
        const { right, down } = onScreen(camera, tile, east, y - 63, south);
        if (Math.abs(right) < camera.width / 2 && Math.abs(down) < camera.height / 2) return true;
      }
    }
  }
  return false;
}

// isPastAnEdge returns whether every corner of a tile, from bottom to top, is past the same edge of
// the screen. The camera has no perspective, so none of the tile's blocks are on the screen then.
function isPastAnEdge(camera: Camera, tile: { x: number; z: number }, bottom: number, top: number) {
  const corners = [0, 128].flatMap((east) => [0, 128].flatMap((south) =>
    [bottom, top].map((y) => onScreen(camera, tile, east, y - 63, south))));
  const [halfWidth, halfHeight] = [camera.width / 2, camera.height / 2];
  return corners.every(({ right }) => right >= halfWidth) || corners.every(({ right }) => right <= -halfWidth)
    || corners.every(({ down }) => down >= halfHeight) || corners.every(({ down }) => down <= -halfHeight);
}

test('a chunk can be seen if any of it is on the screen, or a model in it could be', () => {
  // From above, 300 blocks wide and 200 high
  const camera = topDown();
  expect(camera.canSeeChunk({ x: 0, z: 0 }, 0, 0, 60, 70)).toBe(true);
  expect(camera.canSeeChunk({ x: -2, z: 0 }, 6, 0, 60, 70)).toBe(true);
  expect(camera.canSeeChunk({ x: -2, z: 0 }, 5, 0, 60, 70)).toBe(false);
  expect(camera.canSeeChunk({ x: 1, z: 0 }, 7, 0, 60, 70)).toBe(false);
  // Its right edge is half a block short of the chunk, where a model could stick out
  expect(topDown(-6.5).canSeeChunk({ x: 1, z: 0 }, 1, 0, 60, 70)).toBe(true);
  expect(topDown(-7.5).canSeeChunk({ x: 1, z: 0 }, 1, 0, 60, 70)).toBe(false);
});

test('from above, east is right and south is down', () => {
  const { right, down } = onScreen(topDown(), { x: 1, z: 1 });
  expect(right).toBeCloseTo(128 * 4);
  expect(down).toBeCloseTo(128 * 4);
});

test('panning moves the map by as many pixels, from any angle', () => {
  for (const camera of [topDown(), isometric(), cameraAt(0, 0, 2.5, 1)]) {
    const before = onScreen(camera, { x: 1, z: 0 });
    camera.pan(30, -50);
    const after = onScreen(camera, { x: 1, z: 0 });
    expect(after.right - before.right).toBeCloseTo(30, 2);
    expect(after.down - before.down).toBeCloseTo(-50, 2);
  }
});

test("zooming keeps what's under the pointer there", () => {
  const camera = isometric();
  const pointer = onScreen(camera, { x: 1, z: 0 });
  camera.zoomBy(1.7, pointer.right, pointer.down);
  expect(camera.zoom).toBeCloseTo(6.8);
  expect(onScreen(camera, { x: 1, z: 0 }).right).toBeCloseTo(pointer.right, 2);
  expect(onScreen(camera, { x: 1, z: 0 }).down).toBeCloseTo(pointer.down, 2);
});

test("zooming out while tipping over keeps what's under the pointer there, at its height", () => {
  const camera = isometric();
  camera.zoom = camera.reliefZoom * 2;
  const peak = onScreen(camera, { x: 1, z: 0 }, 0, 60);
  camera.zoomBy(0.8, peak.right, peak.down, 63 + 60);
  expect(camera.isTipping()).toBe(true);
  expect(onScreen(camera, { x: 1, z: 0 }, 0, 60).right).toBeCloseTo(peak.right, 2);
  expect(onScreen(camera, { x: 1, z: 0 }, 0, 60).down).toBeCloseTo(peak.down, 2);
});

test("turning keeps what's at a height in the middle of the screen there", () => {
  const camera = isometric();
  // Too close to be tipping over
  camera.zoom = 12;
  const peak = { right: 0, down: 0 };
  // The point 60 blocks above sea level that's in the middle of the screen
  const along = 60 / Math.tan(Math.PI / 6), sin = Math.sin(Math.PI / 4), cos = Math.cos(Math.PI / 4);
  const east = along * sin, south = along * cos;
  expect(onScreen(camera, { x: 0, z: 0 }, east, 60, south).right).toBeCloseTo(peak.right, 2);
  expect(onScreen(camera, { x: 0, z: 0 }, east, 60, south).down).toBeCloseTo(peak.down, 2);
  camera.turnTo({ yaw: Math.PI * 3 / 4, pitch: Math.PI / 4 }, 0, 0, 63 + 60);
  expect(camera.yaw).toBeCloseTo(Math.PI * 3 / 4);
  expect(onScreen(camera, { x: 0, z: 0 }, east, 60, south).right).toBeCloseTo(peak.right, 2);
  expect(onScreen(camera, { x: 0, z: 0 }, east, 60, south).down).toBeCloseTo(peak.down, 2);
});

test("turning around a point keeps what's at a height there", () => {
  const camera = isometric();
  camera.zoom = 12;
  const peak = onScreen(camera, { x: 1, z: 0 }, 0, 60);
  camera.turnTo({ yaw: Math.PI * 3 / 4, pitch: Math.PI / 6 }, peak.right, peak.down, 63 + 60);
  expect(onScreen(camera, { x: 1, z: 0 }, 0, 60).right).toBeCloseTo(peak.right, 2);
  expect(onScreen(camera, { x: 1, z: 0 }, 0, 60).down).toBeCloseTo(peak.down, 2);
});

test('zooming past the limits leaves the map where it is', () => {
  const camera = topDown(10, 20);
  camera.zoomBy(1000, 0, 0);
  expect(camera.zoom).toBe(MAX_ZOOM);
  camera.zoomBy(2, 300, 300);
  expect([camera.x, camera.z]).toEqual([10, 20]);
  camera.zoomBy(1e-9, 0, 0);
  expect(camera.zoom).toBe(MIN_ZOOM);
});

test('every tile on the screen is listed, with the closest first', () => {
  // 300 blocks by 200, around the middle of a tile
  expect(topDown(64, 64).tilesInView(0, 1)).toHaveLength(9);
  expect(topDown(64, 64).tilesInView(0, 1)[0]).toEqual({ x: 0, z: 0 });

  for (const camera of [isometric(-500, 900), cameraAt(70, -70, 1, 0.9)]) {
    const listed = new Set(camera.tilesInView(30, 200).map(({ x, z }) => `${x},${z}`));
    for (let x = -20; x <= 20; x++) {
      for (let z = -20; z <= 20; z++) {
        if (hasBlockOnScreen(camera, { x, z }, 30, 200)) expect(listed).toContain(`${x},${z}`);
      }
    }
    expect(listed.size).toBeLessThan(40);
  }
});

test("tiles past the screen's edges by the margin are listed too", () => {
  // 450 blocks by 300 with half again past each edge, around the middle of a tile
  const listed = topDown(64, 64).tilesInView(0, 1, 0.5).map(({ x, z }) => `${x},${z}`);
  expect(listed).toHaveLength(15);
  expect(listed).toEqual(expect.arrayContaining(topDown(64, 64).tilesInView(0, 1).map(({ x, z }) => `${x},${z}`)));
});

test('every tile the screen would show as the camera turns can be seen turned', () => {
  const camera = isometric(-500, 900);
  const turned = isometric(-500, 900);
  for (let yaw = 0; yaw < 2 * Math.PI; yaw += Math.PI / 16) {
    turned.yaw = yaw;
    for (const pos of turned.tilesInView(30, 200, 0.2)) {
      expect(camera.canSeeTurned(pos, 30, 200, 0.2)).toBe(true);
    }
  }
  expect(camera.canSeeTurned({ x: -4, z: 7 }, 30, 200)).toBe(true);
  expect(camera.canSeeTurned({ x: -4, z: 20 }, 30, 200)).toBe(false);
});

test("the depths of what's drawn are spread over most of the depths there are", () => {
  for (const camera of [topDown(), isometric(), cameraAt(0, 0, 2.5, 1)]) {
    const tiles = camera.tilesInView(60, 75).map(pos => ({ pos, bottom: 60, top: 75 }));
    const m = camera.matrix(tiles);
    const depths = tiles.flatMap(({ pos, bottom, top }) => {
      const [x, , z] = camera.offset(pos);
      return [0, 128].flatMap(east => [bottom, top].flatMap(y => [0, 128].map(south =>
        m[2]! * (x + east) + m[6]! * (y - 63) + m[10]! * (z + south) + m[14]!)));
    });
    expect(Math.min(...depths)).toBeGreaterThan(-1);
    expect(Math.max(...depths)).toBeLessThan(1);
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(1.5);
  }
});

test('positions near the edge of the world are still exact', () => {
  const camera = topDown(29_999_900, 0);
  expect(camera.offset({ x: 234_374, z: 0 })[0]).toBe(234_374 * 128 - 29_999_900);
  expect(onScreen(camera, { x: 234_374, z: 0 }).right).toBeCloseTo((234_374 * 128 - 29_999_900) * 4, 2);
});

test("zoomed out, the camera tips over until it's looking straight down", () => {
  const raised = (camera: Camera) => onScreen(camera, { x: 0, z: 0 }, 0, 20).down - onScreen(camera, { x: 0, z: 0 }).down;
  const camera = isometric();
  camera.zoom = 6;
  expect(raised(camera)).toBeCloseTo(-20 * 6 * Math.cos(Math.PI / 6));
  expect(camera.tipped()).toBe(0);
  camera.zoom = camera.reliefZoom;
  expect(camera.isFlat()).toBe(true);
  expect(raised(camera)).toBeCloseTo(0);
  expect(camera.tipped()).toBe(1);
  // It tips over sooner if blocks are drawn less far out
  camera.reliefZoom = 4;
  camera.zoom = 6;
  expect(Math.abs(raised(camera))).toBeLessThan(20 * 6 * Math.cos(Math.PI / 6) - 1);
});

test('only faces that point towards the camera face it', () => {
  const steps = {
    up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0],
  } as const;
  const facing = (camera: Camera) =>
    Object.entries(steps).filter(([, step]) => camera.canSeeFacing(step)).map(([side]) => side);
  // Looking north from the south
  expect(facing(cameraAt(0, 0, 0, Math.PI / 6))).toEqual(['up', 'south']);
  expect(facing(isometric())).toEqual(['up', 'south', 'east']);
  expect(facing(topDown())).toEqual(['up']);
});

test('the next corner is the nearest one in its direction, even just past one', () => {
  const corner = Math.PI / 4, quarter = Math.PI / 2;
  expect(nextCorner(corner, 1)).toBeCloseTo(corner + quarter);
  expect(nextCorner(corner, -1)).toBeCloseTo(corner - quarter);
  // Turned a little past a corner, back is that corner, and on is the one after it
  expect(nextCorner(corner + 0.2, -1)).toBeCloseTo(corner);
  expect(nextCorner(corner + 0.2, 1)).toBeCloseTo(corner + quarter);
  expect(nextCorner(corner - 0.2, 1)).toBeCloseTo(corner);
});

test('reliefs are drawn at the level with pixels about a CSS pixel wide, or wider', () => {
  const levelAt = (zoom: number) => Object.assign(topDown(), { zoom }).reliefLevel();
  expect([2, 1, 0.9, 0.5, 0.3, 2 ** -MAX_LEVEL].map(levelAt)).toEqual([0, 0, 1, 1, 2, MAX_LEVEL]);
});

test('every relief on the screen is listed, with the closest first', () => {
  // From -1,100 to 1,300 blocks east, and -700 to 900 south, in reliefs 256 blocks wide
  const camera = Object.assign(topDown(100, 100), { zoom: 0.5 });
  const listed = camera.reliefsInView(1);
  expect(listed[0]).toEqual({ level: 1, x: 0, z: 0 });
  expect(listed).toContainEqual({ level: 1, x: -5, z: -3 });
  expect(listed).toContainEqual({ level: 1, x: 5, z: 3 });
  expect(listed).not.toContainEqual({ level: 1, x: 6, z: 0 });
  expect(listed).toHaveLength(11 * 7);
});

test('the pixel matrix puts what is at a pixel in the middle, and a block away off it', () => {
  const camera = isometric(-300, 200), tile = { x: -3, z: 1 };
  const { right, down } = onScreen(camera, tile, 37.5, 5, 20.5);
  const m = camera.pixelMatrix([], right, down), [x, , z] = camera.offset(tile);
  const at = (east: number) => [
    m[0]! * (x + east) + m[4]! * 5 + m[8]! * (z + 20.5) + m[12]!,
    m[1]! * (x + east) + m[5]! * 5 + m[9]! * (z + 20.5) + m[13]!,
  ];
  expect(at(37.5)[0]).toBeCloseTo(0, 3);
  expect(at(37.5)[1]).toBeCloseTo(0, 3);
  expect(Math.abs(at(38.5)[0]!)).toBeGreaterThan(1);
});

test('only chunks that could be at a pixel can be seen there', () => {
  const camera = isometric();
  // A block 3 chunks east and 2 south in the tile at 0, 0, at sea level
  const { right, down } = onScreen(camera, { x: 0, z: 0 }, 3 * 16 + 8, 0, 2 * 16 + 8);
  expect(camera.canSeeChunk({ x: 0, z: 0 }, 3, 2, 60, 64, [right, down])).toBe(true);
  expect(camera.canSeeChunk({ x: 0, z: 0 }, 6, 2, 60, 64, [right, down])).toBe(false);
  expect(camera.canSeeChunk({ x: 0, z: 0 }, 6, 2, 60, 64)).toBe(true);
});

test('the column at a point is the block it is over, rounding down past 0', () => {
  const camera = topDown(10.5, -20.5);
  expect(camera.columnAt(0, 0)).toEqual({ x: 10, z: -21 });
  // 4 pixels is a block
  expect(camera.columnAt(4, 0)).toEqual({ x: 11, z: -21 });
  expect(camera.columnAt(0, -4)).toEqual({ x: 10, z: -22 });
});

test('a point in the world is where the matrix draws it on the screen', () => {
  const camera = isometric(-300, 200), tile = { x: -3, z: 1 };
  const [x, , z] = camera.offset(tile);
  const drawn = onScreen(camera, tile, 37.5, 5, 20.5);
  const [right, down] = camera.screenPointOf(camera.x + x + 37.5, GROUND + 5, camera.z + z + 20.5);
  // The matrix is only as exact as 32-bit floats
  expect(right).toBeCloseTo(drawn.right, 3);
  expect(down).toBeCloseTo(drawn.down, 3);
});

test('centring on a point puts it in the middle of the screen, at any height', () => {
  for (const camera of [isometric(), topDown()]) {
    camera.centreOn(120.5, 90, -40.5);
    const [right, down] = camera.screenPointOf(120.5, 90, -40.5);
    expect(right).toBeCloseTo(0, 6);
    expect(down).toBeCloseTo(0, 6);
  }
});

test('the ray at a point on the screen goes through what is drawn there, away from the visitor', () => {
  for (const camera of [isometric(-300, 200), topDown()]) {
    const [right, down] = camera.screenPointOf(-280.5, 90, 215.5);
    const { from, way } = camera.rayAt(right, down);
    const along = (90 - from[1]) / way[1];
    expect(from[0] + way[0] * along).toBeCloseTo(-280.5, 6);
    expect(from[2] + way[2] * along).toBeCloseTo(215.5, 6);
    expect(camera.towards(from[0] + way[0], from[1] + way[1], from[2] + way[2]))
      .toBeLessThan(camera.towards(...from));
  }
});

test("what's nearer the visitor is further towards them", () => {
  const camera = isometric();
  expect(camera.towards(0, GROUND + 1, 0)).toBeGreaterThan(camera.towards(0, GROUND, 0));
  // Looking north-west, so south-east is towards the visitor
  expect(camera.towards(5, GROUND, 5)).toBeGreaterThan(camera.towards(0, GROUND, 0));
});
