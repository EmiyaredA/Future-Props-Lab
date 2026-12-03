import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { CustomSelect } from "@shared/ui/CustomSelect";
import type { ScriptEpisode, ScriptGroup, ScriptScene } from "./api";

export function ScriptDeletionDialog({
  deleteEpisode,
  deleteGroup,
  deleteScene,
  isShot,
  isGroup,
  deleteDestination,
  onDestination,
  busy,
  readOnly,
  onCancel,
  onConfirm,
}: {
  deleteEpisode?: ScriptEpisode;
  deleteGroup?: ScriptGroup;
  deleteScene?: ScriptScene;
  isShot: boolean;
  isGroup: boolean;
  deleteDestination: string;
  onDestination: (id: string) => void;
  busy: boolean;
  readOnly: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmDialog
      open={Boolean(deleteEpisode)}
      title={`删除${isShot ? "镜头" : isGroup ? "场景" : "整集"}“${deleteScene?.title ?? deleteGroup?.title ?? deleteEpisode?.title ?? ""}”？`}
      description={
        <>
          {!isShot && !isGroup && (
            <p>
              将删除本集及其全部{" "}
              {deleteEpisode?.scenes.reduce((n, g) => n + g.shots.length, 0) ??
                0}{" "}
              个镜头。
            </p>
          )}
          {deleteGroup && !isShot && deleteGroup.shots.length > 0 && (
            <label>
              先将 {deleteGroup.shots.length} 个镜头移动到
              <CustomSelect
                ariaLabel="删除场景前移动镜头"
                value={deleteDestination}
                onChange={onDestination}
                options={[
                  { value: "", label: "请选择接收场景" },
                  ...(deleteEpisode?.scenes
                    .filter((g) => g.id !== deleteGroup.id)
                    .map((g) => ({ value: g.id, label: g.title })) ?? []),
                ]}
              />
              {deleteEpisode?.scenes.length === 1 && (
                <p>请先新建一个接收场景。</p>
              )}
            </label>
          )}
          <p>
            确认后从当前草稿移除，保存剧本后生效。已关联的分镜和素材会保留。
          </p>
        </>
      }
      confirmLabel="删除"
      confirmDisabled={
        busy ||
        readOnly ||
        Boolean(
          deleteGroup &&
          !isShot &&
          deleteGroup.shots.length &&
          !deleteDestination,
        )
      }
      onCancel={() => onCancel()}
      onConfirm={onConfirm}
    />
  );
}
