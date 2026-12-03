import type { ReactNode } from "react";
import { ArrowLeft, ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { BoardMenu } from "../board/BoardMenu";
import type { ScriptScene } from "./api";

export function ScriptShotEditor({
  scene,
  busy,
  readOnly,
  hasDraft,
  onBack,
  onChange,
  position,
  count,
  onOrder,
  onRetryCards,
  children,
}: {
  scene: ScriptScene;
  busy: boolean;
  readOnly: boolean;
  hasDraft: boolean;
  onBack: () => void;
  onChange: (patch: Partial<ScriptScene>) => void;
  position: number;
  count: number;
  onOrder: (delta: number) => void;
  onRetryCards?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="script-shot-editor" aria-label="镜头文稿">
      <div className="script-title-line">
        <button
          className="script-parent-back"
          disabled={busy}
          aria-label="返回场景"
          title="返回场景"
          onClick={onBack}
        >
          <ArrowLeft size={16} />
        </button>
        {readOnly ? (
          <h2>{scene.title}</h2>
        ) : (
          <input
            className="script-title"
            aria-label="镜头名称"
            value={scene.title}
            disabled={busy}
            maxLength={120}
            onChange={(event) => onChange({ title: event.target.value })}
          />
        )}
        {!readOnly && (
          <BoardMenu
            label="调整本镜头顺序"
            triggerIcon={<ArrowUpDown size={14} aria-hidden />}
            triggerClassName="script-sort-trigger"
            items={[-1, 1].map((delta) => ({
              label: delta < 0 ? "上移本镜头" : "下移本镜头",
              icon: delta < 0 ? <ArrowUp size={14} /> : <ArrowDown size={14} />,
              disabled:
                busy || position + delta < 0 || position + delta >= count,
              onSelect: () => onOrder(delta),
            }))}
          />
        )}
      </div>
      {readOnly ? (
        scene.heading ? (
          <p className="script-shot-heading">{scene.heading}</p>
        ) : null
      ) : (
        <input
          className="script-location"
          aria-label="场景信息"
          placeholder="室内 · 咖啡馆 · 夜"
          value={scene.heading ?? ""}
          disabled={busy}
          maxLength={240}
          onChange={(event) => onChange({ heading: event.target.value })}
        />
      )}
      {children}
      <footer className="script-block-footer">
        {scene.blocks.length} 个 Block · {scene.text.length.toLocaleString()} /
        12,000 字<span>{hasDraft ? "有未保存修改" : "已保存"}</span>
      </footer>
      {onRetryCards && (
        <p role="alert">
          素材读取失败<button onClick={onRetryCards}>重试</button>
        </p>
      )}
    </section>
  );
}
