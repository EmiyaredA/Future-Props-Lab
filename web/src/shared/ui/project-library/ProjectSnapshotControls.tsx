import { LoadingScene } from "@shared/ui/LoadingScene";
import { Copy, Download, FolderOpen, Upload } from "lucide-react";
import { useRef, type ChangeEvent } from "react";

export function ProjectSnapshotImportButton({
  pending,
  onImport,
}: {
  pending: boolean;
  onImport: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const selected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onImport(file);
  };
  return (
    <>
      <button
        type="button"
        className="workshop-secondary"
        disabled={pending}
        onClick={() => input.current?.click()}
      >
        {pending ? <LoadingScene /> : <Upload aria-hidden />}
        {pending ? "正在导入…" : "导入快照"}
      </button>
      <input
        ref={input}
        className="project-snapshot-file-input"
        type="file"
        accept=".zip,application/zip"
        aria-label="选择项目快照压缩包"
        onChange={selected}
      />
    </>
  );
}

export function ProjectSnapshotCardActions({
  title,
  exporting,
  opening,
  onExport,
  onOpenFolder,
  copying = false,
  copyDisabled = false,
  onCopy,
}: {
  title: string;
  exporting: boolean;
  opening?: boolean;
  onExport: () => void;
  onOpenFolder?: () => void;
  copying?: boolean;
  copyDisabled?: boolean;
  onCopy?: () => void;
}) {
  return (
    <>
      {onCopy && (
        <button
          type="button"
          aria-label={`复制“${title}”项目设计`}
          title="复制项目设计"
          disabled={copying || copyDisabled}
          onClick={onCopy}
        >
          {copying ? <LoadingScene /> : <Copy aria-hidden />}
        </button>
      )}
      <button
        type="button"
        aria-label={`导出“${title}”项目快照`}
        title="导出项目快照"
        disabled={exporting}
        onClick={onExport}
      >
        {exporting ? <LoadingScene /> : <Download aria-hidden />}
      </button>
      {onOpenFolder && (
        <button
          type="button"
          aria-label={`打开“${title}”项目文件夹`}
          title="打开项目文件夹"
          disabled={opening}
          onClick={onOpenFolder}
        >
          {opening ? <LoadingScene /> : <FolderOpen aria-hidden />}
        </button>
      )}
    </>
  );
}
