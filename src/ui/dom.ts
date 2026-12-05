/** Plain DOM helpers (Q7). Text is always inserted as text nodes, never as HTML. */
import { MAX_YEAR, MIN_YEAR } from '../domain/model.ts';

export type Child = Node | string | number | null | undefined | false | readonly Child[];

type Attributes = Record<string, unknown>;

/** Attributes that are read-only properties of some elements, set as attributes. */
const ATTRIBUTE_ONLY = new Set(['list', 'form']);

/** Creates an element: `on…` functions become listeners, `class` and `dataset` are special, the rest are properties or attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes?: Attributes | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (value === null || value === undefined) continue;
    if (value === false && !(name in element)) continue;
    if (name.startsWith('on') && typeof value === 'function') {
      element.addEventListener(name.slice(2).toLowerCase(), value as EventListener);
    } else if (name === 'class') {
      element.className = value as string;
    } else if (name === 'dataset') {
      Object.assign(element.dataset, value);
    } else if (name in element && !name.includes('-') && !ATTRIBUTE_ONLY.has(name)) {
      (element as unknown as Record<string, unknown>)[name] = value;
    } else {
      element.setAttribute(name, value === true ? '' : typeof value === 'string' ? value : JSON.stringify(value));
    }
  }
  if (element instanceof HTMLInputElement && element.type === 'date') {
    element.min ||= `${MIN_YEAR}-01-01`;
    element.max ||= `${MAX_YEAR}-12-31`;
  }
  append(element, children);
  return element;
}

function append(parent: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (Array.isArray(child)) append(parent, child as readonly Child[]);
    else if (child !== null && child !== undefined && child !== false) {
      parent.appendChild(
        typeof child === 'string' || typeof child === 'number'
          ? document.createTextNode(String(child))
          : (child as Node),
      );
    }
  }
}

/** Replaces the children of `parent`. */
export function replace(parent: Element, ...children: Child[]): void {
  parent.replaceChildren();
  append(parent, children);
}

/** Downloads a text as a file via `Blob` and `<a download>`. */
export function download(name: string, text: string, type = 'application/octet-stream'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A click handler that disables its button while the action runs. */
export function busy(action: () => Promise<unknown>): (event: Event) => void {
  return (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    void action().finally(() => {
      button.disabled = false;
    });
  };
}

const SELECTABLE = new Set(['text', 'number', 'search', 'tel', 'url']);

/** Entering a field selects its whole content, also on a mouse click. */
export function selectOnFocus(container: HTMLElement): void {
  let focused: HTMLInputElement | null = null;
  container.addEventListener('focusin', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && SELECTABLE.has(target.type)) {
      target.select();
      focused = target;
    }
  });
  container.addEventListener('mouseup', (event) => {
    if (focused && event.target === focused) event.preventDefault();
    focused = null;
  });
  container.addEventListener('keydown', () => {
    focused = null;
  });
}

let counter = 0;

export function uniqueId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}
