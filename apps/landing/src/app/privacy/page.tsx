import type { Metadata } from "next";
import { Frame } from "@/components/frame";
import { Bullets, Code, DocSection, Ext, Note, SubHeading } from "@/components/prose";
import { GITHUB_URL } from "@/lib/site";

/**
 * The published privacy policy: the public URL the Figma Community listing and its data security
 * form ask for. PRIVACY.md in the repository is the same text and points here; change both.
 */

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "9design runs no server and collects nothing: no account, no analytics. What stays on your computer, what is sent out and only when you use it, and how to delete everything.",
};

/** The day the text below last changed, shown on the page so people can tell it apart. */
const UPDATED = "5 December 2026";

export default function PrivacyPage() {
  return (
    <div className="pt-6 pb-10 sm:pt-10 sm:pb-16">
      <Frame label="Privacy" meta="Policy">
        {/* Full width: a short policy, no outline beside it, so the text uses the whole frame. */}
        <article className="min-w-0 [&_li]:max-w-none! [&_p]:max-w-none!">
          <p className="text-sm font-medium text-brand">Privacy</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            We collect nothing
          </h1>
          <p className="mt-4 text-lg text-muted">
            9design has two parts: a Figma plugin, and the 9design companion app that runs on your own computer. There
            is no 9design server and no 9design account.
          </p>
          <p className="mt-3 text-sm text-faint">Last updated {UPDATED}</p>

          <DocSection id="summary" title="In short">
            <Bullets>
              <li>
                <b className="text-ink">No server, no account.</b> Everything 9design keeps is on your computer or in
                your Figma file.
              </li>
              <li>
                <b className="text-ink">No analytics or telemetry.</b> Neither the plugin, the companion nor this
                website counts, tracks or reports how you use them.
              </li>
              <li>
                <b className="text-ink">You choose who sees your work.</b> Prompts go only to the model you pick, with
                your own API key or your own Claude Code or Codex plan.
              </li>
              <li>
                <b className="text-ink">Open source.</b> Every request listed below can be checked in the{" "}
                <Ext href={GITHUB_URL}>source code</Ext>.
              </li>
            </Bullets>
          </DocSection>

          <DocSection id="data" title="Where your data goes">
            <SubHeading>Kept on your computer</SubHeading>
            <Bullets>
              <li>
                Your designs, prompts and chat sessions, project briefs, memory, skills, exports, evals and spend totals
                are stored in <Code>~/.9design</Code> on your computer, as plain files you can read.
              </li>
              <li>
                API keys, the Figma token and photo service keys are stored in your operating system&apos;s keychain, or
                in <Code>~/.9design/config.json</Code> (readable only by you) when there is no keychain. They are never
                sent to the plugin or written to logs.
              </li>
              <li>
                The plugin talks only to the companion on <Code>localhost</Code>, after you pair them with a code. It
                has no other network access. Its pairing token, window size and preferences are kept in Figma&apos;s own
                storage for the plugin, on your device.
              </li>
              <li>
                When you use Claude Code or Codex, the files a turn needs are written to <Code>~/.9design/run</Code>,
                readable only by you, and deleted when the turn ends.
              </li>
            </Bullets>

            <SubHeading>Sent out, only when you use it</SubHeading>
            <Bullets>
              <li>
                <b className="text-ink">The model you pick for a prompt.</b> It receives the prompt, the context the
                agent needs (the selected layers, screenshots of the design, the project brief, your memory and
                instructions, attached images) and the tool results.
                <ul className="mt-2 list-disc space-y-2 pl-5 marker:text-faint">
                  <li>
                    With an API key, this goes directly from the companion to that provider (Anthropic, OpenAI, Google,
                    or the OpenAI-compatible endpoint you set), under your agreement with them.
                  </li>
                  <li>With Claude Code or Codex, the CLI you installed sends it, under your plan with that vendor.</li>
                </ul>
              </li>
              <li>
                <b className="text-ink">Fonts and icons.</b> Google Fonts (<Code>fonts.googleapis.com</Code>,{" "}
                <Code>fonts.gstatic.com</Code>) and Iconify (<Code>api.iconify.design</Code>), fetched to draw designs.
              </li>
              <li>
                <b className="text-ink">Images in designs.</b> Images are downloaded from the public https URLs in the
                design. When you add a key, photos come from Unsplash or Pexels, which receive the search terms;
                Unsplash is notified when a photo is used, as its terms require. Without a key, placeholder photos come
                from Lorem Picsum (<Code>picsum.photos</Code>).
              </li>
              <li>
                <b className="text-ink">Illustrations.</b> They are made by the model you chose for the prompt. With an
                OpenAI or Gemini model, an illustration&apos;s description is sent to that provider&apos;s image model,
                with the same key. Any other model draws them itself as vectors, so nothing extra is sent.
              </li>
              <li>
                <b className="text-ink">
                  Brand import (<Code>/brand</Code>).
                </b>{" "}
                The companion fetches the website you name and its stylesheets.
              </li>
              <li>
                <b className="text-ink">Design references.</b> When the agent looks at real UI for reference, the
                companion opens pages of the built-in reference sites (shadcnspace.com, shadcnblocks.com,
                motionsites.ai) and of sites you saved or linked yourself, in a separate headless browser that keeps no
                cookies and signs in nowhere. Once a week it also reads the listing pages of the built-in sites to keep
                a local catalog, one page at a time and honoring robots.txt; turn this off in the Project panel or with{" "}
                <Code>NINEDESIGN_REFERENCE_SYNC=off</Code>. Pages already seen are kept in <Code>~/.9design</Code> for
                two weeks.
              </li>
              <li>
                <b className="text-ink">The Figma API, with your token.</b> Only when you add a Figma token: to read and
                reply to the file&apos;s comments (<Code>/comments</Code>) and to list the components and styles of the
                team libraries your file uses. The token goes only to <Code>api.figma.com</Code>.
              </li>
              <li>
                <b className="text-ink">Skills from GitHub.</b> When you install a skill from a GitHub link, the
                companion downloads its files from <Code>api.github.com</Code> and{" "}
                <Code>raw.githubusercontent.com</Code>. Skills are text: nothing in them is ever run.
              </li>
              <li>
                <b className="text-ink">The layout browser.</b> 9design lays designs out in Chrome, Edge or Brave if you
                have one. If not, it downloads Chrome Headless Shell once (about 100 MB) from Google&apos;s Chrome for
                Testing servers into <Code>~/.9design/browsers</Code>.
              </li>
              <li>
                <b className="text-ink">Update checks.</b> The companion asks the npm registry for the latest version.
                Turn this off with <Code>NINEDESIGN_UPDATE_CHECK=off</Code>.
              </li>
            </Bullets>
            <p className="mt-4">
              Code you export (React or HTML) loads its icons from Iconify when you open it; that happens in your own
              browser or app, not through 9design.
            </p>
          </DocSection>

          <DocSection id="figma-file" title="In the Figma file">
            <Bullets>
              <li>
                The plugin stores a project id and, for your team, the team kit (design system, project brief, project
                memory, project skills) in the file&apos;s plugin data. Everyone with access to the file can read it.
              </li>
              <li>
                The design system 9design sets up lives in the file as ordinary variables, styles and components, like
                anything you make by hand.
              </li>
              <li>Your keys, personal instructions and personal memory are never stored in the file.</li>
            </Bullets>
          </DocSection>

          <DocSection id="website" title="This website">
            <Bullets>
              <li>No analytics, no tracking scripts and no cookies.</li>
              <li>Your light or dark theme choice is saved in your browser&apos;s local storage, and nowhere else.</li>
              <li>
                The site is hosted on Vercel, which, like any web host, handles the requests your browser makes to load
                it.
              </li>
            </Bullets>
          </DocSection>

          <DocSection id="deleting" title="Deleting your data">
            <Bullets>
              <li>
                Delete <Code>~/.9design</Code>. That removes your sessions, projects, memory, skills, exports and the
                downloaded layout browser.
              </li>
              <li>
                Remove the keys from your keychain (entries named like <Code>anthropic-api-key</Code>,{" "}
                <Code>figma-token</Code>, <Code>unsplash-photo-key</Code>).
              </li>
              <li>
                On a Mac where you set the companion to start at login, run <Code>9design service uninstall</Code>{" "}
                first.
              </li>
              <li>
                Remove the plugin in Figma to clear its saved pairing token and preferences. The team kit stays in each
                Figma file until you delete those layers or the file.
              </li>
            </Bullets>
            <Note>
              Questions, or something here that does not match what you see? Open an issue on{" "}
              <Ext href={`${GITHUB_URL}/issues`}>GitHub</Ext>. The same text lives in{" "}
              <Ext href={`${GITHUB_URL}/blob/main/PRIVACY.md`}>PRIVACY.md</Ext> in the repository, so every change to it
              is public.
            </Note>
          </DocSection>
        </article>
      </Frame>
    </div>
  );
}
