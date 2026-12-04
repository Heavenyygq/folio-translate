use std::{io, time::Duration};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, TimeDelta, Utc};
use rand::{rngs::OsRng, RngCore};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri_plugin_opener::OpenerExt;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    time::timeout,
};
use url::Url;

use crate::{
    config::{ConfigStore, OAuthTokens},
    error::{AppError, Result},
    models::OAuthSessionInfo,
};

const ISSUER: &str = "https://auth.openai.com";
const CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";
const CALLBACK_PATH: &str = "/auth/callback";
const SCOPE: &str = "openid profile email offline_access";
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(180);
const SOCKET_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    #[serde(default)]
    id_token: String,
    scope: Option<String>,
    expires_in: Option<i64>,
}

pub async fn start_chatgpt_oauth(
    app: &tauri::AppHandle,
    config_store: &mut ConfigStore,
    http: &reqwest::Client,
) -> Result<OAuthSessionInfo> {
    let verifier = random_secret();
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = random_secret();
    let listener = match TcpListener::bind(("127.0.0.1", 1455)).await {
        Ok(listener) => listener,
        Err(_) => TcpListener::bind(("127.0.0.1", 0)).await?,
    };
    let redirect = format!("http://{}{}", listener.local_addr()?, CALLBACK_PATH);
    let mut authorize = Url::parse(&format!("{ISSUER}/oauth/authorize"))
        .map_err(|err| AppError::OAuth(err.to_string()))?;
    authorize.query_pairs_mut().extend_pairs([
        ("response_type", "code"),
        ("client_id", CLIENT_ID),
        ("redirect_uri", redirect.as_str()),
        ("scope", SCOPE),
        ("code_challenge", challenge.as_str()),
        ("code_challenge_method", "S256"),
        ("state", state.as_str()),
        ("id_token_add_organizations", "true"),
        ("codex_cli_simplified_flow", "true"),
        ("originator", "folio_translate"),
    ]);
    app.opener()
        .open_url(authorize.as_str(), None::<&str>)
        .map_err(|_| AppError::OAuth("Could not open the browser for ChatGPT sign-in.".into()))?;

    let (mut browser, code) = timeout(CALLBACK_TIMEOUT, wait_for_callback(listener, &state))
        .await
        .map_err(|_| AppError::OAuth("ChatGPT sign-in timed out.".into()))??;

    let result = async {
        let response = http
            .post(format!("{ISSUER}/oauth/token"))
            .timeout(Duration::from_secs(30))
            .form(&[
                ("grant_type", "authorization_code"),
                ("client_id", CLIENT_ID),
                ("redirect_uri", redirect.as_str()),
                ("code", code.as_str()),
                ("code_verifier", verifier.as_str()),
            ])
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|err| AppError::OAuth(format!("ChatGPT token exchange failed ({})", err.without_url())))?
            .json::<TokenResponse>()
            .await
            .map_err(|_| AppError::OAuth("ChatGPT returned an invalid token response.".into()))?;
        if response.access_token.is_empty() {
            return Err(AppError::OAuth("ChatGPT did not return an access token.".into()));
        }

        let id = jwt_claims(&response.id_token);
        let access = jwt_claims(&response.access_token);
        let claim = |path: &str| {
            id.pointer(path)
                .or_else(|| access.pointer(path))
                .and_then(Value::as_str)
                .map(str::to_owned)
        };
        let session = OAuthSessionInfo {
            connected: true,
            account_email: claim("/email")
                .or_else(|| claim("/https:~1~1api.openai.com~1profile/email")),
            plan_type: claim("/https:~1~1api.openai.com~1auth/chatgpt_plan_type")
                .or_else(|| claim("/chatgpt_plan_type")),
            expires_at: response
                .expires_in
                .and_then(TimeDelta::try_seconds)
                .and_then(|duration| Utc::now().checked_add_signed(duration))
                .or_else(|| {
                    DateTime::<Utc>::from_timestamp(access.get("exp")?.as_i64()?, 0)
                }),
            status_message: Some("Signed in to ChatGPT.".into()),
        };
        let tokens = OAuthTokens {
            client_id: CLIENT_ID.into(),
            access_token: response.access_token,
            refresh_token: response.refresh_token,
            id_token: response.id_token,
            scope: response.scope.unwrap_or_else(|| SCOPE.into()),
            subject: claim("/sub").unwrap_or_default(),
            legacy: false,
        };
        config_store.set_oauth(session, Some(tokens))
    }
    .await;

    match &result {
        Ok(_) => reply(&mut browser, "200 OK", "Signed in to ChatGPT. You can close this tab.").await,
        Err(_) => reply(&mut browser, "502 Bad Gateway", "Sign-in failed. Return to Folio Translate to try again.").await,
    }
    result
}

pub fn disconnect_chatgpt_oauth(config_store: &mut ConfigStore) -> Result<OAuthSessionInfo> {
    config_store.set_oauth(OAuthSessionInfo::default(), None)
}

pub(crate) fn jwt_claims(token: &str) -> Value {
    token
        .split('.')
        .nth(1)
        .and_then(|payload| URL_SAFE_NO_PAD.decode(payload).ok())
        .and_then(|payload| serde_json::from_slice(&payload).ok())
        .unwrap_or_default()
}

fn random_secret() -> String {
    let mut bytes = [0; 32];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

async fn wait_for_callback(listener: TcpListener, state: &str) -> Result<(TcpStream, String)> {
    loop {
        let (mut stream, _) = listener.accept().await?;
        let Ok(Ok(Some(url))) = timeout(SOCKET_TIMEOUT, read_callback(&mut stream)).await else {
            continue;
        };
        if url.path() != CALLBACK_PATH {
            reply(&mut stream, "404 Not Found", "Page not found.").await;
            continue;
        }
        let mut query = url.query_pairs();
        if query.find(|(key, _)| key == "state").map(|(_, value)| value).as_deref() != Some(state) {
            reply(&mut stream, "400 Bad Request", "Invalid sign-in state.").await;
            continue;
        }
        if !url.query_pairs().any(|(key, _)| key == "error") {
            if let Some((_, code)) = url.query_pairs().find(|(key, code)| key == "code" && !code.is_empty()) {
                return Ok((stream, code.into_owned()));
            }
        }
        reply(&mut stream, "400 Bad Request", "ChatGPT sign-in could not be completed.").await;
        return Err(AppError::OAuth("ChatGPT sign-in was denied or returned no authorization code.".into()));
    }
}

async fn read_callback(stream: &mut TcpStream) -> io::Result<Option<Url>> {
    let mut request = [0; 8192];
    let mut len = 0;
    while len < request.len() {
        let count = stream.read(&mut request[len..]).await?;
        if count == 0 {
            break;
        }
        len += count;
        if request[..len].windows(4).any(|part| part == b"\r\n\r\n") {
            let line = std::str::from_utf8(&request[..len]).ok().and_then(|text| text.lines().next());
            return Ok(line.and_then(|line| {
                let mut parts = line.split_ascii_whitespace();
                if parts.next()? != "GET" {
                    return None;
                }
                let path = parts.next()?.strip_prefix('/')?;
                Url::parse(&format!("http://127.0.0.1/{path}")).ok()
            }));
        }
    }
    Ok(None)
}

async fn reply(stream: &mut TcpStream, status: &str, message: &str) {
    let body = format!("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Folio Translate</title><h1>Folio Translate</h1><p>{message}</p></html>");
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = timeout(SOCKET_TIMEOUT, stream.write_all(response.as_bytes())).await;
}
