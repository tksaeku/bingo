import type { ReactElement } from 'react';
import { Page } from '../../styles/PageHero';
import { BingoHero } from '../BingoBoard/BingoBoard';
import { ClosedCard, ClosedTitle } from './SeasonClosed.styles';

/** Play page while the game is closed for the season: the Bingo hero with a closing message where the board would be. */
const SeasonClosed = (): ReactElement => (
  <Page>
    <BingoHero />
    <ClosedCard aria-labelledby="season-closed-title">
      <ClosedTitle id="season-closed-title">See you next year!</ClosedTitle>
    </ClosedCard>
  </Page>
);
SeasonClosed.displayName = 'SeasonClosed';

export default SeasonClosed;
