import { afterEach, describe, expect, it, vi } from 'vitest';

import { copyText } from './clipboard';

describe('copyText', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the Clipboard API when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyText('const value = 1;')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('const value = 1;');
  });

  it('falls back to execCommand when the Clipboard API is unavailable', async () => {
    const textarea = {
      value: '',
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
    };
    const execCommand = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', {
      createElement: vi.fn().mockReturnValue(textarea),
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
      execCommand,
    });

    await expect(copyText('const value = 1;')).resolves.toBe(true);
    expect(textarea.value).toBe('const value = 1;');
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('returns false when neither fallback is available', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', undefined);

    await expect(copyText('text')).resolves.toBe(false);
  });
});
