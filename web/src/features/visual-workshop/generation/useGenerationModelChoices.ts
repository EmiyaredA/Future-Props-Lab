import { videoChoices } from "@features/models";
import {
  getGenerationOptions,
  type VisualCanvasVideoGenerationDraft,
} from "@features/visual-workshop/api";
import type { GenerationDrawerProps } from "@features/visual-workshop/generation/generationDrawerTypes";
import {
  imageSizeChoices,
  type GenerationKind,
  type VideoMode,
} from "@features/visual-workshop/generation/options";
import { uniqueAssetIds } from "@features/visual-workshop/generation/referenceOrder";
import { visualWorkshopQueryKeys as visualKeys } from "@features/visual-workshop/queryKeys";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useVideoDefaults } from "./useVideoDefaults";

export function useGenerationModelChoices({
  kind,
  modelId,
  size,
  firstFrame,
  lastFrame,
  linkedAssetIds,
  videoMode,
  ratio,
  resolution,
  workflowValues,
  effectiveSubject,
  videoDraft,
  setResolution,
  setRatio,
  setVideoMode,
  setGenerateAudio,
}: {
  kind: GenerationKind;
  modelId: string;
  size: string;
  firstFrame: string[];
  lastFrame: string[];
  linkedAssetIds: NonNullable<GenerationDrawerProps["linkedAssetIds"]>;
  videoMode: VideoMode;
  ratio: VisualCanvasVideoGenerationDraft["ratio"];
  resolution: VisualCanvasVideoGenerationDraft["resolution"];
  workflowValues: Record<string, string>;
  effectiveSubject: string;
  videoDraft: VisualCanvasVideoGenerationDraft | null | undefined;
  setResolution: Parameters<typeof useVideoDefaults>[2];
  setRatio: Parameters<typeof useVideoDefaults>[3];
  setVideoMode: Parameters<typeof useVideoDefaults>[4];
  setGenerateAudio: Parameters<typeof useVideoDefaults>[5];
}) {
  const options = useQuery({
    queryKey: visualKeys.generationOptions,
    queryFn: getGenerationOptions,
  });
  const models = (options.data?.models ?? []).filter(
    (model) => model.kind === kind,
  );
  const selectedModel = models.find((model) => model.id === modelId);
  const videoCapabilities = selectedModel?.video_capabilities;
  const framesOnly =
    videoCapabilities?.supported_modes?.length === 1 &&
    videoCapabilities.supported_modes[0] === "frames";
  const linkedFrames = framesOnly
    ? uniqueAssetIds(firstFrame, lastFrame, linkedAssetIds.image)
    : [];
  const effectiveFirstFrame =
    firstFrame[0] ?? linkedFrames.find((id) => id !== lastFrame[0]);
  const effectiveLastFrame =
    lastFrame[0] ?? linkedFrames.find((id) => id !== effectiveFirstFrame);
  const videoFrames = videoMode === "frames" || videoMode === "image";
  const effectiveRatio =
    videoCapabilities?.frames_require_adaptive_ratio && videoFrames
      ? "adaptive"
      : ratio;
  const videoOptions = videoChoices(videoCapabilities, videoFrames, resolution);
  const workflowCapabilities = selectedModel?.workflow_capabilities;
  useVideoDefaults(
    videoCapabilities,
    videoDraft,
    setResolution,
    setRatio,
    setVideoMode,
    setGenerateAudio,
  );
  const workflowParameters = useMemo(
    () =>
      Object.fromEntries(
        Object.entries({
          ...workflowValues,
          video_subject_to_replace: effectiveSubject,
        })
          .filter(([, value]) => value !== "")
          .map(([key, value]) => [
            key,
            key === "video_subject_to_replace" ? value : Number(value),
          ]),
      ),
    [workflowValues, effectiveSubject],
  );
  const referenceLimits = workflowCapabilities?.reference_limits ??
    videoCapabilities?.reference_limits ?? {
      image: 9,
      video: 3,
      audio: 3,
    };

  const availableImageSizes = useMemo(
    () => imageSizeChoices(selectedModel?.sizes ?? []),
    [selectedModel?.sizes],
  );
  const selectedImageSize =
    availableImageSizes.find((option) => option.value === size) ??
    availableImageSizes[0];
  return {
    options,
    models,
    selectedModel,
    videoCapabilities,
    framesOnly,
    linkedFrames,
    effectiveFirstFrame,
    effectiveLastFrame,
    videoFrames,
    effectiveRatio,
    videoOptions,
    workflowCapabilities,
    workflowParameters,
    referenceLimits,
    availableImageSizes,
    selectedImageSize,
  };
}
