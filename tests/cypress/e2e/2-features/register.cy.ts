import { apiUrl, baseUrl } from 'support/constants';

describe('Registration tests', () => {
  it('Rejects bots that fill in the hidden field', () => {
    cy.visit(`${baseUrl}/register`);
    cy.get('#app[hydrated=true]', { timeout: 10000 });

    cy.get('.register-form #username').type('e2e-bot');
    cy.get('.register-form #password').type('e2e-password');
    cy.get('.register-form #website').type('https://example.com', { force: true });
    cy.get('.register-form #repeat-password').type('e2e-password{enter}');

    // The browser has to solve the captcha first
    cy.contains('Registration failed, please try again', { timeout: 60000 });
    cy.location('pathname').should('eq', '/register');
  });

  it('Creates an account and logs in', () => {
    const username = `user${Date.now()}`.slice(0, 16);

    cy.visit(`${baseUrl}/register`);
    cy.get('#app[hydrated=true]', { timeout: 10000 });

    cy.get('.register-form #username').type(username);
    cy.get('.register-form #password').type('e2e-password');
    cy.get('.register-form #repeat-password').type('e2e-password{enter}');

    // The browser has to solve the captcha first
    cy.location('pathname', { timeout: 60000 }).should('eq', '/');
    cy.request(`${apiUrl}/user/profile`).its('body.username').should('eq', username);
  });
});
