#!/usr/bin/env node
/**
 * UX-01 viewport and navigation audit.
 *
 * Runs real-browser checks against the running SPA using Playwright:
 * - no horizontal page overflow at 1280 / 768 / 430 / 390 / 360 px;
 * - mobile menu open/close, Escape focus return and route-change closing;
 * - skip-link visibility and focus transfer to #main-content;
 * - active navigation state.
 *
 * Playwright is not a package dependency in this offline workspace. Provide
 * `playwright-core` through PLAYWRIGHT_CORE_PATH or install it as a dev
 * dependency. The browser binaries can come from the standard Playwright cache.
 *
 * Example:
 *   PLAYWRIGHT_CORE_PATH=C:\path\to\playwright-core node scripts/ux-audit.mjs
 *
 * Environment:
 *   UX_BASE_URL        SPA origin (default http://localhost:5173)
 *   UX_BROWSERS        comma list: chromium,chrome,msedge,firefox,webkit
 *   UX_VIEWPORTS       comma list of WIDTHxHEIGHT
 *   UX_ENTRY_ID        optional published entry id for the detail page audit
 *   UX_EMAIL           optional account used to audit authenticated/admin pages
 *   UX_PASSWORD        password for UX_EMAIL
 *   UX_ADMIN_PATHS=1   include admin pages when authenticated
 *   UX_SCREENSHOT_DIR  directory for screenshots (default .tools/ux-audit)
 *   UX_SCREENSHOTS=0   disable screenshots
 */

import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const baseUrl = (process.env.UX_BASE_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
const screenshotDir = resolve(process.env.UX_SCREENSHOT_DIR ?? '.tools/ux-audit');
const viewports = (process.env.UX_VIEWPORTS ?? '1280x900,768x1024,430x932,390x844,360x800')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
  .map((value) => {
    const [width, height] = value.split('x').map(Number);
    if (!width || !height) {
      throw new Error(`Invalid UX_VIEWPORTS entry: ${value}`);
    }
    return { width, height };
  });
const guestPaths = (process.env.UX_PATHS ?? '/,/entries,/login,/search')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const entryId = process.env.UX_ENTRY_ID?.trim();
const publicPaths = entryId ? [...guestPaths, `/entries/${entryId}`] : guestPaths;
const authenticated = Boolean(process.env.UX_EMAIL && process.env.UX_PASSWORD);
const adminPaths = authenticated
  ? [
      '/me',
      '/me/entries',
      '/entries/new',
      ...(process.env.UX_ADMIN_PATHS === '1'
        ? ['/admin/users', '/admin/categories', '/admin/tags', '/admin/audit', '/admin/settings']
        : []),
    ]
  : [];
const allPaths = [...new Set([...publicPaths, ...adminPaths])];
const screenshotEnabled = process.env.UX_SCREENSHOTS !== '0';

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_CORE_PATH, 'playwright-core', 'playwright'].filter(
    Boolean,
  );

  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      // Try the next resolution strategy.
    }
  }

  throw new Error(
    'Playwright is not available. Set PLAYWRIGHT_CORE_PATH to a playwright-core package directory ' +
      'or install playwright-core as a dev dependency, then rerun `pnpm ux:audit`.',
  );
}

const playwright = loadPlaywright();

const browserDefinitions = {
  chromium: { kind: 'chromium' },
  chrome: { kind: 'chromium', channel: 'chrome' },
  msedge: { kind: 'chromium', channel: 'msedge' },
  firefox: { kind: 'firefox' },
  webkit: { kind: 'webkit' },
};

const requestedBrowsers = (process.env.UX_BROWSERS ?? 'chromium')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

for (const name of requestedBrowsers) {
  if (!browserDefinitions[name]) {
    throw new Error(`Unknown UX_BROWSERS entry: ${name}`);
  }
}

const failures = [];
let checks = 0;

function check(condition, message) {
  checks += 1;

  if (!condition) {
    failures.push(message);
    console.error(`FAIL  ${message}`);
    return false;
  }

  return true;
}

function pass(message) {
  checks += 1;
  console.log(`ok    ${message}`);
}

async function waitForApp(page) {
  await page.waitForLoadState('domcontentloaded');
  await page.locator('h1').first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(700);
}

async function readOverflow(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
}

async function login(context) {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[name="email"]').fill(process.env.UX_EMAIL);
  await page.locator('input[name="password"]').fill(process.env.UX_PASSWORD);
  await page.locator('form.auth-form button[type="submit"]').click();
  await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), undefined, {
    timeout: 20000,
  });
  await page.waitForTimeout(1000);
  await page.close();
}

async function auditOverflow(page, browserName, viewport, path) {
  const metrics = await readOverflow(page);
  check(
    metrics.scrollWidth <= metrics.clientWidth + 1 &&
      metrics.bodyScrollWidth <= metrics.clientWidth + 1,
    `${browserName} ${viewport.width}px ${path}: page overflow ${metrics.scrollWidth}/${metrics.bodyScrollWidth} > ${metrics.clientWidth}`,
  );
}

async function auditMenu(page, browserName, viewport) {
  if (viewport.width > 900) {
    const desktop = await page.evaluate(() => {
      const toggle = document.querySelector('button.menu-toggle');
      const nav = document.querySelector('#primary-navigation');
      return {
        toggleDisplay: toggle ? getComputedStyle(toggle).display : null,
        navDisplay: nav ? getComputedStyle(nav).display : null,
      };
    });

    check(
      desktop.toggleDisplay === 'none' && desktop.navDisplay !== 'none',
      `${browserName} desktop navigation expected visible and toggle hidden at ${viewport.width}px`,
    );
    return;
  }

  const toggle = page.locator('button.menu-toggle');
  const nav = page.locator('#primary-navigation');
  const toggleVisible = await toggle.isVisible();
  const navDisplay = await nav.evaluate((element) => getComputedStyle(element).display);

  if (
    !check(
      toggleVisible && navDisplay === 'none',
      `${browserName} mobile menu should start closed at ${viewport.width}px`,
    )
  ) {
    return;
  }

  if (
    !check(
      (await toggle.getAttribute('aria-expanded')) === 'false',
      'menu aria-expanded starts false',
    )
  ) {
    return;
  }

  await toggle.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check(
    (await toggle.getAttribute('aria-expanded')) === 'true' &&
      (await nav.evaluate((element) => getComputedStyle(element).display)) !== 'none',
    `${browserName} mobile menu opens from the keyboard at ${viewport.width}px`,
  );

  let focusReachedMenu = false;

  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(80);

    if (
      await page.evaluate(() => {
        const element = document.activeElement;
        return (
          element?.tagName === 'A' &&
          element.closest('#primary-navigation') !== null &&
          element.getAttribute('href') === '/entries'
        );
      })
    ) {
      focusReachedMenu = true;
      break;
    }
  }

  check(focusReachedMenu, `${browserName} keyboard focus reaches the open menu`);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check(
    (await toggle.getAttribute('aria-expanded')) === 'false' &&
      (await nav.evaluate((element) => getComputedStyle(element).display)) === 'none',
    `${browserName} Escape closes the mobile menu`,
  );
  check(
    await page.evaluate(() => document.activeElement?.classList.contains('menu-toggle')),
    `${browserName} Escape returns focus to the menu toggle`,
  );

  await toggle.click();
  await page.locator('#primary-navigation a[href="/entries"]').click();
  await page.waitForTimeout(350);
  check(
    page.url().endsWith('/entries') &&
      (await toggle.getAttribute('aria-expanded')) === 'false' &&
      (await nav.evaluate((element) => getComputedStyle(element).display)) === 'none',
    `${browserName} mobile menu closes after navigating`,
  );
  check(
    await page
      .locator('#primary-navigation a[href="/entries"]')
      .evaluate(
        (element) =>
          element.classList.contains('active') && element.getAttribute('aria-current') === 'page',
      ),
    `${browserName} active navigation link exposes aria-current`,
  );
}

async function auditSkipLink(page, browserName) {
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(350);

  const focused = await page.evaluate(() => {
    const element = document.activeElement;
    const rect = element?.getBoundingClientRect();

    return {
      className: element?.className ?? '',
      text: element?.textContent?.trim() ?? '',
      y: rect?.y ?? -1,
      height: rect?.height ?? 0,
      outline: element ? getComputedStyle(element).outlineStyle : '',
    };
  });

  check(
    focused.className === 'skip-link' && focused.y >= 0 && focused.outline !== 'none',
    `${browserName} skip-link is the first focusable element and becomes visible on focus`,
  );

  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => ({
    hash: window.location.hash,
    activeId: document.activeElement?.id ?? '',
    mainId: document.querySelector('main')?.id ?? '',
  }));

  check(
    after.hash === '#main-content' &&
      after.activeId === 'main-content' &&
      after.mainId === 'main-content',
    `${browserName} skip-link transfers focus to #main-content`,
  );
}

async function runBrowser(name) {
  const definition = browserDefinitions[name];
  const browser = await playwright[definition.kind].launch({
    headless: true,
    ...(definition.channel ? { channel: definition.channel } : {}),
  });
  const context = await browser.newContext({ colorScheme: 'dark' });

  try {
    if (authenticated) {
      await login(context);
    }

    for (const viewport of viewports) {
      for (const path of allPaths) {
        const page = await context.newPage();
        await page.setViewportSize(viewport);

        try {
          await page.goto(`${baseUrl}${path}`, { waitUntil: 'domcontentloaded' });
          await waitForApp(page);
          await auditOverflow(page, name, viewport, path);

          if (
            screenshotEnabled &&
            name === 'chromium' &&
            [1280, 768, 390].includes(viewport.width)
          ) {
            mkdirSync(screenshotDir, { recursive: true });
            const slug = path === '/' ? 'home' : path.replace(/^\//, '').replace(/\//g, '-');
            await page.screenshot({
              path: resolve(screenshotDir, `${slug}-${viewport.width}.png`),
              fullPage: false,
            });
          }

          if (name === 'chromium') {
            await auditMenu(page, name, viewport);
          }
        } finally {
          await page.close();
        }
      }
    }

    const skipPage = await context.newPage();
    await skipPage.setViewportSize({ width: 390, height: 844 });
    await skipPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await waitForApp(skipPage);
    await auditSkipLink(skipPage, name);
    await skipPage.close();

    if (screenshotEnabled && name === 'chromium') {
      const menuPage = await context.newPage();
      await menuPage.setViewportSize({ width: 390, height: 844 });
      await menuPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await waitForApp(menuPage);
      await menuPage.locator('button.menu-toggle').click();
      await menuPage.waitForTimeout(200);
      await menuPage.screenshot({
        path: resolve(screenshotDir, 'home-390-menu-open.png'),
        fullPage: false,
      });
      await menuPage.close();
    }

    pass(`${name} viewport/navigation audit completed`);
  } finally {
    await context.close();
    await browser.close();
  }
}

for (const name of requestedBrowsers) {
  await runBrowser(name);
}

console.log(`\n${checks} checks, ${failures.length} failures`);

if (failures.length > 0) {
  process.exitCode = 1;
}
