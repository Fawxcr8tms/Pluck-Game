import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Icon, Txt } from '../components/ui';
import { CORAL, FONT, GREEN, INK, PINK, PLATFORM_LABEL, PURPLE, tileFor, useTheme, YELLOW } from '../lib/theme';
import { packFor, sendPackToWhatsApp, whatsappErrorMessage } from '../native/stickerExport';
import { useVault } from '../state/VaultContext';

export default function StickerDetailScreen({ route, navigation }) {
  const t = useTheme();
  const { stickers, updateTags, toggleFavorite, remove, ensureLocalFile } = useVault();
  const sticker = stickers.find((s) => s.id === route.params.id);
  const [newTag, setNewTag] = useState('');
  const [busy, setBusy] = useState(null);
  const field = tileFor(sticker?.id); // same colour it had in the grid

  useEffect(() => {
    navigation.setOptions({ headerStyle: { backgroundColor: field }, headerTintColor: INK });
  }, [navigation, field]);

  if (!sticker) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Txt color={t.muted}>This sticker drifted off.</Txt>
      </View>
    );
  }

  const run = (label, fn) => async () => {
    setBusy(label);
    try {
      await fn(await ensureLocalFile(sticker));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      Alert.alert("That didn't work", e.message);
    } finally {
      setBusy(null);
    }
  };

  // System share sheet: WhatsApp, Telegram, iMessage, Signal, Discord... anything that accepts images.
  const share = run('share', (uri) => Sharing.shareAsync(uri, { mimeType: 'image/webp', UTI: 'org.webmproject.webp', dialogTitle: 'Send sticker' }));

  // Copy -> paste into any keyboard/app that accepts images (Gboard, iMessage, Slack, ...). Static only.
  const copy = run('copy', async (uri) => {
    await Clipboard.setImageAsync(await new File(uri).base64());
    if (sticker.animated) Alert.alert('Copied', 'Heads up: the clipboard only keeps the first frame. Use Share to send the animated version.');
  });

  const saveToPhotos = run('photos', async (uri) => {
    const { granted } = await MediaLibrary.requestPermissionsAsync(true);
    if (!granted) throw new Error('STYX needs permission to add photos.');
    // Recent iOS and Android accept WebP here. If an older device refuses, convert to PNG with expo-image-manipulator first.
    await MediaLibrary.saveToLibraryAsync(uri);
  });

  const whatsapp = async () => {
    const pack = packFor(stickers, sticker.id);
    try {
      await sendPackToWhatsApp(pack, ensureLocalFile);
    } catch (e) {
      Alert.alert('WhatsApp', whatsappErrorMessage(e, pack));
    }
  };

  const addTag = () => {
    const tag = newTag.trim().toLowerCase();
    setNewTag('');
    if (tag && !sticker.tags?.includes(tag)) updateTags(sticker.id, [...(sticker.tags ?? []), tag]);
  };

  const confirmDelete = () =>
    Alert.alert('Delete sticker?', 'It will be removed from all your devices.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await remove(sticker.id);
          navigation.goBack();
        },
      },
    ]);

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ paddingBottom: 48 }}>
      <View style={[styles.stage, { backgroundColor: field }]}>
        <Image source={{ uri: sticker.localUri ?? sticker.url }} style={styles.hero} contentFit="contain" autoplay />
      </View>

      <View style={styles.body}>
        <View style={styles.metaRow}>
          <Pressable
            disabled={!sticker.sourceUrl}
            onPress={() => WebBrowser.openBrowserAsync(sticker.sourceUrl)}
            style={[styles.pill, { backgroundColor: t.chip }]}
          >
            <Txt font="bold" size={14}>
              {PLATFORM_LABEL[sticker.sourcePlatform] ?? 'Web'}
              {sticker.sourceUrl ? ' ↗' : ''}
            </Txt>
          </Pressable>
          <Txt size={14} color={t.muted}>
            Saved {new Date(sticker.createdAt).toLocaleDateString()}
          </Txt>
          <Pressable
            onPress={() => toggleFavorite(sticker)}
            accessibilityRole="button"
            accessibilityState={{ selected: Boolean(sticker.favorite) }}
            accessibilityLabel="Favourite"
            style={styles.fave}
          >
            <Icon name={sticker.favorite ? 'heartFull' : 'heart'} size={32} color={sticker.favorite ? CORAL : t.text} />
          </Pressable>
        </View>

        <Txt font="fat" size={20} style={styles.section}>
          Send it
        </Txt>
        <View style={styles.actions}>
          <Action icon="chat" label="Send to WhatsApp" bg={GREEN} onPress={whatsapp} disabled={!sticker.whatsappCompatible} />
          <Action icon="share" label="Share" bg={PURPLE} color="#FFFFFF" onPress={share} busy={busy === 'share'} />
          <Action icon="copy" label="Copy" bg={YELLOW} onPress={copy} busy={busy === 'copy'} />
          <Action icon="photos" label="Save to Photos" bg={PINK} onPress={saveToPhotos} busy={busy === 'photos'} />
        </View>
        {!sticker.whatsappCompatible && (
          <Txt size={14} color={t.muted} style={{ marginTop: 8 }}>
            This one is too big for WhatsApp's 500 KB animated-sticker limit.
          </Txt>
        )}

        <Txt font="fat" size={20} style={styles.section}>
          Tags
        </Txt>
        <View style={styles.tags}>
          {(sticker.tags ?? []).map((tag) => (
            <Pressable
              key={tag}
              onPress={() => updateTags(sticker.id, sticker.tags.filter((x) => x !== tag))}
              accessibilityRole="button"
              accessibilityLabel={`Remove tag ${tag}`}
              style={[styles.pill, styles.tag, { backgroundColor: t.chip }]}
            >
              <Txt font="bold" size={14}>
                {tag}
              </Txt>
              <Icon name="close" size={14} color={t.muted} weight={3} />
            </Pressable>
          ))}
          <TextInput
            value={newTag}
            onChangeText={setNewTag}
            onSubmitEditing={addTag}
            placeholder="Add a tag"
            placeholderTextColor={t.muted}
            autoCapitalize="none"
            returnKeyType="done"
            style={[styles.tagInput, { color: t.text, borderColor: t.border }]}
          />
        </View>

        <Pressable onPress={confirmDelete} accessibilityRole="button" style={styles.delete}>
          <Txt font="bold" size={16} color={t.muted}>
            Delete from vault
          </Txt>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Action({ icon, label, bg, color = INK, onPress, busy, disabled }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, { backgroundColor: bg, opacity: disabled ? 0.4 : 1 }, pressed && { transform: [{ scale: 0.96 }, { rotate: '-1deg' }] }]}
    >
      <Icon name={icon} size={30} color={color} />
      <Txt font="bold" size={16} color={color}>
        {busy ? 'One sec…' : label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stage: { aspectRatio: 1.08, borderBottomLeftRadius: 44, borderBottomRightRadius: 44, paddingHorizontal: 48, paddingBottom: 36, paddingTop: 8 },
  hero: { flex: 1 },
  body: { paddingHorizontal: 16 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  fave: { marginLeft: 'auto', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pill: { borderRadius: 999, paddingHorizontal: 16, minHeight: 40, justifyContent: 'center' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  section: { marginTop: 18, marginBottom: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  tagInput: { borderWidth: 2, borderRadius: 999, paddingHorizontal: 16, minHeight: 40, minWidth: 120, fontSize: 16, fontFamily: FONT.body },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { width: '47%', flexGrow: 1, height: 96, borderRadius: 28, alignItems: 'flex-start', justifyContent: 'space-between', padding: 14 },
  delete: { alignItems: 'center', justifyContent: 'center', marginTop: 26, minHeight: 48 },
});
