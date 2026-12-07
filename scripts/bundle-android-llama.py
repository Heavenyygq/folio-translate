"""Download and bundle official llama.cpp Android ARM64 llama-server & runtime .so libs
into src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a/ so Android 10-16 extracts
them into nativeLibraryDir with execute permissions (SELinux W^X compliant)."""

import hashlib
import os
import shutil
import stat
import subprocess
import tarfile
import tempfile
import urllib.request
from pathlib import Path

LLAMA_TAG = "b13042"
LLAMA_URL = f"https://github.com/ggml-org/llama.cpp/releases/download/{LLAMA_TAG}/llama-{LLAMA_TAG}-bin-android-arm64.tar.gz"
LLAMA_SHA256 = "688467000272722e5fbbad2d27a07b374fb9129983232291ffe3c2889fe422cc"

REQUIRED_FILES = {
    "llama-server": "libllama_server.so",
    "libllama-server-impl.so": "libllama-server-impl.so",
    "libllama-common.so": "libllama-common.so",
    "libmtmd.so": "libmtmd.so",
    "libllama.so": "libllama.so",
    "libggml.so": "libggml.so",
    "libggml-base.so": "libggml-base.so",
}


def find_llvm_strip() -> Path | None:
    ndk_candidates = []
    for env_key in ("NDK_HOME", "ANDROID_NDK_HOME", "ANDROID_NDK_ROOT"):
        val = os.environ.get(env_key)
        if val:
            ndk_candidates.append(Path(val))
    android_home = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if android_home:
        ndk_root = Path(android_home) / "ndk"
        if ndk_root.is_dir():
            ndk_candidates.extend(sorted(ndk_root.iterdir(), reverse=True))
    for ndk in ndk_candidates:
        for exe in ("llvm-strip", "llvm-strip.exe"):
            matches = list(ndk.glob(f"toolchains/llvm/prebuilt/*/bin/{exe}"))
            if matches:
                return matches[0]
    return None


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest().lower()


def main() -> None:
    repo = Path(__file__).resolve().parents[1]
    jni_dir = repo / "src-tauri" / "gen" / "android" / "app" / "src" / "main" / "jniLibs" / "arm64-v8a"
    jni_dir.mkdir(parents=True, exist_ok=True)

    cache_override = os.environ.get("FOLIO_ANDROID_LLAMA_TGZ")
    tmp_dir = Path(tempfile.mkdtemp(prefix="folio-llama-android-"))
    try:
        if cache_override and Path(cache_override).is_file():
            tgz_path = Path(cache_override)
            print(f"Using cached llama.cpp Android archive: {tgz_path}")
        else:
            tgz_path = tmp_dir / f"llama-{LLAMA_TAG}-bin-android-arm64.tar.gz"
            print(f"Downloading {LLAMA_URL} ...")
            req = urllib.request.Request(LLAMA_URL, headers={"User-Agent": "Folio-Translate-CI"})
            with urllib.request.urlopen(req, timeout=180) as resp, tgz_path.open("wb") as out:
                shutil.copyfileobj(resp, out)

        digest = sha256_file(tgz_path)
        if digest != LLAMA_SHA256:
            raise SystemExit(f"SHA-256 mismatch for Android llama.cpp archive: got {digest}, expected {LLAMA_SHA256}")

        extracted = tmp_dir / "extracted"
        extracted.mkdir()
        with tarfile.open(tgz_path, "r:gz") as tf:
            tf.extractall(extracted)

        copied: list[Path] = []
        for path in extracted.rglob("*"):
            if not path.is_file():
                continue
            name = path.name
            if name in REQUIRED_FILES:
                dst = jni_dir / REQUIRED_FILES[name]
            elif name.startswith("libggml-cpu-android_") and name.endswith(".so"):
                dst = jni_dir / name
            else:
                continue
            shutil.copy2(path, dst)
            os.chmod(dst, stat.S_IRWXU | stat.S_IRGRP | stat.S_IXGRP | stat.S_IROTH | stat.S_IXOTH)
            copied.append(dst)

        expected_targets = set(REQUIRED_FILES.values())
        present = {p.name for p in copied}
        missing = expected_targets - present
        if missing:
            raise SystemExit(f"Missing required Android llama.cpp files: {sorted(missing)}")

        strip_bin = find_llvm_strip()
        if strip_bin:
            print(f"Stripping debug symbols with {strip_bin} ...")
            for p in copied:
                subprocess.run([str(strip_bin), "--strip-unneeded", str(p)], check=True)
        else:
            print("Warning: llvm-strip not found; keeping unstripped .so libraries")

        total_bytes = sum(p.stat().st_size for p in copied)
        print(f"Bundled {len(copied)} llama.cpp {LLAMA_TAG} ARM64 binaries into {jni_dir} ({total_bytes / (1024 * 1024):.2f} MB)")
        for p in sorted(copied):
            print(f"  - {p.name}: {p.stat().st_size / (1024 * 1024):.2f} MB")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
