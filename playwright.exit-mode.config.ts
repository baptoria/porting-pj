import { defineConfig } from '@playwright/test';
const origin = 'http://localhost:' + (process.env.ED4_TEST_SERVER_PORT || '4177');
export default defineConfig({
  testDir:'tests/exit-mode', workers:1, timeout:100000,
  use:{baseURL:origin,channel:'chrome'},
  reporter:'list',
  webServer:{command:'node scripts/serve-auto-update-test.mjs',url:origin+'/__stats',reuseExistingServer:false}
});
