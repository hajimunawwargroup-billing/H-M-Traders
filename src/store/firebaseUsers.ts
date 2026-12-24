import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import {
  auth,
  createSecondaryAuthApp,
  db,
  disposeSecondaryAuthApp,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type { UserProfile } from '../types/models';

export function mapFirebaseAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled by the administrator.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please try again or use Forgot Password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a minute and try again.';
    case 'auth/requires-recent-login':
      return 'Please re-enter your current password to verify your identity.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/network-request-failed':
      return 'Network unavailable. Check your internet connection and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in popup was closed before completing.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Authentication request failed. Please try again.';
  }
}

function mapUserProfileDoc(uid: string, d: DocumentData): UserProfile {
  return {
    uid,
    name: String(d.name ?? 'User'),
    email: String(d.email ?? ''),
    role: d.role === 'staff' ? 'staff' : 'admin',
    workspaceId: String(d.workspaceId ?? uid),
    active: d.active !== false,
    createdAt: typeof d.createdAt?.toDate === 'function' ? d.createdAt.toDate().toISOString() : undefined,
    updatedAt: typeof d.updatedAt?.toDate === 'function' ? d.updatedAt.toDate().toISOString() : undefined,
  };
}

/**
 * Loads `/users/{uid}` for the signed-in Firebase user.
 * If this is a brand-new Owner/Admin signing in for the first time, creates their Admin profile
 * linked to their own `workspaceId = user.uid`.
 * If a Staff user's profile has `active === false`, throws an error so access is immediately blocked.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const profile = mapUserProfileDoc(snap.id, snap.data());
      if (!profile.active) {
        throw new Error('Your staff account has been deactivated by the Admin. Contact H.M TRADERS Admin.');
      }
      return profile;
    }

    const displayName = (user.displayName || user.email?.split('@')[0] || 'Admin').trim().slice(0, 120);
    const email = (user.email || '').trim().slice(0, 160);
    await setDoc(ref, {
      uid: user.uid,
      name: displayName,
      email,
      role: 'admin',
      workspaceId: user.uid,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      name: displayName,
      email,
      role: 'admin',
      workspaceId: user.uid,
      active: true,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('deactivated')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listWorkspaceUsers(workspaceId: string): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), where('workspaceId', '==', workspaceId), limit(50));
    const snap = await getDocs(q);
    const list: UserProfile[] = [];
    snap.forEach((docSnap) => {
      list.push(mapUserProfileDoc(docSnap.id, docSnap.data()));
    });
    return list.sort((a, b) => {
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CreateStaffAccountInput {
  name: string;
  email: string;
  password: string;
  workspaceId: string;
}

/**
 * Safely creates a new Staff Firebase Auth account using an isolated SECONDARY Firebase App
 * instance so the currently signed-in Admin session is NEVER interrupted or logged out.
 */
export async function createStaffAccount(input: CreateStaffAccountInput): Promise<UserProfile> {
  const cleanName = input.name.trim().slice(0, 120);
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 160);
  const cleanPassword = input.password;

  if (!cleanName) throw new Error('Staff full name is required.');
  if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Enter a valid staff email address.');
  if (cleanPassword.length < 6) throw new Error('Staff password must be at least 6 characters.');

  const secondaryApp = createSecondaryAuthApp('staff');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, cleanPassword);
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {
      // Non-fatal if displayName update fails
    });

    const staffUid = cred.user.uid;
    const profilePath = `users/${staffUid}`;
    try {
      await setDoc(doc(db, 'users', staffUid), {
        uid: staffUid,
        name: cleanName,
        email: cleanEmail,
        role: 'staff',
        workspaceId: input.workspaceId,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (firestoreErr) {
      handleFirestoreError(firestoreErr, OperationType.CREATE, profilePath);
    }

    return {
      uid: staffUid,
      name: cleanName,
      email: cleanEmail,
      role: 'staff',
      workspaceId: input.workspaceId,
      active: true,
    };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
    await disposeSecondaryAuthApp(secondaryApp);
  }
}

export async function setStaffActiveStatus(targetUid: string, active: boolean): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    return cred.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes('@')) {
    throw new Error('Enter your account email address first.');
  }
  try {
    await sendPasswordResetEmail(auth, trimmed);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export function hasPasswordProvider(user: User | null): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export async function reauthenticateCurrentUser(password?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to verify your Admin identity.');
  }

  if (hasPasswordProvider(user)) {
    if (!user.email) {
      throw new Error('Account email is missing.');
    }
    if (!password || !password.trim()) {
      throw new Error('Please enter your Admin password to confirm.');
    }
    try {
      const credential = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, credential);
      return;
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }

  // Google-authenticated Admin re-authentication via popup
  try {
    await reauthenticateWithPopup(user, googleProvider);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in with your Email/Password account first.');
  }
  if (!hasPasswordProvider(user)) {
    throw new Error('Google sign-in accounts manage passwords through Google Account settings.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters long.');
  }
  if (currentPassword === newPassword) {
    throw new Error('New password must be different from your current password.');
  }

  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}
