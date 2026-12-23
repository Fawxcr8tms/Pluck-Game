import * as ImagePicker from 'expo-image-picker';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FilterBar from '../components/FilterBar';
import HowTo from '../components/HowTo';
import StickerCell from '../components/StickerCell';
import { Art, Bubble, Button, Icon, Txt } from '../components/ui';
import { useLiveCatch } from '../hooks/useLiveCatch';
import { river, wordmark } from '../lib/art';
import { CORAL, FONT, GREEN, INK, LIME, PLATFORM_LABEL, PURPLE, useTheme } from '../lib/theme';
import { canGoLive, canScan, startLive } from '../native/stickerCatcher';
import { currentPack, sendPackToWhatsApp, whatsappErrorMessage, WHATSAPP_LIMITS } from '../native/stickerExport';
import { useVault } from '../state/VaultContext';

const COLUMNS = 3;
const RIVER_H = 236; // the scene is drawn on a 390 x 236 grid
const WORDMARK = wordmark();
const RIVER = river(RIVER_H);
const ROOMY = 6; // with more stickers than this, searching and filtering start to earn their space

export default function VaultScreen({ navigation }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { stickers, ready, syncError, ensureLocalFile } = useVault();
  const caught = useLiveCatch();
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

  const roomy = stickers.length > ROOMY;
  const visible = useMemo(() => {
    if (!roomy) return stickers;
    const q = search.trim().toLowerCase();
    return stickers.filter((s) => {
      if (filter === 'fav' && !s.favorite) return false;
      if (filter !== 'all' && filter !== 'fav' && s.sourcePlatform !== filter) return false;
      if (q && !s.tags?.some((tag) => tag.includes(q))) return false;
      return true;
    });
  }, [stickers, roomy, filter, search]);

  const cellSize = (width - 22) / COLUMNS - 10;

  const packs = [currentPack(stickers), currentPack(stickers, true)].filter((p) => p.stickers.length);
  const [sending, setSending] = useState(false);

  // The main job: a screen recording of TikTok comments in, every sticker in it out.
  const chooseRecording = async () => {
    if (!canScan) return Alert.alert('iPhone app only', 'Finding stickers in a recording needs the installed STYX app.');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], videoExportPreset: ImagePicker.VideoExportPreset.Passthrough });
    if (!res.canceled && res.assets?.[0]?.uri) navigation.navigate('Catch', { uri: res.assets[0].uri });
  };

  // The other way: STYX watches the screen while you scroll. iOS asks before it starts.
  const goLive = () =>
    Alert.alert(
      'Catch them live',
      'Tap "Start Broadcast", then open the comments on TikTok and pause on any sticker for a second or two. STYX grabs it, moving ones too. When you\'re done, come back here and stop the red recording pill.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start', onPress: startLive },
      ],
    );

  const sendPack = async (p) => {
    setSending(true);
    try {
      await sendPackToWhatsApp(p, ensureLocalFile);
    } catch (e) {
      Alert.alert('WhatsApp', whatsappErrorMessage(e, p));
    } finally {
      setSending(false);
    }
  };

  // Everything above the grid scrolls away with it, so the stickers get the whole screen.
  const header = (
    <View style={styles.header}>
      <View style={[styles.hero, { paddingTop: insets.top + 10 }]}>
        <Art xml={RIVER} width={width} height={(width * RIVER_H) / 390} style={styles.river} />
        <View accessible accessibilityRole="header" accessibilityLabel="STYX">
          <Art xml={WORDMARK} width={168} height={71} />
        </View>
        <Txt font="bold" size={16} color={INK} style={styles.tagline}>
          {stickers.length ? `${stickers.length} sticker${stickers.length === 1 ? '' : 's'}\nferried over` : 'TikTok stickers,\nto WhatsApp'}
        </Txt>
      </View>

      {ready && <HowTo short={stickers.length > 0} onLive={canGoLive ? goLive : null} />}

      {caught > 0 && (
        <Pressable onPress={() => navigation.navigate('Catch')} accessibilityRole="button">
          <Bubble bg={CORAL} style={[styles.card, styles.row]}>
            <Txt font="fat" size={18} color={INK} style={{ flex: 1 }} accessibilityLiveRegion="polite">
              {caught} sticker{caught === 1 ? '' : 's'} caught live
            </Txt>
            <Txt font="bold" size={16} color={INK}>
              Pick yours
            </Txt>
          </Bubble>
        </Pressable>
      )}

      {packs.map((p) => {
        const full = !p.missing;
        const ink = full ? INK : t.text;
        return (
          <Bubble key={p.identifier} bg={full ? GREEN : t.card} style={[styles.card, styles.row]}>
            <View style={{ flex: 1 }}>
              <Txt font="fat" size={18} color={ink}>
                {p.name} for WhatsApp
              </Txt>
              <Txt size={14} color={full ? INK : t.muted}>
                {full ? `${p.stickers.length} stickers on board` : `${p.missing} more to unlock`}
              </Txt>
            </View>
            {full ? (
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

      {roomy && (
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
          ready && stickers.length > 0 ? (
            <View style={styles.empty}>
              <Txt font="fat" size={22} style={styles.center}>
                Nothing matches that.
              </Txt>
              <Txt size={16} color={t.muted} style={styles.center}>
                Try another tag or filter.
              </Txt>
            </View>
          ) : null
        }
      />

      <View style={[styles.dock, { bottom: insets.bottom + 12 }]} pointerEvents="box-none">
        <Button big label="Choose a recording" icon="video" onPress={chooseRecording} bg={PURPLE} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingBottom: 8 },
  hero: { backgroundColor: LIME, paddingHorizontal: 20, paddingBottom: 78, overflow: 'hidden' },
  river: { position: 'absolute', right: 0, bottom: 0 },
  tagline: { marginTop: 4 },
  card: { marginHorizontal: 16, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  seats: { flexDirection: 'row', gap: 6 },
  seat: { width: 24, height: 24, borderRadius: 12, borderWidth: 2.5 },
  search: { marginHorizontal: 16, marginTop: 12, borderRadius: 24, paddingHorizontal: 20, minHeight: 48, fontSize: 16, fontFamily: FONT.body },
  sync: { paddingHorizontal: 20, paddingBottom: 6 },
  gridRow: { paddingHorizontal: 11 },
  empty: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 28, gap: 8 },
  center: { textAlign: 'center' },
  dock: { position: 'absolute', left: 16, right: 16 },
});
