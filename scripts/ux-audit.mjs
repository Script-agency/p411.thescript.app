#!/usr/bin/env node
/**
 * UX-01/UX-02 viewport, navigation and theme audit.
 *
 * Runs real-browser checks against the running SPA using Playwright:
 * - no horizontal page overflow at 1280 / 768 / 430 / 390 / 360 px;
 * - mobile menu open/close, Escape focus return and route-change closing;
 * - skip-link visibility and focus transfer to #main-content;
 * - active navigation state;
 * - dark default, light/system switching, localStorage persistence, live OS
 *   preference changes, profile save/rollback and pre-paint before React.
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
 *   UX_THEME_AUDIT=0   disable dark/light/system and pre-paint checks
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
const themeAuditEnabled = process.env.UX_THEME_AUDIT !== '0';
const THEME_STORAGE_KEY = 'authority.theme';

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

const THEME_META_COLORS = {
  dark: '#090b10',
  light: '#f3f5f9',
};

function expectedResolvedTheme(preference, systemPrefersLight = false) {
  return preference === 'system' ? (systemPrefersLight ? 'light' : 'dark') : preference;
}

async function readThemeState(page) {
  return page.evaluate(
    (key) => ({
      theme: document.documentElement.dataset.theme ?? null,
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
      stored: window.localStorage.getItem(key),
      select: document.querySelector('#theme-select')?.value ?? null,
    }),
    THEME_STORAGE_KEY,
  );
}

async function auditGuestThemes(browser, browserName) {
  const context = await browser.newContext({
    colorScheme: 'light',
    viewport: { width: 1280, height: 900 },
  });

  try {
    const page = await context.newPage();
    let patchRequests = 0;

    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/api/v1/me')) {
        patchRequests += 1;
      }
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);

    let state = await readThemeState(page);
    check(
      state.theme === 'dark' && state.meta === THEME_META_COLORS.dark && state.select === 'dark',
      `${browserName} guest defaults to dark even when OS prefers light`,
    );

    await page.selectOption('#theme-select', 'light');
    await page.waitForTimeout(300);
    state = await readThemeState(page);
    check(
      state.theme === 'light' &&
        state.meta === THEME_META_COLORS.light &&
        state.stored === 'light' &&
        state.select === 'light',
      `${browserName} guest light theme is applied and persisted in localStorage`,
    );

    if (screenshotEnabled && browserName === 'chromium') {
      mkdirSync(screenshotDir, { recursive: true });
      await page.screenshot({
        path: resolve(screenshotDir, 'theme-home-1280-light.png'),
        fullPage: false,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      await page.screenshot({
        path: resolve(screenshotDir, 'theme-home-390-light.png'),
        fullPage: false,
      });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.waitForTimeout(200);
    }

    await page.selectOption('#theme-select', 'system');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(300);
    state = await readThemeState(page);
    check(
      state.theme === 'light' && state.stored === 'system' && state.select === 'system',
      `${browserName} system theme follows a light OS preference`,
    );

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(300);
    state = await readThemeState(page);
    check(
      state.theme === 'dark',
      `${browserName} system theme follows a dark OS preference at runtime`,
    );

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    state = await readThemeState(page);
    check(
      state.theme === 'dark' && state.stored === 'system' && state.select === 'system',
      `${browserName} system preference survives reload`,
    );

    await page.selectOption('#theme-select', 'dark');
    await page.waitForTimeout(250);
    check(patchRequests === 0, `${browserName} guest theme switching does not PATCH /me`);
  } finally {
    await context.close();
  }
}

async function auditThemePrepaint(browser, browserName) {
  const cases = [
    { name: 'default-dark-os-light', colorScheme: 'light', stored: null, expected: 'dark' },
    { name: 'stored-light-os-dark', colorScheme: 'dark', stored: 'light', expected: 'light' },
    { name: 'stored-system-os-light', colorScheme: 'light', stored: 'system', expected: 'light' },
    { name: 'stored-system-os-dark', colorScheme: 'dark', stored: 'system', expected: 'dark' },
    { name: 'invalid-stored-os-light', colorScheme: 'light', stored: 'sepia', expected: 'dark' },
  ];

  for (const testCase of cases) {
    const context = await browser.newContext({
      colorScheme: testCase.colorScheme,
      viewport: { width: 1280, height: 900 },
    });

    try {
      if (testCase.stored !== null) {
        await context.addInitScript(
          ({ key, value }) => {
            window.localStorage.setItem(key, value);
          },
          { key: THEME_STORAGE_KEY, value: testCase.stored },
        );
      }

      const page = await context.newPage();

      // Block the app entry module so only the external pre-paint script runs.
      await page.route(/\/src\/main\.tsx(\?.*)?$/, (route) => route.abort());
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(700);

      const state = await page.evaluate(
        (key) => ({
          theme: document.documentElement.dataset.theme ?? null,
          meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
          stored: window.localStorage.getItem(key),
          rootChildren: document.getElementById('root')?.childElementCount ?? -1,
        }),
        THEME_STORAGE_KEY,
      );

      check(
        state.rootChildren === 0,
        `${browserName} pre-paint ${testCase.name}: app entry was blocked before React mounted`,
      );
      check(
        state.theme === testCase.expected,
        `${browserName} pre-paint ${testCase.name}: expected data-theme=${testCase.expected}, got ${state.theme}`,
      );
      check(
        state.meta === THEME_META_COLORS[testCase.expected],
        `${browserName} pre-paint ${testCase.name}: theme-color mismatch`,
      );
    } finally {
      await context.close();
    }
  }
}

async function auditAuthenticatedThemes(browser) {
  const context = await browser.newContext({
    colorScheme: 'dark',
    viewport: { width: 1280, height: 900 },
  });

  try {
    await login(context);
    const page = await context.newPage();
    const patchBodies = [];

    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/api/v1/me')) {
        patchBodies.push(request.postData() ?? '');
      }
    });

    const waitForThemePatch = () =>
      page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' && response.url().includes('/api/v1/me'),
        { timeout: 15000 },
      );

    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    await page.waitForSelector('#theme-select');

    const initial = await page.locator('#theme-select').inputValue();
    const initialResolved = expectedResolvedTheme(initial, false);
    const target = initial === 'light' ? 'dark' : 'light';

    const targetResponsePromise = waitForThemePatch();
    await page.selectOption('#theme-select', target);
    const targetResponse = await targetResponsePromise;
    await page.waitForTimeout(400);

    check(
      targetResponse.status() === 200,
      `chromium authenticated theme switch PATCHes /me (${targetResponse.status()})`,
    );
    check(
      patchBodies.at(-1)?.includes(`"theme":"${target}"`) ?? false,
      'chromium authenticated theme switch sends only the selected theme',
    );

    let state = await readThemeState(page);
    check(
      state.theme === target && state.stored === target && state.select === target,
      'chromium authenticated theme switch applies the selected theme',
    );

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    await page.waitForSelector('#theme-select');
    state = await readThemeState(page);
    check(
      state.theme === target && state.stored === target && state.select === target,
      'chromium profile theme survives reload',
    );

    await page.goto(`${baseUrl}/me`, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    await page.waitForSelector('select[name="theme"]');

    const profileTheme = await page.locator('select[name="theme"]').inputValue();
    check(profileTheme === target, 'chromium header theme switch synchronizes the profile form');

    const restoreResponsePromise = waitForThemePatch();
    await page.selectOption('#theme-select', initial);
    await restoreResponsePromise;
    await page.waitForTimeout(400);
    state = await readThemeState(page);
    check(
      state.theme === initialResolved && state.stored === initial && state.select === initial,
      'chromium theme restored to the account preference',
    );

    await page.route('**/api/v1/me', (route) => {
      if (route.request().method() === 'PATCH') {
        return route.fulfill({
          status: 500,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'INTERNAL_ERROR', detail: 'Theme save failed' }),
        });
      }

      return route.continue();
    });

    const errorTarget = initial === 'light' ? 'dark' : 'light';
    const errorResponsePromise = waitForThemePatch();
    await page.selectOption('#theme-select', errorTarget);
    const errorResponse = await errorResponsePromise;
    await page.waitForTimeout(400);

    check(errorResponse.status() === 500, 'chromium failed theme save was intercepted');
    state = await readThemeState(page);
    const errorElement = page.locator('#theme-select-error');
    const errorText = (await errorElement.count()) > 0 ? await errorElement.textContent() : null;

    check(
      state.theme === initialResolved && state.stored === initial && state.select === initial,
      'chromium failed theme save rolls back preference and localStorage',
    );
    check(
      errorText?.includes('Не удалось сохранить тему') ?? false,
      'chromium failed theme save shows an explanatory error',
    );
    check(
      (await page.locator('#theme-select').getAttribute('aria-describedby')) ===
        'theme-select-error',
      'chromium theme select references its error via aria-describedby',
    );
  } finally {
    await context.close();
  }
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

    if (themeAuditEnabled) {
      await auditGuestThemes(browser, name);
      await auditThemePrepaint(browser, name);

      if (name === 'chromium' && authenticated) {
        await auditAuthenticatedThemes(browser);
      }
    }

    pass(`${name} viewport/navigation${themeAuditEnabled ? '/theme' : ''} audit completed`);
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
