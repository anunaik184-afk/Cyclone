import {cert, getApps, initializeApp, type App} from 'firebase-admin/app';
import {getMessaging, type Messaging} from 'firebase-admin/messaging';

let firebaseApp: App | null = null;

export function getFirebaseMessaging(): Messaging | null {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountJson) return null;

  if (!firebaseApp) {
    let serviceAccount: {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    try {
      serviceAccount = JSON.parse(serviceAccountJson);
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.');
    }
    if (
      !serviceAccount.project_id ||
      !serviceAccount.client_email ||
      !serviceAccount.private_key
    ) {
      throw new Error(
        'FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id, client_email, or private_key.',
      );
    }
    const appName = 'cyclonesafe-sos-push';
    firebaseApp =
      getApps().find((app) => app.name === appName) ??
      initializeApp(
        {
          credential: cert({
            projectId: serviceAccount.project_id,
            clientEmail: serviceAccount.client_email,
            privateKey: serviceAccount.private_key.replace(/\\n/g, '\n'),
          }),
        },
        appName,
      );
  }
  return getMessaging(firebaseApp);
}
