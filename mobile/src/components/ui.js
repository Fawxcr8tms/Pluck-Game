import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { icon as iconXml } from '../lib/art';
import { FONT, INK, PURPLE, useTheme } from '../lib/theme';

/** Any drawing from lib/art.js. Decorative, so screen readers skip it. */
export const Art = memo(function Art({ xml, width, height, style }) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={style}>
      <SvgXml xml={xml} width={width} height={height ?? width} />
    </View>
  );
});

export const Icon = ({ name, size = 24, color = INK, weight }) => <Art xml={iconXml(name, color, weight)} width={size} />;

export function Txt({ font = 'body', size = 15, color, style, ...rest }) {
  const t = useTheme();
  return <Text style={[{ fontFamily: FONT[font], fontSize: size, lineHeight: Math.round(size * 1.35), color: color ?? t.text }, style]} {...rest} />;
}

/** The house headline: starts thin, ends fat. */
export function Headline({ thin, fat, color = INK, fatColor = PURPLE, size = 32, style }) {
  return (
    <Text accessibilityRole="header" style={[{ fontFamily: FONT.thin, fontSize: size, lineHeight: Math.round(size * 1.12), letterSpacing: -0.6, color }, style]}>
      {thin}{thin && fat ? ' ' : ''}
      <Text style={{ fontFamily: FONT.fat, letterSpacing: 0, color: fatColor }}>{fat}</Text>
    </Text>
  );
}

export function Button({ label, icon, onPress, disabled, bg = INK, color = '#FFFFFF', small, big, style }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.btn, small && styles.small, big && styles.big, { backgroundColor: bg, opacity: disabled ? 0.45 : 1 }, pressed && styles.pressed, style]}
    >
      {icon && <Icon name={icon} color={color} size={small ? 18 : big ? 28 : 22} weight={2.4} />}
      <Text style={{ fontFamily: big ? FONT.fat : FONT.bold, fontSize: small ? 15 : big ? 21 : 17, color, textAlign: 'center', flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}

export function Ghost({ label, icon, onPress, color = INK, style }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.btn, styles.small, styles.ghost, { borderColor: color }, pressed && styles.pressed, style]}>
      {icon && <Icon name={icon} color={color} size={18} weight={2.4} />}
      <Text style={{ fontFamily: FONT.bold, fontSize: 15, color }}>{label}</Text>
    </Pressable>
  );
}

/** Speech bubble with one sharp corner, like the ones the stickers were hiding in. */
export const Bubble = ({ bg, style, children }) => <View style={[styles.bubble, { backgroundColor: bg }, style]}>{children}</View>;

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', gap: 10, minHeight: 56, borderRadius: 28, paddingHorizontal: 24, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  small: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 8, gap: 8 },
  big: { minHeight: 68, borderRadius: 34, gap: 12 },
  ghost: { borderWidth: 2 },
  pressed: { transform: [{ scale: 0.96 }] },
  bubble: { borderRadius: 26, borderBottomRightRadius: 4, padding: 16 },
});
