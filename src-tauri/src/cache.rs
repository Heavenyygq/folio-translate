use std::{fs, path::{Path, PathBuf}, sync::Mutex, time::Duration};

use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};

use crate::{
    error::{AppError, Result},
    models::{BilingualDocumentArtifact, CacheStats, ProviderKind},
};

pub struct Cache {
    path: PathBuf,
    db: Mutex<Connection>,
}

impl Cache {
    pub fn open(path: PathBuf) -> Result<Self> {
        let db = Connection::open(&path)?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA temp_store = MEMORY;
             PRAGMA cache_size = -16384;
             PRAGMA mmap_size = 134217728;
             CREATE TABLE IF NOT EXISTS translation_cache (
                 cache_key TEXT PRIMARY KEY,
                 translated_text TEXT NOT NULL,
                 hit_count INTEGER NOT NULL DEFAULT 0
             );
             CREATE TABLE IF NOT EXISTS document_artifacts (
                 job_id TEXT PRIMARY KEY,
                 artifact_json TEXT NOT NULL
             );",
        )?;
        Ok(Self { path, db: Mutex::new(db) })
    }

    pub fn key(provider: ProviderKind, model: &str, source_lang: &str, target_lang: &str, text: &str) -> Result<String> {
        let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
        let tuple = serde_json::to_vec(&(provider, model, source_lang, target_lang, normalized))?;
        Ok(hex::encode(Sha256::digest(tuple)))
    }

    pub fn get_cached(&self, key: &str) -> Result<Option<String>> {
        let db = self.db.lock().map_err(|_| AppError::State)?;
        let mut stmt = db.prepare_cached(
            "UPDATE translation_cache SET hit_count = hit_count + 1
             WHERE cache_key = ?1 RETURNING translated_text",
        )?;
        let value = stmt.query_row([key], |row| row.get(0)).optional()?;
        Ok(value)
    }

    pub fn get_cached_batch(&self, keys: &[String]) -> Result<Vec<Option<String>>> {
        if keys.is_empty() {
            return Ok(Vec::new());
        }
        let mut db = self.db.lock().map_err(|_| AppError::State)?;
        let tx = db.transaction()?;
        let mut results = Vec::with_capacity(keys.len());
        {
            let mut stmt = tx.prepare_cached(
                "UPDATE translation_cache SET hit_count = hit_count + 1
                 WHERE cache_key = ?1 RETURNING translated_text",
            )?;
            for key in keys {
                let value = stmt.query_row([key.as_str()], |row| row.get(0)).optional()?;
                results.push(value);
            }
        }
        tx.commit()?;
        Ok(results)
    }

    pub fn put_cached(&self, key: &str, translated: &str) -> Result<()> {
        let db = self.db.lock().map_err(|_| AppError::State)?;
        let mut stmt = db.prepare_cached(
            "INSERT INTO translation_cache (cache_key, translated_text) VALUES (?1, ?2)
             ON CONFLICT (cache_key) DO NOTHING",
        )?;
        stmt.execute(params![key, translated])?;
        Ok(())
    }

    pub fn put_cached_batch(&self, entries: &[(String, String)]) -> Result<()> {
        if entries.is_empty() {
            return Ok(());
        }
        let mut db = self.db.lock().map_err(|_| AppError::State)?;
        let tx = db.transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO translation_cache (cache_key, translated_text) VALUES (?1, ?2)
                 ON CONFLICT (cache_key) DO NOTHING",
            )?;
            for (key, translated) in entries {
                stmt.execute(params![key.as_str(), translated.as_str()])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get_stats(&self) -> Result<CacheStats> {
        let db = self.db.lock().map_err(|_| AppError::State)?;
        let (entry_count, total_hits) = db.query_row(
            "SELECT COUNT(*), COALESCE(SUM(hit_count), 0) FROM translation_cache",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        let mut wal_path = self.path.as_os_str().to_os_string();
        wal_path.push("-wal");
        let db_size_bytes = fs::metadata(&self.path)?.len()
            + fs::metadata(Path::new(&wal_path)).map_or(0, |metadata| metadata.len());
        Ok(CacheStats { entry_count, db_size_bytes, total_hits })
    }

    pub fn clear_cache(&self) -> Result<()> {
        let db = self.db.lock().map_err(|_| AppError::State)?;
        db.execute("DELETE FROM translation_cache", [])?;
        Ok(())
    }

    pub fn save_artifact(&self, artifact: &BilingualDocumentArtifact) -> Result<()> {
        self.db.lock().map_err(|_| AppError::State)?.execute(
            "INSERT INTO document_artifacts (job_id, artifact_json) VALUES (?1, ?2)
             ON CONFLICT (job_id) DO UPDATE SET artifact_json = excluded.artifact_json",
            params![artifact.job_id, serde_json::to_string(artifact)?],
        )?;
        Ok(())
    }

    pub fn load_artifact(&self, job_id: &str) -> Result<BilingualDocumentArtifact> {
        let db = self.db.lock().map_err(|_| AppError::State)?;
        let data: String = db.query_row(
            "SELECT artifact_json FROM document_artifacts WHERE job_id = ?1",
            [job_id],
            |row| row.get(0),
        ).optional()?.ok_or_else(|| AppError::Invalid("No completed document was found for this job.".into()))?;
        Ok(serde_json::from_str(&data)?)
    }
}
