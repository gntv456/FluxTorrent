use crate::errors::{DomainError, DomainResult};
use url::{Host, Url};

// 下载和磁力链接会在基址后拼接 /announce/{passkey}。
pub(super) fn valid_base(raw: &str) -> bool {
    let Ok(url) = Url::parse(raw) else {
        return false;
    };
    if !matches!(url.scheme(), "http" | "https")
        || !raw.split_once("://").is_some_and(|(s, rest)| {
            s.eq_ignore_ascii_case(url.scheme()) && !rest.starts_with('/')
        })
        || raw.contains(['\\', ' ', '\r', '\n', '\t'])
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.port() == Some(0)
    {
        return false;
    }
    match url.host() {
        Some(Host::Domain(name)) => {
            let host = name.trim_end_matches('.');
            !host.is_empty()
                && host != "localhost"
                && !host.ends_with(".localhost")
        }
        Some(Host::Ipv4(ip)) => !ip.is_loopback() && !ip.is_unspecified(),
        Some(Host::Ipv6(ip)) => match ip.to_ipv4_mapped() {
            Some(v4) => !v4.is_loopback() && !v4.is_unspecified(),
            None => !ip.is_loopback() && !ip.is_unspecified(),
        },
        None => false,
    }
}

pub(super) fn check(announce: &str, preset: &str) -> DomainResult<()> {
    if !announce.trim().is_empty() && !valid_base(announce.trim()) {
        return Err(DomainError::Validation(
            "请填写有效的 Tracker 公网 HTTP(S) 基址，不能使用本机地址、账号、查询参数或片段"
                .into(),
        ));
    }
    if !matches!(preset, "" | "strict" | "lenient") {
        return Err(DomainError::Validation(
            "onboarding_preset 仅支持 strict / lenient".into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::check;

    #[test]
    fn reject_invalid_settings_before_purge() {
        for address in [
            "tracker.example.org",
            "http:tracker",
            "https://LOCALHOST.:80",
            "https://127.0.0.2",
            "http://[::1]",
            "http://[::ffff:127.0.0.1]",
            "http://0.0.0.0",
            "http://[::]",
            "http://a.localhost",
            "https://tracker.example.org?test",
            "https://user:pw@example.org",
            "https://tracker.example.org#x",
            "https://example.org:0",
        ] {
            assert!(check(address, "").is_err(), "{address}");
        }
        assert!(check("", "invalid").is_err());
    }

    #[test]
    fn allow_skip_and_real_tracker_paths() {
        assert!(check(" ", "").is_ok());
        assert!(
            check(" https://my-localhost.org:443/prefix ", "strict").is_ok()
        );
        assert!(check("http://pt.example.org/announce", "lenient").is_ok());
    }
}
