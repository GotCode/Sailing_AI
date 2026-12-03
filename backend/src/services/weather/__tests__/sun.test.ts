import { daylightStatus, daylightWindow } from '../sun';

const minutesBetween = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) / 60000;

describe('daylightWindow', () => {
  it('matches published sunrise/sunset for London on the June solstice (within 2 minutes)', () => {
    const day = daylightWindow(new Date('2024-06-21T12:00:00Z'), { latitude: 51.5074, longitude: -0.1278 });
    expect(day.polar).toBeNull();
    expect(minutesBetween(day.sunrise!, new Date('2024-06-21T03:43:00Z'))).toBeLessThan(2);
    expect(minutesBetween(day.sunset!, new Date('2024-06-21T20:21:00Z'))).toBeLessThan(2);
  });

  it('puts solar noon where the equation of time says (early November, sun ~16.4 min fast)', () => {
    const day = daylightWindow(new Date('2024-11-03T12:00:00Z'), { latitude: 0, longitude: 0 });
    expect(minutesBetween(day.solarNoon, new Date('2024-11-03T11:43:36Z'))).toBeLessThan(1);
  });

  it('handles the western hemisphere (Nassau, Bahamas)', () => {
    const day = daylightWindow(new Date('2024-12-03T17:00:00Z'), { latitude: 25.06, longitude: -77.345 });
    // Mean noon at 77.345°W is 17:09 UTC; the sun runs ~10 min fast in early December.
    expect(minutesBetween(day.solarNoon, new Date('2024-12-03T16:59:15Z'))).toBeLessThan(1.5);
    // About 10h40m of daylight in December at 25°N.
    const hours = (day.sunset!.getTime() - day.sunrise!.getTime()) / 3600000;
    expect(hours).toBeGreaterThan(10.5);
    expect(hours).toBeLessThan(10.9);
  });

  it('reports polar night and polar day', () => {
    const tromso = { latitude: 69.65, longitude: 18.96 };
    expect(daylightWindow(new Date('2024-12-21T12:00:00Z'), tromso).polar).toBe('night');
    expect(daylightWindow(new Date('2024-06-21T12:00:00Z'), tromso).polar).toBe('day');
  });
});

describe('daylightStatus', () => {
  const nassau = { latitude: 25.06, longitude: -77.345 };

  it('is in daylight at local midday', () => {
    expect(daylightStatus(new Date('2024-12-03T17:00:00Z'), nassau).inDaylight).toBe(true);
  });

  it('is dark at local midnight and gives the next usable daylight start', () => {
    const status = daylightStatus(new Date('2024-12-04T05:00:00Z'), nassau);
    expect(status.inDaylight).toBe(false);
    // Next sunrise ~11:40 UTC plus the 30 minute margin
    expect(minutesBetween(status.nextDaylightStart!, new Date('2024-12-04T12:10:00Z'))).toBeLessThan(3);
  });

  it('treats the margin after sunrise as not yet usable', () => {
    expect(daylightStatus(new Date('2024-12-03T11:50:00Z'), nassau).inDaylight).toBe(false);
  });
});
