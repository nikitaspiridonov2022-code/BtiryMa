# Cryptogram Android

Android Studio project for Cryptogram. The UI is bundled locally and uses the existing Cryptogram server API.

## Build
1. Open this folder in Android Studio.
2. Let Gradle sync.
3. Run `app` on an Android 7.0+ device/emulator.
4. For an APK: Build > Generate App Bundles or APKs > Generate APKs.

## Server
The HTML currently calls relative `/api/...` endpoints. For a production APK, set the API base URL in the HTML to your HTTPS Cryptogram server, or proxy it through the same origin.

## App icon
The launcher icon is a custom TON-inspired blue icon.

## Important
The project intentionally does not pad the APK with useless data to force an 80 MB size. A real release APK should stay lean. If you require a target of ~80 MB for a store/build constraint, add legitimate assets (animated NFT media, sound packs, etc.) rather than filler bytes.
