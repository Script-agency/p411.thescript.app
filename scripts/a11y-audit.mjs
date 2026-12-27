#!/usr/bin/env node
/**
 * UX-03 accessibility audit.
 *
 * Runs automated a11y checks against the running SPA with Playwright:
 * - axe-core WCAG 2.1 A/AA rules when axe-core is available;
 * - built-in DOM checks when axe-core is not installed (duplicate ids,
 *   missing alt, unlabeled controls, broken ARIA references, combobox contract).
 *
 * Neither playwright-core nor axe-core is a package dependency in this offline
 * workspace. Provide them through environment variables or install as dev deps:
 *   PLAYWRIGHT_CORE_PATH=C:\tools\playwright-core
 *   AXE_CORE_PATH=C:\tools\axe-core\axe.min.js
 *
 * Environment:
 *   A11Y_BASE_URL       SPA origin (default http://localhost:5173)
 *   A11Y_BROWSERS       comma list: chromium,chrome,msedge,firefox,webkit (default chromium)
 *   A11Y_PATHS          comma list of guest routes
 *                       (default /,/entries,/search,/login,/register,/forgot-password)
 *   A11Y_EMAIL          account to audit authenticated pages
 *   A11Y_PASSWORD       password for A11Y_EMAIL
 *   A11Y_ADMIN_PATHS=1  include /admin/* pages when signed in as admin
 */

import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const baseUrl = (process.env.A11Y_BASE_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
const browserNames = (process.env.A11Y_BROWSERS ?? 'chromium')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const guestPaths = (
  process.env.A11Y_PATHS ?? '/,/entries,/search,/login,/register,/forgot-password'
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const email = process.env.A11Y_EMAIL?.trim();
const password = process.env.A11Y_PASSWORD ?? '';
const adminPaths = process.env.A11Y_ADMIN_PATHS === '1';

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_CORE_PATH, 'playwright-core', 'playwright'].filter(
    Boolean,
  );

  for (const candidate of candidates) {
    try {
      const resolved =
        candidate.endsWith('.js') || candidate.endsWith('.cjs')
          ? candidate
          : require.resolve(candidate);

      return require(resolved);
    } catch {
      // Try the next candidate.
    }
  }

  console.error(
    'playwright-core is not available. Set PLAYWRIGHT_CORE_PATH or install playwright-core.',
  );
  process.exit(1);
}

function loadAxeSource() {
  const axePath = process.env.AXE_CORE_PATH;

  if (axePath && existsSync(axePath)) {
    return { source: readFileSync(axePath, 'utf8'), path: axePath };
  }

  for (const candidate of ['axe-core/axe.min.js', 'axe-core']) {
    try {
      const resolved = require.resolve(candidate);

      if (resolved.endsWith('.js')) {
        return { source: readFileSync(resolved, 'utf8'), path: resolved };
      }
    } catch {
      // Try the next candidate.
    }
  }

  return null;
}

const playwright = loadPlaywright();
const axe = loadAxeSource();
const browserDefinitions = {
  chromium: { kind: 'chromium' },
  chrome: { kind: 'chromium', channel: 'chrome' },
  msedge: { kind: 'chromium', channel: 'msedge' },
  firefox: { kind: 'firefox' },
  webkit: { kind: 'webkit' },
};

let checks = 0;
const failures = [];

function check(condition, message) {
  checks += 1;

  if (!condition) {
    failures.push(message);
  }
}

async function login(context) {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForTimeout(800);
  await page.close();
}

function builtInAudit() {
  const issues = [];
  const labelText = (element) => {
    const id = element.getAttribute('id');
    const labels = id ? [...document.querySelectorAll(`label[for="${CSS.escape(id)}"]`)] : [];
    const wrapping = element.closest('label');
    if (wrapping) labels.push(wrapping);

    const text = [
      element.getAttribute('aria-label'),
      element.getAttribute('aria-labelledby')
        ? document.getElementById(element.getAttribute('aria-labelledby'))?.textContent
        : '',
      element.getAttribute('title'),
      ...labels.map((label) => label.textContent),
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    return text;
  };

  const isHidden = (element) =>
    element.closest('[hidden], [aria-hidden="true"]') !== null ||
    element.getClientRects().length === 0;

  // Duplicate ids
  const ids = new Map();
  for (const element of document.querySelectorAll('[id]')) {
    ids.set(element.id, (ids.get(element.id) ?? 0) + 1);
  }
  for (const [id, count] of ids) {
    if (count > 1) issues.push(`duplicate id="${id}" (${count})`);
  }

  // Images
  for (const img of document.querySelectorAll('img')) {
    if (img.getAttribute('alt') === null) {
      issues.push(`img without alt: ${img.getAttribute('src') ?? '(no src)'}`);
    }
  }

  // Accessible names for interactive elements
  const interactive = document.querySelectorAll(
    'button, a[href], input:not([type="hidden"]), select, textarea',
  );
  for (const element of interactive) {
    if (isHidden(element)) continue;
    const name = labelText(element);
    if (!name) {
      issues.push(
        `${element.tagName.toLowerCase()} without accessible name (${element.outerHTML.slice(0, 100)})`,
      );
    }
  }

  // Broken ARIA references
  for (const attribute of [
    'aria-labelledby',
    'aria-describedby',
    'aria-controls',
    'aria-activedescendant',
  ]) {
    for (const element of document.querySelectorAll(`[${attribute}]`)) {
      for (const id of (element.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean)) {
        if (!document.getElementById(id)) {
          issues.push(`${attribute}="${id}" references a missing element`);
        }
      }
    }
  }

  // Combobox contract (global search)
  for (const element of document.querySelectorAll('[role="combobox"]')) {
    if (!element.hasAttribute('aria-expanded')) {
      issues.push('combobox without aria-expanded');
    }
    const controls = element.getAttribute('aria-controls');
    if (!controls || !document.getElementById(controls)) {
      issues.push('combobox without a valid aria-controls target');
    }
  }

  return issues;
}

async function auditPage(page, browserName, path) {
  await page.goto(`${baseUrl}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);

  if (axe) {
    await page.addScriptTag({ content: axe.source });
    const results = await page.evaluate(async () =>
      window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      }),
    );

    check(
      results.violations.length === 0,
      `${browserName} ${path}: axe violations: ${results.violations
        .map((item) => `${item.id} (${item.nodes.length})`)
        .join(', ')}`,
    );
    for (const violation of results.violations) {
      console.log(`  [axe] ${path} ${violation.id}: ${violation.help}`);
      for (const node of violation.nodes.slice(0, 3)) {
        console.log(`        ${node.target.join(' ')}`);
      }
    }
    checks += 1;
    return;
  }

  const issues = await page.evaluate(builtInAudit);
  check(issues.length === 0, `${browserName} ${path}: ${issues.join('; ')}`);
}

async function runBrowser(name) {
  const definition = browserDefinitions[name];

  if (!definition) {
    throw new Error(`Unknown browser: ${name}`);
  }

  const browser = await playwright[definition.kind].launch({
    headless: true,
    ...(definition.channel ? { channel: definition.channel } : {}),
  });
  const context = await browser.newContext({ colorScheme: 'dark' });

  try {
    if (email) {
      await login(context);
    }

    const paths = [...guestPaths];

    if (email) {
      paths.push('/me', '/me/entries', '/entries/new');
      if (adminPaths) {
        paths.push(
          '/admin/users',
          '/admin/categories',
          '/admin/tags',
          '/admin/audit',
          '/admin/settings',
        );
      }
    }

    for (const path of paths) {
      const page = await context.newPage();
      try {
        await auditPage(page, name, path);
      } finally {
        await page.close();
      }
    }

    console.log(
      `${name}: built-in DOM checks${axe ? ' + axe-core' : ''} completed for ${paths.length} pages`,
    );
  } finally {
    await context.close();
    await browser.close();
  }
}

if (!axe) {
  console.log('axe-core not found; running built-in DOM accessibility checks only.');
}

for (const name of browserNames) {
  await runBrowser(name);
}

console.log(`\n${checks} checks, ${failures.length} failures`);

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`FAIL ${failure}`);
  }
  process.exitCode = 1;
}
