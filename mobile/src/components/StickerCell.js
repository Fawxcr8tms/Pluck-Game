import { Image } from 'expo-image';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { INK, LIME, tileFor } from '../lib/theme';
import { Icon, Txt } from './ui';

function StickerCell({ sticker, size, onPress, onLongPress, selected }) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="imagebutton"
      accessibilityState={{ selected: Boolean(selected) }}
      accessibilityLabel={sticker.tags?.length ? `Sticker: ${sticker.tags.join(', ')}` : 'Sticker'}
      style={({ pressed }) => [
        styles.cell,
        { width: size, height: size, backgroundColor: tileFor(sticker.id ?? sticker.url) },
        selected && styles.selected,
        pressed && { transform: [{ scale: 0.94 }, { rotate: '-2deg' }] },
      ]}
    >
      <Image
        // Local file first (offline), then the thumbnail, then the full URL for raw candidates.
        source={{ uri: sticker.localUri ?? sticker.thumbUrl ?? sticker.url }}
        style={styles.img}
        contentFit="contain"
        transition={120}
        recyclingKey={sticker.id ?? sticker.url}
        autoplay
      />
      {sticker.favorite && (
        <View style={styles.fave}>
          <Icon name="heartFull" size={18} />
        </View>
      )}
      {selected && (
        <View style={styles.check}>
          <Icon name="check" size={16} color={LIME} weight={3} />
        </View>
      )}
      {sticker.animated && (
        <View style={styles.gif}>
          <Txt font="bold" size={11} color={LIME}>
            GIF
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cell: { margin: 5, borderRadius: 28, padding: 12, overflow: 'hidden' },
  selected: { borderWidth: 4, borderColor: INK, padding: 8 },
  img: { flex: 1 },
  fave: { position: 'absolute', top: 8, left: 9 },
  check: { position: 'absolute', top: 4, right: 4, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: INK },
  gif: { position: 'absolute', bottom: 8, right: 8, borderRadius: 999, paddingHorizontal: 8, backgroundColor: INK },
});

export default memo(StickerCell);
