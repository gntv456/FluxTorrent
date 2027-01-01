-- 0585: 磨砂玻璃不透明度下限（站点级，外观与主题）：品牌等主题自带
-- --glass-floor: 0.94 的可读性下限，会把站长调低的 glass_alpha 钳回 94%。
-- 新增设置让站长可下调该下限，卡片更透底图（配合 site_bg_clarity）。
-- 默认 94 = 现行主题下限；调低卡片更透，但正文对比度余量下降，站点自担。
INSERT INTO site_settings (name, value, grp) VALUES
  ('glass_floor', '94', 'appearance')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings_meta
  (name, type, label_zh, label_en, hint, unit, min, max, step, options,
   group_key)
VALUES
  ('glass_floor', 'number', '玻璃不透明度下限', 'Glass opacity floor',
   '卡片不透明度下限百分比（0~100）。主题默认 94 保证正文对比度；调低卡片'
   '更透底图，但文字对比度余量下降，建议不低于 75。需同时把磨砂不透明度'
   '调到不高于本值才会生效',
   '%', 0, 100, 1, NULL, 'appearance')
ON CONFLICT (name) DO NOTHING;