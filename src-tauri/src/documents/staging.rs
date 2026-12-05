use std::{
    fs::{self, File},
    io::{self, Read, Seek},
    path::Path,
};

use tauri::AppHandle;
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
use url::Url;

use crate::{
    error::{AppError, Result},
    models::DocumentMeta,
};

pub(crate) fn document_url(path: &str) -> Result<Option<Url>> {
    if path.starts_with("content://") || path.starts_with("file://") {
        return Url::parse(path)
            .map(Some)
            .map_err(|error| AppError::Invalid(format!("Invalid document URL: {error}")));
    }
    Ok(None)
}

// Keep the iOS security scope active until the file is closed, including on copy errors.
pub(crate) fn with_url_file<T>(
    app: &AppHandle,
    url: &Url,
    options: OpenOptions,
    use_file: impl FnOnce(File) -> Result<T>,
) -> Result<T> {
    let filesystem = app.fs();
    let path = FilePath::Url(url.clone());
    let opened = filesystem.open(path, options.clone()).or_else(|error| {
        if let Ok(local_path) = url.to_file_path() {
            fs::OpenOptions::from(options).open(local_path)
        } else {
            Err(error)
        }
    });
    let result = opened.map_err(AppError::from).and_then(use_file);
    #[cfg(target_os = "ios")]
    if url.scheme() == "file" {
        let _ = filesystem.stop_accessing_security_scoped_resource(FilePath::Url(url.clone()));
    }
    result
}

pub(crate) fn inspect(
    app: &AppHandle,
    app_data_dir: &Path,
    file_path: &str,
) -> Result<DocumentMeta> {
    let Some(url) = document_url(file_path)? else {
        return super::inspect_document(Path::new(file_path));
    };

    let name = url
        .path_segments()
        .and_then(|mut segments| segments.next_back())
        .unwrap_or_default();
    let decoded = percent_encoding::percent_decode_str(name).decode_utf8_lossy();
    // A SAF document ID can contain an encoded volume and directory path.
    let name = if url.scheme() == "content" {
        decoded.rsplit(['/', '\\', ':']).next().unwrap_or_default()
    } else {
        &decoded
    };
    let imports = app_data_dir.join("imports");
    fs::create_dir_all(&imports)?;
    // The asset protocol's default Unix scope skips hidden path components.
    let directory = tempfile::Builder::new()
        .prefix("import-")
        .tempdir_in(imports)?;
    let mut temporary = tempfile::NamedTempFile::new_in(directory.path())?;
    let mut options = OpenOptions::new();
    options.read(true);
    with_url_file(app, &url, options, |mut source| {
        io::copy(&mut source, temporary.as_file_mut())?;
        Ok(())
    })?;

    let name_path = Path::new(name);
    let (stem, extension) = if super::detect_format(name_path).is_ok() {
        (
            name_path
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or(name),
            name_path
                .extension()
                .unwrap()
                .to_string_lossy()
                .to_ascii_lowercase(),
        )
    } else {
        (name, sniff_extension(temporary.as_file_mut())?.to_owned())
    };
    let path = directory
        .path()
        .join(format!("{}.{extension}", safe_stem(stem)));
    temporary.persist(&path).map_err(|error| error.error)?;
    let meta = super::inspect_document(&path)?;
    let _ = directory.keep();
    Ok(meta)
}

pub(super) fn safe_stem(stem: &str) -> String {
    let mut name = String::new();
    for ch in stem.chars() {
        let ch = if ch.is_control() || "<>:\"/\\|?*".contains(ch) {
            '_'
        } else {
            ch
        };
        if name.len() + ch.len_utf8() > 180 {
            break;
        }
        name.push(ch);
    }
    let name = name.trim_matches(['.', ' ']);
    if name.is_empty() {
        "document".into()
    } else {
        // Windows treats device names as reserved even with a file extension.
        let first = name
            .split('.')
            .next()
            .unwrap_or_default()
            .to_ascii_uppercase();
        match first.as_str() {
            "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6"
            | "COM7" | "COM8" | "COM9" | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6"
            | "LPT7" | "LPT8" | "LPT9" | "COM¹" | "COM²" | "COM³" | "LPT¹" | "LPT²" | "LPT³" =>
            {
                format!("_{name}")
            }
            _ => name.into(),
        }
    }
}

fn sniff_extension(file: &mut (impl Read + Seek)) -> Result<&'static str> {
    file.rewind()?;
    let mut header = Vec::with_capacity(12);
    (&mut *file).take(12).read_to_end(&mut header)?;
    let unsupported = || AppError::Invalid("Unsupported format in imported document".into());
    if header.starts_with(b"%PDF-") {
        Ok("pdf")
    } else if header.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok("png")
    } else if header.starts_with(b"\xff\xd8\xff") {
        Ok("jpg")
    } else if header.starts_with(b"RIFF") && header.get(8..12) == Some(b"WEBP") {
        Ok("webp")
    } else if header.starts_with(b"BM") {
        Ok("bmp")
    } else if header.starts_with(b"PK\x03\x04") || header.starts_with(b"PK\x05\x06") {
        file.rewind()?;
        let archive = zip::ZipArchive::new(file)?;
        if archive.index_for_name("word/document.xml").is_some() {
            Ok("docx")
        } else if archive.index_for_name("ppt/presentation.xml").is_some() {
            Ok("pptx")
        } else {
            Err(unsupported())
        }
    } else {
        file.rewind()?;
        if is_utf8(file)? {
            Ok("md")
        } else {
            Err(unsupported())
        }
    }
}

fn is_utf8(mut file: impl Read) -> io::Result<bool> {
    let mut buffer = [0; 8192];
    let mut pending = 0;
    loop {
        let count = file.read(&mut buffer[pending..])?;
        if count == 0 {
            return Ok(pending == 0);
        }
        let end = pending + count;
        match std::str::from_utf8(&buffer[..end]) {
            Ok(_) => pending = 0,
            Err(error) if error.error_len().is_none() => {
                buffer.copy_within(error.valid_up_to()..end, 0);
                pending = end - error.valid_up_to();
            }
            Err(_) => return Ok(false),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::*;

    #[test]
    fn detects_pdf_images_and_markdown_by_content() {
        let samples: &[(&[u8], &str)] = &[
            (b"%PDF-1.7", "pdf"),
            (b"\x89PNG\r\n\x1a\n", "png"),
            (b"\xff\xd8\xff\xe0", "jpg"),
            (b"RIFF\x04\0\0\0WEBP", "webp"),
            (b"BM\x36\0\0\0", "bmp"),
            ("# 翻译".as_bytes(), "md"),
        ];
        for (bytes, extension) in samples {
            assert_eq!(
                sniff_extension(&mut Cursor::new(bytes)).unwrap(),
                *extension
            );
        }
        assert!(sniff_extension(&mut Cursor::new(b"\x00\xff")).is_err());
    }

    #[test]
    fn identifies_office_archives_by_their_document_parts() {
        for (part, extension) in [
            ("word/document.xml", "docx"),
            ("ppt/presentation.xml", "pptx"),
        ] {
            let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
            zip.start_file(part, zip::write::SimpleFileOptions::default())
                .unwrap();
            assert_eq!(
                sniff_extension(&mut zip.finish().unwrap()).unwrap(),
                extension
            );
        }
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("other.xml", zip::write::SimpleFileOptions::default())
            .unwrap();
        assert!(sniff_extension(&mut zip.finish().unwrap()).is_err());
    }

    #[test]
    fn validates_utf8_across_buffer_boundaries_and_through_eof() {
        let mut bytes = vec![b'a'; 8191];
        bytes.extend_from_slice("译".as_bytes());
        assert_eq!(sniff_extension(&mut Cursor::new(&bytes)).unwrap(), "md");
        bytes.pop();
        assert!(sniff_extension(&mut Cursor::new(&bytes)).is_err());
    }
}
