import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/node_modules/', '**/dist/', '**/.astro/', 'docs/', 'docs-site/', '.claude/'] },
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  { files: ['packages/web/**/*.{ts,tsx}'], extends: [reactHooks.configs.flat.recommended] },
  { files: ['**/*.js', '**/*.mjs'], extends: [tseslint.configs.disableTypeChecked] },
  {
    files: ['packages/{core,server,cli,web}/src/**/*.{ts,tsx}'],
    ignores: ['packages/core/src/account-file.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@tracker/cloud', '@tracker/cloud/*', '**/cloud/src/**'],
              message: 'Only packages/core/src/account-file.ts may import the cloud package.',
            },
          ],
        },
      ],
    },
  },
);
