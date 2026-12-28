import { liveStatsGapSeconds, SERVER_PROFILES, type Server } from '@tracearr/shared';
import type { useServerLiveStats } from '@/hooks/queries/useServers';
import { ServerBandwidthChart } from './BandwidthChart';
import { LiveChartGrid } from './LiveStatCard';
import { ServerResourceCharts } from './ServerResourceCharts';

interface OneServerChartsProps extends Omit<ReturnType<typeof useServerLiveStats>, 'isLoading'> {
  server: Server;
  isLoading?: boolean;
}

/** The live CPU, RAM and bandwidth cards of one server. */
export function OneServerCharts({
  server,
  statistics,
  statisticsAverages,
  bandwidth,
  bandwidthAverages,
  clockSkewMs,
  isLoading,
}: OneServerChartsProps) {
  const profile = SERVER_PROFILES[server.type];
  const showBandwidth =
    profile.reportsBandwidth || (server.type === 'dispatcharr' && !!bandwidth?.length);
  const shared = {
    server,
    isLoading,
    gapSeconds: liveStatsGapSeconds(server.type),
    clockSkewMs,
  };
  return (
    <LiveChartGrid bandwidth={showBandwidth}>
      <ServerResourceCharts
        {...shared}
        data={statistics}
        averages={statisticsAverages}
        processLabel={profile.displayName}
      />
      {showBandwidth && (
        <ServerBandwidthChart
          {...shared}
          data={bandwidth}
          averages={bandwidthAverages}
          samples={statistics}
        />
      )}
    </LiveChartGrid>
  );
}
