// The Firebase project Taskeex signs in to and saves tasks in.
// These values identify the project; they are not secrets and are safe to commit.
// While they are empty, Taskeex keeps tasks on the device only and shows no sign-in.
// docs/firebase-setup.md explains where they come from.
/** The live site, which serves Google's sign-in pages itself. */
const SITE = 'taskeex.vercel.app'

/**
 * On since 29 Dec 2026, when Google Cloud started listing https://taskeex.vercel.app/__/auth/handler as an Authorized
 * redirect URI of the web client. Without that address Google refuses sign-in through the site itself.
 */
export const sameSiteAuth = true

export const firebaseConfig = {
  apiKey: 'AIzaSyCKnQovKTwzryfED_0LVcz3q-y587DN6N8',
  // On the live site, Google's sign-in pages are served from the site itself (see vercel.json),
  // so phones and browsers that block other sites' storage can still finish signing in.
  // Needs sameSiteAuth (above).
  authDomain:
    sameSiteAuth && typeof location !== 'undefined' && location.hostname === SITE
      ? SITE
      : 'taskeex-9dcbe.firebaseapp.com',
  projectId: 'taskeex-9dcbe',
  appId: '1:337323767411:web:6cbcbd7f34175f38321c06',
}

/** Set VITE_FIREBASE_EMULATOR=1 to run against the local Firebase emulators (for tests). */
export const useEmulator = !!import.meta.env.VITE_FIREBASE_EMULATOR

/** Set VITE_LOCAL_ONLY=1 for a preview build that keeps tasks on the device and offers no sign-in. */
const localOnly = !!import.meta.env.VITE_LOCAL_ONLY

export const cloudConfigured = !localOnly && (useEmulator || !!firebaseConfig.apiKey)
