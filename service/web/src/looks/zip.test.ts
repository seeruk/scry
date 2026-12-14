import { crc32, deflateRawSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { openZip } from './zip';

// zipOf makes a zip file with one file that's compressed, and one that isn't
function zipOf(compressed: [name: string, text: string], stored: [name: string, text: string]): ArrayBuffer {
  const files: Buffer[] = [], entries: Buffer[] = [];
  let start = 0;
  for (const [[name, text], method] of [[compressed, 8], [stored, 0]] as const) {
    const data = Buffer.from(text), packed = method ? deflateRawSync(data) : data;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const file = Buffer.concat([header, Buffer.from(name), packed]);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    header.copy(entry, 10, 8, 28);
    entry.writeUInt32LE(start, 42);
    entries.push(Buffer.concat([entry, Buffer.from(name)]));
    files.push(file);
    start += file.length;
  }

  const list = Buffer.concat(entries), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(2, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(start, 16);
  return new Uint8Array(Buffer.concat([...files, list, end])).buffer;
}

test('files are read by name, whether or not they were compressed', async () => {
  const zip = openZip(zipOf(['blocks.json', '{}'.repeat(500)], ['textures/0.png', 'an image']));
  expect(await (await zip.read('blocks.json')).text()).toBe('{}'.repeat(500));
  expect(await (await zip.read('textures/0.png')).text()).toBe('an image');
  await expect(zip.read('missing')).rejects.toThrow('missing');
});

test("something that isn't a zip file is refused", () => {
  expect(() => openZip(new TextEncoder().encode('a page that says there was an error').buffer)).toThrow('zip');
});
