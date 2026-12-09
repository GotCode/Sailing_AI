/**
 * NOAA NOMADS GRIB filter for the GFS (v3.1 #3, #9).
 *
 * The page https://nomads.ncep.noaa.gov/gribfilter.php?ds=gfs_0p25 lets you pick a forecast
 * run, the variables, levels and a sub-region, and download a small GRIB2 for just that. The
 * same filter is a plain URL (filter_gfs_0p25.pl), so the app can build it for the passage:
 *
 *  - forecast hours: from now to one day (configurable) past the end of the passage;
 *  - variables and levels that matter for sailing (wind 10 m, gusts, pressure, rain, CAPE);
 *  - the route area plus a margin;
 *  - the finest resolution (0.25°, 0.5° or 1°) that keeps the file within a size budget, so it
 *    still fits on the device for offline use.
 *
 * The server uses an identical copy (backend/src/shared/noaaGribFilter.ts; a test keeps them equal).
 */
/** Area of a GRIB request in degrees (west/east -180..180) */
export interface GribArea {
  south: number;
  north: number;
  west: number;
  east: number;
}

export const NOAA_GRIBFILTER_PAGE = 'https://nomads.ncep.noaa.gov/gribfilter.php?ds=gfs_0p25';
export const NOMADS_CGI = 'https://nomads.ncep.noaa.gov/cgi-bin';
/** GFS forecasts run to 384 h (16 days) */
export const GFS_MAX_FORECAST_HOURS = 384;

export type GfsResolution = '0p25' | '0p50' | '1p00';
export const RESOLUTION_DEG: Record<GfsResolution, number> = { '0p25': 0.25, '0p50': 0.5, '1p00': 1 };
export const RESOLUTION_LABELS: Record<GfsResolution, string> = { '0p25': '0.25°', '0p50': '0.5°', '1p00': '1°' };

export type GribVariableId = 'wind' | 'gust' | 'pressure' | 'rain' | 'cape' | 'waves';

export interface GribVariable {
  id: GribVariableId;
  label: string;
  /** Why a sailor wants it */
  help: string;
  /** NOMADS variable names (var_XXX=on) */
  vars: string[];
  /** NOMADS level names (lev_xxx=on) */
  levels: string[];
  /** GRIB messages per forecast step */
  messages: number;
  defaultOn: boolean;
  /** Waves come from the separate GFS-Wave model (filter_gfswave.pl, 0.25° only) */
  waveModel?: boolean;
}

export const GRIB_VARIABLES: GribVariable[] = [
  { id: 'wind', label: 'Wind at 10 m', help: 'Wind speed and direction (U/V) — always needed for routing', vars: ['UGRD', 'VGRD'], levels: ['10_m_above_ground'], messages: 2, defaultOn: true },
  { id: 'gust', label: 'Gusts', help: 'Surface wind gusts — squalls and reefing', vars: ['GUST'], levels: ['surface'], messages: 1, defaultOn: true },
  { id: 'pressure', label: 'Pressure (MSL)', help: 'Mean sea level pressure — fronts and lows', vars: ['PRMSL'], levels: ['mean_sea_level'], messages: 1, defaultOn: true },
  { id: 'waves', label: 'Wave height', help: 'Significant wave height (GFS-Wave)', vars: ['HTSGW'], levels: ['surface'], messages: 1, defaultOn: true, waveModel: true },
  { id: 'rain', label: 'Rain rate', help: 'Precipitation rate — squalls and visibility', vars: ['PRATE'], levels: ['surface'], messages: 1, defaultOn: false },
  { id: 'cape', label: 'CAPE', help: 'Convective energy — thunderstorm risk', vars: ['CAPE'], levels: ['surface'], messages: 1, defaultOn: false },
];

export const DEFAULT_GRIB_VARIABLES: GribVariableId[] = GRIB_VARIABLES.filter((v) => v.defaultOn).map((v) => v.id);

/** Forecast steps: every 3 h to 120 h, then every 6 h (what the GFS 0.25° run publishes) */
export function gfsForecastSteps(hours: number): number[] {
  const h = Math.min(GFS_MAX_FORECAST_HOURS, Math.max(0, Math.round(hours)));
  const steps: number[] = [];
  for (let s = 0; s <= Math.min(h, 120); s += 3) steps.push(s);
  for (let s = 126; s <= h; s += 6) steps.push(s);
  if (steps[steps.length - 1] < h) {
    const next = h <= 120 ? Math.ceil(h / 3) * 3 : 120 + Math.ceil((h - 120) / 6) * 6;
    steps.push(Math.min(GFS_MAX_FORECAST_HOURS, next));
  }
  return steps;
}

/**
 * How many forecast hours to download: from now until the end of the passage plus
 * `extraDays` (default one day past the number of passage days, v3.1 #9).
 */
export function gribHoursForPassage(opts: { now: Date; departure?: Date | null; passageHours: number; extraDays?: number }): number {
  const extra = Math.max(0, opts.extraDays ?? 1);
  const days = Math.max(1, Math.ceil(opts.passageHours / 24));
  const lead = opts.departure ? Math.max(0, (opts.departure.getTime() - opts.now.getTime()) / 3600000) : 0;
  return Math.min(GFS_MAX_FORECAST_HOURS, Math.ceil(lead + (days + extra) * 24));
}

/** Grid points in the area at a resolution */
export function gridPoints(area: GribArea, res: GfsResolution): number {
  const d = RESOLUTION_DEG[res];
  return (Math.floor((area.north - area.south) / d) + 1) * (Math.floor((area.east - area.west) / d) + 1);
}

/** Rough size of one GRIB2 message: about 1.3 bytes a point with complex packing, plus headers */
const BYTES_PER_POINT = 1.3;
const MESSAGE_OVERHEAD = 180;

export function estimateGribBytes(area: GribArea, res: GfsResolution, hours: number, variables: GribVariableId[]): number {
  const steps = gfsForecastSteps(hours).length;
  let total = 0;
  for (const v of GRIB_VARIABLES.filter((x) => variables.includes(x.id))) {
    // Waves are always on the 0.25° GFS-Wave grid
    const pts = gridPoints(area, v.waveModel ? '0p25' : res);
    total += v.messages * steps * (pts * BYTES_PER_POINT + MESSAGE_OVERHEAD);
  }
  return Math.round(total);
}

/** The finest resolution whose file fits in `maxBytes` (1° if none does) */
export function chooseResolution(area: GribArea, hours: number, variables: GribVariableId[], maxBytes: number): GfsResolution {
  for (const r of ['0p25', '0p50', '1p00'] as GfsResolution[]) {
    if (estimateGribBytes(area, r, hours, variables) <= maxBytes) return r;
  }
  return '1p00';
}

export interface GfsCycle {
  ymd: string; // 20261208
  hh: string; // 00 06 12 18
}

/** The newest GFS run that should be published (about 5 h after 00/06/12/18 UTC) */
export function latestGfsCycle(now: Date, back = 0): GfsCycle {
  const t = new Date(now.getTime() - 5 * 3600000 - back * 6 * 3600000);
  const ymd = `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}${String(t.getUTCDate()).padStart(2, '0')}`;
  return { ymd, hh: String(Math.floor(t.getUTCHours() / 6) * 6).padStart(2, '0') };
}

function areaQuery(area: GribArea): string {
  const f = (x: number) => x.toFixed(2);
  return `subregion=&toplat=${f(area.north)}&leftlon=${f(area.west)}&rightlon=${f(area.east)}&bottomlat=${f(area.south)}`;
}

/** Filter URL for one forecast step of the GFS atmosphere model (all variables but waves) */
export function gfsFilterUrl(cycle: GfsCycle, step: number, area: GribArea, res: GfsResolution, variables: GribVariableId[]): string | null {
  const vs = GRIB_VARIABLES.filter((v) => variables.includes(v.id) && !v.waveModel);
  if (vs.length === 0) return null;
  const fff = String(step).padStart(3, '0');
  const file = res === '0p50' ? `gfs.t${cycle.hh}z.pgrb2full.0p50.f${fff}` : `gfs.t${cycle.hh}z.pgrb2.${res}.f${fff}`;
  const varQ = [...new Set(vs.flatMap((v) => v.vars))].map((v) => `var_${v}=on`).join('&');
  const levQ = [...new Set(vs.flatMap((v) => v.levels))].map((l) => `lev_${l}=on`).join('&');
  return `${NOMADS_CGI}/filter_gfs_${res}.pl?dir=%2Fgfs.${cycle.ymd}%2F${cycle.hh}%2Fatmos&file=${file}&${varQ}&${levQ}&${areaQuery(area)}`;
}

/** Filter URL for one step of the GFS-Wave model (significant wave height, 0.25°) */
export function gfsWaveFilterUrl(cycle: GfsCycle, step: number, area: GribArea): string {
  const fff = String(step).padStart(3, '0');
  return (
    `${NOMADS_CGI}/filter_gfswave.pl?dir=%2Fgfs.${cycle.ymd}%2F${cycle.hh}%2Fwave%2Fgridded` +
    `&file=gfswave.t${cycle.hh}z.global.0p25.f${fff}.grib2&var_HTSGW=on&lev_surface=on&${areaQuery(area)}`
  );
}

export interface NoaaGribPlan {
  area: GribArea;
  hours: number;
  steps: number[];
  resolution: GfsResolution;
  variables: GribVariableId[];
  estimatedBytes: number;
  cycle: GfsCycle;
  /** One URL per step for the atmosphere model, then one per step for waves (if chosen) */
  urls: string[];
}

export interface NoaaGribOptions {
  variables?: GribVariableId[];
  resolution?: GfsResolution | 'auto';
  /** Size budget for 'auto' (default 3 MB: GRIBs up to that size are kept on the device after a restart) */
  maxBytes?: number;
}

export const DEFAULT_GRIB_MAX_BYTES = 3 * 1024 * 1024;

/** Everything needed to download the GRIB for a passage from NOAA */
export function planNoaaGrib(area: GribArea, hours: number, now: Date, opts: NoaaGribOptions = {}): NoaaGribPlan {
  const variables = opts.variables?.length ? opts.variables : DEFAULT_GRIB_VARIABLES;
  const vars: GribVariableId[] = variables.includes('wind') ? variables : ['wind', ...variables];
  const resolution =
    !opts.resolution || opts.resolution === 'auto' ? chooseResolution(area, hours, vars, opts.maxBytes ?? DEFAULT_GRIB_MAX_BYTES) : opts.resolution;
  const steps = gfsForecastSteps(hours);
  const cycle = latestGfsCycle(now);
  const urls: string[] = [];
  for (const s of steps) {
    const u = gfsFilterUrl(cycle, s, area, resolution, vars);
    if (u) urls.push(u);
  }
  if (vars.includes('waves')) for (const s of steps) urls.push(gfsWaveFilterUrl(cycle, s, area));
  return { area, hours, steps, resolution, variables: vars, estimatedBytes: estimateGribBytes(area, resolution, hours, vars), cycle, urls };
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/**
 * Step-by-step instructions for downloading the GRIB by hand on the NOAA GRIB filter page
 * (v3.1 #3), filled in for this route.
 */
export function manualGribFilterSteps(area: GribArea | undefined, hours: number, variables: GribVariableId[] = DEFAULT_GRIB_VARIABLES): string[] {
  const vs = GRIB_VARIABLES.filter((v) => variables.includes(v.id) && !v.waveModel);
  const box = area
    ? `top lat ${area.north.toFixed(0)}, bottom lat ${area.south.toFixed(0)}, left lon ${area.west.toFixed(0)}, right lon ${area.east.toFixed(0)}`
    : 'the route area plus about 200 nm (top/bottom latitude, left/right longitude)';
  return [
    `Open ${NOAA_GRIBFILTER_PAGE} in a browser while you have internet.`,
    'Pick the newest run (gfs.YYYYMMDD, then 00, 06, 12 or 18 → atmos).',
    `Choose the files from f000 up to f${String(Math.min(GFS_MAX_FORECAST_HOURS, Math.ceil(hours))).padStart(3, '0')} (one file per forecast hour; every 3 h is enough).`,
    `Tick the levels: ${[...new Set(vs.flatMap((v) => v.levels))].map((l) => l.replace(/_/g, ' ')).join(', ')}.`,
    `Tick the variables: ${[...new Set(vs.flatMap((v) => v.vars))].join(', ')}.`,
    `Tick "Sub Region" and enter ${box}.`,
    'Press "Start Download" for each file, then load them here with "Import GRIB file".',
    ...(variables.includes('waves') ? ['Waves are in the separate GFS-Wave data set (gfswave): pick HTSGW, surface, the same region.'] : []),
  ];
}
