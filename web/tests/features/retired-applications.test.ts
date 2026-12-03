import { APPLICATION_MODULES } from "@app/applicationRegistry";
import { APPLICATION_DEFINITIONS } from "@features/applications/definitions";
import { parseRoute } from "@app/routes";

test("retired applications have no card, capability, or navigation entry", () => {
  for (const id of ["motion-compositor", "interview-assistant"]) {
    expect(APPLICATION_DEFINITIONS.some((app) => app.id === id)).toBe(false);
    expect(
      APPLICATION_MODULES.some((app) => app.matchPath(`/apps/${id}`)),
    ).toBe(false);
    expect(parseRoute(`/apps/${id}`).page).toBe("apps");
  }
});
