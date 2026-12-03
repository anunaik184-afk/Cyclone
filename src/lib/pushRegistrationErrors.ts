export function formatPushRegistrationError(error: unknown): string {
  const message =
    error instanceof Error ? error.message : 'Firebase browser registration failed.';
  if (
    /registration failed\s*[-–—]\s*push service error|token-subscribe-failed/i.test(
      message,
    )
  ) {
    return 'Firebase could not register this browser with the push service. Verify that the VAPID public key matches this Firebase project, Cloud Messaging is enabled, and the site is served over HTTPS or localhost.';
  }
  return `Firebase browser registration failed: ${message}`;
}
