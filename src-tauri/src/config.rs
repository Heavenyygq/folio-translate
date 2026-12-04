use std::{fs, io::Write, path::{Path, PathBuf}};

use keyring::Entry;
use serde::{Deserialize, Serialize};
use tempfile::NamedTempFile;
use uuid::Uuid;

use crate::{error::{AppError, Result}, models::{AppConfig, OAuthSessionInfo}};

const SERVICE: &str = "app.foliotranslate.desktop";
const OAUTH_SECRET: &str = "chatgpt-oauth";

#[derive(Clone, Deserialize, Serialize)]
pub struct OAuthTokens {
    pub client_id: String,
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub id_token: String,
    pub scope: String,
    pub subject: String,
    pub legacy: bool,
}

pub struct ConfigStore {
    path: PathBuf,
    config: AppConfig,
    tokens: Option<OAuthTokens>,
}

impl ConfigStore {
    pub fn open(root: &Path) -> Result<Self> {
        fs::create_dir_all(root)?;
        let path = root.join("config.json");
        let mut config: AppConfig = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => AppConfig::default(),
            Err(err) => return Err(err.into()),
        };

        let credentials = &mut config.credentials;
        let mut migrated = false;
        for (name, key) in [
            ("openai-api-key", &mut credentials.openai_api_key),
            ("gemini-api-key", &mut credentials.gemini_api_key),
            ("local-api-key", &mut credentials.local_api_key),
            ("custom-api-key", &mut credentials.custom_api_key),
        ] {
            if key.is_some() {
                write_secret(name, key.as_deref());
                migrated = true;
            } else {
                *key = read_secret(name);
            }
        }
        let tokens = config.chatgpt_oauth.connected.then(|| {
            read_secret(OAUTH_SECRET).and_then(|value| serde_json::from_str(&value).ok())
        }).flatten();
        if config.chatgpt_oauth.connected && tokens.is_none() {
            config.chatgpt_oauth = OAuthSessionInfo {
                status_message: Some("Saved ChatGPT credentials are unavailable. Sign in again to reconnect.".into()),
                ..OAuthSessionInfo::default()
            };
        }
        let store = Self { path, config, tokens };
        if migrated {
            store.write_config(&store.config)?;
        }
        Ok(store)
    }

    pub fn config(&self) -> AppConfig {
        self.config.clone()
    }

    pub fn tokens(&self) -> Option<OAuthTokens> {
        self.tokens.clone()
    }

    pub fn host_id(&self) -> Result<String> {
        let path = self.path.with_file_name("chatgpt-host-id");
        match fs::read_to_string(&path) {
            Ok(value) => Ok(value),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                let value = format!("urn:uuid:{}", Uuid::new_v4());
                write_atomic(&path, value.as_bytes())?;
                Ok(value)
            }
            Err(err) => Err(err.into()),
        }
    }

    pub fn save(&mut self, mut next: AppConfig) -> Result<AppConfig> {
        if next.rate_limit.requests_per_minute == 0
            || next.rate_limit.max_concurrency == 0
            || next.rate_limit.max_concurrency > 1024
            || next.rate_limit.min_interval_ms > 86_400_000
        {
            return Err(AppError::Invalid("Enter a positive request rate and concurrency (up to 1,024), and an interval of at most one day.".into()));
        }
        next.chatgpt_oauth = self.config.chatgpt_oauth.clone();
        for value in [
            &mut next.credentials.openai_api_key,
            &mut next.credentials.gemini_api_key,
            &mut next.credentials.local_api_key,
            &mut next.credentials.custom_api_key,
        ] {
            *value = value.take().map(|key| key.trim().to_owned()).filter(|key| !key.is_empty());
        }
        self.write_config(&next)?;
        let old = &self.config.credentials;
        let new = &next.credentials;
        for (name, old, new) in [
            ("openai-api-key", &old.openai_api_key, &new.openai_api_key),
            ("gemini-api-key", &old.gemini_api_key, &new.gemini_api_key),
            ("local-api-key", &old.local_api_key, &new.local_api_key),
            ("custom-api-key", &old.custom_api_key, &new.custom_api_key),
        ] {
            if old != new {
                write_secret(name, new.as_deref());
            }
        }
        self.config = next;
        Ok(self.config())
    }

    pub fn set_oauth(&mut self, mut session: OAuthSessionInfo, tokens: Option<OAuthTokens>) -> Result<OAuthSessionInfo> {
        let secret = tokens.as_ref().map(serde_json::to_string).transpose()?;
        let mut config = self.config();
        config.chatgpt_oauth = session.clone();
        self.write_config(&config)?;
        if !write_secret(OAUTH_SECRET, secret.as_deref()) && tokens.is_some() {
            let message = session.status_message.get_or_insert_with(String::new);
            if !message.is_empty() {
                message.push(' ');
            }
            message.push_str("The system keychain is unavailable. This sign-in is stored for this app session only.");
        }
        self.config.chatgpt_oauth = session.clone();
        self.tokens = tokens;
        Ok(session)
    }

    fn write_config(&self, config: &AppConfig) -> Result<()> {
        let mut public = config.clone();
        public.credentials.openai_api_key = None;
        public.credentials.gemini_api_key = None;
        public.credentials.local_api_key = None;
        public.credentials.custom_api_key = None;
        write_atomic(&self.path, &serde_json::to_vec_pretty(&public)?)
    }
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().filter(|path| !path.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let mut file = NamedTempFile::new_in(parent)?;
    file.write_all(bytes)?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|err| err.error)?;
    Ok(())
}

// Windows limits the size of one credential. Commit a short manifest only
// after writing every chunk of the new secret.
fn read_secret(name: &str) -> Option<String> {
    let manifest = Entry::new(SERVICE, name).ok()?.get_password().ok()?;
    let (generation, count) = parse_manifest(&manifest)?;
    let mut bytes = Vec::new();
    for index in 0..count {
        let part = Entry::new(SERVICE, &format!("{name}/{generation}/{index}")).ok()?;
        bytes.extend(part.get_secret().ok()?);
    }
    String::from_utf8(bytes).ok()
}

fn parse_manifest(manifest: &str) -> Option<(&str, usize)> {
    let (generation, count) = manifest.split_once(':')?;
    Uuid::parse_str(generation).ok()?;
    let count = count.parse().ok().filter(|count| (1..=64).contains(count))?;
    Some((generation, count))
}

fn forget_parts(name: &str, generation: &str, count: usize) {
    for index in 0..count {
        if let Ok(entry) = Entry::new(SERVICE, &format!("{name}/{generation}/{index}")) {
            let _ = entry.delete_credential();
        }
    }
}

fn write_secret(name: &str, value: Option<&str>) -> bool {
    let result = (|| -> keyring::Result<()> {
        let entry = Entry::new(SERVICE, name)?;
        let old = match entry.get_password() {
            Ok(value) => Some(value),
            Err(keyring::Error::NoEntry) => None,
            Err(error) => return Err(error),
        };
        if let Some(value) = value {
            let generation = Uuid::new_v4().to_string();
            let chunks = value.as_bytes().chunks(1_200);
            let count = chunks.len();
            if count > 64 {
                return Err(keyring::Error::TooLong("secret".into(), 64 * 1_200));
            }
            let commit = (|| {
                for (index, bytes) in chunks.enumerate() {
                    Entry::new(SERVICE, &format!("{name}/{generation}/{index}"))?.set_secret(bytes)?;
                }
                entry.set_password(&format!("{generation}:{count}"))
            })();
            if let Err(error) = commit {
                forget_parts(name, &generation, count);
                return Err(error);
            }
        } else if old.is_some() {
            entry.delete_credential()?;
        }
        if let Some((generation, count)) = old.as_deref().and_then(parse_manifest) {
            forget_parts(name, generation, count);
        }
        Ok(())
    })();
    if result.is_err() {
        tracing::warn!(credential = name, "System keychain operation failed; using session state");
    }
    result.is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn persists_reasoning_options_in_camel_case() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        let mut store = ConfigStore {
            path: path.clone(),
            config: AppConfig::default(),
            tokens: None,
        };
        let mut config = store.config();
        config.credentials.reasoning_effort = Some("xhigh".into());
        config.credentials.service_tier = Some("standard".into());
        store.save(config).unwrap();

        let saved: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(saved["credentials"]["reasoningEffort"], json!("xhigh"));
        assert_eq!(saved["credentials"]["serviceTier"], json!("standard"));
        assert!(saved["credentials"].get("reasoning_effort").is_none());
        assert!(saved["credentials"].get("service_tier").is_none());
        let reloaded = ConfigStore::open(dir.path()).unwrap().config().credentials;
        assert_eq!(reloaded.reasoning_effort.as_deref(), Some("xhigh"));
        assert_eq!(reloaded.service_tier.as_deref(), Some("standard"));
    }

    #[test]
    fn reads_legacy_credentials_and_uses_new_model_defaults() {
        let defaults = AppConfig::default().credentials;
        assert_eq!(defaults.reasoning_effort.as_deref(), Some("medium"));
        assert_eq!(defaults.service_tier.as_deref(), Some("fast"));
        assert_eq!(defaults.openai_model, "gpt-6.2-sol");
        assert_eq!(defaults.chatgpt_model, "gpt-6.2-sol");
        assert_eq!(defaults.gemini_model, "gemini-4-neon");
        assert_eq!(defaults.custom_model, "qwen4-max");
        assert_eq!(defaults.local_model, "qwen3.5:4b");

        let config: AppConfig = serde_json::from_value(json!({
            "credentials": { "openaiModel": "gpt-4o-mini" },
        })).unwrap();
        assert_eq!(config.credentials.openai_model, "gpt-4o-mini");
        assert_eq!(config.credentials.gemini_model, "gemini-4-neon");
        assert_eq!(config.credentials.custom_model, "qwen4-max");
        assert_eq!(config.credentials.local_model, "qwen3.5:4b");
        assert!(config.credentials.reasoning_effort.is_none());
        assert!(config.credentials.service_tier.is_none());
        let encoded = serde_json::to_value(&config.credentials).unwrap();
        assert!(encoded.get("reasoningEffort").is_none());
        assert!(encoded.get("serviceTier").is_none());
    }
}
