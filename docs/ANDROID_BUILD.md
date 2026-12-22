# Android APK Build & GitHub PR Instructions

## Prerequisites (Required on Your Workstation or CI)
- **Java JDK 17**
- **Android SDK 35** (`ANDROID_HOME` set, Build Tools 35.x)
- **Android Studio Ladybug+** (or Gradle 8.7+)
- **Firebase Android config**: Download `google-services.json` from Firebase Console and place it in `clients/android/app/google-services.json` (never commit secrets or signing keystores).

## Build Debug APK
```bash
cd clients/android
gradle wrapper --gradle-version 8.7   # once, if gradlew is not generated yet
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebug
```
Output APK: `clients/android/app/build/outputs/apk/debug/app-debug.apk`

## Build Signed Release APK
1. Create a release keystore locally (keep outside git):
   ```bash
   keytool -genkey -v -keystore ~/wifi-everywhere-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias wifi-everywhere
   ```
2. Configure `signingConfigs.release` via environment variables or Android Studio **Build → Generate Signed Bundle / APK**.
3. Update `API_BASE_URL` in `clients/android/app/build.gradle.kts` to your deployed HTTPS backend endpoint.
4. Run `./gradlew :app:assembleRelease`.

## Pushing to a Feature Branch & Opening a PR
This preview container does not have a `.git` repository or GitHub credentials. To push these changes cleanly to `https://github.com/4ahnali-byte/everywarewifi`:
```bash
git clone https://github.com/4ahnali-byte/everywarewifi.git
cd everywarewifi
git checkout -b feat/phase2-android-wireguard
# Copy updated files from this workspace into the cloned repo
git status
git add .
git commit -m "feat: add real Android WireGuard GoBackend module, Firebase ID token verification, and tests"
git push -u origin feat/phase2-android-wireguard
# Open a Pull Request on GitHub targeting main
```
