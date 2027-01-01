-- 0588_site_group_order_ai.sql
-- AI 助手分区（0587）排到支付网关之后。
--
-- 存量站的 settings_group_order 是显式落库的（0034 播种 / 0437 重写），
-- schema 的 DEFAULT_GROUP_ORDER 只在值缺失时生效——不补这一刀，新分区会
-- 按发现顺序落到末尾（misc 之后）。只在现值含 payment 且不含 ai 时插入；
-- 站长自定义过的其余顺序原样保留（无 payment 的站不动，ai 仍排末尾）。

UPDATE site_settings
   SET value = regexp_replace(
         value, '(^|,)payment(,|$)', '\1payment,ai\2', ''
       )
 WHERE name = 'settings_group_order'
   AND value !~ '(^|,)ai(,|$)'
   AND value ~ '(^|,)payment(,|$)';
