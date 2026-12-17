import { defineConfig } from '@playwright/test';
import { executablePath } from './scripts/browser.js';

const host = '127.0.0.1';
const address = (port) => 'http://' + host + ':' + port;

function demoServer(port, { gps = false, apiOnly = false } = {}) {
  return {
    command: 'node server/index.js' + (apiOnly ? ' --api-only' : ''),
    url: address(port) + '/api/session',
    env: {
      HOST: host,
      PORT: String(port),
      SWIFTCART_DB: ':memory:',
      SWIFTCART_MODE: 'demo',
      SWIFTCART_DEMO_GPS: gps ? '1' : '0',
    },
  };
}

function client(mode, port) {
  return {
    // Playwright owns these strict ports. A stale Vite PID can outlive a stopped test server.
    command: `vite preview --mode ${mode} --host ${host} --port ${port} --strictPort --bypass-lock`,
    url: address(port),
    env: { SWIFTCART_API_TARGET: address(3199) },
  };
}

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.js',
  workers: 1,
  timeout: 45000,
  use: { baseURL: address(3197), launchOptions: { executablePath } },
  webServer: [
    demoServer(3197),
    demoServer(3198, { gps: true }),
    demoServer(3199, { apiOnly: true }),
    client('shop', 3201),
    client('staff', 3202),
  ],
});
