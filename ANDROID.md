# DAYROVIA Android app

The planned native DAYROVIA Android app is a separate Kotlin + Jetpack Compose project. It is not a Bubblewrap TWA and must not embed the website in a WebView.

The Android app should register its package in the existing Firebase project `dayrovia-2026`, use Firebase Authentication for Android, and read/write the shared user state at `dayroviaUsers/{uid}/state/main` in Cloud Firestore. The website remains deployed independently at `https://dayrovia-2026.web.app`.

See the separate native Android project for the current implementation and its `FIREBASE_SETUP.md` and `README.md` files.
