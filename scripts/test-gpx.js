// GPX import/export regression test for src/utils/gpxHandler.ts.
// Run with: npm run test:gpx
//
// The expected values below were recorded from the previous xml2js-based
// implementation, so this test shows the fast-xml-parser version keeps the
// same parsed waypoints and the same generated GPX.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const repoRoot = path.resolve(__dirname, '..');
const handlerPath = path.join(repoRoot, 'src/utils/gpxHandler.ts');

// Transpile the TypeScript module in memory (type-only imports are elided).
function loadGpxHandler() {
  const source = fs.readFileSync(handlerPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: handlerPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = new Module(handlerPath, module);
  mod.filename = handlerPath;
  mod.paths = Module._nodeModulePaths(path.dirname(handlerPath));
  mod._compile(outputText, handlerPath);
  return mod.exports;
}

const gpx = loadGpxHandler();

// Drop the time-based part of each id so results can be compared.
const comparable = (waypoints) =>
  waypoints.map(({ id, ...rest }) => ({ idPrefix: id.split('-')[0], ...rest }));

const wp = (idPrefix, name, latitude, longitude, order) => ({
  idPrefix,
  name,
  latitude,
  longitude,
  coordinates: { latitude, longitude },
  order,
});

test('parses wpt, rte/rtept and trk/trkseg/trkpt points from a GPX file', async () => {
  const content = fs.readFileSync(path.join(__dirname, 'fixtures/sample-route.gpx'), 'utf8');
  const result = await gpx.parseGPX(content);
  assert.equal(result.error, undefined);
  assert.deepEqual(comparable(result.waypoints), [
    wp('wpt', 'Marina Fort-de-France', 14.6037, -61.0589, 0),
    wp('wpt', 'Waypoint 2', 14.4333, -60.8833, 1),
    wp('rtept', 'St. Lucia & Rodney Bay', 14.0833, -60.9667, 2),
    wp('rtept', 'Bequia <Admiralty Bay>', 13.16, -61.2248, 3),
    wp('trkpt', 'Tobago Cays', 12.45, -61.49, 4),
    wp('trkpt', 'Waypoint 6', 12.0526, -61.7485, 5),
    wp('trkpt', '  Grenada  ', 12, -61.75, 6),
  ]);
});

test('export then import round-trips a route with the same waypoints', async () => {
  const route = {
    id: 'r',
    name: 'Test & <Route>',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    waypoints: [
      { id: 'a', name: 'A "quoted" & <b>', latitude: 1.5, longitude: -2.25,
        coordinates: { latitude: 1.5, longitude: -2.25 }, order: 0 },
      { id: 'b', name: "B's", latitude: -10, longitude: 170.123456,
        coordinates: { latitude: -10, longitude: 170.123456 }, order: 1,
        arrived: true, arrivalTime: new Date('2026-01-02T03:04:05Z') },
    ],
  };

  const xml = gpx.generateGPX(route);
  assert.equal(
    xml,
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="Lagoon 440 Sailing App" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
      '  <metadata>',
      '    <name>Test &amp; &lt;Route&gt;</name>',
      '    <time>2026-01-01T00:00:00.000Z</time>',
      '  </metadata>',
      '  <rte>',
      '    <name>Test &amp; &lt;Route&gt;</name>',
      '    <rtept lat="1.5" lon="-2.25">',
      '      <name>A "quoted" &amp; &lt;b&gt;</name>',
      '      <desc>Not visited</desc>',
      '    </rtept>',
      '    <rtept lat="-10" lon="170.123456">',
      "      <name>B's</name>",
      '      <desc>Arrived: 2026-01-02T03:04:05.000Z</desc>',
      '    </rtept>',
      '  </rte>',
      '</gpx>',
    ].join('\n'),
  );

  const result = await gpx.parseGPX(xml);
  assert.equal(result.error, undefined);
  assert.deepEqual(comparable(result.waypoints), [
    wp('rtept', 'A "quoted" & <b>', 1.5, -2.25, 0),
    wp('rtept', "B's", -10, 170.123456, 1),
  ]);
});

test('sample route round-trips', async () => {
  const result = await gpx.parseGPX(gpx.createSampleGPX());
  assert.deepEqual(comparable(result.waypoints), [
    wp('rtept', 'Marina Fort-de-France', 14.6037, -61.0589, 0),
    wp('rtept', 'St. Anne', 14.4333, -60.8833, 1),
    wp('rtept', 'St. Lucia - Rodney Bay', 14.0833, -60.9667, 2),
  ]);
});

test('reports empty and malformed GPX files', async () => {
  assert.deepEqual(await gpx.parseGPX('<gpx version="1.1"></gpx>'), {
    waypoints: [],
    error: 'No waypoints found in GPX file',
  });
  const malformed = await gpx.parseGPX('<gpx><wpt lat="1" lon="2"></gpx');
  assert.deepEqual(malformed.waypoints, []);
  assert.match(malformed.error, /^Failed to parse GPX file: /);
});
