import {defineConfig} from '@playwright/test';
import base from './playwright.config';
export default defineConfig({...base,testDir:'tests/external-save',timeout:90000,
  outputDir:'artifacts/external-save-r1/browser',reporter:[['list']]});
