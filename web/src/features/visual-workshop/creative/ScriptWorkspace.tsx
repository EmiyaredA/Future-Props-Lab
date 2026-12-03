import { apiErrorMessage } from "@platform/api/errors";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { useNavigationGuard } from "@shared/ui/navigationGuards";
import { TextInputDialog } from "@shared/ui/TextInputDialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronRight, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { VisualCanvasNode } from "../api";
import { BoardMenu } from "../board/BoardMenu";
import "../previs/previs.css";
import { visualWorkshopQueryKeys as keys } from "../queryKeys";
import { getStoryboard, saveStoryboard, type Shot } from "../storyboard/api";
import { locateExcerpt } from "../storyboard/scriptSource";
import { emptyShot } from "../storyboard/shotPlans";
import {
  getScript,
  listProjectCards,
  projectCardsKey,
  saveScript,
  scriptKey,
  type Script,
  type ScriptGroup,
  type ScriptScene,
  type ScriptSeed,
} from "./api";
import "./creative.css";
import {
  ProjectSettingEditor,
  type SettingEditorHandle,
} from "./ProjectSettings";
import { useProjectSettings } from "./projectSettingsQueries";
import "./script-blocks.css";
import "./script-editor.css";
import "./script-overview.css";
import { blocksText, newBlock } from "./scriptBlocks";
import { ScriptCardExtraction } from "./ScriptCardExtraction";
import {
  ScriptContentEditor,
  type ScriptXmlDraft,
} from "./ScriptContentEditor";
import { ScriptDeletionDialog } from "./ScriptDeletionDialog";
import { ScriptDocumentToolbar } from "./ScriptDocumentToolbar";
import { ScriptEpisodeOverview } from "./ScriptEpisodeOverview";
import { ScriptLinkedShots } from "./ScriptLinkedShots";
import { ScriptProjectResources } from "./ScriptProjectResources";
import { type ScriptResourceTab } from "./ScriptResourceTabs";
import { ScriptSceneOverview } from "./ScriptSceneOverview";
import { ScriptShotEditor } from "./ScriptShotEditor";
import { ScriptShotInspector } from "./ScriptShotInspector";
import { shotSettingIds } from "./settingReferences";

type Navigate = (action: () => void | Promise<void>) => void;

const exampleScene = {
  heading: "室内 · 咖啡馆 · 夜",
  text: [
    "中景，固定机位，约8秒。咖啡馆角落亮着暖灯，桌上放着两杯咖啡和一封尚未拆开的信。",
    "林舟将信封轻轻推向对面的苏晚。苏晚放下咖啡杯，抬眼看向他。",
    "林舟：这封信是今天下午收到的，你先看看。",
    "苏晚：寄信的人，有留下名字吗？",
    "声音：窗外细雨、杯子轻放在桌面的声音。",
  ].join("\n\n"),
};

function move<T>(
  items: T[],
  id: (item: T) => string,
  active: string,
  delta: number,
) {
  const from = items.findIndex((item) => id(item) === active);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= items.length) return items;
  const ordered = [...items];
  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
  return ordered;
}

export default function ScriptWorkspace({
  project,
  nodes = [],
  readOnly = false,
  activeWorkspace = true,
  renderHeader,
  onPrevis,
  onOpenNode,
  initialSceneId,
  initialSource,
  onStoryboard,
  onPrepareShot,
  beforeStoryboardSave,
}: {
  project: string;
  nodes?: VisualCanvasNode[];
  initialSceneId?: string;
  initialSource?: Shot["source"];
  onStoryboard?: (id?: string) => void;
  onPrepareShot?: (shot: Shot) => Promise<Shot>;
  beforeStoryboardSave?: () => Promise<unknown>;
  readOnly?: boolean;
  activeWorkspace?: boolean;
  renderHeader?: (
    busy: boolean,
    navigate: Navigate,
    dirty: boolean,
  ) => ReactNode;
  onPrevis?: (seed: ScriptSeed) => void;
  onOpenStage?: (id: string) => void;
  onOpenNode?: (id: string) => void;
}) {
  const client = useQueryClient();
  const projectSettings = useProjectSettings(project);
  const [settingId, setSettingId] = useState("");
  const [resourceTab, setResourceTab] = useState<ScriptResourceTab>("script");
  const settingEditor = useRef<SettingEditorHandle>(null);
  async function leaveSetting(action: () => void) {
    if (settingId && !(await settingEditor.current?.beforeLeave())) return;
    setSettingId("");
    setResourceTab("script");
    action();
  }
  function openSetting(id: string) {
    const open = () => {
      setSettingId(id);
      setResourceTab("settings");
    };
    if (settingId) void leaveSetting(open);
    else commit(open);
  }

  const key = scriptKey(project);
  const script = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getScript(project, signal),
  });
  const board = useQuery({
    queryKey: keys.storyboard(project),
    queryFn: ({ signal }) => getStoryboard(project, signal),
  });
  const cards = useQuery({
    queryKey: projectCardsKey(project),
    queryFn: ({ signal }) => listProjectCards(project, signal),
  });
  const workspace = useRef<HTMLElement>(null);
  const [selection, setSelection] = useState<{
    scene: string;
    start: number;
    end: number;
  }>();
  const [settingLocate, setSettingLocate] = useState<{
    scene: string;
    start: number;
    end: number;
  }>();
  const [linksOpen, setLinksOpen] = useState(false);
  const [target, setTarget] = useState("");
  const pendingShot = useRef<Shot | undefined>(undefined);
  const [draft, setDraft] = useState<Script>();
  const [xmlDrafts, setXmlDrafts] = useState<Record<string, ScriptXmlDraft>>(
    {},
  );
  const hasDraft = Boolean(draft) || Object.keys(xmlDrafts).length > 0;
  const current = draft ?? script.data;
  const [episodeId, setEpisodeId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [deleteDestination, setDeleteDestination] = useState("");
  const [overview, setOverview] = useState(!initialSceneId);
  const [sceneId, setSceneId] = useState(initialSceneId ?? "");
  useEffect(() => {
    if (initialSceneId) {
      setSceneId(initialSceneId);
      setEpisodeId("");
      setGroupId("");
      setOverview(false);
    }
  }, [initialSceneId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [extract, setExtract] = useState<ScriptSeed>();
  const [deleting, setDeleting] = useState<{
    episode: string;
    group?: string;
    scene?: string;
  }>();
  const [reloadOpen, setReloadOpen] = useState(false);
  const [renamingEpisode, setRenamingEpisode] = useState(false);
  const [editingGroup, setEditingGroup] = useState("");
  const flight = useRef(false);
  const leaving = useRef(false);
  const episode =
    current?.episodes.find((item) => item.id === episodeId) ??
    current?.episodes.find((item) =>
      item.scenes.some((group) =>
        group.shots.some((shot) => shot.id === sceneId),
      ),
    ) ??
    current?.episodes[0];
  const group =
    episode?.scenes.find((item) => item.id === groupId) ??
    episode?.scenes.find((item) =>
      item.shots.some((shot) => shot.id === sceneId),
    );
  const scene = overview
    ? undefined
    : group?.shots.find((item) => item.id === sceneId);
  function selectEntry(owner: string, group?: string, shot?: string) {
    if (settingId) {
      void leaveSetting(() => selectEntryNow(owner, group, shot));
      return;
    }
    selectEntryNow(owner, group, shot);
  }
  function selectEntryNow(owner: string, group?: string, shot?: string) {
    setResourceTab("script");
    setSettingLocate(undefined);
    setEpisodeId(owner);
    setGroupId(group ?? "");
    setSceneId(shot ?? "");
    setOverview(!shot);
    setSelection(undefined);
    setEditingGroup("");
    requestAnimationFrame(() => {
      const page =
        workspace.current?.querySelector<HTMLElement>(".creative-window");
      if (page) page.scrollTop = 0;
    });
  }
  function changeGroup(patch: Partial<ScriptGroup>) {
    if (episode && group)
      changeEpisode({
        scenes: episode.scenes.map((item) =>
          item.id === group.id ? { ...item, ...patch } : item,
        ),
      });
  }

  const activeScene = useRef(scene);
  activeScene.current = scene;
  useEffect(() => {
    const scene = activeScene.current;
    if (!scene || scene.id !== initialSceneId || !initialSource) return;
    const range = locateExcerpt(scene.text, initialSource);
    if (range) {
      setSelection({ scene: scene.id, ...range });
    }
  }, [scene?.id, initialSceneId, initialSource]);

  useEffect(() => {
    if (!hasDraft || !activeWorkspace) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!leaving.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasDraft, activeWorkspace]);

  function commit(action?: (saved?: Script) => void | Promise<void>) {
    if (flight.current) return;
    const invalid = Object.entries(xmlDrafts).find(([, value]) => value.error);
    if (invalid) {
      const shot = current?.episodes
        .flatMap((ep) => ep.scenes.flatMap((group) => group.shots))
        .find((shot) => shot.id === invalid[0]);
      setError(
        `镜头「${shot?.title ?? "未命名"}」的 XML 尚未同步，请先修正源码或还原为当前内容。`,
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    setError("");
    void (async () => {
      try {
        let saved = current;
        if (draft && !readOnly) {
          saved = await saveScript(project, draft);
          client.setQueryData(key, saved);
          setDraft(undefined);
        }
        setXmlDrafts({});
        leaving.current = true;
        try {
          if (!settingId || (await settingEditor.current?.beforeLeave()))
            await action?.(saved);
        } finally {
          leaving.current = false;
        }
      } catch (failure) {
        setError(apiErrorMessage(failure));
      } finally {
        flight.current = false;
        setBusy(false);
      }
    })();
  }

  useNavigationGuard((resume) => {
    if (!activeWorkspace) return false;
    if (leaving.current || (!hasDraft && !flight.current && !settingId))
      return false;
    commit(() => resume());
    return true;
  });

  function updateEpisodes(episodes: Script["episodes"]) {
    if (current && !readOnly) {
      setDraft({ ...current, episodes });
      const ids = new Set(
        episodes.flatMap((ep) =>
          ep.scenes.flatMap((group) => group.shots.map((shot) => shot.id)),
        ),
      );
      setXmlDrafts((values) =>
        Object.fromEntries(
          Object.entries(values).filter(([id]) => ids.has(id)),
        ),
      );
    }
  }

  function changeEpisode(patch: Partial<Script["episodes"][number]>) {
    if (current && episode)
      updateEpisodes(
        current.episodes.map((item) =>
          item.id === episode.id ? { ...item, ...patch } : item,
        ),
      );
  }

  const deleteEpisode = current?.episodes.find(
    (item) => item.id === deleting?.episode,
  );
  const deleteGroup = deleteEpisode?.scenes.find(
    (item) => item.id === deleting?.group,
  );
  const deleteScene = deleteGroup?.shots.find(
    (item) => item.id === deleting?.scene,
  );
  function deleteEntry() {
    if (readOnly || busy || flight.current || !current || !deleteEpisode)
      return;
    let episodes = current.episodes;
    if (deleting?.scene && deleteGroup) {
      episodes = episodes.map((owner) =>
        owner.id !== deleteEpisode.id
          ? owner
          : {
              ...owner,
              scenes: owner.scenes.map((g) =>
                g.id !== deleteGroup.id
                  ? g
                  : {
                      ...g,
                      shots: g.shots.filter(
                        (shot) => shot.id !== deleting.scene,
                      ),
                    },
              ),
            },
      );
      if (scene?.id === deleting.scene)
        selectEntry(deleteEpisode.id, deleteGroup.id);
    } else if (deleteGroup) {
      if (
        deleteGroup.shots.length &&
        !deleteEpisode.scenes.some(
          (g) => g.id === deleteDestination && g.id !== deleteGroup.id,
        )
      )
        return;
      episodes = episodes.map((owner) =>
        owner.id !== deleteEpisode.id
          ? owner
          : {
              ...owner,
              scenes: owner.scenes
                .filter((g) => g.id !== deleteGroup.id)
                .map((g) =>
                  g.id === deleteDestination
                    ? { ...g, shots: [...g.shots, ...deleteGroup.shots] }
                    : g,
                ),
            },
      );
      selectEntry(deleteEpisode.id);
    } else {
      episodes = episodes.filter((owner) => owner.id !== deleteEpisode.id);
      if (episode?.id === deleteEpisode.id) selectEntry(episodes[0]?.id ?? "");
    }
    updateEpisodes(episodes);
    setDeleting(undefined);
    setSelection(undefined);
  }
  function changeScene(patch: Partial<ScriptScene>) {
    if (group && scene)
      changeGroup({
        shots: group.shots.map((item) =>
          item.id === scene.id ? { ...item, ...patch } : item,
        ),
      });
  }
  function locateSetting(id: string) {
    if (!scene) return;
    if (xmlDrafts[scene.id]?.error) {
      setError("请先修正 XML 源码或还原为当前内容，再定位正文引用。");
      return;
    }
    let offset = 0;
    for (const block of scene.blocks) {
      const mention = block.mentions?.find((item) => item.setting_id === id);
      if (mention || block.speaker_setting_id === id) {
        setSettingLocate({
          scene: scene.id,
          start: offset + (mention?.start ?? 0),
          end: offset + (mention?.end ?? block.text.length),
        });
        return;
      }
      offset += block.text.length + block.separator.length;
    }
  }
  function createShot(ownerId: string, groupId: string) {
    if (!current || readOnly || busy) return;
    const id = crypto.randomUUID();
    updateEpisodes(
      current.episodes.map((item) =>
        item.id === ownerId
          ? {
              ...item,
              scenes: item.scenes.map((g) =>
                g.id === groupId
                  ? {
                      ...g,
                      shots: [
                        ...g.shots,
                        {
                          id,
                          title: `镜头 ${String(g.shots.length + 1).padStart(2, "0")}`,
                          ...exampleScene,
                          blocks: [newBlock("narrative", exampleScene.text)],
                        },
                      ],
                    }
                  : g,
              ),
            }
          : item,
      ),
    );
    selectEntry(ownerId, groupId, id);
  }

  function handoff(action: (seed: ScriptSeed) => void) {
    if (!scene) return;
    commit((saved) => {
      if (saved)
        action({
          scene,
          context: group,
          source: { scene_id: scene.id, revision: saved.revision },
        });
    });
  }

  const related = (board.data?.shots ?? []).filter((shot) =>
    scene
      ? shot.source?.scene_id === scene.id
      : overview &&
        (group ? group.shots : episode?.scenes.flatMap((g) => g.shots))?.some(
          (entry) => entry.id === shot.source?.scene_id,
        ),
  );
  const range = selection?.scene === scene?.id ? selection : undefined;
  function linkSelection() {
    if (!scene || !range || range.end <= range.start) return;
    const excerpt = scene.text.slice(range.start, range.end);
    commit(async (saved) => {
      if (!saved) return;
      const latest = await getStoryboard(project);
      const previous = target
        ? latest.shots.find((shot) => shot.id === target)
        : undefined;
      if (target && !previous) throw new Error("目标镜头已删除，请重新选择");
      let shot: Shot = {
        ...(previous ?? emptyShot(excerpt.slice(0, 32))),
        ...(!previous ? { description: excerpt } : {}),
        card_ids: [
          ...new Set([
            ...(previous?.card_ids ?? []),
            ...(projectSettings.data ?? [])
              .filter(
                (item) =>
                  shotSettingIds(scene, range).includes(item.id) &&
                  item.card_id,
              )
              .map((item) => item.card_id!),
          ]),
        ],
        source: {
          scene_id: scene.id,
          revision: saved.revision,
          excerpt,
          start: range.start,
          end: range.end,
        },
      };
      if (onPrepareShot && (!previous || !shot.video_node_id)) {
        if (
          JSON.stringify(pendingShot.current?.source) ===
          JSON.stringify(shot.source)
        )
          shot = pendingShot.current!;
        else pendingShot.current = shot;
        shot = await onPrepareShot(shot);
        pendingShot.current = shot;
      }
      await beforeStoryboardSave?.();
      const updated = await saveStoryboard(project, {
        ...latest,
        shots: previous
          ? latest.shots.map((item) => (item.id === shot.id ? shot : item))
          : [...latest.shots, shot],
      });
      client.setQueryData(keys.storyboard(project), updated);
      pendingShot.current = undefined;
      onStoryboard?.(shot.id);
    });
  }

  return (
    <section
      ref={workspace}
      className="visual-previs-library visual-script"
      aria-label="分集剧本"
    >
      {renderHeader?.(busy, (action) => commit(action), hasDraft)}
      <div className="visual-previs-layout script-linked-layout">
        <ScriptProjectResources
          project={project}
          episodes={current?.episodes}
          episodeId={episode?.id}
          groupId={group?.id}
          shotId={scene?.id}
          initialSceneId={initialSceneId}
          resourceTab={resourceTab}
          onTab={setResourceTab}
          settingId={settingId}
          busy={busy}
          readOnly={readOnly}
          onDelete={(episode, group, scene) => {
            setDeleteDestination("");
            setDeleting({ episode, group, scene });
          }}
          onSelect={selectEntry}
          onUpdate={updateEpisodes}
          onNewShot={createShot}
          onOpenSetting={openSetting}
        />
        <div
          className={`creative-window${settingId ? " script-definition-open" : ""}`}
        >
          {settingId && (
            <ProjectSettingEditor
              key={settingId}
              project={project}
              id={settingId}
              readOnly={readOnly}
              onLocate={(episode, group, shot) =>
                selectEntry(episode, group, shot)
              }
              editorRef={settingEditor}
              onClose={() => void leaveSetting(() => {})}
              onCreated={setSettingId}
            />
          )}

          <ScriptDocumentToolbar
            linksOpen={linksOpen}
            onToggleLinks={() => setLinksOpen(!linksOpen)}
            relatedCount={related.length}
            readOnly={readOnly}
            hasDraft={hasDraft}
            busy={busy}
            onSave={() => void commit()}
            canExtract={!!scene}
            hasText={!!scene?.text.trim()}
            onExtract={() => void handoff(setExtract)}
            onPrevis={onPrevis ? () => void handoff(onPrevis) : undefined}
            error={error}
            onReload={() => setReloadOpen(true)}
            pending={script.isPending}
            loadError={
              script.isError ? apiErrorMessage(script.error) : undefined
            }
          />
          {episode ? (
            <div
              className={`script-page${overview ? " script-episode-page" : " is-block-workspace"}`}
            >
              {overview && group && (
                <nav
                  className="script-overview-breadcrumb"
                  aria-label="当前位置"
                >
                  <button
                    disabled={busy}
                    onClick={() => selectEntry(episode.id)}
                  >
                    {episode.title}
                  </button>
                  <span aria-hidden>/</span>
                  <span>场景 {episode.scenes.indexOf(group) + 1}</span>
                </nav>
              )}
              {overview && (
                <header
                  className={`script-overview-title${group ? " is-scene" : ""}`}
                >
                  <div>
                    {group && editingGroup === group.id && !readOnly ? (
                      <input
                        className="script-overview-name"
                        aria-label="场景名称"
                        value={group.title}
                        maxLength={120}
                        disabled={busy}
                        onChange={(event) =>
                          changeGroup({ title: event.target.value })
                        }
                      />
                    ) : (
                      <h1>{group?.title ?? episode.title}</h1>
                    )}
                    {!group && (
                      <span className="script-header-meta">
                        {episode.scenes.length} 场 ·{" "}
                        {episode.scenes.reduce((n, g) => n + g.shots.length, 0)}{" "}
                        镜
                      </span>
                    )}
                    {group &&
                      [group.interior, group.location, group.time].some(
                        Boolean,
                      ) && (
                        <span className="script-header-context">
                          {[group.interior, group.location, group.time]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                  </div>
                  {!readOnly &&
                    (group ? (
                      <button
                        className="creative-quiet"
                        disabled={busy}
                        aria-expanded={editingGroup === group.id}
                        aria-controls="script-scene-settings"
                        onClick={() =>
                          setEditingGroup(
                            editingGroup === group.id ? "" : group.id,
                          )
                        }
                      >
                        <Pencil size={14} />
                        {editingGroup === group.id ? "收起设定" : "编辑场景"}
                      </button>
                    ) : (
                      <BoardMenu
                        label="分集操作"
                        triggerClassName="script-overview-menu"
                        items={[
                          {
                            label: "重命名本集",
                            icon: <Pencil size={14} />,
                            disabled: busy,
                            onSelect: () => setRenamingEpisode(true),
                          },
                          ...(current && current.episodes.length > 1
                            ? [-1, 1].map((delta) => ({
                                label: delta < 0 ? "上移本集" : "下移本集",
                                icon:
                                  delta < 0 ? (
                                    <ArrowUp size={14} />
                                  ) : (
                                    <ArrowDown size={14} />
                                  ),
                                disabled:
                                  busy ||
                                  current.episodes.indexOf(episode) + delta <
                                    0 ||
                                  current.episodes.indexOf(episode) + delta >=
                                    current.episodes.length,
                                onSelect: () =>
                                  updateEpisodes(
                                    move(
                                      current.episodes,
                                      (item) => item.id,
                                      episode.id,
                                      delta,
                                    ),
                                  ),
                              }))
                            : []),
                        ]}
                      />
                    ))}
                </header>
              )}
              {overview ? (
                <>
                  {projectSettings.isError && (
                    <p className="script-empty" role="alert">
                      关联设定读取失败{" "}
                      <button onClick={() => void projectSettings.refetch()}>
                        重试
                      </button>
                    </p>
                  )}
                  {group && editingGroup === group.id && (
                    <section
                      className="script-scene-edit-panel"
                      id="script-scene-settings"
                      aria-label="编辑场景设定"
                    >
                      <ScriptSceneOverview
                        scene={group}
                        busy={busy}
                        readOnly={readOnly}
                        onChange={changeGroup}
                      />
                    </section>
                  )}
                  {(group ? [group] : episode.scenes).map((g) => (
                    <section className="script-scene-section" key={g.id}>
                      {!group && (
                        <header className="script-scene-section-heading">
                          <button
                            className="script-scene-title-link"
                            disabled={busy}
                            onClick={() => selectEntry(episode.id, g.id)}
                          >
                            {g.title}
                            <ChevronRight size={16} />
                          </button>
                          {!readOnly && episode.scenes.length > 1 && (
                            <BoardMenu
                              label={`调整场景顺序 ${g.title}`}
                              triggerClassName="script-overview-menu"
                              items={[-1, 1].map((delta) => ({
                                label: delta < 0 ? "上移场景" : "下移场景",
                                icon:
                                  delta < 0 ? (
                                    <ArrowUp size={14} />
                                  ) : (
                                    <ArrowDown size={14} />
                                  ),
                                disabled:
                                  busy ||
                                  episode.scenes.indexOf(g) + delta < 0 ||
                                  episode.scenes.indexOf(g) + delta >=
                                    episode.scenes.length,
                                onSelect: () =>
                                  changeEpisode({
                                    scenes: move(
                                      episode.scenes,
                                      (item) => item.id,
                                      g.id,
                                      delta,
                                    ),
                                  }),
                              }))}
                            />
                          )}
                        </header>
                      )}
                      <ScriptEpisodeOverview
                        showHeading={false}
                        episode={{ id: g.id, title: g.title, scenes: g.shots }}
                        settings={projectSettings.data ?? []}
                        busy={busy}
                        readOnly={readOnly}
                        onOrder={(shots) =>
                          changeEpisode({
                            scenes: episode.scenes.map((item) =>
                              item.id === g.id ? { ...item, shots } : item,
                            ),
                          })
                        }
                        onEdit={(id) => selectEntry(episode.id, g.id, id)}
                      />
                      {group && !readOnly && (
                        <button
                          className="script-overview-add"
                          disabled={busy}
                          onClick={() => createShot(episode.id, g.id)}
                        >
                          <Plus size={16} aria-hidden />
                          新建镜头
                        </button>
                      )}
                    </section>
                  ))}
                  {!episode.scenes.length && (
                    <p>本集还没有场景，可从左侧新建场景。</p>
                  )}
                </>
              ) : scene ? (
                <div className="script-shot-layout">
                  <ScriptShotEditor
                    scene={scene}
                    busy={busy}
                    readOnly={readOnly}
                    hasDraft={hasDraft}
                    onBack={() => selectEntry(episode.id, group?.id)}
                    onChange={changeScene}
                    position={group?.shots.indexOf(scene) ?? 0}
                    count={group?.shots.length ?? 0}
                    onOrder={(delta) =>
                      group &&
                      changeGroup({
                        shots: move(
                          group.shots,
                          (item) => item.id,
                          scene.id,
                          delta,
                        ),
                      })
                    }
                    onRetryCards={
                      cards.isError ? () => void cards.refetch() : undefined
                    }
                  >
                    <ScriptContentEditor
                      key={scene.id}
                      blocks={scene.blocks}
                      settings={projectSettings.data ?? []}
                      xmlDraft={xmlDrafts[scene.id]}
                      onXmlDraftChange={(value) =>
                        setXmlDrafts((values) => {
                          const next = { ...values };
                          if (value) next[scene.id] = value;
                          else delete next[scene.id];
                          return next;
                        })
                      }
                      busy={busy}
                      readOnly={readOnly}
                      locate={
                        settingLocate?.scene === scene.id
                          ? settingLocate
                          : scene.id === initialSceneId
                            ? initialSource
                              ? locateExcerpt(scene.text, initialSource)
                              : undefined
                            : undefined
                      }
                      onChange={(blocks) => {
                        setSettingLocate(undefined);
                        changeScene({ blocks, text: blocksText(blocks) });
                        setXmlDrafts((values) => {
                          const next = { ...values };
                          delete next[scene.id];
                          return next;
                        });
                        setSelection(undefined);
                      }}
                      onSelection={(start, end) => {
                        setSelection({ scene: scene.id, start, end });
                        setLinksOpen(true);
                      }}
                    />
                  </ScriptShotEditor>
                  {group && activeWorkspace && (
                    <ScriptShotInspector
                      key={scene.id}
                      shot={scene}
                      settings={projectSettings.data ?? []}
                      settingsLoading={projectSettings.isPending}
                      settingsFailed={projectSettings.isError}
                      onRetrySettings={() => void projectSettings.refetch()}
                      onLocateSetting={locateSetting}
                      nodes={nodes}
                      productions={related}
                      busy={busy}
                      onOpenNode={
                        onOpenNode
                          ? (id) => commit(() => onOpenNode(id))
                          : undefined
                      }
                    />
                  )}
                </div>
              ) : (
                <p>本集还没有场景。</p>
              )}
            </div>
          ) : (
            current && <p className="creative-feedback">这个项目还没有剧本。</p>
          )}
        </div>
        <ScriptLinkedShots
          linksOpen={linksOpen}
          onClose={() => setLinksOpen(false)}
          readOnly={readOnly}
          scene={scene}
          range={range}
          target={target}
          onTarget={setTarget}
          shots={board.data?.shots}
          busy={busy}
          onLink={linkSelection}
          failed={board.isError}
          onRetry={() => void board.refetch()}
          related={related}
          onOpen={(id) => commit(() => onStoryboard?.(id))}
          overview={overview}
        />
      </div>
      <TextInputDialog
        open={renamingEpisode}
        title="重命名本集"
        label="分集名称"
        initialValue={episode?.title ?? ""}
        maxLength={120}
        pending={busy}
        confirmLabel="完成"
        onCancel={() => setRenamingEpisode(false)}
        onConfirm={(title) => {
          changeEpisode({ title });
          setRenamingEpisode(false);
        }}
      />
      <ScriptDeletionDialog
        deleteEpisode={deleteEpisode}
        deleteGroup={deleteGroup}
        deleteScene={deleteScene}
        isShot={Boolean(deleting?.scene)}
        isGroup={Boolean(deleting?.group)}
        deleteDestination={deleteDestination}
        onDestination={setDeleteDestination}
        busy={busy}
        readOnly={readOnly}
        onCancel={() => setDeleting(undefined)}
        onConfirm={deleteEntry}
      />
      <ConfirmDialog
        open={reloadOpen}
        title="载入服务器版本？"
        description="载入服务器版本会舍弃当前草稿。"
        confirmLabel="载入"
        pending={busy}
        onCancel={() => setReloadOpen(false)}
        onConfirm={async () => {
          if (flight.current) return;
          flight.current = true;
          setBusy(true);
          try {
            const result = await script.refetch();
            if (result.isSuccess) {
              setDraft(undefined);
              setXmlDrafts({});
              setSelection(undefined);
              setError("");
              setReloadOpen(false);
            } else setError(apiErrorMessage(result.error));
          } finally {
            flight.current = false;
            setBusy(false);
          }
        }}
      />
      {extract && (
        <ScriptCardExtraction
          project={project}
          seed={extract}
          onClose={() => setExtract(undefined)}
        />
      )}
    </section>
  );
}
