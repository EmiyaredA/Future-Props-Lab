import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listSettings, settingsKey } from "./projectSettingsApi";
import { visualWorkshopQueryKeys } from "../queryKeys";
export function useProjectSettings(project: string) {
  return useQuery({
    queryKey: settingsKey(project),
    queryFn: ({ signal }) => listSettings(project, signal),
  });
}
export async function refreshSettings(
  client: ReturnType<typeof useQueryClient>,
) {
  await Promise.all(
    [
      "visual-project-settings",
      "visual-asset-cards",
      "visual-project-cards",
      "visual-script",
      visualWorkshopQueryKeys.canvasPrefix[0],
    ].map((key) => client.invalidateQueries({ queryKey: [key] })),
  );
}
