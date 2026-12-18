# -*- coding: utf-8 -*-
"""闸门 GE：求字幕「验收/交付」的状态位不得先于动账（批一百七十四 P-412/P-411 家族）。

盯的形状（与 P-411 论坛悬赏同型）：
  · 旧 accept（POST /subtitles/requests/{id}/accept）：CAS `4→1` 先 autocommit，
    再逐个 `earn_spark` 分账——任一处失败这单已是「已验收」而池子里的魔力一分没出，
    重试撞 `status = 4` ⇒ 永久挡回；已发的人拿一半、没发的人永远拿不到。
  · 旧 fulfill（POST /subtitles/requests/{id}/fulfill，subtitle_workflow=0 老通道）：
    同一形状，CAS `0→1` 后整池结算。
  · 两处 free 联动（给种子挂限时免费）都是 `let _ =`：插失败＝承诺的免费凭空消失，
    界面却说结算完成（P-323 家族）。

判据（纯静态，不等部署）：
  GE1/GE2 两条通道的 CAS 必须落 `&mut *tx`，且同函数里有 `.begin()` / `.commit()`；
  GE3 结算核心必须是在事务里出账的 `settle_crew_tx(&mut tx`（旧的 `settle_crew(&db`
      形态一律算违例）；
  GE4 两条通道里不得再有 `let _ =` 包住 promotions 插入；
  GE5 commit 必须排在结算与 free 联动之后、audit 之前；
  GE6 承重自证：同一把尺喂「旧形状」合成码必须报出违例，喂现文件必须零违例；
  GE7 家族在册清单（只许缩不许长）：按**形状**普查「动账与改池分居两个
      autocommit」的求字幕口——P-414 收口 contribute（追投扣款与入池同事务、
      取消 `let _ =` 补偿退款）后应为空集；cancel 早在 P-406 已进事务，所以
      判据不能按 `SET status = 2` 这类标记找（会把修好的形状误算成待改项）。

用法：`PYTHONIOENCODING=utf-8 python -u scripts/pt_audit_ge_subreq_atomic.py`
"""
import io
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from pt_audit_lib import ok, summary  # noqa: E402

CLOSE = "apps/api/src/features/subtitles/http/subtitles_close.rs"
FULFILL = "apps/api/src/features/subtitles/http/subtitles_fulfill.rs"
CANCEL = "apps/api/src/features/subtitles/http/subtitles_cancel.rs"
CONTRIB = "apps/api/src/features/subtitles/http/subtitles_requests.rs"

# 旧形状（修前字面码，注释另写）——只用于 GE6 承重自证
OLD_ACCEPT = r"""
    let row: Option<AcceptRow> = sqlx::query_as(
        "SELECT user_id, bounty, COALESCE(claimed_by, user_id), crew FROM \
         subtitle_requests WHERE id = $1 AND status = 4",
    )
    .bind(rid)
    .fetch_optional(&state.repo.db)
    .await?;
    let n = sqlx::query("UPDATE subtitle_requests SET status = 1, paid_at = \
         now() WHERE id = $1 AND status = 4")
    .bind(rid)
    .execute(&state.repo.db)
    .await?
    .rows_affected();
    let mut paid = settle_crew(&state.repo.db, rid, bounty, claimer, &crew)
        .await?;
    let _ = sqlx::query("INSERT INTO promotions (scope, torrent_id, kind) \
         VALUES ('torrent', $1, 'free', 'subtitle')")
    .execute(&state.repo.db)
    .await;
"""
OLD_FULFILL = r"""
    let row: Option<FulfillRow> = sqlx::query_as::<_, FulfillRow>(
        "UPDATE subtitle_requests SET status = 1, paid_at = now() WHERE id \
         = $1 AND status = 0 RETURNING bounty, crew")
    .bind(rid)
    .fetch_optional(&state.repo.db)
    .await?;
    let mut paid = super::subtitles_close::settle_crew(
        &state.repo.db, rid, bounty, auth.id, &crew).await?;
"""


def rd(rel):
    return io.open(os.path.join(ROOT, rel), encoding="utf-8",
                   errors="replace").read()


def strip(src):
    """剥 // 与 /// 行：注释里满是 `let _ =`、`earn_spark` 这些字面词，
    不剥就是判据自己造红（也就能自己造白）。"""
    return "\n".join(
        ln for ln in src.split("\n") if not ln.strip().startswith("//"))


def body_of(src, name):
    """取 `fn name` 的函数体：从签名到下一个 handler/文档/函数边界。

    可见性不写死：2026-12-18 模块化重组把这些 fn 从 `pub(super)` 放宽到
    `pub(crate)`（父模块换了，`super` 的含义跟着变）。判据盯的是事务形状，
    不是可见性写法——按字面量找 `pub(super) async fn` 会在这类纯可见性改动后
    `substring not found` 整条崩掉。
    """
    m = re.search(r"\n(?:pub(?:\((?:super|crate)\))?\s+)?async fn %s\b"
                  % re.escape(name), src)
    if not m:
        raise SystemExit("找不到 fn %s（改名/搬家了？先更新本闸门的路径）" % name)
    i = m.start() + 1
    ends = [src.find(s, i) for s in ("\n#[post(", "\n/// ", "\nasync fn")]
    ends += [x.start() + 1 for x in
             re.finditer(r"\npub(?:\((?:super|crate)\))?\s+async fn \w+", src)
             if x.start() + 1 > i]
    ends = [e for e in ends if e > i]
    return src[i:min(ends)] if ends else src[i:]


def violations(body, cas):
    bad = []
    if ".begin()" not in body:
        bad.append("无事务")
    i = body.find(cas)
    if i < 0:
        bad.append("找不到 CAS")
    else:
        seg = body[i:i + 900]
        m = re.search(
            r"fetch_optional\(\s*([^)]*)\)|execute\(\s*([^)]*)\)", seg)
        dest = (m and (m.group(1) or m.group(2)) or "?").strip()
        if "tx" not in dest:
            bad.append("CAS 落 %s" % dest)
    if "settle_crew_tx(" not in body or "&mut tx" not in body:
        bad.append("结算未走 tx")
    j = body.find("settle_crew_tx(")
    k = body.find(".commit()")
    if k < 0 or (j >= 0 and k < j):
        bad.append("commit 位置不对")
    if re.search(r"let _ =\s*sqlx::query", body):
        bad.append("吞失败写库")
    if re.search(r"settle_crew\(&", body):
        bad.append("旧 settle_crew 调用")
    return bad


cs = strip(rd(CLOSE))
fs = strip(rd(FULFILL))
acc = body_of(cs, "subtitle_request_accept")
ful = body_of(fs, "subtitle_request_fulfill")
va = violations(acc, "UPDATE subtitle_requests SET status = 1")
vf = violations(fs, "UPDATE subtitle_requests SET status = 1")

ok("GE1 accept CAS 落 tx", "CAS" not in " ".join(va) and ".begin()" in acc,
   "违例=%s" % (va,))
ok("GE2 fulfill CAS 落 tx", ".begin()" in ful and "CAS 落" not in " ".join(vf),
   "违例=%s" % (vf,))
ok("GE3 两条通道都用 settle_crew_tx(&mut tx",
   "settle_crew_tx(" in acc and "settle_crew_tx(" in ful
   and not re.search(r"settle_crew\(&", cs + fs), "旧签名残留=0")
ok("GE4 free 联动不再 let _ =", "吞失败写库" not in va and "吞失败写库" not in vf,
   "accept/fulfill 的 promotions 插入都判 map_err")
ok("GE5 commit 排在结算之后", "commit 位置不对" not in va + vf,
   "两处都先结算后提交")
oa = violations(OLD_ACCEPT, "UPDATE subtitle_requests SET status = 1")
of = violations(OLD_FULFILL, "UPDATE subtitle_requests SET status = 1")
ok("GE6 承重：旧形状被抓", len(oa) >= 3 and len(of) >= 2,
   "旧 accept=%s 旧 fulfill=%s" % (oa, of))
ok("GE6b 现文件零违例（同一把尺）", va == [] and vf == [],
   "accept=%s fulfill=%s" % (va, vf))

# 家族在册清单（只许缩不许长）：仍是「动账与改池分在两个 autocommit」的求字幕口。
# 判据必须按**形状**而不是按标记：`SET status = 2` 这类字面在已经收口的 cancel 里
# 照样存在（它现在走事务），拿它当违例证据会把「刚改好的形状」算成待改项。
OLD_CONTRIB = r"""
    let cur: serde_json::Value = sqlx::query_scalar(
        "SELECT contributors FROM subtitle_requests WHERE id = $1")
    .bind(rid)
    .fetch_optional(&state.repo.db)
    .await?;
    let idem = format!("sub-req-contrib:{}:{}:{}", auth.id, rid, seq);
    if matches!(spend_spark(&state.repo.db, auth.id, body.amount,
        "subtitle_request", &idem, "subtitle_request", rid).await?,
        crate::economy_http::SpendOutcome::Replayed) {
        return Err(DomainError::Validation("重复提交".into()));
    }
    let bounty: Option<i64> = sqlx::query_scalar(
        "UPDATE subtitle_requests SET bounty = bounty + $2 WHERE id = $1")
    .bind(rid)
    .fetch_optional(&state.repo.db)
    .await?;
    let Some(bounty) = bounty else {
        let _ = crate::economy_http::earn_spark(&state.repo.db, auth.id,
            body.amount, "subtitle_request_refund", &format!("{idem}:refund"))
            .await;
        return Err(DomainError::NotFound(rid));
    };
"""


def unatomic(body):
    """返回该 handler 里仍存在的「动账与改池分居两个 autocommit」违例名。"""
    bad = []
    if re.search(r"let _ = (crate::economy_http::)?earn_spark", body):
        bad.append("补偿退款被 let _ = 吞掉")
    i = body.find("spend_spark")
    j = body.find("UPDATE subtitle_requests SET bounty")
    if i >= 0 and j >= 0 and "&state.repo.db" in body[i:i + 220] \
            and "&state.repo.db" in body[j:j + 420]:
        bad.append("扣款与入池各自 autocommit")
    if body.count("spend_spark") and ".begin()" not in body \
            and "spend_spark_tx" not in body:
        bad.append("动账口不在事务里")
    return bad


SITES = {
    "contribute": ("subtitle_request_contribute", CONTRIB),
    "cancel": ("subtitle_request_cancel", CANCEL),
}
still = sorted(k for k, (m, rel) in SITES.items()
               if unatomic(body_of(strip(rd(rel)), m)))
ok("GE7 家族在册清单已清零", still == [], "在册=%s（长出新的就红）" % (still,))
oc = unatomic(OLD_CONTRIB)
ok("GE7b 承重：旧凑池形状被抓出 ≥2 处", len(oc) >= 2, "旧违例=%s" % (oc,))


summary()
