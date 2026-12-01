import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Igual que en la raíz: un parámetro con `_` delante está a propósito (conserva la firma
      // para quien llama), así que no cuenta como olvido.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "test/ui/fixture/.next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "test/ui/fixture/next-env.d.ts",
  ]),
]);

export default eslintConfig;
