import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { INK, LIME, useTheme } from '../lib/theme';
import { Txt } from './ui';

export default function FilterBar({ options, value, onChange }) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.chip, { backgroundColor: active ? LIME : t.chip }]}
          >
            <Txt font="bold" size={14} color={active ? INK : t.text}>
              {o.label}
              {o.count != null ? `  ${o.count}` : ''}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, gap: 8, paddingVertical: 12 },
  chip: { borderRadius: 999, paddingHorizontal: 16, minHeight: 40, justifyContent: 'center' },
});
