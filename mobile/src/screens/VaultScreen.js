import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FilterBar from '../components/FilterBar';
import StickerCell from '../components/StickerCell';
import { Art, Bubble, Button, Icon, Txt } from '../components/ui';
import { useClipboardLink } from '../hooks/useClipboardLink';
import { useLiveCapture } from '../hooks/useLiveCapture';
import { blob, faceSticker, river, wordmark } from '../lib/art';
import { CORAL, FONT, GREEN, INK, LIME, PINK, PLATFORM_LABEL, PURPLE, useTheme, YELLOW } from '../lib/theme';
import { currentPack, sendPackToWhatsApp, whatsappErrorMessage, WHATSAPP_LIMITS } from '../native/stickerExport';
import { writeTempImage } from '../services/localStore';
import { useVault } from '../state/VaultContext';

const COLUMNS = 3;
const RIVER_H = 236; // the scene is drawn on a 390 x 236 grid
const WORDMARK = wordmark();
const RIVER = river(RIVER_H);
const FAB = blob(PURPLE);
const EMPTY = faceSticker(PINK);

export default function VaultScreen({ navigation }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { stickers, ready, syncError, ensureLocalFile, addLocal } = useVault();
  const live = useLiveCapture(addLocal);
  const clip = useClipboardLink();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  const filters = useMemo(() => {
    const counts = {};
    for (const s of stickers) counts[s.sourcePlatform] = (counts[s.sourcePlatform] ?? 0) + 1;
    return [
      { key: 'all', label: 'All', count: stickers.length },
      { key: 'fav', label: 'Faves', count: stickers.filter((s) => s.favorite).length },
      ...Object.keys(counts).sort().map((p) => ({ key: p, label: PLATFORM_LABEL[p] ?? p, count: counts[p] })),
    ];
  }, [stickers]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stickers.filter((s) => {
      if (filter === 'fav' && !s.favorite) return false;
      if (filter !== 'all' && filter !== 'fav' && s.sourcePlatform !== filter) return false;
      if (q && !s.tags?.some((tag) => tag.includes(q))) return false;
      return true;
    });
  }, [stickers, filter, search]);

  const cellSize = (width - 22) / COLUMNS - 10;

  const pack = currentPack(stickers);
  const movingPack = currentPack(stickers, true);
  const [sending, setSending] = useState(false);

  // Live capture: iOS asks to start a screen broadcast to STYX; then go to TikTok and open stickers.
  const startLive = () =>
    Alert.alert(
      'Live capture',
      'Tap "Start Broadcast", then open TikTok and tap any sticker in the comments so its preview pops up. STYX grabs it, moving ones too. When you\'re done, come back here and stop the red recording pill.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start', onPress: live.start },
      ],
    );

  // Main flow: screenshot of a comment -> tap the sticker -> cut out.
  const fromScreenshot = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (!res.canceled && res.assets?.[0]?.uri) navigation.navigate('Cutout', { uri: res.assets[0].uri });
  };

  // iOS trick: long-press a sticker in Photos -> "Copy" (Lift Subject) -> paste here.
  const fromPaste = async () => {
    const img = (await Clipboard.hasImageAsync()) ? await Clipboard.getImageAsync({ format: 'png' }) : null;
    if (!img?.data) return Alert.alert('Nothing to paste', 'Copy a sticker or image first, then tap Paste.');
    navigation.navigate('Cutout', { uri: writeTempImage(img.data) });
  };

  const sendPack = async (p = pack) => {
    setSending(true);
    try {
      await sendPackToWhatsApp(p, ensureLocalFile);
    } catch (e) {
      Alert.alert('WhatsApp', whatsappErrorMessage(e, p));
    } finally {
      setSending(false);
    }
  };

  const importFromClipboard = async () => {
    const url = await clip.takeLink();
    navigation.navigate('Import', { url });
  };

  const liveNote =
    live.importing > 0
      ? `Making ${live.importing} sticker${live.importing === 1 ? '' : 's'} from your capture…`
      : live.lastBatch && Date.now() - live.lastBatch.at < 15000
        ? `${live.lastBatch.count} new sticker${live.lastBatch.count === 1 ? '' : 's'} from TikTok`
        : null;

  // Everything above the grid scrolls away with it, so the stickers get the whole screen.
  const header = (
    <View>
      <View style={[styles.hero, { paddingTop: insets.top + 10 }]}>
        <Art xml={RIVER} width={width} height={(width * RIVER_H) / 390} style={styles.river} />
        <View accessible accessibilityRole="header" accessibilityLabel="STYX">
          <Art xml={WORDMARK} width={168} height={71} />
        </View>
        <Txt font="bold" size={16} color={INK} style={styles.tagline}>
          {stickers.length ? `${stickers.length} sticker${stickers.length === 1 ? '' : 's'}\nferried over` : 'No stickers\naboard yet'}
        </Txt>
      </View>

      <View style={styles.actions}>
        {live.available && <Action label="Live" icon="live" bg={CORAL} onPress={startLive} />}
        <Action label="Screenshot" icon="shot" bg={PINK} onPress={fromScreenshot} />
        <Action label="Paste" icon="paste" bg={YELLOW} onPress={fromPaste} />
        <Action label="Link" icon="link" bg={PURPLE} color="#FFFFFF" onPress={() => navigation.navigate('Import', {})} />
      </View>

      {clip.hasLink && (
        <Pressable onPress={importFromClipboard} accessibilityRole="button">
          <Bubble bg={PINK} style={[styles.card, styles.row]}>
            <Txt font="bold" size={16} color={INK} style={{ flex: 1 }}>
              Copied a link? Tap to fetch its stickers
            </Txt>
            <Pressable onPress={clip.dismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Dismiss">
              <Icon name="close" size={22} />
            </Pressable>
          </Bubble>
        </Pressable>
      )}

      {liveNote && (
        <Bubble bg={CORAL} style={styles.card}>
          <Txt font="bold" size={16} color={INK} accessibilityLiveRegion="polite">
            {liveNote}
          </Txt>
        </Bubble>
      )}

      {[pack, ...(movingPack.stickers.length ? [movingPack] : [])].map((p) => {
        const ready = !p.missing;
        const ink = ready ? INK : t.text;
        return (
          <Bubble key={p.identifier} bg={ready ? GREEN : t.card} style={[styles.card, styles.row]}>
            <View style={{ flex: 1 }}>
              <Txt font="fat" size={18} color={ink}>
                {p.name} for WhatsApp
              </Txt>
              <Txt size={14} color={ready ? INK : t.muted}>
                {ready ? `${p.stickers.length} stickers on board` : `${p.missing} more to unlock`}
              </Txt>
            </View>
            {ready ? (
              <Button small label={sending ? 'Sending…' : 'Send'} onPress={() => sendPack(p)} disabled={sending} bg={INK} color={LIME} />
            ) : (
              <View style={styles.seats} accessibilityLabel={`${p.stickers.length} of ${WHATSAPP_LIMITS.min}`}>
                {Array.from({ length: WHATSAPP_LIMITS.min }, (_, i) => (
                  <View key={i} style={[styles.seat, { borderColor: i < p.stickers.length ? GREEN : t.border }, i < p.stickers.length && { backgroundColor: GREEN }]} />
                ))}
              </View>
            )}
          </Bubble>
        );
      })}

      {stickers.length > 0 && (
        <>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search tags: cat, mood, lol"
            placeholderTextColor={t.muted}
            autoCapitalize="none"
            style={[styles.search, { backgroundColor: t.card, color: t.text }]}
          />
          <FilterBar options={filters} value={filter} onChange={setFilter} />
        </>
      )}
      {syncError && (
        <Txt size={13} color={t.muted} style={styles.sync}>
          Offline: showing your saved copy.
        </Txt>
      )}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <FlatList
        data={visible}
        keyExtractor={(s) => s.id}
        numColumns={COLUMNS}
        ListHeaderComponent={header}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        initialNumToRender={24}
        windowSize={7}
        renderItem={({ item }) => (
          <StickerCell sticker={item} size={cellSize} onPress={() => navigation.navigate('StickerDetail', { id: item.id })} />
        )}
        ListEmptyComponent={
          ready && (
            <View style={styles.empty}>
              <Art xml={EMPTY} width={124} style={{ transform: [{ rotate: '-8deg' }] }} />
              <Txt font="fat" size={22} style={styles.center}>
                {stickers.length ? 'Nothing matches that.' : 'Emptier than a comment section at 4am.'}
              </Txt>
              <Txt size={16} color={t.muted} style={styles.center}>
                {stickers.length
                  ? 'Try another tag or filter.'
                  : 'Screenshot a comment with a sticker in it, share it to STYX, then tap the sticker. Three of them unlock WhatsApp.'}
              </Txt>
            </View>
          )
        }
      />

      <Pressable
        onPress={fromScreenshot}
        accessibilityRole="button"
        accessibilityLabel="Cut a sticker from a screenshot"
        style={({ pressed }) => [styles.fab, { bottom: insets.bottom + 14 }, pressed && { transform: [{ rotate: '20deg' }] }]}
      >
        <Art xml={FAB} width={80} />
        <View style={styles.fabPlus}>
          <Icon name="plus" size={32} color="#FFFFFF" weight={3} />
        </View>
      </Pressable>
    </View>
  );
}

function Action({ label, icon, bg, color = INK, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, { backgroundColor: bg }, pressed && { transform: [{ scale: 0.94 }, { rotate: '-2deg' }] }]}
    >
      <Icon name={icon} size={30} color={color} />
      <Txt font="bold" size={13} color={color} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  hero: { backgroundColor: LIME, paddingHorizontal: 20, paddingBottom: 78, overflow: 'hidden' },
  river: { position: 'absolute', right: 0, bottom: 0 },
  tagline: { marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 16 },
  action: { flex: 1, height: 88, borderRadius: 26, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', gap: 4 },
  card: { marginHorizontal: 16, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  seats: { flexDirection: 'row', gap: 6 },
  seat: { width: 24, height: 24, borderRadius: 12, borderWidth: 2.5 },
  search: { marginHorizontal: 16, marginTop: 12, borderRadius: 24, paddingHorizontal: 20, minHeight: 48, fontSize: 16, fontFamily: FONT.body },
  sync: { paddingHorizontal: 20, paddingBottom: 6 },
  gridRow: { paddingHorizontal: 11 },
  empty: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 36, gap: 10 },
  center: { textAlign: 'center' },
  fab: { position: 'absolute', right: 14, width: 80, height: 80 },
  fabPlus: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
