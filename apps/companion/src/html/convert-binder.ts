import { tokenForUse, type ColorUse } from "@9design/shared/constants";

/** Theme colors → their tokens, so converted layers bind to the file's variables. */

export type { ColorUse };

/**
 * The CSS variable names a file token could be written as. shadcn themes name them after the token
 * (`--primary`), Tailwind's `@theme` prefixes colors (`--color-brand`), and a nested token binds by
 * its last segment too (`color/brand/primary` → `--primary`).
 */
export function cssVarNames(token: string): string[] {
  const flat = token
    .replace(/^color\//, "")
    .replace(/\//g, "-")
    .toLowerCase();
  const last = token.split("/").pop()!.toLowerCase();
  return [...new Set([`--${flat}`, `--color-${flat}`, `--${last}`, `--color-${last}`])];
}

const CLASS_PREFIX: Record<ColorUse, string> = { fill: "bg-", stroke: "border-", text: "text-" };

/** Maps theme colors back to their tokens so converted layers bind to the file's variables. */
export class Binder {
  private byHex = new Map<string, string[]>();
  private byVar = new Map<string, string>();

  constructor(
    tokens: Record<string, string>,
    private classTokens: Record<string, string>,
    /** File token → the color of the page's CSS variable of that name (`cssVarNames`). */
    cssVars: Record<string, string> = {},
  ) {
    for (const [name, hex] of Object.entries(tokens)) {
      const key = hex.toUpperCase();
      const names = this.byHex.get(key);
      if (names) names.push(name);
      else this.byHex.set(key, [name]);
    }
    // A CSS variable named after one of the file's tokens binds to it by name, even when the two
    // colors have drifted apart: a theme the designer edited in Figma, or a token the model wrote
    // itself in @theme. A token whose own color is on the page already matched above.
    for (const [name, hex] of Object.entries(cssVars)) {
      const key = hex.toUpperCase();
      if (!this.byHex.has(key) && !this.byVar.has(key)) this.byVar.set(key, name);
    }
  }

  /** The file's tokens of exactly this color, else a CSS variable of the page named after one. */
  private namesFor(key: string): string[] | undefined {
    const exact = this.byHex.get(key);
    if (exact) return exact;
    const named = this.byVar.get(key);
    return named ? [named] : undefined;
  }

  /** "$token" (with "/alpha" for an opacity modifier) when hex is a theme color, otherwise hex itself. */
  bind(hex: string, use: ColorUse, classes?: string): string {
    const key = hex.toUpperCase();
    let names = this.namesFor(key);

    // An opacity modifier (bg-primary/10) keeps the token's color at a lower alpha: "$primary/10" binds the
    // variable with that paint opacity. Fully transparent colors stay plain (nothing to bind).
    let alpha = "";
    if (!names && key.length === 9 && !key.endsWith("00")) {
      names = this.namesFor(key.slice(0, 7)) ?? this.namesFor(`${key.slice(0, 7)}FF`);
      alpha = `/${Math.round((parseInt(key.slice(7), 16) / 255) * 100)}`;
    }
    if (!names) return hex;

    // A class naming the token wins (bg-card, border-input, or a kit class); later classes override earlier ones.
    let fromClass: string | undefined;
    const prefix = CLASS_PREFIX[use];
    for (const c of (classes ?? "").split(/\s+/)) {
      const named = c.startsWith(prefix)
        ? c.slice(prefix.length).replace(/\/\d+$/, "")
        : use === "fill"
          ? this.classTokens[c]
          : undefined;
      if (named && names.includes(named)) fromClass = named;
    }
    // No token of this use has the color — a theme whose `primary-foreground` is off-white has none
    // for pure white text — so the color stays as it is rather than binding to a surface token that
    // would turn dark with the other mode.
    const picked = fromClass ?? tokenForUse(names, use);
    return picked ? `$${picked}${alpha}` : hex;
  }
}
