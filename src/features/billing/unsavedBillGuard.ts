/** Ask the browser to keep an unsaved bill, including on older counter WebViews. */
export function protectUnsavedBill() {
  const previous = window.onbeforeunload;
  const warn = (event: BeforeUnloadEvent) => {
    const previousMessage = previous?.call(window, event);
    event.preventDefault();
    // Returning a non-empty value from this property also prompts older Chromium.
    return previousMessage || true;
  };
  window.onbeforeunload = warn;
  return () => {
    if (window.onbeforeunload === warn) window.onbeforeunload = previous;
  };
}
