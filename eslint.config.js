import antfu from "@antfu/eslint-config";
import globals from "globals";

export default antfu(
  {
    typescript: true,
    react: false,
    stylistic: false,
    jsonc: true,
    yaml: false,
    markdown: false,
    toml: false,
    ignores: [
      "**/dist/**",
      "**/target/**",
      "**/node_modules/**",
      "docs/*.svg",
      "icon.svg",
      ".github/scripts/**",
    ],
  },
  {
    rules: {
      "no-console": "off",
      "node/prefer-global/process": "off",
      "node/prefer-global/buffer": "off",
      "unicorn/number-literal-case": "off",
    },
  },
  {
    files: ["scripts/**/*.{ts,mjs}"],
    rules: {
      "antfu/no-top-level-await": "off",
    },
  },
  {
    files: ["src/client/**/*.{ts,tsx}"],
    languageOptions: {
      globals: globals.browser,
    },
  },
);
