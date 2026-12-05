import {defineConfig} from '@playwright/test';
const baseURL='http://localhost:'+(process.env.ED4_TEST_SERVER_PORT || '4280');
export default defineConfig({testDir:'tests/immediate-save',workers:1,outputDir:'artifacts/immediate-save/test-output-'+(process.env.ED4_TEST_SERVER_PORT||'4280'),timeout:600000,use:{baseURL,channel:'chrome'},reporter:'list',
 webServer:{command:'node scripts/serve-auto-update-test.mjs',url:baseURL+'/__stats',reuseExistingServer:false}});
