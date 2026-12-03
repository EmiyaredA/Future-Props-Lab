import { useEffect, type Dispatch, type SetStateAction } from "react";
import type {
  VisualCanvasImageGenerationDraft,
  VisualCanvasVideoGenerationDraft,
} from "../api";
import type { GenerationDrawerProps } from "./generationDrawerTypes";
import type { GenerationKind, VideoMode } from "./options";
import { sameAssetIds } from "./referenceOrder";
export function useGenerationReferenceSync({
  lockedKind,
  imageDraft,
  videoDraft,
  setImageReference,
  setFirstFrame,
  setLastFrame,
  setReferences,
  setAudioReferences,
  setVideoReferences,
  linkedReferenceNames,
  promptFiles,
  referencesReady,
  promptReferenceNames,
  resolvedLinkedReferenceNames,
  setPromptReferenceNames,
  persistDraft,
  linkedAssetIds,
  optionsLoading,
  hasModel,
  framesOnly,
  videoMode,
  setVideoMode,
}: {
  lockedKind?: GenerationKind;
  imageDraft?: VisualCanvasImageGenerationDraft | null;
  videoDraft?: VisualCanvasVideoGenerationDraft | null;
  setImageReference: Dispatch<SetStateAction<string[]>>;
  setFirstFrame: Dispatch<SetStateAction<string[]>>;
  setLastFrame: Dispatch<SetStateAction<string[]>>;
  setReferences: Dispatch<SetStateAction<string[]>>;
  setAudioReferences: Dispatch<SetStateAction<string[]>>;
  setVideoReferences: Dispatch<SetStateAction<string[]>>;
  linkedReferenceNames: Record<string, string>;
  promptFiles: Record<string, unknown>;
  referencesReady: boolean;
  promptReferenceNames: Record<string, string>;
  resolvedLinkedReferenceNames: Record<string, string>;
  setPromptReferenceNames: Dispatch<SetStateAction<Record<string, string>>>;
  persistDraft: (changes: Record<string, unknown>, immediate: boolean) => void;
  linkedAssetIds: NonNullable<GenerationDrawerProps["linkedAssetIds"]>;
  optionsLoading: boolean;
  hasModel: boolean;
  framesOnly: boolean;
  videoMode: VideoMode;
  setVideoMode: Dispatch<SetStateAction<VideoMode>>;
}) {
  useEffect(() => {
    if (lockedKind === "image") {
      const next = imageDraft?.reference_asset_ids?.length
        ? imageDraft.reference_asset_ids
        : imageDraft?.reference_asset_id
          ? [imageDraft.reference_asset_id]
          : [];
      setImageReference((current) =>
        sameAssetIds(current, next) ? current : next,
      );
      return;
    }
    if (lockedKind !== "video") return;
    const nextFirstFrame = videoDraft?.first_frame_asset_id
      ? [videoDraft.first_frame_asset_id]
      : [];
    const nextLastFrame = videoDraft?.last_frame_asset_id
      ? [videoDraft.last_frame_asset_id]
      : [];
    const nextReferences = videoDraft?.reference_asset_ids ?? [];
    const nextAudioReferences = videoDraft?.audio_asset_ids ?? [];
    const nextVideoReferences = videoDraft?.video_asset_ids ?? [];
    setFirstFrame((current) =>
      sameAssetIds(current, nextFirstFrame) ? current : nextFirstFrame,
    );
    setLastFrame((current) =>
      sameAssetIds(current, nextLastFrame) ? current : nextLastFrame,
    );
    setReferences((current) =>
      sameAssetIds(current, nextReferences) ? current : nextReferences,
    );
    setAudioReferences((current) =>
      sameAssetIds(current, nextAudioReferences)
        ? current
        : nextAudioReferences,
    );
    setVideoReferences((current) =>
      sameAssetIds(current, nextVideoReferences)
        ? current
        : nextVideoReferences,
    );
  }, [
    setAudioReferences,
    setFirstFrame,
    setImageReference,
    setLastFrame,
    setReferences,
    setVideoReferences,
    imageDraft?.reference_asset_id,
    imageDraft?.reference_asset_ids,
    lockedKind,
    videoDraft?.audio_asset_ids,
    videoDraft?.first_frame_asset_id,
    videoDraft?.last_frame_asset_id,
    videoDraft?.reference_asset_ids,
    videoDraft?.video_asset_ids,
  ]);
  const linkedNamesReady = Object.keys(linkedReferenceNames).every((assetId) =>
    Boolean(promptFiles[assetId]),
  );
  useEffect(() => {
    if (
      !lockedKind ||
      lockedKind === "audio" ||
      !linkedNamesReady ||
      !referencesReady
    )
      return;
    const current = JSON.stringify(promptReferenceNames);
    const next = JSON.stringify(resolvedLinkedReferenceNames);
    if (current === next) return;
    setPromptReferenceNames(resolvedLinkedReferenceNames);
    persistDraft(
      { prompt_reference_names: resolvedLinkedReferenceNames },
      true,
    );
  }, [
    setPromptReferenceNames,
    linkedNamesReady,
    referencesReady,
    lockedKind,
    persistDraft,
    promptReferenceNames,
    resolvedLinkedReferenceNames,
  ]);
  const hasLinkedVideoReferences = Object.values(linkedAssetIds).some(
    (ids) => ids.length > 0,
  );
  useEffect(() => {
    if (
      lockedKind !== "video" ||
      optionsLoading ||
      !hasModel ||
      !hasLinkedVideoReferences ||
      framesOnly ||
      videoMode === "reference"
    )
      return;
    setVideoMode("reference");
    persistDraft(
      {
        mode: "reference",
        first_frame_asset_id: null,
        last_frame_asset_id: null,
      },
      true,
    );
  }, [
    hasLinkedVideoReferences,
    setVideoMode,
    optionsLoading,
    hasModel,
    framesOnly,
    lockedKind,
    persistDraft,
    videoMode,
  ]);
  return hasLinkedVideoReferences;
}
