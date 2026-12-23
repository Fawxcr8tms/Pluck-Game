import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Checkerboard from '../components/Checkerboard';
import { Art, Button, Ghost, Headline, Txt } from '../components/ui';
import { burst, drips, sparkles } from '../lib/art';
import { detectPlatform } from '../lib/links';
import { CORAL, INK, LIME, PINK, PURPLE, YELLOW } from '../lib/theme';
import { currentPack, liftSubject, nativeAvailable, packFor, sendPackToWhatsApp, whatsappErrorMessage } from '../native/stickerExport';
import { useVault } from '../state/VaultContext';

const BURST = burst(CORAL);
const SPARKLES = sparkles(INK);
const DRIPS = drips('#FFFFFF');

/**
 * Screenshot in, sticker out:
 *   1. user taps the sticker in their screenshot
 *   2. iOS Vision cuts out whatever is under the finger (iOS 17+)
 *   3. a clean cut-out is saved at once (Undo if it's wrong); once the pack has 3+, it goes to WhatsApp
 * When the cut-out fails we fall back to a square crop and ask before saving.
 */
export default function CutoutScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { addLocal, remove, stickers, ensureLocalFile } = useVault();
  const { uri, sourceUrl = null } = route.params;
  const [natural, setNatural] = useState(null); // image pixel size
  const [box, setBox] = useState(null); // on-screen layout size
  const [phase, setPhase] = useState('pick'); // pick | working | preview | saving | saved
  const [result, setResult] = useState(null);
  const [hint, setHint] = useState(null);
  const [saved, setSaved] = useState(null); // { sticker, sentTo }

  // expo-image draws with contentFit="contain", so map the tap through the letterboxing.
  const toImagePoint = ({ locationX, locationY }) => {
    if (!natural || !box) return null;
    const k = Math.min(box.width / natural.width, box.height / natural.height);
    const w = natural.width * k, h = natural.height * k;
    const x = (locationX - (box.width - w) / 2) / w;
    const y = (locationY - (box.height - h) / 2) / h;
    return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
  };

  const squareCrop = async ({ x, y }) => {
    const side = Math.round(Math.min(natural.width, natural.height) * 0.35);
    const originX = Math.max(0, Math.min(natural.width - side, Math.round(x * natural.width - side / 2)));
    const originY = Math.max(0, Math.min(natural.height - side, Math.round(y * natural.height - side / 2)));
    const ref = await ImageManipulator.manipulate(uri).crop({ originX, originY, width: side, height: side }).renderAsync();
    return (await ref.saveAsync({ format: SaveFormat.PNG })).uri;
  };

  const onTap = async (e) => {
    const p = toImagePoint(e.nativeEvent);
    if (!p) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPhase('working');
    setHint(null);
    let lifted;
    try {
      lifted = { uri: await liftSubject(uri, p.x, p.y), method: 'lift', point: p };
    } catch (err) {
      // No native module (Expo Go), iOS 16, or Vision found nothing: square crop around the tap instead.
      setResult({ uri: await squareCrop(p), method: 'square', point: p });
      setHint(err.message === 'native_missing' ? 'Square crop (tap-to-cut-out needs the installed app).' : err.message);
      setPhase('preview');
      return;
    }
    setResult(lifted);
    await autoSave(lifted);
  };

  // One tap: save the clean cut-out straight away, and send the pack if it's big enough.
  const autoSave = async (r) => {
    setPhase('saving');
    try {
      const sticker = await addLocal({ uri: r.uri, sourceUrl, sourcePlatform: sourceUrl ? detectPlatform(sourceUrl) : 'manual' });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const pack = packFor([sticker, ...stickers], sticker.id);
      let sentTo = null;
      if (pack && pack.stickers.length >= 3) {
        try {
          await sendPackToWhatsApp(pack, ensureLocalFile);
          sentTo = pack.name;
        } catch (err) {
          setHint(whatsappErrorMessage(err, pack));
        }
      }
      setSaved({ sticker, sentTo, packCount: pack?.stickers.length ?? 1 });
      setPhase('saved');
    } catch (err) {
      setPhase('preview');
      Alert.alert("Couldn't save", err.message);
    }
  };

  const undo = async () => {
    if (saved) await remove(saved.sticker.id);
    setSaved(null);
    setHint(null);
    setPhase('pick');
  };

  const save = async ({ thenWhatsApp }) => {
    setPhase('saving');
    try {
      const sticker = await addLocal({ uri: result.uri, sourceUrl, sourcePlatform: sourceUrl ? detectPlatform(sourceUrl) : 'manual' });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (!thenWhatsApp) return navigation.popToTop();
      const all = [sticker, ...stickers];
      const pack = packFor(all, sticker.id);
      try {
        await sendPackToWhatsApp(pack, ensureLocalFile);
        navigation.popToTop();
      } catch (err) {
        Alert.alert('Saved', whatsappErrorMessage(err, pack), [{ text: 'OK', onPress: () => navigation.popToTop() }]);
      }
    } catch (err) {
      setPhase('preview');
      Alert.alert("Couldn't save", err.message);
    }
  };

  const pack = currentPack(stickers);
  const unlocksNow = pack.missing === 1;

  // Each step gets its own colour: purple to aim, yellow to check, lime when it's in the bag.
  const picking = phase === 'pick' || phase === 'working';
  const field = picking ? PURPLE : phase === 'saved' ? LIME : YELLOW;
  useEffect(() => {
    navigation.setOptions({ headerStyle: { backgroundColor: field }, headerTintColor: picking ? '#FFFFFF' : INK });
  }, [navigation, field, picking]);

  return (
    <View style={[styles.root, { backgroundColor: field, paddingBottom: insets.bottom + 16 }]}>
      <StatusBar style={picking ? 'light' : 'dark'} />
      {picking ? (
        <>
          <Headline thin="Tap the" fat="sticker" color="#FFFFFF" fatColor={PINK} size={38} />
          <Txt size={16} color="#FFFFFF">
            {nativeAvailable ? 'One tap: STYX cuts it out and saves it.' : 'STYX crops a square around your tap.'}
          </Txt>
          <Art xml={DRIPS} width={64} height={48} style={styles.drips} />
          <Pressable style={styles.stage} onPress={onTap} onLayout={(e) => setBox(e.nativeEvent.layout)} disabled={phase === 'working'}>
            <Image
              source={{ uri }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              onLoad={(e) => setNatural({ width: e.source.width, height: e.source.height })}
            />
            {phase === 'working' && (
              <View style={styles.scrim}>
                <ActivityIndicator size="large" color="#fff" />
                <Txt font="fat" size={20} color="#FFFFFF">
                  Snip snip…
                </Txt>
              </View>
            )}
          </Pressable>
        </>
      ) : phase === 'saved' ? (
        <>
          <Headline thin={saved.sentTo ? 'Off to' : 'In the'} fat={saved.sentTo ? 'WhatsApp' : 'vault'} size={38} />
          <Txt size={16} color={INK}>
            {hint ??
              (saved.sentTo
                ? `${saved.sentTo} now has ${saved.packCount} stickers. Confirm in WhatsApp.`
                : `${3 - saved.packCount} more and your WhatsApp pack unlocks.`)}
          </Txt>
          <Preview uri={saved.sticker.localUri} />
          <Button label="Done" onPress={() => navigation.popToTop()} color={LIME} />
          <View style={styles.row}>
            <Ghost
              label="Undo"
              onPress={async () => {
                await undo();
                navigation.popToTop();
              }}
            />
            <Ghost label="Wrong one? Tap again" onPress={undo} />
          </View>
        </>
      ) : (
        <>
          <Headline thin={result.method === 'lift' ? 'Got' : 'Close'} fat={result.method === 'lift' ? 'it' : 'enough?'} size={38} />
          {hint && (
            <Txt size={16} color={INK}>
              {hint}
            </Txt>
          )}
          <Preview uri={result.uri} />
          <Button
            label={phase === 'saving' ? 'Saving…' : pack.missing > 1 ? 'Save it' : unlocksNow ? 'Save and unlock WhatsApp' : 'Save and send to WhatsApp'}
            onPress={() => save({ thenWhatsApp: pack.missing <= 1 })}
            disabled={phase === 'saving'}
            color={YELLOW}
          />
          {pack.missing > 1 && (
            <Txt size={15} color={INK} style={{ textAlign: 'center' }}>
              {pack.missing - 1} more after this and your WhatsApp pack unlocks.
            </Txt>
          )}
          <View style={styles.row}>
            {pack.missing <= 1 && <Ghost label="Just save" onPress={() => save({ thenWhatsApp: false })} />}
            <Ghost label="Try again" onPress={() => setPhase('pick')} />
            {result.method === 'lift' && (
              <Ghost
                label="Square crop"
                onPress={async () => {
                  setResult({ uri: await squareCrop(result.point), method: 'square', point: result.point });
                  setHint('Square crop instead.');
                }}
              />
            )}
          </View>
        </>
      )}
    </View>
  );
}

function Preview({ uri }) {
  return (
    <View style={styles.previewWrap}>
      <Art xml={BURST} width={150} style={styles.burst} />
      <View style={styles.preview}>
        <Checkerboard />
        <Image source={{ uri }} style={styles.previewImg} contentFit="contain" />
      </View>
      <Art xml={SPARKLES} width={76} style={styles.sparkles} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, paddingTop: 4, gap: 10 },
  drips: { position: 'absolute', right: 22, top: 2 },
  stage: { flex: 1, borderRadius: 32, overflow: 'hidden', backgroundColor: '#FFFFFF2E', marginTop: 6 },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: '#2E2B33B3', alignItems: 'center', justifyContent: 'center', gap: 12 },
  previewWrap: { flex: 1, maxHeight: 400, alignItems: 'center', justifyContent: 'center', marginVertical: 10 },
  preview: { aspectRatio: 1, height: '88%', maxWidth: '88%', borderRadius: 44, overflow: 'hidden', transform: [{ rotate: '-3deg' }] },
  previewImg: { ...StyleSheet.absoluteFillObject, margin: 28 },
  burst: { position: 'absolute', right: -34, top: -18 },
  sparkles: { position: 'absolute', left: -6, bottom: -10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
});
