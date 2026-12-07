mod cache;
mod commands;
mod config;
mod documents;
mod engines;
mod error;
mod models;
mod oauth;
mod providers;
mod rate_limiter;

use std::{collections::HashMap, sync::{Arc, Mutex}};

use tauri::Manager;
#[cfg(target_os = "macos")]
use tauri::Emitter;
use tokio::sync::RwLock;

use crate::{
    cache::Cache,
    commands::AppState,
    config::ConfigStore,
    engines::{local_llm, nmt},
    providers::TranslationProviderClient,
    rate_limiter::GentleRateLimiter,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            let resource_dir = app.path().resource_dir().ok();
            let config = ConfigStore::open(&app_data_dir)?;
            let rate_limiter = GentleRateLimiter::new(config.config().rate_limit);
            let cache = Cache::open(app_data_dir.join("translations.sqlite3"))?;
            app.manage(AppState {
                app_data_dir,
                resource_dir,
                config: RwLock::new(config),
                cache: Arc::new(cache),
                rate_limiter: Mutex::new(Arc::new(rate_limiter)),
                provider_client: Arc::new(TranslationProviderClient::new()),
                cancel_tokens: Mutex::new(HashMap::new()),
                viewport_pages: Mutex::new(HashMap::new()),
                local_llm: local_llm::LocalLlm::default(),
                nmt: Arc::new(nmt::NmtEngine::default()),
            });

            #[cfg(target_os = "macos")]
            {
                setup_macos_native_chrome(app)?;
            }

            Ok(())
        });

    #[cfg(target_os = "macos")]
    let builder = builder.on_menu_event(|app, event| {
        let id = event.id().as_ref();
        if matches!(
            id,
            "settings"
                | "new-doc"
                | "open-doc"
                | "quick-text"
                | "toggle-sidebar"
                | "command-palette"
                | "zoom-in"
                | "zoom-out"
                | "zoom-reset"
                | "guide"
        ) {
            let _ = app.emit("macos:menu", id);
        }
    });

    builder
        .invoke_handler(tauri::generate_handler![
            commands::get_app_config,
            commands::save_app_config,
            commands::start_chatgpt_oauth,
            commands::disconnect_chatgpt_oauth,
            commands::test_provider_connection,
            commands::detect_engines,
            commands::install_babeldoc,
            commands::translate_text,
            commands::translate_image_bytes,
            commands::inspect_document,
            commands::start_document_translation,
            commands::prioritize_document_page,
            commands::cancel_document_translation,
            commands::get_document_artifact,
            commands::compose_preview,
            commands::export_composed_document,
            commands::read_local_file_bytes,
            commands::get_cache_stats,
            commands::clear_translation_cache,
            local_llm::get_local_llm_status,
            local_llm::detect_device_profile,
            local_llm::set_local_llm_dir,
            local_llm::open_local_llm_dir,
            local_llm::cancel_local_llm_download,
            local_llm::get_storage_overview,
            local_llm::delete_local_llm_item,
            local_llm::clear_doc_temp_cache,
            local_llm::deploy_local_llm,
            local_llm::deploy_custom_local_llm,
            local_llm::delete_local_llm_model,
            local_llm::stop_local_llm,
            nmt::get_nmt_status,
            nmt::download_nmt_pair,
            nmt::delete_nmt_pair,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Folio Translate")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<AppState>().local_llm.shutdown();
            }
        });
}

#[cfg(target_os = "macos")]
fn setup_macos_native_chrome(app: &mut tauri::App) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
    use tauri::window::{Effect, EffectState, EffectsBuilder};

    let app_menu = SubmenuBuilder::new(app, "Folio Translate")
        .about(None)
        .separator()
        .item(
            &MenuItemBuilder::with_id("settings", "设置…")
                .accelerator("CmdOrCtrl+,")
                .build(app)?,
        )
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let file_menu = SubmenuBuilder::new(app, "文件")
        .item(
            &MenuItemBuilder::with_id("new-doc", "新建文档翻译")
                .accelerator("CmdOrCtrl+N")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("open-doc", "打开文档…")
                .accelerator("CmdOrCtrl+O")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("quick-text", "文本快译")
                .accelerator("CmdOrCtrl+T")
                .build(app)?,
        )
        .separator()
        .close_window()
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let view_menu = SubmenuBuilder::new(app, "视图")
        .item(
            &MenuItemBuilder::with_id("toggle-sidebar", "切换侧边栏")
                .accelerator("CmdOrCtrl+B")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("command-palette", "快捷指令面板…")
                .accelerator("CmdOrCtrl+K")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("zoom-in", "放大界面")
                .accelerator("CmdOrCtrl+=")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("zoom-out", "缩小界面")
                .accelerator("CmdOrCtrl+-")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("zoom-reset", "实际大小")
                .accelerator("CmdOrCtrl+0")
                .build(app)?,
        )
        .separator()
        .fullscreen()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "窗口")
        .minimize()
        .item(&PredefinedMenuItem::maximize(app, Some("缩放"))?)
        .separator()
        .close_window()
        .build()?;

    let help_menu = SubmenuBuilder::new(app, "帮助")
        .item(
            &MenuItemBuilder::with_id("guide", "Folio Translate 使用引导")
                .accelerator("CmdOrCtrl+?")
                .build(app)?,
        )
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &app_menu,
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ])
        .build()?;
    app.set_menu(menu)?;

    if let Some(window) = app.get_webview_window("main") {
        let effects = EffectsBuilder::new()
            .effect(Effect::Sidebar)
            .state(EffectState::FollowsWindowActiveState)
            .build();
        let _ = window.set_effects(Some(effects));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use std::path::PathBuf;

    use chrono::Utc;
    use tempfile::tempdir;
    use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

    use crate::{
        cache::Cache,
        documents,
        models::{
            BilingualDocumentArtifact, BilingualOrder, DocumentFormat, LayoutMode, ProviderKind,
        },
    };

    #[test]
    fn sqlite_cache_roundtrip_and_stats() {
        let dir = tempdir().expect("tempdir");
        let cache = Cache::open(dir.path().join("test.sqlite3")).expect("open cache");
        let key = Cache::key(ProviderKind::Openai, "gpt-4o-mini", "en", "zh", "Hello world")
            .expect("cache key");
        assert_eq!(cache.get_cached(&key).expect("miss"), None);
        cache.put_cached(&key, "你好，世界").expect("put");
        assert_eq!(cache.get_cached(&key).expect("hit 1").as_deref(), Some("你好，世界"));
        assert_eq!(cache.get_cached(&key).expect("hit 2").as_deref(), Some("你好，世界"));

        let stats = cache.get_stats().expect("stats");
        assert_eq!(stats.entry_count, 1);
        assert_eq!(stats.total_hits, 2);
        assert!(stats.db_size_bytes > 0);

        cache.clear_cache().expect("clear");
        assert_eq!(cache.get_stats().expect("stats after clear").entry_count, 0);
    }

    #[test]
    fn markdown_inspect_and_compose_all_layouts() {
        let sample = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../samples/folio-sample.md");
        let meta = documents::inspect_document(&sample).expect("inspect md");
        assert_eq!(meta.format, DocumentFormat::Md);
        assert!(meta.segment_estimate >= 4);

        let mut segments = documents::extract_segments(&sample, DocumentFormat::Md).expect("extract md");
        assert!(!segments.is_empty());
        for seg in &mut segments {
            seg.target_text = format!("【译】{}", seg.source_text);
        }

        let artifact = BilingualDocumentArtifact {
            job_id: "test-md-job".into(),
            created_at: Utc::now(),
            meta,
            source_lang: "en".into(),
            target_lang: "zh".into(),
            provider: ProviderKind::Openai,
            model: "gpt-4o-mini".into(),
            engine: "segments".into(),
            original_path: sample.to_string_lossy().into_owned(),
            translated_mono_path: None,
            cache_hits: 0,
            total_segments: segments.len(),
            segments,
        };

        let out_dir = tempdir().expect("out_dir");
        let layouts = [
            LayoutMode::TranslatedOnly,
            LayoutMode::SideBySide,
            LayoutMode::TopBottom,
            LayoutMode::AlternatingPages,
        ];

        for layout in layouts {
            let src_first = documents::compose_document(
                &artifact,
                layout,
                BilingualOrder::SourceFirst,
                out_dir.path(),
            )
            .expect("compose source_first");
            let tgt_first = documents::compose_document(
                &artifact,
                layout,
                BilingualOrder::TargetFirst,
                out_dir.path(),
            )
            .expect("compose target_first");

            assert!(src_first.byte_size > 0);
            assert!(tgt_first.byte_size > 0);
            let md_src = src_first.rendered_markdown.expect("md src");
            let md_tgt = tgt_first.rendered_markdown.expect("md tgt");
            assert!(md_src.contains("【译】"));
            if layout != LayoutMode::TranslatedOnly {
                assert_ne!(md_src, md_tgt, "order swap must change bilingual output for {:?}", layout);
            }
        }
    }

    #[test]
    fn docx_inspect_extract_and_compose_all_layouts() {
        let dir = tempdir().expect("tempdir");
        let docx_path = dir.path().join("sample.docx");
        {
            let file = std::fs::File::create(&docx_path).expect("create docx");
            let mut zip = ZipWriter::new(file);
            let opts = SimpleFileOptions::default();
            zip.start_file("[Content_Types].xml", opts).unwrap();
            zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#).unwrap();
            zip.start_file("word/document.xml", opts).unwrap();
            zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Renaissance Typography</w:t></w:r></w:p><w:p><w:r><w:t>Preserving structure across languages.</w:t></w:r></w:p></w:body></w:document>"#).unwrap();
            zip.finish().unwrap();
        }

        let meta = documents::inspect_document(&docx_path).expect("inspect docx");
        assert_eq!(meta.format, DocumentFormat::Docx);
        assert_eq!(meta.segment_estimate, 2);

        let mut segments = documents::extract_segments(&docx_path, DocumentFormat::Docx).expect("extract docx");
        assert_eq!(segments.len(), 2);
        segments[0].target_text = "文艺复兴排版艺术".into();
        segments[1].target_text = "在跨语言翻译中保留原始结构。".into();

        let artifact = BilingualDocumentArtifact {
            job_id: "test-docx-job".into(),
            created_at: Utc::now(),
            meta,
            source_lang: "en".into(),
            target_lang: "zh".into(),
            provider: ProviderKind::Openai,
            model: "gpt-4o-mini".into(),
            engine: "segments".into(),
            original_path: docx_path.to_string_lossy().into_owned(),
            translated_mono_path: None,
            cache_hits: 0,
            total_segments: 2,
            segments,
        };

        for layout in [
            LayoutMode::TranslatedOnly,
            LayoutMode::SideBySide,
            LayoutMode::TopBottom,
            LayoutMode::AlternatingPages,
        ] {
            for order in [BilingualOrder::SourceFirst, BilingualOrder::TargetFirst] {
                let composed = documents::compose_document(&artifact, layout, order, dir.path())
                    .expect("compose docx");
                assert!(composed.byte_size > 0);
                let out_file = std::fs::File::open(&composed.preview_path).expect("open composed docx");
                let mut archive = ZipArchive::new(out_file).expect("valid zip");
                let mut xml = String::new();
                std::io::Read::read_to_string(&mut archive.by_name("word/document.xml").unwrap(), &mut xml).unwrap();
                assert!(xml.contains("文艺复兴排版艺术"));
                if layout != LayoutMode::TranslatedOnly {
                    assert!(xml.contains("Renaissance Typography"));
                }
            }
        }
    }
}
