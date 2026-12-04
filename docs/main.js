// Centralized GitHub repository and Release asset configuration.
// Replace `owner` with your GitHub username after creating the repository.
export const RELEASE_CONFIG = {
  owner: "Heavenyygq",
  repo: "folio-translate",
  tag: "v0.1.0",
  assets: {
    nsis: "Folio.Translate_0.1.0_x64-setup.exe",
    msi: "Folio.Translate_0.1.0_x64_en-US.msi",
  },
};

export function isReleaseConfigured() {
  return Boolean(RELEASE_CONFIG.owner && RELEASE_CONFIG.owner !== "YOUR_GITHUB_USERNAME");
}

export function getReleaseUrl(kind) {
  if (!isReleaseConfigured()) return "#download";
  const { owner, repo, tag, assets } = RELEASE_CONFIG;
  return `https://github.com/${owner}/${repo}/releases/download/${tag}/${assets[kind]}`;
}

export function getRepoUrl() {
  if (!isReleaseConfigured()) return "#download";
  const { owner, repo } = RELEASE_CONFIG;
  return `https://github.com/${owner}/${repo}`;
}

const SAMPLES = {
  md: {
    file: "folio-sample",
    sourceTitle: "The Craft of Clear Translation",
    sourceBody:
      "A good translation preserves not only the meaning of each sentence, but also the rhythm, structure, and hierarchy of the original document.",
    sourceQuote:
      "Translate once into a clean bilingual structure, then switch reading layouts locally without extra requests.",
    targetTitle: "清晰翻译的工艺",
    targetBody:
      "一份好的译本不仅准确传达句意，更完整保留原文的节奏、结构与版面层级。",
    targetQuote:
      "一次翻译即可生成清晰的本地双语结构，随后无需再次请求模型，即可在本地自由切换阅读版面。",
  },
  pdf: {
    file: "attention-notes",
    sourceTitle: "Scaled Dot-Product Attention",
    sourceBody:
      "In practice, we compute the attention function on a set of queries simultaneously, packed together into a matrix Q. Preserving equations and two-column bounds makes verification fast.",
    sourceQuote:
      "BabelDOC retains original PDF geometry while Folio composes alternating pages and side-by-side spreads locally.",
    targetTitle: "缩放点积注意力机制",
    targetBody:
      "在实际计算中，我们会将一组查询向量打包为矩阵 Q 并行求解。完整保留公式与双栏边界，让学术论文对照校对更加迅速。",
    targetQuote:
      "BabelDOC 保留原始 PDF 几何版面，Folio 则在本地即时拼装交替分页与左右对照译本。",
  },
  pptx: {
    file: "launch-deck",
    sourceTitle: "Q4 Product Architecture Review",
    sourceBody:
      "Slide 04: Moving layout composition to local Rust eliminated redundant model retries across regional deck reviews and cut turnaround time.",
    sourceQuote:
      "Export translated-only slides for executives and side-by-side speaker handouts from the exact same cached job.",
    targetTitle: "第四季度产品架构评审",
    targetBody:
      "第 04 页：将版面重组下沉至本地 Rust 后，跨区域演示文稿评审不再重复消耗翻译额度，交付周期显著缩短。",
    targetQuote:
      "同一份本地缓存任务，可一键导出面向高管的纯译文幻灯片与面向讲者的双语对照讲义。",
  },
};

const THEME_ORDER = ["poster", "liquid", "parchment", "dark", "hifi"];

const THEME_META = {
  poster: {
    src: "./assets/app-theme-poster.png",
    nameKey: "themes.poster",
    descKey: "themes.posterDesc",
    altZh: "Folio Translate 港风海报主题实机界面截图",
    altEn: "Folio Translate Retro Poster theme screenshot",
  },
  liquid: {
    src: "./assets/app-theme-liquid.png",
    nameKey: "themes.liquid",
    descKey: "themes.liquidDesc",
    altZh: "Folio Translate 液态玻璃主题实机界面截图",
    altEn: "Folio Translate Liquid Glass theme screenshot",
  },
  parchment: {
    src: "./assets/app-theme-parchment.png",
    nameKey: "themes.parchment",
    descKey: "themes.parchmentDesc",
    altZh: "Folio Translate 手工牛皮纸主题实机界面截图",
    altEn: "Folio Translate Parchment theme screenshot",
  },
  dark: {
    src: "./assets/app-theme-dark.png",
    nameKey: "themes.dark",
    descKey: "themes.darkDesc",
    altZh: "Folio Translate 暗夜玻璃主题实机界面截图",
    altEn: "Folio Translate Dark Glass theme screenshot",
  },
  hifi: {
    src: "./assets/app-theme-hifi.png",
    nameKey: "themes.hifi",
    descKey: "themes.hifiDesc",
    altZh: "Folio Translate 复古随身听主题实机界面截图",
    altEn: "Folio Translate Retro Hi-Fi theme screenshot",
  },
};

const PLATFORM_CLI = {
  dev: `npm install
npm run dev          # http://localhost:1420
npm run tauri dev    # Tauri v2 + Rust desktop`,
  win: `# Requires Rustup + MSVC Build Tools
npm install
npm run tauri build  # Outputs .exe (NSIS) & .msi
uv tool install babeldoc  # Optional for MSI`,
  mac: `# Requires Xcode CLI Tools + Rustup
xcode-select --install
npm install
npm run tauri build  # Outputs .dmg / .app`,
};

const I18N = {
  zh: {
    "nav.themes": "阅读主题",
    "nav.workbench": "文档工作台",
    "nav.guide": "上手教程",
    "nav.engines": "模型与缓存",
    "nav.download": "下载",
    "nav.faq": "常见问题",
    "hero.title": "文档只译一次，版面随时重排。",
    "hero.lead":
      "为 Windows 与 macOS 打造的开源桌面双语翻译器。译完即缓存在本地，零额外请求自由切换四种阅读版面。",
    "hero.primary": "下载 Windows 完整版",
    "hero.primaryMac": "获取 macOS 构建指南",
    "composer.sampleLabel": "切换示例文档",
    "composer.sampleMd": "samples/folio-sample.md (Markdown)",
    "composer.samplePdf": "attention-notes.pdf (技术论文)",
    "composer.samplePptx": "launch-deck.pptx (演示文稿)",
    "composer.side": "左右对照",
    "composer.top": "上下对照",
    "composer.alt": "交替分页",
    "composer.only": "仅译文",
    "composer.swapLabel": "译文在前",
    "composer.footNote": "切换版面与顺序均由 Rust 在本地即时重组，无需重新调用模型。",
    "composer.zeroTokens": "0 额外 Token 消耗",
    "composer.exportBtn": "导出当前版面 (.html)",
    "composer.exportedToast": "已按当前版面本地生成并导出双语文档。",
    "themes.title": "五套策展阅读主题，随长文心境切换。",
    "themes.intro":
      "从透光液态玻璃到手工牛皮纸与印刷海报，每套主题都独立调校了字体、圆角与对比度。",
    "themes.poster": "港风海报",
    "themes.liquid": "液态玻璃",
    "themes.parchment": "牛皮纸",
    "themes.dark": "暗夜玻璃",
    "themes.hifi": "复古随身听",
    "themes.posterDesc": "80/90 年代港日印刷海报风格，粗黑描边、朱红与钴蓝撞色，视觉层次鲜明利落。",
    "themes.liquidDesc": "透光磨砂浮层与折射高光边，搭配圆润无衬线字体，适合日常高亮度桌面环境。",
    "themes.parchmentDesc": "手工牛皮纸纤维肌理、暖棕油墨与书卷宋体，为学术论文与长文精读提供温和纸感。",
    "themes.darkDesc": "深邃黑曜石磨砂玻璃与低眩光护眼夜读台，夜间长时间校对依然舒适。",
    "themes.hifiDesc": "奶油色机身质感、信号橙实体键与橄榄绿 LCD 屏幕细节，致敬经典便携随身听设计。",
    "themes.zoomBtn": "高清大图预览",
    "lightbox.prev": "上一套",
    "lightbox.next": "下一套",
    "lightbox.close": "关闭",
    "workbench.title": "完整保留原版面，导出无需重复计费。",
    "workbench.intro":
      "拖入 PDF、Word、PowerPoint 或 Markdown 文档后，Folio 会将结构与双语段落缓存在本地，随时重组为四种版面并直接导出。",
    "workbench.pdfHead": "PDF 原版面还原",
    "workbench.pdf": "接入 BabelDOC 保版面引擎与 lopdf 本地拼页，保留双栏、数学公式与复杂表格。",
    "workbench.officeHead": "Word 与 PowerPoint 原生解析",
    "workbench.office": "基于 zip 与 quick-xml 解析 OOXML 节点，内置实时预览并保持原有样式层级。",
    "workbench.mdHead": "Markdown 语法树精准切分",
    "workbench.md": "使用 pulldown-cmark 切分段落，代码块、引用与表格结构不受破坏。",
    "workbench.caption": "Folio Translate 实机工作台：左侧任务历史与主题栏，右侧文档双语预览与导出面板。",
    "engines.title": "自由连接云端账号或本地离线模型。",
    "engines.intro":
      "可直接通过 OAuth 登录 ChatGPT，填写 OpenAI 或 Gemini 密钥，或接入本地 Ollama 与 LM Studio。所有译文段落都会写入本地 SQLite，断网或中断后瞬间续译。",
    "engines.cacheTitle": "本地 SQLite 段落去重缓存",
    "engines.cacheDesc": "内置 rusqlite 按模型、语言与规范化文本生成 SHA-256 键，跳过重复片段。",
    "engines.rateTitle": "长文档温和令牌桶限流",
    "engines.rateDesc": "通过 Rust governor 平滑控制并发请求速率，整本论文翻译不易触发 429。",
    "engines.colProvider": "引擎 / 本地组件",
    "engines.colRole": "能力说明",
    "engines.colMode": "运行方式",
    "engines.rowOauth": "OAuth 2.0 PKCE 本地回环授权登录",
    "engines.rowApi": "自定义模型与并发速率配置",
    "engines.rowLocal": "兼容 OpenAI 接口的本地推理服务",
    "engines.rowCache": "本地 SQLite 缓存与令牌桶限流器",
    "engines.rowBabel": "PDF 原版面还原翻译引擎",
    "guide.title": "五分钟上手：从安装到导出双语成品。",
    "guide.intro": "无需复杂命令行配置。下载安装、接好你的云端账号或本地模型，拖入文档即可开始无痛双语精读。",
    "guide.s1Title": "安装桌面端并挑选版本",
    "guide.s1Body": "Windows 推荐直接安装 150.6 MB 完整版（.exe），已内置 PDF 保版面引擎 BabelDOC；仅翻译 Office 与 Markdown 可选 9.21 MB 轻量版（.msi）。",
    "guide.s1Tip": "macOS 用户可直接克隆源码，通过 Rustup 与 npm run tauri build 构建原生安装包。",
    "guide.s2Title": "连接云端模型或本地 Ollama",
    "guide.s2Body": "打开左下角设置，一键点击 Sign in with ChatGPT 完成 OAuth 授权，或填写 OpenAI / Gemini 密钥；追求完全离线隐私时，直接填入本地 Ollama 端点（http://localhost:11434/v1）。",
    "guide.s2Tip": "点击「测试连接」看到绿色状态即可，密钥全程保存在系统原生 keyring 中。",
    "guide.s3Title": "拖入文档，断点续译不丢进度",
    "guide.s3Body": "将 PDF、DOCX、PPTX 或 Markdown 文件拖入工作台，选好目标语言后点击开始翻译。每译完一段就会实时写入本地 SQLite，断网或关闭软件后再次打开自动续传。",
    "guide.s3Tip": "第一次打开可先点击「体验示例文档」，零配置试用全套双语界面。",
    "guide.s4Title": "零消耗切换版面、主题与导出",
    "guide.s4Body": "翻译完成后，在工具栏任意切换仅译文、左右对照、上下对照与交替分页，或一键互换原文与译文顺序，确认预览无误后直接导出。所有重排由 Rust 本地完成，0 额外 Token。",
    "guide.s4TipPrefix": "随时按下",
    "guide.s4TipSuffix": "可呼出命令面板，快速切换主题或检索历史译文。",
    "download.title": "下载桌面安装包，或从源码构建。",
    "download.intro":
      "提供开箱即用的 Windows 安装包（通过 GitHub Releases 分发），macOS 与开发者可直接拉取源码本地运行或打包。",
    "download.nsisBtn": "下载 Windows 完整版",
    "download.msiBtn": "MSI 轻量版 (9.21 MB)",
    "download.repoBtn": "GitHub 仓库",
    "download.colFile": "安装包 / 平台",
    "download.colNotes": "说明",
    "download.colSize": "体积",
    "download.nsisNote": "包含完整运行环境与 BabelDOC 支持",
    "download.msiNote": "标准桌面安装包，按需安装 BabelDOC",
    "download.macNote": "通过 Rustup 与 Xcode CLI 源码构建",
    "download.tabDev": "快速预览",
    "download.tabWin": "Windows 构建",
    "download.tabMac": "macOS 构建",
    "download.copy": "复制命令",
    "download.copied": "已复制",
    "download.copiedToast": "构建命令已复制到剪贴板。",
    "download.pendingReleaseToast": "尚未绑定 GitHub 用户名：请在 main.js 的 RELEASE_CONFIG.owner 中填入仓库所有者。",
    "download.caption": "手工牛皮纸（Parchment）主题实机截图，呈现纸本阅读质感。",
    "faq.title": "常见疑问与使用说明。",
    "faq.intro": "关于开源授权、零重复计费机制、PDF 保版面依赖与本地隐私保护的直接解答。",
    "faq.q1": "切换四种双语版面或导出时，会再次消耗模型额度吗？",
    "faq.a1": "不会。文档完成首次翻译后，所有双语段落与版面结构都会保存在本地缓存目录中。无论是切换仅译文、左右对照、上下对照、交替分页，还是互换原文与译文顺序，均由 Rust 在本地毫秒级重组，额外 Token 消耗为 0。",
    "faq.q2": "Folio 本身收费吗？可以完全离线使用吗？",
    "faq.a2": "Folio Translate 采用 MIT 协议完全开源免费。你可以直接使用本地 Ollama、LM Studio 或 vLLM 等兼容 OpenAI 接口的模型，实现全程断网离线翻译；也可以按需接入自己的 ChatGPT OAuth、OpenAI API 或 Google Gemini。",
    "faq.q3": "Windows 完整版（.exe）与轻量版（.msi）有什么区别？",
    "faq.a3": "Windows 完整版（150.6 MB）已打包 PDF 原版面还原引擎 BabelDOC 所需的运行环境，安装后开箱即可翻译复杂 PDF；轻量版（9.21 MB）体积小巧，适合主要翻译 Word、PPT、Markdown 或希望通过 uv tool install babeldoc 自行管理环境的用户。",
    "faq.q4": "翻译几百页长文档时中途断网或触发限流怎么办？",
    "faq.a4": "内置的 rusqlite 会按模型、语种和文本 SHA-256 哈希实时持久化每一段译文；重新开始任务时会自动命中缓存并从断点续译。同时 Rust governor 令牌桶限流器会平滑请求频率，大幅降低 429 报错概率。",
    "faq.q5": "我的文档内容与 API 密钥会经过第三方服务器吗？",
    "faq.a5": "不会。Folio 是纯本地桌面应用，API 密钥与 OAuth 凭据保存在系统原生 keyring 中，翻译请求直接发往你配置的模型服务商或本机推理端口，没有任何中间代理服务器。",
    "footer.desc": "开源跨平台桌面双语文档翻译器。一次翻译，自由排布与导出，数据与缓存完全掌握在本地。",
    "footer.navHead": "页面导航",
    "footer.stackHead": "开源技术栈",
    "footer.license": "MIT 开源协议发布",
  },
  en: {
    "nav.themes": "Themes",
    "nav.workbench": "Workbench",
    "nav.guide": "Tutorial",
    "nav.engines": "Engines & Cache",
    "nav.download": "Download",
    "nav.faq": "FAQ",
    "hero.title": "Translate once. Compose any layout.",
    "hero.lead":
      "Open-source desktop translator for Windows and macOS. Cache every document locally and switch between four bilingual layouts with zero extra calls.",
    "hero.primary": "Download for Windows",
    "hero.primaryMac": "Build for macOS",
    "composer.sampleLabel": "Choose sample document",
    "composer.sampleMd": "samples/folio-sample.md (Markdown)",
    "composer.samplePdf": "attention-notes.pdf (Research Paper)",
    "composer.samplePptx": "launch-deck.pptx (Slide Deck)",
    "composer.side": "Side-by-Side",
    "composer.top": "Top-and-Bottom",
    "composer.alt": "Alternating Pages",
    "composer.only": "Translated Only",
    "composer.swapLabel": "Target first",
    "composer.footNote": "Layout switching and order swaps run locally in Rust with zero extra API calls.",
    "composer.zeroTokens": "0 extra tokens",
    "composer.exportBtn": "Export current layout (.html)",
    "composer.exportedToast": "Exported bilingual HTML using your selected layout locally.",
    "themes.title": "Five curated themes built for reading.",
    "themes.intro":
      "From translucent glass to handcrafted kraft paper and print posters, each theme calibrates typography, corners, and contrast.",
    "themes.poster": "Retro Poster",
    "themes.liquid": "Liquid Glass",
    "themes.parchment": "Parchment",
    "themes.dark": "Dark Glass",
    "themes.hifi": "Retro Hi-Fi",
    "themes.posterDesc": "80s/90s print poster aesthetic with crisp black outlines and vermilion-cobalt contrast.",
    "themes.liquidDesc": "Translucent frosted surfaces and crisp highlights paired with rounded sans typography for daylight desks.",
    "themes.parchmentDesc": "Handcrafted kraft paper texture, warm ink, and book serif type for calm long-form study.",
    "themes.darkDesc": "Obsidian frosted glass and low-glare reading surfaces designed for late-night proofreading.",
    "themes.hifiDesc": "Cream chassis tones, signal-orange tactile keys, and olive LCD accents inspired by portable audio hardware.",
    "themes.zoomBtn": "Inspect full size",
    "lightbox.prev": "Previous",
    "lightbox.next": "Next",
    "lightbox.close": "Close",
    "workbench.title": "Preserve layout. Export without re-paying.",
    "workbench.intro":
      "Drop a PDF, Word, PowerPoint, or Markdown file once. Folio caches the bilingual structure locally so you can re-compose and export in milliseconds.",
    "workbench.pdfHead": "Layout-preserving PDF translation",
    "workbench.pdf": "Pairs BabelDOC with lopdf composition to preserve columns, equations, and complex tables.",
    "workbench.officeHead": "Native Word and PowerPoint parsing",
    "workbench.office": "Parses OOXML nodes with zip and quick-xml with built-in previewers and preserved styling.",
    "workbench.mdHead": "Structure-safe Markdown AST splitting",
    "workbench.md": "Uses pulldown-cmark to translate prose while keeping code blocks, quotes, and headings intact.",
    "workbench.caption": "Real Folio Translate capture showing task history, theme rail, and bilingual document preview.",
    "engines.title": "Connect cloud accounts or local models.",
    "engines.intro":
      "Sign in with ChatGPT OAuth, bring OpenAI or Gemini API keys, or run offline with Ollama and LM Studio. Every segment is stored in SQLite for instant resume.",
    "engines.cacheTitle": "Local SQLite segment deduplication",
    "engines.cacheDesc": "Embedded rusqlite hashes provider, model, language pair, and text so duplicate segments skip the network.",
    "engines.rateTitle": "Gentle token-bucket rate limiting",
    "engines.rateDesc": "Rust governor smooths burst traffic so long papers finish cleanly without 429 interruptions.",
    "engines.colProvider": "Engine / Component",
    "engines.colRole": "Capability",
    "engines.colMode": "Mode",
    "engines.rowOauth": "OAuth 2.0 PKCE local loopback sign-in",
    "engines.rowApi": "Custom model selection and rate limits",
    "engines.rowLocal": "OpenAI-compatible local inference servers",
    "engines.rowCache": "Local SQLite cache and token-bucket limiter",
    "engines.rowBabel": "Layout-preserving PDF translation engine",
    "guide.title": "Up and running in five minutes.",
    "guide.intro": "No complex terminal setup. Install the desktop app, pick a cloud account or local model, drop a document, and export any bilingual layout.",
    "guide.s1Title": "Install the desktop package",
    "guide.s1Body": "On Windows, choose the 150.6 MB full Setup (.exe) with bundled BabelDOC for complex PDFs, or the 9.21 MB MSI installer for Office and Markdown workflows.",
    "guide.s1Tip": "On macOS, clone the repo and run npm run tauri build with Rustup and Xcode CLI tools.",
    "guide.s2Title": "Connect a cloud account or local Ollama",
    "guide.s2Body": "Open Settings to sign in via ChatGPT OAuth, enter an OpenAI or Gemini API key, or point to a local Ollama endpoint (http://localhost:11434/v1) for 100% offline privacy.",
    "guide.s2Tip": "Click Test Connection to verify. Credentials stay strictly inside your OS keyring.",
    "guide.s3Title": "Drop a file and resume anytime",
    "guide.s3Body": "Drag any PDF, DOCX, PPTX, or Markdown file into the workbench and start translating. Every segment is persisted in local SQLite so interrupted jobs resume instantly.",
    "guide.s3Tip": "First time opening Folio? Click the built-in demo document to explore layouts with zero setup.",
    "guide.s4Title": "Switch layouts, themes, and export",
    "guide.s4Body": "Toggle between Translated Only, Side-by-Side, Top-and-Bottom, or Alternating Pages, swap source/target order, and export locally in Rust with zero extra tokens.",
    "guide.s4TipPrefix": "Press",
    "guide.s4TipSuffix": "anytime to open the Command Palette for themes, history, and settings.",
    "download.title": "Download the desktop app or build from source.",
    "download.intro":
      "Windows installers are distributed via GitHub Releases. macOS users and contributors can run or bundle directly from source.",
    "download.nsisBtn": "Download Windows Setup",
    "download.msiBtn": "MSI Installer (9.21 MB)",
    "download.repoBtn": "GitHub Repository",
    "download.colFile": "Package / Platform",
    "download.colNotes": "Details",
    "download.colSize": "Size",
    "download.nsisNote": "Full desktop installer with bundled BabelDOC runtime",
    "download.msiNote": "Lightweight MSI installer (install BabelDOC on demand)",
    "download.macNote": "Build locally with Rustup and Xcode CLI tools",
    "download.tabDev": "Quick preview",
    "download.tabWin": "Windows build",
    "download.tabMac": "macOS build",
    "download.copy": "Copy commands",
    "download.copied": "Copied",
    "download.copiedToast": "Build commands copied to clipboard.",
    "download.pendingReleaseToast": "Set RELEASE_CONFIG.owner in main.js after creating your GitHub repository to enable direct downloads.",
    "download.caption": "Real capture of Folio Translate in the Parchment theme.",
    "faq.title": "Common questions.",
    "faq.intro": "Direct answers on open-source licensing, zero re-billing, PDF layout preservation, and local privacy.",
    "faq.q1": "Does switching layouts or re-exporting spend extra API tokens?",
    "faq.a1": "No. Once a document is translated, Folio stores the structured bilingual artifact locally. Switching between Translated Only, Side-by-Side, Top-and-Bottom, or Alternating Pages is composed locally in Rust with zero extra requests.",
    "faq.q2": "Is Folio free, and can it run completely offline?",
    "faq.a2": "Yes. Folio Translate is MIT-licensed and free to use. Connect local Ollama, LM Studio, or vLLM endpoints for fully offline translation, or sign in with ChatGPT OAuth, OpenAI API, or Google Gemini.",
    "faq.q3": "What is the difference between the .exe Setup and .msi installer on Windows?",
    "faq.a3": "The Windows Setup (.exe, 150.6 MB) bundles the BabelDOC runtime for out-of-the-box layout-preserving PDF translation. The MSI package (9.21 MB) is lightweight and lets you install BabelDOC separately via uv tool install babeldoc if needed.",
    "faq.q4": "What happens if my network drops halfway through a long document?",
    "faq.a4": "Embedded SQLite (rusqlite) caches every translated segment by SHA-256 hash. Re-running the job immediately skips completed segments, while the Rust governor rate limiter prevents 429 bursts.",
    "faq.q5": "Do my documents or API keys ever pass through a third-party relay?",
    "faq.a5": "No. Folio runs locally on your machine. Credentials stay in your OS keyring, and translation requests go directly to your chosen model provider or local inference server.",
    "footer.desc": "Open-source cross-platform bilingual document translator. Translate once, compose freely, keep every cache local.",
    "footer.navHead": "Navigation",
    "footer.stackHead": "Open-source stack",
    "footer.license": "Released under the MIT License",
  },
};

let currentLang = "zh";
let currentSample = "md";
let currentLayout = "side_by_side";
let currentOrder = "source_first";
let currentTheme = "poster";
let currentPlatform = "dev";
let toastTimer = null;

function showToast(message) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("is-visible");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("is-visible");
  }, 2800);
}

function isMacOS() {
  return /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");
}

function applyLanguage(lang) {
  currentLang = lang === "en" ? "en" : "zh";
  document.documentElement.lang = currentLang === "en" ? "en" : "zh-CN";
  document.title =
    currentLang === "en"
      ? "Folio Translate: Translate once, compose any bilingual layout"
      : "Folio Translate：一次翻译，自由排布双语文档";

  const dict = I18N[currentLang];
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key && key in dict) {
      el.textContent = dict[key];
    }
  });

  // Adapt hero primary button copy if visitor is on macOS
  const heroCta = document.getElementById("hero-cta");
  if (heroCta && isMacOS()) {
    heroCta.textContent = dict["hero.primaryMac"];
    heroCta.setAttribute("href", "#download");
  }

  document.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === currentLang));
  });

  renderTheme(currentTheme);
  try {
    localStorage.setItem("folio-site-lang", currentLang);
  } catch {}
}

function renderSample() {
  const s = SAMPLES[currentSample] || SAMPLES.md;
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  set("source-title", s.sourceTitle);
  set("source-body", s.sourceBody);
  set("source-quote", s.sourceQuote);
  set("target-title", s.targetTitle);
  set("target-body", s.targetBody);
  set("target-quote", s.targetQuote);
}

function renderComposer() {
  const grid = document.getElementById("composer-grid");
  const sourceCol = document.getElementById("col-source");
  const targetCol = document.getElementById("col-target");
  const swapToggle = document.getElementById("swap-order-toggle");
  if (!grid || !sourceCol || !targetCol) return;

  grid.dataset.layout = currentLayout;
  grid.dataset.order = currentOrder;

  if (currentLayout === "translated_only") {
    sourceCol.hidden = true;
    targetCol.hidden = false;
  } else {
    sourceCol.hidden = false;
    targetCol.hidden = false;
    if (currentOrder === "target_first") {
      grid.append(targetCol, sourceCol);
    } else {
      grid.append(sourceCol, targetCol);
    }
  }

  if (swapToggle) {
    swapToggle.disabled = currentLayout === "translated_only";
    swapToggle.checked = currentOrder === "target_first";
  }

  document.querySelectorAll("[data-layout-btn]").forEach((btn) => {
    btn.setAttribute("aria-selected", String(btn.dataset.layoutBtn === currentLayout));
  });
}

function exportCurrentLayoutHtml() {
  const s = SAMPLES[currentSample] || SAMPLES.md;
  const sourceHtml = `<section class="pane"><h2>${s.sourceTitle}</h2><p>${s.sourceBody}</p><blockquote>${s.sourceQuote}</blockquote></section>`;
  const targetHtml = `<section class="pane target"><h2>${s.targetTitle}</h2><p>${s.targetBody}</p><blockquote>${s.targetQuote}</blockquote></section>`;
  let bodyContent = "";
  if (currentLayout === "translated_only") {
    bodyContent = targetHtml;
  } else {
    bodyContent = currentOrder === "target_first" ? targetHtml + sourceHtml : sourceHtml + targetHtml;
  }
  const gridCss =
    currentLayout === "side_by_side"
      ? "display:grid;grid-template-columns:1fr 1fr;gap:32px;"
      : "display:grid;grid-template-columns:1fr;gap:24px;";
  const html = `<!doctype html>
<html lang="${currentLang === "en" ? "en" : "zh-CN"}">
<head>
<meta charset="UTF-8" />
<title>Folio Export - ${s.file} (${currentLayout})</title>
<style>
  body{font-family:Georgia,serif;max-width:960px;margin:48px auto;padding:0 24px;color:#0d1526;line-height:1.65;}
  main{${gridCss}}
  .pane{padding:20px;border-top:2px solid #0d1526;background:#f8fafc;}
  blockquote{margin:16px 0 0;padding-left:14px;border-left:3px solid #0057ff;}
</style>
</head>
<body>
  <p style="font-family:system-ui,sans-serif;font-size:13px;color:#4a5568;">Exported locally by Folio Translate · layout: ${currentLayout} · order: ${currentOrder}</p>
  <main>${bodyContent}</main>
</body>
</html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${s.file}-${currentLayout}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(I18N[currentLang]["composer.exportedToast"]);
}

function renderTheme(id, syncSite = true) {
  const meta = THEME_META[id] || THEME_META.poster;
  currentTheme = id in THEME_META ? id : "poster";
  if (syncSite) {
    document.documentElement.setAttribute("data-site-theme", currentTheme);
    try {
      localStorage.setItem("folio-site-theme", currentTheme);
    } catch {}
  }
  const img = document.getElementById("theme-preview-img");
  const title = document.getElementById("theme-preview-title");
  const desc = document.getElementById("theme-desc");
  const lbImg = document.getElementById("lightbox-img");
  const lbTitle = document.getElementById("lightbox-title");
  const dict = I18N[currentLang];

  const altText = currentLang === "en" ? meta.altEn : meta.altZh;
  if (img) {
    img.src = meta.src;
    img.alt = altText;
  }
  if (title) title.textContent = dict[meta.nameKey];
  if (desc) desc.textContent = dict[meta.descKey];
  if (lbImg) {
    lbImg.src = meta.src;
    lbImg.alt = altText;
  }
  if (lbTitle) lbTitle.textContent = dict[meta.nameKey];

  document.querySelectorAll("[data-theme-tab]").forEach((btn) => {
    const active = btn.dataset.themeTab === currentTheme;
    btn.setAttribute("aria-selected", String(active));
    btn.tabIndex = active ? 0 : -1;
  });

  document.querySelectorAll("[data-site-swatch]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.siteSwatch === currentTheme));
  });
}

function renderPlatformCli(platform) {
  currentPlatform = platform in PLATFORM_CLI ? platform : "dev";
  const pre = document.getElementById("cli-code");
  if (pre) pre.textContent = PLATFORM_CLI[currentPlatform];
  document.querySelectorAll("[data-platform-tab]").forEach((btn) => {
    btn.setAttribute("aria-selected", String(btn.dataset.platformTab === currentPlatform));
  });
}

function wireReleaseLinks() {
  document.querySelectorAll("[data-release-link]").forEach((a) => {
    const kind = a.getAttribute("data-release-link");
    const url = kind === "repo" ? getRepoUrl() : getReleaseUrl(kind);
    a.setAttribute("href", url);
    if (url.startsWith("https://")) {
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
    } else {
      a.addEventListener("click", () => {
        showToast(I18N[currentLang]["download.pendingReleaseToast"]);
      });
    }
  });
}

function initScrollSpy() {
  const sections = ["themes", "workbench", "engines", "guide", "download", "faq"]
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  if (!("IntersectionObserver" in window) || sections.length === 0) return;

  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries.find((e) => e.isIntersecting);
      if (!visible) return;
      document.querySelectorAll("[data-nav-link]").forEach((a) => {
        a.setAttribute("aria-current", String(a.dataset.navLink === visible.target.id));
      });
    },
    { rootMargin: "-30% 0px -60% 0px" }
  );
  sections.forEach((s) => io.observe(s));
}

function init() {
  wireReleaseLinks();
  initScrollSpy();

  // Scrolled header separation
  const header = document.getElementById("site-header");
  const onScroll = () => {
    if (!header) return;
    header.classList.toggle("is-scrolled", window.scrollY > 16);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Mobile navigation drawer
  const menuBtn = document.getElementById("mobile-menu-btn");
  const drawer = document.getElementById("mobile-drawer");
  const setDrawer = (open) => {
    if (!menuBtn || !drawer) return;
    drawer.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
  };
  if (menuBtn && drawer) {
    menuBtn.addEventListener("click", () => setDrawer(drawer.hidden));
    drawer.querySelectorAll("[data-drawer-link]").forEach((a) => {
      a.addEventListener("click", () => setDrawer(false));
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !drawer.hidden) setDrawer(false);
    });
  }

  // Language switcher
  document.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
  });

  // Hero sample switcher & bilingual composer
  const sampleSelect = document.getElementById("sample-select");
  if (sampleSelect) {
    sampleSelect.addEventListener("change", () => {
      currentSample = sampleSelect.value;
      renderSample();
    });
  }

  document.querySelectorAll("[data-layout-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentLayout = btn.dataset.layoutBtn;
      renderComposer();
    });
  });

  const swapToggle = document.getElementById("swap-order-toggle");
  if (swapToggle) {
    swapToggle.addEventListener("change", () => {
      currentOrder = swapToggle.checked ? "target_first" : "source_first";
      renderComposer();
    });
  }

  const exportBtn = document.getElementById("export-demo-btn");
  if (exportBtn) {
    exportBtn.addEventListener("click", exportCurrentLayoutHtml);
  }

  // Header 5-theme live swatches
  document.querySelectorAll("[data-site-swatch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      renderTheme(btn.dataset.siteSwatch, true);
      const nameKey = THEME_META[currentTheme]?.nameKey;
      if (nameKey) {
        showToast(
          currentLang === "en"
            ? `Switched website & preview to ${I18N.en[nameKey]}`
            : `全站与实机预览已切换为「${I18N.zh[nameKey]}」`
        );
      }
    });
  });

  // Theme tabs + Lightbox dialog
  const themeBtns = [...document.querySelectorAll("[data-theme-tab]")];
  themeBtns.forEach((btn, idx) => {
    btn.addEventListener("click", () => renderTheme(btn.dataset.themeTab));
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const next =
          themeBtns[(idx + (e.key === "ArrowRight" ? 1 : -1) + themeBtns.length) % themeBtns.length];
        next.focus();
        renderTheme(next.dataset.themeTab);
      }
    });
  });

  const lightbox = document.getElementById("theme-lightbox");
  const openLightbox = () => {
    if (lightbox && typeof lightbox.showModal === "function") {
      lightbox.showModal();
    }
  };
  const stageFrame = document.getElementById("theme-stage-frame");
  const zoomBtn = document.getElementById("open-lightbox-btn");
  if (stageFrame) {
    stageFrame.addEventListener("click", openLightbox);
    stageFrame.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openLightbox();
      }
    });
  }
  if (zoomBtn) zoomBtn.addEventListener("click", openLightbox);

  const stepTheme = (delta) => {
    const idx = THEME_ORDER.indexOf(currentTheme);
    const nextId = THEME_ORDER[(idx + delta + THEME_ORDER.length) % THEME_ORDER.length];
    renderTheme(nextId);
  };
  document.getElementById("lightbox-prev")?.addEventListener("click", () => stepTheme(-1));
  document.getElementById("lightbox-next")?.addEventListener("click", () => stepTheme(1));
  document.getElementById("lightbox-close")?.addEventListener("click", () => lightbox?.close());
  lightbox?.addEventListener("click", (e) => {
    if (e.target === lightbox) lightbox.close();
  });

  // Platform build tabs + CLI copy
  document.querySelectorAll("[data-platform-tab]").forEach((btn) => {
    btn.addEventListener("click", () => renderPlatformCli(btn.dataset.platformTab));
  });

  const copyBtn = document.getElementById("copy-cli-btn");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      const cmd = PLATFORM_CLI[currentPlatform] || PLATFORM_CLI.dev;
      try {
        await navigator.clipboard.writeText(cmd);
        copyBtn.textContent = I18N[currentLang]["download.copied"];
        showToast(I18N[currentLang]["download.copiedToast"]);
        setTimeout(() => {
          copyBtn.textContent = I18N[currentLang]["download.copy"];
        }, 1800);
      } catch {}
    });
  }

  // Initial state
  let saved = "zh";
  let savedTheme = "poster";
  try {
    const v = localStorage.getItem("folio-site-lang");
    if (v === "en" || v === "zh") saved = v;
    const t = localStorage.getItem("folio-site-theme");
    if (t && t in THEME_META) savedTheme = t;
  } catch {}
  renderSample();
  renderComposer();
  renderTheme(savedTheme, true);
  renderPlatformCli(isMacOS() ? "mac" : "dev");
  applyLanguage(saved);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
