import { defineConfig } from 'wxt';

export default defineConfig({
  // MV3 for both stores (WXT would default Firefox to MV2).
  manifestVersion: 3,
  zip: {
    // AMO's source upload: just what's needed to rebuild, no images or test output
    excludeSources: ['tests/e2e/artifacts/**', 'docs/screenshots/**', 'store/assets/**', '.claude/**'],
  },
  manifest: ({ browser }) => ({
    name: 'MCQ Lens',
    description:
      'Highlights the likely answer to multiple-choice questions on your practice pages, using Google AI Mode in your own browser.',
    homepage_url: 'https://github.com/yoshik08/mcq-lens',
    permissions: ['storage', 'tabs', 'scripting'],
    // The content script runs everywhere but exits at once unless the page's host
    // is in the user's Allowed domains list. google.com is where answers are read.
    host_permissions: ['<all_urls>'],
    action: { default_title: 'MCQ Lens' },
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'mcq-lens@yoshik.xyz',
          strict_min_version: '140.0',
          // Question + option text (website content) is sent to Google AI Mode.
          data_collection_permissions: { required: ['websiteContent'] },
        },
        // the data-collection key needs 142+ on Android (AMO linter)
        gecko_android: { strict_min_version: '142.0' },
      },
    }),
  }),
});
