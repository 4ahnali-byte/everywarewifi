import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'src/**/*', 'workers/**/*', 'clients/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
