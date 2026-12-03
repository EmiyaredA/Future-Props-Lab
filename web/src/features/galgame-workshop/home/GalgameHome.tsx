import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  WorkshopHomeFrame,
  type WorkshopHomeProps,
} from "@shared/ui/workshop-home/WorkshopHomeFrame";
import { AccountAccessProvider } from "@platform/auth/AccountAccess";
import { ArrowRight, FolderOpen, Plus, Gamepad2 } from "lucide-react";
import {
  getGalgameWorkshopProjects,
  createGalgameWorkshopProject,
} from "../api";
import { galgameQueryKeys } from "../queryKeys";
import { relativeTime } from "@shared/lib/date";
import { ProjectCoverPreview } from "@shared/ui/project-library/ProjectCoverPreview";
import hero from "./assets/hero.png";

function HomeContent({ mascot, account }: WorkshopHomeProps) {
  const writable = account.permissions.includes("content.write");
  const client = useQueryClient();
  const [error, setError] = useState("");
  const projects = useQuery({
    queryKey: galgameQueryKeys.projects,
    queryFn: getGalgameWorkshopProjects,
    refetchOnMount: "always",
  });
  const create = useMutation({
    mutationFn: () => createGalgameWorkshopProject("未命名工程"),
    onSuccess: (project) => {
      void client.invalidateQueries({ queryKey: galgameQueryKeys.projects });
      window.location.assign(
        `/apps/galgame-workshop/projects/${encodeURIComponent(project.id)}/editor`,
      );
    },
    onError: (error) =>
      setError(error instanceof Error ? error.message : "创建失败，请重试。"),
  });
  const recent = [...(projects.data?.items ?? [])]
    .sort(
      (a, b) =>
        b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id),
    )
    .slice(0, 3);
  return (
    <>
      <WorkshopHomeFrame
        title="Galgame 工坊"
        icon={<Gamepad2 aria-hidden />}
        className="workshop-home-frame--galgame"
        links={
          <a href="/apps/galgame-workshop?view=library">
            <FolderOpen aria-hidden />
            我的项目
          </a>
        }
        headline={
          <>
            让故事，
            <br />
            被亲身经历。
          </>
        }
        description="从一句对白，到一个可探索的世界。"
        primaryAction={
          writable ? (
            <button
              className="workshop-home-frame__primary"
              onClick={() => {
                setError("");
                create.mutate();
              }}
              disabled={create.isPending}
            >
              <Plus aria-hidden />
              {create.isPending ? "正在创建…" : "新建项目"}
            </button>
          ) : (
            <a
              className="workshop-home-frame__primary"
              href="/apps/galgame-workshop?view=library"
            >
              <FolderOpen aria-hidden />
              浏览项目
            </a>
          )
        }
        secondaryAction={null}
        illustration={{ src: hero, alt: "Galgame 工坊的创作场景插画" }}
        mascot={mascot}
      >
        {error && (
          <p className="workshop-home-frame__notice" role="alert">
            {error}
          </p>
        )}
        <section
          className="workshop-home-frame__recent"
          aria-labelledby="home-recent-heading"
        >
          <div className="workshop-home-frame__section-heading">
            <h2 id="home-recent-heading">最近项目</h2>
            <a href="/apps/galgame-workshop?view=library">
              全部项目
              <ArrowRight aria-hidden />
            </a>
          </div>
          {projects.isError && (
            <div className="workshop-home-frame__notice" role="alert">
              <span>暂时无法读取最近项目</span>
              <button onClick={() => void projects.refetch()}>重新加载</button>
            </div>
          )}
          {projects.isPending ? (
            <div
              className="workshop-home-frame__grid"
              aria-label="正在读取项目"
              aria-busy="true"
            >
              {[0, 1, 2].map((i) => (
                <div className="workshop-home-frame__skeleton" key={i} />
              ))}
            </div>
          ) : recent.length ? (
            <div className="workshop-home-frame__grid">
              {recent.map((project) => (
                <article
                  className="workshop-home-frame__project"
                  key={project.id}
                >
                  <button
                    className="workshop-home-frame__cover"
                    aria-label={`打开 ${project.title}`}
                    onClick={() =>
                      window.location.assign(
                        `/apps/galgame-workshop/projects/${encodeURIComponent(project.id)}/editor`,
                      )
                    }
                  >
                    <ProjectCoverPreview
                      namespace="galgame"
                      projectId={project.id}
                      title={project.title}
                      preview={project.preview}
                    />
                  </button>
                  <div className="workshop-home-frame__project-copy">
                    <div>
                      <h3>
                        <a
                          href={`/apps/galgame-workshop/projects/${encodeURIComponent(project.id)}/editor`}
                        >
                          {project.title}
                        </a>
                      </h3>
                      <time dateTime={project.updated_at}>
                        {relativeTime(project.updated_at)}
                      </time>
                    </div>
                    <a
                      className="workshop-home-frame__continue"
                      href={`/apps/galgame-workshop/projects/${encodeURIComponent(project.id)}/editor`}
                    >
                      继续创作
                      <ArrowRight aria-hidden />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            !projects.isError && (
              <div className="workshop-home-frame__empty">
                <FolderOpen aria-hidden />
                <h3>这里将展示你的创作项目</h3>
                <p>
                  {writable
                    ? "从上方开始，留下你的第一份创作。"
                    : "可以访问的内容会显示在这里。"}
                </p>
              </div>
            )
          )}
        </section>
      </WorkshopHomeFrame>
    </>
  );
}
export default function GalgameHome(props: WorkshopHomeProps) {
  return (
    <AccountAccessProvider
      userId={props.account.id}
      permissions={props.account.permissions}
    >
      <HomeContent {...props} />
    </AccountAccessProvider>
  );
}
