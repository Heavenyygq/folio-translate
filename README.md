# Folio Translate

[简体中文](./README.zh-CN.md) | **English**

> **Translate once. Compose any bilingual layout locally with zero extra tokens.**

[![Official Website](https://img.shields.io/badge/Official_Website-Live-e2441c?style=flat-square)](https://heavenyygq.github.io/folio-translate/)
[![Release v0.1.0](https://img.shields.io/badge/Release-v0.1.0-1b4ed8?style=flat-square)](https://github.com/Heavenyygq/folio-translate/releases/tag/v0.1.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-12161f?style=flat-square)](./LICENSE)

**Folio Translate** is an open-source, cross-platform desktop bilingual document translator built with **Tauri v2, React 19, and Rust** (Windows / macOS).

Most document translators force you to re-spend API tokens every time you want a different reading layout, or strip out PDF columns, equations, and tables. **Folio takes a different approach**: translate a document once into a structured local bilingual artifact, then switch freely between **Translated Only**, **Side-by-Side**, **Top-and-Bottom**, and **Alternating Pages**—with one-click source/target order swap—composed locally in Rust in milliseconds with **zero extra LLM calls**.

- 🌐 **Official Website (with live layout composer)**: https://heavenyygq.github.io/folio-translate/
- 📦 **Windows Installers**: [GitHub Releases v0.1.0](https://github.com/Heavenyygq/folio-translate/releases/tag/v0.1.0)

![Folio Translate Retro Poster Workbench](./docs/assets/app-theme-poster.png)

---

## ✨ Key Features

### 1. Translate Once, Compose Four Bilingual Layouts
Drop a `.pdf`, `.docx`, `.pptx`, or `.md` file into the workbench. Once translated, switch and export any layout locally without re-spending quota:
- **Translated Only**: Clean, distraction-free reading and delivery;
- **Side-by-Side**: Two-column comparison for reviewing technical papers and contracts;
- **Top-and-Bottom**: Paragraph-by-paragraph alignment for narrow screens and study;
- **Alternating Pages**: One source page followed by one translated page for printing and annotation;
- **One-Click Order Swap**: Flip between `Source first` and `Target first` instantly.

### 2. Five Curated Reading Themes
Each theme calibrates typography, corner geometry, surface texture, and contrast for long reading sessions:
| Theme | Aesthetic | Best For |
| :--- | :--- | :--- |
| **Retro Poster** | 80s/90s print poster, bold black outlines, vermilion & cobalt | Signature default workspace |
| **Liquid Glass** | Translucent frosted surfaces, crisp highlights, rounded sans | Bright daylight desktops |
| **Parchment** | Handcrafted kraft paper stock, warm ink, book serif | Academic papers & long-form prose |
| **Dark Glass** | Low-glare obsidian frosted glass | Late-night proofreading |
| **Retro Hi-Fi** | Cream chassis tones, signal-orange keys, olive LCD accents | Hardware-inspired focus |

| Liquid Glass | Parchment |
| :---: | :---: |
| ![Liquid Glass](./docs/assets/app-theme-liquid.png) | ![Parchment](./docs/assets/app-theme-parchment.png) |

### 3. Zero-Friction Accounts & Offline Local Models
- **Sign in with ChatGPT**: Built-in OAuth 2.0 PKCE loopback sign-in;
- **OpenAI API & Google Gemini**: Custom model selection and rate-limit tuning;
- **Local OpenAI-Compatible Models**: Native support for **Ollama, LM Studio, and vLLM** for 100% offline, private translation.

### 4. Local-First Resilience for Long Documents
- **Embedded SQLite Segment Cache (`rusqlite`)**: Keys every segment by `sha256(provider | model | source_lang | target_lang | normalized_text)` so interrupted or repeated jobs resume instantly;
- **Gentle Token-Bucket Rate Limiter (`governor`)**: Smooths concurrency to prevent `429` errors on long papers;
- **Layout-Preserving PDF Engine (`BabelDOC` + `lopdf`)**: Retains multi-column layouts, formulas, and tables;
- **Local Credential Store (`keyring`)**: API keys and OAuth tokens stay strictly on your machine.

---

## 📖 5-Minute Quick Start Guide

### Step 1: Download & Install
Visit [GitHub Releases v0.1.0](https://github.com/Heavenyygq/folio-translate/releases/tag/v0.1.0):
- **Windows Full Setup (`Folio.Translate_0.1.0_x64-setup.exe`, 150.6 MB)**: Recommended. Bundles the **BabelDOC** runtime for out-of-the-box layout-preserving PDF translation;
- **Windows MSI (`Folio.Translate_0.1.0_x64_en-US.msi`, 9.21 MB)**: Lightweight installer for Word, PowerPoint, and Markdown (install `uv tool install babeldoc` on demand for PDFs);
- **macOS**: Build natively from source (see below).

### Step 2: Connect a Provider (Cloud or Offline)
Open **Settings** in the bottom-left (or press `Ctrl + K` / `⌘ + K` to open the Command Palette):
1. **ChatGPT OAuth**: Click *Sign in with ChatGPT* and complete sign-in in your browser;
2. **OpenAI / Gemini**: Paste your API key and click *Test Connection*;
3. **Local Ollama / LM Studio**: Start your local server (e.g. `http://localhost:11434/v1`), select *Local OpenAI-compatible*, enter your model name (`qwen2.5:14b`, `llama3.1`, etc.), and click *Test Connection*.

### Step 3: Translate & Resume Anytime
1. Switch to **Documents** in the sidebar;
2. Drag and drop any `.pdf`, `.docx`, `.pptx`, or `.md` file (or click the built-in **Demo Document** to try the UI with zero setup);
3. Choose your target language and click **Translate**—progress is cached segment-by-segment in local SQLite.

### Step 4: Compose & Export
Switch between **Translated Only**, **Side-by-Side**, **Top-and-Bottom**, and **Alternating Pages**, flip source/target order, and click **Export** without spending any extra tokens.

---

## 🛠️ Development & Building from Source

### 1. Preview Frontend Only (No Rust Required)
```bash
npm install
npm run dev
```
Open `http://localhost:1420` to test the UI, text translator, and interactive demo document workbench.

### 2. Run Full Desktop App (Tauri v2 + Rust)
Prerequisites:
- **Windows**: [Rustup](https://rustup.rs/) + Visual Studio C++ Build Tools (MSVC)
- **macOS**: Xcode Command Line Tools (`xcode-select --install`) + [Rustup](https://rustup.rs/)
- **Optional (PDF layout preservation)**: `uv tool install babeldoc`

```bash
npm install
npm run tauri dev
```

### 3. Build Release Installer
```bash
npm run tauri build
```

---

## 🧩 Open-Source Stack (MIT / Apache-2.0)

| Layer | Key Packages |
| :--- | :--- |
| Desktop Runtime | `Tauri v2`, `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-opener`, `tauri-plugin-store` |
| Frontend & Previewers | `React 19`, `TypeScript`, `Tailwind CSS v4`, `Radix UI`, `pdfjs-dist`, `docx-preview`, `pptx-preview`, `react-markdown` |
| Rust Backend & Engines | `tokio`, `reqwest`, `rusqlite`, `governor`, `keyring`, `lopdf`, `zip`, `quick-xml`, `pulldown-cmark`, `BabelDOC` |

See [docs/ARCHITECTURE_AND_CONTRACT.md](./docs/ARCHITECTURE_AND_CONTRACT.md) for the full IPC contract.

---

## 📄 License

Released under the [MIT License](./LICENSE). Contributions are welcome—see [CONTRIBUTING.md](./CONTRIBUTING.md)!
