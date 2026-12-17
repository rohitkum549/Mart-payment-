import { defineConfig } from '@playwright/test';
import { executablePath } from './scripts/browser.js';

const baseURL = 'http://127.0.0.1:3297';
export default defineConfig({
  testDir: 'tests/platform',
  outputDir: 'test-results/platform-checks',
  testMatch: '**/*.browser.js',
  workers: 1,
  timeout: 40000,
  use: {
    baseURL,
    launchOptions: { executablePath },
    permissions: ['geolocation'],
    geolocation: { latitude: 22.5726, longitude: 88.3639, accuracy: 5 },
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: 'node server/platform/index.js',
    url: baseURL + '/healthz',
    env: { HOST: '127.0.0.1', PORT: '3297' },
  },
});
