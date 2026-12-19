const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '.expo/**',
      'references/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  {
    rules: {
      'no-console': 'off',
      'import/order': 'off',
      // The barrel bundles every lucide icon (~2.3 MB on web); see src/ui/icons.ts.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'lucide-react-native',
              message: "Import icons from '@/ui/icons' (one module per icon).",
            },
          ],
        },
      ],
    },
  },
  {
    // Core purity is a hard project rule: pure TypeScript, no UI/state/platform
    // imports and no upward dependencies. See AGENTS.md and STRUCTURE.md.
    files: ['src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react-dom',
                'react-native',
                'react-native-*',
                'zustand',
                'expo',
                'expo-*',
                '@expo/*',
                '@react-native*',
                '@react-navigation/*',
                '@shopify/*',
                '@tanstack/*',
                'lucide-react-native',
              ],
              message:
                'src/core is pure TypeScript: no React, RN, Expo, state, UI or audio packages.',
            },
            {
              group: [
                '@/stores/*',
                '@/adapters/*',
                '@/components/*',
                '@/hooks/*',
                '@/services/*',
                '@/theme/*',
                '@/ui/*',
              ],
              message: 'src/core must not import upward; depend on pure models or ports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ui/icons.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
]);
