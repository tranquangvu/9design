/**
 * Developer handoff: a design (read back as HTML + Tailwind by from-dsl.ts) as
 * clean code. Figma-only attributes are dropped; theme tokens are already
 * Tailwind classes (bg-primary, text-muted-foreground), matching the
 * project's theme CSS exported next to it.
 */

const VOID = new Set(["img", "input", "br", "hr", "meta", "link", "source"]);
const ATTR_RENAME: Record<string, string> = {
  class: "className",
  for: "htmlFor",
  tabindex: "tabIndex",
  readonly: "readOnly",
  maxlength: "maxLength",
  colspan: "colSpan",
  rowspan: "rowSpan",
};

/** Drop Figma bookkeeping attributes and turn component instances the kit could not express into comments. */
export function cleanHtml(html: string): string {
  return html
    .replace(/<figma-instance\b([^>]*)>\s*<\/figma-instance>/g, (_, attrs: string) => {
      const name = /data-name="([^"]*)"/.exec(attrs)?.[1] ?? "component";
      return `<!-- ${name} (Figma component instance) -->`;
    })
    .replace(/\s+data-(figma-id|name|fill|color|stroke|text-style|component|variant|prop|link|photo)="[^"]*"/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

const camel = (prop: string) =>
  prop.startsWith("--") ? prop : prop.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** Split declarations on ";" outside parentheses and quotes (url("…"), gradients). */
function declarations(css: string): string[] {
  const out: string[] = [];
  let depth = 0,
    quote = "",
    cur = "";
  for (const ch of css) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && depth === 0) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((d) => d.trim()).filter(Boolean);
}

function styleObject(css: string): string {
  const pairs = declarations(css.replace(/&quot;/g, '"').replace(/&amp;/g, "&")).map((d) => {
    const i = d.indexOf(":");
    return [camel(d.slice(0, i).trim()), d.slice(i + 1).trim()] as const;
  });
  return `{{ ${pairs.map(([k, v]) => `${/^[a-zA-Z]+$/.test(k) ? k : JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")} }}`;
}

/** HTML → JSX: className/htmlFor, style objects, self-closing void elements, comments as JSX comments. */
export function htmlToJsx(html: string): string {
  return (
    cleanHtml(html)
      // Braces in text would open JSX expressions.
      .replace(/>([^<]*)</g, (_, text: string) => `>${text.replace(/[{}]/g, (c) => `{"${c}"}`)}<`)
      .replace(/<!--([\s\S]*?)-->/g, (_, c: string) => `{/*${c}*/}`)
      .replace(/<([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g, (_, tag: string, attrs: string) => {
        const out = attrs
          .replace(/\s([a-zA-Z-:]+)="([^"]*)"/g, (_m: string, name: string, value: string) =>
            name === "style" ? ` style=${styleObject(value)}` : ` ${ATTR_RENAME[name] ?? name}="${value}"`,
          )
          .replace(
            /\s(checked|disabled|selected|readonly|required)(?=[\s>]|$)/g,
            (_m: string, b: string) => ` ${ATTR_RENAME[b] ?? b}`,
          );
        return VOID.has(tag.toLowerCase()) ? `<${tag}${out} />` : `<${tag}${out}>`;
      })
      .replace(/<\/(img|input|br|hr|meta|link|source)>/g, "")
  );
}

export function componentName(layer: string): string {
  const words = layer
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const name = words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join("") || "Design";
  return /^[0-9]/.test(name) ? `Design${name}` : name;
}

export function reactComponent(layer: string, html: string): string {
  const name = componentName(layer);
  const jsx = htmlToJsx(html)
    .split("\n")
    .map((l) => (l.trim() ? `    ${l}` : l))
    .join("\n");
  return `// ${name}: exported by 9design from the Figma layer "${layer}".
// Tailwind CSS v4 with the project's theme (theme.css): bg-primary, text-muted-foreground, rounded-lg, …
// Icons are <iconify-icon> web components (npm i iconify-icon; import "iconify-icon").

export function ${name}() {
  return (
${jsx}
  );
}
`;
}

export function htmlDocument(layer: string, html: string): string {
  return `<!doctype html>
<!-- "${layer}": exported by 9design. Tailwind CSS v4 + theme.css (the project's tokens). -->
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="./theme.css">
  <script src="https://code.iconify.design/iconify-icon/2.3.0/iconify-icon.min.js"></script>
</head>
<body>
${cleanHtml(html)}
</body>
</html>
`;
}
