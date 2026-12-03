import type { ScriptScene } from "./api";
export function textSettingIds(
  shot?: ScriptScene,
  range?: { start?: number | null; end?: number | null },
) {
  let offset = 0;
  const ids = new Set<string>();
  for (const block of shot?.blocks ?? []) {
    if (
      block.speaker_setting_id &&
      !(
        range?.start != null &&
        range.end != null &&
        (offset + block.text.length <= range.start || offset >= range.end)
      )
    )
      ids.add(block.speaker_setting_id);
    for (const mention of block.mentions ?? []) {
      if (
        range?.start != null &&
        range.end != null &&
        (offset + mention.end <= range.start ||
          offset + mention.start >= range.end)
      )
        continue;
      ids.add(mention.setting_id);
    }
    offset += block.text.length + block.separator.length;
  }
  return [...ids];
}
export function shotSettingIds(
  shot?: ScriptScene,
  range?: { start?: number | null; end?: number | null },
) {
  return textSettingIds(shot, range);
}
