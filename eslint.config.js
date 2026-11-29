// ESLint flat config for the whole monorepo. Formatting is Prettier's job (eslint-config-prettier
// turns off every stylistic rule), so this file only carries correctness and convention rules.
import js from "@eslint/js";
import checkFile from "eslint-plugin-check-file";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Source files that belong to a tsconfig project, so type-aware rules can run on them. */
const TYPED_SOURCES = ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.ts"];

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "apps/companion/skills/**",
      "apps/landing/.next/**",
      "apps/landing/out/**",
      "apps/landing/next-env.d.ts",
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Shared rules for every TypeScript and JavaScript file.
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      "no-console": "off",
      "prefer-const": "error",
      eqeqeq: ["error", "always", { null: "ignore" }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true },
      ],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      // Empty catch blocks are used on purpose for best-effort cleanup; they carry a comment instead.
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },

  // Type-aware rules where a tsconfig covers the file: unhandled promises are the bugs that matter
  // most in a WebSocket server and a plugin that round-trips every tool call.
  {
    files: TYPED_SOURCES,
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/await-thenable": "error",
    },
  },

  // File and folder names are kebab-case everywhere (`chat-log.tsx`, not `ChatLog.tsx`).
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    plugins: { "check-file": checkFile },
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "**/*.{ts,tsx,js,mjs}": "KEBAB_CASE" },
        { ignoreMiddleExtensions: true },
      ],
      "check-file/folder-naming-convention": ["error", { "{apps,packages,scripts}/**/": "KEBAB_CASE" }],
    },
  },

  // React in the browser: the plugin UI (an iframe in Figma) and the landing site.
  {
    files: ["apps/plugin/src/ui/**/*.{ts,tsx}", "apps/landing/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },

  // The Figma sandbox: no DOM, no network, and only type imports from the shared package (a value
  // import of its main entry would bundle Zod into dist/code.js). Runtime values come from
  // `@9design/shared/constants`.
  {
    files: ["apps/plugin/src/main/**/*.ts"],
    languageOptions: { globals: { figma: "readonly", __html__: "readonly", __uiFiles__: "readonly" } },
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@9design/shared",
              message: "The sandbox may only import types from @9design/shared; use @9design/shared/constants.",
              allowTypeImports: true,
            },
            { name: "zod", message: "Zod must not be bundled into the Figma sandbox." },
          ],
        },
      ],
    },
  },

  // Tests and test doubles.
  {
    files: ["**/test/**/*.{ts,mjs}"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },

  prettier,
);
