// Zip is the files in a zip file
export interface Zip {
  // read unpacks a file, and throws if there isn't one with that name
  read(name: string): Promise<Blob>;
}

// Where things are in a zip file, which are all in bytes
const END = { signature: 0x06054b50, size: 22, count: 10, start: 16 };
const ENTRY = { size: 46, method: 10, packedSize: 20, name: 28, extra: 30, comment: 32, start: 42 };
const FILE = { size: 30, name: 26, extra: 28 };

// openZip finds the files in a zip file, without unpacking any of them
export function openZip(data: ArrayBuffer): Zip {
  const view = new DataView(data);
  const files = new Map<string, { packed: Uint8Array<ArrayBuffer>; method: number }>();

  const end = findEnd(view);
  let at = view.getUint32(end + END.start, true);
  for (let left = view.getUint16(end + END.count, true); left > 0; left--) {
    const nameLength = view.getUint16(at + ENTRY.name, true);
    const name = new TextDecoder().decode(new Uint8Array(data, at + ENTRY.size, nameLength));

    const file = view.getUint32(at + ENTRY.start, true);
    const start = file + FILE.size + view.getUint16(file + FILE.name, true)
      + view.getUint16(file + FILE.extra, true);
    files.set(name, {
      packed: new Uint8Array(data, start, view.getUint32(at + ENTRY.packedSize, true)),
      method: view.getUint16(at + ENTRY.method, true),
    });

    at += ENTRY.size + nameLength + view.getUint16(at + ENTRY.extra, true)
      + view.getUint16(at + ENTRY.comment, true);
  }

  return {
    async read(name) {
      const file = files.get(name);
      if (!file) throw new Error(`there's no ${name} in the zip file`);
      const packed = new Blob([file.packed]);
      if (file.method === 0) return packed;
      return new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    },
  };
}

// readImage reads an image without changing its colours to suit its colour profile, as the game
// ignores those
export async function readImage(zip: Zip, name: string): Promise<ImageBitmap> {
  return createImageBitmap(await zip.read(name), { colorSpaceConversion: 'none' });
}

// The end's the only part with a fixed size, other than a comment after it
function findEnd(view: DataView): number {
  for (let at = view.byteLength - END.size; at >= 0; at--) {
    if (view.getUint32(at, true) === END.signature) return at;
  }
  throw new Error("it isn't a zip file");
}
