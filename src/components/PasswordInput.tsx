// Password field with an eye button that shows the password as text so it can be checked
// before signing in (v3.0 #1).
import React, { useState } from 'react';
import { StyleProp, StyleSheet, TextInput, TextInputProps, TextStyle, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

interface Props extends Omit<TextInputProps, 'secureTextEntry' | 'style'> {
  /** Style of the text box (border, padding, font): the eye button sits inside it on the right */
  inputStyle?: StyleProp<TextStyle>;
}

export function EyeIcon({ crossed, color = '#555', size = 22 }: { crossed: boolean; color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M1.5 12 C4 6.5 8 4.5 12 4.5 C16 4.5 20 6.5 22.5 12 C20 17.5 16 19.5 12 19.5 C8 19.5 4 17.5 1.5 12 Z"
        stroke={color}
        strokeWidth={1.8}
        fill="none"
      />
      <Circle cx={12} cy={12} r={3.6} stroke={color} strokeWidth={1.8} fill="none" />
      {crossed ? <Line x1={3} y1={21} x2={21} y2={3} stroke={color} strokeWidth={2} strokeLinecap="round" /> : null}
    </Svg>
  );
}

export default function PasswordInput({ inputStyle, editable, ...rest }: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.wrap}>
      <TextInput
        {...rest}
        editable={editable}
        style={[inputStyle, styles.input]}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <TouchableOpacity
        style={styles.eye}
        onPress={() => setVisible((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide password' : 'Show password'}
        accessibilityHint="Shows the password as text so you can check it"
        testID="password-visibility-toggle"
      >
        <EyeIcon crossed={visible} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative', justifyContent: 'center' },
  // Room on the right for the eye button
  input: { paddingRight: 46 },
  eye: {
    position: 'absolute',
    right: 6,
    top: 0,
    bottom: 0,
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
