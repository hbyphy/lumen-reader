// Both the unshifted "=" key on US keyboards and an actual "+" (including
// the numeric keypad) are conventional macOS zoom shortcuts.
export function zoomKey(e: KeyboardEvent): -1 | 0 | 1 | undefined {
  if (
    !e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.isComposing ||
    e.defaultPrevented
  )
    return;
  if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") return 1;
  if (e.key === "-" || e.key === "−" || e.code === "NumpadSubtract") return -1;
  if (e.key === "0" || e.code === "Numpad0") return 0;
}

export const minSize = 14,
  maxSize = 42;
