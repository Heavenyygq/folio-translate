use std::{collections::BTreeMap, io::Write, ops::Range, path::Path};

use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};

use crate::{
    error::Result,
    models::{BilingualDocumentArtifact, BilingualOrder, BilingualSegment, BlockType, LayoutMode},
};

const PAGE_BREAK: &str = "\n\n---\n\n";

fn events(content: &str) -> impl Iterator<Item = (Event<'_>, Range<usize>, bool)> {
    Parser::new_ext(content, Options::ENABLE_TABLES)
        .into_offset_iter()
        .scan(0, |depth, (event, range)| {
            let top_level = *depth == 0;
            match &event {
                Event::Start(_) => *depth += 1,
                Event::End(_) => *depth -= 1,
                _ => {}
            }
            Some((event, range, top_level))
        })
}

pub fn pages(content: &str) -> impl Iterator<Item = &str> {
    events(content)
        .filter_map(|(event, range, top_level)| {
            (top_level && matches!(event, Event::Rule)).then_some(range)
        })
        .chain(std::iter::once(content.len()..content.len()))
        .scan(0, move |start, range| {
            let page = &content[*start..range.start];
            *start = range.end;
            Some(page)
        })
}

pub fn extract_segments(content: &str) -> Vec<BilingualSegment> {
    let mut segments = Vec::new();
    let mut blocks = Vec::new();
    let mut text = String::new();
    let (mut page_index, mut page_start) = (0, 0);
    for (event, _, top_level) in events(content) {
        let block_type = blocks.last().copied().unwrap_or(BlockType::Paragraph);
        match event {
            Event::Start(tag) => {
                let next = match tag {
                    Tag::Heading { .. } => BlockType::Heading,
                    Tag::Paragraph => block_type,
                    Tag::Item => BlockType::ListItem,
                    Tag::BlockQuote(_) => BlockType::Quote,
                    Tag::TableCell => BlockType::TableCell,
                    Tag::CodeBlock(_) => BlockType::Code,
                    _ => continue,
                };
                blocks.push(next);
            }
            Event::End(TagEnd::Heading(_) | TagEnd::Paragraph | TagEnd::Item
                | TagEnd::BlockQuote(_) | TagEnd::TableCell | TagEnd::CodeBlock) => {
                blocks.pop();
            }
            Event::Rule if top_level => {
                page_index += 1;
                page_start = segments.len();
                continue;
            }
            Event::Text(value) | Event::Code(value) if block_type != BlockType::Code => {
                text.push_str(&value);
                continue;
            }
            Event::SoftBreak | Event::HardBreak => {
                text.push(' ');
                continue;
            }
            _ => continue,
        }

        let block = text.trim();
        if !block.is_empty() {
            segments.push(super::new_segment(
                page_index, segments.len() - page_start, block_type, block.to_owned(),
            ));
        }
        text.clear();
    }
    segments
}

pub fn compose(
    artifact: &BilingualDocumentArtifact,
    layout_mode: LayoutMode,
    order: BilingualOrder,
    output_path: &Path,
) -> Result<String> {
    let mut segments_by_page = BTreeMap::<_, Vec<_>>::new();
    for segment in &artifact.segments {
        segments_by_page.entry(segment.page_index).or_default().push(segment);
    }
    let page_count = segments_by_page.last_key_value().map_or(0, |(&index, _)| index + 1)
        .max(artifact.meta.page_count);
    let mut rendered_pages = Vec::new();
    for index in 0..page_count {
        let page = segments_by_page.get(&index).map_or(&[][..], Vec::as_slice);
        match layout_mode {
            LayoutMode::TranslatedOnly => rendered_pages.push(
                page.iter().map(|segment| render_block(segment.block_type, &segment.target_text))
                    .collect::<Vec<_>>().join("\n\n"),
            ),
            LayoutMode::TopBottom => rendered_pages.push(
                page.iter().flat_map(|segment| {
                    order.pair(
                        render_block(segment.block_type, &segment.source_text),
                        render_block(segment.block_type, &segment.target_text),
                    )
                }).collect::<Vec<_>>().join("\n\n"),
            ),
            LayoutMode::AlternatingPages => {
                let source = page.iter().map(|segment| render_block(segment.block_type, &segment.source_text))
                    .collect::<Vec<_>>().join("\n\n");
                let target = page.iter().map(|segment| render_block(segment.block_type, &segment.target_text))
                    .collect::<Vec<_>>().join("\n\n");
                rendered_pages.extend(order.pair(source, target));
            }
            LayoutMode::SideBySide => {
                if page.is_empty() {
                    rendered_pages.push(String::new());
                    continue;
                }
                let [left, right] = order.pair("Source", "Translation");
                let mut table = format!("| {left} | {right} |\n| --- | --- |");
                for segment in page {
                    let [left, right] = order.pair(
                        table_cell(&segment.source_text), table_cell(&segment.target_text),
                    );
                    table.push_str(&format!("\n| {left} | {right} |"));
                }
                rendered_pages.push(table);
            }
        }
    }

    let rendered = rendered_pages.join(PAGE_BREAK);
    super::write_output(output_path, |file| {
        file.write_all(rendered.as_bytes())?;
        Ok(())
    })?;
    Ok(rendered)
}

fn render_block(kind: BlockType, text: &str) -> String {
    if text.is_empty() {
        return String::new();
    }
    match kind {
        BlockType::Heading => format!("## {text}"),
        BlockType::ListItem => format!("- {}", text.replace('\n', "\n  ")),
        BlockType::Quote => format!("> {}", text.replace('\n', "\n> ")),
        _ => text.to_owned(),
    }
}

fn table_cell(text: &str) -> String {
    text.replace('\\', "\\\\").replace('|', "\\|")
        .replace("\r\n", " ").replace(['\r', '\n'], " ")
}
