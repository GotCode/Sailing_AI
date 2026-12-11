/**
 * v3.1.4: Sailing → Plan → Departure (and Arrive by) open a calendar picker: a month calendar
 * that pops up, ◀ ▶ change the month, tap a day. It replaces the year / month / day − + steppers.
 */
import * as fs from 'fs';
import * as path from 'path';
import { addMonths, compareYmd, daysInMonth, monthGrid, parseYmd, todayYmd, toYmd, withDay } from '../../src/utils/calendar';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');

describe('Calendar picker', () => {
  it('AT-V314-15 month calendar maths: Monday-first weeks, month lengths, leap years, months across years', () => {
    // December 2026 starts on a Tuesday
    const dec = monthGrid(2026, 12);
    expect(dec[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
    expect(dec.flat().filter((d) => d !== null)).toHaveLength(31);
    expect(dec.every((w) => w.length === 7)).toBe(true);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(addMonths(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
    // Plain calendar days: no time zone shift
    expect(parseYmd('2026-12-11')).toEqual({ year: 2026, month: 12, day: 11 });
    expect(parseYmd('2026-12-11 07:00')).toEqual({ year: 2026, month: 12, day: 11 });
    expect(parseYmd('2026-02-30')).toBeNull(); // the old steppers allowed 31 February
    expect(parseYmd('')).toBeNull();
    expect(toYmd({ year: 2026, month: 3, day: 7 })).toBe('2026-03-07');
    expect(compareYmd(todayYmd(new Date(2026, 11, 10)), { year: 2026, month: 12, day: 10 })).toBe(0);
  });

  it('AT-V314-16 Arrive by keeps its time when its day is picked', () => {
    expect(withDay('2026-12-13 07:00', { year: 2026, month: 12, day: 14 })).toBe('2026-12-14 07:00');
    expect(withDay('', { year: 2026, month: 12, day: 14 })).toBe('2026-12-14 12:00');
    expect(withDay('2026-12-13 7:30', { year: 2026, month: 12, day: 14 })).toBe('2026-12-14 07:30');
  });

  it('AT-V314-17 the Plan tab opens the calendar for Departure and Arrive by; no past departure, no arrival before departure', () => {
    const s = read('src/screens/SailingScreenEnhanced.tsx');
    expect(s).toContain("const openDatePicker = () => setCalendarFor('departure');");
    expect(s).toContain("onPress={() => setCalendarFor('arriveBy')}");
    expect(s).toContain('<CalendarPicker');
    expect(s).toContain("minDate={calendarFor === 'arriveBy' ? parseYmd(startDate) ?? todayYmd() : todayYmd()}");
    expect(s).not.toContain('setPickerYear'); // the − + steppers are gone
    const picker = read('src/components/CalendarPicker.tsx');
    expect(picker).toContain('<Modal visible={visible} transparent');
    expect(picker).toContain('accessibilityLabel="Previous month"');
    expect(picker).toContain('accessibilityLabel="Next month"');
    expect(picker).toContain('disabled={off}');
  });
});
