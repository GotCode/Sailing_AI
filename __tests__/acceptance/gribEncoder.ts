/**
 * Minimal GRIB1 / GRIB2 *encoder* for tests: builds files with known values so the decoder in
 * packages/shared/src/grib.ts can be checked field by field, including packings that the small NOAA
 * fixtures don't use (GRIB2 complex packing 5.2 / 5.3, GRIB1).
 */

export interface TestGrid {
  ni: number;
  nj: number;
  la1: number;
  lo1: number;
  di: number;
  dj: number;
  /** GRIB scanning mode flags (0x40 = rows run northward) */
  scan: number;
}

const bits = (n: number) => (n <= 0 ? 0 : Math.floor(Math.log2(n)) + 1);

class Bytes {
  out: number[] = [];
  u(n: number, value: number) {
    for (let k = n - 1; k >= 0; k--) this.out.push(Math.floor(value / Math.pow(256, k)) % 256);
    return this;
  }
  /** sign-and-magnitude */
  s(n: number, value: number) {
    const mag = Math.abs(Math.round(value));
    const sign = value < 0 ? Math.pow(2, n * 8 - 1) : 0;
    return this.u(n, mag + sign);
  }
  f32(value: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, value, false);
    this.out.push(...b);
    return this;
  }
  raw(a: number[] | Uint8Array) {
    this.out.push(...Array.from(a));
    return this;
  }
  get length() {
    return this.out.length;
  }
}

class BitWriter {
  bytes: number[] = [];
  private cur = 0;
  private n = 0;
  write(value: number, width: number) {
    for (let k = width - 1; k >= 0; k--) {
      this.cur = (this.cur << 1) | (Math.floor(value / Math.pow(2, k)) & 1);
      this.n++;
      if (this.n === 8) {
        this.bytes.push(this.cur);
        this.cur = 0;
        this.n = 0;
      }
    }
  }
  align() {
    if (this.n > 0) this.write(0, 8 - this.n);
  }
}

function section(num: number, body: Bytes): number[] {
  return new Bytes().u(4, body.length + 5).u(1, num).raw(body.out).out;
}

export interface Grib2FieldSpec {
  discipline: number;
  category: number;
  number: number;
  surface: number; // 103 = height above ground, 1 = surface
  height: number;
  reference: Date;
  forecastHours: number;
  grid: TestGrid;
  values: number[]; // NaN = missing
  decimalScale?: number;
  /** 0 simple, 2 complex, 3 complex + spatial differencing */
  packing?: 0 | 2 | 3;
  order?: 1 | 2;
  /** complex packing: encode missing values in the data (mvm 1) rather than with a bitmap */
  missingInData?: boolean;
}

function gribSec3(grid: TestGrid): number[] {
  const toMicro = (x: number) => Math.round(x * 1e6);
  const lo = (x: number) => toMicro(((x % 360) + 360) % 360);
  const la2 = grid.la1 + ((grid.scan & 0x40 ? 1 : -1) * (grid.nj - 1) * grid.dj);
  const lo2 = grid.lo1 + (grid.ni - 1) * grid.di;
  const b = new Bytes()
    .u(1, 0)
    .u(4, grid.ni * grid.nj)
    .u(1, 0)
    .u(1, 0)
    .u(2, 0)
    .u(1, 6)
    .u(1, 0)
    .u(4, 0)
    .u(1, 0)
    .u(4, 0)
    .u(1, 0)
    .u(4, 0)
    .u(4, grid.ni)
    .u(4, grid.nj)
    .u(4, 0)
    .u(4, 0xffffffff)
    .s(4, toMicro(grid.la1))
    .u(4, lo(grid.lo1))
    .u(1, 0x30)
    .s(4, toMicro(la2))
    .u(4, lo(lo2))
    .u(4, toMicro(grid.di))
    .u(4, toMicro(grid.dj))
    .u(1, grid.scan);
  return section(3, b);
}

function encodeComplex(spec: Grib2FieldSpec, ints: (number | null)[]): { sec5: number[]; data: number[] } {
  const template = spec.packing as 2 | 3;
  const order = template === 3 ? spec.order ?? 1 : 0;
  const mvm = spec.missingInData ? 1 : 0;
  let reference = 0;
  let stored: (number | null)[];
  let ival1 = 0;
  let ival2 = 0;
  let minsd = 0;
  if (template === 3) {
    const x = ints as number[]; // no missing values with spatial differencing (bitmap used)
    const d = x.map((v, i) => (i < order ? 0 : order === 1 ? v - x[i - 1] : v - 2 * x[i - 1] + x[i - 2]));
    minsd = Math.min(...d.slice(order));
    stored = d.map((v, i) => (i < order ? 0 : v - minsd));
    ival1 = x[0];
    ival2 = x[1] ?? 0;
  } else {
    const present = ints.filter((v): v is number => v !== null);
    reference = Math.min(...present);
    stored = ints.map((v) => (v === null ? null : v - reference));
  }

  // Groups of 8 values
  const groups: { ref: number; width: number; values: (number | null)[] }[] = [];
  for (let k = 0; k < stored.length; k += 8) {
    const vals = stored.slice(k, k + 8);
    const present = vals.filter((v): v is number => v !== null);
    if (present.length === 0) {
      groups.push({ ref: -1, width: 0, values: vals }); // all missing: ref set below
      continue;
    }
    const ref = Math.min(...present);
    const range = Math.max(...present) - ref;
    const hasMissing = present.length < vals.length;
    groups.push({ ref, width: hasMissing ? bits(range + 1) : bits(range), values: vals });
  }
  const maxRef = Math.max(0, ...groups.map((g) => g.ref));
  const nbits = groups.some((g) => g.ref === -1) ? bits(maxRef + 1) : bits(maxRef);
  for (const g of groups) if (g.ref === -1) g.ref = Math.pow(2, nbits) - 1;
  const widthBits = bits(Math.max(...groups.map((g) => g.width)));
  const lengthBits = bits(Math.max(...groups.map((g) => g.values.length)));

  const w = new BitWriter();
  for (const g of groups) w.write(g.ref, nbits);
  w.align();
  for (const g of groups) w.write(g.width, widthBits);
  w.align();
  for (const g of groups) w.write(g.values.length, lengthBits);
  w.align();
  for (const g of groups) {
    if (g.width === 0) continue;
    for (const v of g.values) w.write(v === null ? Math.pow(2, g.width) - 1 : v - g.ref, g.width);
  }
  w.align();

  const extra = new Bytes();
  if (order > 0) {
    extra.s(2, ival1);
    if (order === 2) extra.s(2, ival2);
    extra.s(2, minsd);
  }

  const b = new Bytes()
    .u(4, ints.length)
    .u(2, template)
    .f32(reference)
    .s(2, 0)
    .s(2, spec.decimalScale ?? 1)
    .u(1, nbits)
    .u(1, 0)
    .u(1, 1)
    .u(1, mvm)
    .u(4, 0xffffffff)
    .u(4, 0xffffffff)
    .u(4, groups.length)
    .u(1, 0)
    .u(1, widthBits)
    .u(4, 0)
    .u(1, 1)
    .u(4, groups[groups.length - 1].values.length)
    .u(1, lengthBits);
  if (template === 3) b.u(1, order).u(1, order > 0 ? 2 : 0);
  return { sec5: section(5, b), data: [...extra.out, ...w.bytes] };
}

export function encodeGrib2(fields: Grib2FieldSpec[]): Uint8Array {
  const messages: number[] = [];
  for (const spec of fields) {
    const D = spec.decimalScale ?? 1;
    const r = spec.reference;
    const sec1 = section(
      1,
      new Bytes()
        .u(2, 7)
        .u(2, 0)
        .u(1, 2)
        .u(1, 1)
        .u(1, 1)
        .u(2, r.getUTCFullYear())
        .u(1, r.getUTCMonth() + 1)
        .u(1, r.getUTCDate())
        .u(1, r.getUTCHours())
        .u(1, r.getUTCMinutes())
        .u(1, 0)
        .u(1, 0)
        .u(1, 1)
    );
    const sec4 = section(
      4,
      new Bytes()
        .u(2, 0)
        .u(2, 0)
        .u(1, spec.category)
        .u(1, spec.number)
        .u(1, 2)
        .u(1, 0)
        .u(1, 96)
        .u(2, 0)
        .u(1, 0)
        .u(1, 1)
        .s(4, spec.forecastHours)
        .u(1, spec.surface)
        .s(1, 0)
        .s(4, spec.height)
        .u(1, 255)
        .u(1, 0)
        .u(4, 0)
    );

    const missing = spec.values.map((v) => !Number.isFinite(v));
    const useBitmap = missing.some(Boolean) && !(spec.packing === 2 && spec.missingInData);
    const scaled = spec.values.map((v) => (Number.isFinite(v) ? Math.round(v * Math.pow(10, D)) : null));
    let sec5: number[];
    let data: number[];
    if ((spec.packing ?? 0) === 0) {
      const present = scaled.filter((v): v is number => v !== null);
      const ref = Math.min(...present);
      const nb = bits(Math.max(...present) - ref);
      const w = new BitWriter();
      for (const v of scaled) if (v !== null) w.write(v - ref, nb);
      w.align();
      sec5 = section(5, new Bytes().u(4, present.length).u(2, 0).f32(ref).s(2, 0).s(2, D).u(1, nb).u(1, 0));
      data = w.bytes;
    } else {
      const ints = useBitmap ? scaled.filter((v) => v !== null) : scaled;
      ({ sec5, data } = encodeComplex(spec, ints));
    }
    let sec6: number[];
    if (useBitmap) {
      const w = new BitWriter();
      for (const m of missing) w.write(m ? 0 : 1, 1);
      w.align();
      sec6 = section(6, new Bytes().u(1, 0).raw(w.bytes));
    } else {
      sec6 = section(6, new Bytes().u(1, 255));
    }
    const sec7 = section(7, new Bytes().raw(data));
    const body = [...sec1, ...gribSec3(spec.grid), ...sec4, ...sec5, ...sec6, ...sec7, 0x37, 0x37, 0x37, 0x37];
    const total = body.length + 16;
    messages.push(...new Bytes().raw([0x47, 0x52, 0x49, 0x42, 0, 0, spec.discipline, 2]).u(8, total).out, ...body);
  }
  return new Uint8Array(messages);
}

/** IBM System/360 float, for the GRIB1 reference value. */
function ibm(value: number): number[] {
  if (value === 0) return [0, 0, 0, 0];
  const sign = value < 0 ? 0x80 : 0;
  let v = Math.abs(value);
  let exp = 64;
  while (v >= 1) {
    v /= 16;
    exp++;
  }
  while (v < 1 / 16) {
    v *= 16;
    exp--;
  }
  const mant = Math.round(v * 16777216);
  return [sign | exp, (mant >> 16) & 255, (mant >> 8) & 255, mant & 255];
}

export interface Grib1FieldSpec {
  parameter: number; // table 2: 33 = u, 34 = v, 180 = gust, 100 = wave height
  levelType: number;
  level: number;
  reference: Date;
  forecastHours: number;
  grid: TestGrid;
  values: number[]; // NaN = missing (bitmap)
  decimalScale?: number;
}

export function encodeGrib1(fields: Grib1FieldSpec[]): Uint8Array {
  const out: number[] = [];
  for (const spec of fields) {
    const D = spec.decimalScale ?? 1;
    const r = spec.reference;
    const missing = spec.values.map((v) => !Number.isFinite(v));
    const hasBitmap = missing.some(Boolean);
    const year = r.getUTCFullYear();
    const pds = new Bytes()
      .u(3, 28)
      .u(1, 2)
      .u(1, 7)
      .u(1, 96)
      .u(1, 255)
      .u(1, 0x80 | (hasBitmap ? 0x40 : 0))
      .u(1, spec.parameter)
      .u(1, spec.levelType)
      .u(2, spec.level)
      .u(1, year % 100 === 0 ? 100 : year % 100)
      .u(1, r.getUTCMonth() + 1)
      .u(1, r.getUTCDate())
      .u(1, r.getUTCHours())
      .u(1, r.getUTCMinutes())
      .u(1, 1)
      .u(1, spec.forecastHours)
      .u(1, 0)
      .u(1, 0)
      .u(2, 0)
      .u(1, 0)
      .u(1, Math.floor((year - 1) / 100) + 1)
      .u(1, 0)
      .s(2, D);
    const g = spec.grid;
    const milli = (x: number) => Math.round(x * 1000);
    const la2 = g.la1 + ((g.scan & 0x40 ? 1 : -1) * (g.nj - 1) * g.dj);
    const gds = new Bytes()
      .u(3, 32)
      .u(1, 0)
      .u(1, 255)
      .u(1, 0)
      .u(2, g.ni)
      .u(2, g.nj)
      .s(3, milli(g.la1))
      .s(3, milli(g.lo1))
      .u(1, 0x80)
      .s(3, milli(la2))
      .s(3, milli(g.lo1 + (g.ni - 1) * g.di))
      .u(2, milli(g.di))
      .u(2, milli(g.dj))
      .u(1, g.scan)
      .u(4, 0);
    let bms: number[] = [];
    if (hasBitmap) {
      const w = new BitWriter();
      for (const m of missing) w.write(m ? 0 : 1, 1);
      w.align();
      bms = new Bytes().u(3, 6 + w.bytes.length).u(1, 0).u(2, 0).raw(w.bytes).out;
    }
    const scaled = spec.values.filter((v) => Number.isFinite(v)).map((v) => Math.round(v * Math.pow(10, D)));
    const ref = Math.min(...scaled);
    const nb = Math.max(1, bits(Math.max(...scaled) - ref));
    const w = new BitWriter();
    for (const v of scaled) w.write(v - ref, nb);
    const totalBits = scaled.length * nb;
    w.align();
    const unused = (8 - (totalBits % 8)) % 8;
    const bds = new Bytes()
      .u(3, 11 + w.bytes.length)
      .u(1, unused)
      .s(2, 0)
      .raw(ibm(ref))
      .u(1, nb)
      .raw(w.bytes);
    const body = [...pds.out, ...gds.out, ...bms, ...bds.out, 0x37, 0x37, 0x37, 0x37];
    const total = body.length + 8;
    out.push(0x47, 0x52, 0x49, 0x42, (total >> 16) & 255, (total >> 8) & 255, total & 255, 1, ...body);
  }
  return new Uint8Array(out);
}

/** u and v (m/s) for a wind of `speedKts` blowing FROM `fromDeg`. */
export function uvFor(speedKts: number, fromDeg: number): { u: number; v: number } {
  const ms = speedKts / 1.943844;
  const rad = (fromDeg * Math.PI) / 180;
  return { u: -ms * Math.sin(rad), v: -ms * Math.cos(rad) };
}

/** A GRIB2 wind file over a box: one u/v pair per time step, uniform wind per step. */
export function uniformWindGrib(
  steps: { hours: number; speedKts: number; fromDeg: number }[],
  reference: Date,
  grid: TestGrid,
  extra: Partial<Grib2FieldSpec> = {}
): Uint8Array {
  const fields: Grib2FieldSpec[] = [];
  const n = grid.ni * grid.nj;
  for (const s of steps) {
    const { u, v } = uvFor(s.speedKts, s.fromDeg);
    const common = { discipline: 0, category: 2, surface: 103, height: 10, reference, forecastHours: s.hours, grid, decimalScale: 2, ...extra };
    fields.push({ ...common, number: 2, values: new Array(n).fill(u) });
    fields.push({ ...common, number: 3, values: new Array(n).fill(v) });
  }
  return encodeGrib2(fields);
}
