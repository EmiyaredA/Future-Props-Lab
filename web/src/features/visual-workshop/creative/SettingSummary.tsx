import type { ProjectSetting } from "./projectSettingsApi";
import { settingLabels } from "./projectSettingsApi";
import { settingIcons } from "./settingIcons";

/** Summaries and production links follow references in the current text only. */

export function SettingSummary({
  items,
  heading = "关联项目设定",
}: {
  items: ProjectSetting[];
  heading?: string;
}) {
  if (!items.length) return null;
  return (
    <section className="shot-setting-summary" aria-label={heading}>
      <h3>{heading}</h3>
      {items.map((item) => {
        const Icon = settingIcons[item.kind];
        return (
          <div key={item.id} className="shot-setting-item">
            <Icon size={16} />
            <div>
              <strong>{item.title}</strong>
              <small>
                {settingLabels[item.kind]}
                {item.card_id ? " · 已关联设定卡" : ""}
              </small>
              {item.design && <p>{item.design}</p>}
            </div>
          </div>
        );
      })}
      <small>名称、描述来自当前项目设定。</small>
    </section>
  );
}
