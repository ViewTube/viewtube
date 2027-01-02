const { defineConfig } = require('cypress');

module.exports = defineConfig({
  retries: {
    runMode: 3,
    openMode: 0
  },
  expose: {
    noVideo: process.env.E2E_NO_VIDEO === 'true'
  },
  e2e: {
    defaultCommandTimeout: 10000
  }
});
