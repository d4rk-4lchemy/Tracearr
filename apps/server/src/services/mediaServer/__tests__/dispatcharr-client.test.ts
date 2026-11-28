import { afterEach, describe, expect, it, vi } from 'vitest';
import { DispatcharrClient } from '../dispatcharr/client.js';

const CHANNEL_UUID = '83bc83e0-4758-471a-ab01-8802d75831cf';
const OTHER_CHANNEL_UUID = 'd49f5f2c-8f78-4bc1-839c-f8e92a6d2185';
const PREVIEW_HASH = 'adfd1898ebf6'.padEnd(64, '0');

function jsonResponse(data: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  (
    DispatcharrClient as unknown as { credentialCache: Map<string, unknown> }
  ).credentialCache.clear();
  (
    DispatcharrClient as unknown as { credentialRequestsInFlight: Map<string, unknown> }
  ).credentialRequestsInFlight.clear();
  (
    DispatcharrClient as unknown as { outputProfileCache: Map<string, unknown> }
  ).outputProfileCache.clear();
});

describe('DispatcharrClient', () => {
  it('fetches users, expands channel details, enriches channels alongside a direct stream and filters anonymous sessions', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string> | undefined;
      expect(headers?.['X-API-Key']).toBe('api-key');

      if (url.endsWith('/api/accounts/users/')) {
        return jsonResponse([
          { id: 7, first_name: 'Valid', last_name: 'User', username: 'valid' },
          { id: 8, first_name: 'Anonymous', last_name: '', username: 'anonymous' },
        ]);
      }
      if (url.endsWith('/proxy/ts/status')) {
        return jsonResponse({
          channels: [
            { channel_id: CHANNEL_UUID, channel_name: 'News 24', client_count: 2 },
            { channel_id: OTHER_CHANNEL_UUID, client_count: 1 },
            { channel_id: PREVIEW_HASH, client_count: 1 },
          ],
        });
      }
      if (url.endsWith('/proxy/vod/stats/')) {
        return jsonResponse({
          vod_connections: [
            {
              content_type: 'movie',
              content_name: 'VOD Movie',
              content_uuid: 'movie-1',
              content_metadata: { duration_secs: 7200, year: 2022, logo_url: '/logos/movie-1.png' },
              connections: [
                {
                  client_id: 'vod_1',
                  user_id: '7',
                  client_ip: '203.0.113.50',
                  user_agent: 'VLC',
                  position_seconds: 50,
                },
              ],
            },
          ],
        });
      }
      if (url.endsWith(`/proxy/ts/status/${CHANNEL_UUID}`)) {
        return jsonResponse({
          channel_id: CHANNEL_UUID,
          stream_name: 'Stream Name Should Not Win',
          clients: [
            { client_id: 'client-1', user_id: '7', ip_address: '198.51.100.10' },
            { client_id: 'anon-client', user_id: '8', ip_address: '198.51.100.11' },
          ],
        });
      }
      if (url.endsWith(`/proxy/ts/status/${OTHER_CHANNEL_UUID}`)) {
        return jsonResponse({
          channel_id: OTHER_CHANNEL_UUID,
          channel_name: 'Channel Two',
          clients: [{ client_id: 'anonymous-zero', user_id: '0' }],
        });
      }
      if (url.endsWith(`/proxy/ts/status/${PREVIEW_HASH}`)) {
        return jsonResponse({
          channel_id: PREVIEW_HASH,
          stream_name: 'Direct Preview',
          clients: [{ client_id: 'preview-client', user_id: '7' }],
        });
      }
      if (url.endsWith('/api/channels/channels/by-uuids/')) {
        expect(init?.method).toBe('POST');
        expect(init?.body).toBe(JSON.stringify({ uuids: [CHANNEL_UUID, OTHER_CHANNEL_UUID] }));
        return jsonResponse([{ uuid: CHANNEL_UUID, logo_id: 'logo-123' }]);
      }
      if (url.endsWith('/api/epg/current-programs/')) {
        expect(init?.method).toBe('POST');
        const headers = init?.headers as Record<string, string> | undefined;
        expect(headers?.['Content-Type']).toBe('application/json');
        expect(init?.body).toBe(
          JSON.stringify({ channel_uuids: [CHANNEL_UUID, OTHER_CHANNEL_UUID] })
        );
        return jsonResponse([
          { channel_uuid: CHANNEL_UUID, title: 'Morning News' },
          { channel_uuid: OTHER_CHANNEL_UUID, title: 'Sports Live' },
        ]);
      }

      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    const client = new DispatcharrClient({ url: 'http://dispatcharr.local/', token: 'api-key' });
    const sessions = await client.getSessions();

    expect(fetchMock).toHaveBeenCalledTimes(9);
    expect(sessions).toHaveLength(3);
    expect(sessions[0]?.sessionKey).toBe(`${CHANNEL_UUID}:client-1`);
    expect(sessions[0]?.user.username).toBe('Valid User');
    expect(sessions[0]?.media.title).toBe('Morning News');
    expect(sessions[0]?.live?.channelTitle).toBe('News 24');
    expect(sessions[0]?.live?.channelThumb).toBe(
      'http://dispatcharr.local/api/channels/logos/logo-123/cache/'
    );
    expect(sessions[1]).toMatchObject({
      sessionKey: `${PREVIEW_HASH}:preview-client`,
      mediaId: PREVIEW_HASH,
    });
    expect(sessions[1]?.live?.channelThumb).toBeFalsy();
    expect(sessions[2]).toMatchObject({
      sessionKey: 'vod_1',
      mediaId: 'movie-1',
      media: { type: 'movie', title: 'VOD Movie', year: 2022 },
    });
  });

  it('skips logo and EPG requests when there are no channel UUIDs', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse([]));
    const client = new DispatcharrClient({ url: 'http://dispatcharr.local/', token: 'api-key' });

    const previewIds = [PREVIEW_HASH, `${PREVIEW_HASH}.p1`];
    await expect(client.getLogoPathByChannelId(previewIds)).resolves.toEqual(new Map());
    await expect(client.getCurrentProgramByChannelId(previewIds)).resolves.toEqual(new Map());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('includes anonymous sessions and users when ignoreAnonymousStreams is disabled', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string> | undefined;
      expect(headers?.['X-API-Key']).toBe('api-key');

      if (url.endsWith('/api/accounts/users/')) {
        return jsonResponse([
          { id: 7, first_name: 'Valid', last_name: 'User', username: 'valid' },
          { id: 8, first_name: 'Anonymous', last_name: '', username: 'anonymous' },
        ]);
      }
      if (url.endsWith('/proxy/ts/status')) {
        return jsonResponse({
          channels: [{ channel_id: CHANNEL_UUID, channel_name: 'News 24', client_count: 3 }],
        });
      }
      if (url.endsWith('/proxy/vod/stats/')) {
        return jsonResponse({
          vod_connections: [
            {
              content_type: 'movie',
              content_name: 'Anon VOD',
              content_uuid: 'movie-2',
              content_metadata: { duration_secs: 3600 },
              connections: [{ client_id: 'vod_anon', user_id: '0', client_ip: '198.51.100.90' }],
            },
          ],
        });
      }
      if (url.endsWith(`/proxy/ts/status/${CHANNEL_UUID}`)) {
        return jsonResponse({
          channel_id: CHANNEL_UUID,
          clients: [
            { client_id: 'client-1', user_id: '7', ip_address: '198.51.100.10' },
            { client_id: 'anon-client', user_id: '8', ip_address: '198.51.100.11' },
            { client_id: 'anon-zero', user_id: '0', ip_address: '198.51.100.12' },
          ],
        });
      }
      if (url.endsWith('/api/channels/channels/by-uuids/')) {
        return jsonResponse([{ uuid: CHANNEL_UUID, logo_id: 'logo-123' }]);
      }
      if (url.endsWith('/api/epg/current-programs/')) {
        return jsonResponse([{ channel_uuid: CHANNEL_UUID, title: 'Morning News' }]);
      }

      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    const client = new DispatcharrClient({
      url: 'http://dispatcharr.local/',
      token: 'api-key',
      ignoreAnonymousStreams: false,
    });

    const [users, sessions] = await Promise.all([client.getUsers(), client.getSessions()]);

    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(users.map((user) => user.username)).toEqual(['Valid User', 'Anonymous']);
    expect(sessions).toHaveLength(4);
    expect(sessions.map((session) => session.user.username)).toEqual([
      'Valid User',
      'Anonymous',
      'Anonymous',
      'Anonymous',
    ]);
  });

  it('fetches output profiles for v0.25.x profile-backed sessions and maps output details', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string> | undefined;
      expect(headers?.['X-API-Key']).toBe('api-key');

      if (url.endsWith('/api/accounts/users/')) {
        return jsonResponse([{ id: 7, first_name: 'Valid', last_name: 'User', username: 'valid' }]);
      }
      if (url.endsWith('/proxy/ts/status')) {
        return jsonResponse({
          channels: [{ channel_id: CHANNEL_UUID, channel_name: 'News 24', client_count: 1 }],
        });
      }
      if (url.endsWith('/proxy/vod/stats/')) {
        return jsonResponse({ vod_connections: [] });
      }
      if (url.endsWith(`/proxy/ts/status/${CHANNEL_UUID}`)) {
        return jsonResponse({
          channel_id: CHANNEL_UUID,
          channel_name: 'News 24',
          ffmpeg_speed: 0.94,
          video_codec: 'H264',
          audio_codec: 'AC3',
          clients: [
            {
              client_id: 'client-1',
              user_id: '7',
              ip_address: '198.51.100.10',
              output_format: 'mpegts',
              output_profile_id: 5,
            },
          ],
        });
      }
      if (url.endsWith('/api/core/outputprofiles/')) {
        return jsonResponse([
          {
            id: 5,
            name: 'Web Player',
            command: 'ffmpeg',
            parameters: '-i pipe:0 -c:v copy -c:a aac -b:a 192k -ac 2 -f mpegts pipe:1',
            is_active: true,
          },
        ]);
      }
      if (url.endsWith('/api/channels/channels/by-uuids/')) {
        return jsonResponse([{ uuid: CHANNEL_UUID, logo_id: 'logo-123' }]);
      }
      if (url.endsWith('/api/epg/current-programs/')) {
        return jsonResponse([{ channel_uuid: CHANNEL_UUID, title: 'Morning News' }]);
      }

      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    const client = new DispatcharrClient({ url: 'http://dispatcharr.local/', token: 'api-key' });
    const sessions = await client.getSessions();

    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.quality).toMatchObject({
      isTranscode: true,
      videoDecision: 'directplay',
      audioDecision: 'transcode',
      streamAudioCodec: 'AAC',
      streamAudioDetails: { bitrate: 192, channels: 2 },
    });
    expect(sessions[0]?.quality.transcodeInfo).toMatchObject({
      sourceContainer: 'MPEGTS',
      streamContainer: 'MPEGTS',
      reasons: ['Dispatcharr output profile: Web Player'],
    });
    expect(sessions[0]?.quality.transcodeInfo?.speed).toBe(0.94);
  });

  it('does not fetch output profiles when sessions do not use output_profile_id', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string> | undefined;
      expect(headers?.['X-API-Key']).toBe('api-key');

      if (url.endsWith('/api/accounts/users/')) {
        return jsonResponse([{ id: 7, first_name: 'Valid', last_name: 'User', username: 'valid' }]);
      }
      if (url.endsWith('/proxy/ts/status')) {
        return jsonResponse({
          channels: [{ channel_id: CHANNEL_UUID, channel_name: 'News 24', client_count: 1 }],
        });
      }
      if (url.endsWith('/proxy/vod/stats/')) {
        return jsonResponse({ vod_connections: [] });
      }
      if (url.endsWith(`/proxy/ts/status/${CHANNEL_UUID}`)) {
        return jsonResponse({
          channel_id: CHANNEL_UUID,
          channel_name: 'News 24',
          ffmpeg_speed: 1.04,
          clients: [{ client_id: 'client-1', user_id: '7', ip_address: '198.51.100.10' }],
        });
      }
      if (url.endsWith('/api/channels/channels/by-uuids/')) {
        return jsonResponse([{ uuid: CHANNEL_UUID, logo_id: 'logo-123' }]);
      }
      if (url.endsWith('/api/epg/current-programs/')) {
        return jsonResponse([{ channel_uuid: CHANNEL_UUID, title: 'Morning News' }]);
      }
      if (url.endsWith('/api/core/outputprofiles/')) {
        throw new Error('output profiles endpoint should not be called');
      }

      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    const client = new DispatcharrClient({ url: 'http://dispatcharr.local/', token: 'api-key' });
    const sessions = await client.getSessions();

    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(sessions[0]?.quality.transcodeInfo?.speed).toBe(1.04);
  });

  it('returns live sessions when vod stats fetch fails', async () => {
    const client = new DispatcharrClient({ url: 'http://dispatcharr.local/', token: 'api-key' });
    const liveSessions = [
      {
        sessionKey: `${CHANNEL_UUID}:client-1`,
        userId: '7',
        user: { id: '7', username: 'Valid User' },
        mediaId: CHANNEL_UUID,
        media: { type: 'episode', title: 'Morning News' },
      },
    ];

    vi.spyOn(client, 'getStatusSnapshot').mockResolvedValue([{ channel_id: 'channel-1' }]);
    vi.spyOn(client, 'getVodStatsSnapshot').mockRejectedValue(new Error('vod unavailable'));
    vi.spyOn(client, 'getUserMap').mockResolvedValue(new Map());
    vi.spyOn(client, 'buildSessionsFromStatusSnapshot').mockResolvedValue(liveSessions as never);
    const buildVodSpy = vi.spyOn(client, 'buildSessionsFromVodStatsSnapshot');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(client.getSessions()).resolves.toEqual(liveSessions);
    expect(buildVodSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      'Failed to fetch Dispatcharr VOD stats from http://dispatcharr.local; continuing with live sessions only',
      expect.any(Error)
    );
  });

  it('uses bearer auth for JWT-like tokens', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const headers = init?.headers as Record<string, string> | undefined;
      expect(headers?.Authorization).toBe('Bearer a.b.c');
      return jsonResponse([]);
    });

    const client = new DispatcharrClient({ url: 'http://dispatcharr.local', token: 'a.b.c' });
    await client.getUsers();
  });

  it('authenticates with username/password credential token and then uses JWT bearer', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/accounts/token/')) {
        expect(init?.method).toBe('POST');
        return jsonResponse({
          access: 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjQ3NDA3MTY4MDB9.signature',
          refresh: 'refresh-token',
        });
      }
      if (url.endsWith('/api/accounts/users/')) {
        const headers = init?.headers as Record<string, string> | undefined;
        expect(headers?.Authorization).toBe(
          'Bearer eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjQ3NDA3MTY4MDB9.signature'
        );
        return jsonResponse([]);
      }
      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    const token = DispatcharrClient.encodeCredentialToken('admin', 'secret');
    const client = new DispatcharrClient({ url: 'http://dispatcharr.local', token });
    await client.getUsers();
  });

  it('shares concurrent credential authentication across REST requests', async () => {
    let resolveTokenRequest = (): void => undefined;
    const tokenRequest = new Promise<Response>((resolve) => {
      resolveTokenRequest = () =>
        resolve(
          jsonResponse({
            access: 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjQ3NDA3MTY4MDB9.signature',
            refresh: 'refresh-token',
          })
        );
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/accounts/token/')) return tokenRequest;
      if (url.endsWith('/api/accounts/users/')) return jsonResponse([]);
      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    const token = DispatcharrClient.encodeCredentialToken('admin', 'secret');
    const clients = Array.from(
      { length: 3 },
      () => new DispatcharrClient({ url: 'http://dispatcharr.local', token })
    );
    const requests = clients.map((client) => client.getUsers());

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    resolveTokenRequest();

    await expect(Promise.all(requests)).resolves.toEqual([[], [], []]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('does not reuse cached authentication when the password changes', async () => {
    const tokenBodies: Array<{ username: string; password: string }> = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/accounts/token/')) {
        const body = JSON.parse(String(init?.body)) as { username: string; password: string };
        tokenBodies.push(body);
        if (body.password === 'wrong-password') {
          return jsonResponse({ detail: 'Invalid credentials' }, { status: 401 });
        }
        const access =
          body.password === 'old-password'
            ? 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjQ3NDA3MTY4MDB9.old'
            : 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjQ3NDA3MTY4MDB9.new';
        return jsonResponse({ access, refresh: null });
      }
      if (url.endsWith('/api/accounts/users/')) return jsonResponse([]);
      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    const makeClient = (password: string) =>
      new DispatcharrClient({
        url: 'http://dispatcharr.local',
        token: DispatcharrClient.encodeCredentialToken('admin', password),
      });

    await expect(makeClient('old-password').getUsers()).resolves.toEqual([]);
    await expect(makeClient('wrong-password').getUsers()).rejects.toThrow();
    await expect(makeClient('new-password').getUsers()).resolves.toEqual([]);
    await expect(makeClient('new-password').getUsers()).resolves.toEqual([]);

    expect(tokenBodies).toEqual([
      { username: 'admin', password: 'old-password' },
      { username: 'admin', password: 'wrong-password' },
      { username: 'admin', password: 'new-password' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('terminates live sessions using ts stop_client endpoint', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse({ success: true }));
    const client = new DispatcharrClient({ url: 'http://dispatcharr.local', token: 'api-key' });

    await expect(client.terminateSession('channel-1:client-1')).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://dispatcharr.local/proxy/ts/stop_client/channel-1',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ client_id: 'client-1' }),
      })
    );
  });

  it('terminates vod sessions using vod stop_client endpoint', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse({ success: true }));
    const client = new DispatcharrClient({ url: 'http://dispatcharr.local', token: 'api-key' });

    await expect(client.terminateSession('vod_123')).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://dispatcharr.local/proxy/vod/stop_client/',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ client_id: 'vod_123' }),
      })
    );
  });
});
