import { join } from "node:path";
import type { CanvasToolName } from "@9design/shared";
import { z } from "zod";
import { writePrivate } from "./config";
import { htmlDesign, liveComponents, loadDesignSystem } from "./design/system";
import { htmlToDsl } from "./html";
import { addMemory } from "./memory";
import { projectDir } from "./sessions";
import { loadSkills, readSkillFile, skillBriefing } from "./skills";

/** Tools that run inside the companion (filesystem), not on the Figma canvas. */

export interface LocalToolContext {
  projectId: string;
  /** Show a short notice in the plugin. */
  notify(text: string): void;
  /** Tell the plugin the workspace files (brief, memory, skills) changed. */
  workspaceChanged(): void;
  /** Run a canvas tool in the plugin (render_html ends in a render call). */
  callTool(name: CanvasToolName, input: unknown): Promise<unknown>;
  signal?: AbortSignal;
}

interface RenderResult {
  rootId: string;
  created: Record<string, string>;
  warnings: string[];
}

export const RENDER_HTML_DESCRIPTION =
  "Create a design on the Figma canvas from HTML + Tailwind CSS v4, or replace an existing node (replaceId). " +
  "The page is laid out in a headless browser at the given width and converted to editable auto-layout layers " +
  "(flex/grid → auto layout, text with rich styles, gradients, shadows, blur, borders, radius, images, icons). " +
  "Returns the root's Figma id, Figma ids for elements with an id attribute, and conversion warnings.";

interface LocalTool<S extends z.ZodType> {
  description: string;
  schema: S;
  run(input: z.infer<S>, ctx: LocalToolContext): Promise<unknown>;
}

const define = <S extends z.ZodType>(t: LocalTool<S>) => t;

export const LOCAL_TOOLS = {
  render_html: define({
    description: RENDER_HTML_DESCRIPTION,
    schema: z.object({
      html: z
        .string()
        .min(1)
        .max(400_000)
        .describe("Static HTML (a fragment or a full document) styled with Tailwind classes and/or <style>. No JavaScript (it does not run)"),
      width: z
        .number()
        .int()
        .min(160)
        .max(4096)
        .optional()
        .describe("Frame width in px: 1440 desktop (default), 390 mobile, 768 tablet. With replaceId it defaults to the replaced layer's width"),
      height: z
        .number()
        .int()
        .min(100)
        .max(20_000)
        .optional()
        .describe("Fixed frame height (e.g. 844 for one mobile screen). Omit to fit the content"),
      name: z.string().max(100).optional().describe("Layer name of the root frame"),
      replaceId: z.string().optional().describe("Figma node id to replace in place (from get_selection or an earlier result)"),
    }),
    async run({ html, width: requestedWidth, height, name, replaceId }, ctx) {
      // Replacing a layer: lay the HTML out at that layer's width unless told otherwise.
      // Replacing a layer: lay the HTML out at that layer's width and keep its name, unless told otherwise.
      let width = requestedWidth ?? 1440;
      let layerName = name;
      if (replaceId && (!requestedWidth || !name)) {
        try {
          const info = (await ctx.callTool("node_info", { ids: [replaceId] })) as { nodes: { width: number; name: string }[] };
          const old = info.nodes[0];
          if (old?.width && !requestedWidth) width = Math.max(160, Math.min(4096, Math.round(old.width)));
          if (old?.name && !name && !/data-name\s*=/.test(html.split(">")[0] ?? "")) layerName = old.name;
        } catch {
          // keep the defaults
        }
      }
      const ds = await loadDesignSystem(ctx.projectId);
      const converted = await htmlToDsl({
        html,
        width,
        ...(height ? { height } : {}),
        ...(layerName ? { name: layerName } : {}),
        ...(ctx.signal ? { signal: ctx.signal } : {}),
        ...(ds ? { design: htmlDesign(ds.system, await liveComponents(ds, ctx.callTool)) } : {}),
      });
      // Designs render in the project's appearance (a mode of the Theme collection, once it is in the file).
      const mode = ds?.appliedAt ? (ds.system.mode === "dark" ? "Dark" : "Light") : undefined;
      const rendered = (await ctx.callTool("render", {
        nodes: converted.nodes,
        ...(replaceId ? { replaceId } : {}),
        ...(mode ? { mode } : {}),
      })) as RenderResult;
      const ids = Object.fromEntries(
        Object.entries(converted.ids).flatMap(([htmlId, dslId]) => (rendered.created?.[dslId] ? [[htmlId, rendered.created[dslId]]] : [])),
      );
      const warnings = [...converted.warnings, ...(rendered.warnings ?? [])];
      return {
        rootId: rendered.rootId,
        layers: converted.nodes.length,
        ...(Object.keys(ids).length ? { ids } : {}),
        ...(warnings.length ? { warnings: warnings.slice(0, 30) } : {}),
      };
    },
  }),

  load_skill: define({
    description: "Load the full instructions of a skill listed in the system prompt. Call it before designing when a skill matches.",
    schema: z.object({ name: z.string().describe("Skill name from the Skills list") }),
    async run({ name }, ctx) {
      const skills = await loadSkills(ctx.projectId);
      const skill = skills.find((s) => s.name === name);
      if (!skill) throw new Error(`No skill named "${name}". Available: ${skills.map((s) => s.name).join(", ") || "none"}`);
      return skillBriefing(skill);
    },
  }),

  read_skill_file: define({
    description: "Read a reference file of a skill (Markdown and other text files listed by load_skill), e.g. references/layout.md.",
    schema: z.object({
      skill: z.string().describe("Skill name"),
      path: z.string().min(1).max(300).describe("Path inside the skill folder, as listed by load_skill"),
    }),
    async run({ skill: name, path }, ctx) {
      const skill = (await loadSkills(ctx.projectId, { includeDisabled: true })).find((s) => s.name === name);
      if (!skill) throw new Error(`No skill named "${name}".`);
      return readSkillFile(skill, path);
    },
  }),

  remember: define({
    description:
      "Save a durable preference or decision to long-term memory. Only for lasting preferences the user states or things they ask you to remember.",
    schema: z.object({
      scope: z.enum(["user", "project"]).describe("user = personal taste across all projects; project = this file's product/brand"),
      text: z.string().min(3).max(500).describe("One self-contained sentence"),
    }),
    async run({ scope, text }, ctx) {
      const item = await addMemory(scope, ctx.projectId, text);
      ctx.notify(`Remembered (${scope}): ${text}`);
      ctx.workspaceChanged();
      return { saved: item, scope };
    },
  }),

  write_project_brief: define({
    description: "Write the project's PROJECT.md brief (replaces the existing one). Only used by /init.",
    schema: z.object({ markdown: z.string().min(20).max(20_000) }),
    async run({ markdown }, ctx) {
      await writePrivate(join(projectDir(ctx.projectId), "PROJECT.md"), markdown.trim() + "\n");
      ctx.notify("Project brief saved (PROJECT.md)");
      ctx.workspaceChanged();
      return { saved: true };
    },
  }),
} as const;

export type LocalToolName = keyof typeof LOCAL_TOOLS;

/** Local tools available on every normal turn. */
export const DEFAULT_LOCAL_TOOLS: LocalToolName[] = ["render_html", "load_skill", "read_skill_file", "remember"];
