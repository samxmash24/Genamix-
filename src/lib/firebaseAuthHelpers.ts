export interface FirebaseWebConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

export interface FirebaseEnvVars {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_FIRESTORE_DATABASE_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_MEASUREMENT_ID?: string;
}

export interface ResolvedFirebaseConfig {
  config: FirebaseWebConfig;
  databaseId: string;
  source: 'env' | 'bundled';
  missingRequiredEnvKeys: string[];
}

function cleanEnvValue(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Resolves Firebase web SDK configuration without ever mixing fields from two
 * different Firebase projects. Uses VITE_FIREBASE_* overrides only when all
 * four required keys are provided; otherwise falls back cleanly to the bundled
 * firebase-applet-config.json file.
 */
export function resolveFirebaseConfig(
  env: FirebaseEnvVars,
  bundled: FirebaseWebConfig
): ResolvedFirebaseConfig {
  const apiKey = cleanEnvValue(env.VITE_FIREBASE_API_KEY);
  const authDomain = cleanEnvValue(env.VITE_FIREBASE_AUTH_DOMAIN);
  const projectId = cleanEnvValue(env.VITE_FIREBASE_PROJECT_ID);
  const appId = cleanEnvValue(env.VITE_FIREBASE_APP_ID);

  const requiredEntries: Array<[string, string]> = [
    ['VITE_FIREBASE_API_KEY', apiKey],
    ['VITE_FIREBASE_AUTH_DOMAIN', authDomain],
    ['VITE_FIREBASE_PROJECT_ID', projectId],
    ['VITE_FIREBASE_APP_ID', appId],
  ];

  const presentCount = requiredEntries.filter(([, value]) => value.length > 0).length;
  const missingRequiredEnvKeys = requiredEntries
    .filter(([, value]) => value.length === 0)
    .map(([key]) => key);

  if (presentCount === requiredEntries.length) {
    const databaseId = cleanEnvValue(env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) || '(default)';
    const storageBucket = cleanEnvValue(env.VITE_FIREBASE_STORAGE_BUCKET);
    const messagingSenderId = cleanEnvValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID);
    const measurementId = cleanEnvValue(env.VITE_FIREBASE_MEASUREMENT_ID);

    return {
      config: {
        apiKey,
        authDomain,
        projectId,
        appId,
        firestoreDatabaseId: databaseId,
        ...(storageBucket ? { storageBucket } : {}),
        ...(messagingSenderId ? { messagingSenderId } : {}),
        ...(measurementId ? { measurementId } : {}),
      },
      databaseId,
      source: 'env',
      missingRequiredEnvKeys: [],
    };
  }

  return {
    config: bundled,
    databaseId: cleanEnvValue(bundled.firestoreDatabaseId) || '(default)',
    source: 'bundled',
    missingRequiredEnvKeys: presentCount > 0 ? missingRequiredEnvKeys : [],
  };
}

export interface FirebaseAuthErrorContext {
  hostname?: string;
  projectId?: string;
  authDomain?: string;
}

export function extractFirebaseAuthCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  const match = message.match(/\((auth\/[a-z0-9-]+)\)/i);
  return match ? match[1].toLowerCase() : '';
}

export function formatFirebaseAuthError(
  error: unknown,
  context: FirebaseAuthErrorContext = {}
): string {
  const code = extractFirebaseAuthCode(error);
  const hostname = context.hostname || 'this domain';
  const projectLabel = context.projectId ? `Firebase project "${context.projectId}"` : 'the active Firebase project';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Sign-in blocked: "${hostname}" is not an authorized domain in ${projectLabel}. Verify the project ID in Firebase Console → Authentication → Settings → Authorized domains, or configure Vercel VITE_FIREBASE_* environment variables for your intended project.`;
    case 'auth/popup-blocked':
      return 'The sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was canceled before completing. Please try again when ready.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup is already open. Complete or close it and try again.';
    case 'auth/operation-not-allowed':
      return `This sign-in provider is not enabled in ${projectLabel}. Enable it in Firebase Console → Authentication → Sign-in method.`;
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Sign in with your original method instead.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Check your connection and try again.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Double-check your credentials or reset your password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 6 characters).';
    case 'auth/too-many-requests':
      return 'Too many attempts detected. Please wait a few minutes and try again.';
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return `Firebase configuration mismatch detected for ${projectLabel}. Verify your web app credentials and authorized domains.`;
    default: {
      const raw = error instanceof Error ? error.message : 'Authentication failed.';
      return raw.replace(/^Firebase:\s*/i, '');
    }
  }
}
