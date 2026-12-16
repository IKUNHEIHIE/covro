import config from './playwright.config';
export default {
  ...config,
  outputDir: '/tmp/covro-progress-results',
  use: { ...config.use, launchOptions: { executablePath: '/usr/bin/chromium' } },
};
