import type { UiToMain } from "../messages";

/** Sends a message to the plugin main thread (figma.ui.onmessage). */
export function postToMain(msg: UiToMain) {
  parent.postMessage({ pluginMessage: msg }, "*");
}
