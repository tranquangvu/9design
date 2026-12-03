import { htmlToDsl } from "../apps/companion/src/html";
import { browserPool, findBrowser } from "../apps/companion/src/html/browser";

/**
 * How long HTML → DSL takes (`pnpm bench:convert`): the step between the model finishing its HTML
 * and the plugin drawing. Run it before and after a change to `html/` instead of guessing, and to
 * see whether a turn's wall clock is worth optimizing here at all (it is mostly model tokens).
 *
 * No network: Google Fonts are off, and it needs a local Chrome (`9design browser install`).
 */

const SECTIONS = 5;
const CARDS = 6;
const WIDTHS = [1440, 768, 390];
const RUNS = 3;

const section = (i: number) => `
  <section class="flex flex-col gap-6 px-6 py-16 md:px-10 lg:px-20">
    <h2 class="text-3xl font-semibold lg:text-5xl">Section ${i}</h2>
    <p class="max-w-prose text-sm text-neutral-600 lg:text-base">Everything your team needs to ship, in one place.</p>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      ${Array.from(
        { length: CARDS },
        (_, k) =>
          `<div class="flex flex-col gap-2 rounded-xl border border-neutral-200 p-6"><h3 class="text-lg font-medium">Card ${k}</h3><p class="text-sm text-neutral-500">A short description of this feature and why it matters.</p><button class="h-9 rounded-md bg-neutral-900 px-3 text-sm text-white">Learn more</button></div>`,
      ).join("")}
    </div>
  </section>`;

const html = `<main class="flex flex-col">${Array.from({ length: SECTIONS }, (_, i) => section(i)).join("")}</main>`;

const ms = (from: number) => `${Date.now() - from}ms`;
const convert = (width: number) => htmlToDsl({ html, width });

if (!(await findBrowser())) {
  console.log("No local Chrome found. Run `9design browser install` first.");
  process.exit(0);
}

process.env.NINEDESIGN_HTML_FONTS = "off";

// The first conversion pays for launching Chrome; a turn's first render pays it too unless the
// browser was pre-warmed while the model was thinking (BrowserPool.warm).
let start = Date.now();
const first = await convert(WIDTHS[0]!);
console.log(`cold: ${ms(start)} (${first.nodes.length} nodes at ${WIDTHS[0]}px)`);

for (const width of WIDTHS) {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const at = Date.now();
    await convert(width);
    times.push(Date.now() - at);
  }
  const nodes = (await convert(width)).nodes.length;
  console.log(`${String(width).padStart(5)}px: ${Math.min(...times)}-${Math.max(...times)}ms, ${nodes} nodes`);
}

// A responsive design converts every width. They are independent, so this is the most a parallel
// conversion could save; the renders themselves stay in order (the plugin draws one at a time).
start = Date.now();
for (const width of WIDTHS) await convert(width);
const serial = Date.now() - start;
start = Date.now();
await Promise.all(WIDTHS.map(convert));
const parallel = Date.now() - start;
console.log(`${WIDTHS.length} widths: ${serial}ms in order, ${parallel}ms at once (saves ${serial - parallel}ms)`);

await browserPool.close();
