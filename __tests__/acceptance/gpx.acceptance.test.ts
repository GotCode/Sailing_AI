/**
 * Feature: GPX File Support + multi-format route export (README > Route Tab
 * "Import routes from GPX files", "Export routes to GPX format").
 */
import {
  generateCSV,
  generateGPX,
  generateKML,
  parseGPX,
  validateGPX,
} from '../../src/utils/gpxHandler';
import { bahamasRoute } from './fixtures';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

describe('Feature: GPX import/export', () => {
  it('AT-GPX-01 an exported route re-imports with the same waypoints, names and order', async () => {
    const route = bahamasRoute();
    const gpx = generateGPX(route);
    expect(validateGPX(gpx).valid).toBe(true);

    const parsed = await parseGPX(gpx);
    expect(parsed.error).toBeUndefined();
    expect(parsed.waypoints.map((w) => w.name)).toEqual(['Miami', 'Bimini', 'Cat Cay']);
    parsed.waypoints.forEach((wp, i) => {
      expect(wp.order).toBe(i);
      expect(wp.latitude).toBeCloseTo(route.waypoints[i].latitude, 6);
      expect(wp.longitude).toBeCloseTo(route.waypoints[i].longitude, 6);
      expect(wp.coordinates).toEqual({ latitude: wp.latitude, longitude: wp.longitude });
    });
  });

  it('AT-GPX-02 waypoints (wpt), routes (rtept) and tracks (trkpt) are all imported', async () => {
    const gpx = `<?xml version="1.0"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="10.1" lon="106.1"><name>Anchorage</name></wpt>
  <rte><rtept lat="10.2" lon="106.2"><name>Mark</name></rtept></rte>
  <trk><trkseg><trkpt lat="10.3" lon="106.3"/></trkseg></trk>
</gpx>`;
    const parsed = await parseGPX(gpx);
    expect(parsed.waypoints).toHaveLength(3);
    expect(parsed.waypoints[2].name).toBe('Waypoint 3');
  });

  it('AT-GPX-03 malformed XML is reported as an error instead of crashing', async () => {
    const parsed = await parseGPX('<gpx><wpt lat="1" lon="2"></gpx');
    expect(parsed.waypoints).toEqual([]);
    expect(parsed.error).toMatch(/failed to parse/i);
    expect(validateGPX('not xml at all').valid).toBe(false);
  });

  it('AT-GPX-04 a GPX file with no points is rejected', async () => {
    const parsed = await parseGPX('<?xml version="1.0"?><gpx version="1.1"></gpx>');
    expect(parsed.error).toMatch(/no waypoints/i);
  });

  it('AT-GPX-05 points with missing or impossible coordinates are skipped (safety)', async () => {
    const gpx = `<?xml version="1.0"?>
<gpx version="1.1">
  <wpt lat="abc" lon="106.1"><name>Bad</name></wpt>
  <wpt lat="95" lon="106.1"><name>Off the planet</name></wpt>
  <wpt lat="10.5" lon="106.5"><name>Good</name></wpt>
</gpx>`;
    const parsed = await parseGPX(gpx);
    expect(parsed.waypoints.map((w) => w.name)).toEqual(['Good']);
    expect(parsed.waypoints[0].order).toBe(0);
  });

  it('AT-GPX-06 KML export is well-formed even when names contain XML special characters', () => {
    const route = bahamasRoute(); // name contains "&"
    route.waypoints[1].name = 'Bimini <North> "Alice Town"';
    const kml = generateKML(route);

    expect(kml).toContain('<name>Miami &amp; Bimini</name>');
    // In text content only &, < and > must be escaped; a plain " is valid XML.
    expect(kml).toContain('Bimini &lt;North&gt; "Alice Town"');
    expect(kml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
    expect(XMLValidator.validate(kml)).toBe(true);
    const parsed = new XMLParser().parse(kml);
    const names = parsed.kml.Document.Placemark.map((p: { name: string }) => String(p.name));
    expect(names).toContain('Bimini <North> "Alice Town"');
    expect(kml).toContain('-80.1918,25.7617,0'); // KML is lon,lat
  });

  it('AT-GPX-07 CSV export has a header row plus one row per waypoint', () => {
    const csv = generateCSV(bahamasRoute()).trim().split(/\r?\n/);
    expect(csv[0]).toMatch(/Order.*Name.*Latitude.*Longitude/);
    expect(csv.filter((line) => /Bimini|Miami|Cat Cay/.test(line)).length).toBeGreaterThanOrEqual(3);
  });
});
