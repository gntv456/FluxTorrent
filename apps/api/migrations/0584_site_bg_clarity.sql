-- 0584: 背景透出上限（站点级，外观与主题）：内容壳垫层 / 登录左栏纱的
-- 安全值 k 改由站长可调（--bg-k，base.css / layout.css 回退值仍为默认）。
-- 默认 3.5% = 现行可读性安全值；调高底图更清晰，极端黑白壁纸下文字对比度
-- 余量下降——壁纸门禁按默认值校验，调高站点自担余量（建议 ≤25）。
INSERT INTO site_settings (name, value, grp) VALUES
  ('site_bg_clarity', '3.5', 'appearance')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings_meta
  (name, type, label_zh, label_en, hint, unit, min, max, step, options,
   group_key)
VALUES
  ('site_bg_clarity', 'number', '背景透出上限', 'Wallpaper clarity cap',
   '底图透过内容壳与登录左栏纱的上限百分比（0.5~100）。默认 3.5 为可读性'
   '安全值；调高底图更清晰，但极端黑白壁纸下文字对比度余量下降，建议不超过 25',
   '%', 0.5, 100, 0.5, NULL, 'appearance')
ON CONFLICT (name) DO NOTHING;