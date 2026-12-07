"""Apply Folio's SDK/NDK versions, Android 15/16 Edge-to-Edge WindowInsets bridge,
and full-screen display-cutout configuration after running Tauri Android init."""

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

if "useLegacyPackaging" not in source:
    source = re.sub(
        r"(?m)^android \{$",
        "android {\n    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n        }\n    }",
        source,
        count=1,
    )

gradle.write_text(source, encoding="utf-8")

# 1. Patch AndroidManifest.xml for modern full-screen phones (20:9 / 21:9 / foldables, no TV leanback letterboxing)
manifest = project / "app" / "src" / "main" / "AndroidManifest.xml"
manifest_src = manifest.read_text(encoding="utf-8")

# Remove TV leanback intent category & feature so OEM ROMs never force compatibility aspect ratio
manifest_src = re.sub(r'(?m)^\s*<category android:name="android\.intent\.category\.LEANBACK_LAUNCHER"\s*/>\s*\n?', "", manifest_src)
manifest_src = re.sub(r'(?m)^\s*<uses-feature android:name="android\.software\.leanback"[^>]*/>\s*\n?', "", manifest_src)

# Ensure android.max_aspect meta-data, extractNativeLibs="true" (for bundled llama-server), and largeHeap="true"
app_attrs = []
if "resizeableActivity" not in manifest_src:
    app_attrs.append('        android:resizeableActivity="true"')
if "extractNativeLibs" not in manifest_src:
    app_attrs.append('        android:extractNativeLibs="true"')
if "largeHeap" not in manifest_src:
    app_attrs.append('        android:largeHeap="true"')
if app_attrs:
    manifest_src = manifest_src.replace(
        "<application",
        "<application\n" + "\n".join(app_attrs),
        1,
    )
if "android.max_aspect" not in manifest_src:
    manifest_src = re.sub(
        r"(<application[^>]*>)",
        r'\1\n        <meta-data android:name="android.max_aspect" android:value="2.8" />',
        manifest_src,
        count=1,
    )

# Ensure MainActivity uses adjustResize and resizeableActivity="true"
if "windowSoftInputMode" not in manifest_src:
    manifest_src = re.sub(
        r'(<activity\b[^>]*android:name="\.MainActivity")',
        r'\1\n            android:resizeableActivity="true"\n            android:windowSoftInputMode="adjustResize"',
        manifest_src,
        count=1,
    )

manifest.write_text(manifest_src, encoding="utf-8")

# 2. Patch MainActivity.kt with official Android 15/16 Edge-to-Edge + DisplayCutout + WindowInsetsCompat -> CSS vars bridge
activities = list((project / "app" / "src" / "main").rglob("MainActivity.kt"))
if not activities:
    raise SystemExit("Expected MainActivity.kt in generated Android project")

activity_path = activities[0]
orig_activity = activity_path.read_text(encoding="utf-8")
pkg_match = re.search(r"(?m)^package\s+([\w.]+)", orig_activity)
pkg_name = pkg_match.group(1) if pkg_match else "app.foliotranslate.desktop"

main_activity_kt = f"""package {pkg_name}

import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.system.Os
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.ceil

class MainActivity : TauriActivity() {{
  private var topDp = 0
  private var bottomDp = 0
  private var leftDp = 0
  private var rightDp = 0
  private var imeDp = 0
  private var lastRootBackAt = 0L

  override fun onCreate(savedInstanceState: Bundle?) {{
    try {{
      Os.setenv("FOLIO_ANDROID_NATIVE_LIB_DIR", applicationInfo.nativeLibraryDir, true)
      getExternalFilesDir(null)?.absolutePath?.let {{ extPath ->
        Os.setenv("FOLIO_ANDROID_EXTERNAL_FILES_DIR", extPath, true)
      }}
    }} catch (_: Throwable) {{}}
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {{
      window.attributes = window.attributes.apply {{
        layoutInDisplayCutoutMode =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {{
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
          }} else {{
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
          }}
      }}
    }}

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {{
      window.isNavigationBarContrastEnforced = false
    }}

    val rootView = window.decorView
    ViewCompat.setOnApplyWindowInsetsListener(rootView) {{ view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val density = resources.displayMetrics.density.coerceAtLeast(1f)
      topDp = ceil(bars.top / density).toInt()
      bottomDp = ceil(bars.bottom / density).toInt()
      leftDp = ceil(bars.left / density).toInt()
      rightDp = ceil(bars.right / density).toInt()
      imeDp = ceil((ime.bottom - bars.bottom).coerceAtLeast(0) / density).toInt()
      pushInsetsToWebView(view)
      insets
    }}
    ViewCompat.requestApplyInsets(rootView)

    // Official AndroidX OnBackPressedDispatcher: delegate edge-swipe back to JS LIFO stack,
    // and require double-back within 2s at root screen so users never accidentally exit.
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {{
      override fun handleOnBackPressed() {{
        val wv = findWebView(window.decorView)
        if (wv == null) {{
          moveTaskToBack(true)
          return
        }}
        wv.evaluateJavascript(
          "(function(){{try{{return window.__folioHandleBack ? !!window.__folioHandleBack() : false;}}catch(e){{return false;}}}})()"
        ) {{ raw ->
          if (raw == "true") {{
            return@evaluateJavascript
          }}
          val now = System.currentTimeMillis()
          if (now - lastRootBackAt < 2000L) {{
            moveTaskToBack(true)
          }} else {{
            lastRootBackAt = now
            Toast.makeText(this@MainActivity, "再滑一次退出 Folio", Toast.LENGTH_SHORT).show()
          }}
        }}
      }}
    }})
  }}

  override fun onResume() {{
    super.onResume()
    val root = window.decorView
    root.postDelayed({{ pushInsetsToWebView(root) }}, 180)
    root.postDelayed({{ pushInsetsToWebView(root) }}, 700)
    root.postDelayed({{ pushInsetsToWebView(root) }}, 1800)
  }}

  private fun findWebView(view: View): WebView? {{
    if (view is WebView) return view
    if (view is ViewGroup) {{
      for (i in 0 until view.childCount) {{
        val found = findWebView(view.getChildAt(i))
        if (found != null) return found
      }}
    }}
    return null
  }}

  private fun pushInsetsToWebView(root: View) {{
    val wv = findWebView(root) ?: return
    val js = "(function(){{var r=document.documentElement.style;" +
      "r.setProperty('--safe-top','${{topDp}}px');" +
      "r.setProperty('--safe-bottom','${{bottomDp}}px');" +
      "r.setProperty('--safe-left','${{leftDp}}px');" +
      "r.setProperty('--safe-right','${{rightDp}}px');" +
      "r.setProperty('--ime-bottom','${{imeDp}}px');" +
      "}})();"
    wv.post {{ wv.evaluateJavascript(js, null) }}
  }}
}}
"""

activity_path.write_text(main_activity_kt, encoding="utf-8")
print(f"Configured Android SDK 36, Edge-to-Edge WindowInsets bridge, and full-screen manifest at {project}")
