import { initializeApp } from 'firebase/app';
import { getAuth, browserLocalPersistence, setPersistence, GoogleAuthProvider, signInWithPopup, signInWithCustomToken, signOut } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
export const configured = Object.values(firebaseConfig).every(v => v && !v.startsWith('your-'));
export const auth = configured ? getAuth(initializeApp(firebaseConfig)) : null;
if (auth) auth.languageCode = 'ko';

function requireAuth() {
  if (!auth) throw Object.assign(new Error('Firebase 웹 설정이 필요합니다. 배포 안내의 환경변수를 확인해 주세요.'), {code:'CONFIG_FIREBASE_CLIENT'});
  return auth;
}
export async function signInTeacher() {
  const currentAuth = requireAuth();
  await setPersistence(currentAuth, browserLocalPersistence);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  return signInWithPopup(currentAuth, provider);
}
export async function signInStudent(customToken) {
  const currentAuth = requireAuth();
  await setPersistence(currentAuth, browserLocalPersistence);
  return signInWithCustomToken(currentAuth, customToken);
}
export async function signOutUser() { if(auth) await signOut(auth); }
