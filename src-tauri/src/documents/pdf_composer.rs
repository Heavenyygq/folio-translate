use std::{collections::{BTreeMap, BTreeSet}, fmt::Write, fs::File, io, path::Path};

use lopdf::{
    content::{Content, Operation},
    dictionary, Dictionary, Document, Object, ObjectId, Stream, StringFormat,
};

use crate::{
    error::{AppError, Result},
    models::{BilingualDocumentArtifact, BilingualOrder, BilingualSegment, BlockType, LayoutMode},
};

pub fn count_pdf_pages(path: &Path) -> Result<usize> {
    Ok(Document::load(path)?.get_pages().len())
}

pub fn extract_pdf_segments(path: &Path) -> Result<Vec<BilingualSegment>> {
    let document = Document::load(path)?;
    let mut segments = Vec::new();
    for (index, &number) in document.get_pages().keys().enumerate() {
        let text = document.extract_text(&[number])?;
        let chunks = split_pdf_page_text(&text);
        for (block_index, (block_type, chunk)) in chunks.into_iter().enumerate() {
            segments.push(super::new_segment(index, block_index, block_type, chunk));
        }
    }
    Ok(segments)
}

fn split_pdf_page_text(raw: &str) -> Vec<(BlockType, String)> {
    const MAX_CHUNK_CHARS: usize = 720;
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut out = Vec::new();
    let mut current = String::new();

    let flush = |buf: &mut String, out: &mut Vec<(BlockType, String)>| {
        let trimmed = buf.trim();
        if trimmed.is_empty() {
            buf.clear();
            return;
        }
        let is_heading = trimmed.len() <= 80
            && !trimmed.contains('\n')
            && !trimmed.ends_with('.')
            && !trimmed.ends_with('。')
            && (trimmed.chars().next().is_some_and(|c| c.is_ascii_digit())
                || trimmed.chars().filter(|c| c.is_alphabetic()).count() >= 3
                    && trimmed
                        .chars()
                        .filter(|c| c.is_alphabetic())
                        .all(|c| !c.is_lowercase()));
        let block_type = if is_heading {
            BlockType::Heading
        } else {
            BlockType::Paragraph
        };
        out.push((block_type, trimmed.to_owned()));
        buf.clear();
    };

    for line in normalized.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            flush(&mut current, &mut out);
            continue;
        }
        if !current.is_empty() && current.chars().count() + trimmed.chars().count() + 1 > MAX_CHUNK_CHARS {
            flush(&mut current, &mut out);
        }
        if !current.is_empty() {
            current.push(' ');
        }
        current.push_str(trimmed);
    }
    flush(&mut current, &mut out);
    out
}

pub fn compose_pdf(
    artifact: &BilingualDocumentArtifact,
    layout_mode: LayoutMode,
    order: BilingualOrder,
    output_path: &Path,
) -> Result<()> {
    let original = Path::new(&artifact.original_path);
    let original = original.is_file().then_some(original);
    let translated = artifact.translated_mono_path.as_deref().map(Path::new)
        .filter(|path| path.is_file());
    if let Some(path) = translated {
        if layout_mode == LayoutMode::TranslatedOnly || original.is_none() {
            return copy_pdf(path, output_path);
        }
    } else if artifact.segments.is_empty() {
        return match original {
            Some(path) => copy_pdf(path, output_path),
            None => Err(AppError::Document("No PDF is available to compose".into())),
        };
    }

    let original = original.map(Document::load).transpose()?;
    if layout_mode == LayoutMode::TranslatedOnly {
        let mut translated = match translated {
            Some(path) => Document::load(path)?,
            None => build_translated_pdf_from_segments(artifact, original)?,
        };
        return save_pdf(&mut translated, output_path);
    }
    let mut translated = match translated {
        Some(path) => Document::load(path)?,
        None => build_translated_pdf_from_segments(artifact, original.clone())?,
    };
    let Some(original) = original else {
        return save_pdf(&mut translated, output_path);
    };

    let mut output = Document::with_version("1.7");
    let root = output.new_object_id();
    let original = import_pages(&mut output, original)?;
    let translated = import_pages(&mut output, translated)?;
    let [first, second] = order.pair(original, translated);
    let mut pages = Vec::new();

    for index in 0..first.len().max(second.len()) {
        let pair = [first.get(index).copied(), second.get(index).copied()];
        if let ([Some(first), Some(second)], LayoutMode::SideBySide | LayoutMode::TopBottom) =
            (pair, layout_mode)
        {
            pages.push(spread(&mut output, root, first, second, layout_mode)?);
        } else {
            for id in pair.into_iter().flatten() {
                output.get_object_mut(id)?.as_dict_mut()?.set("Parent", root);
                pages.push(id);
            }
        }
    }

    set_page_tree(&mut output, root, pages);
    output.prune_objects();
    save_pdf(&mut output, output_path)
}

fn save_pdf(document: &mut Document, output_path: &Path) -> Result<()> {
    super::write_output(output_path, |file| {
        document.save_to(file)?;
        Ok(())
    })
}

fn set_page_tree(document: &mut Document, root: ObjectId, pages: Vec<ObjectId>) {
    document.objects.insert(root, dictionary! {
        "Type" => "Pages",
        "Count" => pages.len() as i64,
        "Kids" => pages.into_iter().map(Object::Reference).collect::<Vec<_>>(),
    }.into());
    let catalog = document.add_object(dictionary! { "Type" => "Catalog", "Pages" => root });
    document.trailer.set("Root", catalog);
}

fn valid_bbox(bbox: Option<[f32; 4]>) -> Option<[f32; 4]> {
    let [nx, ny, nw, nh] = bbox?;
    if [nx, ny, nw, nh].into_iter().all(f32::is_finite)
        && nw > 0.01
        && nh > 0.004
        && nx < 0.99
        && ny < 0.99
    {
        Some([nx, ny, nw, nh])
    } else {
        None
    }
}

fn build_translated_pdf_from_segments(
    artifact: &BilingualDocumentArtifact,
    original: Option<Document>,
) -> Result<Document> {
    let original_pages: Vec<_> = original
        .as_ref()
        .map(|pdf| pdf.get_pages().into_values().collect())
        .unwrap_or_default();
    let mut segments_by_page: BTreeMap<usize, Vec<&BilingualSegment>> = BTreeMap::new();
    let mut page_count = if original.is_some() { original_pages.len() } else { artifact.meta.page_count };
    let mut has_any_bbox = false;
    for segment in &artifact.segments {
        let end = segment.page_index.checked_add(1)
            .ok_or_else(|| AppError::Document("Invalid translation page index".into()))?;
        page_count = page_count.max(end);
        if valid_bbox(segment.bbox).is_some() {
            has_any_bbox = true;
        }
        segments_by_page.entry(segment.page_index).or_default().push(segment);
    }

    let original_sizes: Vec<(f32, f32)> = match original.as_ref() {
        Some(pdf) => original_pages
            .iter()
            .map(|&page| media_size(pdf, page).unwrap_or((595.0, 842.0)))
            .collect(),
        None => Vec::new(),
    };

    let mut document = Document::with_version("1.7");
    let imported_orig_pages = match original {
        Some(orig_doc) if has_any_bbox => Some(import_pages(&mut document, orig_doc)?),
        _ => None,
    };

    let parent = document.new_object_id();
    let font_dict_id = document.new_object_id();
    let mut pages = Vec::new();
    let mut glyphs: [BTreeSet<char>; 4] = Default::default();
    let mut page_entries: Vec<(f32, f32, Stream, Option<ObjectId>)> = Vec::new();
    let han_font = match artifact.target_lang.to_ascii_lowercase().as_str() {
        lang if lang == "ja" || lang.starts_with("ja-") => 1,
        lang if lang == "ko" || lang.starts_with("ko-") => 2,
        lang if ["zh-hant", "zh-tw", "zh-hk", "zh-mo"].iter().any(|tag| lang.starts_with(tag)) => 3,
        _ => 0,
    };

    for index in 0..page_count {
        let segs = segments_by_page.remove(&index).unwrap_or_default();
        let page_has_bbox = segs.iter().any(|s| valid_bbox(s.bbox).is_some());
        if page_has_bbox {
            if let Some(orig_id) = imported_orig_pages.as_ref().and_then(|v| v.get(index).copied()) {
                if let Ok(orig_form) = page_form(&mut document, orig_id) {
                    let captured_styles = strip_translated_text_from_form(
                        &mut document,
                        &orig_form,
                        &segs,
                    );
                    let stream = compose_vector_replaced_page(
                        &orig_form,
                        &segs,
                        &captured_styles,
                        han_font,
                        &mut glyphs,
                    )?;
                    page_entries.push((orig_form.width, orig_form.height, stream, Some(orig_form.id)));
                    continue;
                }
            }
        }

        let (width, height) = original_sizes.get(index).copied().unwrap_or((595.0, 842.0));
        let text = segs
            .iter()
            .map(|s| s.target_text.as_str())
            .collect::<Vec<_>>()
            .join("\n\n");
        let header = format!("Translation  |  {} / {page_count}", index + 1);
        let stream = translation_page(&text, &header, width, height, han_font, &mut glyphs)?;
        page_entries.push((width, height, stream, None));
    }

    let mut fonts = Dictionary::new();
    for (index, chars) in glyphs.iter().enumerate().filter(|(_, chars)| !chars.is_empty()) {
        fonts.set(TRANSLATION_FONTS[index].0, translation_font(&mut document, index, chars));
    }
    document.objects.insert(font_dict_id, Object::Dictionary(fonts));

    let shared_text_resources = document.add_object(dictionary! { "Font" => font_dict_id });
    for (width, height, stream, orig_form_id) in page_entries {
        let contents = document.add_object(stream);
        let resources = if let Some(form_id) = orig_form_id {
            let mut xobjects = Dictionary::new();
            xobjects.set("PageOrig", form_id);
            document.add_object(dictionary! {
                "Font" => font_dict_id,
                "XObject" => xobjects,
            })
        } else {
            shared_text_resources
        };
        pages.push(document.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => parent,
            "MediaBox" => rectangle([0.0, 0.0, width, height]),
            "Resources" => resources,
            "Contents" => contents,
        }));
    }
    set_page_tree(&mut document, parent, pages);
    if imported_orig_pages.is_some() {
        document.prune_objects();
    }
    Ok(document)
}

#[derive(Clone, Copy)]
struct CapturedTextStyle {
    rgb: [f32; 3],
    has_rgb: bool,
    font_size: f32,
    hits: usize,
}

impl Default for CapturedTextStyle {
    fn default() -> Self {
        Self {
            rgb: [0.08, 0.08, 0.10],
            has_rgb: false,
            font_size: 0.0,
            hits: 0,
        }
    }
}

#[inline]
fn mat_mul(a: [f32; 6], b: [f32; 6]) -> [f32; 6] {
    [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

#[inline]
fn mat_apply(m: [f32; 6], x: f32, y: f32) -> (f32, f32) {
    (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
}

fn op_f32(op: &Operation, idx: usize) -> Option<f32> {
    match op.operands.get(idx)? {
        Object::Integer(v) => Some(*v as f32),
        Object::Real(v) if v.is_finite() => Some(*v),
        _ => None,
    }
}

fn extract_matrix_from_dict(document: &Document, dict: &Dictionary) -> [f32; 6] {
    if let Ok(obj) = dict.get(b"Matrix") {
        if let Ok(arr) = resolve(document, obj).and_then(|v| v.as_array().map_err(AppError::from)) {
            if arr.len() == 6 {
                let mut m = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
                let mut ok = true;
                for (i, item) in arr.iter().enumerate() {
                    if let Ok(v) = number(document, item) {
                        m[i] = v;
                    } else {
                        ok = false;
                        break;
                    }
                }
                if ok {
                    return m;
                }
            }
        }
    }
    [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]
}

fn find_matching_segment(
    vx: f32,
    vy: f32,
    bboxes: &[Option<[f32; 4]>],
) -> Option<usize> {
    // Pass 1: exact interior hit (with tiny baseline tolerance)
    for (idx, bbox) in bboxes.iter().enumerate() {
        let Some([nx, ny, nw, nh]) = *bbox else { continue };
        let pad_x = 0.010_f32;
        let pad_y = 0.008_f32;
        if vx >= nx - pad_x
            && vx <= nx + nw + pad_x
            && vy >= ny - pad_y
            && vy <= ny + nh + pad_y
        {
            return Some(idx);
        }
    }
    // Pass 2: slight tolerance for shifted descenders/superscripts inside a translated block
    for (idx, bbox) in bboxes.iter().enumerate() {
        let Some([nx, ny, nw, nh]) = *bbox else { continue };
        let pad_x = 0.018_f32;
        let pad_y = 0.014_f32;
        if vx >= nx - pad_x
            && vx <= nx + nw + pad_x
            && vy >= ny - pad_y
            && vy <= ny + nh + pad_y
        {
            return Some(idx);
        }
    }
    None
}

/// True PDF content-stream text-operator stripper (BabelDOC-style, zero white masks!).
/// Walks `q/Q/cm/BT/ET/Tm/Td/TD/T*/TL/Tf/g/rg/k/sc/scn` and selectively erases ONLY
/// text-drawing operators (`Tj`, `TJ`, `'`, `"`) whose upright visual coordinates fall
/// inside translated segment bboxes — leaving 100% of vector graphics, table shading,
/// borders, images, and protected math equations untouched!
fn strip_translated_text_from_form(
    document: &mut Document,
    orig_form: &PageForm,
    segments: &[&BilingualSegment],
) -> Vec<CapturedTextStyle> {
    let bboxes: Vec<Option<[f32; 4]>> = segments.iter().map(|s| valid_bbox(s.bbox)).collect();
    let mut styles = vec![CapturedTextStyle::default(); segments.len()];
    strip_stream_recursive(
        document,
        orig_form.id,
        orig_form.matrix,
        orig_form.width,
        orig_form.height,
        &bboxes,
        &mut styles,
        0,
    );
    styles
}

fn strip_stream_recursive(
    document: &mut Document,
    form_id: ObjectId,
    base_to_upright: [f32; 6],
    page_w: f32,
    page_h: f32,
    bboxes: &[Option<[f32; 4]>],
    styles: &mut [CapturedTextStyle],
    depth: usize,
) -> bool {
    if depth > 4 || page_w <= 0.0 || page_h <= 0.0 {
        return false;
    }
    let (raw_bytes, xobject_map) = {
        let Ok(stream) = document.get_object(form_id).and_then(|o| o.as_stream()) else {
            return false;
        };
        let bytes = stream
            .decompressed_content()
            .unwrap_or_else(|_| stream.content.clone());
        let mut xmap: BTreeMap<Vec<u8>, ObjectId> = BTreeMap::new();
        if let Ok(res_obj) = stream.dict.get(b"Resources") {
            if let Ok(res_dict) = resolve(document, res_obj).and_then(|o| o.as_dict().map_err(AppError::from)) {
                if let Ok(xobj_entry) = res_dict.get(b"XObject") {
                    if let Ok(xdict) = resolve(document, xobj_entry).and_then(|o| o.as_dict().map_err(AppError::from)) {
                        for (k, v) in xdict.iter() {
                            if let Ok(ref_id) = v.as_reference() {
                                xmap.insert(k.clone(), ref_id);
                            }
                        }
                    }
                }
            }
        }
        (bytes, xmap)
    };

    let Ok(content) = Content::decode(&raw_bytes) else {
        return false;
    };

    let mut ctm: [f32; 6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let mut ctm_stack: Vec<[f32; 6]> = Vec::new();
    let mut fill_rgb: [f32; 3] = [0.0, 0.0, 0.0];
    let mut fill_stack: Vec<[f32; 3]> = Vec::new();

    let mut in_text = false;
    let mut tm: [f32; 6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let mut tlm: [f32; 6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let mut tl: f32 = 0.0;
    let mut font_size: f32 = 10.0;

    let mut out_ops: Vec<Operation> = Vec::with_capacity(content.operations.len());
    let mut modified = false;
    let mut cloned_xobjects: BTreeMap<Vec<u8>, ObjectId> = BTreeMap::new();

    for op in content.operations {
        let name = op.operator.as_str();
        match name {
            "q" => {
                ctm_stack.push(ctm);
                fill_stack.push(fill_rgb);
                out_ops.push(op);
            }
            "Q" => {
                if let Some(prev) = ctm_stack.pop() {
                    ctm = prev;
                }
                if let Some(prev_c) = fill_stack.pop() {
                    fill_rgb = prev_c;
                }
                out_ops.push(op);
            }
            "cm" => {
                if let (Some(a), Some(b), Some(c), Some(d), Some(e), Some(f)) = (
                    op_f32(&op, 0),
                    op_f32(&op, 1),
                    op_f32(&op, 2),
                    op_f32(&op, 3),
                    op_f32(&op, 4),
                    op_f32(&op, 5),
                ) {
                    ctm = mat_mul([a, b, c, d, e, f], ctm);
                }
                out_ops.push(op);
            }
            "g" => {
                if let Some(gray) = op_f32(&op, 0) {
                    let g = gray.clamp(0.0, 1.0);
                    fill_rgb = [g, g, g];
                }
                out_ops.push(op);
            }
            "rg" => {
                if let (Some(r), Some(g), Some(b)) = (op_f32(&op, 0), op_f32(&op, 1), op_f32(&op, 2)) {
                    fill_rgb = [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0)];
                }
                out_ops.push(op);
            }
            "k" => {
                if let (Some(c), Some(m), Some(y), Some(k)) = (
                    op_f32(&op, 0),
                    op_f32(&op, 1),
                    op_f32(&op, 2),
                    op_f32(&op, 3),
                ) {
                    let r = (1.0 - c.clamp(0.0, 1.0)) * (1.0 - k.clamp(0.0, 1.0));
                    let g = (1.0 - m.clamp(0.0, 1.0)) * (1.0 - k.clamp(0.0, 1.0));
                    let b = (1.0 - y.clamp(0.0, 1.0)) * (1.0 - k.clamp(0.0, 1.0));
                    fill_rgb = [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0)];
                }
                out_ops.push(op);
            }
            "sc" | "scn" => {
                if op.operands.len() == 1 {
                    if let Some(gray) = op_f32(&op, 0) {
                        let g = gray.clamp(0.0, 1.0);
                        fill_rgb = [g, g, g];
                    }
                } else if op.operands.len() >= 3 {
                    if let (Some(r), Some(g), Some(b)) = (op_f32(&op, 0), op_f32(&op, 1), op_f32(&op, 2)) {
                        fill_rgb = [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0)];
                    }
                }
                out_ops.push(op);
            }
            "BT" => {
                in_text = true;
                tm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
                tlm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
                out_ops.push(op);
            }
            "ET" => {
                in_text = false;
                out_ops.push(op);
            }
            "Tf" => {
                if let Some(sz) = op_f32(&op, 1) {
                    font_size = sz.abs().max(1.0);
                }
                out_ops.push(op);
            }
            "TL" => {
                if let Some(v) = op_f32(&op, 0) {
                    tl = v;
                }
                out_ops.push(op);
            }
            "Tm" => {
                if let (Some(a), Some(b), Some(c), Some(d), Some(e), Some(f)) = (
                    op_f32(&op, 0),
                    op_f32(&op, 1),
                    op_f32(&op, 2),
                    op_f32(&op, 3),
                    op_f32(&op, 4),
                    op_f32(&op, 5),
                ) {
                    tm = [a, b, c, d, e, f];
                    tlm = tm;
                }
                out_ops.push(op);
            }
            "Td" => {
                if let (Some(tx), Some(ty)) = (op_f32(&op, 0), op_f32(&op, 1)) {
                    tlm = mat_mul([1.0, 0.0, 0.0, 1.0, tx, ty], tlm);
                    tm = tlm;
                }
                out_ops.push(op);
            }
            "TD" => {
                if let (Some(tx), Some(ty)) = (op_f32(&op, 0), op_f32(&op, 1)) {
                    tl = -ty;
                    tlm = mat_mul([1.0, 0.0, 0.0, 1.0, tx, ty], tlm);
                    tm = tlm;
                }
                out_ops.push(op);
            }
            "T*" => {
                tlm = mat_mul([1.0, 0.0, 0.0, 1.0, 0.0, -tl], tlm);
                tm = tlm;
                out_ops.push(op);
            }
            "Tj" | "TJ" | "'" | "\"" if in_text => {
                let advances_line = matches!(name, "'" | "\"");
                if advances_line {
                    tlm = mat_mul([1.0, 0.0, 0.0, 1.0, 0.0, -tl], tlm);
                    tm = tlm;
                }
                let trm = mat_mul(tm, mat_mul(ctm, base_to_upright));
                let rendered_size = (font_size * trm[2].hypot(trm[3]).max(trm[0].hypot(trm[1]))).max(4.0);
                // Baseline origin + slight upward offset into glyph center
                let (ux, uy) = mat_apply(trm, 0.0, font_size * 0.32);
                let vx = ux / page_w;
                let vy = 1.0 - (uy / page_h);

                if let Some(seg_idx) = find_matching_segment(vx, vy, bboxes) {
                    let st = &mut styles[seg_idx];
                    if !st.has_rgb {
                        st.rgb = fill_rgb;
                        st.has_rgb = true;
                    }
                    if st.font_size <= 0.0 {
                        st.font_size = rendered_size;
                    }
                    st.hits += 1;
                    modified = true;
                    if advances_line {
                        // Preserve exact line cursor for any subsequent non-stripped text!
                        out_ops.push(Operation::new("T*", vec![]));
                    }
                } else {
                    out_ops.push(op);
                }
            }
            "Do" => {
                if let Some(Object::Name(xname)) = op.operands.first() {
                    if let Some(&child_id) = xobject_map.get(xname) {
                        let is_form_xobj = document
                            .get_object(child_id)
                            .and_then(|o| o.as_stream())
                            .ok()
                            .and_then(|s| s.dict.get(b"Subtype").ok())
                            .and_then(|v| v.as_name().ok())
                            == Some(b"Form".as_slice());
                        if is_form_xobj {
                            let child_mat = document
                                .get_object(child_id)
                                .and_then(|o| o.as_stream())
                                .map(|s| extract_matrix_from_dict(document, &s.dict))
                                .unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
                            let cloned_id = if let Some(&existing) = cloned_xobjects.get(xname) {
                                existing
                            } else if let Ok(cloned_obj) = document.get_object(child_id).cloned() {
                                let new_id = document.add_object(cloned_obj);
                                cloned_xobjects.insert(xname.clone(), new_id);
                                new_id
                            } else {
                                child_id
                            };
                            let combined = mat_mul(child_mat, mat_mul(ctm, base_to_upright));
                            if strip_stream_recursive(
                                document,
                                cloned_id,
                                combined,
                                page_w,
                                page_h,
                                bboxes,
                                styles,
                                depth + 1,
                            ) {
                                modified = true;
                            }
                        }
                    }
                }
                out_ops.push(op);
            }
            _ => out_ops.push(op),
        }
    }

    if modified {
        if let Ok(encoded) = (Content { operations: out_ops }).encode() {
            if let Ok(Object::Stream(stream)) = document.get_object_mut(form_id) {
                stream.dict.remove(b"Filter");
                stream.dict.remove(b"DecodeParms");
                stream.set_plain_content(encoded);
            }
        }
        if !cloned_xobjects.is_empty() {
            // Update this Form XObject's own Resources/XObject dict to point to cleaned child Form XObjects
            let updated_res = {
                document
                    .get_object(form_id)
                    .and_then(|o| o.as_stream())
                    .ok()
                    .and_then(|s| s.dict.get(b"Resources").ok())
                    .and_then(|r| resolve(document, r).ok())
                    .and_then(|r| r.as_dict().ok())
                    .cloned()
            };
            if let Some(mut res_dict) = updated_res {
                let mut xdict = res_dict
                    .get(b"XObject")
                    .ok()
                    .and_then(|x| resolve(document, x).ok())
                    .and_then(|x| x.as_dict().ok())
                    .cloned()
                    .unwrap_or_default();
                for (k, new_id) in cloned_xobjects {
                    xdict.set(k, Object::Reference(new_id));
                }
                res_dict.set("XObject", xdict);
                if let Ok(Object::Stream(stream)) = document.get_object_mut(form_id) {
                    stream.dict.set("Resources", res_dict);
                }
            }
        }
    }
    modified
}

/// Composes the final native vector PDF page:
/// - Draws the cleaned original vector page (`/PageOrig Do`: charts, borders, shading, images,
///   and protected formulas 100% intact; original translated text operators cleanly erased).
/// - Typesets crisp translated vector text directly on top with ZERO white patch rectangles
///   and exact preserved original text color & font scale!
fn compose_vector_replaced_page(
    orig_form: &PageForm,
    segments: &[&BilingualSegment],
    captured_styles: &[CapturedTextStyle],
    han_font: usize,
    glyphs: &mut [BTreeSet<char>; 4],
) -> Result<Stream> {
    let width = orig_form.width;
    let height = orig_form.height;
    let mut operations = vec![
        Operation::new("q", vec![]),
        Operation::new("cm", orig_form.matrix.into_iter().map(Object::Real).collect()),
        Operation::new("Do", vec![Object::Name(b"PageOrig".to_vec())]),
        Operation::new("Q", vec![]),
    ];

    for (seg_idx, seg) in segments.iter().enumerate() {
        let Some([nx, ny, nw, nh]) = valid_bbox(seg.bbox) else {
            continue;
        };
        let raw_text = if seg.target_text.trim().is_empty() {
            seg.source_text.as_str()
        } else {
            seg.target_text.as_str()
        };
        let text: String = raw_text
            .chars()
            .filter_map(|c| match c {
                '\t' => Some(' '),
                '\n' => Some(c),
                c if c.is_control() => None,
                c => Some(c),
            })
            .collect();
        if text.trim().is_empty() {
            continue;
        }

        let style = captured_styles.get(seg_idx).copied().unwrap_or_default();
        let x = (nx.clamp(0.0, 0.98) * width).max(2.0);
        let raw_box_w = (nw.clamp(0.02, 1.0 - nx.clamp(0.0, 0.98)) * width)
            .min((width - x - 2.0).max(16.0))
            .max(16.0);
        let top_y = ((1.0 - ny.clamp(0.0, 0.98)) * height).min(height - 2.0);
        let raw_h = (nh.clamp(0.008, 1.0 - ny.clamp(0.0, 0.98)) * height).max(9.0);
        let bottom_y = (top_y - raw_h).max(2.0);
        let box_h = (top_y - bottom_y).max(9.0);

        // Determine natural font size from the original PDF stream (exact fidelity!)
        let orig_pt = if style.font_size >= 4.5 && style.font_size <= 48.0 {
            style.font_size
        } else {
            match seg.block_type {
                BlockType::Heading => 13.0_f32.min(box_h * 0.80).max(6.5),
                _ => 9.8_f32.min(box_h * 0.80).max(5.5),
            }
        };
        let is_single_line_orig = box_h <= orig_pt * 1.75;
        // Allow gentle right-side breathing room on single-line titles/captions so they stay 1 clean line
        let box_w = if is_single_line_orig {
            (raw_box_w * 1.12).min((width - x - 4.0).max(raw_box_w))
        } else {
            raw_box_w
        };

        // Fallback safety net ONLY when original text could NOT be stripped (e.g. outlined Type3 glyph).
        // For all standard PDFs (style.hits > 0): ZERO opaque mask! True PDF vector background shines through!
        if style.hits == 0 {
            let pad = 1.0_f32;
            let mask_x = (x - pad).max(0.0);
            let mask_y = (bottom_y - pad).max(0.0);
            let mask_w = (raw_box_w + pad * 2.0).min(width - mask_x);
            let mask_h = (box_h + pad * 2.0).min(height - mask_y);
            operations.extend([
                Operation::new("q", vec![]),
                Operation::new("rg", vec![1.0.into(), 1.0.into(), 1.0.into()]),
                Operation::new(
                    "re",
                    vec![mask_x.into(), mask_y.into(), mask_w.into(), mask_h.into()],
                ),
                Operation::new("f", vec![]),
                Operation::new("Q", vec![]),
            ]);
        }

        let inner_w = (box_w - 1.0).max(12.0);
        let inner_h = (box_h + 1.0).max(8.0);
        let mut size = orig_pt.min(inner_h * 0.92).max(5.0);
        let line_height_ratio = if is_single_line_orig { 1.15_f32 } else { 1.28_f32 };
        let lines = loop {
            let lines = wrap_translation(&text, (inner_w / size).max(1.0));
            let needed_h = lines.len() as f32 * size * line_height_ratio;
            if needed_h <= inner_h + 1.5 || size <= 4.6 {
                break lines;
            }
            size *= 0.92;
        };

        let clip_x = (x - 1.0).max(0.0);
        let clip_y = (bottom_y - 2.0).max(0.0);
        let clip_w = (box_w + 3.0).min(width - clip_x);
        let clip_h = (box_h + 4.0).min(height - clip_y);
        let [r, g, b] = style.rgb;

        operations.extend([
            Operation::new("q", vec![]),
            Operation::new(
                "re",
                vec![clip_x.into(), clip_y.into(), clip_w.into(), clip_h.into()],
            ),
            Operation::new("W", vec![]),
            Operation::new("n", vec![]),
            Operation::new("BT", vec![]),
            Operation::new("rg", vec![r.into(), g.into(), b.into()]),
        ]);
        for (line_idx, line) in lines.iter().enumerate() {
            let baseline_y = top_y - size * (0.88 + line_idx as f32 * line_height_ratio);
            if baseline_y < bottom_y - size * 0.35 {
                break;
            }
            draw_translation_line(
                &mut operations,
                line,
                size,
                x,
                baseline_y,
                han_font,
                glyphs,
            );
        }
        operations.extend([Operation::new("ET", vec![]), Operation::new("Q", vec![])]);
    }

    Ok(Stream::new(Dictionary::new(), Content { operations }.encode()?))
}

fn media_size(document: &Document, id: ObjectId) -> Result<(f32, f32)> {
    let mut ancestor = id;
    for _ in 0..document.objects.len() {
        let page = document.get_dictionary(ancestor)?;
        if page.has(b"MediaBox") {
            let [left, bottom, right, top] = page_box(document, page, b"MediaBox")?;
            let (width, height) = (right - left, top - bottom);
            if width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0 {
                return Ok((width, height));
            }
            break;
        }
        ancestor = page.get(b"Parent")?.as_reference()?;
    }
    Err(AppError::Document("Invalid PDF page bounds".into()))
}

// The Unicode maps belong to distinct Adobe CID collections. Keep ASCII in GB1,
// where CIDs 1 through 95 are the printable ASCII characters.
const TRANSLATION_FONTS: [(&str, &str, &str, &str, i64); 4] = [
    ("FGB", "STSong-Light", "UniGB-UCS2-H", "GB1", 4),
    ("FJP", "HeiseiMin-W3", "UniJIS-UTF16-H", "Japan1", 5),
    ("FKR", "HYSMyeongJo-Medium", "UniKS-UTF16-H", "Korea1", 2),
    ("FTC", "MSung-Light", "UniCNS-UTF16-H", "CNS1", 7),
];

fn font_for_char(c: char, han_font: usize) -> usize {
    match c as u32 {
        0x1100..=0x11FF | 0x3130..=0x318F | 0xA960..=0xA97F | 0xAC00..=0xD7FF | 0xFFA0..=0xFFDC => 2,
        0x3040..=0x30FF | 0x31F0..=0x31FF | 0xFF66..=0xFF9F | 0x1AFF0..=0x1B16F => 1,
        0x3400..=0x4DBF | 0x20000..=0x323AF => if han_font == 1 { 1 } else { 3 },
        0x4E00..=0x9FFF | 0xF900..=0xFAFF => han_font,
        _ if c.len_utf16() == 2 => 3,
        _ => 0,
    }
}

fn translation_font(document: &mut Document, index: usize, chars: &BTreeSet<char>) -> ObjectId {
    let (_, name, encoding, ordering, supplement) = TRANSLATION_FONTS[index];
    let descriptor = document.add_object(dictionary! {
        "Type" => "FontDescriptor", "FontName" => name,
        "Flags" => 6, "FontBBox" => rectangle([-250.0, -250.0, 1200.0, 1000.0]),
        "ItalicAngle" => 0, "Ascent" => 880, "Descent" => -120,
        "CapHeight" => 700, "StemV" => 80,
    });
    let mut descendant = dictionary! {
        "Type" => "Font", "Subtype" => "CIDFontType0", "BaseFont" => name,
        "CIDSystemInfo" => dictionary! {
            "Registry" => Object::string_literal("Adobe"),
            "Ordering" => Object::string_literal(ordering),
            "Supplement" => supplement,
        },
        "FontDescriptor" => descriptor, "DW" => 1000,
    };
    if index == 0 {
        descendant.set("W", vec![1.into(), 95.into(), 550.into()]);
    }
    let descendant = document.add_object(descendant);
    let mut cmap = String::from(concat!(
        "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n",
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n",
        "/CMapName /TranslationUnicode def\n/CMapType 2 def\n",
        "2 begincodespacerange\n<0000> <D7FF>\n<E000> <FFFF>\nendcodespacerange\n",
    ));
    if index != 0 {
        cmap.push_str("1 begincodespacerange\n<D800DC00> <DBFFDFFF>\nendcodespacerange\n");
    }
    let chars: Vec<_> = chars.iter().copied().collect();
    for chunk in chars.chunks(100) {
        let _ = writeln!(cmap, "{} beginbfchar", chunk.len());
        for &c in chunk {
            let mut units = [0; 2];
            let codes: String = c.encode_utf16(&mut units).iter().map(|unit| format!("{unit:04X}")).collect();
            let _ = writeln!(cmap, "<{codes}> <{codes}>");
        }
        cmap.push_str("endbfchar\n");
    }
    cmap.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
    let unicode = document.add_object(Stream::new(Dictionary::new(), cmap.into_bytes()));
    document.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type0", "BaseFont" => name, "Encoding" => encoding,
        "DescendantFonts" => vec![Object::Reference(descendant)], "ToUnicode" => unicode,
    })
}

fn glyph_em(c: char) -> f32 {
    if c.is_ascii() { 0.55 } else { 1.0 }
}

fn wrap_translation(text: &str, capacity: f32) -> Vec<&str> {
    let mut lines = Vec::new();
    for paragraph in text.lines() {
        let mut remaining = paragraph.trim();
        while !remaining.is_empty() {
            let mut width = 0.0;
            let mut end = remaining.len();
            let mut break_at = 0;
            for (index, c) in remaining.char_indices() {
                width += glyph_em(c);
                if width > capacity && index != 0 {
                    end = if break_at == 0 { index } else { break_at };
                    break;
                }
                if c.is_whitespace() || font_for_char(c, 0) != 0 || matches!(c as u32, 0x3000..=0x9FFF) {
                    break_at = index + c.len_utf8();
                }
            }
            lines.push(remaining[..end].trim_end());
            remaining = remaining[end..].trim_start();
        }
        if paragraph.trim().is_empty() {
            lines.push("");
        }
    }
    lines
}

fn translation_page(
    text: &str, header: &str, width: f32, height: f32,
    han_font: usize, glyphs: &mut [BTreeSet<char>; 4],
) -> Result<Stream> {
    let margin = 36.0_f32.min(width * 0.08).min(height * 0.08);
    let body_width = width - 2.0 * margin;
    let header_size = 9.0_f32.min(height * 0.05).min(body_width / (header.len() as f32 * 0.55));
    let body_top = height - margin - header_size * 2.5;
    let body_height = body_top - margin;
    let text: String = text.chars().filter_map(|c| match c {
        '\t' => Some(' '),
        '\n' => Some(c),
        c if c.is_control() => None,
        c => Some(c),
    }).collect();
    let mut size = 11.5_f32.min(body_width).min(body_height);
    let lines = loop {
        let lines = wrap_translation(&text, body_width / size);
        if lines.len() as f32 * size * 1.38 <= body_height {
            break lines;
        }
        size *= 0.88;
    };
    let mut operations = vec![Operation::new("BT", vec![]), Operation::new("g", vec![0.42.into()])];
    draw_translation_line(&mut operations, header, header_size, margin, height - margin - header_size, 0, glyphs);
    operations.push(Operation::new("g", vec![0.08.into()]));
    for (index, line) in lines.iter().enumerate() {
        let y = body_top - size * (1.0 + index as f32 * 1.38);
        draw_translation_line(&mut operations, line, size, margin, y, han_font, glyphs);
    }
    operations.push(Operation::new("ET", vec![]));
    Ok(Stream::new(Dictionary::new(), Content { operations }.encode()?))
}

fn draw_translation_line(
    operations: &mut Vec<Operation>, line: &str, size: f32, mut x: f32, y: f32,
    han_font: usize, glyphs: &mut [BTreeSet<char>; 4],
) {
    let mut chars = line.chars().peekable();
    while let Some(&first) = chars.peek() {
        let font = font_for_char(first, han_font);
        let mut bytes = Vec::new();
        let mut width = 0.0;
        while let Some(c) = chars.next_if(|&c| font_for_char(c, han_font) == font) {
            glyphs[font].insert(c);
            let mut units = [0; 2];
            bytes.extend(c.encode_utf16(&mut units).iter().flat_map(|unit| unit.to_be_bytes()));
            width += glyph_em(c);
        }
        operations.extend([
            Operation::new("Tf", vec![TRANSLATION_FONTS[font].0.into(), size.into()]),
            Operation::new("Tm", vec![1.into(), 0.into(), 0.into(), 1.into(), x.into(), y.into()]),
            Operation::new("Tj", vec![Object::String(bytes, StringFormat::Hexadecimal)]),
        ]);
        x += width * size;
    }
}

fn copy_pdf(source: &Path, destination: &Path) -> Result<()> {
    super::write_output(destination, |file| {
        io::copy(&mut File::open(source)?, file)?;
        Ok(())
    })
}

fn import_pages(output: &mut Document, mut input: Document) -> Result<Vec<ObjectId>> {
    if input.version > output.version {
        output.version.clone_from(&input.version);
    }
    input.renumber_objects_with(output.max_id + 1);
    let pages: Vec<_> = input.get_pages().into_values().collect();
    for &id in &pages {
        // Keep inherited attributes when the page is moved to the new page tree.
        for key in [b"Resources".as_slice(), b"MediaBox", b"CropBox", b"Rotate"] {
            let mut ancestor = id;
            for _ in 0..input.objects.len() {
                let page = input.get_dictionary(ancestor)?;
                if let Ok(value) = page.get(key) {
                    let value = value.clone();
                    input.get_object_mut(id)?.as_dict_mut()?.set(key, value);
                    break;
                }
                match page.get(b"Parent") {
                    Ok(parent) => ancestor = parent.as_reference()?,
                    Err(_) => break,
                }
            }
        }
    }
    output.max_id = output.max_id.max(input.max_id);
    output.objects.extend(input.objects);
    Ok(pages)
}

fn spread(
    document: &mut Document,
    parent: ObjectId,
    first: ObjectId,
    second: ObjectId,
    layout: LayoutMode,
) -> Result<ObjectId> {
    let first = page_form(document, first)?;
    let second = page_form(document, second)?;
    let (width, height, offsets) = if layout == LayoutMode::SideBySide {
        let height = first.height.max(second.height);
        (first.width + second.width, height, [
            (0.0, height - first.height),
            (first.width, height - second.height),
        ])
    } else {
        (first.width.max(second.width), first.height + second.height, [
            (0.0, second.height),
            (0.0, 0.0),
        ])
    };

    let mut forms = Dictionary::new();
    let mut operations = Vec::new();
    for (index, (form, (x, y))) in [first, second].into_iter().zip(offsets).enumerate() {
        let name = format!("Page{}", index + 1).into_bytes();
        forms.set(name.clone(), form.id);
        let mut matrix = form.matrix;
        matrix[4] += x;
        matrix[5] += y;
        operations.extend([
            Operation::new("q", vec![]),
            Operation::new("cm", matrix.into_iter().map(Object::Real).collect()),
            Operation::new("Do", vec![Object::Name(name)]),
            Operation::new("Q", vec![]),
        ]);
    }

    let contents = document.add_object(Stream::new(Dictionary::new(), Content { operations }.encode()?));
    Ok(document.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => parent,
        "MediaBox" => rectangle([0.0, 0.0, width, height]),
        "Resources" => dictionary! { "XObject" => forms },
        "Contents" => contents,
    }))
}

struct PageForm {
    id: ObjectId,
    width: f32,
    height: f32,
    matrix: [f32; 6],
}

fn page_form(document: &mut Document, id: ObjectId) -> Result<PageForm> {
    let page = document.get_dictionary(id)?;
    let [mut left, mut bottom, mut right, mut top] = page_box(document, page, b"MediaBox")?;
    if page.has(b"CropBox") {
        let [x0, y0, x1, y1] = page_box(document, page, b"CropBox")?;
        left = left.max(x0);
        bottom = bottom.max(y0);
        right = right.min(x1);
        top = top.min(y1);
    }
    if right <= left || top <= bottom {
        return Err(AppError::Document("Invalid PDF page bounds".into()));
    }
    let rotation = match page.get(b"Rotate") {
        Ok(value) => resolve(document, value)?.as_i64()?.rem_euclid(360),
        Err(_) => 0,
    };
    let unit = match page.get(b"UserUnit") {
        Ok(value) => number(document, value)?,
        Err(_) => 1.0,
    };
    let (width, height) = (right - left, top - bottom);
    let (width, height, matrix) = match rotation {
        90 => (height, width, [0.0, -1.0, 1.0, 0.0, -bottom, right]),
        180 => (width, height, [-1.0, 0.0, 0.0, -1.0, right, top]),
        270 => (height, width, [0.0, 1.0, -1.0, 0.0, top, -left]),
        _ => (width, height, [1.0, 0.0, 0.0, 1.0, -left, -bottom]),
    };
    let mut form = dictionary! {
        "Type" => "XObject",
        "Subtype" => "Form",
        "BBox" => rectangle([left, bottom, right, top]),
        "Resources" => page.get(b"Resources").cloned().unwrap_or_else(|_| Dictionary::new().into()),
    };
    if let Ok(group) = page.get(b"Group") {
        form.set("Group", group.clone());
    }
    let content = document.get_page_content(id)?;
    let id = document.add_object(Stream::new(form, content));
    Ok(PageForm {
        id,
        width: width * unit,
        height: height * unit,
        matrix: matrix.map(|value| value * unit),
    })
}

fn page_box(document: &Document, page: &Dictionary, key: &[u8]) -> Result<[f32; 4]> {
    let coordinates = resolve(document, page.get(key)?)?.as_array()?;
    let [left, bottom, right, top] = coordinates.as_slice() else {
        return Err(AppError::Document("Invalid PDF page box".into()));
    };
    let (x0, y0, x1, y1) = (
        number(document, left)?,
        number(document, bottom)?,
        number(document, right)?,
        number(document, top)?,
    );
    Ok([x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1)])
}

fn resolve<'a>(document: &'a Document, value: &'a Object) -> Result<&'a Object> {
    match value {
        Object::Reference(id) => Ok(document.get_object(*id)?),
        value => Ok(value),
    }
}

fn number(document: &Document, value: &Object) -> Result<f32> {
    match resolve(document, value)? {
        Object::Integer(value) => Ok(*value as f32),
        Object::Real(value) if value.is_finite() => Ok(*value),
        _ => Err(AppError::Document("Invalid PDF page coordinate or unit".into())),
    }
}

fn rectangle(coordinates: [f32; 4]) -> Object {
    Object::Array(coordinates.into_iter().map(Object::Real).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{documents, models::ProviderKind};

    #[test]
    fn composes_segment_translations_in_every_pdf_layout() {
        let dir = tempfile::tempdir().unwrap();
        let source_path = dir.path().join("source.pdf");
        let mut source = Document::with_version("1.7");
        let parent = source.new_object_id();
        let sizes = [[400.0, 600.0], [610.0, 420.0]];
        let source_contents = [b"% source page one".to_vec(), b"% source page two".to_vec()];
        let pages: Vec<_> = sizes.iter().zip(&source_contents).map(|(&[width, height], bytes)| {
            let contents = source.add_object(Stream::new(Dictionary::new(), bytes.clone()));
            source.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => parent,
                "MediaBox" => rectangle([0.0, 0.0, width, height]),
                "Contents" => contents,
            })
        }).collect();
        source.objects.insert(parent, dictionary! {
            "Type" => "Pages",
            "Count" => 2,
            "Kids" => pages.into_iter().map(Object::Reference).collect::<Vec<_>>(),
        }.into());
        let catalog = source.add_object(dictionary! { "Type" => "Catalog", "Pages" => parent });
        source.trailer.set("Root", catalog);
        source.save(&source_path).unwrap();
        let source_bytes = std::fs::read(&source_path).unwrap();

        let translations = ["你好，世界！ English", "日本語の翻訳・한국어 번역"];
        let segments = translations.iter().enumerate().map(|(index, &text)| {
            let mut segment = documents::new_segment(index, 0, BlockType::Paragraph, "Source".into());
            segment.target_text = text.into();
            segment
        }).collect();
        let mut artifact = BilingualDocumentArtifact {
            job_id: "test-pdf-segments".into(),
            created_at: chrono::Utc::now(),
            meta: documents::inspect_document(&source_path).unwrap(),
            source_lang: "en".into(),
            target_lang: "zh".into(),
            provider: ProviderKind::ChatgptOauth,
            model: "test".into(),
            engine: "segments".into(),
            original_path: source_path.to_string_lossy().into_owned(),
            translated_mono_path: None,
            segments,
            cache_hits: 0,
            total_segments: 2,
        };

        let mut translated_contents = Vec::new();
        for layout in [LayoutMode::TranslatedOnly, LayoutMode::AlternatingPages, LayoutMode::SideBySide, LayoutMode::TopBottom] {
            for order in [BilingualOrder::SourceFirst, BilingualOrder::TargetFirst] {
                let result = documents::compose_document(&artifact, layout, order, dir.path()).unwrap();
                let bytes = std::fs::read(&result.preview_path).unwrap();
                assert!(bytes != source_bytes, "returned the original PDF for {layout:?} {order:?}");
                let pdf = Document::load_mem(&bytes).unwrap();
                let pages: Vec<_> = pdf.get_pages().into_values().collect();
                assert_eq!(pages.len(), if layout == LayoutMode::AlternatingPages { 4 } else { 2 });
                for (index, [width, height]) in sizes.into_iter().enumerate() {
                    let page = pages[if layout == LayoutMode::AlternatingPages { index * 2 } else { index }];
                    let page_dict = pdf.get_dictionary(page).unwrap();
                    let bounds = page_box(&pdf, page_dict, b"MediaBox").unwrap();
                    match layout {
                        LayoutMode::TranslatedOnly => {
                            assert_eq!(bounds, [0.0, 0.0, width, height]);
                            let content = pdf.get_page_content(page).unwrap();
                            assert_ne!(content, source_contents[index]);
                            if order == BilingualOrder::SourceFirst {
                                translated_contents.push(content);
                            } else {
                                assert_eq!(content, translated_contents[index]);
                            }
                        }
                        LayoutMode::AlternatingPages => {
                            let expected = order.pair(&source_contents[index], &translated_contents[index]);
                            for (&id, content) in pages[index * 2..][..2].iter().zip(expected) {
                                assert_eq!(&pdf.get_page_content(id).unwrap(), content);
                            }
                        }
                        LayoutMode::SideBySide | LayoutMode::TopBottom => {
                            let [out_width, out_height] = if layout == LayoutMode::SideBySide {
                                [width * 2.0, height]
                            } else {
                                [width, height * 2.0]
                            };
                            assert_eq!(bounds, [0.0, 0.0, out_width, out_height]);
                            let forms = page_dict.get(b"Resources").unwrap().as_dict().unwrap()
                                .get(b"XObject").unwrap().as_dict().unwrap();
                            let expected = order.pair(&source_contents[index], &translated_contents[index]);
                            for (name, content) in [b"Page1", b"Page2"].into_iter().zip(expected) {
                                let form = resolve(&pdf, forms.get(name).unwrap()).unwrap().as_stream().unwrap();
                                assert_eq!(&form.content, content);
                            }
                        }
                    }
                }
            }
        }

        artifact.original_path = dir.path().join("unavailable.pdf").to_string_lossy().into_owned();
        let result = documents::compose_document(&artifact, LayoutMode::TranslatedOnly, BilingualOrder::SourceFirst, dir.path()).unwrap();
        let pdf = Document::load(result.preview_path).unwrap();
        for id in pdf.get_pages().into_values() {
            assert_eq!(page_box(&pdf, pdf.get_dictionary(id).unwrap(), b"MediaBox").unwrap(), [0.0, 0.0, 595.0, 842.0]);
        }
    }

    #[test]
    fn replaces_text_operators_in_stream_without_white_mask_preserving_vector_graphics_and_color() {
        let dir = tempfile::tempdir().unwrap();
        let source_path = dir.path().join("paper.pdf");
        let mut source = Document::with_version("1.7");
        let parent = source.new_object_id();
        // Original page has: (1) a blue vector chart rect, (2) red English text inside bbox, (3) math equation outside bbox
        let raw_stream = concat!(
            "0.18 0.42 0.85 rg 345 495 32 45 re f\n",
            "0.82 0.30 0.22 rg\n",
            "BT /F1 12 Tf 1 0 0 1 60 720 Tm (Original English Abstract) Tj ET\n",
            "0 0 0 rg\n",
            "BT /F1 11 Tf 1 0 0 1 60 300 Tm (E = mc^2) Tj ET\n"
        );
        let contents = source.add_object(Stream::new(Dictionary::new(), raw_stream.as_bytes().to_vec()));
        let page = source.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => parent,
            "MediaBox" => rectangle([0.0, 0.0, 595.0, 842.0]),
            "Contents" => contents,
        });
        source.objects.insert(parent, dictionary! {
            "Type" => "Pages",
            "Count" => 1,
            "Kids" => vec![Object::Reference(page)],
        }.into());
        let catalog = source.add_object(dictionary! { "Type" => "Catalog", "Pages" => parent });
        source.trailer.set("Root", catalog);
        source.save(&source_path).unwrap();

        // Point (60, 720) in 595x842 => vx = 0.1008, vy = 1 - (720 + 3.84)/842 = 0.1403
        let mut seg = documents::new_segment(0, 0, BlockType::Paragraph, "Original English Abstract".into());
        seg.target_text = "原版矢量内容流中文摘要".into();
        seg.bbox = Some([0.09, 0.12, 0.70, 0.06]);

        let artifact = BilingualDocumentArtifact {
            job_id: "test-pdf-vector-replace".into(),
            created_at: chrono::Utc::now(),
            meta: documents::inspect_document(&source_path).unwrap(),
            source_lang: "en".into(),
            target_lang: "zh".into(),
            provider: ProviderKind::FreeBuiltin,
            model: "test".into(),
            engine: "pdf_overlay".into(),
            original_path: source_path.to_string_lossy().into_owned(),
            translated_mono_path: None,
            segments: vec![seg],
            cache_hits: 0,
            total_segments: 1,
        };

        let result = documents::compose_document(&artifact, LayoutMode::TranslatedOnly, BilingualOrder::SourceFirst, dir.path()).unwrap();
        let pdf = Document::load(&result.preview_path).unwrap();
        let pages: Vec<_> = pdf.get_pages().into_values().collect();
        assert_eq!(pages.len(), 1);
        let page_dict = pdf.get_dictionary(pages[0]).unwrap();
        let res = resolve(&pdf, page_dict.get(b"Resources").unwrap()).unwrap().as_dict().unwrap();
        let xobjs = resolve(&pdf, res.get(b"XObject").unwrap()).unwrap().as_dict().unwrap();
        let orig_form = resolve(&pdf, xobjs.get(b"PageOrig").unwrap()).unwrap().as_stream().unwrap();
        let cleaned_orig = String::from_utf8_lossy(&orig_form.content);
        // 1. Original translated English operator MUST be erased (zero ghosting!)
        assert!(!cleaned_orig.contains("Original English Abstract"));
        // 2. Vector bar chart AND untouched math equation MUST stay 100% intact!
        assert!(cleaned_orig.contains("345 495 32 45 re"));
        assert!(cleaned_orig.contains("E = mc^2"));

        let page_stream = pdf.get_page_content(pages[0]).unwrap();
        let stream_text = String::from_utf8_lossy(&page_stream);
        // 3. ZERO white mask rectangle `f` in outer translated stream!
        assert!(!stream_text.contains("\nf\n") && !stream_text.contains(" re\nf"));
        // 4. Inherited exact original red text color `0.82 0.3 0.22 rg`!
        assert!(stream_text.contains("0.82 0.3 0.22 rg"));
    }
}
