export default {
  rules: {
    'block-no-empty': true,
    'declaration-block-no-duplicate-properties': [
      true,
      { ignore: ['consecutive-duplicates-with-different-values'] },
    ],
    'property-no-unknown': true,
    'media-feature-name-no-unknown': true,
    'function-calc-no-unspaced-operator': true,
    'unit-no-unknown': true,
    'no-invalid-double-slash-comments': true,
  },
  overrides: [
    {
      files: ['src/recurrence.css', 'src/effort-trash.css', 'src/capture.css'],
      rules: {
        'color-no-hex': true,
        'color-named': 'never',
        'declaration-no-important': true,
      },
    },
  ],
};
