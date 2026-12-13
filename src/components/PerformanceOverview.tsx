import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Clock,
  ChevronRight,
  LogIn,
  Navigation,
  RefreshCw,
  Search,
  Timer,
  Users,
} from 'lucide-react';
import { TRANSLATIONS } from '../i18n/translations';
import {
  AppLang,
  DailyPunctualityPoint,
  DriverDetailedSummary,
  PerformanceOverviewData,
  ThemeMode,
} from '../types';

interface PerformanceOverviewProps {
  adminToken: string;
  theme: ThemeMode;
  lang: AppLang;
  onBack: () => void;
  onUnauthorized: () => void;
}

interface HoveredDayState {
  point: DailyPunctualityPoint;
  x: number;
  y: number;
}

function getPunctualityColor(pct: number, isDark: boolean): string {
  if (pct >= 90) return isDark ? '#34d399' : '#16a34a';
  if (pct >= 75) return isDark ? '#fbbf24' : '#d97706';
  return isDark ? '#f87171' : '#dc2626';
}

export function PerformanceOverview({
  adminToken,
  theme,
  lang,
  onBack,
  onUnauthorized,
}: PerformanceOverviewProps) {
  const t = TRANSLATIONS[lang];
  const isDark = theme === 'dark';

  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [data, setData] = useState<PerformanceOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const trendContainerRef = useRef<HTMLDivElement | null>(null);
  const trendSvgRef = useRef<SVGSVGElement | null>(null);
  const [trendWidth, setTrendWidth] = useState(640);
  const [hoveredDay, setHoveredDay] = useState<HoveredDayState | null>(null);

  const fetchPerformance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ days: '30' });
      if (selectedDriverId) {
        params.set('driverId', selectedDriverId);
      }
      const res = await fetch(`/api/admin/performance?${params.toString()}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Could not load performance metrics.');
        return;
      }
      setData(json as PerformanceOverviewData);
    } catch {
      setError('Network error while loading 30-day driver analytics.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, selectedDriverId, onUnauthorized]);

  useEffect(() => {
    void fetchPerformance();
  }, [fetchPerformance]);

  // Responsive container measurement for D3 chart in driver detail view
  useEffect(() => {
    const trendEl = trendContainerRef.current;
    if (!trendEl) return;

    const initialW = Math.floor(trendEl.getBoundingClientRect().width);
    if (initialW > 0) setTrendWidth(initialW);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) setTrendWidth(w);
      }
    });
    observer.observe(trendEl);

    return () => observer.disconnect();
  }, [data, selectedDriverId]);

  // D3 Chart: 30-Day Punctuality Trend (Area + Line + Target Line + Hover Crosshair)
  useEffect(() => {
    const svgEl = trendSvgRef.current;
    if (!selectedDriverId || !svgEl || !data || data.dailySeries.length === 0) {
      return;
    }

    const width = Math.max(300, trendWidth);
    const height = 260;
    const margin = { top: 20, right: 20, bottom: 34, left: 44 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const parseDate = d3.utcParse('%Y-%m-%d');
    const formatAxisDate = d3.utcFormat('%b %d');

    const parsedPoints = data.dailySeries
      .map((d) => ({
        raw: d,
        dateObj: parseDate(d.date) || new Date(d.date),
      }))
      .sort((a, b) => a.dateObj.getTime() - b.dateObj.getTime());

    const activePoints = parsedPoints.filter((p) => p.raw.totalTrips > 0);
    if (parsedPoints.length === 0) return;

    const xScale = d3
      .scaleUtc()
      .domain(d3.extent(parsedPoints, (d) => d.dateObj) as [Date, Date])
      .range([0, innerWidth]);

    const yScale = d3.scaleLinear().domain([0, 100]).range([innerHeight, 0]);

    const defs = svg.append('defs');
    const gradId = `punctuality-grad-${isDark ? 'dark' : 'light'}`;
    const gradient = defs
      .append('linearGradient')
      .attr('id', gradId)
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    gradient
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', isDark ? '#3b82f6' : '#1d4ed8')
      .attr('stop-opacity', isDark ? 0.34 : 0.22);
    gradient
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', isDark ? '#3b82f6' : '#1d4ed8')
      .attr('stop-opacity', 0.02);

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const lineStroke = isDark ? '#60a5fa' : '#1d4ed8';

    const yTicks = [0, 25, 50, 75, 100];
    g.selectAll('.y-grid')
      .data(yTicks)
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', gridStroke)
      .attr('stroke-width', 1);

    const targetY = yScale(90);
    g.append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', targetY)
      .attr('y2', targetY)
      .attr('stroke', isDark ? '#34d399' : '#16a34a')
      .attr('stroke-width', 1.25)
      .attr('stroke-dasharray', '4,4')
      .attr('opacity', 0.8);

    g.append('text')
      .attr('x', innerWidth - 4)
      .attr('y', targetY - 6)
      .attr('text-anchor', 'end')
      .attr('fill', isDark ? '#34d399' : '#15803d')
      .style('font-size', '10px')
      .style('font-weight', '600')
      .text('90% Target');

    const xAxis = d3
      .axisBottom<Date>(xScale)
      .ticks(width < 480 ? 5 : 7)
      .tickFormat((d) => formatAxisDate(d));

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis)
      .call((axis) => axis.select('.domain').attr('stroke', gridStroke))
      .call((axis) => axis.selectAll('.tick line').attr('stroke', gridStroke))
      .call((axis) =>
        axis
          .selectAll('.tick text')
          .attr('fill', textColor)
          .style('font-size', '11px')
      );

    const yAxis = d3
      .axisLeft<number>(yScale)
      .tickValues(yTicks)
      .tickFormat((d) => `${d}%`);

    g.append('g')
      .call(yAxis)
      .call((axis) => axis.select('.domain').remove())
      .call((axis) => axis.selectAll('.tick line').remove())
      .call((axis) =>
        axis
          .selectAll('.tick text')
          .attr('fill', textColor)
          .style('font-size', '11px')
          .style('font-variant-numeric', 'tabular-nums')
      );

    if (activePoints.length > 0) {
      const areaGen = d3
        .area<(typeof activePoints)[number]>()
        .x((d) => xScale(d.dateObj))
        .y0(innerHeight)
        .y1((d) => yScale(d.raw.onTimePct))
        .curve(d3.curveMonotoneX);

      const lineGen = d3
        .line<(typeof activePoints)[number]>()
        .x((d) => xScale(d.dateObj))
        .y((d) => yScale(d.raw.onTimePct))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(activePoints)
        .attr('fill', `url(#${gradId})`)
        .attr('d', areaGen);

      g.append('path')
        .datum(activePoints)
        .attr('fill', 'none')
        .attr('stroke', lineStroke)
        .attr('stroke-width', 2.25)
        .attr('d', lineGen);

      g.selectAll('.day-dot')
        .data(activePoints)
        .enter()
        .append('circle')
        .attr('cx', (d) => xScale(d.dateObj))
        .attr('cy', (d) => yScale(d.raw.onTimePct))
        .attr('r', 3.4)
        .attr('fill', (d) => getPunctualityColor(d.raw.onTimePct, isDark))
        .attr('stroke', isDark ? '#0f172a' : '#ffffff')
        .attr('stroke-width', 1.5);
    }

    const crosshair = g
      .append('line')
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', isDark ? '#64748b' : '#94a3b8')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '3,3')
      .style('opacity', 0);

    const focusRing = g
      .append('circle')
      .attr('r', 5.5)
      .attr('fill', lineStroke)
      .attr('stroke', isDark ? '#0f172a' : '#ffffff')
      .attr('stroke-width', 2)
      .style('opacity', 0);

    const bisect = d3.bisector<(typeof parsedPoints)[number], Date>(
      (d) => d.dateObj
    ).left;

    g.append('rect')
      .attr('width', innerWidth)
      .attr('height', innerHeight)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mousemove', (event) => {
        const [mx] = d3.pointer(event);
        const hoveredDate = xScale.invert(mx);
        const idx = bisect(parsedPoints, hoveredDate, 1);
        const d0 = parsedPoints[idx - 1];
        const d1 = parsedPoints[idx];
        const chosen =
          !d1 ||
          hoveredDate.getTime() - d0.dateObj.getTime() <
            d1.dateObj.getTime() - hoveredDate.getTime()
            ? d0
            : d1;
        if (!chosen) return;

        const cx = xScale(chosen.dateObj);
        const cy = yScale(chosen.raw.onTimePct);

        crosshair.attr('x1', cx).attr('x2', cx).style('opacity', 1);
        focusRing
          .attr('cx', cx)
          .attr('cy', cy)
          .attr('fill', getPunctualityColor(chosen.raw.onTimePct, isDark))
          .style('opacity', chosen.raw.totalTrips > 0 ? 1 : 0.3);

        setHoveredDay({
          point: chosen.raw,
          x: margin.left + cx,
          y: margin.top + cy,
        });
      })
      .on('mouseleave', () => {
        crosshair.style('opacity', 0);
        focusRing.style('opacity', 0);
        setHoveredDay(null);
      });
  }, [data, selectedDriverId, trendWidth, isDark]);

  const driversList: DriverDetailedSummary[] = useMemo(() => {
    const raw = data?.drivers ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((drv) =>
      [drv.driverId, drv.busNo, drv.driverName]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [data, searchQuery]);

  const selectedDriver: DriverDetailedSummary | null = useMemo(() => {
    if (!selectedDriverId || !data?.drivers) return null;
    return (
      data.drivers.find(
        (d) => d.driverId.toUpperCase() === selectedDriverId.toUpperCase()
      ) ?? null
    );
  }, [data, selectedDriverId]);

  const recentActivityDays = useMemo(() => {
    if (!data?.dailySeries) return [];
    return [...data.dailySeries]
      .reverse()
      .filter(
        (d) =>
          (d.logins ?? 0) > 0 ||
          (d.kmDriven ?? 0) > 0 ||
          d.totalTrips > 0
      )
      .slice(0, 14);
  }, [data]);

  return (
    <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          {selectedDriverId ? (
            <button
              type="button"
              onClick={() => {
                setSelectedDriverId(null);
                setHoveredDay(null);
              }}
              className="min-h-[44px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-sm font-medium cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.backToAllDrivers}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onBack}
              className="min-w-[44px] min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-sm font-medium cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.back}</span>
            </button>
          )}
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <span>
                {selectedDriver
                  ? `${selectedDriver.driverName} · Bus ${selectedDriver.busNo}`
                  : t.performanceOverview}
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {selectedDriver
                ? `${t.driverId}: ${selectedDriver.driverId} · 30-Day Operational Telemetry`
                : t.allDriversDirectoryDesc}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!selectedDriverId && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchDriverPlaceholder}
                className="min-h-[42px] pl-9 pr-3.5 py-2 w-64 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchPerformance()}
            disabled={loading}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'kn' ? 'ರಿಫ್ರೆಶ್' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-sm text-slate-500 dark:text-slate-400">
          {lang === 'kn'
            ? 'ಚಾಲಕರ ಕಾರ್ಯಕ್ಷಮತೆ ವಿವರಗಳು ಲೋಡ್ ಆಗುತ್ತಿವೆ...'
            : 'Loading driver directory and performance analytics...'}
        </div>
      ) : !selectedDriverId ? (
        /* ==================== INITIAL DIRECTORY VIEW: ALL DRIVERS ==================== */
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <span>{t.registeredDrivers}</span>
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {driversList.length} drivers
            </span>
          </div>

          {driversList.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              {searchQuery.trim()
                ? `No drivers matching "${searchQuery}".`
                : 'No registered drivers found.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-3.5 px-5 whitespace-nowrap">
                      {t.driverId}
                    </th>
                    <th className="py-3.5 px-5 whitespace-nowrap">
                      {t.busNo}
                    </th>
                    <th className="py-3.5 px-5 whitespace-nowrap">
                      {t.driverName}
                    </th>
                    <th className="py-3.5 px-5 text-right whitespace-nowrap">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {driversList.map((drv) => (
                    <tr
                      key={drv.driverId}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3.5 px-5 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {drv.driverId}
                      </td>
                      <td className="py-3.5 px-5 font-mono font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                        {drv.busNo || '—'}
                      </td>
                      <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {drv.driverName}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedDriverId(drv.driverId)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <span>{t.viewDriverMetrics}</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        /* ==================== PER-DRIVER DETAIL VIEW ==================== */
        <div className="space-y-6">
          {/* 8 Exact Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.dailyLoginsLabel}
                </p>
                <LogIn className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {selectedDriver?.dailyLoginsToday ?? 0}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                Today · {selectedDriver?.totalLogins30d ?? 0} in 30d
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.kmDrivenLabel}
                </p>
                <Navigation className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {(selectedDriver?.kmDriven ?? 0).toFixed(2)}{' '}
                <span className="text-sm font-normal text-slate-500">km</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {selectedDriver?.totalTrips ?? 0} trips logged
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.waitingTimeLabel}
                </p>
                <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {selectedDriver?.waitingMinutes ?? 0}{' '}
                <span className="text-sm font-normal text-slate-500">min</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                Avg delay {(selectedDriver?.avgDelayMin ?? 0).toFixed(1)} min
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.punctualityLabel}
                </p>
                <Activity className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
              </div>
              <p
                className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums ${
                  (selectedDriver?.totalTrips ?? 0) === 0
                    ? 'text-slate-900 dark:text-white'
                    : (selectedDriver?.punctualityPct ?? 0) >= 90
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : (selectedDriver?.punctualityPct ?? 0) >= 75
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {(selectedDriver?.punctualityPct ?? 0).toFixed(1)}%
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {selectedDriver?.onTimeTrips ?? 0} /{' '}
                {selectedDriver?.totalTrips ?? 0} on-time
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.over5MinStopsLabel}
                </p>
                <Timer className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {selectedDriver?.over5MinStopsCount ?? 0}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Stops &gt; 5 minutes
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.delayedCountLabel}
                </p>
                <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {selectedDriver?.delayedCount ?? 0}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Times delayed
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.puncturedCountLabel}
                </p>
                <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {selectedDriver?.puncturedCount ?? 0}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Times punctured
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.accidentsCountLabel}
                </p>
                <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {selectedDriver?.accidentsCount ?? 0}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Accidents reported
              </p>
            </div>
          </div>

          {/* 30-Day Punctuality Chart & Daily Activity Ledger */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {lang === 'kn'
                      ? 'ದೈನಂದಿನ ಸಮಯಪಾಲನೆ ಪ್ರವೃತ್ತಿ (30 ದಿನಗಳು)'
                      : '30-Day Punctuality Trend'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedDriver?.driverName} ({selectedDriver?.driverId})
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                    ≥ 90%
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-600 dark:bg-amber-400" />
                    75–89%
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-600 dark:bg-red-400" />
                    &lt; 75%
                  </span>
                </div>
              </div>

              <div ref={trendContainerRef} className="relative w-full">
                <svg
                  ref={trendSvgRef}
                  className="w-full h-[260px] overflow-visible select-none"
                  role="img"
                  aria-label="D3 30-day driver punctuality trend chart"
                />

                {hoveredDay && (
                  <div
                    className="pointer-events-none absolute z-20 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-950/95 shadow-md text-xs whitespace-nowrap"
                    style={{
                      left: Math.min(
                        Math.max(8, hoveredDay.x - 70),
                        Math.max(8, trendWidth - 175)
                      ),
                      top: Math.max(4, hoveredDay.y - 76),
                    }}
                  >
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mb-0.5">
                      {hoveredDay.point.date}
                    </div>
                    <div className="space-y-0.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      <div>Logins: {hoveredDay.point.logins ?? 0}</div>
                      <div>
                        KM: {(hoveredDay.point.kmDriven ?? 0).toFixed(2)} km
                      </div>
                      {hoveredDay.point.totalTrips > 0 ? (
                        <div>
                          On-Time: {hoveredDay.point.onTimePct.toFixed(1)}% (
                          {hoveredDay.point.onTimeTrips}/
                          {hoveredDay.point.totalTrips})
                        </div>
                      ) : (
                        <div className="text-slate-400">No trips recorded</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Recent Daily Logins &amp; Distance
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {recentActivityDays.length} active days
                </span>
              </div>

              {recentActivityDays.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
                  No logins or driven trips recorded in the last 30 days.
                </div>
              ) : (
                <div className="overflow-y-auto max-h-[280px]">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                        <th className="py-2.5 px-4">Date</th>
                        <th className="py-2.5 px-4 text-right">Logins</th>
                        <th className="py-2.5 px-4 text-right">KM</th>
                        <th className="py-2.5 px-4 text-right">Trips</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs font-mono tabular-nums">
                      {recentActivityDays.map((day) => (
                        <tr
                          key={day.date}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-2.5 px-4 text-slate-900 dark:text-white">
                            {day.date}
                          </td>
                          <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                            {day.logins ?? 0}
                          </td>
                          <td className="py-2.5 px-4 text-right text-emerald-700 dark:text-emerald-400">
                            {(day.kmDriven ?? 0).toFixed(2)}
                          </td>
                          <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                            {day.totalTrips}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
