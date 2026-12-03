/**
 * Stop, in order. Revoked is recorded right after the session revoke, before the approvals prompt: if the owner
 * cancels that prompt the portfolio is already stopped and the dashboard offers Remove permissions, instead of a
 * paused portfolio whose session no longer works (Resume would hand the agent a dead key).
 */
export async function stopSteps(d: {
  pause: () => Promise<void>; revokeSession?: () => Promise<void>; markRevoked: () => Promise<void>; clearApprovals?: () => Promise<void>;
}): Promise<void> {
  await d.pause(); // the agent stops at once even if a wallet step below is cancelled
  await d.revokeSession?.();
  await d.markRevoked();
  await d.clearApprovals?.();
}
