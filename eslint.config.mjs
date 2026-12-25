import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const prismaImports = {
  patterns: [
    { group: ["@prisma/*", "@/generated/*", "**/generated/control/*", "**/generated/tenant/*"], message: "Prisma may only be imported in *.prisma.repository.ts, src/shared/db and scripts." },
  ],
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**", "handover/**", ".data/**", "coverage/**", "playwright-report/**"]),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" }],
    },
  },
  // Rule 1: Prisma is imported only inside repositories, shared/db and migration scripts.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.prisma.repository.ts", "src/shared/db/**", "src/**/*.int.test.ts", "src/test/**"],
    rules: { "no-restricted-imports": ["error", prismaImports] },
  },
  // UI components in modules may use Next, but never the database layer.
  {
    files: ["src/modules/*/components/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [...prismaImports.patterns, { group: ["@/shared/db/*"], message: "Components never touch the database layer." }] }] },
  },
  // Services, domain and schemas never touch the database layer or HTTP directly.
  {
    files: ["src/modules/*/services/**", "src/modules/*/domain/**", "src/modules/*/schemas/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          ...prismaImports.patterns,
          { group: ["@/shared/db/*", "next/*", "next"], message: "Services depend on repository interfaces only (no DB, no HTTP)." },
        ],
      }],
    },
  },
]);
