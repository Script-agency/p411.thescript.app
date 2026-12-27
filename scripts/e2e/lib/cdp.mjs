/**
 * Dependency-free Chromium DevTools Protocol driver used as a fallback for
 * QA-01 E2E when playwright-core is not installed (offline workspace).
 *
 * It implements the small subset of the Playwright page/context API used by
 * scripts/e2e/run.mjs. When playwright-core is available, the runner uses it
 * directly instead of this adapter.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function findBrowserExecutable() {
  const explicit = process.env.E2E_BROWSER_EXE;

  if (explicit && existsSync(explicit)) {
    return explicit;
  }

  const localAppData = process.env.LOCALAPPDATA ?? '';
  const playwrightCache = localAppData ? join(localAppData, 'ms-playwright') : '';
  const candidates = [];

  if (playwrightCache && existsSync(playwrightCache)) {
    const chromiumDirs = readdirSync(playwrightCache)
      .filter((name) => name.startsWith('chromium-'))
      .sort()
      .reverse();

    for (const dir of chromiumDirs) {
      candidates.push(
        join(playwrightCache, dir, 'chrome-win64', 'chrome.exe'),
        join(playwrightCache, dir, 'chrome-win', 'chrome.exe'),
        join(playwrightCache, dir, 'chrome-linux64', 'chrome'),
        join(playwrightCache, dir, 'chrome-linux', 'chrome'),
        join(playwrightCache, dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      );
    }
  }

  candidates.push(
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  );

  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

class CdpConnection {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
  }

  async connect() {
    this.ws = new WebSocket(this.url);

    await new Promise((resolve, reject) => {
      const onOpen = () => {
        this.ws.removeEventListener('error', onError);
        resolve();
      };
      const onError = (event) => {
        this.ws.removeEventListener('open', onOpen);
        reject(new Error(`CDP WebSocket error: ${event?.message ?? 'connection failed'}`));
      };

      this.ws.addEventListener('open', onOpen, { once: true });
      this.ws.addEventListener('error', onError, { once: true });
    });

    this.ws.addEventListener('message', (event) => {
      let message;

      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject, method } = this.pending.get(message.id);
        this.pending.delete(message.id);

        if (message.error) {
          reject(
            new Error(`CDP ${method}: ${message.error.message ?? JSON.stringify(message.error)}`),
          );
        } else {
          resolve(message.result ?? {});
        }
      }
    });

    this.ws.addEventListener('close', () => {
      this.closed = true;

      for (const { reject, method } of this.pending.values()) {
        reject(new Error(`CDP connection closed while waiting for ${method}`));
      }

      this.pending.clear();
    });
  }

  send(method, params = {}, sessionId) {
    if (this.closed) {
      return Promise.reject(new Error(`CDP connection is closed (${method})`));
    }

    const id = this.nextId++;
    const payload = { id, method, params };

    if (sessionId) {
      payload.sessionId = sessionId;
    }

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFileWithContent(path, timeoutMs = 15000) {
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    if (existsSync(path)) {
      const content = readFileSync(path, 'utf8').trim();

      if (content.includes('\n')) {
        return content;
      }
    }

    await delay(100);
  }

  throw new Error(`Timed out waiting for ${path}`);
}

async function createCdpPage(connection, browserContextId, options) {
  const viewport = options.viewport ?? { width: 1280, height: 900 };
  const { targetId } = await connection.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await connection.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });

  await connection.send('Page.enable', {}, sessionId);
  await connection.send('Runtime.enable', {}, sessionId);
  await connection.send('Network.enable', {}, sessionId);
  await connection.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    },
    sessionId,
  );

  async function evaluate(fn, arg) {
    const expression =
      typeof fn === 'function'
        ? `(${fn.toString()})(${arg === undefined ? 'undefined' : JSON.stringify(arg)})`
        : String(fn);
    const response = await connection.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      },
      sessionId,
    );

    if (response.exceptionDetails) {
      const details = response.exceptionDetails;
      const description = details.exception?.description ?? details.text ?? 'evaluation failed';
      throw new Error(description);
    }

    const remote = response.result;

    if (!remote) {
      return undefined;
    }

    if (remote.type === 'undefined') {
      return undefined;
    }

    if (Object.prototype.hasOwnProperty.call(remote, 'value')) {
      return remote.value;
    }

    return remote.unserializableValue ?? remote.description ?? null;
  }

  async function waitForReady(timeoutMs = 15000) {
    await waitForFunction(() => document.readyState === 'complete', undefined, {
      timeout: timeoutMs,
    });
  }

  async function waitForFunction(pageFunction, arg, waitOptions = {}) {
    const timeout = waitOptions.timeout ?? 15000;
    const interval = waitOptions.interval ?? 100;
    const started = Date.now();
    let lastError = null;

    while (Date.now() - started < timeout) {
      try {
        const result = await evaluate(pageFunction, arg);

        if (result) {
          return result;
        }
      } catch (error) {
        lastError = error;
      }

      await delay(interval);
    }

    const url = await evaluate(() => location.href).catch(() => 'unknown');
    throw new Error(
      `waitForFunction timed out after ${timeout}ms at ${url}${lastError ? `: ${lastError.message}` : ''}`,
    );
  }

  async function waitForSelector(selector, waitOptions = {}) {
    const timeout = waitOptions.timeout ?? 15000;
    const state = waitOptions.state ?? 'visible';

    await waitForFunction(
      ({ selector, state }) => {
        const element = document.querySelector(selector);

        if (!element) {
          return false;
        }

        if (state === 'attached') {
          return true;
        }

        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          style.opacity !== '0' &&
          rect.width > 0 &&
          rect.height > 0
        );
      },
      { selector, state },
      { timeout },
    );
  }

  return {
    sessionId,
    targetId,
    context: options.contextMarker,
    async goto(url) {
      const target = new URL(url, options.baseURL).href;
      await connection.send('Page.navigate', { url: target }, sessionId);
      await waitForReady();
    },
    async reload() {
      await connection.send('Page.reload', {}, sessionId);
      await waitForReady();
    },
    async url() {
      return evaluate(() => location.href);
    },
    async evaluate(fn, arg) {
      return evaluate(fn, arg);
    },
    async waitForFunction(fn, arg, waitOptions) {
      return waitForFunction(fn, arg, waitOptions);
    },
    async waitForSelector(selector, waitOptions) {
      return waitForSelector(selector, waitOptions);
    },
    async waitForTimeout(ms) {
      await delay(ms);
    },
    async click(selector) {
      await evaluate((selector) => {
        const element = document.querySelector(selector);

        if (!element) {
          throw new Error(`Element not found: ${selector}`);
        }

        if (element.disabled) {
          throw new Error(`Element is disabled: ${selector}`);
        }

        element.scrollIntoView({ block: 'center', inline: 'center' });
        element.click();
        return true;
      }, selector);
    },
    async fill(selector, value) {
      await evaluate(
        ({ selector, value }) => {
          const element = document.querySelector(selector);

          if (!element) {
            throw new Error(`Element not found: ${selector}`);
          }

          element.focus();
          const prototype =
            element instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement.prototype
              : element instanceof HTMLSelectElement
                ? HTMLSelectElement.prototype
                : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;

          if (setter) {
            setter.call(element, value);
          } else {
            element.value = value;
          }

          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        },
        { selector, value },
      );
    },
    async selectOption(selector, value) {
      await this.fill(selector, value);
    },
    async textContent(selector) {
      return evaluate((selector) => {
        const element = document.querySelector(selector);
        return element ? element.textContent : null;
      }, selector);
    },
    async bringToFront() {
      await connection.send('Page.bringToFront', {}, sessionId).catch(() => undefined);
    },
    async screenshot({ path }) {
      const { data } = await connection.send(
        'Page.captureScreenshot',
        { format: 'png', captureBeyondViewport: false },
        sessionId,
      );
      writeFileSync(path, Buffer.from(data, 'base64'));
    },
    async close() {
      await connection.send('Target.closeTarget', { targetId }, undefined).catch(() => undefined);
    },
  };
}

export async function launchCdpBrowser() {
  const executable = findBrowserExecutable();

  if (!executable) {
    throw new Error(
      'No Chromium-based browser found. Set E2E_BROWSER_EXE or install Chrome/Chromium/Edge.',
    );
  }

  const userDataDir = mkdtempSync(join(tmpdir(), 'authority-e2e-'));
  const stderrChunks = [];
  const child = spawn(
    executable,
    [
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-sync',
      '--mute-audio',
      '--hide-scrollbars',
      '--window-size=1280,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  child.stderr.on('data', (chunk) => {
    stderrChunks.push(chunk.toString());

    if (stderrChunks.length > 50) {
      stderrChunks.shift();
    }
  });

  child.on('error', (error) => {
    stderrChunks.push(String(error));
  });

  let portInfo;

  try {
    portInfo = await waitForFileWithContent(join(userDataDir, 'DevToolsActivePort'));
  } catch (error) {
    child.kill();
    throw new Error(`${error.message}. Stderr: ${stderrChunks.join('').slice(-2000)}`, {
      cause: error,
    });
  }

  const [port, browserPath] = portInfo.split(/\r?\n/);
  const connection = new CdpConnection(`ws://127.0.0.1:${port}${browserPath}`);
  await connection.connect();

  return {
    driverName: 'cdp',
    executable,
    async newContext(options = {}) {
      const baseURL = options.baseURL ?? 'http://localhost:5173';
      const { browserContextId } = await connection.send('Target.createBrowserContext', {
        disposeOnDetach: false,
      });

      try {
        await connection.send('Browser.grantPermissions', {
          browserContextId,
          origin: new URL(baseURL).origin,
          permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
        });
      } catch {
        // Clipboard permissions may not be supported in some headless builds.
      }

      const pages = new Set();

      return {
        async newPage() {
          const page = await createCdpPage(connection, browserContextId, {
            ...options,
            baseURL,
            contextMarker: browserContextId,
          });
          pages.add(page);
          return page;
        },
        async close() {
          for (const page of pages) {
            await page.close().catch(() => undefined);
          }

          await connection
            .send('Target.disposeBrowserContext', { browserContextId })
            .catch(() => undefined);
        },
      };
    },
    async close() {
      await connection.send('Browser.close').catch(() => undefined);
      connection.close();
      await delay(150);
      child.kill();
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
