import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { TorrentRow, TorrentRowHandlers } from '@/components/TorrentRow';
import { DEFAULT_PREFERENCES } from '@/types/preferences';
import { TorrentInfo } from '@/types/api';

const mockCard = jest.fn();
jest.mock('@/components/TorrentCard', () => {
  const ReactActual = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    TorrentCard: (props: { torrent: { name: string }; onPress: () => void }) => {
      mockCard(props);
      return ReactActual.createElement(Text, { onPress: props.onPress }, props.torrent.name);
    },
  };
});
const mockSwipeable = jest.fn();
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  default: ({ children, ...props }: { children: React.ReactNode }) => {
    mockSwipeable(props);
    return children;
  },
}));
jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ colors: require('./theme-mock').mockColors }),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

const handlers: TorrentRowHandlers = {
  onPress: jest.fn(),
  onLongPress: jest.fn(),
  onMenuPress: jest.fn(),
  onPauseResume: jest.fn(),
  onToggleSelection: jest.fn(),
  onSwipePauseResume: jest.fn(),
  onSwipeDelete: jest.fn(),
  onSwipeForceStart: jest.fn(),
};
const torrent = { hash: 'h1', name: 'One', state: 'downloading' } as TorrentInfo;
const baseProps = {
  torrent,
  handlers,
  openRowRef: { current: null } as React.ComponentProps<typeof TorrentRow>['openRowRef'],
  selectMode: false,
  selected: false,
  outlined: false,
  compact: true,
  expandedCardFields: DEFAULT_PREFERENCES.expandedCardFields,
  gridColumns: 4 as const,
  defaultCategoryColor: '#111111',
  defaultTagColor: '#222222',
  categoryColors: {},
  tagColors: {},
};

beforeEach(() => jest.clearAllMocks());

describe('TorrentRow', () => {
  it('does not re-render while its torrent and options are unchanged', async () => {
    const view = await render(<TorrentRow {...baseProps} />);
    await view.rerender(<TorrentRow {...baseProps} />);
    expect(mockCard).toHaveBeenCalledTimes(1);
  });

  it('keeps the card callbacks stable across a torrent update, acting on the newest torrent', async () => {
    const view = await render(<TorrentRow {...baseProps} />);
    const updated = { ...torrent, state: 'pausedDL' } as TorrentInfo;
    await view.rerender(<TorrentRow {...baseProps} torrent={updated} />);
    const [first, second] = mockCard.mock.calls.map(([props]) => props);
    for (const name of ['onPress', 'onLongPress', 'onMenuPress', 'onPauseResume']) {
      expect(second[name]).toBe(first[name]);
    }
    first.onPauseResume();
    expect(handlers.onPauseResume).toHaveBeenCalledWith(updated);
    first.onMenuPress({ x: 1, y: 2 });
    expect(handlers.onMenuPress).toHaveBeenCalledWith(updated, { x: 1, y: 2 });
  });

  it('routes the swipe actions, offering resume for a paused torrent', async () => {
    const paused = { ...torrent, state: 'stoppedUP' } as TorrentInfo;
    await render(<TorrentRow {...baseProps} torrent={paused} />);
    const props = mockSwipeable.mock.calls[0][0];
    const [resume, remove] = props.renderRightActions({ value: 0 }).props.actions;
    expect(resume.label).toBe('actions.resume');
    resume.onPress();
    remove.onPress();
    props.renderLeftActions({ value: 0 }).props.actions[0].onPress();
    expect(handlers.onSwipePauseResume).toHaveBeenCalledWith(paused, null);
    expect(handlers.onSwipeDelete).toHaveBeenCalledWith(paused, null);
    expect(handlers.onSwipeForceStart).toHaveBeenCalledWith(paused, null);
  });

  it('closes the previously open row when another is swiped', async () => {
    const close = jest.fn();
    const openRowRef = { current: { close } } as unknown as typeof baseProps.openRowRef;
    await render(<TorrentRow {...baseProps} openRowRef={openRowRef} />);
    mockSwipeable.mock.calls[0][0].onSwipeableWillOpen();
    expect(close).toHaveBeenCalled();
  });

  it('shows a checkbox and disables swiping in select mode', async () => {
    await render(<TorrentRow {...baseProps} selectMode selected />);
    await fireEvent.press(screen.getByLabelText('screens.torrents.deselectTorrent'));
    expect(handlers.onToggleSelection).toHaveBeenCalledWith('h1');
    expect(mockSwipeable.mock.calls[0][0].enabled).toBe(false);
  });
});
