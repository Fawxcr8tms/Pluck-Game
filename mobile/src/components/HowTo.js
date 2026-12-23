import { Pressable, StyleSheet, View } from 'react-native';
import { blob } from '../lib/art';
import { CORAL, INK, PINK, useTheme, YELLOW } from '../lib/theme';
import { Art, Bubble, Ghost, Txt } from './ui';

const STEPS = [
  { art: blob(PINK), title: 'Record your screen', short: 'Record TikTok comments', text: 'Open Control Centre, tap the round record button, then open TikTok comments in light mode.' },
  { art: blob(YELLOW), title: 'Pause on the good ones', short: 'Pause 2 seconds per sticker', text: 'Two seconds per sticker. Let the moving ones play.' },
  { art: blob(CORAL), title: 'Choose the recording here', short: 'Choose the recording', text: 'STYX cuts out every sticker it sees, moving ones too.' },
];

function Step({ art, n, size }) {
  return (
    <View style={{ width: size, height: size }}>
      <Art xml={art} width={size} />
      <View style={styles.number}>
        <Txt font="fat" size={size * 0.44} color={INK}>
          {n}
        </Txt>
      </View>
    </View>
  );
}

/** What to do in STYX. Spelled out while the vault is empty; one line of reminders (`short`) after that. */
export default function HowTo({ short, onLive }) {
  const t = useTheme();
  if (short)
    return (
      <View>
        <View style={styles.strip}>
          {STEPS.map((s, i) => (
            <View key={s.title} style={styles.column}>
              <Step art={s.art} n={i + 1} size={38} />
              <Txt font="bold" size={13} style={styles.center}>
                {s.short}
              </Txt>
            </View>
          ))}
        </View>
        {onLive && (
          <Pressable onPress={onLive} hitSlop={8} accessibilityRole="button" style={styles.link}>
            <Txt font="bold" size={14} color={t.accent}>
              Or catch them live
            </Txt>
          </Pressable>
        )}
      </View>
    );
  return (
    <Bubble bg={t.card} style={styles.card}>
      <Txt font="fat" size={24} accessibilityRole="header">
        How to catch a sticker
      </Txt>
      {STEPS.map((s, i) => (
        <View key={s.title} style={styles.row}>
          <Step art={s.art} n={i + 1} size={52} />
          <View style={{ flex: 1 }}>
            <Txt font="bold" size={17}>
              {s.title}
            </Txt>
            <Txt size={15} color={t.muted}>
              {s.text}
            </Txt>
          </View>
        </View>
      ))}
      {onLive && <Ghost label="Or catch them live" icon="live" onPress={onLive} color={t.text} style={styles.live} />}
    </Bubble>
  );
}

const styles = StyleSheet.create({
  number: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  strip: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 16 },
  column: { flex: 1, alignItems: 'center', gap: 6 },
  center: { textAlign: 'center' },
  link: { alignSelf: 'center', paddingVertical: 8 },
  card: { marginHorizontal: 16, marginTop: 16, gap: 14, padding: 20 },
  row: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  live: { alignSelf: 'flex-start' },
});
