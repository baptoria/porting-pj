import {defineConfig} from '@playwright/test';
import base from './playwright.config';
const compare=!!process.env.ED4_CHECKPOINT_RELEASE;
const origin='http://localhost:'+(process.env.ED4_TEST_SERVER_PORT||'4177');
export default defineConfig({...base,...(compare?{
  use:{...base.use,baseURL:origin},
  webServer:{command:'node scripts/serve-auto-update-test.mjs',url:origin+'/__stats',reuseExistingServer:false}
}:{}),testDir:'tests/external-save',timeout:90000,
  outputDir:'artifacts/external-save-r1/browser',reporter:[['list']]});
