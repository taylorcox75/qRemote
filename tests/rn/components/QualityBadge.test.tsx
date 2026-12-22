import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { QualityBadge } from '@/components/QualityBadge';

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ colors: require('./theme-mock').mockColors }),
}));

describe('QualityBadge', () => {
  it.each([
    ['Movie.2024.2160p.WEB-DL.x265', '4K'],
    ['Movie 2024 [1080p] [WEBRip]', '1080p'],
    ['Show.S01E01.720p.HDTV', '720p'],
    ['Old.Movie.480p.DVDRip', 'SD'],
  ])('%s → %s', async (name, label) => {
    await render(<QualityBadge name={name} />);
    expect(screen.getByText(label)).toBeTruthy();
  });

  it('renders nothing when the name does not say', async () => {
    const { toJSON } = await render(<QualityBadge name="ubuntu-24.04-desktop-amd64.iso" />);
    expect(toJSON()).toBeNull();
  });
});
