import { Box, Clapperboard, Save, Shapes } from "lucide-react";
export function ScriptDocumentToolbar({
  linksOpen,
  onToggleLinks,
  relatedCount,
  readOnly,
  hasDraft,
  busy,
  onSave,
  canExtract,
  hasText,
  onExtract,
  onPrevis,
  error,
  onReload,
  pending,
  loadError,
}: {
  linksOpen: boolean;
  onToggleLinks: () => void;
  relatedCount: number;
  readOnly: boolean;
  hasDraft: boolean;
  busy: boolean;
  onSave: () => void;
  canExtract: boolean;
  hasText: boolean;
  onExtract: () => void;
  onPrevis?: () => void;
  error: string;
  onReload: () => void;
  pending: boolean;
  loadError?: string;
}) {
  return (
    <>
      {" "}
      <header className="creative-toolbar script-document-toolbar">
        <button
          className="creative-quiet"
          aria-expanded={linksOpen}
          onClick={() => onToggleLinks()}
        >
          <Clapperboard size={16} />
          关联分镜 {relatedCount}
        </button>
        {!readOnly && (
          <div className="script-document-actions">
            <button
              aria-label="保存剧本"
              title="保存剧本"
              className="creative-primary"
              disabled={!hasDraft || busy}
              onClick={() => onSave()}
            >
              <Save size={14} aria-hidden />
              <span>保存剧本</span>
            </button>
            {canExtract && (
              <button
                className="creative-quiet"
                title="提取设定"
                aria-label="提取设定"
                disabled={busy || !hasText}
                onClick={() => onExtract()}
              >
                <Shapes size={14} aria-hidden />
                <span>提取设定</span>
              </button>
            )}
            {canExtract && onPrevis && (
              <button
                className="creative-quiet"
                title="转为白模预演"
                aria-label="转为白模预演"
                disabled={busy || !hasText}
                onClick={() => onPrevis()}
              >
                <Box size={14} aria-hidden />
                <span>转为白模预演</span>
              </button>
            )}
          </div>
        )}
      </header>
      {error && (
        <div className="creative-feedback" role="alert">
          {error}{" "}
          {hasDraft && (
            <button
              className="creative-quiet"
              disabled={busy}
              onClick={() => onReload()}
            >
              载入服务器版本
            </button>
          )}
        </div>
      )}
      {pending && (
        <p className="creative-feedback" role="status">
          正在读取剧本…
        </p>
      )}
      {loadError && (
        <p className="creative-feedback" role="alert">
          {loadError}
        </p>
      )}
    </>
  );
}
