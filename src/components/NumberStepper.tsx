// Scroll edit box (v3.1 #1): a number field with ▲ / ▼ buttons. On the web the mouse wheel
// over the field and the arrow keys also step the value. The value is always kept in range.
import { clampStep } from '../utils/numberStep';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

interface Props {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** Decimal places shown (e.g. 1 for 2.0) */
  decimals?: number;
  accessibilityLabel: string;
  testID?: string;
}

export { clampStep };

export default function NumberStepper({ value, onChange, min, max, step = 1, unit, decimals, accessibilityLabel, testID }: Props) {
  const fmt = (v: number) => (decimals === undefined ? String(v) : v.toFixed(decimals));
  const [text, setText] = useState(fmt(value));
  const inputRef = useRef<any>(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => setText(fmt(value)), [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (v: number) => {
    const next = clampStep(v, min, max, step, latest.current);
    setText(fmt(next));
    if (next !== latest.current) onChange(next);
  };

  // Mouse wheel over the field (web)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node: any = inputRef.current;
    if (!node?.addEventListener) return;
    const onWheel = (e: any) => {
      e.preventDefault();
      set(latest.current + (e.deltaY < 0 ? step : -step));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [min, max, step]);

  return (
    <View style={styles.row} testID={testID}>
      <TouchableOpacity
        style={[styles.btn, value <= min && styles.disabled]}
        onPress={() => set(value - step)}
        disabled={value <= min}
        accessibilityLabel={`Decrease ${accessibilityLabel}`}
      >
        <Text style={styles.btnText}>▼</Text>
      </TouchableOpacity>
      <TextInput
        ref={inputRef}
        style={styles.input}
        value={text}
        onChangeText={(t) => setText(t.replace(/[^0-9.]/g, ''))}
        onBlur={() => set(parseFloat(text))}
        onSubmitEditing={() => set(parseFloat(text))}
        onKeyPress={(e: any) => {
          if (e?.nativeEvent?.key === 'ArrowUp') set(value + step);
          if (e?.nativeEvent?.key === 'ArrowDown') set(value - step);
        }}
        keyboardType="numeric"
        accessibilityLabel={accessibilityLabel}
        testID={testID ? `${testID}-input` : undefined}
      />
      <TouchableOpacity
        style={[styles.btn, value >= max && styles.disabled]}
        onPress={() => set(value + step)}
        disabled={value >= max}
        accessibilityLabel={`Increase ${accessibilityLabel}`}
      >
        <Text style={styles.btnText}>▲</Text>
      </TouchableOpacity>
      {unit ? <Text style={styles.unit}>{unit}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  btn: { width: 30, height: 34, borderRadius: 6, backgroundColor: '#E8F0F8', alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  btnText: { color: '#0066CC', fontSize: 12, fontWeight: '700' },
  input: { width: 60, height: 34, borderWidth: 1, borderColor: '#CCC', borderRadius: 6, textAlign: 'center', fontSize: 14, backgroundColor: '#FFF' },
  unit: { fontSize: 13, color: '#555', marginLeft: 2 },
});
