import type { Metadata } from "next";
import { Frame } from "@/components/frame";
import { Bullets, Code, DocSection, Ext, Note, Outline } from "@/components/prose";
import { GITHUB_URL } from "@/lib/site";

/**
 * The published privacy policy: the public URL the Figma Community listing and its data security
 * form ask for. PRIVACY.md in the repository is the same text and points here; change both.
 */

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "9design runs no server and collects nothing. What stays on your computer, what leaves it and only when you use it, and how to delete everything.",
};

/** The day the text below last changed, shown on the page so people can tell it apart. */
const UPDATED = "5 December 2026";

const SECTIONS = [
  { id: "stays", label: "What stays on your computer" },
  { id: "leaves", label: "What leaves it" },
  { id: "figma-file", label: "In the Figma file" },
  { id: "deleting", label: "Deleting your data" },
] as const;

export default function PrivacyPage() {
  return (
    <div className="pt-24 pb-16">
      <Frame label="Privacy" meta="Policy">
        <div className="grid gap-12 lg:grid-cols-[200px_minmax(0,1fr)]">
          <Outline sections={SECTIONS} />

          <article className="max-w-3xl min-w-0">
            <p className="text-sm font-medium text-brand">Privacy</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
              We collect nothing
            </h1>
            <p className="mt-4 max-w-[60ch] text-lg text-muted">
              9design has two parts: a Figma plugin, and the 9design companion app that runs on your own computer. There
              is no 9design server and no 9design account.
            </p>
            <p className="mt-3 text-sm text-faint">Last updated {UPDATED}</p>

            <DocSection id="stays" title="What stays on your computer">
              <Bullets>
                <li>
                  Your designs, prompts and chat sessions, project briefs, memory, skills, exports, evals and spend
                  totals are stored in <Code>~/.9design</Code> on your computer.
                </li>
                <li>
                  API keys, the Figma token and photo service keys are stored in your operating system&apos;s keychain,
                  or in <Code>~/.9design/config.json</Code> (readable only by you) when there is no keychain.
                </li>
                <li>
                  The plugin talks only to the companion on <Code>localhost</Code>. It has no other network access.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="leaves" title="What leaves your computer, and only when you use it">
              <Bullets>
                <li>
                  <b className="text-ink">The model you pick for a prompt.</b> It receives the prompt, the context the
                  agent needs (the selected layers, screenshots of the design, the project brief, your memory and
                  instructions, attached images) and the tool results.
                  <ul className="mt-2 list-disc space-y-2 pl-5 marker:text-faint">
                    <li>
                      With an API key, this goes directly from the companion to that provider (Anthropic, OpenAI,
                      Google, or the OpenAI-compatible endpoint you set), under your agreement with them.
                    </li>
                    <li>
                      With Claude Code or Codex, the CLI you installed sends it, under your plan with that vendor.
                    </li>
                  </ul>
                </li>
                <li>
                  <b className="text-ink">Fonts and icons.</b> Google Fonts (<Code>fonts.googleapis.com</Code>,{" "}
                  <Code>fonts.gstatic.com</Code>) and Iconify (<Code>api.iconify.design</Code>), fetched to draw
                  designs.
                </li>
                <li>
                  <b className="text-ink">Images in designs.</b> Images are downloaded from the public https URLs in the
                  design. When you add a key, photos come from Unsplash or Pexels, which receive the search terms;
                  Unsplash is notified when a photo is used, as its terms require.
                </li>
                <li>
                  <b className="text-ink">
                    Brand import (<Code>/brand</Code>).
                  </b>{" "}
                  The companion fetches the website you name.
                </li>
                <li>
                  <b className="text-ink">Design references.</b> When the agent looks at real UI for reference, the
                  companion opens pages of the built-in reference sites (shadcnspace.com, shadcnblocks.com,
                  motionsites.ai) and of sites you saved or linked yourself, in a separate headless browser that keeps
                  no cookies and signs in nowhere. Once a week it also reads the listing pages of the built-in sites to
                  keep a local catalog, one page at a time and honoring robots.txt; turn this off in the Project panel
                  or with <Code>NINEDESIGN_REFERENCE_SYNC=off</Code>. Pages already seen are kept in{" "}
                  <Code>~/.9design</Code> for two weeks.
                </li>
                <li>
                  <b className="text-ink">
                    Figma comments (<Code>/comments</Code>).
                  </b>{" "}
                  The companion reads and replies to the file&apos;s comments through the Figma API with your token.
                </li>
                <li>
                  <b className="text-ink">Update checks.</b> The companion asks the npm registry for the latest version.
                  Turn this off with <Code>NINEDESIGN_UPDATE_CHECK=off</Code>.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="figma-file" title="In the Figma file">
              <Bullets>
                <li>
                  The plugin stores a project id and, for your team, the team kit (design system, project brief, project
                  memory, project skills) in the file&apos;s plugin data. Everyone with access to the file can read it.
                </li>
                <li>Your keys, personal instructions and personal memory are never stored in the file.</li>
              </Bullets>
            </DocSection>

            <DocSection id="deleting" title="Deleting your data">
              <p>
                Delete <Code>~/.9design</Code>, and remove the keys from your keychain (entries named like{" "}
                <Code>anthropic-api-key</Code>, <Code>figma-token</Code>, <Code>unsplash-photo-key</Code>).
              </p>
              <Note>
                Questions, or something here that does not match what you see? Open an issue on{" "}
                <Ext href={`${GITHUB_URL}/issues`}>GitHub</Ext>. The same text lives in{" "}
                <Ext href={`${GITHUB_URL}/blob/main/PRIVACY.md`}>PRIVACY.md</Ext> in the repository, so its history is
                public.
              </Note>
            </DocSection>
          </article>
        </div>
      </Frame>
    </div>
  );
}
