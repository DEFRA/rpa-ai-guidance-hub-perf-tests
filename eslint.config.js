/**
 * ESLint with neostandard, plus the globals k6 provides and the AICE style
 * guide's 80-character lines. ESLint needs this file's default export.
 *
 * @module eslint-config
 */
import neostandard from 'neostandard'

const k6Globals = {
  __ENV: 'readonly',
  __VU: 'readonly',
  __ITER: 'readonly',
  open: 'readonly'
}

export default [
  ...neostandard({ ignores: ['results/**', 'vendor/**'] }),
  {
    languageOptions: { globals: k6Globals },
    rules: {
      '@stylistic/max-len': ['error', { code: 80, ignoreUrls: true }]
    }
  }
]
