'use client';

import React, { useState, useEffect, useTransition, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  TrendingUp,
  Droplets,
  AlertTriangle,
  History,
  Cpu,
} from 'lucide-react';
import type { Snapshot } from '@/app/lib/data';
import type { AboutSubTab, PondVisualMode, PrimaryTab } from '@/app/lib/water';
import { Navbar, type ThemeMode } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { IntroSplash } from '@/components/layout/IntroSplash';
import { OverviewView } from '@/components/dashboard/OverviewView';
import { ForecastView } from '@/components/dashboard/ForecastView';
import { WaterQualityView } from '@/components/dashboard/WaterQualityView';
import { AlertsView } from '@/components/dashboard/AlertsView';
import { HistoricalDataView } from '@/components/dashboard/HistoricalDataView';
import { DeviceStatusView } from '@/components/dashboard/DeviceStatusView';

const THEME_STORAGE_KEY = 'seal_theme_mode';
const VISUAL_MODE_STORAGE_KEY = 'seal_pond_visual_mode';
const REVIEWED_ALERTS_STORAGE_KEY = 'seal_reviewed_alerts_v1';
const LIVE_POLL_INTERVAL_SECONDS = 5;

interface DashboardProps {
  snapshot: Snapshot;
}

const ABOUT_SUB_TABS: Array<{
  id: AboutSubTab;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'forecast', label: 'Forecast', icon: <TrendingUp size={15} aria-hidden="true" /> },
  { id: 'water_quality', label: 'Water Quality', icon: <Droplets size={15} aria-hidden="true" /> },
  { id: 'alerts', label: 'Alerts', icon: <AlertTriangle size={15} aria-hidden="true" /> },
  { id: 'history', label: 'History', icon: <History size={15} aria-hidden="true" /> },
  { id: 'device', label: 'Device', icon: <Cpu size={15} aria-hidden="true" /> },
];

export const Dashboard: React.FC<DashboardProps> = ({ snapshot }) => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('overview');
  const [aboutSubTab, setAboutSubTab] = useState<AboutSubTab>('forecast');
  const [visualMode, setVisualMode] = useState<PondVisualMode>('image');
  const [livePolling, setLivePolling] = useState<boolean>(true);
  const [secondsLeft, setSecondsLeft] = useState<number>(LIVE_POLL_INTERVAL_SECONDS);
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [reviewedAlertIds, setReviewedAlertIds] = useState<Set<string>>(() => new Set());

  // Hydrate persisted theme, visual mode, and reviewed alert IDs from localStorage
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null;
      if (savedTheme === 'system' || savedTheme === 'light' || savedTheme === 'dark') {
        setThemeMode(savedTheme);
      }

      const savedVisual = window.localStorage.getItem(VISUAL_MODE_STORAGE_KEY);
      if (savedVisual === 'image' || savedVisual === 'video' || savedVisual === 'off') {
        setVisualMode(savedVisual);
      }

      const savedReviewed = window.localStorage.getItem(REVIEWED_ALERTS_STORAGE_KEY);
      if (savedReviewed) {
        const parsed: unknown = JSON.parse(savedReviewed);
        if (Array.isArray(parsed)) {
          const validIds = parsed.filter((item): item is string => typeof item === 'string');
          setReviewedAlertIds(new Set(validIds));
        }
      }
    } catch {
      // Ignore storage access or malformed JSON errors
    }
  }, []);

  // Persist reviewed alerts safely
  const persistReviewedAlerts = useCallback((next: Set<string>) => {
    try {
      // Cap stored IDs to prevent unbounded localStorage growth over months of uptime
      const arr = Array.from(next).slice(-300);
      window.localStorage.setItem(REVIEWED_ALERTS_STORAGE_KEY, JSON.stringify(arr));
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleToggleAlertReviewed = useCallback(
    (id: string) => {
      setReviewedAlertIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        persistReviewedAlerts(next);
        return next;
      });
    },
    [persistReviewedAlerts],
  );

  const handleMarkAllAlertsReviewed = useCallback(() => {
    setReviewedAlertIds((prev) => {
      const next = new Set(prev);
      for (const a of snapshot.alerts) {
        next.add(a.id);
      }
      persistReviewedAlerts(next);
      return next;
    });
  }, [snapshot.alerts, persistReviewedAlerts]);

  const handleClearReviewedAlerts = useCallback(() => {
    setReviewedAlertIds((prev) => {
      const next = new Set(prev);
      for (const a of snapshot.alerts) {
        next.delete(a.id);
      }
      persistReviewedAlerts(next);
      return next;
    });
  }, [snapshot.alerts, persistReviewedAlerts]);

  const unreviewedAlertCount = useMemo(
    () => snapshot.alerts.filter((a) => !reviewedAlertIds.has(a.id)).length,
    [snapshot.alerts, reviewedAlertIds],
  );

  // Sync theme to document root
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      let resolved: 'light' | 'dark';
      if (themeMode === 'system') {
        resolved =
          typeof window !== 'undefined' &&
          window.matchMedia &&
          window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
      } else {
        resolved = themeMode;
      }
      root.setAttribute('data-theme', resolved);
      root.style.colorScheme = resolved;
    };

    applyTheme();

    if (themeMode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => applyTheme();
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    }
  }, [themeMode]);

  const handleThemeChange = (next: ThemeMode) => {
    setThemeMode(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  };

  // 5-second live polling timer
  useEffect(() => {
    if (!livePolling) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setSecondsLeft((prev) => {
        const next = prev - 1;
        if (next <= 0) {
          setTimeout(() => {
            startTransition(() => {
              router.refresh();
            });
          }, 0);
          return LIVE_POLL_INTERVAL_SECONDS;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [livePolling, router]);

  const handleVisualModeChange = (next: PondVisualMode) => {
    setVisualMode(next);
    try {
      window.localStorage.setItem(VISUAL_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  };

  const handleManualRefresh = () => {
    setSecondsLeft(LIVE_POLL_INTERVAL_SECONDS);
    startTransition(() => {
      router.refresh();
    });
  };

  const handleToggleLivePolling = () => {
    setLivePolling((prev) => {
      const next = !prev;
      if (next) setSecondsLeft(LIVE_POLL_INTERVAL_SECONDS);
      return next;
    });
  };

  const openAboutSection = (sub: AboutSubTab) => {
    setPrimaryTab('about');
    setAboutSubTab(sub);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrimaryTabChange = (tab: PrimaryTab) => {
    setPrimaryTab(tab);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="app-container seal-shell">
      <IntroSplash />
      <div className="app-main seal-shell__main">
        <Navbar
          primaryTab={primaryTab}
          aboutSubTab={aboutSubTab}
          onPrimaryTabChange={handlePrimaryTabChange}
          onOpenAboutSubTab={openAboutSection}
          unreadAlertCount={unreviewedAlertCount}
          mode={snapshot.mode}
          lastReadingAt={snapshot.lastReadingAt}
          livePolling={livePolling}
          secondsUntilNextPoll={secondsLeft}
          onToggleLivePolling={handleToggleLivePolling}
          onNavigateToAlerts={() => openAboutSection('alerts')}
          themeMode={themeMode}
          onThemeChange={handleThemeChange}
        />

        {/* Decision D8: Horizontal segmented sub-menu bar when About is active */}
        {primaryTab === 'about' && (
          <div className="about-subnav-bar">
            <div className="about-subnav-inner">
              <div
                className="pond-toggle-glass-pill about-subnav-pill"
                role="tablist"
                aria-label="About Sections"
              >
                {ABOUT_SUB_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={aboutSubTab === tab.id}
                    className={`pond-toggle-sub-btn about-subnav-btn ${aboutSubTab === tab.id ? 'active' : ''}`}
                    onClick={() => setAboutSubTab(tab.id)}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                    {tab.id === 'alerts' && unreviewedAlertCount > 0 && (
                      <span
                        className="top-pill-badge"
                        title={`${unreviewedAlertCount} unreviewed alerts`}
                      >
                        {unreviewedAlertCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <main
          className={`dashboard-content ${
            primaryTab === 'overview' ? 'dashboard-content--overview' : 'dashboard-content--subpage'
          }`}
        >
          {primaryTab === 'overview' && (
            <OverviewView
              snapshot={snapshot}
              visualMode={visualMode}
              onVisualModeChange={handleVisualModeChange}
              onRefresh={handleManualRefresh}
              isRefreshing={isPending}
              livePolling={livePolling}
              onToggleLivePolling={handleToggleLivePolling}
              secondsUntilNextPoll={secondsLeft}
              onNavigateToForecast={() => openAboutSection('forecast')}
              onNavigateToWaterQuality={() => openAboutSection('water_quality')}
              onNavigateToAlerts={() => openAboutSection('alerts')}
              reviewedAlertIds={reviewedAlertIds}
              onToggleAlertReviewed={handleToggleAlertReviewed}
            />
          )}

          {primaryTab === 'about' && aboutSubTab === 'forecast' && (
            <ForecastView
              history24h={snapshot.history24h}
              liveStream5s={snapshot.liveStream5s}
              history7d={snapshot.history7d}
              forecast={snapshot.forecast}
              mode={snapshot.mode}
            />
          )}

          {primaryTab === 'about' && aboutSubTab === 'water_quality' && (
            <WaterQualityView
              current={snapshot.current}
              liveStream5s={snapshot.liveStream5s}
              history24h={snapshot.history24h}
              history7d={snapshot.history7d}
              forecastSteps={snapshot.forecast?.steps.slice(0, 6)}
            />
          )}

          {primaryTab === 'about' && aboutSubTab === 'alerts' && (
            <AlertsView
              alerts={snapshot.alerts}
              reviewedIds={reviewedAlertIds}
              onToggleReviewed={handleToggleAlertReviewed}
              onMarkAllReviewed={handleMarkAllAlertsReviewed}
              onClearReviewed={handleClearReviewedAlerts}
            />
          )}

          {primaryTab === 'about' && aboutSubTab === 'history' && (
            <HistoricalDataView history7d={snapshot.history7d} mode={snapshot.mode} />
          )}

          {primaryTab === 'about' && aboutSubTab === 'device' && (
            <DeviceStatusView
              mode={snapshot.mode}
              offline={snapshot.offline}
              lastReadingAt={snapshot.lastReadingAt}
              quality={snapshot.quality}
            />
          )}
        </main>

        <Footer
          mode={snapshot.mode}
          lastReadingAt={snapshot.lastReadingAt}
          unreviewedAlertCount={unreviewedAlertCount}
          onPrimaryTabChange={handlePrimaryTabChange}
          onOpenAboutSubTab={openAboutSection}
        />
      </div>
    </div>
  );
};
