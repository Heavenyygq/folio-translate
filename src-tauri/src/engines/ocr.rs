use std::{
    path::{Path, PathBuf},
    time::Duration,
};

use serde::Deserialize;
use tokio::{process::Command, time::timeout};

use super::babeldoc::{configure_no_window, find_bundled_babeldoc};
use crate::{
    config::OAuthTokens,
    error::Result,
    models::{AppConfig, ProviderKind},
    providers::TranslationProviderClient,
};

const OCR_TIMEOUT: Duration = Duration::from_secs(120);

type VisionContext<'a> = (
    &'a TranslationProviderClient,
    &'a AppConfig,
    Option<&'a OAuthTokens>,
    ProviderKind,
);

#[derive(Deserialize)]
pub struct EmbeddedImage {
    pub path: PathBuf,
    pub page_index: usize,
}

pub async fn extract_pdf_embedded_images(
    pdf_path: &Path,
    out_dir: &Path,
    resource_dir: Option<&Path>,
) -> Vec<EmbeddedImage> {
    let Some((python, _)) = find_bundled_babeldoc(resource_dir) else {
        return Vec::new();
    };
    if tokio::fs::create_dir_all(out_dir).await.is_err() {
        return Vec::new();
    }
    let mut command = Command::new(python);
    configure_no_window(&mut command);
    command
        .args(["-X", "utf8", "-c", EXTRACT_IMAGES])
        .arg(pdf_path)
        .arg(out_dir)
        .kill_on_drop(true);
    match timeout(OCR_TIMEOUT, command.output()).await {
        Ok(Ok(output)) if output.status.success() => {
            serde_json::from_slice(&output.stdout).unwrap_or_default()
        }
        _ => Vec::new(),
    }
}

const EXTRACT_IMAGES: &str = r#"
import json
import sys
from pathlib import Path
import pymupdf as fitz

images = []
with fitz.open(sys.argv[1]) as pdf:
    for page in pdf:
        try:
            blocks = page.get_text("dict", flags=fitz.TEXT_PRESERVE_IMAGES)["blocks"]
        except (RuntimeError, ValueError):
            continue
        for block in blocks:
            if block["type"] != 1 or block["width"] < 120 or block["height"] < 50:
                continue
            path = Path(sys.argv[2]) / f'{len(images)}.png'
            try:
                pixmap = fitz.Pixmap(block["image"])
                if pixmap.colorspace and pixmap.colorspace.n > 3:
                    pixmap = fitz.Pixmap(fitz.csRGB, pixmap)
                pixmap.save(str(path))
            except (RuntimeError, ValueError):
                continue
            images.append({"path": str(path), "page_index": page.number})
            if len(images) == 30:
                break
        if len(images) == 30:
            break
print(json.dumps(images))
"#;

/// Each entry corresponds to the same input path. Unreadable images yield no text.
#[cfg(windows)]
pub async fn ocr_images(
    paths: &[PathBuf],
    source_lang: &str,
    resource_dir: Option<&Path>,
    _: VisionContext<'_>,
) -> Result<Vec<String>> {
    use crate::error::AppError;
    use base64::{engine::general_purpose::STANDARD, Engine};

    if paths.is_empty() {
        return Ok(Vec::new());
    }

    let mut input_paths = paths.to_vec();
    let mut conversions = None;
    // WebP decoding in WinRT depends on the system codec. The bundled Pillow
    // decoder gives the same support on Windows installations without it.
    for path in &mut input_paths {
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("webp"))
        {
            continue;
        }
        let Some((python, _)) = find_bundled_babeldoc(resource_dir) else {
            continue;
        };
        let directory = match &mut conversions {
            Some(directory) => directory,
            slot => slot.insert(tempfile::tempdir()?),
        };
        let converted = directory
            .path()
            .join(format!("{}.png", uuid::Uuid::new_v4()));
        let mut command = Command::new(python);
        configure_no_window(&mut command);
        command
            .args(["-X", "utf8", "-c", "from PIL import Image, ImageOps; import sys; ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB').save(sys.argv[2])"])
            .arg(&*path)
            .arg(&converted)
            .kill_on_drop(true);
        if matches!(timeout(OCR_TIMEOUT, command.output()).await, Ok(Ok(output)) if output.status.success())
        {
            *path = converted;
        }
    }

    // EncodedCommand carries the fixed script. Paths and language travel as data.
    let script = STANDARD.encode(
        WINDOWS_OCR
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect::<Vec<_>>(),
    );
    let powershell = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut command = Command::new(powershell);
    configure_no_window(&mut command);
    command
        .args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &script])
        .env("FOLIO_OCR_PATHS", serde_json::to_string(&input_paths)?)
        .env("FOLIO_OCR_LANGUAGE", source_lang.trim())
        .kill_on_drop(true);
    let output = timeout(OCR_TIMEOUT, command.output())
        .await
        .map_err(|_| AppError::Document("Windows 图片文字识别超时。".into()))??;
    if !output.status.success() {
        return Err(AppError::Document(
            "无法启动 Windows 图片文字识别。请确认系统已安装所需的 OCR 语言包。".into(),
        ));
    }
    let blocks: Vec<String> = serde_json::from_slice(&output.stdout)?;
    if blocks.len() != paths.len() {
        return Err(AppError::Document(
            "Windows 图片文字识别返回了不完整的结果。".into(),
        ));
    }
    Ok(blocks)
}

#[cfg(target_os = "macos")]
pub async fn ocr_images(
    paths: &[PathBuf],
    source_lang: &str,
    _: Option<&Path>,
    _: VisionContext<'_>,
) -> Result<Vec<String>> {
    use std::os::unix::fs::PermissionsExt;

    if paths.is_empty() {
        return Ok(Vec::new());
    }
    // Compile with Xcode at build time so installed apps need no Swift developer tools.
    const HELPER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/vision-ocr"));
    let directory = tempfile::tempdir()?;
    let helper = directory.path().join("vision-ocr");
    tokio::fs::write(&helper, HELPER).await?;
    tokio::fs::set_permissions(&helper, std::fs::Permissions::from_mode(0o700)).await?;
    let mut command = Command::new(helper);
    command.arg(source_lang.trim()).args(paths).kill_on_drop(true);
    let output = match timeout(OCR_TIMEOUT, command.output()).await {
        Ok(Ok(output)) if output.status.success() => output,
        _ => return Err(crate::error::AppError::Document(
            "macOS Vision 暂时无法识别图片。请重试，或提取图片文字后使用文本翻译。".into(),
        )),
    };
    match serde_json::from_slice::<Vec<String>>(&output.stdout) {
        Ok(texts) if texts.len() == paths.len() => Ok(texts),
        _ => Err(crate::error::AppError::Document("macOS Vision 未返回完整的识别结果。".into())),
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub async fn ocr_images(
    paths: &[PathBuf],
    source_lang: &str,
    _: Option<&Path>,
    vision: VisionContext<'_>,
) -> Result<Vec<String>> {
    ocr_images_with_vision(paths, source_lang, vision).await
}

#[cfg(any(test, not(any(windows, target_os = "macos"))))]
pub(crate) async fn ocr_images_with_vision(
    paths: &[PathBuf],
    source_lang: &str,
    (client, config, tokens, provider): VisionContext<'_>,
) -> Result<Vec<String>> {
    let mut texts = Vec::with_capacity(paths.len());
    for path in paths {
        let Ok(bytes) = tokio::fs::read(path).await else {
            texts.push(String::new());
            continue;
        };
        let Some((mime, data)) = encode_ocr_image(&bytes) else {
            texts.push(String::new());
            continue;
        };
        drop(bytes);
        let result = client.image_text(config, tokens, provider, (mime, &data), source_lang, None).await?;
        texts.push(result.extracted_text);
    }
    Ok(texts)
}

#[cfg(any(test, not(any(windows, target_os = "macos"))))]
fn encode_ocr_image(bytes: &[u8]) -> Option<(&'static str, String)> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use image::ImageFormat;

    let format = image::guess_format(bytes).ok()?;
    match format {
        ImageFormat::Bmp => {
            let png = crate::providers::bmp_to_png(bytes).ok()?;
            Some(("image/png", STANDARD.encode(png)))
        }
        ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP => {
            Some((format.to_mime_type(), STANDARD.encode(bytes)))
        }
        _ => None,
    }
}

#[cfg(windows)]
const WINDOWS_OCR: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-WinRT($operation, [Type]$resultType) {
    $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
    $task.Wait()
    $task.Result
}

$language = $env:FOLIO_OCR_LANGUAGE
$engine = $null
if ($language -and $language -ne 'auto') {
    if ($language -eq 'zh') { $language = 'zh-Hans' }
    try {
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage(
            [Windows.Globalization.Language]::new($language))
    } catch {}
}
if ($null -eq $engine) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}
if ($null -eq $engine) { throw 'No Windows OCR language is available.' }

$texts = [System.Collections.Generic.List[string]]::new()
foreach ($path in (ConvertFrom-Json -InputObject $env:FOLIO_OCR_PATHS)) {
    $stream = $null
    $bitmap = $null
    try {
        $file = Wait-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
        $stream = Wait-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $decoder = Wait-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()
        $limit = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
        $dimension = [Math]::Max($decoder.PixelWidth, $decoder.PixelHeight)
        if ($dimension -gt $limit) {
            $ratio = [double]$limit / $dimension
            $transform.ScaledWidth = [Math]::Max(1, [Math]::Floor($decoder.PixelWidth * $ratio))
            $transform.ScaledHeight = [Math]::Max(1, [Math]::Floor($decoder.PixelHeight * $ratio))
        }
        $bitmap = Wait-WinRT ($decoder.GetSoftwareBitmapAsync(
            [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
            [Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore,
            $transform,
            [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
            [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage
        )) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Wait-WinRT ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $texts.Add(($result.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine)
    } catch {
        [Console]::Error.WriteLine($_.Exception.Message)
        $texts.Add('')
    } finally {
        if ($null -ne $bitmap) { $bitmap.Dispose() }
        if ($null -ne $stream) { $stream.Dispose() }
    }
}
[Console]::Write((ConvertTo-Json -InputObject $texts.ToArray() -Compress))
"#;
