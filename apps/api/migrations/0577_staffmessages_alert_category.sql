-- 0577: staffmessages.alert_category —— 系统告警分类（IA v2.2，2026-12-22）
--
-- 背景：`permission` 不是类别。两站线上 `cheater` 一个值同时装了反作弊
-- （作弊累进 / 风险档位 / 申诉复核 / 黑白名单）、流量审计（差额 / Ratio
-- Watch）、系统运维（announce 死信）三种性质的告警——值班员无法按类
-- 筛，「档位变化」和「DLQ 积压」同权重混排，真信号被淹。
--
-- 做法：分类落在本表一列，由 **触发器** 在 INSERT / UPDATE(permission,
-- subject) 时统一派生——应用层（worker staff_alert / api 的 4 个 INSERT
-- 口）**不写该列**，规则只有一个来源（站长拍板条件：分类写入必须同源，
-- 不能只回填一次）。改规则 = 改 flux_alert_category 函数（CREATE OR
-- REPLACE，不动本文件——本文件入库后由 migrations_frozen_guard 冻结）。
--
-- 规则表（2026-12-22 三库实测 subject 全集，共 11 形态 + 代码里 2 个暂无
-- 行的写入点；按**稳定前缀 / permission** 匹配，不匹配易变文案尾段）：
--   cheat     作弊事件累进告警 / 风险评分档位变化 / 作弊申诉待复核… /
--             客户端黑白名单自动告警
--   traffic   流量差额审计告警 / Ratio Watch 到期处置
--   infra     announce 死信队列积压告警 / 邮件死信告警（staff_panel）
--   torrent   permission='torrent'（自动审种：队列健康提醒）
--   security  permission='security'（泄露事件确认…）
--   other     兜底（新 subject 未登记时落这里——验收打印 other 占比，
--            不为 0 即提醒补规则）
--
-- 用户来信（permission IS NULL）统一 'consult'，列表读侧不按它筛，仅为
-- NOT NULL 约束服务。
--
-- 索引：告警面列表「按类 × 待处理」的过滤路径 (permission, alert_category,
-- answered, id DESC)，与 /staffmessages?alerts=1&cat= 的 WHERE 同序。

CREATE OR REPLACE FUNCTION flux_alert_category(
    p_permission text,
    p_subject text
) RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_permission IS NULL THEN 'consult'
        WHEN p_permission = 'torrent' THEN 'torrent'
        WHEN p_permission = 'security' THEN 'security'
        WHEN p_subject LIKE '作弊事件累进告警%' THEN 'cheat'
        WHEN p_subject LIKE '风险评分档位变化%' THEN 'cheat'
        WHEN p_subject LIKE '作弊申诉待复核%' THEN 'cheat'
        WHEN p_subject LIKE '客户端黑白名单自动告警%' THEN 'cheat'
        WHEN p_subject LIKE '流量差额审计告警%' THEN 'traffic'
        WHEN p_subject LIKE 'Ratio Watch 到期处置%' THEN 'traffic'
        WHEN p_subject LIKE 'announce 死信队列积压告警%' THEN 'infra'
        WHEN p_subject LIKE '邮件死信告警%' THEN 'infra'
        ELSE 'other'
    END
$$;

ALTER TABLE staffmessages
    ADD COLUMN IF NOT EXISTS alert_category text NOT NULL DEFAULT 'other';

-- 回填（幂等）：触发器建好后 INSERT/UPDATE 都自动算，这里只补存量
UPDATE staffmessages
   SET alert_category = flux_alert_category(permission, subject)
 WHERE alert_category IS DISTINCT FROM flux_alert_category(permission, subject);

-- 写入同源：任何 INSERT、以及改 permission / subject / alert_category 的
-- UPDATE 都重算——应用层即便显式写 alert_category 也会被覆盖（规则单一
-- 来源；2026-12-22 本地 DB 断言抓到：只声明 UPDATE OF permission, subject
-- 时，显式改 alert_category 不触发，会留下绕过规则的值）。
CREATE OR REPLACE FUNCTION flux_staffmsg_alert_category_trg()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.alert_category := flux_alert_category(NEW.permission, NEW.subject);
    RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_staffmessages_alert_category ON staffmessages;
CREATE TRIGGER trg_staffmessages_alert_category
    BEFORE INSERT OR UPDATE OF permission, subject, alert_category
    ON staffmessages
    FOR EACH ROW
    EXECUTE FUNCTION flux_staffmsg_alert_category_trg();

DROP INDEX IF EXISTS idx_staffmessages_alert_category;
CREATE INDEX idx_staffmessages_alert_category
    ON staffmessages (permission, alert_category, answered, id DESC)
 WHERE permission IS NOT NULL;
