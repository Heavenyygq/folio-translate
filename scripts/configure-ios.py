#!/usr/bin/env python3
"""
Configure Tauri-generated iOS / iPadOS Xcode project (src-tauri/gen/apple)
according to Apple Human Interface Guidelines & App Store Review Guidelines:
  - Camera, Photo Library, and Local Network privacy usage descriptions
  - Files app integration (UIFileSharingEnabled + LSSupportsOpeningDocumentsInPlace)
  - Document UTI registration (PDF, DOCX, PPTX, Markdown, Images)
  - App Transport Security (strict HTTPS globally + NSAllowsLocalNetworking for 127.0.0.1 / LAN LLM)
  - Export compliance (ITSAppUsesNonExemptEncryption = False)
  - Full iPad multitasking support (UIRequiresFullScreen = False + all orientations)
"""
from __future__ import annotations

import pathlib
import plistlib
import sys


REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
APPLE_ROOT = REPO_ROOT / "src-tauri" / "gen" / "apple"


DOCUMENT_TYPES = [
    {
        "CFBundleTypeName": "PDF Document",
        "CFBundleTypeRole": "Viewer",
        "LSHandlerRank": "Alternate",
        "LSItemContentTypes": ["com.adobe.pdf"],
    },
    {
        "CFBundleTypeName": "Microsoft Word Document",
        "CFBundleTypeRole": "Viewer",
        "LSHandlerRank": "Alternate",
        "LSItemContentTypes": ["org.openxmlformats.wordprocessingml.document"],
    },
    {
        "CFBundleTypeName": "Microsoft PowerPoint Presentation",
        "CFBundleTypeRole": "Viewer",
        "LSHandlerRank": "Alternate",
        "LSItemContentTypes": ["org.openxmlformats.presentationml.presentation"],
    },
    {
        "CFBundleTypeName": "Markdown Document",
        "CFBundleTypeRole": "Viewer",
        "LSHandlerRank": "Alternate",
        "LSItemContentTypes": ["net.daringfireball.markdown", "public.plain-text"],
    },
    {
        "CFBundleTypeName": "Image Document",
        "CFBundleTypeRole": "Viewer",
        "LSHandlerRank": "Alternate",
        "LSItemContentTypes": ["public.image"],
    },
]


def find_ios_info_plists() -> list[pathlib.Path]:
    if not APPLE_ROOT.is_dir():
        return []
    matches: list[pathlib.Path] = []
    for plist_path in sorted(APPLE_ROOT.rglob("Info.plist")):
        rel = plist_path.relative_to(APPLE_ROOT).as_posix().lower()
        if "build/" in rel or ".xcarchive/" in rel:
            continue
        if "ios" in rel or plist_path.parent.name.endswith("_iOS"):
            matches.append(plist_path)
    if not matches:
        for plist_path in sorted(APPLE_ROOT.rglob("Info.plist")):
            rel = plist_path.relative_to(APPLE_ROOT).as_posix().lower()
            if "build/" not in rel and ".xcarchive/" not in rel:
                matches.append(plist_path)
    return matches


def patch_info_plist(plist_path: pathlib.Path) -> None:
    with plist_path.open("rb") as fp:
        data = plistlib.load(fp)

    # Display & App Store compliance
    data["CFBundleDisplayName"] = "Folio Translate"
    data["LSApplicationCategoryType"] = "public.app-category.productivity"
    data["ITSAppUsesNonExemptEncryption"] = False

    # Mandatory Apple privacy usage descriptions
    data["NSCameraUsageDescription"] = (
        "Folio Translate 需要访问相机以拍摄路牌、菜单或纸质文档进行即时识字翻译。"
    )
    data["NSPhotoLibraryUsageDescription"] = (
        "Folio Translate 需要访问相册以导入截图或文档照片进行离线与 AI 识字翻译。"
    )
    data["NSPhotoLibraryAddUsageDescription"] = (
        "Folio Translate 需要保存权限以将导出结果存储到您的设备相册。"
    )
    data["NSLocalNetworkUsageDescription"] = (
        "Folio Translate 需要访问本地网络以连接您本机或局域网电脑上的 Ollama / LM Studio 大模型。"
    )
    data["NSMicrophoneUsageDescription"] = (
        "Folio Translate 需要访问麦克风以支持语音输入与双语对话翻译。"
    )
    data["NSSpeechRecognitionUsageDescription"] = (
        "Folio Translate 需要语音识别权限以将口述内容实时转换为译文。"
    )

    # Files app & Open-In document support
    data["UIFileSharingEnabled"] = True
    data["LSSupportsOpeningDocumentsInPlace"] = True
    data["CFBundleDocumentTypes"] = DOCUMENT_TYPES

    # Strict HTTPS globally, allow local loopback (127.0.0.1 in-process model) & LAN Ollama
    ats = data.get("NSAppTransportSecurity")
    if not isinstance(ats, dict):
        ats = {}
    ats["NSAllowsArbitraryLoads"] = False
    ats["NSAllowsLocalNetworking"] = True
    data["NSAppTransportSecurity"] = ats

    # Native Edge-to-Edge status bar & full iPadOS multitasking / Slide Over / Split View
    data["UIViewControllerBasedStatusBarAppearance"] = True
    data["UIRequiresFullScreen"] = False
    data["UISupportedInterfaceOrientations"] = [
        "UIInterfaceOrientationPortrait",
        "UIInterfaceOrientationLandscapeLeft",
        "UIInterfaceOrientationLandscapeRight",
    ]
    data["UISupportedInterfaceOrientations~ipad"] = [
        "UIInterfaceOrientationPortrait",
        "UIInterfaceOrientationPortraitUpsideDown",
        "UIInterfaceOrientationLandscapeLeft",
        "UIInterfaceOrientationLandscapeRight",
    ]

    with plist_path.open("wb") as fp:
        plistlib.dump(data, fp, sort_keys=True)
    print(f"[configure-ios] Patched {plist_path.relative_to(REPO_ROOT)}")


def main() -> int:
    plists = find_ios_info_plists()
    if not plists:
        print(
            f"[configure-ios] ERROR: No iOS Info.plist found under {APPLE_ROOT}. "
            "Run `tauri ios init` first.",
            file=sys.stderr,
        )
        return 1
    for plist_path in plists:
        patch_info_plist(plist_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
