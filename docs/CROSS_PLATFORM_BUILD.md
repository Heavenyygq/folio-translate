# Cross-platform builds

Run these commands from the repository root. Use Node.js 22, npm, and stable Rust installed through `rustup`. The lockfiles select the Tauri CLI and Rust dependencies used by CI.

## macOS

Install Xcode and select it with `xcode-select`. The build compiles a Swift Vision OCR helper for the target architecture. The installed app can run OCR using the system Vision framework without Xcode.

```sh
npm ci
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri -- build --target aarch64-apple-darwin --bundles app,dmg
npm run tauri -- build --target x86_64-apple-darwin --bundles app,dmg
```

Each target writes its app and DMG under `src-tauri/target/<target>/release/bundle/`. The app deployment target is macOS 13.0. The pinned llama.cpp release (`b12948`) requires macOS 13.3 for local inference. Folio accepts the architecture-specific macOS ZIP names and the `.tar.gz` packages that llama.cpp currently publishes. macOS installers from CI are built without Developer ID credentials or notarization. [llama.cpp release assets](https://github.com/ggml-org/llama.cpp/releases/expanded_assets/b12948) · [Tauri macOS signing](https://v2.tauri.app/distribute/sign/macos/)

## Android arm64

Use JDK 21, Python 3, and Android SDK Command-line Tools. Set `JAVA_HOME` to your JDK and `ANDROID_HOME` to your SDK directory before running these commands on Linux or macOS.

```sh
npm ci
rustup target add aarch64-linux-android
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
sdkmanager --licenses
sdkmanager 'platform-tools' 'platforms;android-36' 'build-tools;36.0.0' 'ndk;27.3.13750724'
export NDK_HOME="$ANDROID_HOME/ndk/27.3.13750724"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS='-C link-arg=-Wl,-z,max-page-size=16384'
npm run tauri -- android init --ci --skip-targets-install --config src-tauri/tauri.mobile.conf.json
python3 scripts/configure-android.py
npm run tauri -- android build --ci --target aarch64 --apk --config src-tauri/tauri.mobile.conf.json
```

The configuration script sets both `compileSdk` and `targetSdk` to API 36, pins NDK r27d, and verifies the generated activity enables edge-to-edge. Rerun it whenever you regenerate the Android project. The workflow checks the packaged target SDK and APK alignment. [Android 16 SDK](https://developer.android.com/about/versions/16/setup-sdk) · [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16) · [Android 16 KB page sizes](https://developer.android.com/guide/practices/page-sizes)

The release APK is under `src-tauri/gen/android/app/build/outputs/apk/` and requires signing before installation. Add `--debug` to the build command for a debug-signed test APK. [Tauri Android signing](https://v2.tauri.app/distribute/sign/android/)

## iOS arm64

Use macOS with Xcode 26 and its iOS platform tools, and install XcodeGen. The generated project targets iOS 16.0 and uses the SDK shipped with the selected Xcode.

```sh
brew install xcodegen
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
npm ci
rustup target add aarch64-apple-ios
npm run tauri -- ios init --ci --skip-targets-install --config src-tauri/tauri.mobile.conf.json
npm run tauri -- ios build --ci --target aarch64 --no-sign --archive-only --config src-tauri/tauri.mobile.conf.json
find src-tauri/gen/apple -type d -name '*.xcarchive'
```

For a signed IPA, configure your Apple team, certificate, and provisioning profile, then build with the matching export method. For example, with App Store distribution credentials already configured:

```sh
export APPLE_DEVELOPMENT_TEAM='YOUR_TEAM_ID'
npm run tauri -- ios build --ci --target aarch64 --export-method app-store-connect --config src-tauri/tauri.mobile.conf.json
```

Tauri automatically loads the macOS override. Pass `--config src-tauri/tauri.mobile.conf.json` to both mobile initialization and builds. The mobile apps save API keys and OAuth tokens in their private app data directory as `secrets.json` with mode `0600`. Mobile one-click LLM deployment directs users to a cloud provider or a configured LAN endpoint. iOS prompts for local network access when connecting to a LAN server. [Tauri configuration files](https://v2.tauri.app/develop/configuration-files/) · [Tauri iOS signing](https://v2.tauri.app/distribute/sign/ios/)

## Document import and export

Android Storage Access Framework `content://` selections and iOS Files `file://` selections are staged under the app data directory in `imports/`. Folio uses the staged local path for inspection, translation, document previews, and source image display. When a provider omits a supported extension, Folio identifies PDF, DOCX, PPTX, PNG, JPEG, WEBP, BMP, or UTF-8 Markdown from the file contents.

Android can export through the system save picker to a writable `content://` destination. The export command also accepts writable `file://` destinations. On iOS, the Export button saves the composed document to the app's own storage. An empty destination on any platform resolves to `<app_data_dir>/exports/<stem>-<layout>-<order>.<ext>`. macOS continues to save to the local path selected in its native save dialog.

For an on-device smoke test, select a document from Android Files or iOS Files, translate it, check the preview, and export it. On Android, reopen the exported file in the selected provider. On iOS, check the export path shown by Folio for the saved file. Import an image separately to check source image display. OCR for translating standalone images is currently available on macOS and Windows.

## CI artifacts

Run **Build all platforms** manually in GitHub Actions or push a `v*` or `release-*` tag. Each run uploads the Windows x64 NSIS installer, both macOS DMGs, the Android arm64 APK, and a compressed unsigned iOS device `.xcarchive` to the run’s artifacts.

The repository ignores the Windows BabelDoc runtime under `src-tauri/resources/babeldoc/`. A clean CI checkout omits that optional runtime from the installer. The existing local Windows build includes it when the files are available. The macOS and mobile bundles also omit those resources.
