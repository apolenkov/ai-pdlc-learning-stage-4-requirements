// ESLint for the whole repository: strict type-aware rules for every course repository, and
// project structure for the folders that hold TypeScript files.
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import functional from "eslint-plugin-functional";
import { projectStructureParser, projectStructurePlugin } from "eslint-plugin-project-structure";
import security from "eslint-plugin-security";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";

const LATIN_IDENTIFIER = "^[A-Za-z_$][A-Za-z0-9_$]*$";
const MAX_COMPLEXITY = 5;
const MAX_PARAMS = 3;
// Tests that silently do not run: skip, only or todo as a modifier or an option, and a skip without a reason.
const runner = "/^(test|it|describe|suite)$/";
const testModifier = "/^(only|skip|todo)$/";
const silentTests = [
  {
    selector: `CallExpression[callee.type='MemberExpression'][callee.object.name=${runner}]:matches([callee.property.name=${testModifier}], [callee.property.value=${testModifier}])`,
    message: "Do not use skip, only or todo on a test; call t.skip(reason) under a real condition.",
  },
  {
    selector: `CallExpression:matches([callee.name=${runner}], [callee.property.name=${runner}]) > ObjectExpression > Property:matches([key.name=${testModifier}], [key.value=${testModifier}]):not([value.value=false])`,
    message: "Do not pass skip, only or todo options to a test.",
  },
  {
    selector:
      "CallExpression[callee.property.name='skip']:not([arguments.0.type='Literal'][arguments.0.value=/\\S/])",
    message: "Give skip a non-empty reason.",
  },
  {
    selector:
      "CallExpression[callee.property.name='skip']:matches(:not(IfStatement *), IfStatement[test.type='Literal'] *)",
    message: "Skip a test only under a real condition.",
  },
];
const namedExport = { selector: "ExportDefaultDeclaration", message: "Use a named export." };
const namedColor = {
  selector:
    ":matches(FunctionDeclaration, ArrowFunctionExpression) Literal[value=/^#[0-9a-fA-F]{3,8}$/]",
  message: "Use a named constant for colors.",
};

const kebabTypeScriptFile = { name: "{kebab-case}.ts" };
const kebabTestFile = { name: "{kebab-case}.test.ts" };

const folderStructure = {
  projectRoot: ".",
  structure: [
    {
      name: "scripts",
      children: [
        { ...kebabTypeScriptFile },
        { name: "course", children: [kebabTypeScriptFile] },
        { name: "structure", children: [kebabTypeScriptFile] },
      ],
    },
    {
      name: "tests",
      children: [
        { name: "bootstrap", children: [kebabTestFile] },
        { name: "course", children: [kebabTestFile] },
        { name: "repository", children: [kebabTestFile] },
        { name: "fixtures", children: [kebabTypeScriptFile] },
      ],
    },
    { name: ".agents", children: [] },
    { name: ".dependency-cruiser.ts" },
    { name: ".editorconfig" },
    // Linked worktrees store their Git directory pointer in a root file.
    { name: ".git" },
    { name: ".gitattributes" },
    { name: ".githooks", children: [] },
    { name: ".github", children: [] },
    { name: ".gitignore" },
    { name: ".ls-lint.yml" },
    { name: ".nvmrc" },
    { name: ".openspec-store", children: [] },
    { name: ".prettierignore" },
    { name: "AGENTS.md" },
    { name: "CHANGELOG.md" },
    { name: "CONTEXT.md" },
    { name: "CONTRIBUTING.md" },
    { name: "cspell-words.txt" },
    { name: "cspell.json" },
    { name: "LICENSE" },
    { name: "README.en.md" },
    { name: "README.md" },
    { name: "REVIEW.md" },
    { name: "SECURITY.md" },
    { name: "docs", children: [] },
    { name: "eslint.config.ts" },
    { name: "examples", children: [] },
    { name: "intent-template.md" },
    { name: "intents", children: [] },
    { name: "knip.ts" },
    { name: "openspec", children: [] },
    { name: "package-lock.json" },
    { name: "package.json" },
    { name: "prettier.config.ts" },
    { name: "product.yaml" },
    { name: "request-and-answers.md" },
    { name: "services.lock.yaml" },
    { name: "tsconfig.json" },
  ],
  longPathsInfo: false,
};

export default defineConfig(
  {
    // Dependencies, tool caches and local outputs are generated outside the source tree.
    ignores: ["node_modules/**", ".workspace/**", "projectStructure.cache.json"],
  },
  {
    files: ["**"],
    languageOptions: { parser: projectStructureParser },
    plugins: { "project-structure": projectStructurePlugin },
    rules: {
      "project-structure/folder-structure": ["error", folderStructure],
    },
  },
  {
    files: ["**/*.ts"],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    plugins: { functional, security, sonarjs, "simple-import-sort": simpleImportSort },
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: "error",
    },
    rules: {
      // TypeScript already checks no-undef.
      "no-undef": "off",
      // TypeScript already checks no-unused-vars.
      "no-unused-vars": "off",
      // TypeScript already checks no-redeclare.
      "no-redeclare": "off",
      eqeqeq: "error",
      "prefer-const": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "sonarjs/assertions-in-tests": "error",
      "sonarjs/no-ignored-return": "error",
      "sonarjs/anchor-precedence": "error",
      "sonarjs/duplicates-in-character-class": "error",
      "sonarjs/stateful-regex": "error",
      "sonarjs/no-inverted-boolean-check": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-ignore": true, "ts-nocheck": true, "ts-expect-error": true, "ts-check": false },
      ],
      "no-warning-comments": ["error", { terms: ["prettier-ignore"], location: "anywhere" }],
      // Comments are in English: Cyrillic is an error unless the comment carries an "allow-cyrillic: <reason>" exception for quoted Russian text.
      "sonarjs/comment-regex": [
        "error",
        {
          regularExpression: "^(?!.*allow-cyrillic: \\S)[\\s\\S]*[\\u0400-\\u04FF]",
          message:
            "Comments must be in English; Cyrillic is allowed only with an allow-cyrillic reason.",
        },
      ],
      // node:test runs every test() itself and reports its failure; awaiting it is not needed.
      "@typescript-eslint/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test"] }],
        },
      ],
      // Functional style: no loops, no reassignment, no mutation, no classes.
      "functional/no-loop-statements": "error",
      "functional/no-let": "error",
      "functional/immutable-data": "error",
      "functional/no-classes": "error",
      "functional/no-this-expressions": "error",
      "no-param-reassign": ["error", { props: true }],
      "no-continue": "error",
      "no-labels": "error",
      // Small functions with simple branching.
      "sonarjs/cognitive-complexity": ["error", MAX_COMPLEXITY],
      "max-lines-per-function": ["error", { max: 30 }],
      "max-depth": ["error", 2],
      "max-params": ["error", MAX_PARAMS],
      "no-nested-ternary": "error",
      // Types at module edges, names by kind, every union handled.
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/naming-convention": [
        "error",
        { selector: "function", format: ["camelCase"] },
        {
          selector: "typeLike",
          format: ["PascalCase"],
          custom: { regex: LATIN_IDENTIFIER, match: true },
        },
      ],
      // Identifiers in code are Latin only; strings and non-declaration properties stay free.
      "id-match": ["error", LATIN_IDENTIFIER, { onlyDeclarations: true, properties: false }],
      "security/detect-bidi-characters": "error",
      "security/detect-child-process": "error",
      "security/detect-eval-with-expression": "error",
      "security/detect-pseudoRandomBytes": "error",
      // Imports in one order; named exports only.
      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",
      "no-restricted-syntax": ["error", namedExport, namedColor],
    },
  },
  {
    files: ["**/*.ts"],
    // Tests state sample inputs and expected results as literals.
    ignores: ["**/*.test.ts", "**/*.check.ts"],
    rules: {
      "@typescript-eslint/no-magic-numbers": [
        "error",
        {
          // -1 marks a failed lookup, 0 starts an index, 1 advances it, and 2 halves a length to find its midpoint.
          ignore: [-1, 0, 1, 2],
          // Array indexes name a position, not a value.
          ignoreArrayIndexes: true,
        },
      ],
      "sonarjs/no-duplicate-string": ["error", { threshold: 3 }],
    },
  },
  {
    files: ["**/*.test.ts"],
    rules: {
      "sonarjs/no-exclusive-tests": "error",
      "sonarjs/no-skipped-tests": "error",
      "sonarjs/no-duplicate-test-title": "error",
      "sonarjs/no-empty-test-title": "error",
      "sonarjs/no-trivial-assertions": "error",
      "sonarjs/inverted-assertion-arguments": "error",
      "sonarjs/no-incomplete-assertions": "error",
      "sonarjs/assertions-in-test-cases": "error",
      "sonarjs/async-test-assertions": "error",
      "sonarjs/no-incompatible-assertion-types": "error",
      "sonarjs/hooks-before-test-cases": "error",
      "no-restricted-syntax": ["error", namedExport, namedColor, ...silentTests],
    },
  },
  {
    files: ["eslint.config.ts", "knip.ts", ".dependency-cruiser.ts", "prettier.config.ts"],
    // Config loaders require a default export; color literals still need names.
    rules: { "no-restricted-syntax": ["error", namedColor] },
  },
);
