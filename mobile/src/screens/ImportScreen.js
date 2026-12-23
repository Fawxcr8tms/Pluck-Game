import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import StickerCell from '../components/StickerCell';
import { Art, Bubble, Button, Ghost, Headline, Txt } from '../components/ui';
import { scribble } from '../lib/art';
import { findUrl } from '../lib/links';
import { FONT, INK, LIME, PINK, useTheme, YELLOW } from '../lib/theme';
import { extractFromLink } from '../services/api';
import { useVault } from '../state/VaultContext';

const ERROR_COPY = {
  AUTH_REQUIRED: "This post is behind a login wall, so our scraper can't see it. You can still grab the sticker yourself:",
  NO_STICKERS: "We couldn't spot any stickers there. If you can see one, capture it yourself:",
  RATE_LIMITED: 'That site asked us to slow down.',
  OFFLINE: "You're offline. Your vault still works; importing needs a connection.",
  BLOCKED_URL: "We can't open that kind of link.",
  INVALID_URL: "That doesn't look like a link.",
};

const SCRIBBLE = scribble(INK);

/** Upload up to `limit` at a time, reporting progress. */
async function saveAll(items, save, onProgress, limit = 3) {
  let done = 0;
  const failures = [];
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      try {
        await save(item);
      } catch (e) {
        failures.push(e);
      }
      onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return failures;
}

export default function ImportScreen({ route, navigation }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { save } = useVault();
  const [url, setUrl] = useState(route.params?.url ?? '');
  const [state, setState] = useState({ phase: 'idle' }); // idle | loading | results | error | saving
  const [selected, setSelected] = useState(new Set());
  const [tags, setTags] = useState('');

  const parsedTags = tags.split(/[,\s]+/).filter(Boolean);

  const fetchStickers = useCallback(async (target) => {
    const link = findUrl(target);
    if (!link) return setState({ phase: 'error', error: { code: 'INVALID_URL' } });
    setState({ phase: 'loading' });
    try {
      const result = await extractFromLink(link);
      setSelected(new Set(result.candidates.filter((c) => c.kind === 'sticker').map((c) => c.url)));
      setState({ phase: 'results', result });
    } catch (error) {
      setState({ phase: 'error', error });
    }
  }, []);

  // Arrived from the share sheet or the clipboard banner: go straight away.
  useEffect(() => {
    if (route.params?.url) fetchStickers(route.params.url);
  }, [route.params?.url, fetchStickers]);

  const finish = (saved, failures) => {
    Haptics.notificationAsync(failures.length ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success);
    if (failures.length && !saved) return setState({ phase: 'error', error: failures[0] });
    navigation.goBack();
  };

  const saveSelected = async () => {
    const picks = state.result.candidates.filter((c) => selected.has(c.url));
    setState({ phase: 'saving', done: 0, total: picks.length });
    const failures = await saveAll(
      picks,
      (c) => save({ imageUrl: c.url, sourceUrl: state.result.sourceUrl, platform: state.result.platform, tags: parsedTags }),
      (done) => setState((s) => ({ ...s, done })),
    );
    finish(picks.length - failures.length, failures);
  };

  // Manual capture: pick the screenshot, then tap the sticker on the cut-out screen.
  const captureManually = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (res.canceled || !res.assets?.[0]?.uri) return;
    navigation.replace('Cutout', { uri: res.assets[0].uri, sourceUrl: findUrl(url) });
  };

  const toggle = (u) =>
    setSelected((cur) => {
      const next = new Set(cur);
      next.has(u) ? next.delete(u) : next.add(u);
      Haptics.selectionAsync();
      return next;
    });

  const cellSize = (width - 22) / 3 - 10;

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={styles.field}>
        <Art xml={SCRIBBLE} width={96} height={64} style={styles.scribble} />
        <Headline thin="Got a" fat="link?" size={38} />
        <TextInput
          value={url}
          onChangeText={setUrl}
          placeholder="Paste a post or comment link"
          placeholderTextColor="#66606E"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={() => fetchStickers(url)}
          style={styles.input}
        />
        <TextInput
          value={tags}
          onChangeText={setTags}
          placeholder="Tags for these (optional): cat, reaction"
          placeholderTextColor="#66606E"
          autoCapitalize="none"
          style={styles.input}
        />
        <Button
          label={state.phase === 'loading' ? 'Fetching…' : 'Fetch the stickers'}
          onPress={() => fetchStickers(url)}
          disabled={state.phase === 'loading' || state.phase === 'saving'}
          color={PINK}
        />
      </View>

      {(state.phase === 'loading' || state.phase === 'saving') && (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={t.accent} />
          <Txt size={16} color={t.muted}>
            {state.phase === 'loading' ? 'Rummaging through the comments…' : `Saving ${state.done}/${state.total}…`}
          </Txt>
        </View>
      )}

      {state.phase === 'error' && (
        <Bubble bg={YELLOW} style={styles.card}>
          <Txt font="bold" size={17} color={INK}>
            {ERROR_COPY[state.error.code] ?? state.error.message ?? 'Something went wrong.'}
          </Txt>
          {state.error.code === 'RATE_LIMITED' && state.error.retryAfterSec != null && (
            <Txt color={INK}>Try again in about {Math.ceil(state.error.retryAfterSec / 60)} min.</Txt>
          )}
          {(state.error.fallback === 'manual_capture' || ['AUTH_REQUIRED', 'NO_STICKERS'].includes(state.error.code)) && (
            <ManualCaptureSteps url={findUrl(url)} onPick={captureManually} />
          )}
        </Bubble>
      )}

      {state.phase === 'results' && (
        <>
          <FlatList
            data={state.result.candidates}
            keyExtractor={(c) => c.url}
            numColumns={3}
            contentContainerStyle={{ padding: 11, paddingBottom: insets.bottom + 100 }}
            ListHeaderComponent={
              <>
                {state.result.warnings?.map((w) => (
                  <Bubble key={w} bg={YELLOW} style={styles.warning}>
                    <Txt color={INK}>{w}</Txt>
                  </Bubble>
                ))}
                {state.result.fallback === 'manual_capture' && (
                  <Bubble bg={t.card} style={styles.warning}>
                    <ManualCaptureSteps url={state.result.sourceUrl} onPick={captureManually} color={t.text} compact />
                  </Bubble>
                )}
              </>
            }
            renderItem={({ item }) => (
              <StickerCell sticker={item} size={cellSize} selected={selected.has(item.url)} onPress={() => toggle(item.url)} />
            )}
          />
          <Button
            label={selected.size ? `Save ${selected.size} to vault` : 'Tap stickers to select'}
            onPress={saveSelected}
            disabled={selected.size === 0}
            bg={LIME}
            color={INK}
            style={[styles.saveBar, { bottom: insets.bottom + 16 }]}
          />
        </>
      )}

      {state.phase === 'idle' && (
        <Bubble bg={t.card} style={styles.card}>
          <Txt font="fat" size={20}>
            No link? No problem.
          </Txt>
          <ManualCaptureSteps onPick={captureManually} color={t.text} compact />
        </Bubble>
      )}
    </View>
  );
}

function ManualCaptureSteps({ url, onPick, color = INK, compact }) {
  return (
    <View style={{ gap: 10, marginTop: compact ? 0 : 6 }}>
      {!compact && (
        <Txt color={color}>
          1. Open the post and screenshot the comment.{'\n'}2. Pick the screenshot and tap the sticker.
        </Txt>
      )}
      <View style={styles.row}>
        {url && <Ghost label="Open post" onPress={() => WebBrowser.openBrowserAsync(url)} color={color} />}
        <Ghost label="Use a screenshot" icon="scissors" onPress={onPick} color={color} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  field: { backgroundColor: PINK, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 22, gap: 10 },
  scribble: { position: 'absolute', right: 18, top: -8, transform: [{ rotate: '8deg' }] },
  input: { minHeight: 50, borderRadius: 25, paddingHorizontal: 20, fontSize: 16, fontFamily: FONT.body, backgroundColor: '#FFFFFF', color: INK },
  center: { alignItems: 'center', marginTop: 48, gap: 14 },
  card: { margin: 16, gap: 10 },
  warning: { margin: 5, marginBottom: 8, gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  saveBar: { position: 'absolute', left: 16, right: 16 },
});
