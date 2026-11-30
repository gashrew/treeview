export async function requestMapFullscreen(
  target: HTMLElement
): Promise<boolean> {
  const doc = target.ownerDocument;
  const requestFullscreen = target.requestFullscreen;

  if (
    typeof requestFullscreen !== "function" ||
    doc.fullscreenEnabled === false
  ) {
    return false;
  }

  try {
    await requestFullscreen.call(target);
  } catch {
    return false;
  }

  return doc.fullscreenElement === target;
}

export async function exitMapFullscreen(target: HTMLElement): Promise<void> {
  const doc = target.ownerDocument;
  if (
    doc.fullscreenElement !== target ||
    typeof doc.exitFullscreen !== "function"
  ) {
    return;
  }

  try {
    await doc.exitFullscreen.call(doc);
  } catch {
    // Fullscreen exit failures are non-fatal to the map UI.
  }
}
