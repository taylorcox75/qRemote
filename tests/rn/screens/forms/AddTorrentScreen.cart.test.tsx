import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AddTorrentScreen from '@/app/torrents/add';
import { SearchCartItem } from '@/context/SearchCartContext';
import { prepareTrackerTopUp } from '@/services/search-tracker-topup';
import { torrentsApi } from '@/services/api/torrents';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => ({ fromCart: '1' }),
  useIsFocused: () => true,
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => cb(), []);
  },
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('@/context/ThemeContext', () => require('@/tests/rn/components/cov/mocks').themeModule);
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { count?: number }) => (opts?.count ? `${key}:${opts.count}` : key),
  }),
}));
jest.mock('@/context/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('@/context/ServerContext', () => ({
  useServer: () => ({ isConnected: true, currentServer: { id: 's1' } }),
}));
jest.mock('@/context/TorrentContext', () => ({
  useTorrents: () => ({ torrents: [], categories: {}, tags: [] }),
}));
jest.mock('@/context/ApiVersionContext', () => ({
  useApiFeatures: () => ({ apiVersion: '2.11.4', features: {} }),
}));
const mockCart = { items: [] as SearchCartItem[], remove: jest.fn(), clear: jest.fn() };
jest.mock('@/context/SearchCartContext', () => ({ useSearchCart: () => mockCart }));
jest.mock('@/services/api/torrents', () => ({
  TORRENT_ADD_FAILED_MESSAGE: 'failed',
  torrentsApi: { addTorrent: jest.fn(), addTorrentFile: jest.fn() },
}));
jest.mock('@/services/api/search', () => ({ searchApi: { downloadTorrent: jest.fn() } }));
jest.mock('@/services/api/client', () => ({ apiClient: { getApiFeatures: () => ({}) } }));
jest.mock('@/services/api/categories', () => ({ categoriesApi: {} }));
jest.mock('@/services/api/tags', () => ({ tagsApi: {} }));
jest.mock('@/services/api/application', () => ({
  applicationApi: {
    getPreferences: jest.fn().mockResolvedValue({}),
    getDefaultSavePath: jest.fn().mockResolvedValue('/downloads'),
  },
}));
jest.mock('@/services/storage', () => ({
  storageService: {
    getPreferences: jest.fn().mockResolvedValue({}),
    updatePreferences: jest.fn().mockResolvedValue(undefined),
  },
}));
const mockStartTopUp = jest.fn();
jest.mock('@/services/search-tracker-topup', () => ({
  prepareTrackerTopUp: jest.fn(async () => mockStartTopUp),
  tagNewlyDownloadedTorrent: jest.fn(),
}));

const item = (overrides: Partial<SearchCartItem>): SearchCartItem => ({
  fileUrl: 'https://a.example/1.torrent',
  fileName: 'One',
  fileSize: 1,
  nbSeeders: 1,
  indexerLabel: '',
  ...overrides,
});

describe('AddTorrentScreen — cart checkout of grouped results (#343)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('submits the merged link, then attaches the other sources’ trackers', async () => {
    const followUp = { torrentId: 'h', trackers: ['udp://x:1'] };
    mockCart.items = [
      item({ fileUrl: 'magnet:?xt=a', addUrl: 'magnet:?xt=a&tr=merged', sourceCount: 3 }),
      item({ trackerFollowUp: followUp, fileName: 'Two', sourceCount: 2 }),
      item({ fileUrl: 'https://b.example/3.torrent', fileName: 'Three' }),
    ];
    jest.mocked(torrentsApi.addTorrent).mockResolvedValue(undefined as never);

    await render(<AddTorrentScreen />);
    await act(async () => {});
    expect(screen.getByText(/One.*screens\.search\.sourcesCount:3/)).toBeTruthy();
    expect(screen.queryByText(/Three.*sourcesCount/)).toBeNull();

    await fireEvent.press(screen.getByText('common.add'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());

    expect(jest.mocked(torrentsApi.addTorrent).mock.calls[0][0]).toEqual([
      'magnet:?xt=a&tr=merged',
      'https://a.example/1.torrent',
      'https://b.example/3.torrent',
    ]);
    expect(prepareTrackerTopUp).toHaveBeenCalledTimes(1);
    expect(jest.mocked(prepareTrackerTopUp).mock.calls[0][0]).toEqual(followUp);
    expect(mockStartTopUp).toHaveBeenCalledTimes(1);
  });
});
