import { setModelEffort } from "../model-tuning";
import { join } from "node:path";
import { tilde } from "../terminal";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { isApiProvider, type ApiProviderId, type ClientMessage, type Workspace } from "@9design/shared";

import { projectFileKey, verifyFigmaToken } from "../comments";
import {
  HOME,
  readOptional,
  removePhotoKey,
  resolveFigmaToken,
  saveConfig,
  storeFigmaToken,
  storePhotoKey,
  writePrivate,
} from "../config";
import { loadDesignSystem, loadFileDesignSystem, loadLearnedDesign } from "../design/system";
import { deleteMemory, readMemory } from "../memory";
import { verifyPhotoKey } from "../photos";
import { providerLabel } from "../providers";
import { addReferenceLink, loadReferenceLinks, REFERENCE_SITES, removeReferenceLink } from "../reference";
import { clearReferenceCache, referenceCacheCount } from "../reference-cache";
import { libraryStatus, syncReferences } from "../reference-library";
import { projectDir } from "../sessions";
import { installSkills, removeSkill } from "../skill-install";
import { loadSkills, setSkillEnabled } from "../skills";
import { monthSpend } from "../spend";
import type { Connection } from "./connection";
import { checkScope, clipDoc } from "./inputs";
import { errorMessage, errorText, log } from "./util";

/**
 * The Project panel: what it shows (`buildWorkspace`) and the settings it changes (models, keys,
 * brief, memory, references, skills, design system). Prompts and turns are handled elsewhere.
 */

/** Everything the Project panel shows. Reads only: each part comes from its own file, so they are read in parallel. */
export async function buildWorkspace(conn: Connection): Promise<Workspace> {
  const { projectId, config } = conn;
  const [
    brief,
    instructions,
    user,
    project,
    skills,
    designSystem,
    spend,
    figmaToken,
    fileKey,
    photoKeys,
    links,
    cached,
    library,
    fileDesignSystem,
    learned,
  ] = await Promise.all([
    readOptional(join(projectDir(projectId), "PROJECT.md")),
    readOptional(join(HOME, "INSTRUCTIONS.md")),
    readMemory("user", projectId),
    readMemory("project", projectId),
    loadSkills(projectId, { includeDisabled: true }),
    loadDesignSystem(projectId),
    monthSpend(),
    resolveFigmaToken(config),
    projectFileKey(projectId),
    conn.photoKeys(),
    loadReferenceLinks(),
    referenceCacheCount(),
    libraryStatus(),
    loadFileDesignSystem(projectId),
    loadLearnedDesign(projectId),
  ]);

  return {
    projectId,
    brief: brief ?? "",
    instructions: instructions ?? "",
    memory: { user, project },
    skills: skills.map(({ name, description, source, enabled, origin }) => ({
      name,
      description,
      source,
      enabled,
      ...(origin ? { origin } : {}),
    })),
    // Shown in the plugin: `~` keeps the user's account name off the screen.
    paths: { home: tilde(HOME), project: tilde(projectDir(projectId)) },
    designSystem,
    fileDesignSystem,
    learnedDesignSystem: designSystem || fileDesignSystem ? null : (learned?.learned.system ?? null),
    autoReview: conn.autoReview(),
    approvePlans: conn.approvePlans(),
    spend: { ...spend, budgetUsd: config.budgetUsd ?? null },
    fastModel: config.fastModel ?? null,
    figma: { token: !!figmaToken, fileKey },
    photos: { unsplash: !!photoKeys.unsplash, pexels: !!photoKeys.pexels },
    onboarded: (config.onboarding ?? 0) >= ONBOARDING_VERSION,
    references: {
      builtin: REFERENCE_SITES,
      links,
      cached,
      library: { enabled: config.referenceSync !== false, ...library },
    },
  };
}

/**
 * The first-run steps (model, photo keys, Figma token). Every user goes through them once, existing users too;
 * raise it when a step is added that everyone should see.
 */
export const ONBOARDING_VERSION = 1;

/**
 * A settings message from the panel. Returns false for messages that are not settings (prompts,
 * tool results, sessions), which the connection handles itself.
 */
export async function handleSettingsMessage(conn: Connection, msg: ClientMessage): Promise<boolean> {
  const { config, catalog } = conn;

  switch (msg.type) {
    case "set_api_key":
      await setApiKey(conn, msg.provider, msg.key, msg.baseUrl);
      return true;
    case "remove_api_key":
      if (!isApiProvider(msg.provider)) throw new Error("Unknown provider");
      await catalog.removeKey(msg.provider);
      await conn.sendProviders();
      return true;
    case "set_default_model":
      await catalog.setDefault(msg.model);
      await conn.sendProviders();
      return true;
    case "refresh_providers":
      await conn.sendProviders(true);
      return true;

    case "set_photo_key":
      await setPhotoKey(conn, msg.provider, msg.key);
      return true;
    case "remove_photo_key":
      if (!["unsplash", "pexels"].includes(msg.provider)) return true;
      await removePhotoKey(config, msg.provider);
      break;
    case "set_figma_token": {
      const token = typeof msg.token === "string" ? msg.token.trim() : null;
      if (token) {
        try {
          await verifyFigmaToken(token);
        } catch (err) {
          conn.send({ type: "error", message: errorText(err) });
          return true;
        }
      }
      await storeFigmaToken(config, token || null);
      if (token) conn.notify("Figma token saved: /comments works through the file's comments.");
      break;
    }

    case "set_budget":
      config.budgetUsd = typeof msg.usd === "number" && msg.usd > 0 ? Math.round(msg.usd * 100) / 100 : undefined;
      await saveConfig(config);
      break;
    case "set_fast_model":
      if (msg.model) {
        try {
          catalog.checkRef(msg.model);
        } catch (err) {
          conn.send({ type: "error", message: errorMessage(err) });
          return true;
        }
      }
      config.fastModel = msg.model ?? undefined;
      await saveConfig(config);
      break;
    case "set_effort":
      try {
        catalog.checkRef(msg.model);
        setModelEffort(config, msg.model, msg.effort);
      } catch (err) {
        conn.send({ type: "error", message: errorMessage(err) });
        return true;
      }
      await saveConfig(config);
      await conn.sendProviders();
      break;
    case "set_auto_review":
      config.autoReview = msg.enabled === true;
      await saveConfig(config);
      break;
    case "set_approve_plans":
      config.approvePlans = msg.enabled === true;
      await saveConfig(config);
      break;
    case "finish_onboarding":
      config.onboarding = ONBOARDING_VERSION;
      await saveConfig(config);
      break;

    case "save_brief":
      await writePrivate(join(projectDir(conn.projectId), "PROJECT.md"), clipDoc(msg.text));
      break;
    case "save_instructions":
      await writePrivate(join(HOME, "INSTRUCTIONS.md"), clipDoc(msg.text));
      break;
    case "delete_memory":
      await deleteMemory(checkScope(msg.scope), conn.projectId, msg.index);
      break;

    case "add_reference":
      try {
        const note = typeof msg.note === "string" ? msg.note : undefined;
        const link = await addReferenceLink(String(msg.url ?? ""), note, msg.platform);
        conn.notify(`Reference added: ${new URL(link.url).hostname}`);
      } catch (err) {
        conn.send({ type: "error", message: errorMessage(err) });
        return true;
      }
      break;
    case "remove_reference":
      await removeReferenceLink(Number(msg.index));
      break;
    case "set_reference_sync":
      config.referenceSync = msg.enabled === true;
      await saveConfig(config);
      break;
    case "sync_references":
      await syncReferencesInBackground(conn);
      break;
    case "clear_reference_cache": {
      const count = await clearReferenceCache();
      conn.notify(
        count ? `Cleared ${count} cached reference page${count === 1 ? "" : "s"}.` : "No reference pages were cached.",
      );
      break;
    }

    case "set_design_system":
      await conn.designSystems.set(msg.system, msg.apply === true);
      return true;
    case "use_file_design_system":
      await conn.designSystems.useFileSystem(msg.enabled === true);
      return true;
    case "install_skill":
      await installSkill(conn, msg.source, msg.scope === "project" ? "project" : "user");
      return true;
    case "remove_skill":
      await removeSkill(msg.scope === "project" ? "project" : "user", conn.projectId, msg.name);
      conn.notify(`Removed skill ${msg.name}`);
      break;
    case "set_skill_enabled":
      await setSkillEnabled(conn.projectId, msg.name, msg.enabled === true);
      break;

    default:
      return false;
  }

  // The panel shows the change.
  await conn.sendWorkspace();
  return true;
}

async function setApiKey(conn: Connection, provider: ApiProviderId, key: string, baseUrl?: string) {
  if (!isApiProvider(provider)) throw new Error("Unknown provider");

  let storage: "keychain" | "file";
  try {
    storage = await conn.catalog.saveKey(provider, key, baseUrl);
  } catch (err) {
    const rejected =
      err instanceof Anthropic.AuthenticationError ||
      err instanceof OpenAI.AuthenticationError ||
      /\b(401|403)\b|API key not valid|invalid api key/i.test(errorMessage(err));
    const message = rejected
      ? `That key was rejected by ${providerLabel(provider)}.`
      : `Could not verify: ${errorMessage(err)}`;
    return conn.send({ type: "error", message });
  }

  conn.send({ type: "api_key_saved", provider, storage });
  log(`${provider} key saved (${storage})`);
  await conn.sendProviders();
}

async function setPhotoKey(conn: Connection, provider: unknown, raw: unknown) {
  if (provider !== "unsplash" && provider !== "pexels")
    return conn.send({ type: "error", message: "Invalid photo key" });
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!key) return conn.send({ type: "error", message: "Invalid photo key" });

  try {
    await verifyPhotoKey(provider, key);
  } catch (err) {
    return conn.send({ type: "error", message: errorText(err) });
  }
  await storePhotoKey(conn.config, provider, key);
  conn.notify(`${provider === "unsplash" ? "Unsplash" : "Pexels"} key saved: designs now use matching photos.`);
  await conn.sendWorkspace();
}

/** Not awaited: a sync takes minutes. The panel gets the status now and again when it is done. */
async function syncReferencesInBackground(conn: Connection) {
  void syncReferences({ links: await loadReferenceLinks(), log })
    .then((status) =>
      conn.notify(
        `Reference library updated: ${status.items} designs${status.newItems ? `, ${status.newItems} new` : ""}.`,
      ),
    )
    .catch((err) => conn.send({ type: "error", message: `Reference sync failed: ${errorMessage(err)}` }))
    .finally(() => void conn.sendWorkspace().catch(() => {}));
}

async function installSkill(conn: Connection, source: string, scope: "user" | "project") {
  try {
    const installed = await installSkills(String(source ?? ""), scope, conn.projectId);
    const files = installed.reduce((n, s) => n + s.files, 0);
    const skipped = installed.reduce((n, s) => n + s.skippedFiles, 0);
    conn.notify(
      `Installed ${installed.map((s) => s.name).join(", ")} (${files} files${skipped ? `, ${skipped} images/binaries/large files skipped` : ""}).`,
    );
  } catch (err) {
    conn.send({ type: "error", message: `Could not install the skill: ${errorText(err)}` });
  }
  await conn.sendWorkspace();
}
