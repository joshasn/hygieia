// Map API keys come from the environment (never committed). Native builds only:
// Expo Go and the iOS simulator use Apple Maps / Expo Go's own Google Maps setup.
//   GOOGLE_MAPS_ANDROID_API_KEY  - restrict in Google Cloud to: Android apps, package name + SHA-1, and the Maps SDK for Android only.
module.exports = ({ config }) => {
  const androidKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  return androidKey ? { ...config, android: { ...config.android, config: { ...(config.android && config.android.config), googleMaps: { apiKey: androidKey } } } } : config;
};
