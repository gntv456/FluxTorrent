//! LLM 调用共享实现（2027-01-01 路 B「管理端点直连」，2027-01-02 起接入
//! 后台可配置）。管理后台 AI 助手共用的 chat 实现（async 版）。
//!
//! 与适配器侧的 blocking 版（adapter_host_llm.rs，wasm 沙箱在
//! spawn_blocking 上下文里只能用同步客户端）同一套边界：
//!   * 配置（仅本模块，即管理端 AI 助手）：**设置中心（site_settings
//!     「AI 助手」分区）非空优先，环境变量兜底**——`LLM_BASE_URL` +
//!     `LLM_API_KEY` 任一缺失 ⇒ 未配置（明确报错，不留半可用态）；
//!     `LLM_ROUTE` 可选，四处全空回落缺省路由。适配器侧 `host.llm_chat`
//!     （adapter_host_llm.rs）仍只读环境变量，不受设置中心影响；
//!   * OpenAI 兼容 `chat/completions`，非流式只取 choices[0].content；
//!   * 禁跟随重定向：既防白名单域 302 跳内网，也不让 bearer key 跟着
//!     跳到别的 host（与 adapter_call.rs 的 P2 审计同一条纪律）；
//!   * 90s 超时（生成比数据源抓取慢）。
//!
//! 边界立场（承 adapter_host_llm.rs 注释）：LLM 只在两个有权限闸的
//! 位置出现——wasm 适配器（能力声明白名单）与管理端点（staff 门卫），
//! 不进核心业务、不开能直连 PG 的新口子。取数走 repo
//! （repo::admin_ai::llm_settings），本文件保持 DB-free。

use crate::errors::{DomainError, DomainResult};

/// 一次 AI 调用的接入配置（组装完成后不可变）。
pub struct Config {
    pub base_url: String,
    pub api_key: String,
    pub route: String,
}

impl Config {
    /// 组装生效配置：**后台存储值非空优先，env 兜底**。
    /// base_url 与 api_key 任一缺失 ⇒ None（未配置）。
    pub fn assemble(
        db: crate::repo::admin_ai::StoredLlmSettings,
    ) -> Option<Self> {
        Self::assemble_with(db, |k| std::env::var(k).ok())
    }

    /// 同 assemble，但环境变量来源由调用方注入——测试不改进程环境
    /// （`adapter_host_llm` 的用例会读同一组 `LLM_*`，避免竞态）。
    fn assemble_with(
        db: crate::repo::admin_ai::StoredLlmSettings,
        env: impl Fn(&str) -> Option<String>,
    ) -> Option<Self> {
        let pick = |db_value: &str, env_key: &str| {
            let trimmed = db_value.trim();
            if !trimmed.is_empty() {
                trimmed.to_string()
            } else {
                env(env_key).unwrap_or_default().trim().to_string()
            }
        };
        let cfg = Self {
            base_url: pick(&db.base_url, "LLM_BASE_URL"),
            api_key: pick(&db.api_key, "LLM_API_KEY"),
            route: pick(&db.route, "LLM_ROUTE"),
        };
        if cfg.base_url_non_empty() && cfg.api_key_non_empty() {
            // route 三处（DB/env）都空时回落缺省路由——空 model 发上游必 400
            let mut cfg = cfg;
            if cfg.route.trim().is_empty() {
                cfg.route = "openai/gpt-4o-mini".into();
            }
            return Some(cfg);
        }
        None
    }

    fn base_url_non_empty(&self) -> bool {
        !self.base_url.trim().is_empty()
    }

    fn api_key_non_empty(&self) -> bool {
        !self.api_key.trim().is_empty()
    }
}

/// 未配置文案（面板直接展示；同时给出设置中心与环境变量两条路径）。
pub fn config_missing() -> DomainError {
    DomainError::Validation(
        "AI 未配置：请到 设置中心 → AI 助手 填写接入信息；\
或在环境变量设置 LLM_BASE_URL / LLM_API_KEY"
            .into(),
    )
}

/// 调 OpenAI 兼容 chat/completions，返回 assistant 文本。
/// 上游失败统一记日志并回「LLM 调用失败」可读文案（管理面板直接展示，
/// 不冒成哑的「内部错误」——staff 需要能自己判断是站点坏了还是配置错了）。
pub async fn chat(
    cfg: &Config,
    prompt: &str,
    max_tokens: u32,
) -> DomainResult<String> {
    let url = format!(
        "{}/chat/completions",
        cfg.base_url.trim_end_matches('/')
    );
    let body = serde_json::json!({
        "model": cfg.route,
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
        .bearer_auth(&cfg.api_key)
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await;
    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            tracing::error!(error = ?e, "admin ai: upstream unreachable");
            return Err(DomainError::Validation(
                "LLM 调用失败：上游不可达（检查接入地址）".into(),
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo::admin_ai::StoredLlmSettings;

    fn stored(b: &str, k: &str, r: &str) -> StoredLlmSettings {
        StoredLlmSettings {
            base_url: b.into(),
            api_key: k.into(),
            route: r.into(),
        }
    }

    /// 环境变量由闭包注入，不改进程环境（避免与 adapter_host_llm 用例竞态）。
    #[test]
    fn assemble_db_first_env_fallback_and_route_default() {
        let none = |_: &str| None;
        // 四处全空 ⇒ 未配置
        assert!(Config::assemble_with(stored("", "", ""), none).is_none());
        // 只有一半 ⇒ 未配置（不留半可用态）
        assert!(Config::assemble_with(
            stored("http://x/v1", "", ""),
            none
        )
        .is_none());
        assert!(Config::assemble_with(stored("", "k", ""), none).is_none());
        // env 兜底 + route 全空回落缺省
        let env = |k: &str| match k {
            "LLM_BASE_URL" => Some("http://env/v1".to_string()),
            "LLM_API_KEY" => Some("env-key".to_string()),
            _ => None,
        };
        let cfg = Config::assemble_with(stored("", "", ""), env).unwrap();
        assert_eq!(cfg.base_url, "http://env/v1");
        assert_eq!(cfg.api_key, "env-key");
        assert_eq!(cfg.route, "openai/gpt-4o-mini");
        // DB 非空优先于 env
        let cfg = Config::assemble_with(
            stored(
                "http://db/v1",
                "db-key",
                "anthropic/claude-sonnet",
            ),
            env,
        )
        .unwrap();
        assert_eq!(cfg.base_url, "http://db/v1");
        assert_eq!(cfg.api_key, "db-key");
        assert_eq!(cfg.route, "anthropic/claude-sonnet");
    }
}
