// ─────────────────────────────────────────────────────────────────────────────
//  Paste your Firebase web-app config here.  (Step-by-step: FIREBASE_SETUP.md)
//
//  While apiKey still says "YOUR_API_KEY" the site runs in DEMO MODE:
//  everything works, but stories are only saved in the current browser.
//
//  These values are NOT secret — Firebase web config is meant to be public.
//  Your data is protected by the rules in firestore.rules.
// ─────────────────────────────────────────────────────────────────────────────
export const firebaseConfig = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
};

// Optional: set to true to test against the local Firebase emulators
// (`firebase emulators:start`) instead of your real database.
export const useEmulators = false;
