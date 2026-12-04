use std::{num::NonZeroU32, sync::Arc, time::Duration};

use governor::{DefaultDirectRateLimiter, Quota, RateLimiter};
use tokio::{sync::{Mutex, OwnedSemaphorePermit, Semaphore}, time::{sleep_until, Instant}};

use crate::{error::{AppError, Result}, models::RateLimitConfig};

pub struct GentleRateLimiter {
    rate: DefaultDirectRateLimiter,
    concurrency: Arc<Semaphore>,
    starts: Mutex<Instant>,
    interval: Duration,
}

impl GentleRateLimiter {
    pub fn new(config: RateLimitConfig) -> Self {
        let rpm = NonZeroU32::new(config.requests_per_minute).unwrap_or(NonZeroU32::MIN);
        let quota = Quota::per_minute(rpm).allow_burst(NonZeroU32::MIN);
        Self {
            rate: RateLimiter::direct(quota),
            concurrency: Arc::new(Semaphore::new(config.max_concurrency.clamp(1, 1024))),
            starts: Mutex::new(Instant::now()),
            interval: Duration::from_millis(config.min_interval_ms.min(86_400_000)),
        }
    }

    pub async fn acquire(&self) -> Result<OwnedSemaphorePermit> {
        let permit = self.concurrency.clone().acquire_owned().await.map_err(|_| AppError::State)?;
        let mut next = self.starts.lock().await;
        sleep_until(*next).await;
        self.rate.until_ready().await;
        *next = Instant::now() + self.interval;
        Ok(permit)
    }
}
