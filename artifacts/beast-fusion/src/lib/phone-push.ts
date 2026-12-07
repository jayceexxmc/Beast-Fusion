import { requireDb } from './beast-db';

export async function removeCurrentDeviceInboxAlerts() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try {
    const { error } = await requireDb().rpc('bf_web_push_unregister', { p_endpoint: subscription.endpoint });
    if (error) throw error;
  } finally {
    await subscription.unsubscribe();
  }
}
