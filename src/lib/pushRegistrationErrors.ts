export function formatPushRegistrationError(
  error: unknown,
  stage: 'service-worker' | 'push-subscription' = 'push-subscription',
): string {
  const message =
    error instanceof Error ? error.message : 'Firebase browser registration failed.';
  if (stage === 'service-worker') {
    return `Firebase service worker registration failed: ${message}`;
  }
  if (
    /invalid-vapid-key|invalid.*applicationserverkey|invalidaccesserror/i.test(
      message,
    )
  ) {
    return `Firebase rejected the configured VAPID public key: ${message}. Verify it in the Firebase project's Cloud Messaging settings.`;
  }
  if (
    /registration failed\s*[-–—]\s*push service error|token-subscribe-failed/i.test(
      message,
    )
  ) {
    return `Firebase browser push subscription failed: ${message}. Check service worker activation, HTTPS or localhost, browser push-service availability, and that the VAPID public key and Firebase web configuration belong to the same project.`;
  }
  return `Firebase browser push subscription failed: ${message}`;
}
