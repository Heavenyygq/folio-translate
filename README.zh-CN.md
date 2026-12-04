# Folio Translate

**简体中文** | [English](./README.md)

> **文档只译一次，版面随时重排。**  
> **Translate once. Compose any bilingual layout locally with zero extra tokens.**

[![Official Website](https://img.shields.io/badge/Official_Website-Live-e2441c?style=flat-square)](https://heavenyygq.github.io/folio-translate/)
[![Release v0.1.0](https://img.shields.io/badge/Release-v0.1.0-1b4ed8?style=flat-square)](https://github.com/Heavenyygq/folio-translate/releases/tag/v0.1.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-12161f?style=flat-square)](./LICENSE)

**Folio Translate** 是一款基于 **Tauri v2 + React 19 + Rust** 打造的开源跨平台桌面双语文档翻译器（Windows / macOS）。  
传统的文档翻译工具往往每换一种排版就得重新付费跑一遍模型，或者把 PDF 公式、双栏和表格洗得面目全非。**Folio 的思路完全不同**：文档只需翻译一次，结构化双语译本立即缓存在本地，之后无论你要 **仅译文、左右对照、上下对照、交替分页**，还是 **一键互换原文/译文顺序**，全部由 Rust 在本地毫秒级重组导出，**额外 Token 消耗为 0**。

- 🌐 **官方网站（含在线双语排版演示）**：https://heavenyygq.github.io/folio-translate/
- 📦 **Windows 安装包下载**：[Releases v0.1.0](https://github.com/Heavenyygq/folio-translate/releases/tag/v0.1.0)

![Folio Translate 港风海报主题实机工作台](./docs/assets/app-theme-poster.png)

---

## ✨ 为什么选择 Folio Translate？

### 1. 一次翻译，四种双语版面自由切换
拖入 `.pdf`、`.docx`、`.pptx` 或 `.md` 后，Folio 会在本地生成一份结构化双语产物。你可以在工作台里随时切换并导出：
- **仅译文（Translated Only）**：适合沉浸精读与直接交付；
- **左右对照（Side-by-Side）**：适合逐段校对合同、技术文档与论文；
- **上下对照（Top-and-Bottom）**：适合窄屏精读与语言学习；
- **交替分页（Alternating Pages）**：一页原文、一页译文，专为打印与批注设计；
- **一键顺序互换**：随时切换 `原文在前` / `译文在前`，全部本地重组，不产生任何 API 费用。

### 2. 五套策展阅读主题，让长文精读成为享受
不止是换个底色，Folio 为每套主题独立定制了圆角几何、字族搭配、纸张肌理与对比度：
| 主题 | 视觉气质 | 适用场景 |
| :--- | :--- | :--- |
| **港风海报（Retro Poster）** | 80/90 年代印刷海报、粗黑描边、朱红与钴蓝撞色 | 默认招牌风格，层级鲜明 |
| **液态玻璃（Liquid Glass）** | 透光磨砂浮层与折射高光边，圆润无衬线字体 | 高亮度现代桌面环境 |
| **手工牛皮纸（Parchment）** | 暖棕纤维纸纹、书卷宋体与火漆红点缀 | 论文、专著与长文精读 |
| **暗夜玻璃（Dark Glass）** | 黑曜石低眩光磨砂夜读台 | 夜间长时间校对 |
| **复古随身听（Retro Hi-Fi）** | 奶油色机身、信号橙实体键与橄榄绿 LCD 细节 | 工业风与复古硬件爱好者 |

| 液态玻璃（Liquid Glass） | 手工牛皮纸（Parchment） |
| :---: | :---: |
| ![Liquid Glass](./docs/assets/app-theme-liquid.png) | ![Parchment](./docs/assets/app-theme-parchment.png) |

### 3. 免折腾接模型，云端与本地离线通吃
- **Sign in with ChatGPT**：内置 OAuth 2.0 PKCE 本地回环授权，免手动复制 Key；
- **OpenAI API / Google Gemini**：支持自定义模型名、Base URL 与并发速率；
- **本地离线模型**：原生兼容 **Ollama / LM Studio / vLLM** 等 OpenAI 协议端点，断网也能安全翻译机密文档。

### 4. 为长文档而生的本地韧性架构
- **SQLite 段落级缓存（`rusqlite`）**：每段译文按 `sha256(provider | model | source_lang | target_lang | normalized_text)` 写入本地数据库，中途断网、关闭软件或重复翻译时瞬间命中缓存、断点续译；
- **温和令牌桶限流（`governor`）**：平滑控制并发请求速率，整本论文翻译不再频繁触发 `429 Too Many Requests`；
- **PDF 原版面保留（`BabelDOC` + `lopdf`）**：完整保留双栏、数学公式、图表与表格边界；
- **零中转隐私保护**：所有 API Key 与 OAuth 凭据保存在系统原生 `keyring` 中，数据直连你选择的模型服务。

---

## 📖 新手五分钟上手教程

### 第一步：下载并安装
前往 [GitHub Releases v0.1.0](https://github.com/Heavenyygq/folio-translate/releases/tag/v0.1.0) 选择适合你的安装包：
- **Windows 完整版（`Folio.Translate_0.1.0_x64-setup.exe`，150.6 MB）**：推荐大多数用户。已打包 PDF 保版面引擎 **BabelDOC** 运行环境，双击安装后开箱即用；
- **Windows 轻量版（`Folio.Translate_0.1.0_x64_en-US.msi`，9.21 MB）**：适合主要翻译 Word / PPT / Markdown，或希望自行通过 `uv tool install babeldoc` 管理 PDF 引擎的用户；
- **macOS 用户**：请参见下方「开发者与 macOS 源码构建」章节，一行命令即可编译原生 `.app / .dmg`。

### 第二步：配置翻译引擎（支持离线免费）
打开 Folio Translate 后，点击左下角 **设置（Settings）**（或按 `Ctrl + K` / `⌘ + K` 呼出命令面板搜索设置），任选一种接入方式：
1. **ChatGPT 账号登录**：点击「Sign in with ChatGPT」，浏览器完成 OAuth 授权后自动回传本地；
2. **云端 API（OpenAI / Gemini）**：填入 API Key，点击「测试连接」确认绿色通过即可；
3. **本地离线模型（Ollama / LM Studio）**：
   - 先在本机启动 Ollama（默认地址 `http://localhost:11434/v1`）或 LM Studio；
   - 在 Folio 中选择「本地 OpenAI 兼容模型」，填入端点地址与模型名（如 `qwen2.5:14b`、`llama3.1` 等），点击测试连接即可完全离线翻译。

### 第三步：拖入文档并开始翻译
1. 切换到左侧 **「文档翻译」** 标签页；
2. 直接把 `.pdf`、`.docx`、`.pptx` 或 `.md` 文件拖入工作区（也可以点击 **「体验示例文档」** 零配置感受界面）；
3. 选择目标语言与翻译引擎，点击 **「开始翻译」**；
4. 顶部进度条会实时显示已翻译段落与 SQLite 缓存命中情况；若中途暂停或断网，下次点击继续将自动从断点续译。

### 第四步：自由切换双语版面并导出
翻译完成后，你无需再次消耗任何额度，即可在工作台工具栏自由实验：
1. 在 **仅译文 / 左右对照 / 上下对照 / 交替分页** 之间任意切换，实时查看渲染效果；
2. 点击 **顺序互换** 按钮，一键切换「原文在前」或「译文在前」；
3. 确认满意后点击 **「导出」**，选择保存路径即可得到排版完好的成品文档。

### 第五步：个性化你的阅读台
- 点击左侧主题栏，随时切换 **港风海报 / 液态玻璃 / 牛皮纸 / 暗夜玻璃 / 复古随身听**；
- 按 **`Ctrl + K`**（macOS 为 **`⌘ + K`**）可随时呼出全局命令面板，快速搜索历史记录、切换模式或打开设置；
- 需要快速翻译零散段落时，可切换到 **「文本翻译」** 标签页，历史记录同样自动保存在本地。

---

## 🛠️ 开发者与 macOS 源码构建

### 1. 仅预览前端界面（无需安装 Rust）
```bash
npm install
npm run dev
```
浏览器打开 `http://localhost:1420` 即可体验完整 UI、文本翻译器与交互式示例文档工作台。

### 2. 运行完整桌面端（Tauri v2 + Rust）
环境准备：
- **Windows**：安装 [Rustup](https://rustup.rs/) + Visual Studio C++ Build Tools (MSVC)
- **macOS**：安装 Xcode Command Line Tools (`xcode-select --install`) + [Rustup](https://rustup.rs/)
- **可选（PDF 保版面引擎）**：`uv tool install babeldoc`

```bash
npm install
npm run tauri dev
```

### 3. 打包正式安装包
```bash
npm run tauri build
```

---

## 🧩 开源技术栈（MIT / Apache-2.0）

| 层级 | 核心依赖 |
| :--- | :--- |
| 桌面运行时 | `Tauri v2`, `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-opener`, `tauri-plugin-store` |
| 前端界面与预览 | `React 19`, `TypeScript`, `Tailwind CSS v4`, `Radix UI`, `pdfjs-dist`, `docx-preview`, `pptx-preview`, `react-markdown` |
| Rust 后端与本地引擎 | `tokio`, `reqwest`, `rusqlite`, `governor`, `keyring`, `lopdf`, `zip`, `quick-xml`, `pulldown-cmark`, `BabelDOC` |

架构详情与完整 IPC 契约请参阅 [docs/ARCHITECTURE_AND_CONTRACT.md](./docs/ARCHITECTURE_AND_CONTRACT.md)。

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。欢迎提交 Issue 与 Pull Request！
