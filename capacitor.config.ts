import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.dharmi.audioeditor',
  appName: 'Dharmi Audio Editor',
  webDir: 'dist',
  backgroundColor: '#141518',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#141518',
    allowMixedContent: false,
  },
};

export default config;
