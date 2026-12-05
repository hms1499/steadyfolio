let held = false;

/**
 * One owner action at a time on the page, across every dashboard card: a second click while one runs (a double
 * click, or another card's button during an API step that shows no passkey sheet) is ignored. Returns false then.
 */
export async function exclusive(fn: () => Promise<void>): Promise<boolean> {
  if (held) return false;
  held = true;
  try {
    await fn();
    return true;
  } finally {
    held = false;
  }
}
