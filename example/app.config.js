// EXPO_WEB_BASE_URL serves the web export from a sub-path, such as /react-native-blur/example on the docs site.
module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    baseUrl: process.env.EXPO_WEB_BASE_URL ?? config.experiments?.baseUrl,
  },
});
