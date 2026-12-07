use std::{
    collections::HashSet,
    fs,
    io,
    path::{Path, PathBuf},
};

use serde::Serialize;

use super::local_llm::{LocalLlmPresetId, PRESETS};

const DISK_SAFETY_NUM: u64 = 135;
const DISK_SAFETY_DEN: u64 = 100;
const GB: u64 = 1024 * 1024 * 1024;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageLocationOption {
    pub id: String,
    pub label: String,
    pub path: String,
    pub free_bytes: u64,
    pub total_bytes: u64,
    pub active: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRecommendationCandidate {
    pub id: LocalLlmPresetId,
    pub label: String,
    pub size_bytes: u64,
    pub cached: bool,
    pub recommended: bool,
    pub fits_ram: bool,
    pub fits_disk: bool,
    pub note: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceProfile {
    pub platform: &'static str,
    pub arch: &'static str,
    pub cpu_cores: usize,
    pub total_ram_bytes: u64,
    pub available_ram_bytes: u64,
    pub native_engine: bool,
    pub arm_dotprod: bool,
    pub arm_i8mm: bool,
    pub target_dir: String,
    pub disk_free_bytes: u64,
    pub disk_total_bytes: u64,
    pub best_preset: LocalLlmPresetId,
    pub recommendation_reason: String,
    pub disk_sufficient: bool,
    pub candidates: Vec<ModelRecommendationCandidate>,
    pub storage_locations: Vec<StorageLocationOption>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageItem {
    pub id: String,
    pub kind: String, // "preset" | "part" | "custom" | "engine" | "doc_cache" | "sqlite_db"
    pub name: String,
    pub size_bytes: u64,
    pub path: String,
    pub running: bool,
    pub deletable: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageOverview {
    pub model_dir_path: String,
    pub model_dir_free_bytes: u64,
    pub model_dir_total_bytes: u64,
    pub app_data_path: String,
    pub app_data_free_bytes: u64,
    pub app_data_total_bytes: u64,
    pub models_bytes: u64,
    pub parts_bytes: u64,
    pub engines_bytes: u64,
    pub doc_cache_bytes: u64,
    pub sqlite_db_bytes: u64,
    pub total_folio_bytes: u64,
    pub items: Vec<StorageItem>,
}

pub fn current_platform() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else {
        "linux"
    }
}

pub fn current_arch() -> &'static str {
    std::env::consts::ARCH
}

pub fn read_cpu_cores() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
}

#[cfg(target_os = "windows")]
pub fn read_memory_bytes() -> (u64, u64) {
    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
    }
    let mut mem = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };
    let ok = unsafe { GlobalMemoryStatusEx(&mut mem) };
    if ok != 0 {
        (mem.ull_total_phys, mem.ull_avail_phys)
    } else {
        (0, 0)
    }
}

#[cfg(any(target_os = "android", target_os = "linux"))]
pub fn read_memory_bytes() -> (u64, u64) {
    let Ok(content) = fs::read_to_string("/proc/meminfo") else {
        return (0, 0);
    };
    let mut total_kb = 0u64;
    let mut avail_kb = 0u64;
    for line in content.lines() {
        if let Some(rest) = line.strip_prefix("MemTotal:") {
            if let Some(val) = rest.split_whitespace().next().and_then(|s| s.parse::<u64>().ok()) {
                total_kb = val;
            }
        } else if let Some(rest) = line.strip_prefix("MemAvailable:") {
            if let Some(val) = rest.split_whitespace().next().and_then(|s| s.parse::<u64>().ok()) {
                avail_kb = val;
            }
        }
    }
    (total_kb * 1024, avail_kb * 1024)
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn read_memory_bytes() -> (u64, u64) {
    use std::ffi::CString;
    extern "C" {
        fn sysctlbyname(
            name: *const std::os::raw::c_char,
            oldp: *mut std::ffi::c_void,
            oldlenp: *mut usize,
            newp: *const std::ffi::c_void,
            newlen: usize,
        ) -> std::os::raw::c_int;
    }
    let mut total: u64 = 0;
    let mut len = std::mem::size_of::<u64>();
    if let Ok(name) = CString::new("hw.memsize") {
        let rc = unsafe {
            sysctlbyname(
                name.as_ptr(),
                (&mut total as *mut u64).cast(),
                &mut len,
                std::ptr::null(),
                0,
            )
        };
        if rc == 0 {
            return (total, total / 2);
        }
    }
    (0, 0)
}

#[cfg(not(any(
    target_os = "windows",
    target_os = "android",
    target_os = "linux",
    target_os = "macos",
    target_os = "ios"
)))]
pub fn read_memory_bytes() -> (u64, u64) {
    (0, 0)
}

pub fn read_arm_features() -> (bool, bool) {
    #[cfg(any(target_os = "android", target_os = "linux"))]
    {
        if let Ok(info) = fs::read_to_string("/proc/cpuinfo") {
            let lower = info.to_ascii_lowercase();
            let dotprod = lower.contains("asimddp") || lower.contains("dotprod");
            let i8mm = lower.contains("i8mm");
            return (dotprod, i8mm);
        }
    }
    (false, false)
}

fn nearest_existing_ancestor(path: &Path) -> PathBuf {
    let mut cur = path.to_path_buf();
    while !cur.exists() {
        let Some(parent) = cur.parent() else {
            break;
        };
        if parent == cur {
            break;
        }
        cur = parent.to_path_buf();
    }
    cur
}

#[cfg(target_os = "windows")]
pub fn read_disk_space(path: &Path) -> (u64, u64) {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }
    let probe = nearest_existing_ancestor(path);
    let wide: Vec<u16> = probe
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut avail = 0u64;
    let mut total = 0u64;
    let mut free = 0u64;
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut avail, &mut total, &mut free) };
    if ok != 0 {
        (avail, total)
    } else {
        (0, 0)
    }
}

#[cfg(unix)]
pub fn read_disk_space(path: &Path) -> (u64, u64) {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let probe = nearest_existing_ancestor(path);
    let Ok(c_path) = CString::new(probe.as_os_str().as_bytes()) else {
        return (0, 0);
    };
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    let rc = unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) };
    if rc == 0 {
        let frag = if stat.f_frsize > 0 {
            stat.f_frsize as u64
        } else {
            stat.f_bsize as u64
        };
        let avail = (stat.f_bavail as u64).saturating_mul(frag);
        let total = (stat.f_blocks as u64).saturating_mul(frag);
        return (avail, total);
    }
    (0, 0)
}

#[cfg(not(any(target_os = "windows", unix)))]
pub fn read_disk_space(_path: &Path) -> (u64, u64) {
    (0, 0)
}

pub fn required_disk_bytes(model_size: u64) -> u64 {
    model_size.saturating_mul(DISK_SAFETY_NUM) / DISK_SAFETY_DEN
}

pub fn format_gb(bytes: u64) -> String {
    format!("{:.1} GB", bytes as f64 / GB as f64)
}

pub fn build_device_profile(
    is_mobile: bool,
    native_engine: bool,
    target_dir: &Path,
    default_dir: &Path,
    cached_ids: &[String],
) -> DeviceProfile {
    let cpu_cores = read_cpu_cores();
    let (total_ram_bytes, available_ram_bytes) = read_memory_bytes();
    let (arm_dotprod, arm_i8mm) = read_arm_features();
    let (disk_free_bytes, disk_total_bytes) = read_disk_space(target_dir);

    let (best_preset, recommendation_reason, disk_sufficient, candidates) = recommend_models(
        is_mobile,
        native_engine,
        total_ram_bytes,
        disk_free_bytes,
        cached_ids,
    );

    let mut storage_locations = Vec::new();
    let active_norm = target_dir.to_string_lossy().to_string();
    let (def_free, def_total) = read_disk_space(default_dir);
    storage_locations.push(StorageLocationOption {
        id: "internal".into(),
        label: if is_mobile {
            "应用内置目录".into()
        } else {
            "默认应用目录".into()
        },
        path: default_dir.to_string_lossy().to_string(),
        free_bytes: def_free,
        total_bytes: def_total,
        active: target_dir == default_dir,
    });

    if let Some(ext_root) = std::env::var_os("FOLIO_ANDROID_EXTERNAL_FILES_DIR") {
        let ext_dir = PathBuf::from(ext_root).join("local-llm");
        if ext_dir != default_dir {
            let (ext_free, ext_total) = read_disk_space(&ext_dir);
            storage_locations.push(StorageLocationOption {
                id: "external".into(),
                label: "外部专属存储（可直连 mmap）".into(),
                path: ext_dir.to_string_lossy().to_string(),
                free_bytes: ext_free,
                total_bytes: ext_total,
                active: target_dir == ext_dir,
            });
        }
    }

    if !storage_locations.iter().any(|loc| loc.active) {
        storage_locations.push(StorageLocationOption {
            id: "custom".into(),
            label: "自定义保存目录".into(),
            path: active_norm.clone(),
            free_bytes: disk_free_bytes,
            total_bytes: disk_total_bytes,
            active: true,
        });
    }

    DeviceProfile {
        platform: current_platform(),
        arch: current_arch(),
        cpu_cores,
        total_ram_bytes,
        available_ram_bytes,
        native_engine,
        arm_dotprod,
        arm_i8mm,
        target_dir: active_norm,
        disk_free_bytes,
        disk_total_bytes,
        best_preset,
        recommendation_reason,
        disk_sufficient,
        candidates,
        storage_locations,
    }
}

pub fn recommend_models(
    is_mobile: bool,
    native_engine: bool,
    total_ram_bytes: u64,
    disk_free_bytes: u64,
    cached_ids: &[String],
) -> (
    LocalLlmPresetId,
    String,
    bool,
    Vec<ModelRecommendationCandidate>,
) {
    let ram_gb = total_ram_bytes as f64 / GB as f64;
    let pool: Vec<LocalLlmPresetId> = if !is_mobile {
        vec![
            LocalLlmPresetId::Qwen4_35bLite,
            LocalLlmPresetId::Qwen4_9b,
            LocalLlmPresetId::Qwen9b,
            LocalLlmPresetId::Qwen4b,
            LocalLlmPresetId::Qwen2b,
        ]
    } else if native_engine {
        vec![
            LocalLlmPresetId::Qwen2b,
            LocalLlmPresetId::Qwen3_17b,
            LocalLlmPresetId::Qwen08b,
            LocalLlmPresetId::Qwen3_06b,
        ]
    } else {
        vec![LocalLlmPresetId::Qwen3_17b, LocalLlmPresetId::Qwen3_06b]
    };

    let min_ram_for = |preset: LocalLlmPresetId| -> f64 {
        if !is_mobile {
            match preset {
                LocalLlmPresetId::Qwen4_35bLite => 28.0,
                LocalLlmPresetId::Qwen4_9b => 14.0,
                LocalLlmPresetId::Qwen9b => 14.0,
                LocalLlmPresetId::Qwen4b => 8.0,
                LocalLlmPresetId::Qwen2b => 4.0,
                LocalLlmPresetId::Qwen3_17b => 4.0,
                LocalLlmPresetId::Qwen08b => 2.5,
                LocalLlmPresetId::Qwen3_06b => 2.0,
            }
        } else {
            match preset {
                LocalLlmPresetId::Qwen2b => 11.0,
                LocalLlmPresetId::Qwen3_17b => 7.0,
                LocalLlmPresetId::Qwen08b => 5.0,
                LocalLlmPresetId::Qwen3_06b => 3.0,
                _ => 24.0,
            }
        }
    };

    // Ideal RAM-based pick (ignoring disk first so we know if we downgraded due to space).
    let ideal_by_ram = if !is_mobile {
        if ram_gb >= 28.0 {
            LocalLlmPresetId::Qwen4_35bLite
        } else if ram_gb >= 14.0 {
            LocalLlmPresetId::Qwen4_9b
        } else if ram_gb >= 8.0 {
            LocalLlmPresetId::Qwen4b
        } else {
            LocalLlmPresetId::Qwen2b
        }
    } else if native_engine {
        if ram_gb >= 11.0 {
            LocalLlmPresetId::Qwen2b
        } else if ram_gb >= 7.0 {
            LocalLlmPresetId::Qwen3_17b
        } else if ram_gb >= 5.0 {
            LocalLlmPresetId::Qwen08b
        } else {
            LocalLlmPresetId::Qwen3_06b
        }
    } else if ram_gb >= 7.0 {
        LocalLlmPresetId::Qwen3_17b
    } else {
        LocalLlmPresetId::Qwen3_06b
    };

    let fits_disk_for = |preset: LocalLlmPresetId| -> bool {
        if cached_ids.iter().any(|c| c == preset.id()) {
            return true;
        }
        if disk_free_bytes == 0 {
            return true;
        }
        disk_free_bytes >= required_disk_bytes(preset.size_bytes())
    };

    let mut best = ideal_by_ram;
    let mut downgraded_for_disk = false;
    let mut disk_sufficient = true;

    if !fits_disk_for(ideal_by_ram) {
        downgraded_for_disk = true;
        if let Some(&fallback) = pool
            .iter()
            .filter(|&&p| min_ram_for(p) <= min_ram_for(ideal_by_ram) && fits_disk_for(p))
            .next()
        {
            best = fallback;
        } else {
            best = *pool.last().unwrap_or(&LocalLlmPresetId::Qwen3_06b);
            disk_sufficient = false;
        }
    }

    let ram_label = if total_ram_bytes > 0 {
        format!("{:.0} GB 内存", ram_gb.round())
    } else {
        "当前设备".into()
    };

    let recommendation_reason = if !disk_sufficient {
        format!(
            "检测到{ram_label}，但当前保存分区仅剩 {}，建议更换到空间更充足的盘符或目录再下载。",
            format_gb(disk_free_bytes)
        )
    } else if downgraded_for_disk {
        format!(
            "检测到{ram_label}（原可运行 {}），因当前分区仅剩 {}，已自动降档推荐 {}；换到大容量盘可解锁更高档位。",
            ideal_by_ram.short_name(),
            format_gb(disk_free_bytes),
            best.short_name()
        )
    } else {
        format!(
            "检测到{ram_label}、剩余空间 {}，优先推荐 {}（离线流畅且兼顾翻译质量）。",
            if disk_free_bytes > 0 {
                format_gb(disk_free_bytes)
            } else {
                "充足".into()
            },
            best.short_name()
        )
    };

    let candidates = pool
        .into_iter()
        .map(|preset| {
            let cached = cached_ids.iter().any(|c| c == preset.id());
            let fits_ram = total_ram_bytes == 0 || ram_gb >= min_ram_for(preset);
            let fits_disk = fits_disk_for(preset);
            ModelRecommendationCandidate {
                id: preset,
                label: preset.short_name().to_owned(),
                size_bytes: preset.size_bytes(),
                cached,
                recommended: preset == best,
                fits_ram,
                fits_disk,
                note: preset.short_desc().to_owned(),
            }
        })
        .collect();

    (best, recommendation_reason, disk_sufficient, candidates)
}

fn dir_size_bytes(path: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            } else if meta.is_dir() {
                total = total.saturating_add(dir_size_bytes(&p));
            }
        }
    }
    total
}

pub fn collect_storage_overview(
    app_data_dir: &Path,
    model_dir: &Path,
    running_model_id: Option<&str>,
) -> StorageOverview {
    let mut items = Vec::new();
    let mut models_bytes = 0u64;
    let mut parts_bytes = 0u64;
    let mut engines_bytes = 0u64;
    let mut doc_cache_bytes = 0u64;
    let mut sqlite_db_bytes = 0u64;

    // 1. Preset GGUF models & incomplete .part files inside model_dir
    for preset in PRESETS {
        let model_path = model_dir.join(preset.file());
        if let Ok(meta) = fs::metadata(&model_path) {
            if meta.is_file() {
                let sz = meta.len();
                models_bytes = models_bytes.saturating_add(sz);
                items.push(StorageItem {
                    id: preset.id().to_owned(),
                    kind: "preset".into(),
                    name: preset.short_name().to_owned(),
                    size_bytes: sz,
                    path: model_path.to_string_lossy().to_string(),
                    running: running_model_id == Some(preset.id()),
                    deletable: true,
                });
            }
        }
        let part_path = model_dir.join(format!("{}.part", preset.file()));
        if let Ok(meta) = fs::metadata(&part_path) {
            if meta.is_file() {
                let sz = meta.len();
                parts_bytes = parts_bytes.saturating_add(sz);
                items.push(StorageItem {
                    id: preset.id().to_owned(),
                    kind: "part".into(),
                    name: format!("{}（未完成分片）", preset.short_name()),
                    size_bytes: sz,
                    path: part_path.to_string_lossy().to_string(),
                    running: false,
                    deletable: true,
                });
            }
        }
    }

    // 1b. Imported custom GGUF models in model_dir/custom/
    let custom_dir = model_dir.join("custom");
    if let Ok(entries) = fs::read_dir(&custom_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("gguf"))
            {
                let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
                let file_name = entry.file_name().to_string_lossy().to_string();
                let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(&file_name);
                let custom_id = format!("custom:{stem}");
                models_bytes = models_bytes.saturating_add(sz);
                items.push(StorageItem {
                    id: file_name.clone(),
                    kind: "custom".into(),
                    name: format!("导入模型 · {file_name}"),
                    size_bytes: sz,
                    path: p.to_string_lossy().to_string(),
                    running: running_model_id == Some(custom_id.as_str()),
                    deletable: true,
                });
            }
        }
    }

    // 1c. Dedicated Q8_0 NMT packs in app_data_dir/nmt-models/
    let nmt_root = super::nmt::NmtEngine::nmt_root(app_data_dir);
    for pair in super::nmt::NMT_PAIRS {
        if pair.installed(&nmt_root) {
            let sz = pair.disk_bytes(&nmt_root);
            models_bytes = models_bytes.saturating_add(sz);
            items.push(StorageItem {
                id: format!("nmt:{}", pair.id()),
                kind: "nmt".into(),
                name: pair.label().to_owned(),
                size_bytes: sz,
                path: pair.dir(&nmt_root).to_string_lossy().to_string(),
                running: false,
                deletable: true,
            });
        }
    }

    // 2. Inference engine bin/ + BabelDOC tools/
    let default_llm_dir = app_data_dir.join("local-llm");
    let engine_bin = default_llm_dir.join("bin");
    let bin_sz = dir_size_bytes(&engine_bin);
    if bin_sz > 0 {
        engines_bytes = engines_bytes.saturating_add(bin_sz);
        items.push(StorageItem {
            id: "llama-engine".into(),
            kind: "engine".into(),
            name: "本地推理引擎 (llama.cpp)".into(),
            size_bytes: bin_sz,
            path: engine_bin.to_string_lossy().to_string(),
            running: running_model_id.is_some(),
            deletable: false,
        });
    }
    let tools_dir = app_data_dir.join("tools");
    let tools_sz = dir_size_bytes(&tools_dir);
    if tools_sz > 0 {
        engines_bytes = engines_bytes.saturating_add(tools_sz);
        items.push(StorageItem {
            id: "babeldoc-tools".into(),
            kind: "engine".into(),
            name: "PDF 保排版工具 (BabelDOC)".into(),
            size_bytes: tools_sz,
            path: tools_dir.to_string_lossy().to_string(),
            running: false,
            deletable: false,
        });
    }

    // 3. Document temporary imports / previews / jobs cache
    for sub in ["imports", "previews", "jobs"] {
        let p = app_data_dir.join(sub);
        doc_cache_bytes = doc_cache_bytes.saturating_add(dir_size_bytes(&p));
    }
    if doc_cache_bytes > 0 {
        items.push(StorageItem {
            id: "doc-temp-cache".into(),
            kind: "doc_cache".into(),
            name: "文档临时文件与预览缓存".into(),
            size_bytes: doc_cache_bytes,
            path: app_data_dir.to_string_lossy().to_string(),
            running: false,
            deletable: true,
        });
    }

    // 4. SQLite translation cache DB
    for suffix in ["translations.sqlite3", "translations.sqlite3-wal", "translations.sqlite3-shm"] {
        if let Ok(meta) = fs::metadata(app_data_dir.join(suffix)) {
            if meta.is_file() {
                sqlite_db_bytes = sqlite_db_bytes.saturating_add(meta.len());
            }
        }
    }
    if sqlite_db_bytes > 0 {
        items.push(StorageItem {
            id: "sqlite-cache".into(),
            kind: "sqlite_db".into(),
            name: "SQLite 译文断点续传库".into(),
            size_bytes: sqlite_db_bytes,
            path: app_data_dir.join("translations.sqlite3").to_string_lossy().to_string(),
            running: false,
            deletable: true,
        });
    }

    let (model_dir_free_bytes, model_dir_total_bytes) = read_disk_space(model_dir);
    let (app_data_free_bytes, app_data_total_bytes) = read_disk_space(app_data_dir);
    let total_folio_bytes = models_bytes
        .saturating_add(parts_bytes)
        .saturating_add(engines_bytes)
        .saturating_add(doc_cache_bytes)
        .saturating_add(sqlite_db_bytes);

    StorageOverview {
        model_dir_path: model_dir.to_string_lossy().to_string(),
        model_dir_free_bytes,
        model_dir_total_bytes,
        app_data_path: app_data_dir.to_string_lossy().to_string(),
        app_data_free_bytes,
        app_data_total_bytes,
        models_bytes,
        parts_bytes,
        engines_bytes,
        doc_cache_bytes,
        sqlite_db_bytes,
        total_folio_bytes,
        items,
    }
}

pub fn move_file_cross_fs(src: &Path, dst: &Path) -> io::Result<()> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    fs::copy(src, dst)?;
    fs::remove_file(src)
}

pub fn migrate_model_files(old_dir: &Path, new_dir: &Path) -> Result<usize, String> {
    if old_dir == new_dir || !old_dir.exists() {
        return Ok(0);
    }
    fs::create_dir_all(new_dir).map_err(|_| "无法创建新模型目录，请检查写入权限")?;
    let mut moved = 0usize;
    for preset in PRESETS {
        for name in [preset.file().to_owned(), format!("{}.part", preset.file())] {
            let src = old_dir.join(&name);
            if src.is_file() {
                let dst = new_dir.join(&name);
                move_file_cross_fs(&src, &dst)
                    .map_err(|e| format!("迁移模型文件 {name} 失败：{e}"))?;
                moved += 1;
            }
        }
    }
    let old_custom = old_dir.join("custom");
    if old_custom.is_dir() {
        let new_custom = new_dir.join("custom");
        fs::create_dir_all(&new_custom).map_err(|_| "无法创建自定义模型目录")?;
        if let Ok(entries) = fs::read_dir(&old_custom) {
            for entry in entries.flatten() {
                let src = entry.path();
                if src.is_file() {
                    let dst = new_custom.join(entry.file_name());
                    move_file_cross_fs(&src, &dst)
                        .map_err(|e| format!("迁移自定义模型失败：{e}"))?;
                    moved += 1;
                }
            }
        }
    }
    Ok(moved)
}

pub fn clear_doc_temp_dirs(app_data_dir: &Path, active_job_ids: &HashSet<String>) -> u64 {
    let mut freed = 0u64;
    for sub in ["imports", "previews", "jobs"] {
        let dir = app_data_dir.join(sub);
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if active_job_ids.iter().any(|id| name.contains(id)) {
                continue;
            }
            let path = entry.path();
            if path.is_dir() {
                let sz = dir_size_bytes(&path);
                if fs::remove_dir_all(&path).is_ok() {
                    freed = freed.saturating_add(sz);
                }
            } else if path.is_file() {
                let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
                if fs::remove_file(&path).is_ok() {
                    freed = freed.saturating_add(sz);
                }
            }
        }
    }
    freed
}

pub fn open_dir_in_os(path: &Path) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|_| "无法访问或创建该目录")?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(path)
            .spawn()
            .map_err(|e| format!("无法打开文件夹：{e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("无法打开文件夹：{e}"))?;
        Ok(())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Err("当前系统暂不支持直接打开外部文件管理器".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_and_mobile_recommendations_downgrade_on_tight_disk() {
        // 32GB desktop with 100GB free -> Qwen4 35B Lite
        let (best, _, ok, _) = recommend_models(false, true, 32 * GB, 100 * GB, &[]);
        assert!(best == LocalLlmPresetId::Qwen4_35bLite);
        assert!(ok);

        // 32GB desktop with only 8GB free -> downgrades from 14.9GB Qwen4-35B-Lite to 3.1GB Qwen4-9B
        let (best2, reason2, ok2, _) = recommend_models(false, true, 32 * GB, 8 * GB, &[]);
        assert!(best2 == LocalLlmPresetId::Qwen4_9b);
        assert!(ok2);
        assert!(reason2.contains("降档"));

        // 16GB RAM ARM64 phone with 20GB free -> capped at lightweight Qwen3.5-2B (never 3GB+ models)
        let (best3, _, ok3, cands3) = recommend_models(true, true, 16 * GB, 20 * GB, &[]);
        assert!(best3 == LocalLlmPresetId::Qwen2b);
        assert!(ok3);
        assert!(cands3.iter().all(|c| c.id.is_mobile_supported()));

        // 8GB RAM ARM64 phone with 20GB free -> Qwen3-1.7B
        let (best4, _, ok4, _) = recommend_models(true, true, 8 * GB, 20 * GB, &[]);
        assert!(best4 == LocalLlmPresetId::Qwen3_17b);
        assert!(ok4);

        // 6GB RAM ARM64 phone with 20GB free -> Qwen3.5-0.8B (508MB)
        let (best4b, _, ok4b, _) = recommend_models(true, true, 6 * GB, 20 * GB, &[]);
        assert!(best4b == LocalLlmPresetId::Qwen08b);
        assert!(ok4b);

        // 8GB RAM phone without native engine -> Qwen3-1.7B
        let (best5, _, ok5, _) = recommend_models(true, false, 8 * GB, 20 * GB, &[]);
        assert!(best5 == LocalLlmPresetId::Qwen3_17b);
        assert!(ok5);
    }
}
