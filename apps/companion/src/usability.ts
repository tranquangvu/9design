import { z } from "zod";

/**
 * Simulated usability tests: personas (after Impeccable's critique personas,
 * github.com/pbakaus/impeccable, Apache-2.0) walk a task through the
 * prototype, one fresh-context turn each, with read-only canvas tools and a
 * map of where each element leads. They report their steps, where they got
 * stuck and why. No substitute for real users; good at catching the obvious.
 */

export const PERSONAS = {
  "first-timer":
    "Jordan, a first-time user: never used a product like this, reads labels literally, hesitates at unfamiliar icons and jargon, looks for guidance, gives up when the next step is unclear.",
  "power-user":
    "Alex, an impatient expert: knows similar products, skips text, wants the shortest path, notices extra steps, missing shortcuts and slow confirmations.",
  accessibility:
    "Sam, who uses a screen reader and keyboard and has low vision: relies on visible labels, contrast, text size, logical order and focus states; cannot use hover-only or color-only cues.",
  "mobile-on-the-go":
    "Casey, on a phone with one thumb and frequent interruptions: needs primary actions in reach at the bottom, large tap targets, little typing, and the state kept when coming back.",
} as const;
export type PersonaId = keyof typeof PERSONAS;

export const SubmitUsabilityInput = z.object({
  completed: z.boolean().describe("Did you complete the task?"),
  steps: z
    .array(z.object({ screen: z.string().max(80), action: z.string().max(200), thought: z.string().max(300) }))
    .max(20)
    .describe("What you did on each screen and what you thought, in order"),
  issues: z
    .array(
      z.object({
        severity: z.enum(["P0", "P1", "P2", "P3"]),
        nodeId: z.string().max(40).optional().describe("Figma id of the layer the problem is on"),
        problem: z.string().min(1).max(300).describe("What went wrong for you, specifically"),
        fix: z.string().min(1).max(300),
      }),
    )
    .max(8),
  summary: z.string().max(400),
});
export type SubmitUsabilityInput = z.infer<typeof SubmitUsabilityInput>;

export function personasFor(mobile: boolean): PersonaId[] {
  return mobile ? ["first-timer", "mobile-on-the-go", "accessibility"] : ["first-timer", "power-user", "accessibility"];
}

export function usabilityPrompt(persona: PersonaId, task: string, screens: { id: string; name: string }[]): string {
  return `You are taking part in a usability test of a design prototype. Stay in character the whole time.
You are ${PERSONAS[persona]}

Your task: ${task}

The prototype's screens: ${screens.map((s, i) => `${i + 1}. "${s.name}" (id ${s.id})`).join(", ")}. You start on the first one.
How to use it: look at the current screen with screenshot (its id); call prototype_map to see which elements lead where (that is what tapping or clicking them does). Move screen by screen like a real person would: pick what you would actually tap, based only on what you see, then look at where it leads. Do not use knowledge of how it was built.
Note every moment of hesitation, confusion, a wrong turn, or something you could not do. Stop when you finish the task or would give up (at most 12 steps).
Then call submit_usability once: whether you completed the task, your steps with your thoughts, the problems you hit (with layer ids when you can point at them) and a fix for each, and a two-sentence summary.`;
}

export function usabilityReport(results: { persona: PersonaId; result: SubmitUsabilityInput | null }[]): string {
  return results
    .map(({ persona, result }) => {
      const who = PERSONAS[persona].split(":")[0];
      if (!result) return `• ${who}: did not finish the test.`;
      const issues = result.issues.map((i) => `   - [${i.severity}] ${i.problem} → ${i.fix}`).join("\n");
      return `• ${who}: ${result.completed ? "completed" : "did not complete"} the task in ${result.steps.length} steps. ${result.summary}${issues ? `\n${issues}` : ""}`;
    })
    .join("\n");
}
