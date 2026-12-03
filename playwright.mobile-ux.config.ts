import {defineConfig} from '@playwright/test';
import base from './playwright.config';
export default defineConfig({...base,testDir:'tests/mobile-ux',timeout:60000,outputDir:'artifacts/mobile-ux/browser',reporter:[['list']]});
