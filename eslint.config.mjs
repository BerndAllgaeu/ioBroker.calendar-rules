import config from '@iobroker/eslint-config';

export default [
    ...config,
    {
        languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['*.mjs'] }, tsconfigRootDir: import.meta.dirname } },
    },
    { ignores: ['src-admin/build/', 'src-admin/*.ts', 'build/', 'node_modules/', '.dev-server/', 'test/**/*.mjs', 'scripts/', 'admin/**', 'eslint.config.mjs'] },
    {
        files: ['test/**/*.ts'],
        rules: { '@typescript-eslint/no-floating-promises': 'off', '@typescript-eslint/explicit-function-return-type': 'off' },
    },
    {
        // Projektregeln: Doku und Meldungen sind Deutsch; Type-Stripping verlangt .ts-Endungen
        rules: { 'jsdoc/require-jsdoc': 'off', 'jsdoc/require-param': 'off', 'jsdoc/require-returns': 'off', '@typescript-eslint/prefer-nullish-coalescing': 'off', '@typescript-eslint/require-await': 'off', '@typescript-eslint/restrict-template-expressions': 'off', '@typescript-eslint/explicit-function-return-type': 'off' },
    },
    {
        // Die ioBroker-Vorgabe schaltet diese Regeln ab; hier gelten sie, damit Eingaben nicht ungeprueft durchrutschen
        files: ['src/**/*.ts', 'src-admin/src/**/*.{ts,tsx}'],
        rules: {
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/no-unsafe-assignment': 'error',
            '@typescript-eslint/no-unsafe-member-access': 'error',
            '@typescript-eslint/no-unsafe-argument': 'error',
            '@typescript-eslint/no-unsafe-call': 'error',
            '@typescript-eslint/no-unsafe-return': 'error',
        },
    },
];
