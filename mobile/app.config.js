// Map API keys come from the environment (never committed). Native builds only:
// Expo Go and the iOS simulator use Apple Maps / Expo Go's own Google Maps setup.
//   GOOGLE_MAPS_ANDROID_API_KEY  - restrict in Google Cloud to: Android apps, package name + SHA-1, and the Maps SDK for Android only.
module.exports = ({ config }) => {
  const androidKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  // Personal signing team for local iOS builds (git-ignored .env). Keeps the team across `expo prebuild`. Never committed.
  const teamId = process.env.APPLE_TEAM_ID;
  let out = config;
  if (androidKey) out = { ...out, android: { ...out.android, config: { ...(out.android && out.android.config), googleMaps: { apiKey: androidKey } } } };
  if (teamId) out = { ...out, ios: { ...out.ios, appleTeamId: teamId } };
  return out;
};
