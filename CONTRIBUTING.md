# Contributing to Folio Translate

Thank you for your interest in contributing to **Folio Translate**!

## Development Setup

### Frontend Only (Fast UI Iteration)
You can develop and preview the React + Tailwind UI without Rust installed:
```bash
npm install
npm run dev
```
Open `http://localhost:1420`.

### Full Tauri v2 Desktop App
1. Install [Node.js](https://nodejs.org/) (v20+) and [Rustup](https://rustup.rs/).
2. On Windows, install Visual Studio C++ Build Tools (MSVC). On macOS, run `xcode-select --install`.
3. Optional PDF layout-preserving engine:
   ```bash
   uv tool install babeldoc
   ```
4. Start the app in dev mode:
   ```bash
   npm run tauri dev
   ```

## Before Opening a Pull Request

1. Run TypeScript typechecking and frontend production build:
   ```bash
   npm run typecheck
   npm run build
   ```
2. If you touched Rust code under `src-tauri/`, verify it compiles cleanly:
   ```bash
   cargo check --manifest-path src-tauri/Cargo.toml
   ```
3. Keep PRs focused on a single feature or bugfix, and include screenshots if changing UI layouts or themes.

## Architecture Notes

See [docs/ARCHITECTURE_AND_CONTRACT.md](./docs/ARCHITECTURE_AND_CONTRACT.md) for the Tauri IPC schema, supported providers, and local SQLite cache design.
