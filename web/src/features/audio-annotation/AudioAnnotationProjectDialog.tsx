import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, FileMusic, Search, Upload, X } from "lucide-react";
import { useTransferProgress } from "@platform/api/useTransferProgress";
import { TransferFeedback } from "@shared/ui/TransferFeedback";
import { getFiles, uploadManagedFile } from "@features/files";
import {
  createAudioAnnotationProject,
  importAudioAnnotationProject,
  importAudioAnnotationTranscriptionJson,
} from "./api";
import { MAX_AUDIO_BYTES, MIN_SEGMENT_MS } from "./model";
import type {
  AudioAnnotationImportFile,
  AudioAnnotationProject,
} from "./types";
import { audioAnnotationQueryKeys } from "./queryKeys";
import "./audio-annotation.css";
import "./audio-annotation-compact.css";
function bytes(value: number) {
  return value < 1024 * 1024
    ? `${(value / 1024).toFixed(1)} KB`
    : `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function importedTitle(imported: AudioAnnotationImportFile | null) {
  if (!imported) return "";
  if (imported.kind === "future-props-audio-annotation")
    return imported.project.title;
  return imported.source.filename.replace(/\.[^.]+$/, "") || "录音标注";
}

export function AudioAnnotationProjectDialog({
  open,
  imported,
  onClose,
  onCreated,
}: {
  open: boolean;
  imported: AudioAnnotationImportFile | null;
  onClose: () => void;
  onCreated: (project: AudioAnnotationProject) => void;
}) {
  const { run: runTransfer, progress: activeTransferProgress } =
    useTransferProgress();

  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(importedTitle(imported));
  const [selectedId, setSelectedId] = useState(
    imported?.kind === "future-props-audio-annotation"
      ? imported.project.source.asset_id
      : "",
  );
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const filesQuery = useQuery({
    queryKey: audioAnnotationQueryKeys.libraryAudio(query),
    queryFn: () => getFiles({ query, mediaKind: "audio", sort: "updated" }),
    enabled: open,
  });
  const files = filesQuery.data?.items ?? [];
  const selected = files.find((file) => file.id === selectedId);
  const shortImportSegmentCount =
    imported?.kind === "future-props-transcription"
      ? imported.recognition.segments.filter(
          (segment) => segment.end_ms - segment.start_ms < MIN_SEGMENT_MS,
        ).length
      : 0;

  useEffect(() => {
    if (!open) return;
    setTitle(importedTitle(imported));
    setSelectedId(
      imported?.kind === "future-props-audio-annotation"
        ? imported.project.source.asset_id
        : "",
    );
    setQuery("");
    setError("");
  }, [imported, open]);

  const create = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error("请选择录音文件");
      const finalTitle = title.trim() || selected?.display_name || "录音标注";
      if (imported?.kind === "future-props-transcription")
        return importAudioAnnotationTranscriptionJson(
          finalTitle,
          selectedId,
          imported.recognition.text,
          imported.recognition.segments,
        );
      return imported
        ? importAudioAnnotationProject(finalTitle, selectedId, {
            schema_version: "1.0",
            speakers: imported.speakers,
            custom_emotions: imported.custom_emotions ?? [],
            segments: imported.segments,
          })
        : createAudioAnnotationProject(finalTitle, selectedId);
    },
    onSuccess: onCreated,
    onError: (caught) =>
      setError(caught instanceof Error ? caught.message : "任务创建失败"),
  });

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_AUDIO_BYTES) {
      setError("录音不能超过 100 MiB");
      return;
    }
    if (
      !file.type.startsWith("audio/") &&
      !/\.(mp3|wav|m4a|ogg)$/i.test(file.name)
    ) {
      setError("请选择 MP3、WAV、M4A 或 OGG 录音");
      return;
    }
    try {
      const stored = await runTransfer((onProgress) =>
        uploadManagedFile(file, undefined, undefined, undefined, {
          onProgress,
        }),
      );
      setSelectedId(stored.id);
      if (!title.trim()) setTitle(stored.display_name);
      await filesQuery.refetch();
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "录音上传失败");
    }
  };

  if (!open) return null;
  return (
    <div className="annotation-modal-backdrop" role="presentation">
      <TransferFeedback progress={activeTransferProgress} />

      <section
        className="annotation-modal"
        role="dialog"
        aria-modal="true"
        aria-label={imported ? "导入标注项目" : "新建标注任务"}
      >
        <header>
          <div>
            <span className="eyebrow">
              {imported?.kind === "future-props-transcription"
                ? "导入识别 JSON"
                : imported
                  ? "导入项目 JSON"
                  : "账号任务"}
            </span>
            <h2>{imported ? "选择对应录音" : "新建录音标注"}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            <X aria-hidden />
          </button>
        </header>
        <label className="annotation-field">
          <span>任务名称</span>
          <input
            value={title}
            maxLength={120}
            placeholder="例如：产品访谈 08-18"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        {imported?.kind === "future-props-transcription" ? (
          <p className="annotation-import-note" role="note">
            导入时会自动忽略
            {shortImportSegmentCount ? ` ${shortImportSegmentCount} 个` : ""}
            短于 {MIN_SEGMENT_MS}{" "}
            毫秒的识别片段，其余片段的时间和说话人会原样保留。
          </p>
        ) : null}
        <div className="annotation-source-actions">
          <input
            ref={fileInput}
            hidden
            type="file"
            accept=".mp3,.wav,.m4a,.ogg,audio/*"
            aria-label="上传录音文件"
            onChange={(event) => void upload(event)}
          />
          <button
            type="button"
            className="btn"
            onClick={() => fileInput.current?.click()}
          >
            <Upload aria-hidden /> 上传新录音
          </button>
          <span>或从文件库选择</span>
        </div>
        <label className="annotation-library-search">
          <Search aria-hidden />
          <input
            value={query}
            placeholder="搜索音频文件…"
            aria-label="搜索音频文件"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div
          className="annotation-audio-list"
          role="listbox"
          aria-label="文件库音频"
        >
          {files.map((file) => (
            <button
              type="button"
              role="option"
              aria-selected={selectedId === file.id}
              className={selectedId === file.id ? "selected" : ""}
              key={file.id}
              disabled={file.byte_size > MAX_AUDIO_BYTES}
              onClick={() => {
                setSelectedId(file.id);
                if (!title.trim()) setTitle(file.display_name);
              }}
            >
              <FileMusic aria-hidden />
              <span>
                <strong>{file.display_name}</strong>
                <small>
                  {file.original_filename} · {bytes(file.byte_size)}
                </small>
              </span>
              {selectedId === file.id ? <CheckCircle2 aria-hidden /> : null}
            </button>
          ))}
          {!filesQuery.isLoading && !files.length ? (
            <p className="annotation-empty-row">文件库中没有匹配的录音。</p>
          ) : null}
        </div>
        {error ? (
          <p className="annotation-error" role="alert">
            {error}
          </p>
        ) : null}
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!selectedId || create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending
              ? "正在创建…"
              : imported
                ? "导入并打开"
                : "创建并打开"}
          </button>
        </footer>
      </section>
    </div>
  );
}
