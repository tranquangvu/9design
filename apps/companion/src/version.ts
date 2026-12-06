/** The companion's version (kept in step with package.json). */
export const VERSION = "0.7.0";

/**
 * The update command shown with an update notice. `--prefer-online` makes npm ask the registry: right
 * after a release its cached package data still names the old version, and a plain install reinstalls it.
 */
export const UPDATE_COMMAND = "npm i -g @9design/companion@latest --prefer-online";
