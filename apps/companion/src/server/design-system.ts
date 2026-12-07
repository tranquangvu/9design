import {
  hasOwnDesignSystem,
  parseDesignSystem,
  STYLE_PRESETS,
  type DesignSystem,
  type DesignSurvey,
  type DesignSystemState,
  type FileDesignSummary,
  type RenderResult,
} from "@9design/shared";

import { componentsHtml, INTERACTIVE_SETS } from "../design/components";
import { defaultIcons, ensureIcons, resolveIconRefs, SLOT_ICONS } from "../design/icons";
import { learnDesignSystem } from "../design/learn";
import {
  applyPayload,
  deleteDesignSystem,
  designSystemPrompt,
  htmlDesign,
  iconName,
  loadDesignSystem,
  loadFileDesignSystem,
  loadLearnedDesign,
  saveDesignSystem,
  saveFileDesignSystem,
  saveLearnedDesign,
  STYLE_GUIDE_PAGE,
  styleGuideHtml,
} from "../design/system";
import { htmlToDsl } from "../html";
import type { Connection } from "./connection";
import type { CanvasCall } from "./edit-tracking";
import { errorText } from "./util";

/** Why a new design is sent back while the project has no design system. */
export const NO_SYSTEM_REMINDER =
  'This project has no design system yet, so nothing was drawn. Choose one for this product first (see "Design system (none yet)"): call set_design_system with every choice (brandColor or accent, baseColor, font, headingFont, radius, mode, style, icons), then call render_html again. A graphic (banner, poster, social post, illustration, …) needs none: call render_html again with kind "graphic".';

/** What apply_design_system reports back from the plugin. */
interface Applied {
  variables: number;
  textStyles: number;
  warnings: string[];
}

/**
 * The project's design system for one connection: saved from the panel or by the model
 * (set_design_system), proposed by a plan or learned from the file before the first design, and written into the file.
 */
export class DesignSystems {
  /** Set while the system is being written into the file: a second write would fight over the same nodes. */
  private applying = false;
  /** Settles when a write started from the panel ends: a prompt sent meanwhile waits for it. */
  private written: Promise<unknown> = Promise.resolve();
  /** The running setup before a first design, shared by parallel renders. */
  private ensuring?: Promise<string | null>;
  /** The design system could not be written into this file: do not try on every render. */
  private ensureFailed = false;
  /** The file was checked for a design system of its own (once per connection). */
  private detected?: Promise<void>;

  constructor(private conn: Connection) {}

  /**
   * A design system being written from the panel finishes first: a turn that drew alongside it would
   * use the old components and tokens, and its canvas calls would interleave with the write.
   */
  async settled(): Promise<void> {
    if (!this.applying) return;
    this.conn.send({ type: "notice", text: "Waiting for the design system to finish writing into the file…" });
    await this.written.catch(() => undefined);
  }

  /** set_design_system from a model: validate, save and apply like the panel does. */
  async setFromTool(raw: DesignSystem): Promise<string> {
    if (!parseDesignSystem(raw)) throw new Error("Invalid design system settings.");
    if ((this.conn.context.editor ?? "figma") !== "figma")
      throw new Error("Design systems are written into Figma design files, not FigJam or Slides.");
    if (this.applying)
      throw new Error("The design system is being written into the file right now; try again in a moment.");
    if (await loadFileDesignSystem(this.conn.projectId))
      throw new Error(
        "This file has its own design system and the user keeps it, so no 9design system is added. Design with the file's tokens, text styles and components from get_design_context. (The user can switch in the Design System panel.)",
      );

    // Called by the model inside its own turn: apply now, not after the turn.
    const failed = await this.set(raw, true, true);
    const state = await loadDesignSystem(this.conn.projectId);
    if (!state?.appliedAt) throw new Error(failed ?? "Saved, but it could not be written into the file.");

    // The prompt of this turn was built before the system existed: hand the model its tokens now.
    return `Design system saved and written into the file (${state.components?.length ?? 0} components). From now on:\n\n${designSystemPrompt(state.system, state.components)}`;
  }

  /**
   * A new design in a Figma file whose project has no design system: set one up first, so the
   * design binds to tokens like every later one: the one the current plan proposed, else the style
   * of the file's existing screens. Without either the design is sent back until the model chooses
   * one with set_design_system; there is no default. Parallel renders share the setup.
   */
  ensure(): Promise<string | null> {
    this.ensuring ??= this.setUp().finally(() => (this.ensuring = undefined));
    return this.ensuring;
  }

  private async setUp(): Promise<string | null> {
    if (process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM === "off" || (this.conn.context.editor ?? "figma") !== "figma")
      return null;
    if (await loadDesignSystem(this.conn.projectId)) return null;
    if (this.applying || this.ensureFailed) return null;
    // A file with a design system of its own keeps it: designs use its tokens, not a second system.
    await this.detect();
    if (await loadFileDesignSystem(this.conn.projectId)) return null;

    const setup = await this.fallback();
    // No default: the model chooses one for the product, so designs do not all start from the same look.
    if (!setup) throw new Error(NO_SYSTEM_REMINDER);
    this.conn.send({ type: "notice", text: setup.notice });
    try {
      return `${setup.told} ${await this.setFromTool(setup.system)}`;
    } catch (err) {
      // The design still renders, with plain values.
      this.ensureFailed = true;
      this.conn.send({ type: "error", message: `Could not set up the design system: ${errorText(err)}` });
      return null;
    }
  }

  /** The system to set up before a first design, with what to tell the user and the model; null: the model must choose one. */
  private async fallback(): Promise<{ system: DesignSystem; notice: string; told: string } | null> {
    const summary = (ds: DesignSystem) => [ds.font, ds.brandColor, ds.mode].filter(Boolean).join(", ");

    // The plan the user saw (and approved, when approvals are on) chose it for the product.
    const flow = this.conn.flows.current;
    const plan = this.conn.plans.current;
    const planned =
      (flow?.status !== "awaiting_approval" ? flow?.designSystem : undefined) ??
      (plan && plan.approval !== "pending" ? plan.designSystem : undefined);
    if (planned)
      return {
        system: planned.system,
        notice: `The design system from the plan is set up first (${summary(planned.system)}): every design binds to its tokens. Change it any time in the Design System panel.`,
        told: "The design system the plan proposed was applied before this render (layers that match it are bound). Use its tokens from now on.",
      };

    // Existing screens with a style of their own: the system matches them.
    const learned = (await loadLearnedDesign(this.conn.projectId))?.learned.system;
    if (learned)
      return {
        system: learned,
        notice: `This file has no design system yet, so one is set up from your existing designs first (${summary(learned)}): every design binds to its tokens. Change it any time in the Design System panel.`,
        told: "There was no design system, so one learned from the file's existing designs was applied before this render (their fonts, colors and radius; layers that match it are bound). Use its tokens from now on.",
      };

    return null;
  }

  /**
   * Before a turn in a project with no design system yet: does the file have one of its own? Then the
   * project keeps it (saved, so the prompt says so) and 9design never adds a system of its own. Once per connection.
   */
  detect(): Promise<void> {
    this.detected ??= this.detectOnce().catch(() => undefined);
    return this.detected;
  }

  private async detectOnce() {
    const { projectId } = this.conn;
    if (process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM === "off" || (this.conn.context.editor ?? "figma") !== "figma")
      return;
    if ((await loadDesignSystem(projectId)) || (await loadFileDesignSystem(projectId))) return;

    const raw = (await this.conn.callTool("file_design_system", {}, "agent")) as Partial<FileDesignSummary> | null;
    const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
    const summary: FileDesignSummary = {
      colors: count(raw?.colors),
      textStyles: count(raw?.textStyles),
      components: count(raw?.components),
      libraryComponents: count(raw?.libraryComponents),
    };
    if (!hasOwnDesignSystem(summary)) return this.learn();
    await saveFileDesignSystem(projectId, { since: new Date().toISOString(), detected: true, summary });

    const parts = [
      summary.colors && `${summary.colors} colors`,
      summary.textStyles && `${summary.textStyles} text styles`,
      summary.components && `${summary.components} components`,
      summary.libraryComponents && `${summary.libraryComponents} library components`,
    ].filter(Boolean);
    this.conn.notify(
      `This file already has its own design system (${parts.join(", ")}), so 9design designs with it and adds none of its own. To use a 9design system instead, apply one in the Design System panel.`,
    );
    await this.conn.sendWorkspace();
  }

  /**
   * No design system anywhere, maybe screens: learn their fonts, colors and radius, so the system the
   * model (or the setup before a first design) sets up matches them. Learned again on every connection: designs change.
   */
  private async learn() {
    const survey = (await this.conn.callTool("survey_designs", {}, "agent")) as DesignSurvey | null;
    const learned = survey && Array.isArray(survey.fonts) ? learnDesignSystem(survey) : null;
    await saveLearnedDesign(
      this.conn.projectId,
      learned ? { at: new Date().toISOString(), frames: survey?.frames ?? 0, learned } : null,
    );
    if (learned) await this.conn.sendWorkspace();
  }

  /** The user keeps the file's own design system ("This file already has its own styles"), or stops keeping it. */
  async useFileSystem(enabled: boolean) {
    await saveFileDesignSystem(
      this.conn.projectId,
      enabled ? { since: new Date().toISOString(), detected: false } : null,
    );
    await this.conn.sendWorkspace();
  }

  /**
   * Save the project's design system and, with apply, write it into the file: Theme variables
   * (Light/Dark), text styles, components and a style guide page. `inTurn`: the model asked for it
   * inside its own turn (the panel has to wait for a turn to end).
   */
  /** Returns why the system could not be written into the file, if it was not. */
  async set(raw: unknown, apply: boolean, inTurn = false): Promise<string | undefined> {
    const system = parseDesignSystem(raw);
    if (!system) {
      this.conn.send({ type: "error", message: "Invalid design system settings." });
      return "Invalid design system settings.";
    }

    const prev = await loadDesignSystem(this.conn.projectId);
    const state: DesignSystemState = { ...(prev ?? {}), system };
    await saveDesignSystem(this.conn.projectId, state);

    let failed: string | undefined;
    if (apply) {
      if ((this.conn.turnRunning && !inTurn) || this.applying) {
        this.conn.send({
          type: "error",
          message: "Saved. Wait for the current turn to finish, then apply the design system again.",
        });
      } else {
        this.applying = true;
        const writing = this.apply(state, inTurn, !!prev?.appliedAt);
        this.written = writing;
        try {
          failed = await writing;
        } finally {
          this.applying = false;
        }
        // Refused (the file's own styles would be overwritten): a system that is not in the file is not the project's.
        if (failed && !prev) await deleteDesignSystem(this.conn.projectId);
        // Applied: the project now designs with this system, not the file's own.
        else if (!failed) await saveFileDesignSystem(this.conn.projectId, null);
      }
    }

    await this.conn.sendWorkspace();
    return failed;
  }

  private async apply(state: DesignSystemState, stayOnPage: boolean, adopt: boolean) {
    const call: CanvasCall = (name, input) => this.conn.callTool(name, input, "agent");

    // Inside a turn the style guide is drawn in the background: the user (and the next design) stay on their page.
    const back = stayOnPage
      ? await call("use_page", {})
          .then((r) => (r as { previous: string }).previous)
          .catch(() => undefined)
      : undefined;
    try {
      return await writeDesignSystem(this.conn, call, state, adopt);
    } finally {
      if (back && back !== STYLE_GUIDE_PAGE) await call("use_page", { name: back }).catch(() => undefined);
    }
  }
}

/**
 * Write the system into the file: variables and text styles, then components, then the style guide.
 * `adopt`: the project wrote it here before, so same-named variables and styles are its own. Returns
 * why nothing was written, if so.
 */
async function writeDesignSystem(
  conn: Connection,
  call: CanvasCall,
  state: DesignSystemState,
  adopt: boolean,
): Promise<string | undefined> {
  const { system } = state;
  let applied: Applied;
  try {
    applied = (await call("apply_design_system", { ...applyPayload(system), adopt })) as Applied;
  } catch (err) {
    const message = `Could not write the design system into the file: ${errorText(err)}`;
    conn.send({ type: "error", message });
    return message;
  }
  state.appliedAt = new Date().toISOString();
  await saveDesignSystem(conn.projectId, state);

  // Variables and modes the plan refuses repeat on every apply; problems with components or the guide go first.
  const warnings: string[] = [];
  const mode = system.mode === "dark" ? "Dark" : "Light";

  let made = "";
  try {
    const count = await writeComponents(conn.projectId, call, state, mode, warnings);
    made = `, ${count} components`;
  } catch (err) {
    warnings.push(`Components skipped: ${errorText(err)}`);
  }

  let guide = "";
  try {
    await writeStyleGuide(conn, call, state, mode, warnings);
    guide = `, and a style guide on the "${STYLE_GUIDE_PAGE}" page`;
  } catch (err) {
    warnings.push(`Style guide skipped: ${errorText(err)}`);
  }

  conn.send({
    type: "notice",
    text: `Design system applied: ${applied.variables} variables, ${applied.textStyles} text styles${made}${guide}.`,
  });
  warnings.push(...(applied.warnings ?? []));
  // Several components can hit the same problem (one missing icon): say it once.
  if (warnings.length) conn.send({ type: "error", message: [...new Set(warnings)].slice(0, 3).join(" ") });
  return undefined;
}

/**
 * Base components (Button, Badge, Input, …) as real component sets; instances of the previous
 * ones move over. Returns how many were made.
 */
async function writeComponents(
  projectId: string,
  call: CanvasCall,
  state: DesignSystemState,
  mode: "Dark" | "Light",
  warnings: string[],
): Promise<number> {
  const { system } = state;
  const style = STYLE_PRESETS.find((s) => s.id === system.style)!.title;

  // Icon components first: the Button's icon slots are instances of them.
  const icons = await ensureIcons(projectId, defaultIcons(system), call, state).catch(
    () => ({}) as Record<string, string>,
  );
  const slot = (name: string) => icons[iconName(system, name)];
  const slots =
    slot(SLOT_ICONS.leading) && slot(SLOT_ICONS.trailing) && slot(SLOT_ICONS.only)
      ? {
          leading: slot(SLOT_ICONS.leading)!,
          trailing: slot(SLOT_ICONS.trailing)!,
          only: slot(SLOT_ICONS.only)!,
          icon: slot,
        }
      : undefined;
  if (!slots) warnings.push("Icon components could not be made: buttons have no icon slots.");

  const converted = await htmlToDsl({
    html: componentsHtml(system, style, slots),
    width: 1200,
    design: htmlDesign(system),
  });
  const rendered = (await call("render", { nodes: converted.nodes, page: STYLE_GUIDE_PAGE, mode })) as RenderResult;
  const components = rendered.components ?? [];
  if (state.components?.length || state.componentsId) {
    await call("swap_components", {
      from: (state.components ?? []).map((c) => c.id),
      to: components.map((c) => c.id),
      removeIds: state.componentsId ? [state.componentsId] : [],
    });
  }
  state.components = components;
  state.componentsId = rendered.rootId;

  // Hover and pressed states play in prototypes (interactive components).
  const interactive = components.filter((c) => INTERACTIVE_SETS.includes(c.name)).map((c) => c.id);
  if (interactive.length) await call("wire_states", { setIds: interactive }).catch(() => undefined);
  await saveDesignSystem(projectId, state);

  warnings.push(...rendered.warnings.slice(0, 3));
  return components.length;
}

/** The style guide page, drawn in place of the previous one. */
async function writeStyleGuide(
  conn: Connection,
  call: CanvasCall,
  state: DesignSystemState,
  mode: "Dark" | "Light",
  warnings: string[],
) {
  const converted = await htmlToDsl({
    html: styleGuideHtml(state.system, conn.context.fileName || "Project"),
    width: 1440,
    design: htmlDesign(state.system, state.components),
  });
  warnings.push(...(await resolveIconRefs(conn.projectId, converted.nodes as Record<string, unknown>[], call)));

  const rendered = (await call("render", {
    nodes: converted.nodes,
    page: STYLE_GUIDE_PAGE,
    mode,
    ...(state.styleGuideId ? { replaceId: state.styleGuideId } : {}),
  })) as { rootId: string };
  state.styleGuideId = rendered.rootId;
  await saveDesignSystem(conn.projectId, state);
}
