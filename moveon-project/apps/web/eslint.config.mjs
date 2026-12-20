// ESLint for the website and dashboard: Next.js' own rules (core web vitals + TypeScript).
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: [".next/**", ".next-build/**", "node_modules/**", "next-env.d.ts", "public/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" },
      ],
    },
  },
  {
    // Plain <img> on purpose: photos get their srcSet from lib/site/responsive.ts (Next's optimizer), and CMS/S3 images are drawn as they are.
    rules: { "@next/next/no-img-element": "off" },
  },
  {
    // CommonJS config and build scripts.
    files: ["**/*.js", "**/*.cjs", "scripts/**"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
];

export default config;
