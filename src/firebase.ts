import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
const e = import.meta.env
export const configurado = Boolean(e.VITE_FIREBASE_API_KEY && e.VITE_FIREBASE_PROJECT_ID)
export const config = {
  apiKey: e.VITE_FIREBASE_API_KEY || 'sin-configurar',
  authDomain: e.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: e.VITE_FIREBASE_PROJECT_ID || 'sin-configurar',
  appId: e.VITE_FIREBASE_APP_ID,
  messagingSenderId: e.VITE_FIREBASE_MESSAGING_SENDER_ID,
}
const app = initializeApp(config)
export const auth = getAuth(app)
export const db = getFirestore(app)
