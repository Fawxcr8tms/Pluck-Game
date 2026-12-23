/**
 * "STYX Capture": a ReplayKit broadcast extension. The user starts it from STYX and goes to TikTok;
 * this extension watches the screen, cuts out the stickers in the comments and drops them in the
 * shared App Group folder for STYX to pick up.
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
const fs = require('fs');
const path = require('path');

// The app and this extension find stickers with the same code. An extension can't use the app's pods,
// so it gets its own copy at prebuild. Edit the original in modules/styx-native/ios.
const spotter = 'StickerSpotter.swift';
fs.copyFileSync(path.join(__dirname, '../../modules/styx-native/ios', spotter), path.join(__dirname, spotter));

// Same group expo-share-intent gives the main app (it derives it from the bundle id).
module.exports = (config) => ({
  type: 'broadcast-upload',
  name: 'StyxCapture',
  displayName: 'STYX',
  bundleIdentifier: '.broadcast',
  deploymentTarget: '16.4',
  frameworks: ['ReplayKit', 'CoreVideo', 'ImageIO'],
  entitlements: {
    'com.apple.security.application-groups': [`group.${config.ios.bundleIdentifier}`],
  },
});
