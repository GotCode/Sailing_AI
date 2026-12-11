/**
 * A compact drop-down select (v3.1.4): one field showing the chosen option; tap it to open the
 * list, tap an option to choose it and close the list. The list opens in place (no overlay), so
 * it works inside modals and scroll views on phones and the web, with no extra library.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

export interface DropdownOption {
  id: string;
  label: string;
}

interface Props {
  options: DropdownOption[];
  value: string | null | undefined;
  onChange: (id: string) => void;
  placeholder?: string;
  /** Accessibility label of the field, e.g. "Sail configuration" */
  label?: string;
  testID?: string;
}

/** The label shown in the closed field */
export function dropdownLabel(options: DropdownOption[], value: string | null | undefined, placeholder = 'Select…'): string {
  return options.find((o) => o.id === value)?.label ?? placeholder;
}

export default function DropdownSelect({ options, value, onChange, placeholder = 'Select…', label, testID }: Props) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.id === value);
  return (
    <View>
      <TouchableOpacity
        style={[styles.field, open && styles.fieldOpen]}
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={`${label ?? 'Select'}: ${chosen?.label ?? 'none'}`}
        accessibilityState={{ expanded: open }}
        testID={testID}
      >
        <Text style={[styles.value, !chosen && styles.placeholder]} numberOfLines={1}>
          {dropdownLabel(options, value, placeholder)}
        </Text>
        <Text style={styles.chevron}>{open ? '▴' : '▾'}</Text>
      </TouchableOpacity>
      {open ? (
        <View style={styles.list} testID={testID ? `${testID}-list` : undefined}>
          {options.map((o) => {
            const selected = o.id === value;
            return (
              <TouchableOpacity
                key={o.id}
                style={[styles.option, selected && styles.optionSelected]}
                onPress={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                testID={testID ? `${testID}-option-${o.id}` : undefined}
              >
                <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{o.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#BBB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFF',
  },
  fieldOpen: {
    borderColor: '#0066CC',
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  value: {
    flex: 1,
    fontSize: 14,
    color: '#333',
  },
  placeholder: {
    color: '#999',
  },
  chevron: {
    fontSize: 14,
    color: '#0066CC',
    marginLeft: 8,
  },
  list: {
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: '#0066CC',
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    backgroundColor: '#FFF',
    overflow: 'hidden',
  },
  option: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E0E0E0',
  },
  optionSelected: {
    backgroundColor: '#E3F2FD',
  },
  optionText: {
    fontSize: 14,
    color: '#333',
  },
  optionTextSelected: {
    color: '#0066CC',
    fontWeight: '700',
  },
});
