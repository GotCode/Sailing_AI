/**
 * GRIB decoder (editions 1 and 2) for offline weather: wind (u/v at 10 m), gusts and
 * significant wave height on regular latitude/longitude grids.
 *
 * Supported, which covers Saildocs, NOAA NOMADS (GFS, GFS-Wave), ECMWF open data and most
 * "GRIB by e-mail" services:
 *  - GRIB1: grid 0 (lat/lon), simple packing, optional bitmap.
 *  - GRIB2: grid template 3.0 (lat/lon), product templates 4.0/4.1/4.8/4.11, data templates
 *    5.0 (simple packing), 5.2 (complex packing) and 5.3 (complex packing with spatial
 *    differencing), optional bitmap (indicator 0, 254 or 255).
 * Fields we can't decode (other grids, JPEG2000/PNG packing) are skipped and reported in
 * `skipped`, so one unusual message doesn't stop the rest of the file.
 */

export type GribParameter = 'u10' | 'v10' | 'gust' | 'waveHeight' | 'other';

export interface GribGrid {
  ni: number; // points along a parallel
  nj: number; // points along a meridian
  la1: number; // first grid point latitude (degrees)
  lo1: number; // first grid point longitude (degrees)
  di: number; // i increment (degrees, > 0)
  dj: number; // j increment (degrees, > 0)
  /** true: i runs westward (scanning bit 0x80) */
  iNegative: boolean;
  /** true: j runs northward (scanning bit 0x40) */
  jPositive: boolean;
}

export interface GribField {
  edition: 1 | 2;
  parameter: GribParameter;
  /** Raw identification, for display and debugging: GRIB1 "p33", GRIB2 "d0.c2.n2" */
  code: string;
  referenceTime: Date;
  validTime: Date;
  grid: GribGrid;
  /** Row-major (j * ni + i) in the file's scanning order; NaN where the bitmap has no value */
  values: Float64Array;
}

export interface GribDecodeResult {
  fields: GribField[];
  skipped: string[];
}

export class GribError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GribError';
  }
}

// ---------------------------------------------------------------- byte helpers

function u8(b: Uint8Array, o: number): number {
  if (o >= b.length) throw new GribError('Unexpected end of GRIB data');
  return b[o];
}
function u16(b: Uint8Array, o: number): number {
  return u8(b, o) * 256 + u8(b, o + 1);
}
function u24(b: Uint8Array, o: number): number {
  return u8(b, o) * 65536 + u16(b, o + 1);
}
function u32(b: Uint8Array, o: number): number {
  return u8(b, o) * 16777216 + u24(b, o + 1);
}
/** GRIB signed integers are sign-and-magnitude: top bit = sign. */
function signedN(b: Uint8Array, o: number, bytes: number): number {
  let v = 0;
  for (let k = 0; k < bytes; k++) v = v * 256 + u8(b, o + k);
  const signBit = Math.pow(2, bytes * 8 - 1);
  return v >= signBit ? -(v - signBit) : v;
}
function ieee32(b: Uint8Array, o: number): number {
  const view = new DataView(b.buffer, b.byteOffset + o, 4);
  return view.getFloat32(0, false);
}
/** IBM System/360 single precision float (GRIB1 reference value). */
function ibm32(b: Uint8Array, o: number): number {
  const sign = u8(b, o) & 0x80 ? -1 : 1;
  const exponent = u8(b, o) & 0x7f;
  const mantissa = u24(b, o + 1);
  if (mantissa === 0) return 0;
  return sign * (mantissa / 16777216) * Math.pow(16, exponent - 64);
}
function isAllOnes(value: number, bits: number): boolean {
  return value === Math.pow(2, bits) - 1;
}

/** Reads unsigned integers of any width (up to 32 bits) from a bit stream (MSB first). */
class BitReader {
  private bitPos: number;
  constructor(private readonly b: Uint8Array, byteOffset: number) {
    this.bitPos = byteOffset * 8;
  }
  read(nbits: number): number {
    if (nbits === 0) return 0;
    let v = 0;
    for (let k = 0; k < nbits; k++) {
      const byte = this.b[this.bitPos >> 3];
      if (byte === undefined) throw new GribError('Packed GRIB data is shorter than expected');
      const bit = (byte >> (7 - (this.bitPos & 7))) & 1;
      v = v * 2 + bit;
      this.bitPos++;
    }
    return v;
  }
  alignToByte(): void {
    const r = this.bitPos & 7;
    if (r) this.bitPos += 8 - r;
  }
}

function addTime(base: Date, amount: number, unit: number): Date | null {
  // GRIB time unit codes (GRIB1 table 4 / GRIB2 table 4.4)
  const hours: Record<number, number> = { 0: 1 / 60, 1: 1, 2: 24, 10: 3, 11: 6, 12: 12, 13: 1 / 3600 };
  const h = hours[unit];
  if (h === undefined) return null;
  return new Date(base.getTime() + amount * h * 3600000);
}

// ---------------------------------------------------------------- GRIB1

function grib1Parameter(table2: number, levelType: number, level: number): GribParameter {
  const at10m = levelType === 105 && level === 10;
  if (table2 === 33 && (at10m || levelType === 1)) return 'u10';
  if (table2 === 34 && (at10m || levelType === 1)) return 'v10';
  if (table2 === 180) return 'gust'; // NCEP local table
  if (table2 === 100) return 'waveHeight'; // significant height of combined wind waves and swell
  return 'other';
}

function decodeGrib1(b: Uint8Array, start: number, total: number): { field?: GribField; skip?: string } {
  let o = start + 8;
  // --- PDS (section 1)
  const pdsLen = u24(b, o);
  const flags = u8(b, o + 7);
  const hasGds = (flags & 0x80) !== 0;
  const hasBms = (flags & 0x40) !== 0;
  const table2 = u8(b, o + 8);
  const levelType = u8(b, o + 9);
  const level = u16(b, o + 10);
  const yy = u8(b, o + 12);
  const month = u8(b, o + 13);
  const day = u8(b, o + 14);
  const hour = u8(b, o + 15);
  const minute = u8(b, o + 16);
  const unit = u8(b, o + 17);
  const p1 = u8(b, o + 18);
  const p2 = u8(b, o + 19);
  const timeRange = u8(b, o + 20);
  const century = u8(b, o + 24);
  const decimalScale = signedN(b, o + 26, 2);
  const year = (century - 1) * 100 + yy;
  const referenceTime = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const code = `p${table2}`;
  const offset = timeRange === 10 ? p1 * 256 + p2 : timeRange === 0 || timeRange === 1 ? p1 : p2;
  const validTime = addTime(referenceTime, offset, unit);
  o += pdsLen;

  if (!hasGds) return { skip: `${code}: no grid description` };
  // --- GDS (section 2)
  const gdsLen = u24(b, o);
  const gridType = u8(b, o + 5);
  if (gridType !== 0) {
    return { skip: `${code}: grid type ${gridType} is not a regular lat/lon grid` };
  }
  const ni = u16(b, o + 6);
  const nj = u16(b, o + 8);
  const la1 = signedN(b, o + 10, 3) / 1000;
  const lo1 = signedN(b, o + 13, 3) / 1000;
  const la2 = signedN(b, o + 17, 3) / 1000;
  const lo2 = signedN(b, o + 20, 3) / 1000;
  const rawDi = u16(b, o + 23);
  const rawDj = u16(b, o + 25);
  const scan = u8(b, o + 27);
  o += gdsLen;

  const grid = buildGrid(ni, nj, la1, lo1, la2, lo2, isAllOnes(rawDi, 16) ? NaN : rawDi / 1000, isAllOnes(rawDj, 16) ? NaN : rawDj / 1000, scan);
  if (typeof grid === 'string') return { skip: `${code}: ${grid}` };

  // --- BMS (section 3)
  let bitmap: Uint8Array | null = null;
  if (hasBms) {
    const bmsLen = u24(b, o);
    const tableRef = u16(b, o + 4);
    if (tableRef !== 0) return { skip: `${code}: predefined bitmaps are not supported` };
    bitmap = b.subarray(o + 6, o + bmsLen);
    o += bmsLen;
  }

  // --- BDS (section 4)
  const bdsFlags = u8(b, o + 3);
  // Flag bit 1 (0x80) = spherical harmonics, bit 2 (0x40) = second-order packing
  if (bdsFlags & 0xc0) return { skip: `${code}: only simple grid-point packing is supported` };
  const binaryScale = signedN(b, o + 4, 2);
  const reference = ibm32(b, o + 6);
  const nbits = u8(b, o + 10);
  const dataStart = o + 11;
  if (o + 11 > start + total) throw new GribError('GRIB1 message is truncated');

  const npts = ni * nj;
  const values = new Float64Array(npts);
  const reader = new BitReader(b, dataStart);
  const scaleE = Math.pow(2, binaryScale);
  const scaleD = Math.pow(10, -decimalScale);
  for (let k = 0; k < npts; k++) {
    if (bitmap && !((bitmap[k >> 3] >> (7 - (k & 7))) & 1)) {
      values[k] = NaN;
      continue;
    }
    const x = reader.read(nbits);
    values[k] = (reference + x * scaleE) * scaleD;
  }

  if (!validTime) return { skip: `${code}: unsupported forecast time unit ${unit}` };
  return {
    field: {
      edition: 1,
      parameter: grib1Parameter(table2, levelType, level),
      code,
      referenceTime,
      validTime,
      grid,
      values,
    },
  };
}

// ---------------------------------------------------------------- GRIB2

function grib2Parameter(discipline: number, category: number, number: number, surface: number, height: number): GribParameter {
  if (discipline === 0 && category === 2) {
    const at10m = surface === 103 && Math.abs(height - 10) < 0.01;
    if (number === 2 && (at10m || surface === 1)) return 'u10';
    if (number === 3 && (at10m || surface === 1)) return 'v10';
    if (number === 22) return 'gust';
  }
  if (discipline === 10 && category === 0 && number === 3) return 'waveHeight';
  return 'other';
}

function buildGrid(
  ni: number,
  nj: number,
  la1: number,
  lo1: number,
  la2: number,
  lo2: number,
  di: number,
  dj: number,
  scan: number
): GribGrid | string {
  if (ni < 1 || nj < 1) return 'empty grid';
  if (scan & 0x20) return 'column-major (j-consecutive) scanning is not supported';
  const iNegative = (scan & 0x80) !== 0;
  const jPositive = (scan & 0x40) !== 0;
  if (!Number.isFinite(di) || di <= 0) {
    let span = iNegative ? lo1 - lo2 : lo2 - lo1;
    span = ((span % 360) + 360) % 360;
    di = ni > 1 ? span / (ni - 1) : 1;
  }
  if (!Number.isFinite(dj) || dj <= 0) {
    dj = nj > 1 ? Math.abs(la2 - la1) / (nj - 1) : 1;
  }
  return { ni, nj, la1, lo1, di, dj, iNegative, jPositive };
}

interface Grib2State {
  discipline: number;
  referenceTime: Date;
  grid?: GribGrid | string;
  npts?: number;
  product?: { category: number; number: number; surface: number; height: number; validTime: Date | null; code: string };
  packing?: { template: number; b: Uint8Array; o: number; len: number; nValues: number };
  bitmap?: Uint8Array | null;
  prevBitmap?: Uint8Array | null;
}

function unpackSimple(b: Uint8Array, s5: number, dataStart: number, count: number): Float64Array {
  const reference = ieee32(b, s5 + 11);
  const binaryScale = signedN(b, s5 + 15, 2);
  const decimalScale = signedN(b, s5 + 17, 2);
  const nbits = u8(b, s5 + 19);
  const out = new Float64Array(count);
  const reader = new BitReader(b, dataStart);
  const e = Math.pow(2, binaryScale);
  const d = Math.pow(10, -decimalScale);
  for (let k = 0; k < count; k++) out[k] = (reference + reader.read(nbits) * e) * d;
  return out;
}

/**
 * Complex packing (5.2) and complex packing with spatial differencing (5.3), following the
 * WMO GRIB2 manual (and NCEP g2clib's comunpack). Missing values decode to NaN.
 */
function unpackComplex(b: Uint8Array, s5: number, template: number, dataStart: number, count: number): Float64Array {
  const reference = ieee32(b, s5 + 11);
  const binaryScale = signedN(b, s5 + 15, 2);
  const decimalScale = signedN(b, s5 + 17, 2);
  const nbits = u8(b, s5 + 19);
  const missingMgmt = u8(b, s5 + 22);
  const ngroups = u32(b, s5 + 31);
  const widthRef = u8(b, s5 + 35);
  const widthBits = u8(b, s5 + 36);
  const lengthRef = u32(b, s5 + 37);
  const lengthInc = u8(b, s5 + 41);
  const lastLength = u32(b, s5 + 42);
  const lengthBits = u8(b, s5 + 46);
  const order = template === 3 ? u8(b, s5 + 47) : 0;
  const extraBytes = template === 3 ? u8(b, s5 + 48) : 0;

  let o = dataStart;
  let ival1 = 0;
  let ival2 = 0;
  let minsd = 0;
  if (order > 0) {
    ival1 = signedN(b, o, extraBytes);
    o += extraBytes;
    if (order === 2) {
      ival2 = signedN(b, o, extraBytes);
      o += extraBytes;
    }
    minsd = signedN(b, o, extraBytes);
    o += extraBytes;
  }

  const reader = new BitReader(b, o);
  const refs: number[] = new Array(ngroups);
  for (let g = 0; g < ngroups; g++) refs[g] = reader.read(nbits);
  reader.alignToByte();
  const widths: number[] = new Array(ngroups);
  for (let g = 0; g < ngroups; g++) widths[g] = reader.read(widthBits) + widthRef;
  reader.alignToByte();
  const lengths: number[] = new Array(ngroups);
  for (let g = 0; g < ngroups; g++) lengths[g] = reader.read(lengthBits) * lengthInc + lengthRef;
  reader.alignToByte();
  if (ngroups > 0) lengths[ngroups - 1] = lastLength;

  // Integer values (null = missing)
  const ints: (number | null)[] = [];
  for (let g = 0; g < ngroups; g++) {
    const w = widths[g];
    const ref = refs[g];
    for (let k = 0; k < lengths[g]; k++) {
      if (w === 0) {
        // Constant group; with missing-value management a reference of all ones means missing
        if (missingMgmt === 1 && isAllOnes(ref, nbits)) ints.push(null);
        else if (missingMgmt === 2 && (isAllOnes(ref, nbits) || ref === Math.pow(2, nbits) - 2)) ints.push(null);
        else ints.push(ref);
      } else {
        const x = reader.read(w);
        if (missingMgmt === 1 && isAllOnes(x, w)) ints.push(null);
        else if (missingMgmt === 2 && (isAllOnes(x, w) || x === Math.pow(2, w) - 2)) ints.push(null);
        else ints.push(ref + x);
      }
    }
  }
  if (ints.length < count) throw new GribError(`Complex packing decoded ${ints.length} of ${count} values`);

  // Undo spatial differencing over the non-missing values
  if (order > 0) {
    const idx: number[] = [];
    for (let k = 0; k < count; k++) if (ints[k] !== null) idx.push(k);
    if (idx.length > 0) ints[idx[0]] = ival1;
    if (order === 1) {
      let acc = ival1;
      for (let n = 1; n < idx.length; n++) {
        acc += (ints[idx[n]] as number) + minsd;
        ints[idx[n]] = acc;
      }
    } else if (order === 2) {
      if (idx.length > 1) ints[idx[1]] = ival2;
      for (let n = 2; n < idx.length; n++) {
        ints[idx[n]] =
          (ints[idx[n]] as number) + minsd + 2 * (ints[idx[n - 1]] as number) - (ints[idx[n - 2]] as number);
      }
    }
  }

  const out = new Float64Array(count);
  const e = Math.pow(2, binaryScale);
  const d = Math.pow(10, -decimalScale);
  for (let k = 0; k < count; k++) {
    const v = ints[k];
    out[k] = v === null ? NaN : (reference + v * e) * d;
  }
  return out;
}

function decodeGrib2(b: Uint8Array, start: number, total: number, discipline: number, result: GribDecodeResult): void {
  let o = start + 16;
  const end = start + total;
  const state: Grib2State = { discipline, referenceTime: new Date(0) };

  while (o < end - 4) {
    if (b[o] === 0x37 && b[o + 1] === 0x37 && b[o + 2] === 0x37 && b[o + 3] === 0x37) break; // "7777"
    const len = u32(b, o);
    const num = u8(b, o + 4);
    if (len < 5 || o + len > end) throw new GribError('GRIB2 section length is invalid');

    switch (num) {
      case 1: {
        const year = u16(b, o + 12);
        state.referenceTime = new Date(Date.UTC(year, u8(b, o + 14) - 1, u8(b, o + 15), u8(b, o + 16), u8(b, o + 17), u8(b, o + 18)));
        break;
      }
      case 3: {
        const npts = u32(b, o + 6);
        const template = u16(b, o + 12);
        state.npts = npts;
        if (template !== 0) {
          state.grid = `grid template 3.${template} is not a regular lat/lon grid`;
          break;
        }
        const ni = u32(b, o + 30);
        const nj = u32(b, o + 34);
        const basic = u32(b, o + 38);
        const subdiv = u32(b, o + 42);
        const unit = basic === 0 || isAllOnes(basic, 32) || isAllOnes(subdiv, 32) ? 1e-6 : basic / subdiv;
        const la1 = signedN(b, o + 46, 4) * unit;
        const lo1 = u32(b, o + 50) * unit;
        const la2 = signedN(b, o + 55, 4) * unit;
        const lo2 = u32(b, o + 59) * unit;
        const rawDi = u32(b, o + 63);
        const rawDj = u32(b, o + 67);
        const scan = u8(b, o + 71);
        state.grid = buildGrid(
          ni,
          nj,
          la1,
          lo1 > 180 ? lo1 - 360 : lo1,
          la2,
          lo2 > 180 ? lo2 - 360 : lo2,
          isAllOnes(rawDi, 32) ? NaN : rawDi * unit,
          isAllOnes(rawDj, 32) ? NaN : rawDj * unit,
          scan
        );
        break;
      }
      case 4: {
        const template = u16(b, o + 7);
        const category = u8(b, o + 9);
        const number = u8(b, o + 10);
        const code = `d${state.discipline}.c${category}.n${number}`;
        if (![0, 1, 8, 11].includes(template)) {
          state.product = { category, number, surface: -1, height: 0, validTime: null, code: `${code} (template 4.${template})` };
          break;
        }
        const unit = u8(b, o + 17);
        const forecast = signedN(b, o + 18, 4);
        const surface = u8(b, o + 22);
        const scale = signedN(b, o + 23, 1);
        const scaled = signedN(b, o + 24, 4);
        const height = scaled * Math.pow(10, -scale);
        state.product = { category, number, surface, height, validTime: addTime(state.referenceTime, forecast, unit), code };
        break;
      }
      case 5: {
        state.packing = { template: u16(b, o + 9), b, o, len, nValues: u32(b, o + 5) };
        break;
      }
      case 6: {
        const indicator = u8(b, o + 5);
        if (indicator === 0) {
          state.bitmap = b.subarray(o + 6, o + len);
          state.prevBitmap = state.bitmap;
        } else if (indicator === 254) {
          state.bitmap = state.prevBitmap ?? null;
        } else if (indicator === 255) {
          state.bitmap = null;
        } else {
          state.bitmap = undefined; // predefined bitmap: unsupported
        }
        break;
      }
      case 7: {
        const product = state.product;
        const code = product?.code ?? 'unknown field';
        const grid = state.grid;
        const packing = state.packing;
        if (!product || !packing || grid === undefined || state.npts === undefined) {
          result.skipped.push(`${code}: incomplete GRIB2 message`);
        } else if (typeof grid === 'string') {
          result.skipped.push(`${code}: ${grid}`);
        } else if (state.bitmap === undefined) {
          result.skipped.push(`${code}: predefined bitmaps are not supported`);
        } else if (![0, 2, 3].includes(packing.template)) {
          result.skipped.push(`${code}: data template 5.${packing.template} is not supported`);
        } else if (!product.validTime) {
          result.skipped.push(`${code}: unsupported forecast time unit`);
        } else {
          const packed =
            packing.template === 0
              ? unpackSimple(b, packing.o, o + 5, packing.nValues)
              : unpackComplex(b, packing.o, packing.template, o + 5, packing.nValues);
          const values = new Float64Array(state.npts);
          if (state.bitmap) {
            let p = 0;
            for (let k = 0; k < state.npts; k++) {
              const set = (state.bitmap[k >> 3] >> (7 - (k & 7))) & 1;
              values[k] = set ? packed[p++] : NaN;
            }
          } else {
            values.set(packed.subarray(0, state.npts));
          }
          result.fields.push({
            edition: 2,
            parameter: grib2Parameter(state.discipline, product.category, product.number, product.surface, product.height),
            code,
            referenceTime: state.referenceTime,
            validTime: product.validTime,
            grid,
            values,
          });
        }
        break;
      }
      default:
        break; // section 2 (local use) and anything unknown
    }
    o += len;
  }
}

// ---------------------------------------------------------------- public API

/** True when the bytes start with a GRIB message ("GRIB" magic within the first 512 bytes). */
export function looksLikeGrib(bytes: Uint8Array): boolean {
  return findMagic(bytes, 0, Math.min(bytes.length, 512)) >= 0;
}

function findMagic(b: Uint8Array, from: number, to: number = b.length): number {
  for (let k = from; k + 3 < to; k++) {
    if (b[k] === 0x47 && b[k + 1] === 0x52 && b[k + 2] === 0x49 && b[k + 3] === 0x42) return k;
  }
  return -1;
}

/**
 * Decode every message in a GRIB file (GRIB1 and GRIB2 may be mixed, as when files are
 * concatenated). Throws GribError when no GRIB message is found at all.
 */
export function decodeGrib(input: ArrayBuffer | Uint8Array): GribDecodeResult {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const result: GribDecodeResult = { fields: [], skipped: [] };
  let o = findMagic(b, 0);
  if (o < 0) throw new GribError('Not a GRIB file (no "GRIB" header found)');

  while (o >= 0 && o + 8 <= b.length) {
    const edition = u8(b, o + 7);
    let total: number;
    if (edition === 1) {
      total = u24(b, o + 4);
      if (o + total > b.length) throw new GribError('GRIB1 message is truncated');
      try {
        const r = decodeGrib1(b, o, total);
        if (r.field) result.fields.push(r.field);
        if (r.skip) result.skipped.push(r.skip);
      } catch (e) {
        result.skipped.push(`GRIB1 message at byte ${o}: ${(e as Error).message}`);
      }
    } else if (edition === 2) {
      // 64-bit length; files under 4 GB have a zero high word
      total = u32(b, o + 8) * 4294967296 + u32(b, o + 12);
      if (o + total > b.length) throw new GribError('GRIB2 message is truncated');
      try {
        decodeGrib2(b, o, total, u8(b, o + 6), result);
      } catch (e) {
        result.skipped.push(`GRIB2 message at byte ${o}: ${(e as Error).message}`);
      }
    } else {
      throw new GribError(`Unsupported GRIB edition ${edition}`);
    }
    o = findMagic(b, o + total);
  }
  return result;
}

/** Longitude of grid column i and latitude of grid row j. */
export function gridLongitude(grid: GribGrid, i: number): number {
  return grid.lo1 + (grid.iNegative ? -1 : 1) * i * grid.di;
}
export function gridLatitude(grid: GribGrid, j: number): number {
  return grid.la1 + (grid.jPositive ? 1 : -1) * j * grid.dj;
}

/**
 * Value at a position, bilinear between the four surrounding grid points (missing points are
 * left out and the rest re-weighted). undefined outside the grid or when all four are missing.
 */
export function sampleField(field: GribField, latitude: number, longitude: number): number | undefined {
  const g = field.grid;
  // Fractional column, with longitude wrap-around
  let dLon = (longitude - g.lo1) * (g.iNegative ? -1 : 1);
  dLon = ((dLon % 360) + 360) % 360;
  let fi = dLon / g.di;
  const fullCircle = Math.abs(g.ni * g.di - 360) < g.di / 2;
  if (fi > g.ni - 1) {
    if (!fullCircle) {
      // Within half a cell of the last column (rounding) counts as on the grid
      if (fi - (g.ni - 1) > 1e-6) return undefined;
      fi = g.ni - 1;
    }
  }
  const fj = (latitude - g.la1) * (g.jPositive ? 1 : -1) / g.dj;
  if (fj < -1e-6 || fj > g.nj - 1 + 1e-6) return undefined;

  const i0 = Math.floor(fi);
  const j0 = Math.max(0, Math.min(g.nj - 1, Math.floor(fj)));
  const i1 = fullCircle ? (i0 + 1) % g.ni : Math.min(g.ni - 1, i0 + 1);
  const j1 = Math.min(g.nj - 1, j0 + 1);
  const wi = fi - i0;
  const wj = Math.max(0, Math.min(1, fj - j0));

  const corners: [number, number][] = [
    [field.values[j0 * g.ni + i0], (1 - wi) * (1 - wj)],
    [field.values[j0 * g.ni + i1], wi * (1 - wj)],
    [field.values[j1 * g.ni + i0], (1 - wi) * wj],
    [field.values[j1 * g.ni + i1], wi * wj],
  ];
  let sum = 0;
  let weight = 0;
  for (const [v, w] of corners) {
    if (Number.isFinite(v) && w > 0) {
      sum += v * w;
      weight += w;
    }
  }
  if (weight === 0) {
    // Exactly on a grid point whose neighbours carry the weight: fall back to the nearest point
    const v = field.values[Math.round(fj) * g.ni + (Math.round(fi) % g.ni)];
    return Number.isFinite(v) ? v : undefined;
  }
  return sum / weight;
}

/** Bounding box of a grid (south, north, west, east), longitudes in -180..180. */
export function gridBounds(grid: GribGrid): { south: number; north: number; west: number; east: number } {
  const laEnd = gridLatitude(grid, grid.nj - 1);
  const loEnd = gridLongitude(grid, grid.ni - 1);
  const west = grid.iNegative ? loEnd : grid.lo1;
  const east = grid.iNegative ? grid.lo1 : loEnd;
  const norm = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  return {
    south: Math.min(grid.la1, laEnd),
    north: Math.max(grid.la1, laEnd),
    west: norm(west),
    east: norm(east),
  };
}
