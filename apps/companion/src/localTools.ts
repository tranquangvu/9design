import { join } from "node:path";
import { z } from "zod";
import { writePrivate } from "./config";
import { addMemory } from "./memory";
import { projectDir } from "./sessions";
import { loadSkills } from "./skills";

/** Tools that run inside the companion (filesystem), not on the Figma canvas. */

export interface LocalToolContext {
  projectId: string;
  /** Show a short notice in the plugin. */
  notify(text: string): void;
  /** Tell the plugin the workspace files (brief, memory, skills) changed. */
  workspaceChanged(): void;
}

interface LocalTool<S extends z.ZodType> {
  description: string;
  schema: S;
  run(input: z.infer<S>, ctx: LocalToolContext): Promise<unknown>;
}

const define = <S extends z.ZodType>(t: LocalTool<S>) => t;

export const LOCAL_TOOLS = {
  load_skill: define({
    description: "Load the full instructions of a skill listed in the system prompt. Call it before designing when a skill matches.",
    schema: z.object({ name: z.string().describe("Skill name from the Skills list") }),
    async run({ name }, ctx) {
      const skills = await loadSkills(ctx.projectId);
      const skill = skills.find((s) => s.name === name);
      if (!skill) throw new Error(`No skill named "${name}". Available: ${skills.map((s) => s.name).join(", ") || "none"}`);
      return `# Skill: ${skill.name}\n\n${skill.body}`;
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
export const DEFAULT_LOCAL_TOOLS: LocalToolName[] = ["load_skill", "remember"];
