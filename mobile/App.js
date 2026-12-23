import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka/600SemiBold';
import { Quicksand_400Regular } from '@expo-google-fonts/quicksand/400Regular';
import { Quicksand_600SemiBold } from '@expo-google-fonts/quicksand/600SemiBold';
import { Quicksand_700Bold } from '@expo-google-fonts/quicksand/700Bold';
import { useFonts } from 'expo-font';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Icon } from './src/components/ui';
import { useBackTapCapture } from './src/hooks/useBackTapCapture';
import { findUrl } from './src/lib/links';
import { CORAL, FONT, INK, PINK, PURPLE } from './src/lib/theme';
import { canScan } from './src/native/stickerCatcher';
import CatchScreen from './src/screens/CatchScreen';
import CutoutScreen from './src/screens/CutoutScreen';
import ImportScreen from './src/screens/ImportScreen';
import StickerDetailScreen from './src/screens/StickerDetailScreen';
import VaultScreen from './src/screens/VaultScreen';
import { VaultProvider } from './src/state/VaultContext';
import { navigationRef } from './src/navigation';

SplashScreen.preventAutoHideAsync();

const Stack = createNativeStackNavigator();

// Screens paint their own colour field, so the header just blends into it.
const screenOptions = {
  headerShadowVisible: false,
  headerBackButtonDisplayMode: 'minimal',
  headerTintColor: INK,
  headerTitleStyle: { fontFamily: FONT.bold, fontSize: 17 },
  title: '',
};

/** Modals have no back button of their own; without this the cut-out screen would be a one-way trip. */
const closable = (options) => ({ navigation }) => ({
  ...options,
  headerLeft: ({ tintColor }) => (
    <Pressable onPress={() => navigation.goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
      <Icon name="close" size={26} color={tintColor ?? INK} weight={2.6} />
    </Pressable>
  ),
});

/** Share-sheet entry point: a screen recording goes to Catch, a screenshot to the cut-out screen, a link to Import. */
function ShareIntentRouter({ navReady }) {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  useEffect(() => {
    if (!hasShareIntent || !navReady) return; // cold start: wait for the navigator, then run
    const url = shareIntent.webUrl ?? findUrl(shareIntent.text);
    const shared = (type) => {
      const path = shareIntent.files?.find((f) => f.mimeType?.startsWith(type))?.path;
      return path && (path.startsWith('file://') ? path : `file://${path}`);
    };
    const video = canScan && shared('video/'), image = shared('image/');
    if (video) navigationRef.navigate('Catch', { uri: video });
    else if (image) navigationRef.navigate('Cutout', { uri: image, sourceUrl: url, instant: true });
    else if (url) navigationRef.navigate('Import', { url });
    resetShareIntent();
  }, [hasShareIntent, shareIntent, resetShareIntent, navReady]);

  return null;
}

export default function App() {
  const scheme = useColorScheme();
  const [navReady, setNavReady] = useState(false);
  useBackTapCapture(navigationRef, navReady);
  const [fontsLoaded, fontError] = useFonts({ Fredoka_600SemiBold, Quicksand_400Regular, Quicksand_600SemiBold, Quicksand_700Bold });
  const fontsDone = fontsLoaded || Boolean(fontError); // a missing font shouldn't stop the app opening
  useEffect(() => {
    if (fontsDone) SplashScreen.hideAsync();
  }, [fontsDone]);
  if (!fontsDone) return null;
  return (
    <ShareIntentProvider options={{ resetOnBackground: true }}>
      <SafeAreaProvider>
        <VaultProvider>
          <NavigationContainer ref={navigationRef} theme={scheme === 'dark' ? DarkTheme : DefaultTheme} onReady={() => setNavReady(true)}>
            <ShareIntentRouter navReady={navReady} />
            <Stack.Navigator screenOptions={screenOptions}>
              <Stack.Screen name="Vault" component={VaultScreen} options={{ headerShown: false }} />
              <Stack.Screen name="Catch" component={CatchScreen} options={closable({ presentation: 'fullScreenModal', headerStyle: { backgroundColor: CORAL } })} />
              <Stack.Screen name="Import" component={ImportScreen} options={closable({ presentation: 'modal', headerStyle: { backgroundColor: PINK } })} />
              <Stack.Screen name="Cutout" component={CutoutScreen} options={closable({ presentation: 'fullScreenModal', headerStyle: { backgroundColor: PURPLE }, headerTintColor: '#FFFFFF' })} />
              <Stack.Screen name="StickerDetail" component={StickerDetailScreen} />
            </Stack.Navigator>
          </NavigationContainer>
          <StatusBar style="dark" />
        </VaultProvider>
      </SafeAreaProvider>
    </ShareIntentProvider>
  );
}
