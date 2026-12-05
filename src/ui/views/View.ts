/** A page shown by the shell. */
export interface View {
  readonly element: HTMLElement;
  /** Recalculates after a change and every minute. */
  update(): void;
  destroy?(): void;
  /** Whether leaving the page would lose input. */
  unsaved?(): boolean;
  /** Discards a refused draft (Ctrl+Z); true if there was one. */
  discard?(): boolean;
}
