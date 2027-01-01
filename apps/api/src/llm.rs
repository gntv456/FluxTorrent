//! LLM 管理端直连（2027-01-01，路 B「管理端点直连」）：
//! 管理后台 AI 助手共用的 chat 实现（async 版）。
//!
//! 与适配器侧的 blocking 版（adapter_host_llm.rs，wasm 沙箱在
//! spawn_blocking 上下文里只能用同步客户端）同一套配置与边界：
//!   * `LLM_BASE_URL` + `LLM_API_KEY` 缺一 ⇒ 未配置（明确报错，不留
//!     半可用态——一个「配了 key 才能用」的能力比「明确不可用」更难排查）；
//!   * `LLM_ROUTE` 可选，缺省 `openai/gpt-4o-mini`（OpenAI 兼容中转
//!     普遍可用；route 形如 "anthropic/claude-sonnet"）；
//!   * OpenAI 兼容 `chat/completions`，非流式只取 choices[0].content；
//!   * 禁跟随重定向：既防白名单域 302 跳内网，也不让 bearer key 跟着
//!     跳到别的 host（与 adapter_call.rs 的 P2 审计同一条纪律）；
//!   * 90s 超时（生成比数据源抓取慢）。
//!
//! 边界立场（承 adapter_host_llm.rs 注释）：LLM 只在两个有权限闸的
//! 位置出现——wasm 适配器（能力声明白名单）与管理端点（staff 门卫），
//! 不进核心业务、不开能直连 PG 的新口子。

use crate::errors::{DomainError, DomainResult};

/// LLM 是否已在本站配置（启动期一次性读 env，避免每次调用查环境变量）。
pub fn configured() -> bool {
    static OK: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *OK.get_or_init(|| {
        std::env::var("LLM_BASE_URL").is_ok()
            && std::env::var("LLM_API_KEY").is_ok()
    })
}

/// 管理端默认路由：`LLM_ROUTE` 可覆盖。
pub fn route() -> String {
    static R: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    R.get_or_init(|| {
        std::env::var("LLM_ROUTE")
            .unwrap_or_else(|_| "openai/gpt-4o-mini".into())
    })
    .clone()
}

fn base_and_key() -> DomainResult<(String, String)> {
    let base = std::env::var("LLM_BASE_URL")
        .map_err(|_| config_missing())?;
    let key = std::env::var("LLM_API_KEY")
        .map_err(|_| config_missing())?;
    Ok((base.trim_end_matches('/').to_string(), key))
}

fn config_missing() -> DomainError {
    DomainError::Validation(
        "AI 未配置：需在环境变量设置 LLM_BASE_URL 与 LLM_API_KEY".into(),
    )
}

/// 调 OpenAI 兼容 chat/completions，返回 assistant 文本。
/// 上游失败统一记日志并回「LLM 调用失败」可读文案（管理面板直接展示，
/// 不冒成哑的「内部错误」——staff 需要能自己判断是站点坏了还是配置错了）。
pub async fn chat(
    route: &str,
    prompt: &str,
    max_tokens: u32,
) -> DomainResult<String> {
    if !configured() {
        return Err(config_missing());
    }
    let (base, key) = base_and_key()?;
    let url = format!("{base}/chat/completions");
    let body = serde_json::json!({
        "model": route,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": max_tokens,
        "stream": false,
    });
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| DomainError::Internal(e.into()))?;
    let resp = client
        .post(&url)
        .bearer_auth(&key)
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await;
    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            tracing::error!(error = ?e, "admin ai: upstream unreachable");
            return Err(DomainError::Validation(
                "LLM 调用失败：上游不可达（检查 LLM_BASE_URL）".into(),
            ));
        }
    };
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        tracing::error!(status = %status, "admin ai: upstream error");
        return Err(DomainError::Validation(format!(
            "LLM 调用失败：上游 HTTP {status}"
        )));
    }
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| {
        tracing::error!(error = ?e, "admin ai: upstream not json");
        DomainError::Validation("LLM 调用失败：上游返回非 JSON".into())
    })?;
    let content = v["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or_default()
        .trim()
        .to_string();
    if content.is_empty() {
        return Err(DomainError::Validation(
            "LLM 调用失败：上游返回空内容".into(),
        ));
    }
    Ok(content)
}
