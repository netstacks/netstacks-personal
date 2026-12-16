//! Task registry for tracking running tasks with cancellation support
//!
//! Provides concurrency control via semaphore and task handle management.

use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{RwLock, Semaphore};
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

/// Registry for tracking running tasks with cancellation support
pub struct TaskRegistry {
    /// Active task handles keyed by task ID
    handles: RwLock<HashMap<String, TaskHandle>>,
    /// Semaphore for limiting concurrent tasks
    semaphore: Arc<Semaphore>,
    /// Maximum concurrent tasks
    max_concurrent: usize,
}

/// Handle for a running task
struct TaskHandle {
    /// Cancellation token to signal task should stop
    cancel_token: CancellationToken,
    /// Join handle for the spawned task (kept for cleanup)
    _join_handle: JoinHandle<()>,
}

impl TaskRegistry {
    /// Create new registry with specified concurrency limit
    pub fn new(max_concurrent: usize) -> Self {
        Self {
            handles: RwLock::new(HashMap::new()),
            semaphore: Arc::new(Semaphore::new(max_concurrent)),
            max_concurrent,
        }
    }

    /// Get semaphore for acquiring execution permit
    pub fn semaphore(&self) -> Arc<Semaphore> {
        self.semaphore.clone()
    }

    /// Register a running task
    pub async fn register(
        &self,
        task_id: String,
        cancel_token: CancellationToken,
        join_handle: JoinHandle<()>,
    ) {
        let handle = TaskHandle {
            cancel_token,
            _join_handle: join_handle,
        };
        self.handles.write().await.insert(task_id, handle);
    }

    /// Unregister a completed task
    pub async fn unregister(&self, task_id: &str) {
        self.handles.write().await.remove(task_id);
    }

    /// Cancel a running task
    pub async fn cancel(&self, task_id: &str) -> bool {
        if let Some(handle) = self.handles.read().await.get(task_id) {
            handle.cancel_token.cancel();
            true
        } else {
            false
        }
    }

    /// Cancel every running or queued task; returns how many were signalled.
    pub async fn cancel_all(&self) -> usize {
        let handles = self.handles.read().await;
        for handle in handles.values() {
            handle.cancel_token.cancel();
        }
        handles.len()
    }

    /// Get count of currently running tasks
    pub async fn running_count(&self) -> usize {
        self.handles.read().await.len()
    }

    /// `(running, queued)`: registry handles include tasks still waiting for a
    /// slot, so "running" is the number of permits in use and the rest queue.
    pub async fn running_and_queued(&self) -> (usize, usize) {
        let running = self
            .max_concurrent
            .saturating_sub(self.semaphore().available_permits());
        let queued = self.running_count().await.saturating_sub(running);
        (running, queued)
    }

    /// Get maximum concurrent tasks
    pub fn max_concurrent(&self) -> usize {
        self.max_concurrent
    }
}
