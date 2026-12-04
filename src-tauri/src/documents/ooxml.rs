use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Write},
    path::Path,
};

use quick_xml::{
    events::{BytesEnd, BytesStart, BytesText, Event},
    Reader, Writer,
};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

use crate::{
    error::{AppError, Result},
    models::{
        BilingualDocumentArtifact, BilingualOrder, BilingualSegment, BlockType, DocumentFormat,
        LayoutMode,
    },
};

pub fn inspect_ooxml(path: &Path, format: DocumentFormat) -> Result<(usize, usize)> {
    match format {
        DocumentFormat::Docx => {
            let segments = extract_docx_segments(path)?;
            let pages = (segments.len() / 18).max(1);
            Ok((pages, segments.len()))
        }
        DocumentFormat::Pptx => {
            let file = File::open(path)?;
            let mut archive = ZipArchive::new(file)?;
            let slides = sorted_slide_names(&mut archive);
            let segments = extract_pptx_segments(path)?;
            Ok((slides.len().max(1), segments.len()))
        }
        _ => Err(AppError::Invalid("Expected DOCX or PPTX archive".into())),
    }
}

pub fn extract_docx_segments(path: &Path) -> Result<Vec<BilingualSegment>> {
    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)?;
    let xml = read_zip_string(&mut archive, "word/document.xml")?;
    let paragraphs = extract_xml_paragraphs(&xml, b"w:p", b"w:t")?;
    Ok(paragraphs
        .into_iter()
        .enumerate()
        .map(|(idx, text)| super::new_segment(idx / 18, idx, BlockType::Paragraph, text))
        .collect())
}

pub fn extract_pptx_segments(path: &Path) -> Result<Vec<BilingualSegment>> {
    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)?;
    let slides = sorted_slide_names(&mut archive);
    let mut segments = Vec::new();

    for (slide_idx, slide_name) in slides.iter().enumerate() {
        let xml = read_zip_string(&mut archive, slide_name)?;
        let paragraphs = extract_xml_paragraphs(&xml, b"a:p", b"a:t")?;
        for (block_idx, text) in paragraphs.into_iter().enumerate() {
            segments.push(super::new_segment(
                slide_idx,
                block_idx,
                BlockType::SlideText,
                text,
            ));
        }
    }
    Ok(segments)
}

pub fn compose_docx(
    artifact: &BilingualDocumentArtifact,
    layout_mode: LayoutMode,
    order: BilingualOrder,
    output_path: &Path,
) -> Result<()> {
    let source_file = File::open(&artifact.original_path)?;
    let mut archive = ZipArchive::new(source_file)?;
    let original_xml = read_zip_string(&mut archive, "word/document.xml")?;

    let translations: Vec<String> = artifact
        .segments
        .iter()
        .map(|seg| format_bilingual_text(&seg.source_text, &seg.target_text, layout_mode, order))
        .collect();

    let updated_xml = match layout_mode {
        LayoutMode::SideBySide => build_side_by_side_docx_xml(&original_xml, artifact, order)?,
        LayoutMode::AlternatingPages => {
            build_alternating_docx_xml(&original_xml, artifact, order)?
        }
        LayoutMode::TranslatedOnly | LayoutMode::TopBottom => {
            rewrite_xml_paragraphs(&original_xml, b"w:p", b"w:t", &translations)?
        }
    };

    rewrite_zip_with_overrides(&artifact.original_path, output_path, &[("word/document.xml", updated_xml)])
}

pub fn compose_pptx(
    artifact: &BilingualDocumentArtifact,
    layout_mode: LayoutMode,
    order: BilingualOrder,
    output_path: &Path,
) -> Result<()> {
    let source_file = File::open(&artifact.original_path)?;
    let mut archive = ZipArchive::new(source_file)?;
    let slides = sorted_slide_names(&mut archive);

    let mut by_slide: HashMap<usize, Vec<&BilingualSegment>> = HashMap::new();
    for seg in &artifact.segments {
        by_slide.entry(seg.page_index).or_default().push(seg);
    }

    let mut overrides: Vec<(String, String)> = Vec::new();
    for (slide_idx, slide_name) in slides.iter().enumerate() {
        let xml = read_zip_string(&mut archive, slide_name)?;
        let slide_segs = by_slide.get(&slide_idx).cloned().unwrap_or_default();
        let replacements: Vec<String> = slide_segs
            .iter()
            .map(|seg| {
                let effective_mode = match layout_mode {
                    LayoutMode::AlternatingPages => LayoutMode::TopBottom,
                    other => other,
                };
                format_bilingual_text(&seg.source_text, &seg.target_text, effective_mode, order)
            })
            .collect();
        let rewritten = rewrite_xml_paragraphs(&xml, b"a:p", b"a:t", &replacements)?;
        overrides.push((slide_name.clone(), rewritten));
    }

    let borrowed: Vec<(&str, String)> = overrides
        .iter()
        .map(|(k, v)| (k.as_str(), v.clone()))
        .collect();
    rewrite_zip_with_overrides(&artifact.original_path, output_path, &borrowed)
}

fn format_bilingual_text(
    source: &str,
    target: &str,
    layout_mode: LayoutMode,
    order: BilingualOrder,
) -> String {
    let target_clean = if target.trim().is_empty() {
        source
    } else {
        target
    };
    match layout_mode {
        LayoutMode::TranslatedOnly => target_clean.to_string(),
        LayoutMode::TopBottom => {
            let [first, second] = order.pair(source, target_clean);
            format!("{first}\n{second}")
        }
        LayoutMode::SideBySide => {
            let [first, second] = order.pair(source, target_clean);
            format!("{first}  |  {second}")
        }
        LayoutMode::AlternatingPages => {
            let [first, second] = order.pair(source, target_clean);
            format!("{first}\n\n{second}")
        }
    }
}

fn build_side_by_side_docx_xml(
    original_xml: &str,
    artifact: &BilingualDocumentArtifact,
    order: BilingualOrder,
) -> Result<String> {
    let mut rows = String::new();
    for seg in &artifact.segments {
        let target = if seg.target_text.trim().is_empty() {
            seg.source_text.as_str()
        } else {
            seg.target_text.as_str()
        };
        let [left, right] = order.pair(seg.source_text.as_str(), target);
        rows.push_str(&format!(
            "<w:tr><w:tc><w:tcPr><w:tcW w:w=\"4680\" w:type=\"dxa\"/></w:tcPr><w:p><w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:tcW w:w=\"4680\" w:type=\"dxa\"/></w:tcPr><w:p><w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p></w:tc></w:tr>",
            xml_escape(left),
            xml_escape(right)
        ));
    }
    let table_xml = format!(
        "<w:tbl><w:tblPr><w:tblW w:w=\"9360\" w:type=\"dxa\"/><w:tblBorders><w:top w:val=\"none\"/><w:left w:val=\"none\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"E5E7EB\"/><w:right w:val=\"none\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"F3F4F6\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"E5E7EB\"/></w:tblBorders></w:tblPr>{rows}</w:tbl>"
    );
    replace_docx_body_inner(original_xml, &table_xml)
}

fn build_alternating_docx_xml(
    original_xml: &str,
    artifact: &BilingualDocumentArtifact,
    order: BilingualOrder,
) -> Result<String> {
    let mut by_page: HashMap<usize, Vec<&BilingualSegment>> = HashMap::new();
    let mut max_page = 0usize;
    for seg in &artifact.segments {
        max_page = max_page.max(seg.page_index);
        by_page.entry(seg.page_index).or_default().push(seg);
    }

    let mut body = String::new();
    for page in 0..=max_page {
        let Some(segs) = by_page.get(&page) else {
            continue;
        };
        let src_block: String = segs
            .iter()
            .map(|s| format!("<w:p><w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", xml_escape(&s.source_text)))
            .collect();
        let tgt_block: String = segs
            .iter()
            .map(|s| {
                let t = if s.target_text.trim().is_empty() { &s.source_text } else { &s.target_text };
                format!("<w:p><w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", xml_escape(t))
            })
            .collect();
        let [first, second] = order.pair(src_block, tgt_block);
        body.push_str(&first);
        body.push_str("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>");
        body.push_str(&second);
        if page < max_page {
            body.push_str("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>");
        }
    }
    replace_docx_body_inner(original_xml, &body)
}

fn replace_docx_body_inner(original_xml: &str, new_inner: &str) -> Result<String> {
    let start_idx = original_xml
        .find("<w:body>")
        .map(|i| i + "<w:body>".len())
        .ok_or_else(|| AppError::Document("Missing <w:body> in word/document.xml".into()))?;
    let end_idx = original_xml
        .rfind("</w:body>")
        .ok_or_else(|| AppError::Document("Missing </w:body> in word/document.xml".into()))?;
    let sect_pr = original_xml[start_idx..end_idx]
        .rfind("<w:sectPr")
        .map(|offset| &original_xml[start_idx + offset..end_idx])
        .unwrap_or("");
    Ok(format!(
        "{}{}{}{}",
        &original_xml[..start_idx],
        new_inner,
        sect_pr,
        &original_xml[end_idx..]
    ))
}

fn extract_xml_paragraphs(xml: &str, para_tag: &[u8], text_tag: &[u8]) -> Result<Vec<String>> {
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut in_para = false;
    let mut in_text = false;
    let mut current = String::new();
    let mut results = Vec::new();

    loop {
        match reader.read_event_into(&mut buf)? {
            Event::Start(ref e) => {
                if e.name().as_ref() == para_tag {
                    in_para = true;
                    current.clear();
                } else if in_para && e.name().as_ref() == text_tag {
                    in_text = true;
                }
            }
            Event::Text(e) => {
                if in_para && in_text {
                    current.push_str(&e.unescape()?);
                }
            }
            Event::End(ref e) => {
                if e.name().as_ref() == text_tag {
                    in_text = false;
                } else if e.name().as_ref() == para_tag {
                    in_para = false;
                    let trimmed = current.trim();
                    if !trimmed.is_empty() {
                        results.push(trimmed.to_string());
                    }
                    current.clear();
                }
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(results)
}

fn rewrite_xml_paragraphs(
    xml: &str,
    para_tag: &[u8],
    text_tag: &[u8],
    replacements: &[String],
) -> Result<String> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new(Vec::new());
    let mut buf = Vec::new();
    let mut in_para = false;
    let mut in_text = false;
    let mut para_has_text = false;
    let mut para_replaced = false;
    let mut para_idx = 0usize;

    loop {
        match reader.read_event_into(&mut buf)? {
            Event::Start(ref e) => {
                if e.name().as_ref() == para_tag {
                    in_para = true;
                    para_has_text = false;
                    para_replaced = false;
                } else if in_para && e.name().as_ref() == text_tag {
                    in_text = true;
                    let mut elem = BytesStart::new(String::from_utf8_lossy(text_tag).into_owned());
                    for attr in e.attributes().flatten() {
                        elem.push_attribute(attr);
                    }
                    if text_tag == b"w:t" {
                        elem.push_attribute(("xml:space", "preserve"));
                    }
                    writer.write_event(Event::Start(elem))?;
                    if !para_replaced {
                        if let Some(replacement) = replacements.get(para_idx) {
                            writer.write_event(Event::Text(BytesText::new(replacement)))?;
                            para_replaced = true;
                            para_has_text = true;
                        }
                    }
                    buf.clear();
                    continue;
                }
                writer.write_event(Event::Start(e.to_owned()))?;
            }
            Event::Text(ref e) => {
                if in_para && in_text {
                    if !para_replaced {
                        let txt = e.unescape()?;
                        if !txt.trim().is_empty() {
                            para_has_text = true;
                        }
                        writer.write_event(Event::Text(e.to_owned()))?;
                    }
                } else {
                    writer.write_event(Event::Text(e.to_owned()))?;
                }
            }
            Event::End(ref e) => {
                if e.name().as_ref() == text_tag {
                    in_text = false;
                    writer.write_event(Event::End(BytesEnd::new(
                        String::from_utf8_lossy(text_tag).into_owned(),
                    )))?;
                } else {
                    if e.name().as_ref() == para_tag {
                        if para_has_text {
                            para_idx += 1;
                        }
                        in_para = false;
                    }
                    writer.write_event(Event::End(e.to_owned()))?;
                }
            }
            Event::Eof => break,
            other => writer.write_event(other.into_owned())?,
        }
        buf.clear();
    }

    String::from_utf8(writer.into_inner())
        .map_err(|e| AppError::Document(format!("Invalid UTF-8 in composed OOXML: {e}")))
}

fn sorted_slide_names(archive: &mut ZipArchive<File>) -> Vec<String> {
    let mut slides: Vec<(usize, String)> = (0..archive.len())
        .filter_map(|i| {
            let name = archive.by_index(i).ok()?.name().to_string();
            if name.starts_with("ppt/slides/slide") && name.ends_with(".xml") {
                let num = name
                    .trim_start_matches("ppt/slides/slide")
                    .trim_end_matches(".xml")
                    .parse::<usize>()
                    .unwrap_or(usize::MAX);
                Some((num, name))
            } else {
                None
            }
        })
        .collect();
    slides.sort_by_key(|(num, _)| *num);
    slides.into_iter().map(|(_, name)| name).collect()
}

fn read_zip_string(archive: &mut ZipArchive<File>, name: &str) -> Result<String> {
    let mut entry = archive.by_name(name)?;
    let mut content = String::new();
    entry.read_to_string(&mut content)?;
    Ok(content)
}

fn rewrite_zip_with_overrides(
    source_path: &str,
    output_path: &Path,
    overrides: &[(&str, String)],
) -> Result<()> {
    let override_map: HashMap<&str, &str> = overrides
        .iter()
        .map(|(k, v)| (*k, v.as_str()))
        .collect();

    super::write_output(output_path, |out_file| {
        let src_file = File::open(source_path)?;
        let mut reader = ZipArchive::new(src_file)?;
        let mut writer = ZipWriter::new(out_file);

        for i in 0..reader.len() {
            let mut entry = reader.by_index(i)?;
            let name = entry.name().to_string();
            let options = SimpleFileOptions::default().compression_method(entry.compression());

            if entry.is_dir() {
                writer.add_directory(&name, options)?;
                continue;
            }

            writer.start_file(&name, options)?;
            if let Some(replacement) = override_map.get(name.as_str()) {
                writer.write_all(replacement.as_bytes())?;
            } else {
                let mut bytes = Vec::new();
                entry.read_to_end(&mut bytes)?;
                writer.write_all(&bytes)?;
            }
        }
        writer.finish()?;
        Ok(())
    })
}

fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
