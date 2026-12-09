/**
 * Route Review & Edit header (v3.1.4): departure and arrival on one line,
 * e.g. "Departure: 12/9/2026, 1:19:34 PM · Arrival: 12/11/2026, 5:19:19 PM".
 * Either part is left out when it is not known; null when neither is.
 */
export function departureArrivalLine(
  departure: Date | string | undefined | null,
  arrival: Date | string | undefined | null,
  format: (d: Date) => string = (d) => d.toLocaleString()
): string | null {
  const parts: string[] = [];
  const add = (label: string, v: Date | string | undefined | null) => {
    if (!v) return;
    const d = v instanceof Date ? v : new Date(v);
    if (!Number.isNaN(d.getTime())) parts.push(`${label}: ${format(d)}`);
  };
  add('Departure', departure);
  add('Arrival', arrival);
  return parts.length ? parts.join(' · ') : null;
}
