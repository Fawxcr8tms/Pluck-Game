import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import StickerCell from '../components/StickerCell';
import { Art, Bubble, Button, Ghost, Headline, Txt } from '../components/ui';
import { sparkles } from '../lib/art';
import { CORAL, INK, LIME, useTheme, YELLOW } from '../lib/theme';
import { buildSticker, liveCaptures, onLiveCapture, removeLiveCapture, scanRecording, stopScan } from '../native/stickerCatcher';
import { useVault } from '../state/VaultContext';

const SPARKLES = sparkles(INK);

const NOTHING = {
  wide: "This video is wider than it is tall. STYX looks for TikTok's phone layout, so record with the iPhone upright.",
  nopanel: "STYX never saw TikTok's white comment panel. Is the recording in light mode, with the comments open?",
  nosticker: "STYX saw TikTok's white panel, but no stickers on it.",
  partial: 'Stickers went by, but none stayed fully in view for about a second. Pause on one, or tap it open.',
};

/**
 * Pick the keepers from what STYX caught on TikTok.
 *   { uri }  a saved screen recording: scan it first
 *   no uri   what Live capture brought back; more can arrive while this is open
 */
export default function CatchScreen({ route, navigation }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { addLocal } = useVault();
  const uri = route.params?.uri;
  const live = !uri;
  const [state, setState] = useState(live ? { phase: 'ready' } : { phase: 'scanning', progress: 0, found: 0 }); // scanning | ready | saving
  const [items, setItems] = useState([]); // captures, plus `sticker` once its file is built
  const [skipped, setSkipped] = useState(new Set());
  const builds = useRef(new Map()); // capture id -> promise of { uri, animated }
  const open = useRef(true);

  const show = useCallback((captures) => {
    const usable = captures.filter((c) => c.frames.length);
    for (const c of usable) {
      if (builds.current.has(c.id)) continue;
      const job = buildSticker(c);
      builds.current.set(c.id, job);
      job.then((sticker) => open.current && setItems((cur) => cur.map((x) => (x.id === c.id ? { ...x, sticker } : x))));
    }
    setItems((cur) => {
      const known = new Map(cur.map((x) => [x.id, x]));
      return usable.map((c) => known.get(c.id) ?? c);
    });
  }, []);

  useEffect(() => {
    open.current = true;
    if (live) {
      show(liveCaptures());
      const sub = onLiveCapture(() => show(liveCaptures()));
      return () => {
        open.current = false;
        sub?.remove();
      };
    }
    scanRecording(uri, ({ progress, found }) => open.current && setState((s) => (s.phase === 'scanning' ? { ...s, progress, found } : s))).then(
      ({ reason, captures }) => {
        if (!open.current) return;
        show(captures);
        setState({ phase: 'ready', reason });
        Haptics.notificationAsync(captures.length ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
      },
      (e) => open.current && setState({ phase: 'ready', error: e.message }),
    ).finally(() => {
      // The picker made its own copy of the video, and those are big.
      if (uri.startsWith(Paths.cache.uri)) {
        const copy = new File(uri);
        if (copy.exists) copy.delete();
      }
    });
    return () => {
      open.current = false;
      stopScan();
    };
  }, [uri, live, show]);

  const toggle = (id) => {
    Haptics.selectionAsync();
    setSkipped((cur) => {
      const next = new Set(cur);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const keepers = items.filter((c) => !skipped.has(c.id));

  const save = async () => {
    setState((s) => ({ ...s, phase: 'saving', done: 0 }));
    try {
      for (const [i, c] of keepers.entries()) {
        const { uri: file, animated } = await builds.current.get(c.id);
        await addLocal({ uri: file, animated, sourcePlatform: c.source });
        if (live) removeLiveCapture(c.id); // one by one, so a failure halfway never saves anything twice
        setItems((cur) => cur.filter((x) => x.id !== c.id));
        setState((s) => ({ ...s, done: i + 1 }));
      }
      if (live) for (const c of items) if (skipped.has(c.id)) removeLiveCapture(c.id);
      if (keepers.length) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.goBack();
    } catch (e) {
      setState((s) => ({ ...s, phase: 'ready' }));
      Alert.alert("Couldn't save", e.message);
    }
  };

  const scanning = state.phase === 'scanning';
  const saving = state.phase === 'saving';
  const moving = items.filter((c) => c.frames.length > 1).length;
  const cellSize = (width - 22) / 2 - 10;
  const plural = (n) => `${n} sticker${n === 1 ? '' : 's'}`;

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={styles.field}>
        <Art xml={SPARKLES} width={72} style={styles.sparkles} />
        <Headline thin={scanning ? 'Watching your' : "Today's"} fat={scanning ? 'video' : 'catch'} fatColor={INK} size={38} />
        <Txt size={16} color={INK} accessibilityLiveRegion="polite">
          {scanning
            ? `${state.found ? `${plural(state.found)} so far.` : 'Looking for stickers.'} The video stays on your phone.`
            : saving
              ? 'Ferrying them over…'
              : items.length
                ? `${plural(items.length)}${moving ? `, ${moving} moving` : ''}. Tap the ones you don't want.`
                : 'Nothing in the net.'}
        </Txt>
        {scanning && (
          <>
            <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(state.progress * 100) }}>
              <View style={[styles.bar, { width: `${Math.max(4, state.progress * 100)}%` }]} />
            </View>
            <Ghost label="Stop here" onPress={stopScan} style={styles.stop} />
          </>
        )}
      </View>

      {!scanning && !items.length && !saving && (
        <Bubble bg={YELLOW} style={styles.card}>
          <Txt font="bold" size={17} color={INK}>
            {state.error ?? NOTHING[state.reason] ?? 'No stickers waiting. Start Live, then pause on a sticker in TikTok for a second or two.'}
          </Txt>
        </Bubble>
      )}

      <FlatList
        data={items}
        keyExtractor={(c) => c.id}
        numColumns={2}
        contentContainerStyle={{ padding: 11, paddingBottom: insets.bottom + 100 }}
        renderItem={({ item }) => (
          <StickerCell
            // The first frame stands in until the moving version is ready.
            sticker={{ id: item.id, localUri: item.sticker?.uri ?? item.frames[0].uri, animated: item.frames.length > 1 }}
            size={cellSize}
            selected={!skipped.has(item.id)}
            onPress={() => !saving && toggle(item.id)}
          />
        )}
      />

      {!scanning && items.length > 0 && (
        <Button
          label={saving ? `Saving ${state.done}…` : keepers.length ? `Save ${plural(keepers.length)}` : 'Keep none of them'}
          onPress={save}
          disabled={saving}
          bg={LIME}
          color={INK}
          style={[styles.saveBar, { bottom: insets.bottom + 16 }]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  field: { backgroundColor: CORAL, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 22, gap: 8 },
  sparkles: { position: 'absolute', right: 18, top: -6 },
  track: { height: 14, borderRadius: 7, backgroundColor: '#FFFFFF', overflow: 'hidden', marginTop: 6 },
  bar: { height: 14, borderRadius: 7, backgroundColor: INK },
  stop: { alignSelf: 'flex-start', marginTop: 6 },
  card: { margin: 16 },
  saveBar: { position: 'absolute', left: 16, right: 16 },
});
