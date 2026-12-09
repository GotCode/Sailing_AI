// Route file parser and generator (GPX, KML, KMZ, CSV)

import { XMLParser, XMLBuilder, XMLValidator } from 'fast-xml-parser';
import { Waypoint, Route } from '../types/sailing';
import { RouteFormat } from '../screens/SettingsScreen';
import { APP_CREATOR } from './appVersion';

// fast-xml-parser is pure JavaScript (no Node built-ins), so it bundles for
// React Native (iOS/Android) as well as Web. xml2js depends on Node's
// `events`, `timers`, `stream` etc. and cannot be bundled by Metro.

const ATTR_PREFIX = '@_';

// GPX elements that may repeat and must always be parsed as arrays.
const GPX_ARRAY_TAGS = new Set(['wpt', 'rte', 'rtept', 'trk', 'trkseg', 'trkpt']);

const gpxParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: ATTR_PREFIX,
  // Keep values as strings, like xml2js did; numbers are parsed explicitly below.
  parseTagValue: false,
  parseAttributeValue: false,
  // xml2js did not trim text content.
  trimValues: false,
  isArray: (tagName) => GPX_ARRAY_TAGS.has(tagName),
});

const gpxBuilder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: ATTR_PREFIX,
  format: true,
  indentBy: '  ',
  // Escaping is done by escapeXml() so the output matches what xml2js produced
  // (only &, < and > are escaped in text; attributes also escape ").
  processEntities: false,
});

function escapeXml(value: string, isAttribute = false): string {
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return isAttribute ? escaped.replace(/"/g, '&quot;') : escaped;
}

function isValidLatLon(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export interface GPXParseResult {
  waypoints: Waypoint[];
  error?: string;
}

type GPXPoint = Record<string, unknown>;

function asArray(value: unknown): GPXPoint[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]) as GPXPoint[];
}

/** Read an element's text content (plain string, or `#text` when it has attributes). */
function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && '#text' in value) {
    const text = (value as Record<string, unknown>)['#text'];
    return typeof text === 'string' ? text : undefined;
  }
  return undefined;
}

function toWaypoint(point: GPXPoint, idPrefix: string, order: number): Waypoint {
  const lat = parseFloat(String(point[`${ATTR_PREFIX}lat`]));
  const lon = parseFloat(String(point[`${ATTR_PREFIX}lon`]));
  return {
    id: `${idPrefix}-${Date.now()}-${order}`,
    name: textOf(point.name) || `Waypoint ${order + 1}`,
    latitude: lat,
    longitude: lon,
    coordinates: { latitude: lat, longitude: lon },
    order,
  };
}

/**
 * Parse GPX file content into waypoints
 */
export function parseGPX(gpxContent: string): Promise<GPXParseResult> {
  return new Promise((resolve) => {
    let result: Record<string, any>;
    try {
      const validation = XMLValidator.validate(gpxContent);
      if (validation !== true) {
        const { msg, line, col } = validation.err;
        throw new Error(`${msg} (line ${line}, column ${col})`);
      }
      result = gpxParser.parse(gpxContent);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      resolve({
        waypoints: [],
        error: `Failed to parse GPX file: ${message}`,
      });
      return;
    }

    try {
      const waypoints: Waypoint[] = [];
      let order = 0;
      const gpx = result.gpx && typeof result.gpx === 'object' ? result.gpx : undefined;

      // Check for waypoints in <wpt> tags
      for (const wpt of asArray(gpx?.wpt)) {
        waypoints.push(toWaypoint(wpt, 'wpt', order++));
      }

      // Check for route waypoints in <rte><rtept> tags
      for (const rte of asArray(gpx?.rte)) {
        for (const rtept of asArray(rte.rtept)) {
          waypoints.push(toWaypoint(rtept, 'rtept', order++));
        }
      }

      // Check for track waypoints in <trk><trkseg><trkpt> tags
      for (const trk of asArray(gpx?.trk)) {
        for (const trkseg of asArray(trk.trkseg)) {
          for (const trkpt of asArray(trkseg.trkpt)) {
            waypoints.push(toWaypoint(trkpt, 'trkpt', order++));
          }
        }
      }

      // Drop points with missing/impossible coordinates (a NaN waypoint would break
      // navigation maths) and re-number the remaining ones.
      const validWaypoints = waypoints
        .filter((wp) => isValidLatLon(wp.latitude, wp.longitude))
        .map((wp, index) => ({ ...wp, order: index }));

      if (validWaypoints.length === 0) {
        resolve({
          waypoints: [],
          error: 'No waypoints found in GPX file',
        });
        return;
      }

      resolve({ waypoints: validWaypoints });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      resolve({
        waypoints: [],
        error: `Error processing GPX data: ${errorMessage}`,
      });
    }
  });
}

/**
 * Generate GPX file content from route
 */
export function generateGPX(route: Route): string {
  // Ensure updatedAt is a proper Date object
  const updatedAt = route.updatedAt instanceof Date
    ? route.updatedAt
    : new Date(route.updatedAt || Date.now());

  const gpxObject = {
    gpx: {
      [`${ATTR_PREFIX}version`]: '1.1',
      [`${ATTR_PREFIX}creator`]: APP_CREATOR,
      [`${ATTR_PREFIX}xmlns`]: 'http://www.topografix.com/GPX/1/1',
      [`${ATTR_PREFIX}xmlns:xsi`]: 'http://www.w3.org/2001/XMLSchema-instance',
      [`${ATTR_PREFIX}xsi:schemaLocation`]:
        'http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd',
      metadata: {
        name: escapeXml(route.name),
        time: updatedAt.toISOString(),
      },
      rte: {
        name: escapeXml(route.name),
        rtept: route.waypoints.map((wp) => {
          // Handle arrivalTime - ensure it's a Date if present
          let arrivalTimeStr = 'Not visited';
          if (wp.arrived && wp.arrivalTime) {
            const arrivalTime = wp.arrivalTime instanceof Date
              ? wp.arrivalTime
              : new Date(wp.arrivalTime);
            arrivalTimeStr = `Arrived: ${arrivalTime.toISOString()}`;
          }
          return {
            [`${ATTR_PREFIX}lat`]: escapeXml(wp.latitude.toString(), true),
            [`${ATTR_PREFIX}lon`]: escapeXml(wp.longitude.toString(), true),
            name: escapeXml(wp.name),
            desc: arrivalTimeStr,
          };
        }),
      },
    },
  };

  const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8"?>';
  return `${xmlDeclaration}\n${gpxBuilder.build(gpxObject).trimEnd()}`;
}

/**
 * Generate KML file content from route
 */
export function generateKML(route: Route): string {
  const updatedAt = route.updatedAt instanceof Date
    ? route.updatedAt
    : new Date(route.updatedAt || Date.now());

  const coordinates = route.waypoints
    .map(wp => `${wp.longitude},${wp.latitude},0`)
    .join('\n              ');

  const placemarks = route.waypoints.map((wp, index) => {
    const desc = wp.sailConfiguration
      ? `Sail: ${wp.sailConfiguration}${wp.useEngine ? ' (Engine)' : ''}`
      : (wp.useEngine ? 'Engine mode' : '');
    return `
      <Placemark>
        <name>${escapeXml(wp.name)}</name>
        <description>${escapeXml(desc)}</description>
        <Point>
          <coordinates>${wp.longitude},${wp.latitude},0</coordinates>
        </Point>
      </Placemark>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(route.name)}</name>
    <description>Generated by ${escapeXml(APP_CREATOR)} on ${updatedAt.toISOString()}</description>
    <Style id="routeLine">
      <LineStyle>
        <color>ff0066cc</color>
        <width>3</width>
      </LineStyle>
    </Style>
    <Placemark>
      <name>Route Path</name>
      <styleUrl>#routeLine</styleUrl>
      <LineString>
        <tessellate>1</tessellate>
        <coordinates>
              ${coordinates}
        </coordinates>
      </LineString>
    </Placemark>
    ${placemarks}
  </Document>
</kml>`;
}

/**
 * Generate CSV file content from route with all waypoint details
 */
export function generateCSV(route: Route): string {
  const headers = [
    'Order',
    'Name',
    'Latitude',
    'Longitude',
    'Elapsed Time (hrs)',
    'Heading (deg)',
    'Speed (kts)',
    'Wind Speed (kts)',
    'Wind Direction (deg)',
    'TWA (deg)',
    'AWA (deg)',
    'COG (deg)',
    'SOG (kts)',
    'Current Speed (kts)',
    'Current Direction (deg)',
    'Sail Configuration',
    'Sailing Mode',
    'Use Engine',
    'ETA',
    'Arrived',
  ];

  const rows = route.waypoints.map((wp, index) => {
    const weather = wp.weatherForecast;
    const eta = wp.estimatedArrival instanceof Date
      ? wp.estimatedArrival.toISOString()
      : (wp.estimatedArrival || '');

    // Calculate elapsed time from previous waypoint
    let elapsedHours = 0;
    if (index > 0 && route.waypoints[index - 1].estimatedArrival && wp.estimatedArrival) {
      const prevTime = new Date(route.waypoints[index - 1].estimatedArrival!).getTime();
      const currTime = new Date(wp.estimatedArrival!).getTime();
      elapsedHours = (currTime - prevTime) / (1000 * 60 * 60);
    }

    // Calculate TWA from wind direction and heading
    const windDir = weather?.windDirection || weather?.direction || 0;
    const heading = wp.cog || 0;
    const twa = windDir ? Math.abs(windDir - heading) % 180 : 0;
    const awa = twa * 0.85; // Approximate AWA

    return [
      wp.order || index + 1,
      `"${wp.name}"`,
      wp.latitude.toFixed(6),
      wp.longitude.toFixed(6),
      (wp.elapsedTime || elapsedHours).toFixed(2),
      heading.toFixed(1),
      wp.sog?.toFixed(1) || '',
      weather?.windSpeed?.toFixed(1) || '',
      windDir.toFixed(1),
      twa.toFixed(1),
      awa.toFixed(1),
      wp.cog?.toFixed(1) || '',
      wp.sog?.toFixed(1) || '',
      wp.currentSpeed?.toFixed(2) || '',
      wp.currentDirection?.toFixed(1) || '',
      `"${wp.sailConfiguration || ''}"`,
      wp.useEngine ? 'Engine' : 'Sailing',
      wp.useEngine ? 'Yes' : 'No',
      eta,
      wp.arrived ? 'Yes' : 'No',
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Generate route in specified format
 */
export function generateRoute(route: Route, format: RouteFormat): string {
  switch (format) {
    case 'KML':
      return generateKML(route);
    case 'KMZ':
      // KMZ is a zipped KML - for now, return KML content
      // Full KMZ support would require a zip library
      return generateKML(route);
    case 'CSV':
      return generateCSV(route);
    case 'GPX':
    default:
      return generateGPX(route);
  }
}

/**
 * Get file extension for route format
 */
export function getRouteFileExtension(format: RouteFormat): string {
  switch (format) {
    case 'KML': return '.kml';
    case 'KMZ': return '.kmz';
    case 'CSV': return '.csv';
    case 'GPX':
    default: return '.gpx';
  }
}

/**
 * Get MIME type for route format
 */
export function getRouteMimeType(format: RouteFormat): string {
  switch (format) {
    case 'KML': return 'application/vnd.google-earth.kml+xml';
    case 'KMZ': return 'application/vnd.google-earth.kmz';
    case 'CSV': return 'text/csv';
    case 'GPX':
    default: return 'application/gpx+xml';
  }
}

/**
 * Validate GPX file content
 */
export function validateGPX(gpxContent: string): { valid: boolean; error?: string } {
  try {
    // Basic validation - check if it's valid XML with gpx root element
    if (!gpxContent.includes('<gpx') || !gpxContent.includes('</gpx>')) {
      return {
        valid: false,
        error: 'Invalid GPX format: Missing <gpx> root element',
      };
    }

    return { valid: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return {
      valid: false,
      error: `GPX validation error: ${errorMessage}`,
    };
  }
}

/**
 * Create sample GPX content for testing
 */
export function createSampleGPX(): string {
  const sampleRoute: Route = {
    id: 'sample',
    name: 'Sample Caribbean Route',
    waypoints: [
      {
        id: '1',
        name: 'Marina Fort-de-France',
        latitude: 14.6037,
        longitude: -61.0589,
        coordinates: { latitude: 14.6037, longitude: -61.0589 },
        order: 0,
      },
      {
        id: '2',
        name: 'St. Anne',
        latitude: 14.4333,
        longitude: -60.8833,
        coordinates: { latitude: 14.4333, longitude: -60.8833 },
        order: 1,
      },
      {
        id: '3',
        name: 'St. Lucia - Rodney Bay',
        latitude: 14.0833,
        longitude: -60.9667,
        coordinates: { latitude: 14.0833, longitude: -60.9667 },
        order: 2,
      },
    ],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  return generateGPX(sampleRoute);
}
