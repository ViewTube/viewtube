import { baseUrl } from 'support/constants';
import { itWithVideo } from 'support/video';

// More than one page of videos, by a single channel
const playlistId = 'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj';
// Has no author
const albumId = 'OLAK5uy_l1m0thk3g31NmIIz_vMIbWtyv7eZixlH0';

const nonBlank = /\S/;
const proxiedImage = '/api/proxy/image?url=';

const visitPlaylist = (id: string) => {
  cy.visit(`${baseUrl}/playlist?list=${id}`);
  cy.get('#app[hydrated=true]', { timeout: 10000 });
  cy.get('.playlist-info', { timeout: 15000 }).should('exist');
};

describe('Playlist page', () => {
  it('shows the playlist info and its videos', () => {
    visitPlaylist(playlistId);

    cy.get('.playlist-title').invoke('text').should('match', nonBlank);
    cy.get('.author-thumbnail-banner')
      .should('have.attr', 'href')
      .and('match', /\/channel\/UC/);
    cy.get('.author-thumbnail').should('have.attr', 'src').and('contain', proxiedImage);
    cy.get('.playlist-details')
      .invoke('text')
      .should('match', /\d views[\s\S]*\d items/);

    cy.get('.video-entry')
      .first()
      .within(() => {
        cy.get('.video-entry-title').invoke('text').should('match', nonBlank);
        cy.get('.video-entry-thmb')
          .should('have.attr', 'href')
          .and('match', /\/watch\?v=.+&list=/);
      });
  });

  it('loads more videos', () => {
    visitPlaylist(playlistId);

    cy.get('.video-entry').then(entries => {
      cy.get('.load-more-btn .badge-btn').click();
      cy.get('.video-entry', { timeout: 15000 }).should('have.length.above', entries.length);
    });
  });

  it('shows a playlist without an author', () => {
    visitPlaylist(albumId);

    cy.get('.author-thumbnail-banner').should('not.exist');
    cy.get('.video-entry').should('have.length.at.least', 1);
  });
});

describe('Playlist on the watch page', () => {
  itWithVideo('lists the videos and marks the current one', () => {
    cy.visit(`${baseUrl}/watch?v=XNEnEBrHws8&list=${albumId}`);

    cy.get('.playlist-section .video', { timeout: 20000 }).should('have.length.at.least', 2);
    cy.get('.playlist-section .video.current').should('have.length', 1);
  });
});
