import { adminUser, apiUrl, baseUrl, setupToken } from 'support/constants';

describe('Setup tests', () => {
  before(function () {
    cy.request({ url: baseUrl, followRedirect: false }).then(({ status }) => {
      // Only a fresh environment can be set up
      if (status !== 302) this.skip();
    });
  });

  it('Keeps registration closed until the setup is complete', () => {
    cy.request({
      method: 'POST',
      url: `${apiUrl}/auth/register`,
      body: { username: 'admin', password: 'password', captchaToken: '', captchaSolution: '' },
      failOnStatusCode: false
    }).then(({ status, body }) => {
      expect(status).to.eq(403);
      expect(body.message).to.eq('This server has not been set up yet');
    });
  });

  it('Rejects a wrong token', () => {
    cy.visit(baseUrl);
    cy.location('pathname').should('eq', '/setup');
    cy.get('#app[hydrated=true]', { timeout: 10000 });

    cy.get('#setup-token').type('wrong-token{enter}');
    cy.get('.setup-error').should('have.text', 'The setup token is incorrect');
  });

  it('Creates the admin and applies the settings', () => {
    cy.visit(baseUrl);
    cy.get('#app[hydrated=true]', { timeout: 10000 });

    cy.get('#setup-token').type(`${setupToken}{enter}`);

    cy.get('.setup-title').should('have.text', 'Admin account');
    cy.get('#username').type(adminUser.username);
    cy.get('#password').type(adminUser.password);
    cy.get('#repeat-password').type('something else{enter}');
    cy.get('.setup-error').should('have.text', 'The passwords do not match');
    cy.get('#repeat-password').clear();
    cy.get('#repeat-password').type(`${adminUser.password}{enter}`);

    cy.get('.setup-title').should('have.text', 'Access');
    cy.contains('label', 'Enable public registration').click();
    cy.get('.submit-button').click();

    cy.location('pathname').should('eq', '/');
    cy.get('#app[hydrated=true]', { timeout: 10000 });
    cy.get('#account').click();
    cy.get('.user-role').should('have.text', 'Admin');

    cy.request({ url: `${baseUrl}/setup`, followRedirect: false })
      .its('headers.location')
      .should('eq', '/');
  });
});
