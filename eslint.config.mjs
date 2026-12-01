import reactHooks from 'eslint-plugin-react-hooks';
import { oxogConfig } from './eslint.base.mjs';

export default [
  // Browser globals: the library drives DOM elements, rAF and observers.
  ...oxogConfig({ browser: true }),
  {
    // The classic hooks rules (rules-of-hooks, exhaustive-deps) for the React adapter
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // Tests widen values on purpose (renderHook initialProps later rerendered with
    // null/other shapes, DOMRect stubs); the rule misreads those casts as no-ops.
    files: ['tests/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-unnecessary-type-assertion': 'off' },
  },
  {
    // Repo policy kept from 2.x: no stray console output in library code.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
];
