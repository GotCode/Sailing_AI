// Boat heading from the device compass (gap G-14).
//
// GPS course-over-ground is only meaningful while moving; below ~1 kt (at anchor, drifting,
// motoring slowly in a marina) it jumps around. Then the magnetometer heading is used instead.

export const MIN_GPS_SPEED_FOR_COURSE_KTS = 1;
export const MS_TO_KNOTS = 1.943844;

const norm = (deg: number) => ((deg % 360) + 360) % 360;

/**
 * Heading (degrees clockwise from north) of the device's top edge, from magnetometer x/y with
 * the device lying flat (x = right, y = top). `declination` converts magnetic to true heading
 * (east variation positive, e.g. -6 for 6°W).
 */
export function headingFromMagnetometer(field: { x: number; y: number }, declination = 0): number {
  const magnetic = (Math.atan2(-field.x, field.y) * 180) / Math.PI;
  return Math.round(norm(magnetic + declination) * 10) / 10;
}

/** Exponential smoothing that works across north (359° -> 1° is a 2° step, not 358°). */
export function smoothHeading(previous: number | null, next: number, alpha = 0.25): number {
  if (previous === null) return norm(next);
  const delta = ((next - previous + 540) % 360) - 180;
  return norm(previous + alpha * delta);
}

export interface HeadingReading {
  heading: number;
  source: 'gps' | 'compass';
}

/** Pick the most reliable heading: GPS course when moving, otherwise the compass. */
export function selectBoatHeading(input: {
  gpsCourse?: number | null; // degrees, may be -1 / null when unknown
  gpsSpeedKts?: number | null;
  compassHeading?: number | null;
}): HeadingReading | null {
  const { gpsCourse, gpsSpeedKts, compassHeading } = input;
  const gpsUsable =
    gpsCourse !== null && gpsCourse !== undefined && gpsCourse >= 0 &&
    (gpsSpeedKts ?? 0) >= MIN_GPS_SPEED_FOR_COURSE_KTS;
  if (gpsUsable) return { heading: norm(gpsCourse as number), source: 'gps' };
  if (compassHeading !== null && compassHeading !== undefined && Number.isFinite(compassHeading)) {
    return { heading: norm(compassHeading), source: 'compass' };
  }
  return null;
}
