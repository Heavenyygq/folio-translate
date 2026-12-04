use serde::{Serialize, Serializer};
use thiserror::Error;

pub type Result<T> = std::result::Result<T, AppError>;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Provider(String),
    #[error("{0}")]
    OAuth(String),
    #[error("{0}")]
    Document(String),
    #[error("Job cancelled")]
    Cancelled,
    #[error("File operation failed: {0}")]
    Io(#[from] std::io::Error),
    #[error("Cache operation failed: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("JSON operation failed: {0}")]
    Json(#[from] serde_json::Error),
    #[error("OOXML archive operation failed: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("OOXML parsing failed: {0}")]
    Xml(#[from] quick_xml::Error),
    #[error("PDF operation failed: {0}")]
    Pdf(#[from] lopdf::Error),
    #[error("Background task failed: {0}")]
    Worker(#[from] tokio::task::JoinError),
    #[error("Application state is unavailable")]
    State,
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
