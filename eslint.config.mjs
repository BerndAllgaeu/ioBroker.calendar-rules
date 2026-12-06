import config from '@iobroker/eslint-config';

export default [
    ...config,
    {
        languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['*.mjs'] }, tsconfigRootDir: import.meta.dirname } },
    },
    { ignores: ['src-admin/','build/', 'node_modules/', '.dev-server/', 'test/**/*.mjs', 'scripts/', 'admin/**', 'eslint.config.mjs'] },
    {
        files: ['test/**/*.ts'],
        rules: { '@typescript-eslint/no-floating-promises': 'off', '@typescript-eslint/explicit-function-return-type': 'off' },
    },
    {
        // Projektregeln: Doku und Meldungen sind Deutsch; Type-Stripping verlangt .ts-Endungen
        rules: { 'jsdoc/require-jsdoc': 'off', 'jsdoc/require-param': 'off', 'jsdoc/require-returns': 'off', '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-unsafe-assignment': 'off', '@typescript-eslint/no-unsafe-member-access': 'off', '@typescript-eslint/no-unsafe-argument': 'off', '@typescript-eslint/no-unsafe-call': 'off', '@typescript-eslint/no-unsafe-return': 'off', '@typescript-eslint/prefer-nullish-coalescing': 'off', '@typescript-eslint/require-await': 'off', '@typescript-eslint/restrict-template-expressions': 'off', '@typescript-eslint/explicit-function-return-type': 'off' },
    },
];
