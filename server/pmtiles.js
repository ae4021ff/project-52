// Read the 127-byte PMTiles v3 header: zoom range, bounds, centre. Enough to list and frame a map.
import { open } from 'node:fs/promises';

export async function info(file) {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat();
    const buf = Buffer.alloc(127); await fh.read(buf, 0, 127, 0);
    if (buf.toString('latin1', 0, 7) !== 'PMTiles' || buf[7] !== 3) throw new Error('not a PMTiles v3 file');
    const i32 = o => buf.readInt32LE(o) / 1e7;
    return {
      size, minzoom: buf[100], maxzoom: buf[101],
      bounds: [i32(102), i32(106), i32(110), i32(114)],
      center: [i32(119), i32(123)], centerZoom: buf[118],
      tiles: Number(buf.readBigUInt64LE(72)),
    };
  } finally { await fh.close(); }
}
