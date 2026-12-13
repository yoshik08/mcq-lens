import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'MCQ Lens',
    description:
      'Finds multiple-choice questions on your allowed practice pages, asks Google AI Mode in your own session, and highlights the suggested option.',
    permissions: ['storage', 'tabs', 'scripting'],
    // Content script runs everywhere but exits immediately unless the page's
    // host is in the Allowed domains list. google.com is needed to read AI Mode.
    host_permissions: ['<all_urls>'],
    action: { default_title: 'MCQ Lens' },
  },
});
