import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypeScript from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  {
    rules: {
      // These components intentionally load external state on mount. React Compiler is
      // not enabled, so its effect/memo preservation diagnostics are not actionable.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
    },
  },
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'references/**', 'tmp/**', 'docs/ui-reference/**', 'playwright-report/**', 'test-results/**', '.claude/**', '.agents/**']),
]);
