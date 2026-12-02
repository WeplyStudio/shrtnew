import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const ADMIN_EMAILS = [
  'weply.my.id@gmail.com',
  'matchboxdevelopment@gmail.com',
];

export function isAuthorizedAdmin(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function loginWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logoutUser() {
  return signOut(auth);
}

export function apiUrl(path: string): string {
  const host = window.location.hostname.toLowerCase();
  const rootDomain = 'shrt.ai.id';
  if (
    host !== rootDomain &&
    host !== `www.${rootDomain}` &&
    !host.includes('run.app') &&
    !host.includes('localhost') &&
    !host.includes('127.0.0.1') &&
    host.endsWith(`.${rootDomain}`)
  ) {
    return `https://${rootDomain}${path}`;
  }
  return path;
}

export async function safeJson<T = Record<string, unknown>>(
  res: Response
): Promise<{ data: T | null; rawText: string; isJson: boolean }> {
  const rawText = await res.text();
  if (!rawText || !rawText.trim()) {
    return { data: null, rawText: '', isJson: false };
  }
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return { data: null, rawText: trimmed, isJson: false };
  }
  try {
    return { data: JSON.parse(trimmed) as T, rawText: trimmed, isJson: true };
  } catch {
    return { data: null, rawText: trimmed, isJson: false };
  }
}

export function generateClientSecurityToken(): string {
  const bytes = new Uint8Array(18);
  window.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `shrt_live_${hex.slice(0, 12)}_${hex.slice(12, 36)}`;
}

