import { CustomSelect } from "@shared/ui/CustomSelect";
import { ChevronRight, Clapperboard, X } from "lucide-react";
import type { Shot } from "../storyboard/api";
import { locateExcerpt } from "../storyboard/scriptSource";
import type { ScriptScene } from "./api";

export function ScriptLinkedShots({
  linksOpen,
  onClose,
  readOnly,
  scene,
  range,
  target,
  onTarget,
  shots,
  busy,
  onLink,
  failed,
  onRetry,
  related,
  onOpen,
  overview,
}: {
  linksOpen: boolean;
  onClose: () => void;
  readOnly: boolean;
  scene?: ScriptScene;
  range?: { start: number; end: number } | null;
  target: string;
  onTarget: (value: string) => void;
  shots?: Shot[];
  busy: boolean;
  onLink: () => void;
  failed: boolean;
  onRetry: () => void;
  related: Shot[];
  onOpen: (id: string) => void;
  overview: boolean;
}) {
  return (
    <aside
      className="script-linked-shots"
      aria-label="剧本关联镜头"
      hidden={!linksOpen}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <header className="script-linked-heading">
        <h2>
          <Clapperboard size={16} aria-hidden />
          关联分镜 <small>{related.length}</small>
        </h2>
        <button
          className="creative-quiet script-linked-close"
          aria-label="关闭关联分镜"
          onClick={() => onClose()}
        >
          <X size={16} />
        </button>
      </header>
      {!readOnly && scene && (
        <section className="script-link-selection" aria-label="选段关联镜头">
          <h3>选段关联镜头</h3>
          <blockquote className={range ? "has-selection" : ""}>
            {(range && scene?.text.slice(range.start, range.end)) ||
              (scene
                ? "在正文中选中动作或对白"
                : "先选择分镜，再在正文中选取片段")}
          </blockquote>
          <CustomSelect
            ariaLabel="选段关联目标"
            value={target}
            onChange={onTarget}
            options={[
              { value: "", label: "新建镜头" },
              ...(shots ?? []).map((shot) => ({
                value: shot.id,
                label: shot.title,
              })),
            ]}
          />
          <button
            className="creative-primary script-link-submit"
            disabled={busy || !range || range.end <= range.start || !shots}
            onClick={onLink}
          >
            {target ? "关联到镜头" : "从选段新建镜头"}
          </button>
        </section>
      )}
      {failed && (
        <p role="alert">
          关联分镜读取失败
          <button onClick={() => void onRetry()}>重试</button>
        </p>
      )}
      <div className="script-linked-list">
        {related.map((shot) => (
          <article key={shot.id}>
            <button aria-label={shot.title} onClick={() => onOpen(shot.id)}>
              <span className="script-linked-number">
                {String((shots?.indexOf(shot) ?? 0) + 1).padStart(2, "0")}
              </span>
              <span className="script-linked-copy">
                <strong>{shot.title}</strong>
                <span>
                  {shot.source?.excerpt || shot.description || "已关联本分镜"}
                </span>
              </span>
              <ChevronRight size={14} aria-hidden />
            </button>
            {shot.source?.excerpt &&
              scene &&
              !locateExcerpt(scene.text, shot.source) && (
                <small>原文已变化，保留了关联时的选段</small>
              )}
          </article>
        ))}
        {!related.length && !failed && (
          <p className="script-linked-empty">
            {scene
              ? "本分镜还没有关联分镜"
              : overview
                ? "本集还没有关联制作"
                : "选择分镜后查看关联分镜"}
          </p>
        )}
      </div>
    </aside>
  );
}
