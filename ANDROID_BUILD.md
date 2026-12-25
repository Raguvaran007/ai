# Vektor AI — Android Mobile App Build Guide

Vektor AI reuses the existing React + Vite frontend, Express backend, Cloud SQL PostgreSQL database, Firebase Authentication, and all 14 AI model profiles (including **Vektor Auto** and **AI Companion**) inside a **Capacitor 7** Android wrapper.

- **App Name:** Vektor AI
- **Package ID:** `com.vektor.ai` (overrideable with `-PvektorAppId=com.yourorg.vektor`)
- **Version:** `1.0.0` (`versionCode 1`)
- **Theme:** Dark `#131416` with cyan `#06b6d4` accent
- **Output APK:** `Vektor_AI.apk` (GitHub Actions artifact: `Vektor_AI`)

> **Important Note on Build Environment:** The hosted preview container does **not** include Java JDK, Gradle, or the Android SDK, so no `.apk` binary is compiled inside the container. Use the included GitHub Actions workflow or Android Studio on your computer to compile the real APK.

---

## Option 1: Build `Vektor_AI.apk` on GitHub Actions (Recommended)

1. Push this repository to GitHub.
2. Open the **Actions** tab and select **Build Vektor AI Android APK**.
3. Click **Run workflow** (optionally set `api_base_url` to your deployed HTTPS backend URL and confirm `app_id` uniqueness).
4. Once finished, open the workflow run summary and download the **`Vektor_AI`** artifact to extract **`Vektor_AI.apk`**.

### Optional: Signed Release APK & Google Play AAB

Add these repository **Secrets** in GitHub (`Settings → Secrets and variables → Actions`):

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded contents of your `.jks` release keystore |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `KEY_ALIAS` | Key alias inside the keystore |
| `KEY_PASSWORD` | Key password |

When all four secrets are set, the workflow also uploads **`Vektor_AI_Release_APK`** and **`Vektor_AI_Release_AAB`**. Never commit `.jks` files or passwords into the repository.

---

## Option 2: Build Locally with Android Studio / Gradle

Prerequisites: **Node.js 22**, **Java JDK 21**, **Android Studio** (with Android SDK API 34/35).

```bash
npm install --legacy-peer-deps
VITE_API_BASE_URL="https://vektor-ai-workspa.ai.studio" npm run build
npm run cap:sync
```

Then either:
- Open Android Studio with `npm run cap:open`, wait for Gradle sync, and choose **Build → Build Bundle(s) / APK(s) → Build APK(s)**; or
- Build from CLI:
  - Debug APK: `npm run android:debug` → `android/app/build/outputs/apk/debug/app-debug.apk`
  - Release APK: `npm run android:release` (with `KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` set)
  - Release AAB: `npm run android:bundle`

To override the package name before public release:
```bash
cd android && ./gradlew assembleDebug -PvektorAppId=com.yourcompany.vektorai
```

---

## Firebase & Backend Configuration for Android

1. **HTTPS Backend URL:** Set `VITE_API_BASE_URL` at build time if you deploy the backend to a custom domain. Production native builds block `localhost` URLs and default to your deployed HTTPS Cloud Run URL.
2. **CORS Allowlist:** The Express backend already allows `https://localhost`, `capacitor://localhost`, your deployed Cloud Run URLs, `APP_URL`, and any comma-separated origins in `ANDROID_ALLOWED_ORIGINS` (no wildcard `*`).
3. **Native Google Sign-In on Android:**
   - Native Android now uses **`@capacitor-firebase/authentication`** (Credential Manager with automatic fallback to Google Play Services `GoogleSignInClient`) with `skipNativeAuth: true`, exchanging the Google ID token into the Firebase JS SDK session (`signInWithCredential`). It no longer opens a blank external Firebase browser page.
   - Web and PWA continue using Firebase Web Authentication (`signInWithPopup` / `signInWithRedirect`) unchanged.
   - In **Firebase Console → Project Settings → Your Apps** (`golden-cortex-bm2sj`), register an Android app with package name `com.vektor.ai`, add your Debug and Release **SHA-1** and **SHA-256** fingerprints (printed in the GitHub Actions build summary), download **`google-services.json`**, and either place it at `android/app/google-services.json` or base64-encode it into the GitHub Actions secret **`GOOGLE_SERVICES_JSON_BASE64`**.
   - In **Firebase Console → Authentication → Settings → Authorized domains**, verify `vektor-ai-workspa.ai.studio` and `vektor-ai-workspa-1006009310920.asia-southeast1.run.app` remain authorized.
4. **API Keys:** All AI API keys (including `GEMINI_API_KEY`) stay strictly on the Express backend — none are bundled inside the APK.

---

## Installing `Vektor_AI.apk` on an Android Phone

1. Download the `Vektor_AI` artifact from GitHub Actions and extract `Vektor_AI.apk` to your Android device.
2. Open the file and allow **Install unknown apps** for your file manager or browser when prompted.
3. Tap **Install** and launch **Vektor AI**.

---

## Included Native Features & Honest Limits

- **12 Capacitor 7 plugins:** App (back button), StatusBar, SplashScreen, Keyboard, Haptics, Network, Clipboard, Camera, Filesystem, Share, Browser, Preferences (offline cache).
- **Mobile UI & Offline Support:** Safe-area insets, keyboard resize padding, collapsible mobile drawer, native Camera capture button, pinch-to-zoom artifact lightbox, native Save & Share sheet, offline status banner, and per-user cached conversation/message list.
- **Security defaults:** `usesCleartextTraffic="false"`, `allowBackup="false"`, sanitized saved filenames, strict CORS allowlist, and server-side-only AI keys.
- **Image generation note:** Vector SVG Studio and real binary file generators (PDF/DOCX/XLSX/PPTX/CSV/MD/JSON/HTML/ZIP) run out of the box on CPU. Paid raster image generation stays disabled unless you configure `IMAGE_PROVIDER_URL` or explicitly enable paid image models on the server.
