# Folio Translate

Open-source cross-platform desktop translator (Windows / macOS) built with **Tauri v2**, **React 19**, **Tailwind CSS**, and **Rust**.

## Core Highlights

- **Translate Once, Compose Freely**: Translate Word (`.docx`), PowerPoint (`.pptx`), PDF (`.pdf`), or Markdown (`.md`) once into a cached bilingual artifact, then switch live between **Translated Only**, **Side-by-Side**, **Top-and-Bottom**, and **Alternating Pages** — with one-click source/target order swap — and export without re-spending quota.
- **Zero-Friction Accounts & Local Models**: Supports **Sign in with ChatGPT** (OAuth 2.0 PKCE), **OpenAI API**, **Google Gemini**, and **Local OpenAI-compatible models** (Ollama / LM Studio / vLLM).
- **Local-First Resilience**: Embedded SQLite (`rusqlite`) segment cache for instant resume + gentle token-bucket rate limiter (`governor`) to avoid 429s on long documents.
- **Mature Open-Source Stack (MIT / Apache-2.0)**: `pdfjs-dist`, `docx-preview`, `pptx-preview`, `react-markdown`, `BabelDOC` (PDF layout-preserving engine), `lopdf`, `zip` + `quick-xml`, `pulldown-cmark`, and official Tauri v2 plugins.

## Quick Start

### 1. Preview Frontend Immediately (No Rust Required)
```bash
npm install
npm run dev
```
Open `http://localhost:1420` to test the UI, text translator, and interactive demo document workbench.

### 2. Run Full Desktop App (Tauri v2 + Rust)
Prerequisites:
- **Windows**: Install [Rustup](https://rustup.rs/) + Visual Studio C++ Build Tools (MSVC)
- **macOS**: Install Xcode Command Line Tools (`xcode-select --install`) + [Rustup](https://rustup.rs/)
- **Optional (PDF layout preservation)**: `uv tool install babeldoc`

```bash
npm run tauri dev
```

### 3. Build Release Installer
```bash
npm run tauri build
```
