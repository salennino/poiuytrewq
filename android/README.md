# Regieren AI — Android

Installable native Android shell for the Regieren AI workspace.

- **Application ID:** `com.regieren.ai` (used by both debug and release builds)
- **Display name:** `Regieren AI`
- **Minimum Android:** 7.0 / API 24
- **Target:** API 36
- **Stack:** Kotlin, AndroidX WebView, SwipeRefreshLayout, DownloadManager

The app is serverless and loads its interface directly from bundled Android assets. No deployed server URL is required. API credentials are entered in first-run setup and stored locally on the phone.

## Compile locally

Open `android/` in Android Studio and run the app, or compile locally:

```bash
cd android
./gradlew :app:assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

## GitHub Actions

Workflow: `.github/workflows/build-android.yml`

1. Push the project to GitHub.
2. Open **Actions → Build Regieren AI Android → Run workflow**.
3. Download **Regieren-AI-debug-apk** from the completed run.

The workflow also compiles automatically after changes under `android/` on `main` or a pull request.

### Optional signed release

Run the workflow manually with **Also build release APK and AAB** enabled. To sign the artifacts, add these repository **secrets**:

- `ANDROID_KEYSTORE_BASE64`: base64-encoded `.jks` file
- `KEYSTORE_PASSWORD`
- `KEY_ALIAS`
- `KEY_PASSWORD`

Without those secrets, release APK/AAB artifacts are intentionally unsigned and must be signed before Play Store distribution. API keys are never required by this Android build.

## Android capabilities

- Restores WebView state and web local storage
- Hardware-back navigation
- Pull-to-refresh and offline retry
- Native image/file picker for attachments
- Native DownloadManager exports
- External links open outside the workspace WebView
- HTTPS-only with cleartext traffic disabled
- No JavaScript bridge or bundled AI secrets
