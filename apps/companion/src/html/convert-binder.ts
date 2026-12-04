import { tokenForUse, type ColorUse } from "@9design/shared/constants";

/** Theme colors → their tokens, so converted layers bind to the file's variables. */

export type { ColorUse };

const CLASS_PREFIX: Record<ColorUse, string> = { fill: "bg-", stroke: "border-", text: "text-" };

/** Maps theme colors back to their tokens so converted layers bind to the file's variables. */
export class Binder {
  private byHex = new Map<string, string[]>();

  constructor(
    tokens: Record<string, string>,
    private classTokens: Record<string, string>,
  ) {
    for (const [name, hex] of Object.entries(tokens)) {
      const key = hex.toUpperCase();
      const names = this.byHex.get(key);
      if (names) names.push(name);
      else this.byHex.set(key, [name]);
    }
  }

  /** "$token" (with "/alpha" for an opacity modifier) when hex is a theme color, otherwise hex itself. */
  bind(hex: string, use: ColorUse, classes?: string): string {
    const key = hex.toUpperCase();
    let names = this.byHex.get(key);

    // An opacity modifier (bg-primary/10) keeps the token's color at a lower alpha: "$primary/10" binds the
    // variable with that paint opacity. Fully transparent colors stay plain (nothing to bind).
    let alpha = "";
    if (!names && key.length === 9 && !key.endsWith("00")) {
      names = this.byHex.get(key.slice(0, 7)) ?? this.byHex.get(`${key.slice(0, 7)}FF`);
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
