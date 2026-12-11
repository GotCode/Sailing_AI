// Lagoon 440 sail plan (v3.0 #10; v3.1.4: drawn on the owner's Lagoon 440 profile drawing, side
// view, bow to the right). Pick any sail configuration used by the polar; the one recommended for
// the wind on the Polar tab is marked.
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { G, Image as SvgImage, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { SailConfiguration } from '../types/sailing';
import { describeSails, matchPreset, SAIL_PRESETS } from '../utils/catamaranView';
import { PROFILE, PROFILE_VIEW, profileSails, ProfileSailKind, RIG } from '../utils/sailProfile';
import { ButtonRow, GroupBox } from './InnerTabs';

/** The owner's Lagoon 440 drawing: hull, cabin and hardtop (its own sails removed) */
const PROFILE_IMAGE = require('../../assets/lagoon440-profile.png');

const FILL: Record<ProfileSailKind, { fill: string; stroke: string; opacity?: number }> = {
  mainsail: { fill: '#FBFCFC', stroke: '#5D6D7E', opacity: 0.95 },
  headsail: { fill: '#E5E8E8', stroke: '#5D6D7E', opacity: 0.9 },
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

const H = 360;

export default function CatamaranSailView({ recommended, windSpeed, twa }: Props) {
  const recommendedPreset = recommended ? matchPreset(recommended) : null;
  const [selected, setSelected] = useState<string>(recommendedPreset?.id ?? SAIL_PRESETS[0].id);
  const preset = SAIL_PRESETS.find((p) => p.id === selected) ?? SAIL_PRESETS[0];
  const showingRecommended = selected === 'recommended' && recommended;
  const config = showingRecommended ? recommended! : preset.config;

  const sails = profileSails(config);

  return (
    <GroupBox title="Lagoon 440 sail plan · side view">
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
        <Svg width="100%" height={H} viewBox={`0 0 ${PROFILE_VIEW.width} ${PROFILE_VIEW.height}`}>
          {/* Sea */}
          <Rect x={0} y={452} width={PROFILE_VIEW.width} height={PROFILE_VIEW.height - 452} fill="#D6EAF8" />
          {/* The owner's Lagoon 440 drawing */}
          <SvgImage href={PROFILE_IMAGE} x={0} y={0} width={PROFILE.width} height={PROFILE.height} testID="sail-plan-outline" />
          {/* Rig on the drawing's positions */}
          <Line x1={RIG.shroudTop[0]} y1={RIG.shroudTop[1]} x2={RIG.shroudFoot[0]} y2={RIG.shroudFoot[1]} stroke="#7F8C8D" strokeWidth={0.8} />
          <Line x1={RIG.forestayTop[0]} y1={RIG.forestayTop[1]} x2={RIG.tack[0]} y2={RIG.tack[1]} stroke="#7F8C8D" strokeWidth={0.9} />
          {/* Sails of the chosen configuration */}
          <G testID="sail-plan-sails">
            {sails.map((sl) => {
              const st = FILL[sl.kind];
              return <Path key={sl.kind} d={sl.d} fill={st.fill} fillOpacity={st.opacity ?? 1} stroke={st.stroke} strokeWidth={1} strokeLinejoin="round" testID={`sail-plan-${sl.kind}`} />;
            })}
          </G>
          <Line x1={RIG.masthead[0]} y1={RIG.masthead[1]} x2={RIG.mastFoot[0]} y2={RIG.mastFoot[1]} stroke="#34495E" strokeWidth={2.6} strokeLinecap="round" />
          <Line x1={RIG.gooseneck[0]} y1={RIG.gooseneck[1]} x2={RIG.boomEnd[0]} y2={RIG.boomEnd[1]} stroke="#34495E" strokeWidth={2.4} strokeLinecap="round" />
          {/* Bow direction hint */}
          <Line x1={PROFILE_VIEW.width - 52} y1={470} x2={PROFILE_VIEW.width - 12} y2={470} stroke="#2E86C1" strokeWidth={1.5} />
          <SvgText x={PROFILE_VIEW.width - 52} y={464} fontSize={11} fill="#2E86C1">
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
