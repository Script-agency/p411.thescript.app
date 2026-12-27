/**
 * Browser driver loader for QA-01 E2E.
 *
 * Prefers Playwright (playwright-core / playwright) when available through
 * PLAYWRIGHT_CORE_PATH or regular module resolution. Falls back to the
 * dependency-free CDP driver in this offline workspace.
 */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { launchCdpBrowser } from './cdp.mjs';

const require = createRequire(import.meta.url);

export function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_CORE_PATH, 'playwright-core', 'playwright'].filter(
    Boolean,
  );

  for (const candidate of candidates) {
    try {
      const resolved =
        candidate.endsWith('.js') ||
        candidate.endsWith('.cjs') ||
        candidate.includes('\\') ||
        candidate.includes('/')
          ? resolve(candidate)
          : require.resolve(candidate);

      return require(resolved);
    } catch {
      // Try the next candidate.
    }
  }

  return null;
}

export async function launchBrowser() {
  const preferred = process.env.E2E_DRIVER ?? 'auto';

  if (preferred !== 'cdp') {
    const playwright = loadPlaywright();

    if (playwright) {
      const browserName = process.env.E2E_BROWSER ?? 'chromium';
      const channel = process.env.E2E_BROWSER_CHANNEL;
      const browserType = playwright[browserName];

      if (!browserType) {
        throw new Error(`Playwright browser is not supported: ${browserName}`);
      }

      const browser = await browserType.launch({
        headless: process.env.E2E_HEADED !== '1',
        ...(channel ? { channel } : {}),
      });

      return {
        driverName: 'playwright',
        executable: channel ?? browserName,
        async newContext(options = {}) {
          return browser.newContext({
            baseURL: options.baseURL,
            viewport: options.viewport ?? { width: 1280, height: 900 },
            permissions: ['clipboard-read', 'clipboard-write'],
            colorScheme: 'dark',
          });
        },
        async close() {
          await browser.close();
        },
      };
    }

    if (preferred === 'playwright') {
      throw new Error(
        'Playwright driver requested but playwright-core/playwright is not installed. Set PLAYWRIGHT_CORE_PATH.',
      );
    }
  }

  return launchCdpBrowser();
}
