import './commands';

import 'cypress-commands';

import { adminUser, apiUrl, setupToken } from './constants';

Cypress.on('uncaught:exception', () => {
  return false;
});

// Every page redirects to the setup until it is complete
before(() => {
  if (Cypress.spec.name === 'setup.cy.ts') return;

  cy.request({
    method: 'POST',
    url: `${apiUrl}/setup`,
    body: {
      token: setupToken,
      ...adminUser,
      existingAccount: false,
      registrationEnabled: true,
      requireLoginEverywhere: false,
      visitorLimit: 5
    },
    failOnStatusCode: false
  })
    .its('status')
    .should('be.oneOf', [204, 409]);
});
