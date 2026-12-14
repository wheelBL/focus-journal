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
      files: [
        'src/recurrence.css',
        'src/effort-trash.css',
        'src/capture.css',
        'src/outline-readability.css',
        'src/daily-focus.css',
        'src/activity.css',
        'src/today.css',
        'src/local-api.css',
        'src/calendar-interactions.css',
        'src/workspace-polish.css',
        'src/focus-surfaces.css',
        'src/floating-timer.css',
        'src/sidebar.css',
        'src/inspector-simplify.css',
        'src/work-plan.css',
        'src/workspace-simplify.css',
        'src/control-consistency.css',
      ],
      rules: {
        'color-no-hex': true,
        'color-named': 'never',
        'declaration-no-important': true,
      },
    },
    {
      files: [
        'src/content-navigation.css',
        'src/workspace-type.css',
        'src/task-list.css',
        'src/ai.css',
        'src/workbench.css',
        'src/appearance-layout.css',
        'src/styles.css',
      ],
      rules: {
        'color-no-hex': true,
      },
    },
  ],
};
