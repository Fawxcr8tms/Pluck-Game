/**
 * "Pluck Capture": a ReplayKit broadcast extension. The user starts it from Pluck, goes to TikTok,
 * opens a sticker, and this extension watches the screen, cuts out the sticker and drops it in the
 * shared App Group folder for Pluck to pick up.
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
// Same group expo-share-intent gives the main app (it derives it from the bundle id).
module.exports = (config) => ({
  type: 'broadcast-upload',
  name: 'PluckCapture',
  displayName: 'Pluck',
  bundleIdentifier: '.broadcast',
  deploymentTarget: '16.4',
  frameworks: ['ReplayKit', 'CoreImage', 'ImageIO'],
  entitlements: {
    'com.apple.security.application-groups': [`group.${config.ios.bundleIdentifier}`],
  },
});
