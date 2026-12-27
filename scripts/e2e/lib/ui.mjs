/**
 * Small UI interaction helpers shared by E2E scenarios.
 * Built on the subset of the Playwright page API supported by both drivers.
 */

function normalizeText(value) {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

export async function bodyText(page) {
  return page.evaluate(() => document.body?.innerText ?? '');
}

export async function waitForText(page, text, timeout = 15000) {
  await page.waitForFunction(
    (expected) =>
      Boolean(document.body) && document.body.innerText.replace(/\s+/g, ' ').includes(expected),
    normalizeText(text),
    { timeout },
  );
}

export async function waitForNoText(page, text, timeout = 15000) {
  await page.waitForFunction(
    (expected) =>
      !document.body || !document.body.innerText.replace(/\s+/g, ' ').includes(expected),
    normalizeText(text),
    { timeout },
  );
}

export async function assertText(page, text, message) {
  const content = normalizeText(await bodyText(page));

  if (!content.includes(normalizeText(text))) {
    throw new Error(`${message ?? 'Expected text not found'}: "${text}"`);
  }
}

export async function assertNoText(page, text, message) {
  const content = normalizeText(await bodyText(page));

  if (content.includes(normalizeText(text))) {
    throw new Error(`${message ?? 'Unexpected text found'}: "${text}"`);
  }
}

export async function waitForPath(page, pattern, timeout = 15000) {
  const regex = pattern instanceof RegExp ? pattern : new RegExp(pattern);

  await page.waitForFunction(
    ({ source, flags }) => new RegExp(source, flags).test(location.pathname),
    { source: regex.source, flags: regex.flags },
    { timeout },
  );
}

export async function waitForUrlIncludes(page, fragment, timeout = 15000) {
  await page.waitForFunction((part) => location.href.includes(part), fragment, { timeout });
}

export async function clickByText(page, text, selector = 'button, a') {
  const clicked = await page.evaluate(
    ({ text, selector }) => {
      const normalize = (value) => (value ?? '').replace(/\s+/g, ' ').trim();
      const candidates = [...document.querySelectorAll(selector)].filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          !element.disabled
        );
      });
      const exact = candidates.find((element) => normalize(element.textContent) === text);
      const target =
        exact ?? candidates.find((element) => normalize(element.textContent).includes(text));

      if (!target) {
        return false;
      }

      target.scrollIntoView({ block: 'center', inline: 'center' });
      target.click();
      return true;
    },
    { text, selector },
  );

  if (!clicked) {
    throw new Error(`clickByText: no visible enabled element "${text}" for selector "${selector}"`);
  }
}

export async function clickInDialog(page, text) {
  const clicked = await page.evaluate((text) => {
    const dialog = document.querySelector('[role="alertdialog"]');

    if (!dialog) {
      return 'dialog-not-found';
    }

    const normalize = (value) => (value ?? '').replace(/\s+/g, ' ').trim();
    const button = [...dialog.querySelectorAll('button')].find((element) =>
      normalize(element.textContent).includes(text),
    );

    if (!button) {
      return 'button-not-found';
    }

    button.click();
    return 'ok';
  }, text);

  if (clicked !== 'ok') {
    throw new Error(`clickInDialog(${text}): ${clicked}`);
  }
}

export async function fillByLabel(page, labelText, value) {
  const result = await page.evaluate(
    ({ labelText, value }) => {
      const normalize = (input) => (input ?? '').replace(/\s+/g, ' ').trim();
      const labels = [...document.querySelectorAll('label')];
      const label = labels.find((element) => {
        const text = normalize(element.textContent);
        return text === labelText || text.startsWith(`${labelText} `) || text.startsWith(labelText);
      });

      if (!label) {
        return 'label-not-found';
      }

      const control = label.querySelector('input, textarea, select');

      if (!control) {
        return 'control-not-found';
      }

      control.focus();
      const prototype =
        control instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : control instanceof HTMLSelectElement
            ? HTMLSelectElement.prototype
            : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;

      if (setter) {
        setter.call(control, value);
      } else {
        control.value = value;
      }

      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
      return 'ok';
    },
    { labelText, value },
  );

  if (result !== 'ok') {
    throw new Error(`fillByLabel(${labelText}): ${result}`);
  }
}

export async function selectByLabel(page, labelText, optionText) {
  const result = await page.evaluate(
    ({ labelText, optionText }) => {
      const normalize = (input) => (input ?? '').replace(/\s+/g, ' ').trim();
      const labels = [...document.querySelectorAll('label')];
      const label = labels.find((element) => {
        const text = normalize(element.textContent);
        return text === labelText || text.startsWith(labelText);
      });

      if (!label) {
        return { status: 'label-not-found' };
      }

      const select = label.querySelector('select');

      if (!select) {
        return { status: 'select-not-found' };
      }

      const option = [...select.options].find(
        (candidate) =>
          normalize(candidate.textContent) === optionText ||
          normalize(candidate.textContent).includes(optionText),
      );

      if (!option) {
        return {
          status: 'option-not-found',
          options: [...select.options].map((candidate) => normalize(candidate.textContent)),
        };
      }

      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;

      if (setter) {
        setter.call(select, option.value);
      } else {
        select.value = option.value;
      }

      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return { status: 'ok', selected: normalize(option.textContent), value: option.value };
    },
    { labelText, optionText },
  );

  if (result.status !== 'ok') {
    throw new Error(`selectByLabel(${labelText}, ${optionText}): ${JSON.stringify(result)}`);
  }

  return result;
}

export async function waitForSelectOption(page, labelText, optionText, timeout = 15000) {
  await page.waitForFunction(
    ({ labelText, optionText }) => {
      const normalize = (input) => (input ?? '').replace(/\s+/g, ' ').trim();
      const labels = [...document.querySelectorAll('label')];
      const label = labels.find((element) => {
        const text = normalize(element.textContent);
        return text === labelText || text.startsWith(labelText);
      });
      const select = label?.querySelector('select');

      return Boolean(
        select &&
        [...select.options].some((option) => normalize(option.textContent).includes(optionText)),
      );
    },
    { labelText, optionText },
    { timeout },
  );
}

export async function waitForAuthenticated(page, displayName, timeout = 15000) {
  await page.waitForFunction(
    (name) => {
      const text = document.body?.innerText ?? '';
      return text.includes(name) && text.includes('Выйти');
    },
    displayName,
    { timeout },
  );
}

export async function loginViaUi(page, email, password, displayName) {
  await page.goto('/login');
  await page.waitForSelector('input[name="email"]');
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.waitForSelector('.auth-form button[type="submit"]:not([disabled])');
  await clickByText(page, 'Войти', '.auth-form button[type="submit"]');
  await waitForPath(page, /^\/$/);
  await waitForAuthenticated(page, displayName);
}

export async function getPathname(page) {
  const href = await page.url();
  return new URL(href).pathname;
}

export async function readClipboard(page) {
  return page.evaluate(async () => {
    try {
      return await navigator.clipboard.readText();
    } catch (error) {
      return `__CLIPBOARD_ERROR__:${error?.message ?? error}`;
    }
  });
}
