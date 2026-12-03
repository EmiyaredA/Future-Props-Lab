import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  WorkshopHomeFrame,
  type WorkshopHomeProps,
} from "@shared/ui/workshop-home/WorkshopHomeFrame";
import { AccountAccessProvider } from "@platform/auth/AccountAccess";
import {
  ArrowRight,
  FolderOpen,
  Layers,
  Plus,
  Presentation,
} from "lucide-react";
import { listProjects, createProject } from "../api";
import { presentationKeys } from "../queryKeys";
import { relativeTime } from "@shared/lib/date";
import { TextInputDialog } from "@shared/ui/TextInputDialog";
import "../presentation-canvas.css";
import hero from "./assets/hero.png";
import { newDeck } from "../templates";
import { SlidePreview } from "../SlideSurface";

function HomeContent({ mascot, account }: WorkshopHomeProps) {
  const writable = account.permissions.includes("content.write");
  const client = useQueryClient();
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState(false);
  const projects = useQuery({
    queryKey: presentationKeys.projects(),
    queryFn: ({ signal }) => listProjects("", 0, signal),
    refetchOnMount: "always",
  });
  const create = useMutation({
    mutationFn: (value: string) =>
      createProject({ title: value.trim(), document: newDeck("cover") }),
    onSuccess: (project) => {
      void client.invalidateQueries({ queryKey: presentationKeys.projects() });
      window.location.assign(
        `/apps/presentation-workshop/projects/${encodeURIComponent(project.id)}`,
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
        title="演示工坊"
        icon={<Presentation aria-hidden />}
        className="workshop-home-frame--presentation"
        links={
          <a href="/apps/presentation-workshop/templates">
            <Layers aria-hidden />
            模板与示例
          </a>
        }
        headline={
          <>
            让想法，
            <br />
            精彩登场。
          </>
        }
        description="从一页构思，到一场清晰的表达。"
        primaryAction={
          writable ? (
            <button
              className="workshop-home-frame__primary"
              onClick={() => {
                setError("");
                setDialog(true);
              }}
              disabled={create.isPending}
            >
              <Plus aria-hidden />
              新建演示
            </button>
          ) : (
            <a
              className="workshop-home-frame__primary"
              href="/apps/presentation-workshop?view=library"
            >
              <FolderOpen aria-hidden />
              浏览项目
            </a>
          )
        }
        secondaryAction={null}
        illustration={{ src: hero, alt: "演示工坊的创作场景插画" }}
        mascot={mascot}
      >
        {error && !dialog && (
          <p className="workshop-home-frame__notice" role="alert">
            {error}
          </p>
        )}
        <section
          className="workshop-home-frame__recent"
          aria-labelledby="home-recent-heading"
        >
          <div className="workshop-home-frame__section-heading">
            <h2 id="home-recent-heading">最近文稿</h2>
            <a href="/apps/presentation-workshop?view=library">
              全部文稿
              <ArrowRight aria-hidden />
            </a>
          </div>
          {projects.isError && (
            <div className="workshop-home-frame__notice" role="alert">
              <span>暂时无法读取最近文稿</span>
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
                        `/apps/presentation-workshop/projects/${encodeURIComponent(project.id)}`,
                      )
                    }
                  >
                    <SlidePreview
                      slide={project.first_slide}
                      size={{ width: project.width, height: project.height }}
                    />
                  </button>
                  <div className="workshop-home-frame__project-copy">
                    <div>
                      <h3>
                        <a
                          href={`/apps/presentation-workshop/projects/${encodeURIComponent(project.id)}`}
                        >
                          {project.title}
                        </a>
                      </h3>
                      <p className="workshop-home-frame__metadata">
                        {project.slide_count} 页
                      </p>
                      <time dateTime={project.updated_at}>
                        {relativeTime(project.updated_at)}
                      </time>
                    </div>
                    <a
                      className="workshop-home-frame__continue"
                      href={`/apps/presentation-workshop/projects/${encodeURIComponent(project.id)}`}
                    >
                      打开文稿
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
      <TextInputDialog
        open={dialog}
        title="新建演示"
        label="名称"
        initialValue="未命名演示"
        confirmLabel="创建并打开"
        maxLength={120}
        pending={create.isPending}
        confirmDisabled={create.isPending}
        error={error}
        onCancel={() => {
          if (!create.isPending) setDialog(false);
        }}
        onConfirm={(value) => {
          if (writable && value.trim() && !create.isPending)
            create.mutate(value);
        }}
      />
    </>
  );
}
export default function PresentationHome(props: WorkshopHomeProps) {
  return (
    <AccountAccessProvider
      userId={props.account.id}
      permissions={props.account.permissions}
    >
      <HomeContent {...props} />
    </AccountAccessProvider>
  );
}
