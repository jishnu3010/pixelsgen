// Synthetic, structurally valid image headers for upload-validation tests.
// These are deliberately tiny: only the magic bytes and dimension fields matter
// for pure-TypeScript header parsing.

import zlib from "node:zlib";

function crc32(buf: Buffer): number {
  return zlib.crc32(buf) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** Minimal PNG with a valid signature, IHDR (width/height) and IDAT/IEND chunks. */
export function makePng(width: number, height: number, extraBytes = 0): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(Buffer.alloc(64, 0));
  const parts: Buffer[] = [sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat)];
  if (extraBytes > 0) parts.push(pngChunk("tEXt", Buffer.alloc(extraBytes, 0x41)));
  parts.push(pngChunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}

/** Minimal JPEG with SOI, APP0/JFIF, SOF0 (dimensions) and EOI. */
export function makeJpeg(width: number, height: number): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const app0 = Buffer.from([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00,
    0x01, 0x02, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  ]);
  const sof0Data = Buffer.alloc(15);
  sof0Data[0] = 8; // precision
  sof0Data.writeUInt16BE(height, 1);
  sof0Data.writeUInt16BE(width, 3);
  sof0Data[5] = 3; // components
  sof0Data[6] = 1; sof0Data[7] = 0x11; sof0Data[8] = 0;
  sof0Data[9] = 2; sof0Data[10] = 0x11; sof0Data[11] = 1;
  sof0Data[12] = 3; sof0Data[13] = 0x11; sof0Data[14] = 2;
  const sof0Len = Buffer.alloc(2);
  sof0Len.writeUInt16BE(sof0Data.length + 2, 0); // includes the 2 length bytes
  const sof0 = Buffer.concat([Buffer.from([0xff, 0xc0]), sof0Len, sof0Data]);
  const eoi = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([soi, app0, sof0, eoi]);
}

/** Minimal WebP (VP8 lossy, VP8X extended or VP8L lossless) with dimensions. */
export function makeWebp(width: number, height: number, variant: "vp8" | "vp8x" | "vp8l" = "vp8"): Buffer {
  let payload: Buffer;
  let fourcc: string;
  if (variant === "vp8x") {
    fourcc = "VP8X";
    payload = Buffer.alloc(10);
    payload[0] = 0x00; // flags
    payload.writeUIntLE((width - 1) & 0xffffff, 4, 3);
    payload.writeUIntLE((height - 1) & 0xffffff, 7, 3);
  } else if (variant === "vp8l") {
    fourcc = "VP8L";
    payload = Buffer.alloc(5);
    payload[0] = 0x2f;
    const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
    payload.writeUInt32LE(bits >>> 0, 1);
  } else {
    fourcc = "VP8 ";
    payload = Buffer.alloc(10);
    payload[0] = 0x10; // keyframe, no show frame
    payload[3] = 0x9d;
    payload[4] = 0x01;
    payload[5] = 0x2a; // VP8 start code
    payload.writeUInt16LE(width & 0x3fff, 6);
    payload.writeUInt16LE(height & 0x3fff, 8);
  }
  const chunk = Buffer.concat([Buffer.from(fourcc, "ascii"), uint32LE(payload.length), payload]);
  return Buffer.concat([
    Buffer.from("RIFF", "ascii"),
    uint32LE(4 + chunk.length),
    Buffer.from("WEBP", "ascii"),
    chunk,
  ]);
}

function uint32LE(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}
