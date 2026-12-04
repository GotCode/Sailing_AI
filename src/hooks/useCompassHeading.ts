// Live, smoothed compass heading from expo-sensors' Magnetometer (gap G-14).
// Only subscribes while `active` is true to save battery.
import { useEffect, useRef, useState } from 'react';
import { headingFromMagnetometer, smoothHeading } from '../utils/compass';

export function useCompassHeading(active: boolean, declination = 0): number | null {
  const [heading, setHeading] = useState<number | null>(null);
  const smoothed = useRef<number | null>(null);

  useEffect(() => {
    if (!active) return;
    let subscription: { remove: () => void } | null = null;
    let cancelled = false;

    (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { Magnetometer } = require('expo-sensors');
        if (!(await Magnetometer.isAvailableAsync()) || cancelled) return;
        Magnetometer.setUpdateInterval(500);
        subscription = Magnetometer.addListener((data: { x: number; y: number }) => {
          smoothed.current = smoothHeading(smoothed.current, headingFromMagnetometer(data, declination));
          setHeading(Math.round(smoothed.current));
        });
      } catch {
        // No magnetometer (web / simulator): GPS course only
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [active, declination]);

  return heading;
}
