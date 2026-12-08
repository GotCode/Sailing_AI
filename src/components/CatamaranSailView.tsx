// Lagoon 440 with its sails, seen from the port quarter at a high angle (v3.0 #10).
// Pick any sail configuration used by the polar; the one recommended for the wind on the
// Polar tab is marked.
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Polygon, Polyline, Line, Text as SvgText } from 'react-native-svg';
import { SailConfiguration } from '../types/sailing';
import {
  buildCatamaran,
  describeSails,
  FaceKind,
  matchPreset,
  PORT_AFT_HIGH,
  projectFaces,
  SAIL_PRESETS,
} from '../utils/catamaranView';
import { ButtonRow, GroupBox } from './InnerTabs';

const FILL: Record<FaceKind, { fill: string; stroke: string; opacity?: number }> = {
  water: { fill: '#D6EAF8', stroke: 'none' },
  hull: { fill: '#F4F6F7', stroke: '#5D6D7E' },
  'hull-side': { fill: '#FFFFFF', stroke: '#5D6D7E' },
  deck: { fill: '#E5E8E8', stroke: '#7F8C8D' },
  cabin: { fill: '#FDFEFE', stroke: '#5D6D7E' },
  window: { fill: '#2C3E50', stroke: '#2C3E50' },
  trampoline: { fill: '#566573', stroke: '#424949', opacity: 0.55 },
  mast: { fill: 'none', stroke: '#34495E' },
  stay: { fill: 'none', stroke: '#7F8C8D' },
  boom: { fill: 'none', stroke: '#34495E' },
  mainsail: { fill: '#FBFCFC', stroke: '#85929E', opacity: 0.95 },
  headsail: { fill: '#F8F9F9', stroke: '#85929E', opacity: 0.95 },
  stormJib: { fill: '#E67E22', stroke: '#A04000', opacity: 0.95 },
  codeZero: { fill: '#AED6F1', stroke: '#2874A6', opacity: 0.9 },
  gennaker: { fill: '#F5B041', stroke: '#B9770E', opacity: 0.9 },
  spinnaker: { fill: '#EC7063', stroke: '#943126', opacity: 0.9 },
};

interface Props {
  /** Configuration recommended for the current wind (marked in the list) */
  recommended?: SailConfiguration;
  windSpeed?: number;
  twa?: number;
}

const W = 340;
const H = 320;

export default function CatamaranSailView({ recommended, windSpeed, twa }: Props) {
  const recommendedPreset = recommended ? matchPreset(recommended) : null;
  const [selected, setSelected] = useState<string>(recommendedPreset?.id ?? SAIL_PRESETS[0].id);
  const preset = SAIL_PRESETS.find((p) => p.id === selected) ?? SAIL_PRESETS[0];
  const showingRecommended = selected === 'recommended' && recommended;
  const config = showingRecommended ? recommended! : preset.config;

  // Sails eased further off the wind; port-quarter view shows them set to starboard
  const sheet = twa === undefined ? 18 : Math.min(70, Math.max(10, (twa - 30) * 0.45));
  const faces = useMemo(() => projectFaces(buildCatamaran(config, sheet), PORT_AFT_HIGH, W, H, 12), [config, sheet]);

  return (
    <GroupBox title="Lagoon 440 sail plan · port quarter, high angle">
      <ButtonRow>
        {recommended && !recommendedPreset ? (
          <TouchableOpacity
            style={[styles.chip, selected === 'recommended' && styles.chipOn]}
            onPress={() => setSelected('recommended')}
            accessibilityLabel="Show the recommended sails"
          >
            <Text style={[styles.chipText, selected === 'recommended' && styles.chipTextOn]}>★ Recommended</Text>
          </TouchableOpacity>
        ) : null}
        {SAIL_PRESETS.map((p) => {
          const on = p.id === selected;
          const rec = recommendedPreset?.id === p.id;
          return (
            <TouchableOpacity
              key={p.id}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => setSelected(p.id)}
              accessibilityLabel={`Show ${p.label}${rec ? ' (recommended)' : ''}`}
              testID={`sail-preset-${p.id}`}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {rec ? '★ ' : ''}
                {p.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ButtonRow>

      <View style={styles.canvas} accessibilityLabel={`Drawing of the Lagoon 440 with ${describeSails(config)}`}>
        <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
          {faces.map((f, i) => {
            const style = FILL[f.kind];
            const pts = f.points.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
            if (f.line) {
              return (
                <Polyline
                  key={i}
                  points={pts}
                  fill="none"
                  stroke={style.stroke}
                  strokeWidth={f.kind === 'mast' ? 2.8 : f.kind === 'boom' ? 2.2 : 0.9}
                  strokeLinecap="round"
                />
              );
            }
            return (
              <Polygon
                key={i}
                points={pts}
                fill={style.fill}
                fillOpacity={style.opacity ?? 1}
                stroke={style.stroke}
                strokeWidth={0.8}
                strokeLinejoin="round"
              />
            );
          })}
          {/* Bow direction hint */}
          <Line x1={W - 70} y1={20} x2={W - 30} y2={12} stroke="#2E86C1" strokeWidth={1.5} />
          <SvgText x={W - 72} y={34} fontSize={10} fill="#2E86C1">
            bow →
          </SvgText>
        </Svg>
      </View>

      <Text style={styles.caption}>
        {showingRecommended ? 'Recommended' : preset.label}: {describeSails(config)}
      </Text>
      {!showingRecommended ? <Text style={styles.use}>Typical use: {preset.use}</Text> : null}
      {recommended ? (
        <Text style={styles.use}>
          ★ Recommended for {windSpeed ?? '–'} kts at {twa ?? '–'}° TWA: {describeSails(recommended)}
        </Text>
      ) : null}
    </GroupBox>
  );
}

const styles = StyleSheet.create({
  chip: { borderWidth: 1, borderColor: '#B0C4DE', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#F4F8FC' },
  chipOn: { backgroundColor: '#0066CC', borderColor: '#0066CC' },
  chipText: { fontSize: 12, color: '#0066CC', fontWeight: '600' },
  chipTextOn: { color: '#FFF' },
  canvas: { marginTop: 10, backgroundColor: '#EBF5FB', borderRadius: 8, overflow: 'hidden', alignItems: 'center' },
  caption: { marginTop: 8, fontSize: 14, fontWeight: '700', color: '#1F3A5F' },
  use: { fontSize: 12, color: '#555', marginTop: 2 },
});
