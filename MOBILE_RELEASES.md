# Mobile releases

Both native apps use the identifier `com.puphr.departmentofwarrr`. Codemagic uploads iOS builds to TestFlight and produces a signed Android bundle for manual upload to Google Play.

## Android

Use JDK 17, Android SDK platform 36, Node 22, and the pnpm version pinned in `package.json`. Install JavaScript dependencies with `pnpm install --frozen-lockfile`.

Use the upload key already registered in Play Console if this package has shipped. For a first Play release, create a dedicated upload key and store a private backup. Keep its passwords in your password manager.

```sh
keytool -genkeypair -storetype PKCS12 -keystore /absolute/private/path/departmentofwarrr-upload.p12 \
  -alias departmentofwarrr-upload -keyalg RSA -keysize 2048 -validity 10000
```

Export the following for a local release. Codemagic sets the same variables when it fetches the uploaded keystore.

| Environment variable | Value |
| --- | --- |
| `CM_KEYSTORE_PATH` | Absolute path to the upload keystore |
| `CM_KEYSTORE_PASSWORD` | Keystore password |
| `CM_KEY_ALIAS` | Upload key alias |
| `CM_KEY_PASSWORD` | Key password, the same as the keystore password for a PKCS12 created by the command above |

Run `pnpm run release:android`. The script builds the web app, syncs the Android project, builds the AAB, and checks its signature. The output is `android/app/build/outputs/bundle/release/app-release.aab`. Increase `versionCode` in `android/app/build.gradle` before each new Google Play upload. Set `versionName` to the user-facing version.

## Codemagic

1. Add the GitHub repository in Codemagic and select a branch containing `codemagic.yaml`.
2. Under **Team settings → Code signing identities → Android keystores**, upload the Play upload key using the reference `departmentofwarrr-upload`. Run **Android Play release bundle** to download the signed AAB.
3. In Apple Developer, register the explicit bundle ID `com.puphr.departmentofwarrr`. Create a matching app in App Store Connect for TestFlight or App Store upload.
4. In Codemagic **Code signing identities**, add the Apple Distribution certificate and its private key as a password-protected `.p12`, then add a matching App Store provisioning profile. The iOS workflow selects those identities by distribution type and bundle ID. Codemagic can also fetch the profile from the Apple Developer Portal after an App Store Connect API integration is configured.
5. Run **iOS TestFlight upload**. It builds the web app, syncs the CocoaPods workspace, sets the build number from the Codemagic project counter, applies the signing profile, and exports a signed IPA in `build/ios/ipa/`. Codemagic uploads the IPA using the `codemagic` App Store Connect integration. Apple processes it before it appears in TestFlight. Update `MARKETING_VERSION` in both configurations of `ios/App/App.xcodeproj/project.pbxproj` for a new version. If the app already has uploads, ensure the Codemagic counter is above the last uploaded build number for that version.

The iOS archive uses the shared `App` scheme and Xcode 26.1. For a local Xcode build on macOS, run `pnpm run build && pnpm exec cap sync ios`, open `ios/App/App.xcworkspace`, and choose your Apple Developer team.

[Android signing guide](https://developer.android.com/studio/publish/app-signing) · [Codemagic Capacitor guide](https://docs.codemagic.io/yaml-quick-start/building-an-ionic-app/) · [Apple upload requirements](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)
