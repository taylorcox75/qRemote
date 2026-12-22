import React from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react-native';
import { Toast } from '@/components/Toast';

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ colors: require('./theme-mock').mockColors }),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

describe('Toast', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders the message', async () => {
    await render(<Toast message="Hello world" />);
    expect(screen.getByText('Hello world')).toBeTruthy();
  });

  it.each(['success', 'error', 'warning', 'info'] as const)(
    'renders %s type with its icon/color',
    async (type) => {
      const { toJSON } = await render(<Toast message="msg" type={type} />);
      expect(toJSON()).toBeTruthy();
    },
  );

  it('calls onHide when the toast body is pressed', async () => {
    jest.useFakeTimers();
    const onHide = jest.fn();
    await render(<Toast message="Press me" onHide={onHide} duration={9999} />);
    await fireEvent.press(screen.getByText('Press me'));
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onHide).toHaveBeenCalled();
  });

  it('calls onHide when the close icon is pressed', async () => {
    jest.useFakeTimers();
    const onHide = jest.fn();
    await render(<Toast message="Closeable" onHide={onHide} duration={9999} />);
    await fireEvent.press(screen.getByLabelText('common.close'));
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onHide).toHaveBeenCalled();
  });

  it('auto-hides after duration elapses', async () => {
    jest.useFakeTimers();
    const onHide = jest.fn();
    await render(<Toast message="Auto" onHide={onHide} duration={1000} />);
    await act(async () => {
      jest.advanceTimersByTime(1000 + 300);
    });
    expect(onHide).toHaveBeenCalled();
  });

  describe('swipe up (#301)', () => {
    // Drives the responder handlers directly, the way React Native calls them:
    // a first small move claims the touch, then the finger travels to `to`.
    const touch = (previousPageY: number, currentPageY: number, timestamp: number) => ({
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: timestamp,
        touchBank: [
          {
            touchActive: true,
            startPageX: 0,
            startPageY: 200,
            startTimeStamp: 1,
            currentPageX: 0,
            currentPageY,
            currentTimeStamp: timestamp,
            previousPageX: 0,
            previousPageY,
            previousTimeStamp: 1,
          },
        ],
      },
    });

    async function swipe(to: number, ms: number) {
      jest.useFakeTimers();
      const onHide = jest.fn();
      await render(<Toast message="Swipe me" onHide={onHide} duration={9999} />);
      const handlers = screen.getByTestId('toast', { includeHiddenElements: true }).props;
      const first = to < 200 ? 190 : 210;
      const claimed = handlers.onMoveShouldSetResponderCapture(touch(200, first, 16));
      if (claimed) {
        await act(async () => {
          handlers.onResponderGrant(touch(200, first, 16));
          handlers.onResponderMove(touch(first, to, 16 + ms));
          handlers.onResponderRelease(touch(first, to, 16 + ms));
          jest.advanceTimersByTime(400);
        });
      }
      return { claimed, onHide };
    }

    it('dismisses once when swiped up', async () => {
      const { claimed, onHide } = await swipe(140, 200);
      expect(claimed).toBe(true);
      expect(onHide).toHaveBeenCalledTimes(1);
    });

    it('stays after a short, slow drag', async () => {
      const { claimed, onHide } = await swipe(188, 1000);
      expect(claimed).toBe(true);
      expect(onHide).not.toHaveBeenCalled();
    });

    it('ignores a downward drag', async () => {
      const { claimed } = await swipe(260, 200);
      expect(claimed).toBe(false);
    });
  });
});
