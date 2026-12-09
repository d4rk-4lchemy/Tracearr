// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { SessionWithDetails } from '@tracearr/shared';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HistoryTable } from './HistoryTable';
import { DEFAULT_COLUMN_VISIBILITY } from './historyColumns';

const { t } = vi.hoisted(() => ({ t: vi.fn((key: string) => key) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }));

vi.mock('@/hooks/useServerColorMap', () => ({ useServerColorMap: () => new Map() }));

// jsdom cannot lay out the real scroll container, so every row is rendered.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 53,
    getVirtualItems: () =>
      count > 0
        ? [
            {
              index: 0,
              key: 0,
              start: 0,
              end: 53,
              size: 53,
              lane: 0,
            },
          ]
        : [],
    measureElement: vi.fn(),
  }),
}));

vi.mock('@/hooks/useServerColorMap', () => ({
  useServerColorMap: () => new Map(),
}));

function makeSession(overrides: Partial<SessionWithDetails> = {}): SessionWithDetails {
  return {
    profileId: null,
    profileName: null,
    id: 'session-1',
    serverId: 'server-1',
    serverUserId: 'user-1',
    sessionKey: 'sk-1',
    state: 'stopped',
    mediaType: 'movie',
    mediaTitle: 'Very Long Movie Name That Should Be Truncated On Mobile Layout',
    grandparentTitle: null,
    seasonNumber: null,
    episodeNumber: null,
    year: 2026,
    thumbPath: null,
    serverVersionKey: null,
    parentRatingKey: null,
    grandparentRatingKey: null,
    mediaId: null,
    showMediaId: null,
    imdbId: null,
    tmdbId: null,
    tvdbId: null,
    startedAt: new Date(),
    stoppedAt: new Date(),
    durationMs: 120_000,
    totalDurationMs: 7_200_000,
    progressMs: 2_100_000,
    lastPausedAt: null,
    pausedDurationMs: 0,
    referenceId: null,
    watched: false,
    ipAddress: '127.0.0.1',
    geoCity: null,
    geoRegion: null,
    geoCountry: null,
    geoContinent: null,
    geoPostal: null,
    geoLat: null,
    geoLon: null,
    geoAsnNumber: null,
    geoAsnOrganization: null,
    isLocal: false,
    playerName: 'Player',
    deviceId: 'device-1',
    product: 'App',
    device: 'Phone',
    platform: 'iOS',
    quality: null,
    isTranscode: false,
    videoDecision: 'directplay',
    audioDecision: 'directplay',
    bitrate: null,
    sourceVideoCodec: null,
    sourceAudioCodec: null,
    sourceAudioChannels: null,
    sourceVideoWidth: null,
    sourceVideoHeight: null,
    sourceVideoDetails: null,
    sourceAudioDetails: null,
    streamVideoCodec: null,
    streamAudioCodec: null,
    streamVideoDetails: null,
    streamAudioDetails: null,
    transcodeInfo: null,
    subtitleInfo: null,
    channelTitle: null,
    channelIdentifier: null,
    channelThumb: null,
    artistName: null,
    albumName: null,
    trackNumber: null,
    discNumber: null,
    user: {
      id: 'user-1',
      username: 'alice',
      thumbUrl: null,
      identityName: null,
    },
    server: {
      id: 'server-1',
      name: 'Plex',
      type: 'plex',
    },
    ...overrides,
  };
}

describe('HistoryTable content layout', () => {
  it('keeps content readable by restoring a scrollable minimum table width', () => {
    render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable sessions={[makeSession()]} columnVisibility={DEFAULT_COLUMN_VISIBILITY} />
        </MemoryRouter>
      </TooltipProvider>
    );

    const table = screen.getByRole('table');
    expect(table.className).toContain('w-full');
    expect(table).toHaveStyle({ minWidth: '1260px' });

    const title = screen.getByText(
      'Very Long Movie Name That Should Be Truncated On Mobile Layout'
    );
    expect(title.closest('span')?.className).toContain('truncate');
    expect(title.closest('span')?.className).toContain('min-w-0');
    expect(title.closest('span')?.className).toContain('flex-1');

    const contentHeader = screen.getByRole('columnheader', { name: 'labels.content' });
    expect(contentHeader).toHaveStyle({ width: '26%', minWidth: '300px' });

    const contentCell = title.closest('td');
    expect(contentCell).not.toBeNull();
    expect(contentCell).toHaveStyle({ width: '26%', minWidth: '300px' });
    expect(contentCell?.className).toContain('overflow-hidden');
  });

  it('accounts for the server column only in multi-server mode', () => {
    const { rerender } = render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[makeSession()]}
            columnVisibility={DEFAULT_COLUMN_VISIBILITY}
            isMultiServer
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.getByRole('table')).toHaveStyle({ minWidth: '1410px' });

    rerender(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable sessions={[makeSession()]} columnVisibility={DEFAULT_COLUMN_VISIBILITY} />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.getByRole('table')).toHaveStyle({ minWidth: '1260px' });
  });

  it('recalculates its minimum width when visible columns change', () => {
    const ipAddress = '2001:0db8:85a3:0000:0000:8a2e:0370:7334';
    render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[makeSession({ ipAddress })]}
            columnVisibility={{ ...DEFAULT_COLUMN_VISIBILITY, content: false, ip: true }}
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.getByRole('table')).toHaveStyle({ minWidth: '1090px' });
    const ip = screen.getByText(ipAddress);
    expect(ip).toHaveClass('block', 'truncate');
    expect(ip.closest('td')).toHaveStyle({
      width: '130px',
      minWidth: '130px',
      maxWidth: '130px',
    });
  });
});

describe('HistoryTable live content display', () => {
  it('shows the channel as primary and programme as secondary for unified live TV', () => {
    render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[
              makeSession({
                mediaType: 'live',
                mediaTitle: 'Evening Movie',
                channelTitle: 'Classic Hits TV',
                year: null,
                server: {
                  id: 'server-1',
                  name: 'Dispatcharr',
                  type: 'dispatcharr',
                },
              }),
            ]}
            columnVisibility={DEFAULT_COLUMN_VISIBILITY}
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.getByText('Classic Hits TV')).toBeInTheDocument();
    expect(screen.getByText('Evening Movie')).toBeInTheDocument();
    expect(screen.queryByText('pages:yourStats.tier.abandoned')).not.toBeInTheDocument();
    expect(screen.queryByText('Sampled')).not.toBeInTheDocument();
    expect(screen.queryByText('Engaged')).not.toBeInTheDocument();
    expect(screen.queryByText('common:playback.watched')).not.toBeInTheDocument();
  });

  it('falls back to the media title when a live session has no channel name', () => {
    render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[
              makeSession({
                mediaType: 'live',
                mediaTitle: 'Fallback Channel',
                channelTitle: null,
                year: null,
              }),
            ]}
            columnVisibility={DEFAULT_COLUMN_VISIBILITY}
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.getByText('Fallback Channel')).toBeInTheDocument();
  });

  it('does not render engagement badges for Dispatcharr catch-up history rows', () => {
    render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[
              makeSession({
                mediaType: 'live',
                mediaTitle: 'Morning News',
                channelTitle: 'News 24',
                year: null,
                totalDurationMs: 5_400_000,
                progressMs: 4_900_000,
                dispatcharrPlaybackKind: 'catchup',
                server: {
                  id: 'server-1',
                  name: 'Dispatcharr',
                  type: 'dispatcharr',
                },
              }),
            ]}
            columnVisibility={DEFAULT_COLUMN_VISIBILITY}
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.getByText('News 24')).toBeInTheDocument();
    expect(screen.queryByText('common:playback.watched')).not.toBeInTheDocument();
    expect(screen.queryByText('Engaged')).not.toBeInTheDocument();
    expect(screen.queryByText('Sampled')).not.toBeInTheDocument();
    expect(screen.queryByText('pages:yourStats.tier.abandoned')).not.toBeInTheDocument();
  });

  it('shows a catch-up icon for Dispatcharr catch-up history rows', () => {
    const { container } = render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[
              makeSession({
                mediaType: 'live',
                mediaTitle: 'Morning News',
                channelTitle: 'News 24',
                year: null,
                dispatcharrPlaybackKind: 'catchup',
                server: {
                  id: 'server-1',
                  name: 'Dispatcharr',
                  type: 'dispatcharr',
                },
              }),
            ]}
            columnVisibility={DEFAULT_COLUMN_VISIBILITY}
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.getByText('News 24')).toBeInTheDocument();
    expect(screen.getByTitle('Catch-up')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="history-catchup-badge"]')).toBeTruthy();
  });

  it('does not show a catch-up icon for normal Dispatcharr live history rows', () => {
    const { container } = render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[
              makeSession({
                mediaType: 'live',
                mediaTitle: 'Evening Show',
                channelTitle: 'Live Channel',
                year: null,
                dispatcharrPlaybackKind: 'live',
                server: {
                  id: 'server-1',
                  name: 'Dispatcharr',
                  type: 'dispatcharr',
                },
              }),
            ]}
            columnVisibility={DEFAULT_COLUMN_VISIBILITY}
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.queryByTitle('Catch-up')).not.toBeInTheDocument();
    expect(container.querySelector('[data-testid="history-catchup-badge"]')).toBeNull();
  });

  it('does not show a catch-up icon for non-Dispatcharr history rows', () => {
    const { container } = render(
      <TooltipProvider>
        <MemoryRouter>
          <HistoryTable
            sessions={[
              makeSession({
                mediaType: 'live',
                mediaTitle: 'Catch-up Looking Title',
                channelTitle: 'Plex Live',
                year: null,
                dispatcharrPlaybackKind: 'catchup',
                server: {
                  id: 'server-1',
                  name: 'Plex',
                  type: 'plex',
                },
              }),
            ]}
            columnVisibility={DEFAULT_COLUMN_VISIBILITY}
          />
        </MemoryRouter>
      </TooltipProvider>
    );

    expect(screen.queryByTitle('Catch-up')).not.toBeInTheDocument();
    expect(container.querySelector('[data-testid="history-catchup-badge"]')).toBeNull();
  });
});

function renderTable(
  overrides: Partial<SessionWithDetails>,
  onSessionClick?: (session: SessionWithDetails) => void,
  options?: Pick<
    ComponentProps<typeof HistoryTable>,
    'sortBy' | 'sortDir' | 'onSortChange' | 'profileNames' | 'isMultiServer'
  >
) {
  const session = {
    profileName: null,
    id: 'session-1',
    serverId: 'server-1',
    serverUserId: 'su-1',
    server: { id: 'server-1', name: 'Jelly', type: 'jellyfin' },
    user: { id: 'su-1', username: 'alice', thumbUrl: null, identityName: null },
    state: 'stopped',
    mediaType: 'movie',
    mediaTitle: 'Heat',
    startedAt: new Date('2024-01-01T20:00:00Z'),
    stoppedAt: new Date('2024-01-01T21:55:00Z'),
    durationMs: 6_900_000,
    totalDurationMs: 7_200_000,
    watched: true,
    geoLat: null,
    geoLon: null,
    ...overrides,
  } as unknown as SessionWithDetails;

  return render(
    <MemoryRouter>
      <TooltipProvider>
        <HistoryTable
          sessions={[session]}
          onSessionClick={onSessionClick}
          columnVisibility={{ ...DEFAULT_COLUMN_VISIBILITY, progress: true }}
          {...options}
        />
      </TooltipProvider>
    </MemoryRouter>
  );
}

describe('HistoryTable', () => {
  it('shows no percentage and no engagement badge for a play with a length but no position', () => {
    renderTable({ progressMs: null });

    expect(screen.getByText('Heat')).toBeInTheDocument();
    expect(screen.queryByText(/^\d+%$/)).not.toBeInTheDocument();
    expect(screen.queryByText('pages:yourStats.tier.abandoned')).not.toBeInTheDocument();
  });

  it('shows 0% and the abandoned badge for a play whose position is a measured 0', () => {
    renderTable({ progressMs: 0 });

    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByText('pages:yourStats.tier.abandoned')).toBeInTheDocument();
  });

  it('says played on a finished track and watched on a finished episode', () => {
    const { unmount } = renderTable({
      mediaType: 'track',
      progressMs: 200_000,
      totalDurationMs: 210_000,
    });
    expect(screen.getByText('common:playback.played')).toBeInTheDocument();
    expect(screen.queryByText('common:playback.watched')).not.toBeInTheDocument();
    unmount();

    renderTable({ mediaType: 'episode', progressMs: 2_500_000, totalDurationMs: 2_700_000 });
    expect(screen.getByText('common:playback.watched')).toBeInTheDocument();
  });

  it('marks a play with several segments by its count, and a single one not at all', () => {
    const { unmount } = renderTable({ segmentCount: 3 });
    expect(screen.getByLabelText('count.segment')).toHaveTextContent('3');
    unmount();

    renderTable({ segmentCount: 1 });
    expect(screen.queryByLabelText('count.segment')).not.toBeInTheDocument();
  });

  it('names the profile in its own column when given the names', () => {
    renderTable({ profileId: 'p-robin' }, undefined, {
      profileNames: new Map([['p-robin', 'Robin']]),
    });

    expect(screen.getByRole('columnheader', { name: 'labels.profile' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Robin' })).toBeInTheDocument();
  });

  it('names a play whose profile has no row by the name it stored', () => {
    renderTable({ profileId: null, profileName: 'Kids' }, undefined, { profileNames: new Map() });

    expect(screen.getByRole('cell', { name: 'Kids' })).toBeInTheDocument();
  });

  it('shows the missing-value marker for a play with no profile', () => {
    renderTable({ profileId: null }, undefined, { profileNames: new Map() });
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    const cells = screen.getAllByRole('cell');
    expect(cells[headers.indexOf('labels.profile')]).toHaveTextContent(/^\u2014$/);
  });

  it('mutes a removed profile over the account avatar and says so in its title', () => {
    renderTable({ nonMainProfile: { name: 'Sam', thumbUrl: null, removed: true } });

    const profile = screen.getByRole('img', { name: 'labels.profileRemoved' });
    expect(profile).toHaveAttribute('title', 'labels.profileRemoved');
    expect(t).toHaveBeenCalledWith('labels.profileRemoved', { name: 'Sam' });
    expect(screen.getByRole('link', { name: /alice/ })).not.toHaveTextContent('Sam');
  });

  it('keeps room for the content column past the fixed columns, so a narrow window scrolls', () => {
    renderTable({}, undefined, { isMultiServer: true, profileNames: new Map() });

    const fixedWidth = screen
      .getAllByRole('columnheader')
      .filter((header) => header.style.width.endsWith('px'))
      .reduce((sum, header) => sum + parseFloat(header.style.width), 0);
    const tableMinWidth = parseFloat(screen.getByRole('table').style.minWidth);
    expect(tableMinWidth - fixedWidth).toBeGreaterThanOrEqual(280);
  });

  it('sorts the data table from its date header', () => {
    const onSortChange = vi.fn();
    renderTable({}, undefined, { sortBy: 'startedAt', sortDir: 'desc', onSortChange });

    const dateHeader = screen.getByRole('columnheader', { name: 'labels.date' });
    expect(dateHeader).toHaveAttribute('aria-sort', 'descending');
    fireEvent.click(screen.getByRole('button', { name: 'labels.date' }));
    expect(onSortChange).toHaveBeenCalledWith('startedAt');
  });

  it('heads the empty table with translated column names and empty copy', () => {
    render(
      <MemoryRouter>
        <TooltipProvider>
          <HistoryTable sessions={[]} columnVisibility={DEFAULT_COLUMN_VISIBILITY} />
        </TooltipProvider>
      </MemoryRouter>
    );

    expect(screen.getByRole('columnheader', { name: 'labels.date' })).toBeInTheDocument();
    expect(screen.getByText('empty.noSessionsFound')).toBeInTheDocument();
    expect(screen.getByText('pages:violations.tryAdjustingFilters')).toBeInTheDocument();
  });

  it('links the show and the episode without opening the row', () => {
    const onSessionClick = vi.fn();
    renderTable(
      {
        mediaType: 'episode',
        mediaTitle: 'Pilot',
        grandparentTitle: 'Lost',
        seasonNumber: 1,
        episodeNumber: 2,
        mediaId: 'episode-1',
        showMediaId: 'show-1',
      },
      onSessionClick
    );

    expect(screen.getByRole('link', { name: 'Lost' })).toHaveAttribute('href', '/media/show-1');
    fireEvent.click(screen.getByRole('link', { name: /Pilot/ }));

    expect(screen.getByRole('link', { name: /Pilot/ })).toHaveAttribute('href', '/media/episode-1');
    expect(onSessionClick).not.toHaveBeenCalled();
  });
});
