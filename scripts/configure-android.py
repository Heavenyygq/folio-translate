"""Apply Folio's SDK and NDK versions after running Tauri Android init."""

import re
from pathlib import Path


project = Path(__file__).resolve().parents[1] / "src-tauri" / "gen" / "android"
gradle = project / "app" / "build.gradle.kts"
source = gradle.read_text(encoding="utf-8")

for key in ("compileSdk", "targetSdk"):
    source, count = re.subn(rf"(?m)^([ \t]*{key}[ \t]*=[ \t]*)\d+[ \t]*$", r"\g<1>36", source)
    if count != 1:
        raise SystemExit(f"Expected one {key} setting in {gradle}")

ndk = '    ndkVersion = "27.3.13750724"'
if re.search(r"(?m)^\s*ndkVersion\s*=", source):
    source = re.sub(r"(?m)^[ \t]*ndkVersion\s*=.*$", ndk, source)
else:
    source, count = re.subn(r"(?m)^android \{$", f"android {{\n{ndk}", source)
    if count != 1:
        raise SystemExit(f"Expected one android block in {gradle}")

if not any("enableEdgeToEdge()" in activity.read_text(encoding="utf-8")
           for activity in (project / "app" / "src" / "main").rglob("MainActivity.kt")):
    raise SystemExit("Expected edge-to-edge setup in Tauri's generated MainActivity.kt")

gradle.write_text(source, encoding="utf-8")
