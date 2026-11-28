import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { AppError } from './core.js';
let cached;
export function firebaseReady(env = process.env) { return Boolean(env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY); }
export function services() {
  if (cached) return cached;
  if (!firebaseReady()) throw new AppError('CONFIG','Firebase 서버 설정이 없습니다. 배포 환경변수를 확인해 주세요.',503);
  try {
    const app = getApps().length ? getApps()[0] : initializeApp({credential:cert({projectId:process.env.FIREBASE_PROJECT_ID,clientEmail:process.env.FIREBASE_CLIENT_EMAIL,privateKey:process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g,'\n')})});
    cached = {auth:getAuth(app),db:getFirestore(app)};
    return cached;
  } catch { throw new AppError('CONFIG','Firebase 서비스 계정 설정을 확인해 주세요.',503); }
}
