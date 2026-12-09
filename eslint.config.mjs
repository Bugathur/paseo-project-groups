import typescriptParser from "@typescript-eslint/parser";

export default [
  {
    ignores: ["**/node_modules/**"],
  },
  {
    files: ["**/*.{js,cjs,mjs,ts,tsx}"],
    languageOptions: {
      parser: typescriptParser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      "max-lines": ["error", {
        max: 600,
        skipBlankLines: false,
        skipComments: false,
      }],
    },
  },
];
