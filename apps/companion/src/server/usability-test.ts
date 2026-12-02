import type { ModelRef } from "@9design/shared";

import type { LocalToolName } from "../local-tools";
import { personasFor, usabilityPrompt, usabilityReport, type PersonaId, type SubmitUsabilityInput } from "../usability";
import type { Connection } from "./connection";

const USABILITY_LOCAL_TOOLS: LocalToolName[] = ["prototype_map", "submit_usability"];
const MAX_NOTES = 60;

export interface Screen {
  id: string;
  name: string;
  width: number;
}

/** Personas walk the task through the prototype, one fresh-context turn each; their problems become annotations. */
export async function usabilityTest(
  conn: Connection,
  sessionId: string | null,
  screens: Screen[],
  task: string,
  model: ModelRef | null,
) {
  const personas = personasFor((screens[0]?.width ?? 1440) <= 480);
  const results: { persona: PersonaId; result: SubmitUsabilityInput | null }[] = [];

  for (const persona of personas) {
    let submitted: SubmitUsabilityInput | null = null;
    conn.usabilityHooks = { frameIds: screens.map((s) => s.id), submit: (r) => (submitted = r) };
    try {
      const end = await conn.modelTurn(
        sessionId,
        `Usability test · ${persona}`,
        usabilityPrompt(persona, task, screens),
        conn.context,
        USABILITY_LOCAL_TOOLS,
        await conn.routine(model),
        false,
        { ephemeral: true, canvasTools: ["screenshot", "get_texts"], label: "Tester" },
      );
      conn.send(end);
      sessionId = conn.currentSessionId;
      if (["aborted", "error", "busy", "budget"].includes(end.stopReason)) break;
    } finally {
      conn.usabilityHooks = undefined;
    }
    results.push({ persona, result: submitted });
  }

  // Problems that point at a layer become Usability annotations there.
  const notes = results.flatMap(({ persona, result }) =>
    (result?.issues ?? [])
      .filter((i) => i.nodeId)
      .map((i) => ({
        nodeId: i.nodeId!,
        text: `**${i.severity} · ${persona}**: ${i.problem}\n→ ${i.fix}`,
        category: "Usability",
      })),
  );
  if (notes.length)
    await conn
      .callTool("annotate", { notes: notes.slice(0, MAX_NOTES), replace: false }, "agent")
      .catch(() => undefined);

  conn.notify(
    `Usability test: ${task}\n${usabilityReport(results)}${notes.length ? `\n${notes.length} problem(s) annotated on the layers (Usability).` : ""}\nSimulated users catch the obvious; test with real people before shipping.`,
  );
}
