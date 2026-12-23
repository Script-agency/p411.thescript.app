import { useEffect, useRef, useState } from 'react';

import { copyText } from './clipboard';

type CopyState = 'idle' | 'copied' | 'failed';

type CopyTextButtonProps = {
  text: string;
  label: string;
  copiedLabel?: string;
  className?: string;
  disabled?: boolean;
  title?: string;
};

export function CopyTextButton({
  text,
  label,
  copiedLabel = 'Скопировано',
  className = 'button button--secondary button--small',
  disabled = false,
  title,
}: CopyTextButtonProps) {
  const [state, setState] = useState<CopyState>('idle');
  const resetTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current !== null) {
        window.clearTimeout(resetTimer.current);
      }
    },
    [],
  );

  async function handleCopy(): Promise<void> {
    const copied = await copyText(text);

    setState(copied ? 'copied' : 'failed');

    if (resetTimer.current !== null) {
      window.clearTimeout(resetTimer.current);
    }

    resetTimer.current = window.setTimeout(() => {
      setState('idle');
      resetTimer.current = null;
    }, 1600);
  }

  const displayLabel = state === 'copied' ? copiedLabel : state === 'failed' ? 'Не удалось' : label;

  return (
    <button
      className={className}
      type="button"
      disabled={disabled}
      title={title ?? label}
      aria-label={title ?? label}
      onClick={() => void handleCopy()}
    >
      {displayLabel}
    </button>
  );
}
