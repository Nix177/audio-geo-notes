// The Android Maps key is bundled with the app. Restrict it in Google Cloud
// to Maps SDK for Android, the package and the signing certificate fingerprints.
module.exports = ({ config }) => {
  const apiKey = (process.env.GOOGLE_MAPS_ANDROID_API_KEY || '').trim();
  if (!apiKey) {
    if (process.env.EAS_BUILD_PLATFORM === 'android' ||
        process.env.CM_WORKFLOW_ID === 'android-workflow') {
      throw new Error('Set GOOGLE_MAPS_ANDROID_API_KEY in the Android build environment.');
    }
    return config;
  }
  const android = config.android || {};
  return {
    ...config,
    android: {
      ...android,
      config: {
        ...android.config,
        googleMaps: { ...android.config?.googleMaps, apiKey },
      },
    },
  };
};
