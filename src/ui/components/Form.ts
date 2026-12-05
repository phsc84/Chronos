/** Fields, file buttons and form rows (§17.2). */
import { MAX_FILE_SIZE } from '../../domain/model.ts';
import type { ImportFile, RejectedFile } from '../../app/importPlan.ts';
import { MAX_FILE_SIZE_TEXT } from '../../storage/serialization.ts';
import { h, replace, type Child } from '../dom.ts';
import { errorNotice } from './Notice.ts';

/** A label with its control and an optional hint. */
export function field(label: string | null, control: HTMLElement, hint?: string): HTMLLabelElement {
  return h('label', { class: 'field' }, label && h('span', null, label), control, hint ? h('small', null, hint) : null);
}

/**
 * A file button without visible label; cleared after reading so the same file can be read again.
 * If files are picked again while reading, only the last pick is shown.
 */
export function fileButton(
  attributes: Record<string, unknown>,
  output: HTMLElement,
  read: (files: File[]) => Promise<Child>,
): HTMLLabelElement {
  const input = h('input', { type: 'file', ...attributes });
  let generation = 0;
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    const current = ++generation;
    read(files).then(
      (content) => {
        if (current === generation) replace(output, content);
      },
      (error: unknown) => {
        if (current === generation) replace(output, errorNotice(error));
      },
    );
  });
  return field(null, input);
}

export function formActions(...children: Child[]): HTMLDivElement {
  return h('div', { class: 'form-actions' }, children);
}

/** Reads the picked files; too large files are rejected. */
export async function readFiles(files: readonly File[]): Promise<{ files: ImportFile[]; rejected: RejectedFile[] }> {
  return {
    files: await Promise.all(
      files
        .filter((file) => file.size <= MAX_FILE_SIZE)
        .map(async (file) => ({ name: file.name, text: await file.text() })),
    ),
    rejected: files
      .filter((file) => file.size > MAX_FILE_SIZE)
      .map((file) => ({ name: file.name, reason: `the file is larger than ${MAX_FILE_SIZE_TEXT}` })),
  };
}

/** A number typed into a field; `,` is accepted as decimal separator, empty is `NaN`. */
export function parseNumber(text: string): number {
  return text.trim() === '' ? NaN : Number(text.replace(',', '.'));
}
