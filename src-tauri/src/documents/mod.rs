pub mod markdown;
pub mod ooxml;
pub mod pdf_composer;
pub(crate) mod staging;

use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::{
    error::{AppError, Result},
    models::{
        BilingualDocumentArtifact, BilingualOrder, BilingualSegment, BlockType, ComposedOutput,
        DocumentFormat, DocumentMeta, LayoutMode,
    },
};

pub fn detect_format(path: &Path) -> Result<DocumentFormat> {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("docx") => Ok(DocumentFormat::Docx),
        Some("pptx") => Ok(DocumentFormat::Pptx),
        Some("pdf") => Ok(DocumentFormat::Pdf),
        Some("md" | "markdown") => Ok(DocumentFormat::Md),
        Some("png" | "jpg" | "jpeg" | "webp" | "bmp") => Ok(DocumentFormat::Image),
        _ => Err(AppError::Invalid(format!(
            "Unsupported document format: {}",
            path.display()
        ))),
    }
}

pub fn inspect_document(path: &Path) -> Result<DocumentMeta> {
    let format = detect_format(path)?;
    let metadata = fs::metadata(path)?;
    if !metadata.is_file() {
        return Err(AppError::Invalid(format!("Expected a file: {}", path.display())));
    }
    let (page_count, segment_estimate) = match format {
        DocumentFormat::Docx | DocumentFormat::Pptx => ooxml::inspect_ooxml(path, format)?,
        DocumentFormat::Pdf => {
            let pages = pdf_composer::count_pdf_pages(path)?;
            (pages, pages)
        }
        DocumentFormat::Md => {
            let content = fs::read_to_string(path)?;
            (markdown::pages(&content).count(), markdown::extract_segments(&content).len())
        }
        DocumentFormat::Image => (1, 1),
    };
    Ok(DocumentMeta {
        file_path: path.to_string_lossy().into_owned(),
        file_name: path.file_name().unwrap_or(path.as_os_str()).to_string_lossy().into_owned(),
        format,
        size_bytes: metadata.len(),
        page_count,
        segment_estimate,
    })
}

pub fn extract_segments(path: &Path, format: DocumentFormat) -> Result<Vec<BilingualSegment>> {
    match format {
        DocumentFormat::Docx => ooxml::extract_docx_segments(path),
        DocumentFormat::Pptx => ooxml::extract_pptx_segments(path),
        DocumentFormat::Pdf => pdf_composer::extract_pdf_segments(path),
        DocumentFormat::Md => Ok(markdown::extract_segments(&fs::read_to_string(path)?)),
        DocumentFormat::Image => Err(AppError::Document("图片需要通过 OCR 提取文字。".into())),
    }
}

pub fn compose_document(
    artifact: &BilingualDocumentArtifact,
    layout_mode: LayoutMode,
    order: BilingualOrder,
    output_dir: &Path,
) -> Result<ComposedOutput> {
    fs::create_dir_all(output_dir)?;
    let format = artifact.meta.format;
    let output_path = output_dir.join(format!(
        "preview-{}-{}-{}.{}",
        hex::encode(artifact.job_id.as_bytes()),
        layout_mode.name(),
        order.name(),
        format.extension()
    ));
    let rendered_markdown = match format {
        DocumentFormat::Md | DocumentFormat::Image => {
            Some(markdown::compose(artifact, layout_mode, order, &output_path)?)
        }
        DocumentFormat::Docx => {
            ooxml::compose_docx(artifact, layout_mode, order, &output_path)?;
            None
        }
        DocumentFormat::Pptx => {
            ooxml::compose_pptx(artifact, layout_mode, order, &output_path)?;
            None
        }
        DocumentFormat::Pdf => {
            pdf_composer::compose_pdf(artifact, layout_mode, order, &output_path)?;
            None
        }
    };
    Ok(ComposedOutput {
        job_id: artifact.job_id.clone(),
        format,
        layout_mode,
        order,
        preview_path: output_path.to_string_lossy().into_owned(),
        mime_type: format.mime_type().to_owned(),
        byte_size: fs::metadata(&output_path)?.len(),
        rendered_markdown,
    })
}

pub(crate) fn default_export_path(
    app_data_dir: &Path,
    file_name: &str,
    format: DocumentFormat,
    layout_mode: LayoutMode,
    order: BilingualOrder,
) -> PathBuf {
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    app_data_dir.join("exports").join(format!(
        "{}-{}-{}.{}",
        staging::safe_stem(stem),
        layout_mode.name(),
        order.name(),
        format.extension(),
    ))
}

pub(super) fn new_segment(
    page_index: usize,
    block_index: usize,
    block_type: BlockType,
    source_text: String,
) -> BilingualSegment {
    BilingualSegment {
        id: format!("{page_index}:{block_index}"),
        page_index,
        block_type,
        source_text,
        target_text: String::new(),
        cached: false,
        bbox: None,
    }
}

// Publish only complete files, including when two previews are composed concurrently.
pub(crate) fn write_output<T>(
    path: &Path,
    write: impl FnOnce(&mut fs::File) -> Result<T>,
) -> Result<T> {
    let parent = path.parent().filter(|dir| !dir.as_os_str().is_empty());
    let mut temporary = tempfile::NamedTempFile::new_in(parent.unwrap_or(Path::new(".")))?;
    let result = write(temporary.as_file_mut())?;
    temporary.persist(path).map_err(|error| error.error)?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::ProviderKind;

    #[test]
    fn resolves_mobile_exports_using_the_source_stem_and_composed_extension() {
        let app_data = Path::new("app-data");
        let destination = default_export_path(
            app_data,
            "会议.notes.docx",
            DocumentFormat::Docx,
            LayoutMode::SideBySide,
            BilingualOrder::TargetFirst,
        );
        assert_eq!(
            destination,
            app_data.join("exports").join("会议.notes-side_by_side-target_first.docx"),
        );

        let destination = default_export_path(
            app_data,
            "photo.png",
            DocumentFormat::Image,
            LayoutMode::TranslatedOnly,
            BilingualOrder::SourceFirst,
        );
        assert_eq!(
            destination,
            app_data.join("exports").join("photo-translated_only-source_first.md"),
        );
    }

    #[test]
    fn image_inspection_and_markdown_composition() {
        let directory = tempfile::tempdir().unwrap();
        for suffix in ["png", "jpg", "JPEG", "webp", "bmp"] {
            let path = directory.path().join(format!("sample.{suffix}"));
            fs::write(&path, []).unwrap();
            let meta = inspect_document(&path).unwrap();
            assert_eq!(meta.format, DocumentFormat::Image);
            assert_eq!((meta.page_count, meta.segment_estimate), (1, 1));
        }

        let path = directory.path().join("sample.png");
        let mut segment = new_segment(0, 0, BlockType::Figure, "Hello".into());
        segment.target_text = "你好".into();
        let artifact = BilingualDocumentArtifact {
            job_id: "image-test".into(),
            created_at: chrono::Utc::now(),
            meta: inspect_document(&path).unwrap(),
            source_lang: "en".into(),
            target_lang: "zh".into(),
            provider: ProviderKind::FreeBuiltin,
            model: "test".into(),
            engine: "segments".into(),
            original_path: path.to_string_lossy().into_owned(),
            translated_mono_path: None,
            segments: vec![segment],
            cache_hits: 0,
            total_segments: 1,
        };
        let output = compose_document(
            &artifact, LayoutMode::TranslatedOnly, BilingualOrder::SourceFirst, directory.path(),
        ).unwrap();
        assert_eq!(output.format, DocumentFormat::Image);
        assert_eq!(output.mime_type, "text/markdown");
        assert_eq!(output.rendered_markdown.as_deref(), Some("你好"));
        assert_eq!(Path::new(&output.preview_path).extension().unwrap(), "md");
        assert_eq!(fs::read_to_string(output.preview_path).unwrap(), "你好");
    }
}
