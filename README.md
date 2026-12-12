# Regieren AI

A focused AI workspace with Regieren Chat, Regieren Code, Regieren Image, local storage, and an Android shell.

## Android app

- **Package:** `com.regieren.ai`
- **Name:** `Regieren AI`
- **Native project:** [`android/`](android/)
- **GitHub Actions workflow:** [`.github/workflows/build-android.yml`](.github/workflows/build-android.yml)
- **Brand source:** [`public/regieren-crown.svg`](public/regieren-crown.svg)

### Compile on GitHub

1. Push this project to GitHub.
2. Open **Actions → Build Regieren AI Android → Run workflow**.
3. Download the **Regenerate-AI-debug-apk** artifact.

For a release APK and Play Store AAB, enable **Also build release APK and AAB** when running the workflow. Optional signing secrets are documented in [`android/README.md`](android/README.md). AI credentials stay on the Next.js backend and are never included in the APK.

### Compile locally

Run:

```bash
cd android
./gradlew :app:assembleDebug
```

The Android shell supports attachments, native downloads, external links, pull-to-refresh, hardware back, offline retry, and WebView state restoration. It requires Android 7.0 (API 24) or newer. The app uses localStorage for session persistence and does not require a backend URL.

## Web application

```bash
npm install
npx drizzle-kit push
npm run build
npm start
```

The root `.env` contains server-only database and AI gateway configuration. Do not expose those variables with a `NEXT_PUBLIC_` prefix.