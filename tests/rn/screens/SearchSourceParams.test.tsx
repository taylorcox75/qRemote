/**
 * A Search result's URL must reach the add dialogs unchanged. Uses the real
 * expo-router, because its param decoding is what used to break the URL.
 */
import React from 'react';
import { Text } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { buildSourceParams } from '@/utils/search-download';

jest.unmock('expo-router');

function Target() {
  const { sourceUrl, sourcePlugin } = useLocalSearchParams<{
    sourceUrl?: string;
    sourcePlugin?: string;
  }>();
  return (
    <>
      <Text testID="url">{sourceUrl}</Text>
      <Text testID="plugin">{sourcePlugin}</Text>
    </>
  );
}

const PAGE_URL = 'https://example.org/Some%20Linux%20ISO.html';

async function open(params: { sourceUrl: string; sourcePlugin?: string }) {
  await renderRouter({ index: () => null, 'torrents/add': Target }, { initialUrl: '/' });
  await act(async () => {
    router.push({ pathname: '/torrents/add', params });
  });
}

describe('Search → add dialog route params', () => {
  it.each([
    ['a page URL with %20', PAGE_URL],
    ['a URL with a literal percent', 'https://example.org/100%25%20free.html'],
    [
      'a magnet with encoded trackers',
      'magnet:?xt=urn:btih:abc&dn=A%26B&tr=udp%3A%2F%2Ft.org%3A80',
    ],
  ])('keeps %s unchanged', async (_name, url) => {
    await open(buildSourceParams(url, 'exampleplugin'));
    expect(screen.getByTestId('url').props.children).toBe(url);
    expect(screen.getByTestId('plugin').props.children).toBe('exampleplugin');
  });

  it('shows why: a raw URL loses its %20', async () => {
    await open({ sourceUrl: PAGE_URL });
    expect(screen.getByTestId('url').props.children).toBe(decodeURIComponent(PAGE_URL));
  });
});
