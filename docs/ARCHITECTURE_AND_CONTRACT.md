# Folio Translate — Architecture, Open-Source Stack & IPC Contract

> **Division of Labor**
> - **Frontend (Neon)**: React 19 + TypeScript + Vite + Tailwind CSS + shadcn/ui + document previewers (`pdfjs-dist`, `docx-preview`, `pptx-preview`, `react-markdown`).
> - **Backend (Codex)**: Rust + Tauri v2 (`src-tauri`) — OAuth PKCE ("Sign in with ChatGPT"), Multi-provider LLM client (ChatGPT OAuth, OpenAI, Gemini, Ollama/Local), SQLite translation cache (`rusqlite`), gentle rate limiter (`governor`), document parsers & zero-retranslation layout composer (`zip` + `quick-xml`, `pulldown-cmark`, `lopdf`), and pluggable `BabelDOC` adapter for layout-preserving PDF translation.

---

## 1. Open-Source Dependency List (MIT / Apache-2.0)

### Frontend (`package.json`)
| Capability | Package | License |
| :--- | :--- | :--- |
| App Framework | `@tauri-apps/api`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`, `@tauri-apps/plugin-opener`, `@tauri-apps/plugin-store` | MIT / Apache-2.0 |
| UI Foundation | `react`, `react-dom`, `tailwindcss`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority` | MIT |
| Accessible Primitives (shadcn/ui) | `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-slot`, `@radix-ui/react-switch`, `@radix-ui/react-tabs`, `@radix-ui/react-tooltip` | MIT |
| PDF Preview | `pdfjs-dist` | Apache-2.0 |
| Word (`.docx`) Preview | `docx-preview` | MIT |
| PowerPoint (`.pptx`) Preview | `pptx-preview` | MIT |
| Markdown Preview | `react-markdown`, `remark-gfm` | MIT |

### Backend (`src-tauri/Cargo.toml`)
| Capability | Crate / Engine | License |
| :--- | :--- | :--- |
| Desktop Runtime & Plugins | `tauri = "2"`, `tauri-plugin-dialog = "2"`, `tauri-plugin-fs = "2"`, `tauri-plugin-opener = "2"`, `tauri-plugin-store = "2"` | MIT / Apache-2.0 |
| Async & HTTP | `tokio`, `reqwest` (rustls-tls) | MIT / Apache-2.0 |
| Local SQLite Cache | `rusqlite` (`bundled`) | MIT |
| Rate Limiting | `governor` | MIT |
| Secure Secret Storage | `keyring` (with local fallback) | MIT / Apache-2.0 |
| OAuth PKCE | `sha2`, `base64`, `rand`, `url` + `tokio::net::TcpListener` loopback | MIT / Apache-2.0 |
| DOCX / PPTX OOXML | `zip`, `quick-xml` | MIT |
| Markdown AST | `pulldown-cmark` | MIT |
| PDF Composition | `lopdf` | MIT |
| PDF Layout-Preserving Engine | **BabelDOC** (external CLI / `uvx babeldoc` sidecar adapter) | Apache-2.0 |

---

## 2. Core Workflow: Translate Once, Compose & Preview Freely

1. User drops or selects a file (`.docx`, `.pptx`, `.pdf`, `.md`) -> `inspect_document`.
2. User clicks **Translate** -> `start_document_translation`:
   - Backend parses document into structured `BilingualSegment[]` (or delegates PDF to `BabelDOC` to produce `translated_mono.pdf` + extracted page segments).
   - Every segment is looked up in **SQLite cache** keyed by `sha256(provider | model | source_lang | target_lang | normalized_text)`.
   - Uncached segments are translated through the **gentle rate limiter** (`governor` + bounded concurrency semaphore) with live `doc:progress` events.
   - Result is stored as a `BilingualDocumentArtifact` under app data (`jobs/<job_id>/`).
3. User switches layouts in the live preview workbench with **zero extra LLM calls**:
   - `translated_only` (仅译文)
   - `side_by_side` (左右对照)
   - `top_bottom` (上下对照)
   - `alternating_pages` (一页原文一页译文交替排)
   - One-click `order`: `source_first` <-> `target_first` (一键互换左右/上下/交替顺序)
4. Frontend calls `compose_preview({ jobId, layoutMode, order })`:
   - Rust composes the output file locally in milliseconds and returns `previewPath` (plus `renderedMarkdown` for `.md` and `segments` for synchronized reader).
5. User clicks **Export** -> native Save dialog via `tauri-plugin-dialog` -> `export_composed_document`.

---

## 3. Tauri IPC Contract (Exact Command & Payload Schema)

All JSON payloads use **camelCase** (`#[serde(rename_all = "camelCase")]`).

### Enums
- `ProviderKind`: `"chatgpt_oauth" | "openai" | "gemini" | "local_openai"`
- `DocumentFormat`: `"docx" | "pptx" | "pdf" | "md"`
- `LayoutMode`: `"translated_only" | "side_by_side" | "top_bottom" | "alternating_pages"`
- `BilingualOrder`: `"source_first" | "target_first"`

### Commands
1. `get_app_config() -> AppConfig`
2. `save_app_config(config: AppConfig) -> AppConfig`
3. `start_chatgpt_oauth() -> OAuthSessionInfo`
4. `disconnect_chatgpt_oauth() -> ()`
5. `test_provider_connection(provider: ProviderKind) -> ProviderHealth`
6. `detect_engines() -> EngineEnvironmentStatus`
7. `translate_text(req: TextTranslateRequest) -> TextTranslateResponse`
8. `inspect_document(file_path: String) -> DocumentMeta`
9. `start_document_translation(req: DocumentTranslateRequest) -> DocumentJobStarted`
10. `cancel_document_translation(job_id: String) -> ()`
11. `get_document_artifact(job_id: String) -> BilingualDocumentArtifact`
12. `compose_preview(req: ComposeLayoutRequest) -> ComposedOutput`
13. `export_composed_document(req: ExportDocumentRequest) -> ExportResult`
14. `get_cache_stats() -> CacheStats`
15. `clear_translation_cache() -> ()`

### Events (Backend -> Frontend)
- `auth:updated` -> `OAuthSessionInfo`
- `doc:progress` -> `JobProgressEvent`
- `doc:completed` -> `BilingualDocumentArtifact`
- `doc:error` -> `{ jobId: string; message: string }`
