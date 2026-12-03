import { FileText } from "lucide-react";
import { WorkspaceSidebar } from "../WorkspaceSidebar";
import { ScriptDirectory } from "./ScriptDirectory";
import {
  ScriptResourceTabs,
  type ScriptResourceTab,
} from "./ScriptResourceTabs";
import { ProjectSettingsDirectory } from "./ProjectSettings";
import type { Script } from "./api";
export function ScriptProjectResources({
  project,
  episodes,
  episodeId,
  groupId,
  shotId,
  initialSceneId,
  resourceTab,
  onTab,
  settingId,
  busy,
  readOnly,
  onDelete,
  onSelect,
  onUpdate,
  onNewShot,
  onOpenSetting,
}: {
  project: string;
  episodes?: Script["episodes"];
  episodeId?: string;
  groupId?: string;
  shotId?: string;
  initialSceneId?: string;
  resourceTab: ScriptResourceTab;
  onTab: (tab: ScriptResourceTab) => void;
  settingId: string;
  busy: boolean;
  readOnly: boolean;
  onDelete: (episode: string, group?: string, scene?: string) => void;
  onSelect: (episode: string, group?: string, shot?: string) => void;
  onUpdate: (episodes: Script["episodes"]) => void;
  onNewShot: (episode: string, group: string) => void;
  onOpenSetting: (id: string) => void;
}) {
  return (
    <WorkspaceSidebar label="项目资源" icon={FileText}>
      <aside
        className="visual-previs-scenes script-resource-sidebar"
        aria-label="项目资源目录"
      >
        <ScriptResourceTabs
          value={resourceTab}
          onChange={onTab}
          directory={
            <ScriptDirectory
              episodes={episodes ?? []}
              selectedEpisode={episodeId}
              selectedScene={shotId}
              selectedGroup={groupId}
              targetScene={initialSceneId}
              busy={busy || !episodes}
              readOnly={readOnly}
              onDelete={onDelete}
              onSelect={onSelect}
              onNewEpisode={() => {
                if (!episodes) return;
                const id = crypto.randomUUID();
                onUpdate([
                  ...episodes,
                  {
                    id,
                    title: `第 ${episodes.length + 1} 集`,
                    scenes: [],
                  },
                ]);
                onSelect(id);
                return id;
              }}
              onNewGroup={(ownerId) => {
                if (!episodes) return;
                const id = crypto.randomUUID();
                onUpdate(
                  episodes.map((item) =>
                    item.id === ownerId
                      ? {
                          ...item,
                          scenes: [
                            ...item.scenes,
                            {
                              id,
                              title: `场景 ${String(item.scenes.length + 1).padStart(2, "0")}`,
                              shots: [],
                              scene_card_id: null,
                              character_card_ids: [],
                              prop_card_ids: [],
                              interior: "",
                              location: "",
                              time: "",
                              characters: "",
                              props: "",
                              synopsis: "",
                              atmosphere: "",
                              cinematography: "",
                            },
                          ],
                        }
                      : item,
                  ),
                );
                onSelect(ownerId, id);
                return id;
              }}
              onNewScene={onNewShot}
            />
          }
          settings={
            <ProjectSettingsDirectory
              project={project}
              selected={settingId}
              onOpen={onOpenSetting}
              disabled={busy}
              readOnly={readOnly}
            />
          }
        />
      </aside>
    </WorkspaceSidebar>
  );
}
