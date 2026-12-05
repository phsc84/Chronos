/** Notices and toasts (§17.4). */
import { errorMessage } from '../../domain/format.ts';
import { DataFileError, formatProblem } from '../../storage/serialization.ts';
import { h, type Child } from '../dom.ts';

export type Tone = 'info' | 'warning' | 'error' | 'success';

export const FALLBACK_NOTICE = 'Fallback mode: changes are saved as downloads. Copy them into your data folder.';

export function notice(tone: Tone, ...content: (Child | string)[]): HTMLDivElement {
  return h(
    'div',
    { class: tone === 'info' ? 'notice' : `notice ${tone}`, role: tone === 'error' ? 'alert' : undefined },
    content.map((item) => (typeof item === 'string' ? h('p', null, item) : item)),
  );
}

export function bulletList(items: readonly string[]): HTMLUListElement {
  return h(
    'ul',
    null,
    items.map((item) => h('li', null, item)),
  );
}

/** An error notice; a `DataFileError` lists its problems. */
export function errorNotice(error: unknown): HTMLDivElement {
  return error instanceof DataFileError
    ? notice('error', `${error.fileName} couldn't be read:`, bulletList(error.problems.map(formatProblem)))
    : notice('error', errorMessage(error));
}

export interface Toast {
  tone: Tone;
  text: string;
  /** A toast with a key replaces the earlier one with that key. */
  key?: string;
  details?: string[];
}

export const TOAST_EVENT = 'chronos-toast';

export function showToast(toast: Toast): void {
  document.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: toast }));
}

export function dismissToast(key: string): void {
  document.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { key } }));
}
