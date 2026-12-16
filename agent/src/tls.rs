use std::net::{IpAddr, Ipv4Addr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use rcgen::{CertificateParams, DistinguishedName, DnType, KeyPair, SanType};
use tokio_rustls::rustls::ServerConfig;
use tokio_rustls::rustls::pki_types::{CertificateDer, PrivateKeyDer};

const CERT_FILE: &str = "localhost.crt";
const KEY_FILE: &str = "localhost.key";
const VALIDITY_DAYS: u64 = 365 * 10;
const RENEW_THRESHOLD_DAYS: u64 = 30;

pub struct LocalTls {
    pub cert_pem: String,
    pub server_config: Arc<ServerConfig>,
}

/// Returns the agent data directory (same base as app-config.json).
pub fn data_dir() -> PathBuf {
    const APP_ID: &str = "net.netstacks.Terminal";

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").unwrap_or_default();
        PathBuf::from(format!("{}/Library/Application Support/{}", home, APP_ID))
    }
    #[cfg(target_os = "linux")]
    {
        let home = std::env::var("HOME").unwrap_or_default();
        PathBuf::from(format!("{}/.local/share/{}", home, APP_ID))
    }
    #[cfg(target_os = "windows")]
    {
        let app_data = std::env::var("APPDATA").unwrap_or_default();
        PathBuf::from(format!("{}\\{}", app_data, APP_ID))
    }
}

/// Load existing cert if still valid, otherwise generate a new one.
pub async fn load_or_generate() -> Result<LocalTls, anyhow::Error> {
    let dir = data_dir();
    std::fs::create_dir_all(&dir)?;

    let cert_path = dir.join(CERT_FILE);
    let key_path = dir.join(KEY_FILE);

    if cert_path.exists() && key_path.exists() && !expiring_soon(&cert_path) {
        let cert_pem = std::fs::read_to_string(&cert_path)?;
        let key_pem = std::fs::read_to_string(&key_path)?;
        match build_server_config(&cert_pem, &key_pem) {
            Ok(server_config) => {
                tracing::info!("Loaded existing localhost TLS cert from {}", cert_path.display());
                return Ok(LocalTls { cert_pem, server_config });
            }
            Err(e) => tracing::warn!("Failed to load existing TLS cert, regenerating: {}", e),
        }
    }

    generate_and_save(&cert_path, &key_path).await
}

/// True if the cert file is older than (validity - threshold) days.
fn expiring_soon(cert_path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(cert_path) else { return true };
    let Ok(modified) = meta.modified() else { return true };
    let age_secs = SystemTime::now()
        .duration_since(modified)
        .unwrap_or_default()
        .as_secs();
    age_secs > (VALIDITY_DAYS - RENEW_THRESHOLD_DAYS) * 86400
}

async fn generate_and_save(cert_path: &Path, key_path: &Path) -> Result<LocalTls, anyhow::Error> {
    tracing::info!("Generating new localhost TLS certificate");

    let (cert_pem, key_pem) = tokio::task::spawn_blocking(generate_cert)
        .await
        .map_err(|e| anyhow::anyhow!("TLS cert generation task panicked: {}", e))??;

    std::fs::write(cert_path, &cert_pem)?;
    std::fs::write(key_path, &key_pem)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(key_path, std::fs::Permissions::from_mode(0o600))?;
    }

    let server_config = build_server_config(&cert_pem, &key_pem)?;
    tracing::info!("Generated and saved new localhost TLS certificate");

    Ok(LocalTls { cert_pem, server_config })
}

/// An HTTP client for talking to a NetStacks agent, which serves a
/// self-signed certificate. It trusts exactly that certificate and nothing
/// else — certificate checking is never switched off.
pub fn pinned_client(cert_pem: &str, timeout: std::time::Duration) -> Result<reqwest::Client, anyhow::Error> {
    if rustls_pemfile::certs(&mut cert_pem.as_bytes()).next().and_then(|c| c.ok()).is_none() {
        anyhow::bail!("No certificate found in PEM");
    }
    let cert = reqwest::Certificate::from_pem(cert_pem.as_bytes())?;
    Ok(reqwest::Client::builder()
        .tls_built_in_root_certs(false)
        .add_root_certificate(cert)
        .timeout(timeout)
        .build()?)
}

/// The PEM of this machine's agent certificate, if one has been generated.
pub fn local_cert_pem() -> Option<String> {
    std::fs::read_to_string(data_dir().join(CERT_FILE)).ok()
}

fn build_server_config(cert_pem: &str, key_pem: &str) -> Result<Arc<ServerConfig>, anyhow::Error> {
    let certs: Vec<CertificateDer<'static>> = rustls_pemfile::certs(&mut cert_pem.as_bytes())
        .collect::<Result<Vec<_>, _>>()?;

    let key: PrivateKeyDer<'static> = rustls_pemfile::private_key(&mut key_pem.as_bytes())?
        .ok_or_else(|| anyhow::anyhow!("No private key found in PEM"))?;

    let config = ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(certs, key)?;

    Ok(Arc::new(config))
}

/// Generate a self-signed TLS certificate for localhost + 127.0.0.1.
fn generate_cert() -> Result<(String, String), anyhow::Error> {
    let not_after = rcgen::date_time_ymd(
        (1970 + SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() / 31_557_600 + 10) as i32,
        1,
        1,
    );

    let mut params = CertificateParams::new(vec!["localhost".to_string()])?;
    params.subject_alt_names.push(SanType::IpAddress(IpAddr::V4(Ipv4Addr::LOCALHOST)));

    params.not_after = not_after;

    let mut dn = DistinguishedName::new();
    dn.push(DnType::CommonName, "NetStacks Local Agent");
    params.distinguished_name = dn;

    let key_pair = KeyPair::generate()?;
    let cert = params.self_signed(&key_pair)?;

    Ok((cert.pem(), key_pair.serialize_pem()))
}


#[cfg(test)]
mod pinning_tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// A one-request HTTPS server presenting `cert_pem`; returns its port.
    async fn serve_once(cert_pem: &str, key_pem: &str) -> u16 {
        let _ = tokio_rustls::rustls::crypto::ring::default_provider().install_default();
        let acceptor = tokio_rustls::TlsAcceptor::from(build_server_config(cert_pem, key_pem).unwrap());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((sock, _)) = listener.accept().await {
                let acceptor = acceptor.clone();
                tokio::spawn(async move {
                    if let Ok(mut tls) = acceptor.accept(sock).await {
                        let mut buf = [0u8; 2048];
                        let _ = tls.read(&mut buf).await;
                        let _ = tls
                            .write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\nok")
                            .await;
                        let _ = tls.shutdown().await;
                    }
                });
            }
        });
        port
    }

    #[tokio::test]
    async fn a_pinned_client_trusts_only_the_agent_certificate_it_was_given() {
        let (cert, key) = generate_cert().unwrap();
        let (other_cert, _) = generate_cert().unwrap();
        let port = serve_once(&cert, &key).await;
        let url = format!("https://127.0.0.1:{}/api/health", port);
        let timeout = std::time::Duration::from_secs(5);

        let ok = pinned_client(&cert, timeout).unwrap().get(&url).send().await;
        assert!(ok.is_ok_and(|r| r.status().is_success()), "the agent's own certificate must be accepted");

        let wrong = pinned_client(&other_cert, timeout).unwrap().get(&url).send().await;
        assert!(wrong.is_err(), "a server presenting a different certificate must be refused");

        // Public roots are not trusted either: only the pinned certificate is.
        let default_client = reqwest::Client::builder().timeout(timeout).build().unwrap();
        assert!(default_client.get(&url).send().await.is_err());

        assert!(pinned_client("not a certificate", timeout).is_err());
    }
}
