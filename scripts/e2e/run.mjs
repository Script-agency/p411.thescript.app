#!/usr/bin/env node
/**
 * QA-01 MVP E2E suite.
 *
 * Uses the Playwright API when playwright-core/playwright is available
 * (PLAYWRIGHT_CORE_PATH or installed dependency) and falls back to the
 * dependency-free CDP driver for the offline workspace. Runs headless,
 * creates isolated fixtures through API/Mailpit/seed, captures screenshots
 * and HTML on failures and writes JSON + Markdown reports to .tools/e2e-report.
 *
 * Environment:
 *   E2E_BASE_URL       SPA origin (default http://localhost:5173)
 *   E2E_API_URL        API base (default http://localhost:3000/api/v1)
 *   E2E_MAILPIT_URL    Mailpit API origin (default http://localhost:8025)
 *   E2E_DRIVER         auto | playwright | cdp (default auto)
 *   E2E_BROWSER        playwright browser name (default chromium)
 *   E2E_BROWSER_CHANNEL e.g. chrome for CI runners with installed Chrome
 *   E2E_BROWSER_EXE    Chromium-based browser binary for the CDP driver
 *   E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD  pre-created admin on stage
 *   E2E_SKIP_DB_SEED=1 disable direct DB seed actions (remote stage)
 *   E2E_ONLY           comma-separated test id prefixes to run
 *   E2E_REPORT_DIR     report directory (default .tools/e2e-report)
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ApiClient,
  E2eApiError,
  createMailpitClient,
  createVerifiedUser,
  loadDotEnv,
  runSeedAction,
  uniqueEmail,
  uniqueTitle,
} from './lib/api.mjs';
import { launchBrowser } from './lib/driver.mjs';
import {
  assertNoText,
  assertText,
  clickByText,
  clickInDialog,
  fillByLabel,
  getPathname,
  loginViaUi,
  readClipboard,
  selectByLabel,
  waitForAuthenticated,
  waitForPath,
  waitForSelectOption,
  waitForText,
} from './lib/ui.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..', '..');
const dotEnv = loadDotEnv(root);
const config = {
  webUrl: (process.env.E2E_BASE_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
  apiUrl: (process.env.E2E_API_URL ?? 'http://localhost:3000/api/v1').replace(/\/+$/, ''),
  mailpitUrl: (process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025').replace(/\/+$/, ''),
  reportDir: resolve(root, process.env.E2E_REPORT_DIR ?? '.tools/e2e-report'),
  only: (process.env.E2E_ONLY ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
  skipDbSeed: process.env.E2E_SKIP_DB_SEED === '1',
};
const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const state = {};
const apiUrl = config.apiUrl;
const mailpit = createMailpitClient(config.mailpitUrl);
const tests = [];

function test(id, title, fn) {
  tests.push({ id, title, fn });
}

function logLine(message) {
  console.log(message);
}

function createAssertions(page) {
  return {
    async text(text, message) {
      await waitForText(page, text);
      await assertText(page, text, message);
    },
    async noText(text, message) {
      await assertNoText(page, text, message);
    },
    async path(pattern, message) {
      await waitForPath(page, pattern);
      const pathname = await getPathname(page);

      if (!pattern.test(pathname)) {
        throw new Error(`${message ?? 'Unexpected path'}: ${pathname}`);
      }
    },
    check(condition, message) {
      if (!condition) {
        throw new Error(message);
      }
    },
    equal(actual, expected, message) {
      if (actual !== expected) {
        throw new Error(
          `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
        );
      }
    },
    includes(actual, expected, message) {
      if (!String(actual ?? '').includes(expected)) {
        throw new Error(
          `${message}: expected to include ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
        );
      }
    },
  };
}

function makeSeedRunner() {
  return (action, email) => {
    if (config.skipDbSeed) {
      throw new Error(`DB seed action ${action} is disabled by E2E_SKIP_DB_SEED`);
    }

    return runSeedAction(root, dotEnv, action, email);
  };
}

test(
  'main-flow',
  'Регистрация → email → вход → профиль → статья → публикация → поиск → код → комментарий',
  async (t) => {
    const page = await t.newPage();
    const assert = createAssertions(page);
    const email = uniqueEmail('e2e-main', runId);
    const password = 'StrongPass123!';
    const displayName = `E2E Main ${runId}`;
    const title = uniqueTitle('E2E статья о retry', runId);
    const description = `Описание записи ${runId}`;
    const tag = `e2e-tag-${runId}`;
    const code = `function retry(fn) {\n  return fn();\n}`;
    const bodyMd = `## Пример кода\n\n\`\`\`javascript\n${code}\n\`\`\`\n\nТекст статьи ${runId}.`;
    const comment = `Комментарий E2E ${runId}`;

    await t.step('регистрация через UI и письмо подтверждения', async () => {
      const before = await mailpit.snapshotIds();
      await page.goto('/register');
      await page.waitForSelector('input[name="email"]');
      await page.fill('input[name="email"]', email);
      await page.fill('input[name="displayName"]', displayName);
      await page.fill('input[name="password"]', password);
      await clickByText(page, 'Зарегистрироваться', 'button[type="submit"]');
      await assert.text('Проверьте почту');
      await assert.text('Аккаунт создан');

      const verification = await mailpit.waitForLink(email, 'verify-email', {
        excludeIds: before,
        timeout: 30000,
      });

      await page.goto(verification.url);
      await assert.text('Email подтверждён');
    });

    await t.step('вход в аккаунт', async () => {
      await loginViaUi(page, email, password, displayName);
      await assert.path(/^\/$/);
      await waitForAuthenticated(page, displayName);
    });

    await t.step('профиль: сохранение должности и стека', async () => {
      await page.goto('/me');
      await page.waitForSelector('input[name="displayName"]');
      await fillByLabel(page, 'Должность', 'QA Engineer');
      await fillByLabel(page, 'Стек', 'Node.js, SQL');
      await clickByText(page, 'Сохранить профиль', 'button[type="submit"]');
      await assert.text('Профиль сохранён.');
      await page.goto('/me');
      await page.waitForSelector('input[name="jobTitle"]');

      const values = await page.evaluate(() => ({
        jobTitle: document.querySelector('input[name="jobTitle"]')?.value,
        stack: document.querySelector('input[name="stack"]')?.value,
      }));

      assert.equal(values.jobTitle, 'QA Engineer', 'Сохранённая должность');
      assert.equal(values.stack, 'Node.js, SQL', 'Сохранённый стек');
    });

    await t.step('создание статьи, категория, теги и публикация', async () => {
      await page.goto('/entries/new');
      await page.waitForSelector('input[placeholder^="Например"]');
      await selectByLabel(page, 'Тип', 'Статья');
      await waitForSelectOption(page, 'Категория', 'Backend');
      await selectByLabel(page, 'Категория', 'Backend');
      await fillByLabel(page, 'Заголовок', title);
      await fillByLabel(page, 'Описание', description);
      await fillByLabel(page, 'Язык программирования', 'javascript');
      await page.fill('input[placeholder="Добавить тег"]', tag);
      await clickByText(page, 'Добавить', 'button');
      await page.fill('input[placeholder="Добавить тег"]', 'playwright');
      await clickByText(page, 'Добавить', 'button');
      await assert.text(tag);
      await page.fill('textarea[aria-label="Markdown-редактор"]', bodyMd);
      await clickByText(page, 'Опубликовать', 'button');
      await waitForPath(page, /^\/entries\/[0-9a-f-]{36}$/i);
      const pathname = await getPathname(page);
      const entryId = pathname.split('/').pop();

      state.mainUser = { email, password, displayName };
      state.mainEntryId = entryId;
      state.mainEntryTitle = title;
      state.mainEntryDescription = description;
      state.mainComment = comment;
      state.mainCode = code;

      await assert.text(title);
      await assert.text('Опубликована');
    });

    await t.step('копирование блока кода в буфер обмена', async () => {
      await page.waitForSelector('.code-block-copy');
      await page.bringToFront();
      await page.click('.code-block-copy');
      await assert.text('Скопировано');
      const clipboard = await readClipboard(page);
      assert.includes(clipboard, 'function retry(fn)', 'Буфер обмена после копирования кода');
      assert.includes(clipboard, 'return fn();', 'Буфер обмена содержит тело функции');
    });

    await t.step('добавление комментария к записи', async () => {
      await page.waitForSelector('textarea[aria-label="Текст комментария"]');
      await page.fill('textarea[aria-label="Текст комментария"]', comment);
      await clickByText(page, 'Добавить комментарий', 'button');
      await assert.text(comment);
    });

    await t.step('поиск опубликованной записи через шапку', async () => {
      const publicApi = new ApiClient(apiUrl);
      const indexDeadline = Date.now() + 30000;
      let indexed = false;

      while (Date.now() < indexDeadline) {
        const response = await publicApi.search(title);

        if (response.items.some((item) => item.id === state.mainEntryId)) {
          indexed = true;
          break;
        }

        await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
      }

      assert.check(indexed, 'Запись не появилась в поисковом индексе за 30 секунд');

      await page.fill('.global-search-input', title);
      await clickByText(page, 'Найти', '.global-search button');
      await waitForPath(page, /^\/search$/);
      await page.waitForSelector('.search-result-card', { timeout: 25000 });
      await assert.text(title);
    });
  },
);

test('auth-negatives', 'Негативные сценарии входа и восстановления пароля', async (t) => {
  const seed = makeSeedRunner();
  const page = await t.newPage();
  const assert = createAssertions(page);
  const mainUser = state.mainUser;

  if (!mainUser) {
    throw new Error(
      'main-flow must run before auth-negatives (use E2E_ONLY=main-flow,auth-negatives)',
    );
  }

  await t.step('неверный пароль показывает понятную ошибку', async () => {
    await page.goto('/login');
    await page.waitForSelector('input[name="email"]');
    await page.fill('input[name="email"]', mainUser.email);
    await page.fill('input[name="password"]', 'WrongPassword123!');
    await clickByText(page, 'Войти', 'button[type="submit"]');
    await assert.text('Неверный email или пароль');
    await assert.path(/^\/login$/);
  });

  await t.step('просроченный токен сброса пароля отклоняется', async () => {
    const before = await mailpit.snapshotIds();
    await page.goto('/forgot-password');
    await page.waitForSelector('input[name="email"]');
    await page.fill('input[name="email"]', mainUser.email);
    await clickByText(page, 'Отправить ссылку', 'button[type="submit"]');
    await assert.text('Если аккаунт с таким email существует');

    const reset = await mailpit.waitForLink(mainUser.email, 'reset-password', {
      excludeIds: before,
      timeout: 30000,
    });
    let resetUrl = reset.url;

    if (!config.skipDbSeed) {
      seed('expire-reset', mainUser.email);
    } else {
      const url = new URL(reset.url);
      url.searchParams.set('token', 'expired-invalid-token');
      resetUrl = url.toString();
    }

    await page.goto(resetUrl);
    await page.waitForSelector('input[name="password"]');
    await page.fill('input[name="password"]', 'NewStrongPass123!');
    await page.fill('input[name="passwordConfirmation"]', 'NewStrongPass123!');
    await clickByText(page, 'Изменить пароль', 'button[type="submit"]');
    await assert.text('Ссылка недействительна или её срок действия истёк');
    await assert.path(/^\/reset-password$/);
  });

  await t.step('восстановление пароля по валидной ссылке и вход с новым паролем', async () => {
    const before = await mailpit.snapshotIds();
    await page.goto('/forgot-password');
    await page.waitForSelector('input[name="email"]');
    await page.fill('input[name="email"]', mainUser.email);
    await clickByText(page, 'Отправить ссылку', 'button[type="submit"]');
    await assert.text('Если аккаунт с таким email существует');

    const reset = await mailpit.waitForLink(mainUser.email, 'reset-password', {
      excludeIds: before,
      timeout: 30000,
    });

    await page.goto(reset.url);
    await page.waitForSelector('input[name="password"]');
    const newPassword = 'NewStrongPass123!';
    await page.fill('input[name="password"]', newPassword);
    await page.fill('input[name="passwordConfirmation"]', newPassword);
    await clickByText(page, 'Изменить пароль', 'button[type="submit"]');
    await waitForPath(page, /^\/login$/);
    await assert.text('Пароль изменён. Войдите с новым паролем.');

    const oldLogin = new ApiClient(apiUrl);
    let oldPasswordRejected = false;

    try {
      await oldLogin.login(mainUser.email, mainUser.password);
    } catch (error) {
      oldPasswordRejected = error instanceof E2eApiError && error.status === 401;
    }

    assert.check(oldPasswordRejected, 'Старый пароль должен быть отклонён после сброса');

    await page.fill('input[name="email"]', mainUser.email);
    await page.fill('input[name="password"]', newPassword);
    await clickByText(page, 'Войти', 'button[type="submit"]');
    await waitForPath(page, /^\/$/);
    await waitForAuthenticated(page, mainUser.displayName);
    mainUser.password = newPassword;
  });
});

test(
  'permissions-guest',
  'Гость: чтение и копирование кода, но нет создания и комментариев',
  async (t) => {
    const page = await t.newPage();
    const assert = createAssertions(page);
    const entryId = state.mainEntryId;
    const title = state.mainEntryTitle;

    if (!entryId) {
      throw new Error('main-flow must run before permissions-guest');
    }

    await t.step('гость видит опубликованную запись и может копировать код', async () => {
      await page.goto(`/entries/${entryId}`);
      await assert.text(title);
      await page.waitForSelector('.code-block-copy');
      const hasCommentForm = await page.evaluate(
        () => document.querySelector('textarea[aria-label="Текст комментария"]') !== null,
      );
      assert.check(!hasCommentForm, 'Гость не должен видеть форму комментария');
      await assert.text('чтобы оставить комментарий');
      await page.bringToFront();
      await page.click('.code-block-copy');
      await assert.text('Скопировано');
    });

    await t.step('гость не может открыть создание записи', async () => {
      await page.goto('/entries/new');
      await assert.text('Нужен вход');
      await assert.text('Создавать записи могут только авторизованные пользователи.');
    });
  },
);

test('permissions-user', 'Пользователь не может редактировать чужую запись', async (t) => {
  const page = await t.newPage();
  const assert = createAssertions(page);
  const entryId = state.mainEntryId;
  const other = await createVerifiedUser(apiUrl, mailpit, 'e2e-other', runId, {
    displayName: `Другой пользователь ${runId}`,
  });

  if (!entryId) {
    throw new Error('main-flow must run before permissions-user');
  }

  await t.step('второй пользователь входит и не получает прав на чужую запись', async () => {
    await loginViaUi(page, other.email, other.password, other.displayName);
    await page.goto(`/entries/${entryId}`);
    await assert.text(state.mainEntryTitle);
    await assertNoText(page, 'Редактировать');
    await page.goto(`/entries/${entryId}/edit`);
    await assert.text('Недостаточно прав');
    await assert.text('Редактировать можно только свои записи.');
  });
});

test('search-empty', 'Пустая поисковая выдача', async (t) => {
  const page = await t.newPage();
  const assert = createAssertions(page);
  const query = `e2e-none-${runId}-${Date.now()}`;

  await t.step('пустой результат показывает пояснение и действия', async () => {
    await page.goto(`/search?q=${encodeURIComponent(query)}`);
    await assert.text('Ничего не найдено');
    await assert.text('Попробуйте изменить запрос или снять часть фильтров.');
    await assert.text('Очистить поиск');
  });
});

test(
  'admin-block',
  'Администратор блокирует пользователя, сессии отзываются, событие в аудите',
  async (t) => {
    const seed = makeSeedRunner();
    const adminPage = await t.newPage();
    const adminAssert = createAssertions(adminPage);
    const targetContext = await t.createContext();
    const targetPage = await targetContext.newPage();
    const targetAssert = createAssertions(targetPage);
    const target = await createVerifiedUser(apiUrl, mailpit, 'e2e-target', runId, {
      displayName: `Цель блокировки ${runId}`,
    });
    await target.api.login(target.email, target.password);

    let admin;
    let adminPassword;

    if (process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD) {
      admin = { email: process.env.E2E_ADMIN_EMAIL, api: new ApiClient(apiUrl) };
      adminPassword = process.env.E2E_ADMIN_PASSWORD;
      await admin.api.login(admin.email, adminPassword);
    } else {
      const createdAdmin = await createVerifiedUser(apiUrl, mailpit, 'e2e-admin', runId, {
        displayName: `Администратор E2E ${runId}`,
      });
      admin = createdAdmin;
      adminPassword = createdAdmin.password;

      if (config.skipDbSeed) {
        throw new Error('Set E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD when E2E_SKIP_DB_SEED=1');
      }

      seed('make-admin', admin.email);
      await admin.api.login(admin.email, adminPassword);
      const me = await admin.api.me();

      if (me.globalRole !== 'admin') {
        throw new Error('Seed did not promote the admin fixture');
      }
    }

    await t.step('целевой пользователь входит и открывает профиль', async () => {
      await loginViaUi(targetPage, target.email, target.password, target.displayName);
      await targetPage.goto('/me');
      await targetAssert.text('Профиль и настройки');
      await targetAssert.text(target.displayName);
    });

    await t.step('администратор блокирует пользователя через UI и подтверждение', async () => {
      const adminMe = await admin.api.me();
      await loginViaUi(adminPage, admin.email, adminPassword, adminMe.displayName);
      await adminPage.goto('/admin/users');
      await adminAssert.text('Пользователи');
      await adminPage.waitForSelector('.admin-toolbar input[type="search"]');
      await adminPage.fill('.admin-toolbar input[type="search"]', target.email);
      await clickByText(adminPage, 'Найти', '.admin-toolbar button[type="submit"]');
      await adminAssert.text(target.email);
      await adminPage.waitForSelector(
        `button[aria-label="Заблокировать пользователя ${target.email}"]`,
      );
      await adminPage.click(`button[aria-label="Заблокировать пользователя ${target.email}"]`);
      await adminPage.waitForSelector('[role="alertdialog"]');
      await adminAssert.text('Подтвердите действие с пользователем');
      await adminAssert.text('Все его сессии будут завершены');
      await clickInDialog(adminPage, 'Подтвердить');
      await adminAssert.text('Пользователь заблокирован, сессии завершены.');
    });

    await t.step(
      'старый access-токен и refresh-сессия пользователя перестают работать',
      async () => {
        let accessStatus = null;
        let accessCode = null;

        try {
          await target.api.me();
        } catch (error) {
          if (error instanceof E2eApiError) {
            accessStatus = error.status;
            accessCode = error.code;
          } else {
            throw error;
          }
        }

        if (![401, 403].includes(accessStatus)) {
          throw new Error(
            `Ожидался отказ старого access-токена (401/403), получено ${accessStatus} ${accessCode}`,
          );
        }

        const blockedLogin = new ApiClient(apiUrl);
        let blockedLoginStatus = null;
        let blockedLoginCode = null;

        try {
          await blockedLogin.login(target.email, target.password);
        } catch (error) {
          if (error instanceof E2eApiError) {
            blockedLoginStatus = error.status;
            blockedLoginCode = error.code;
          } else {
            throw error;
          }
        }

        if (blockedLoginStatus !== 403 || blockedLoginCode !== 'ACCOUNT_BLOCKED') {
          throw new Error(
            `Ожидался 403 ACCOUNT_BLOCKED при входе заблокированного пользователя, получено ${blockedLoginStatus} ${blockedLoginCode}`,
          );
        }

        let refreshStatus = null;

        try {
          await target.api.refresh();
        } catch (error) {
          if (error instanceof E2eApiError) {
            refreshStatus = error.status;
          } else {
            throw error;
          }
        }

        if (![401, 403].includes(refreshStatus)) {
          throw new Error(`Ожидался отказ refresh после блокировки, получено ${refreshStatus}`);
        }
      },
    );

    await t.step('браузерная сессия пользователя завершается после блокировки', async () => {
      await targetPage.goto('/me');
      await targetAssert.text('Нужен вход');
    });

    await t.step('журнал аудита и разделы админки доступны администратору', async () => {
      await adminPage.goto('/admin/audit');
      await adminAssert.text('Журнал аудита');
      await adminAssert.text('Блокировка пользователя');
      await adminPage.goto('/admin/categories');
      await adminAssert.text('Дерево категорий');
      await adminAssert.text('Backend');
      await adminPage.goto('/admin/tags');
      await adminAssert.text('Список тегов');
      await adminPage.goto('/admin/settings');
      await adminAssert.text('Настройки платформы');
      await adminPage.waitForSelector('input[type="number"]');
    });
  },
);

test(
  'refresh-multitab',
  'Одновременное открытие двух вкладок не отзывает refresh-сессию',
  async (t) => {
    const user = await createVerifiedUser(apiUrl, mailpit, 'e2e-tabs', runId, {
      displayName: `Пользователь вкладок ${runId}`,
    });
    const page1 = await t.newPage();
    const page2 = await t.newPage();
    const assert1 = createAssertions(page1);
    const assert2 = createAssertions(page2);

    await t.step('вход и параллельный старт двух вкладок с общим cookie', async () => {
      await loginViaUi(page1, user.email, user.password, user.displayName);
      await Promise.all([page1.goto('/entries'), page2.goto('/entries')]);
      await waitForAuthenticated(page1, user.displayName, 20000);
      await waitForAuthenticated(page2, user.displayName, 20000);
      await assert1.path(/^\/entries$/);
      await assert2.path(/^\/entries$/);
    });

    await t.step('вкладки остаются авторизованными после перезагрузки', async () => {
      await page1.waitForTimeout(300);
      await page1.reload();
      await waitForAuthenticated(page1, user.displayName, 20000);
      await assert1.text('Выйти');
      await assert2.text('Выйти');
      await page1.goto('/me');
      await assert1.text('Профиль и настройки');
      await assert1.text(user.displayName);
    });
  },
);

async function run() {
  rmSync(config.reportDir, { recursive: true, force: true });
  mkdirSync(config.reportDir, { recursive: true });
  const screenshotsDir = resolve(config.reportDir, 'screenshots');
  mkdirSync(screenshotsDir, { recursive: true });

  const selectedTests = config.only.length
    ? tests.filter((item) => config.only.some((prefix) => item.id.startsWith(prefix)))
    : tests;
  const browser = await launchBrowser();
  const startedAt = new Date();
  const results = [];
  let passed = 0;
  let failed = 0;

  logLine(
    `E2E: ${selectedTests.length} tests, driver=${browser.driverName}, web=${config.webUrl}, api=${config.apiUrl}`,
  );

  for (const item of selectedTests) {
    const testStarted = Date.now();
    const contexts = new Set();
    const pages = [];
    const steps = [];
    let primaryContext = null;

    async function createTrackedContext() {
      const context = await browser.newContext({
        baseURL: config.webUrl,
        viewport: { width: 1280, height: 900 },
      });
      contexts.add(context);
      return context;
    }

    async function createTrackedPage(context = primaryContext) {
      const page = await context.newPage();
      pages.push(page);
      return page;
    }

    const testContext = {
      state,
      config,
      async newPage() {
        return createTrackedPage(primaryContext);
      },
      async createContext() {
        const context = await createTrackedContext();
        return {
          newPage: () => createTrackedPage(context),
        };
      },
      async step(name, fn) {
        const stepStarted = Date.now();
        logLine(`  [${item.id}] ${name}...`);

        try {
          await fn();
          const duration = Date.now() - stepStarted;
          steps.push({ name, status: 'passed', durationMs: duration });
          logLine(`    ok (${duration}ms)`);
        } catch (error) {
          const duration = Date.now() - stepStarted;
          steps.push({
            name,
            status: 'failed',
            durationMs: duration,
            error: error instanceof Error ? error.message : String(error),
          });
          throw error;
        }
      },
    };

    primaryContext = await createTrackedContext();

    try {
      await item.fn(testContext);
      passed += 1;
      const duration = Date.now() - testStarted;
      results.push({
        id: item.id,
        title: item.title,
        status: 'passed',
        durationMs: duration,
        steps,
        screenshots: [],
      });
      logLine(`PASS ${item.id} — ${item.title} (${duration}ms)`);
    } catch (error) {
      failed += 1;
      const duration = Date.now() - testStarted;
      const screenshots = [];
      const htmlFiles = [];

      for (let index = 0; index < pages.length; index += 1) {
        const page = pages[index];

        try {
          const screenshotFile = resolve(screenshotsDir, `${item.id}-${index + 1}.png`);
          await page.screenshot({ path: screenshotFile });
          screenshots.push(relative(root, screenshotFile).replace(/\\/g, '/'));

          const html = await page.evaluate(() => document.documentElement.outerHTML);
          const htmlFile = resolve(screenshotsDir, `${item.id}-${index + 1}.html`);
          writeFileSync(htmlFile, html, 'utf8');
          htmlFiles.push(relative(root, htmlFile).replace(/\\/g, '/'));
        } catch {
          // Page might be closed or crashed; keep the primary error.
        }
      }

      results.push({
        id: item.id,
        title: item.title,
        status: 'failed',
        durationMs: duration,
        steps,
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
        screenshots,
        htmlFiles,
      });
      logLine(`FAIL ${item.id} — ${item.title} (${duration}ms): ${error?.message ?? error}`);
    } finally {
      for (const context of contexts) {
        await context.close().catch(() => undefined);
      }
    }
  }

  await browser.close();

  const finishedAt = new Date();
  const report = {
    runId,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    environment: {
      driver: browser.driverName,
      webUrl: config.webUrl,
      apiUrl: config.apiUrl,
      mailpitUrl: config.mailpitUrl,
      browser: browser.executable,
    },
    summary: { total: results.length, passed, failed },
    results,
  };
  writeFileSync(resolve(config.reportDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

  const markdown = [
    '# E2E-отчёт QA-01',
    '',
    `- Запуск: \`${runId}\``,
    `- Дата: ${startedAt.toISOString()}`,
    `- Драйвер: \`${browser.driverName}\``,
    `- SPA: ${config.webUrl}`,
    `- API: ${config.apiUrl}`,
    `- Итого: ${passed} passed, ${failed} failed из ${results.length}`,
    '',
    '| Сценарий | Статус | Длительность | Шаги |',
    '| --- | --- | --- | --- |',
    ...results.map((result) => {
      const stepMarks = result.steps
        .map((step) => `${step.status === 'passed' ? '✓' : '✗'} ${step.name}`)
        .join('<br>');
      return `| \`${result.id}\` — ${result.title} | ${result.status === 'passed' ? 'passed' : 'FAILED'} | ${result.durationMs} ms | ${stepMarks} |`;
    }),
    '',
    ...(failed > 0
      ? [
          '## Ошибки',
          '',
          ...results
            .filter((result) => result.status === 'failed')
            .flatMap((result) => [
              `### ${result.id}`,
              '',
              '```text',
              result.error ?? '',
              '```',
              '',
              ...(result.screenshots?.length
                ? [`Скриншоты: ${result.screenshots.map((file) => `\`${file}\``).join(', ')}`, '']
                : []),
            ]),
        ]
      : []),
  ].join('\n');
  writeFileSync(resolve(config.reportDir, 'report.md'), markdown, 'utf8');

  logLine(
    `\nИтого: ${passed} passed, ${failed} failed. Отчёт: ${relative(root, resolve(config.reportDir, 'report.md'))}`,
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
