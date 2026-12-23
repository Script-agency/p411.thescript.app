export type DebouncedCallback<Args extends unknown[]> = (...args: Args) => void;

/**
 * Generic debounce for search input and other high-frequency UI events.
 * The returned function cancels a pending call on each new invocation.
 */
export function debounce<Args extends unknown[]>(
  callback: (...args: Args) => void,
  delayMs: number,
): DebouncedCallback<Args> {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return (...args: Args): void => {
    if (timer) {
      clearTimeout(timer);
    }

    timer = setTimeout(() => {
      timer = null;
      callback(...args);
    }, delayMs);
  };
}
