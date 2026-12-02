import { useCallback } from 'react';
import { useTranslate } from 'ra-core';

/**
 * translate() with an English fallback that also works without an
 * i18nProvider, or with one that returns the key for unknown messages.
 */
export function useLiveTranslate() {
  const translate = useTranslate();
  return useCallback(
    (key: string, fallback: string, args: Record<string, unknown> = {}) => {
      const value = translate(key, { ...args, _: fallback });
      if (value && value !== key) return value;
      return fallback.replace(/%\{(\w+)\}/g, (_, name: string) => String(args[name] ?? ''));
    },
    [translate],
  );
}
