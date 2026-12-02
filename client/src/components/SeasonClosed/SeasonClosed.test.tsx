import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import SeasonClosed from './SeasonClosed';

describe('SeasonClosed', () => {
  it('shows the closing message and no board', () => {
    renderWithProviders(<SeasonClosed />);

    expect(screen.getByRole('heading', { name: 'See you next year!' })).toBeInTheDocument();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /new board/i })).not.toBeInTheDocument();
  });
});
