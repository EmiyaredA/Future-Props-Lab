import type { ScriptMention } from "./scriptMentions";
export type MentionValue = { text: string; mentions: ScriptMention[] };
export function readMentionDOM(root: Node): MentionValue {
  let text = "";
  const mentions: ScriptMention[] = [];
  function visit(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? "";
      return;
    }
    if (!(node instanceof Element) && node !== root) return;
    if (node instanceof HTMLElement && node.dataset.settingId) {
      const title = node.dataset.title ?? "";
      mentions.push({
        setting_id: node.dataset.settingId,
        start: text.length,
        end: text.length + title.length,
      });
      text += title;
      return;
    }
    if (node instanceof Element && node.tagName === "BR") {
      text += "\n";
      return;
    }
    if (
      node !== root &&
      node instanceof Element &&
      /^(DIV|P)$/.test(node.tagName) &&
      text &&
      !text.endsWith("\n")
    )
      text += "\n";
    node.childNodes.forEach(visit);
  }
  root.childNodes.forEach(visit);
  return { text, mentions };
}
export function selectMentionRange(
  root: HTMLElement,
  start: number,
  end = start,
) {
  function endpoint(offset: number): { node: Node; offset: number } {
    let remaining = offset;
    let found: { node: Node; offset: number } | undefined;
    function visit(node: Node) {
      if (found) return;
      if (node instanceof HTMLElement && node.dataset.settingId) {
        const length = (node.dataset.title ?? "").length;
        if (remaining <= length) {
          const siblings = Array.from(node.parentNode!.childNodes);
          found = {
            node: node.parentNode!,
            offset: siblings.indexOf(node) + (remaining > 0 ? 1 : 0),
          };
        } else remaining -= length;
      } else if (node.nodeType === Node.TEXT_NODE) {
        const length = node.textContent?.length ?? 0;
        if (remaining <= length) found = { node, offset: remaining };
        else remaining -= length;
      } else node.childNodes.forEach(visit);
    }
    root.childNodes.forEach(visit);
    return found ?? { node: root, offset: root.childNodes.length };
  }
  const range = document.createRange();
  const a = endpoint(start),
    b = endpoint(end);
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  root.focus();
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
