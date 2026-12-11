// Wind rose (v3.1.2): a heading-up sailing instrument display, styled as a chartplotter sail
// steering page. Data tiles sit either side of the rose (below it on narrow screens).
//
//  - Heading: the boat points straight up; the compass ring turns under it and the heading is
//    shown in the box at the top, referenced to True (T) or Magnetic (M) north.
//  - True wind (T pointer): green when the boat sails its polar target TWA (upwind or downwind,
//    within 10°), blue when 10° or more off target or on a free leg.
//  - Apparent wind (A pointer, blue): the wind as felt on board.
//  - Wind shift sectors: red (header) and green (lift) arcs on the outer track around the true
//    wind, from the recent wind directions.
//  - Laylines: red (port tack) and green (starboard tack) sectors from the boat, bounded by the
//    laylines at the limits of the recent wind shifts; the dashed lines are the target-TWA
//    laylines for the wind now (with the current).
//  - COG: orange hourglass on the compass ring; waypoint bearing: yellow dot on the ring;
//    tide: blue arrow at the centre with its drift in knots, pointing where it flows.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { SailRecommendation } from '../types/sailing';
import { getOptimalAngles } from '../utils/sailingCalculations';
import { useMagneticVariation } from '../services/magneticVariation';
import { BoatShape, useBoatShape } from '../services/windRoseSettings';
import {
  hms,
  inReference,
  legMode,
  norm,
  roseArc,
  rosePoint,
  variationText,
  windRoseModel,
  ON_TARGET_COLOR,
  OFF_TARGET_COLOR,
  pointerLetterRadius,
} from '../utils/windRose';

interface SailingRoseProps {
  /** Boat heading, degrees true (default 0) */
  boatHeading?: number;
  /** True wind direction (from), degrees true. Without it: heading + trueWindAngle */
  windDirection?: number;
  /** True wind angle 0-180 (starboard), used only when windDirection is not known */
  trueWindAngle?: number;
  windSpeed: number;
  /** Boat speed through the water, knots */
  boatSpeed?: number;
  /** Course and speed over ground */
  cog?: number;
  sog?: number;
  /** Active waypoint / mark: bearing (true) and distance (nm) */
  bearingToWaypoint?: number;
  distanceToWaypoint?: number;
  waypointName?: string;
  /** Tidal current: set (direction it flows to, true) and drift (knots) */
  current?: { set: number; drift: number };
  /**
   * Recent true wind directions (oldest first) for the wind shift sectors. Without it the rose
   * keeps its own history of the wind directions it is given.
   */
  windHistory?: number[];
  /** Boat drawn at the centre. Default: Settings → Passage → Wind Rose Boat Shape */
  boatShape?: BoatShape;
  /** Magnetic variation, east positive. Default: Settings → Passage → Magnetic variation */
  variation?: number;
  sailRecommendation?: SailRecommendation;
  waveHeight?: number;
  conditions?: 'good' | 'moderate' | 'rough' | 'storm';
  isSimulation?: boolean;
}

const SIZE = 300;
const C = SIZE / 2;
const R_TRACK = 146; // outer grey track: A and T pointers, wind shift sectors
const R_BEZEL = 126; // white numbered compass ring
const R_INNER = 104; // light centre
const HISTORY = 30;
/**
 * Catamaran deck plan after the Lagoon 440 layout (offsets from the centre, bow up; v3.1.4):
 * beam about 0.58 of the length, hulls about 0.45 of the half beam wide with pointed bows and
 * square sterns, forward beam and foredeck, bridge-deck saloon, aft cockpit; cabins (blue),
 * heads (green) and saloon (yellow) coloured as on the builder's plan. The centre line ahead of
 * the forward beam marks the heading.
 */
const CAT = { halfBeam: 36, hullWidth: 16, bow: -62, stern: 62, beam: -28, saloon: -15, cockpit: 25, cockpitEnd: 47, bowsprit: -50 };
const CAT_COLORS = { hull: '#9FD3DE', cabin: '#5FB0C4', head: '#C5E08A', saloon: '#F6D27A', table: '#E0B24E', deck: '#FFFFFF', line: '#4F6D7A' };
/** Monohull outline (offsets from the centre, bow up) */
const MONO = { halfBeam: 22, bow: -70, stern: 62, transomHalf: 15 };

const WIDE = 600; // tiles beside the rose from this width

const COLORS = {
  port: '#E53935',
  starboard: '#2E9E44',
  apparent: '#1565C0',
  cog: '#FF8F00',
  waypoint: '#FDD835',
  current: '#1E88E5',
  lift: '#43A047',
  header: '#E53935',
};

const POINTS_OF_SAIL: [number, string][] = [
  [30, 'In irons'],
  [50, 'Close hauled'],
  [70, 'Close reach'],
  [110, 'Beam reach'],
  [150, 'Broad reach'],
  [181, 'Running'],
];
const pointOfSail = (twa: number) => POINTS_OF_SAIL.find(([max]) => twa < max)![1];

function arrowHead(x1: number, y1: number, x2: number, y2: number, size = 7): string {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (d: number) => `${x2 - size * Math.cos(a + d)},${y2 - size * Math.sin(a + d)}`;
  return `${x2},${y2} ${p(0.45)} ${p(-0.45)}`;
}

function sailName(rec?: SailRecommendation): string | undefined {
  const c = rec?.configuration;
  if (!c) return undefined;
  if (c.stormJib) return 'Storm jib';
  if (c.spinnaker) return 'Spinnaker';
  if (c.asymmetrical) return 'Asym';
  if (c.codeZero) return 'Code 0';
  if (c.mainSail && c.jib) return 'Main+Jib';
  if (c.mainSail) return 'Main';
  if (c.jib) return 'Jib';
  return 'Motor';
}

interface TileData {
  label: string;
  unit?: string;
  value: string;
  color?: string;
  small?: string;
  testID?: string;
}

function Tile({ t }: { t: TileData }) {
  return (
    <View style={styles.tile} testID={t.testID}>
      <View style={styles.tileHead}>
        <Text style={styles.tileLabel}>{t.label}</Text>
        {t.unit ? <Text style={styles.tileUnit}>{t.unit}</Text> : null}
      </View>
      <Text style={[styles.tileValue, t.color ? { color: t.color } : null]} numberOfLines={1} adjustsFontSizeToFit>
        {t.value}
      </Text>
      {t.small ? <Text style={styles.tileSmall}>{t.small}</Text> : null}
    </View>
  );
}

const SailingRose: React.FC<SailingRoseProps> = ({
  boatHeading = 0,
  windDirection,
  trueWindAngle = 90,
  windSpeed,
  boatSpeed,
  cog,
  sog,
  bearingToWaypoint,
  distanceToWaypoint,
  waypointName,
  current,
  windHistory,
  variation: variationProp,
  boatShape: boatShapeProp,
  sailRecommendation,
  waveHeight,
  conditions,
  isSimulation = false,
}) => {
  const heading = norm(boatHeading);
  const twd = norm(windDirection ?? heading + trueWindAngle);
  const savedShape = useBoatShape();
  const boatShape = boatShapeProp ?? savedShape;
  const savedVariation = useMagneticVariation();
  const variation = variationProp ?? savedVariation;
  // Magnetic once a variation is known (tap the badge for true)
  const [reference, setReference] = useState<'T' | 'M'>('M');
  const [width, setWidth] = useState(0);
  const ref = variation === undefined ? 'T' : reference;
  const deg = (d: number) => String(inReference(d, ref, variation));

  // Own wind history when the caller gives none (live or simulated wind)
  const seen = useRef<number[]>([]);
  useEffect(() => {
    if (windHistory) return;
    if (seen.current[seen.current.length - 1] !== twd) seen.current = [...seen.current, twd].slice(-HISTORY);
  }, [twd, windHistory]);

  const optimal = useMemo(() => getOptimalAngles(Math.max(windSpeed, 1)), [windSpeed]);
  const targets = { upwind: optimal.upwind.twa, downwind: optimal.downwind.twa };
  const mode = legMode(bearingToWaypoint ?? heading, twd);
  const m = windRoseModel({
    heading,
    twd,
    tws: windSpeed,
    boatSpeed,
    cog,
    sog,
    bearingToWaypoint,
    distanceToWaypoint,
    current,
    windHistory: windHistory ?? seen.current,
    targets,
    targetSpeed: mode === 'upwind' ? optimal.upwind.speed : optimal.downwind.speed,
  });
  const lay = m.laylines;
  const hasSpeed = boatSpeed !== undefined || sog !== undefined;

  const pt = (r: number, bearing: number) => rosePoint(C, C, r, bearing, heading);
  // The compass ring: in M it shows magnetic degrees (magnetic 0 lies at true bearing = variation)
  const ringOffset = ref === 'M' ? variation ?? 0 : 0;

  // A pointer on the outer track pointing at the boat. Its letter sits on the pointer's axis at
  // the triangle's centroid and turns with it, so it stays inside the pointer at any angle.
  const pointer = (bearing: number, color: string, letter: string, key: string) => {
    const tip = pt(R_BEZEL - 2, bearing);
    const l = pt(R_TRACK, bearing - 8);
    const r = pt(R_TRACK, bearing + 8);
    const t = pt(pointerLetterRadius(R_BEZEL - 2, R_TRACK, 8), bearing);
    return (
      <G key={key} testID={`rose-pointer-${letter}`}>
        <Polygon points={`${tip.x},${tip.y} ${l.x},${l.y} ${r.x},${r.y}`} fill={color} stroke="#FFF" strokeWidth={1.5} />
        <G rotation={bearing - heading} origin={`${t.x}, ${t.y}`}>
          <SvgText x={t.x} y={t.y + 4} fontSize={11} fontWeight="bold" fill="#FFF" textAnchor="middle">
            {letter}
          </SvgText>
        </G>
      </G>
    );
  };

  // A layline sector from the boat: its edges are the laylines at the limits of the recent wind
  // shifts (at least 2° either side so it stays visible); the dashed line is the layline now
  const wedge = (side: 'port' | 'starboard', color: string, key: string) => {
    const course = lay[side];
    const [lo, hi] = m.layLimits[side];
    const a = pt(R_INNER - 2, course + Math.min(-2, ((lo - course + 540) % 360) - 180));
    const b = pt(R_INNER - 2, course + Math.max(2, ((hi - course + 540) % 360) - 180));
    const e = pt(R_INNER - 2, course);
    return (
      <G key={key}>
        <Polygon points={`${C},${C} ${a.x},${a.y} ${b.x},${b.y}`} fill={color} fillOpacity={0.55} />
        <Line x1={C} y1={C} x2={e.x} y2={e.y} stroke={color} strokeWidth={1.5} strokeDasharray="5,4" />
      </G>
    );
  };

  const cogMark = m.cog !== undefined ? pt((R_BEZEL + R_INNER) / 2, m.cog) : null;
  const wpt = bearingToWaypoint !== undefined ? pt((R_BEZEL + R_INNER) / 2, bearingToWaypoint) : null;
  const showCurrent = !!current && current.drift > 0.05;
  const curLen = showCurrent ? Math.min(46, 20 + current!.drift * 10) : 0;
  const curStart = showCurrent ? pt(curLen / 2, current!.set + 180) : null;
  const curEnd = showCurrent ? pt(curLen / 2, current!.set) : null;

  const rose = (
    <View style={styles.roseBox}>
      <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        {/* Outer track and wind shift sectors around the true wind */}
        <Circle cx={C} cy={C} r={R_TRACK - 1} fill="#4A4A4A" stroke="#2A2A2A" strokeWidth={2} />
        {m.shifts && m.shifts.left < 0 ? (
          <Path d={roseArc(C, C, (R_TRACK + R_BEZEL) / 2, m.shifts.mean + m.shifts.left, m.shifts.mean, heading)} stroke={COLORS[m.shifts.leftKind]} strokeWidth={R_TRACK - R_BEZEL - 4} fill="none" />
        ) : null}
        {m.shifts && m.shifts.right > 0 ? (
          <Path d={roseArc(C, C, (R_TRACK + R_BEZEL) / 2, m.shifts.mean, m.shifts.mean + m.shifts.right, heading)} stroke={COLORS[m.shifts.rightKind]} strokeWidth={R_TRACK - R_BEZEL - 4} fill="none" />
        ) : null}

        {/* Compass ring (heading-up: it turns under the boat) */}
        <Circle cx={C} cy={C} r={R_BEZEL} fill="#FFFFFF" stroke="#1A1A1A" strokeWidth={2} />
        {Array.from({ length: 72 }, (_, i) => i * 5).map((d) => {
          const b = d + ringOffset;
          const major = d % 30 === 0;
          const tenth = d % 10 === 0;
          const a = pt(R_INNER, b);
          const z = pt(R_INNER + (major ? 7 : tenth ? 5 : 3), b);
          const l = pt(R_BEZEL - 9, b);
          const label = d === 0 ? 'N' : major ? String(d) : null;
          return (
            <G key={`t${d}`}>
              <Line x1={a.x} y1={a.y} x2={z.x} y2={z.y} stroke="#1A1A1A" strokeWidth={major ? 1.5 : 0.8} />
              {label ? (
                <G rotation={b - heading} origin={`${l.x}, ${l.y}`}>
                  <SvgText x={l.x} y={l.y + 3.5} fontSize={9} fontWeight={d === 0 ? 'bold' : 'normal'} fill="#1A1A1A" textAnchor="middle">
                    {label}
                  </SvgText>
                </G>
              ) : null}
            </G>
          );
        })}
        <Circle cx={C} cy={C} r={R_INNER} fill="#F5F6F8" stroke="#BDBDBD" strokeWidth={1} />

        {/* Laylines: port tack red, starboard tack green */}
        {wedge('port', COLORS.port, 'port')}
        {wedge('starboard', COLORS.starboard, 'stbd')}

        {/* Boat (Settings → Wind Rose Boat Shape), seen from above, bow up */}
        {boatShape === 'catamaran' ? (
        // Catamaran: deck plan of the Lagoon 440 (hulls, foredeck, saloon, cockpit)
        <G testID="rose-catamaran">
          {(() => {
            const inner = CAT.halfBeam - CAT.hullWidth; // inner side of each hull
            const mid = CAT.halfBeam - CAT.hullWidth / 2; // hull centre line
            const knuckle = CAT.bow + 37; // where the bow reaches full width
            const L = CAT_COLORS.line;
            const room = (key: string, side: number, y1: number, y2: number, fill: string) => (
              <Rect key={key} x={C + side * mid - CAT.hullWidth / 2 + 2} y={C + y1} width={CAT.hullWidth - 4} height={y2 - y1} rx={2} fill={fill} />
            );
            return (
              <>
                {/* Foredeck and trampoline, bridge deck and cockpit between the hulls */}
                <Rect x={C - inner} y={C + CAT.beam} width={2 * inner} height={CAT.saloon - CAT.beam} fill={CAT_COLORS.deck} stroke={L} strokeWidth={0.6} strokeDasharray="2,2" />
                <Rect x={C - inner} y={C + CAT.saloon} width={2 * inner} height={CAT.cockpitEnd - CAT.saloon} fill={CAT_COLORS.deck} stroke={L} strokeWidth={1} />
                <Rect x={C - inner + 5} y={C + CAT.saloon + 3} width={2 * inner - 10} height={CAT.cockpit - CAT.saloon - 5} rx={3} fill={CAT_COLORS.saloon} stroke={L} strokeWidth={0.6} />
                <Rect x={C - 8} y={C + CAT.saloon + 9} width={16} height={12} rx={2} fill={CAT_COLORS.table} />
                <Rect x={C - 6} y={C + CAT.cockpit + 6} width={12} height={10} rx={2} fill="#CFD8DC" />
                {/* Hulls: pointed bows, square sterns */}
                {[-1, 1].map((side) => {
                  const o = C + side * CAT.halfBeam;
                  const i = C + side * inner;
                  const m = C + side * mid;
                  return (
                    <G key={`hull${side}`}>
                      <Path
                        d={`M ${m} ${C + CAT.bow} Q ${o} ${C + CAT.bow + 12} ${o} ${C + knuckle} L ${o} ${C + CAT.stern} L ${i} ${C + CAT.stern} L ${i} ${C + knuckle} Q ${i} ${C + CAT.bow + 12} ${m} ${C + CAT.bow} Z`}
                        fill={CAT_COLORS.hull}
                        stroke={L}
                        strokeWidth={1.4}
                      />
                      {room(`fwd${side}`, side, -40, -30, CAT_COLORS.cabin)}
                      {side > 0 ? room('headS', side, -23, -11, CAT_COLORS.head) : room('midP', side, -23, -7, CAT_COLORS.cabin)}
                      {side > 0 ? room('midS', side, -9, 10, CAT_COLORS.cabin) : room('headP', side, -5, 8, CAT_COLORS.head)}
                      {room(`aft${side}`, side, 32, 56, CAT_COLORS.cabin)}
                    </G>
                  );
                })}
                {/* Forward beam, and the centre line ahead of it marking the heading */}
                <Line x1={C - CAT.halfBeam + CAT.hullWidth} y1={C + CAT.beam} x2={C + CAT.halfBeam - CAT.hullWidth} y2={C + CAT.beam} stroke={L} strokeWidth={2.5} />
                <Line x1={C} y1={C + CAT.beam} x2={C} y2={C + CAT.bowsprit} stroke={L} strokeWidth={2} strokeLinecap="round" />
                <Circle cx={C} cy={C + CAT.bowsprit} r={2} fill={L} />
              </>
            );
          })()}
        </G>
        ) : (
          // Monohull: pointed bow, transom stern, cabin, mast and cockpit on the centre line
          <G testID="rose-monohull">
            <Path
              d={`M ${C} ${C + MONO.bow} Q ${C + MONO.halfBeam + 4} ${C + MONO.bow + 40} ${C + MONO.halfBeam} ${C + 8} Q ${C + MONO.halfBeam - 1} ${C + MONO.stern - 16} ${C + MONO.transomHalf} ${C + MONO.stern} L ${C - MONO.transomHalf} ${C + MONO.stern} Q ${C - MONO.halfBeam + 1} ${C + MONO.stern - 16} ${C - MONO.halfBeam} ${C + 8} Q ${C - MONO.halfBeam - 4} ${C + MONO.bow + 40} ${C} ${C + MONO.bow} Z`}
              fill="#E3E7EC"
              stroke="#7A828C"
              strokeWidth={1.5}
            />
            <Rect x={C - 11} y={C - 30} width={22} height={40} rx={6} fill="#B0BEC5" stroke="#7A828C" strokeWidth={1} />
            <Rect x={C - 12} y={C + 20} width={24} height={30} rx={3} fill="#CFD8DC" stroke="#7A828C" strokeWidth={1} />
            <Line x1={C} y1={C + MONO.bow + 4} x2={C} y2={C - 36} stroke="#455A64" strokeWidth={1.5} strokeDasharray="3,3" />
            <Circle cx={C} cy={C - 36} r={3.5} fill="#455A64" />
          </G>
        )}


        {/* Current: set and drift at the centre */}
        {curStart && curEnd ? (
          <G>
            <Line x1={curStart.x} y1={curStart.y} x2={curEnd.x} y2={curEnd.y} stroke={COLORS.current} strokeWidth={7} />
            <Polygon points={arrowHead(curStart.x, curStart.y, curEnd.x, curEnd.y, 14)} fill={COLORS.current} />
            <SvgText x={C} y={C + 4} fontSize={11} fontWeight="bold" fill="#FFF" stroke="#0D47A1" strokeWidth={0.4} textAnchor="middle">
              {current!.drift.toFixed(1)}
            </SvgText>
          </G>
        ) : null}

        {/* Course over ground: orange hourglass ("egg timer") on the compass ring */}
        {cogMark ? (
          <G rotation={m.cog! - heading} origin={`${cogMark.x}, ${cogMark.y}`} testID="rose-cog">
            <Polygon
              points={`${cogMark.x - 6},${cogMark.y - 9} ${cogMark.x + 6},${cogMark.y - 9} ${cogMark.x - 6},${cogMark.y + 9} ${cogMark.x + 6},${cogMark.y + 9}`}
              fill={COLORS.cog}
              stroke="#5D3A00"
              strokeWidth={1}
            />
          </G>
        ) : null}

        {/* Waypoint: yellow mark on the ring */}
        {wpt ? <Circle cx={wpt.x} cy={wpt.y} r={6} fill={COLORS.waypoint} stroke="#5D4037" strokeWidth={1} /> : null}

        {/* True (T) and apparent (A) wind pointers on the outer track */}
        {/* A needs the boat's speed (without it the apparent wind is the true wind); T on top */}
        {hasSpeed ? pointer(heading + m.awa, COLORS.apparent, 'A', 'apparent') : null}
        {pointer(twd, m.trueColor, 'T', 'true')}

        {/* Heading box at the top */}
        <Rect x={C - 26} y={2} width={52} height={22} rx={3} fill="#FFFFFF" stroke="#1A1A1A" strokeWidth={1.5} />
        <SvgText x={C} y={19} fontSize={16} fontWeight="bold" fill="#1A1A1A" textAnchor="middle">
          {deg(heading).padStart(3, '0')}
        </SvgText>
      </Svg>

      {/* T / M reference: switchable only when the magnetic variation is known */}
      <TouchableOpacity
        style={styles.refBadge}
        disabled={variation === undefined}
        onPress={() => setReference(ref === 'T' ? 'M' : 'T')}
        accessibilityLabel={ref === 'T' ? 'Compass referenced to true north' : 'Compass referenced to magnetic north'}
        testID="rose-reference"
      >
        <Text style={styles.refText}>°{ref}</Text>
      </TouchableOpacity>
      <Text style={styles.varText}>{variation === undefined ? 'Var: not set (true)' : `Var: ${variationText(variation)}`}</Text>
      {isSimulation ? <Text style={styles.simText}>SIMULATION</Text> : null}
    </View>
  );

  const left: TileData[] = [
    { label: 'WATER', unit: 'kn', value: boatSpeed !== undefined ? boatSpeed.toFixed(1) : '—' },
    { label: 'TWA', unit: '°', value: String(m.twaAbs), color: m.trueColor, small: `${m.tack === 'port' ? 'Port' : 'Stbd'} · ${pointOfSail(m.twaAbs)}` },
    {
      label: 'TARGET',
      unit: '°',
      value: m.status.mode === 'free' ? 'Free' : String(m.status.target),
      color: m.trueColor,
      small: m.status.mode === 'free' ? 'Free leg' : m.status.onTarget ? `${m.status.mode} · on target` : `${m.status.mode} · ${m.status.offBy}° off`,
      testID: 'rose-target',
    },
    hasSpeed
      ? { label: 'AWA', unit: '°', value: String(Math.abs(m.awa)), color: '#64B5F6', small: `AWS ${m.aws} kn` }
      : { label: 'AWA', unit: '°', value: '—', small: 'needs boat speed' },
    { label: 'TWS', unit: 'kn', value: windSpeed.toFixed(1) },
    { label: 'TWD', unit: `°${ref}`, value: deg(twd) },
  ];
  const right: TileData[] = [
    ...(m.layTimes
      ? [{ label: 'LAYLINE', unit: 'hrs', value: `P ${hms(m.layTimes.portHours)}`, small: `S ${hms(m.layTimes.starboardHours)}`, testID: 'rose-layline-times' }]
      : [{ label: 'LAYLINES', unit: `°${ref}`, value: `${deg(lay.port)}/${deg(lay.starboard)}`, small: `${m.legMode} ${lay.angle}°` }]),
    ...(m.layTimes ? [{ label: 'TTW', unit: 'hrs', value: hms(m.layTimes.ttwHours) }] : []),
    ...(distanceToWaypoint !== undefined ? [{ label: 'DTW', unit: 'NM', value: distanceToWaypoint.toFixed(distanceToWaypoint < 10 ? 2 : 1) }] : []),
    ...(bearingToWaypoint !== undefined ? [{ label: 'WPT BRG', unit: `°${ref}`, value: deg(bearingToWaypoint), small: waypointName }] : []),
    { label: 'SOG', unit: 'kn', value: sog !== undefined ? sog.toFixed(1) : '—' },
    { label: 'COG', unit: `°${ref}`, value: m.cog !== undefined ? deg(m.cog) : '—' },
    ...(showCurrent ? [{ label: 'CURRENT', unit: 'kn', value: current!.drift.toFixed(1), small: `set ${deg(current!.set)}°${ref}` }] : []),
    ...(m.shifts ? [{ label: 'SHIFTS', unit: '°', value: `${m.shifts.left}/+${m.shifts.right}`, small: `around ${deg(m.shifts.mean)}°${ref}`, testID: 'rose-shifts' }] : []),
    ...(waveHeight !== undefined ? [{ label: 'WAVES', unit: 'm', value: waveHeight.toFixed(1), small: conditions }] : []),
    ...(sailName(sailRecommendation) ? [{ label: 'SAIL', value: sailName(sailRecommendation)!, small: `${sailRecommendation!.expectedSpeed.toFixed(1)} kn expected` }] : []),
  ];

  const wide = width >= WIDE;
  return (
    <View style={styles.container} testID="wind-rose" onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {wide ? (
        <View style={styles.wideRow}>
          <View style={styles.column}>{left.map((t) => <Tile key={t.label} t={t} />)}</View>
          {rose}
          <View style={styles.column}>{right.map((t) => <Tile key={t.label} t={t} />)}</View>
        </View>
      ) : (
        <>
          {rose}
          <View style={styles.grid}>
            {[...left, ...right].map((t) => (
              <View key={t.label} style={styles.gridCell}>
                <Tile t={t} />
              </View>
            ))}
          </View>
        </>
      )}
      <View style={styles.legend}>
        {[
          [ON_TARGET_COLOR, 'T on target'],
          [OFF_TARGET_COLOR, 'T off target / free leg'],
          [COLORS.apparent, 'A apparent'],
          [COLORS.port, 'Port layline / header'],
          [COLORS.starboard, 'Stbd layline / lift'],
          [COLORS.waypoint, 'Waypoint'],
          [COLORS.current, 'Current'],
          [COLORS.cog, 'COG'],
        ].map(([color, text]) => (
          <View key={text} style={styles.legendItem}>
            <View style={[styles.legendColor, { backgroundColor: color }]} />
            <Text style={styles.legendText}>{text}</Text>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { backgroundColor: '#111316', borderRadius: 8, padding: 8, marginTop: 12, borderWidth: 1, borderColor: '#E07B00' },
  wideRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 8 },
  column: { width: 130, gap: 4 },
  roseBox: { alignSelf: 'center', alignItems: 'center' },
  refBadge: { position: 'absolute', top: 2, right: 0, paddingHorizontal: 4 },
  refText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 14 },
  varText: { color: '#CFD8DC', fontSize: 11, alignSelf: 'flex-start', marginTop: 2 },
  simText: { position: 'absolute', top: 4, left: 0, color: '#CE93D8', fontSize: 10, fontWeight: 'bold', letterSpacing: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, marginHorizontal: -2 },
  gridCell: { width: '50%', padding: 2 },
  tile: { backgroundColor: '#1E2126', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1, borderColor: '#2C3036' },
  tileHead: { flexDirection: 'row', justifyContent: 'space-between' },
  tileLabel: { color: '#E0E0E0', fontSize: 10, fontWeight: 'bold' },
  tileUnit: { color: '#9E9E9E', fontSize: 10 },
  tileValue: { color: '#FFFFFF', fontSize: 24, fontWeight: 'bold', textAlign: 'right' },
  tileSmall: { color: '#B0BEC5', fontSize: 10, textAlign: 'right' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 8, gap: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendColor: { width: 10, height: 10, borderRadius: 5 },
  legendText: { fontSize: 9, color: '#B0BEC5' },
});

export default SailingRose;
