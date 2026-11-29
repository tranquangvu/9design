import { VERSION } from "../version";

/** A newer published companion, checked once per process in the background (undefined offline or until known). */
let update: string | undefined;

void import("../doctor")
  .then(async ({ latestVersion, newer }) => {
    const latest = await latestVersion();
    if (latest && newer(latest, VERSION)) update = latest;
  })
  // The check is a courtesy: never let it surface as an unhandled rejection.
  .catch(() => undefined);

/** The newer version to tell the plugin about, if the check found one. */
export const availableUpdate = () => update;
