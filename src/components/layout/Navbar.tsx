'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Bell,
  Play,
  Pause,
  Sun,
  Moon,
  Monitor,
  Menu,
  X,
  LayoutDashboard,
  TrendingUp,
  Droplets,
  AlertTriangle,
  History,
  Cpu,
} from 'lucide-react';
import { formatTimeSeconds } from '@/app/lib/format';
import type { AboutSubTab, PrimaryTab } from '@/app/lib/water';

export type ThemeMode = 'system' | 'light' | 'dark';

interface NavbarProps {
  primaryTab: PrimaryTab;
  aboutSubTab: AboutSubTab;
  onPrimaryTabChange: (tab: PrimaryTab) => void;
  onOpenAboutSubTab: (sub: AboutSubTab) => void;
  unreadAlertCount: number;
  mode: 'live' | 'placeholder';
  lastReadingAt: number | null;
  livePolling: boolean;
  secondsUntilNextPoll: number;
  onToggleLivePolling: () => void;
  onNavigateToAlerts: () => void;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  primaryTab,
  aboutSubTab,
  onPrimaryTabChange,
  onOpenAboutSubTab,
  unreadAlertCount,
  mode,
  lastReadingAt,
  livePolling,
  secondsUntilNextPoll,
  onToggleLivePolling,
  onNavigateToAlerts,
  themeMode,
  onThemeChange,
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setIsMobileMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
        toggleBtnRef.current?.focus();
      }
    };

    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setIsMobileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [isMobileMenuOpen]);

  return (
    <header className="top-bar-bento seal-navbar" ref={navRef}>
      <div className="seal-navbar__inner">
        {/* Left: Brand Mark + Mode Badge (Rule R1) + 5s Live Stream Pill */}
        <div className="top-bar-brand seal-navbar__left">
          <button
            type="button"
            className="top-brand-icon-minimal"
            onClick={() => {
              onPrimaryTabChange('overview');
              setIsMobileMenuOpen(false);
            }}
            title="PLAS — Precision Lobster Aquaculture System (Panulirus ornatus)"
            aria-label="PLAS — Go to Overview"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="7.2" r="4.0" />
              <circle cx="7.2" cy="15.5" r="4.0" />
              <circle cx="16.8" cy="15.5" r="4.0" />
            </svg>
            <span className="top-brand-wordmark">PLAS</span>
          </button>

          {/* Rule R1: Explicit Placeholder vs Live Data badge + GMT+7 timezone */}
          <span
            className={`top-mode-pill ${
              mode === 'live' ? 'top-mode-pill--live' : 'top-mode-pill--placeholder'
            }`}
            title={
              mode === 'live'
                ? 'Live 3-sensor telemetry from data/readings.csv (GMT+7 / WIB)'
                : 'Synthetic 3-sensor placeholder data from data/sensor_log_placeholder.csv (Rule R1 · GMT+7 / WIB)'
            }
          >
            <span className="top-mode-pill__dot" aria-hidden="true" />
            <span className="top-mode-pill__text top-mode-pill__text--full">
              {mode === 'live' ? 'LIVE · 3 SENSORS · GMT+7' : 'PLACEHOLDER · 3 SENSORS · GMT+7'}
            </span>
            <span className="top-mode-pill__text top-mode-pill__text--compact" aria-hidden="true">
              {mode === 'live' ? 'LIVE · 3S' : 'PLACEHOLDER'}
            </span>
          </span>

          {/* 5-Second Live Telemetry Monitor Pill (Desktop >= 1024px; available inside drawer on mobile/tablet) */}
          <button
            type="button"
            className={`top-live-poll-pill seal-navbar__poll-desktop ${livePolling ? 'active' : 'paused'}`}
            onClick={onToggleLivePolling}
            aria-pressed={livePolling}
            title={
              livePolling
                ? '5-second live telemetry monitoring active. Click to pause.'
                : '5-second live telemetry monitoring paused. Click to resume.'
            }
          >
            {livePolling ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
            <span className="seal-navbar__poll-full">
              {livePolling
                ? `5s Stream · ${lastReadingAt ? formatTimeSeconds(lastReadingAt) : ''} (${secondsUntilNextPoll}s)`
                : '5s Stream Paused'}
            </span>
            <span className="seal-navbar__poll-compact" aria-hidden="true">
              {livePolling ? `5s (${secondsUntilNextPoll}s)` : 'Paused'}
            </span>
          </button>
        </div>

        {/* Right: Primary Navigation + Theme Toggle + Alerts Bell + Drawer Toggle */}
        <div className="top-bar-right-group seal-navbar__right">
          <nav className="top-nav-pills seal-navbar__desktop-nav" aria-label="Primary Navigation">
            <button
              type="button"
              className={`top-pill-btn ${primaryTab === 'overview' ? 'active' : ''}`}
              aria-current={primaryTab === 'overview' ? 'page' : undefined}
              onClick={() => onPrimaryTabChange('overview')}
            >
              <span>Overview</span>
            </button>

            <button
              type="button"
              className={`top-pill-btn ${primaryTab === 'about' ? 'active' : ''}`}
              aria-current={primaryTab === 'about' ? 'page' : undefined}
              onClick={() => onPrimaryTabChange('about')}
            >
              <span>About</span>
              {unreadAlertCount > 0 && (
                <span className="top-pill-badge" title={`${unreadAlertCount} unreviewed threshold alerts`}>
                  {unreadAlertCount}
                </span>
              )}
            </button>
          </nav>

          {/* Theme Mode Segmented Setting: Auto / Light / Dark */}
          <div
            className="top-theme-segmented seal-navbar__theme-desktop"
            role="radiogroup"
            aria-label="Theme Mode Selection"
          >
            <button
              type="button"
              role="radio"
              aria-checked={themeMode === 'system'}
              className={`theme-seg-btn ${themeMode === 'system' ? 'active' : ''}`}
              onClick={() => onThemeChange('system')}
              title="System Theme (Follow device setting)"
            >
              <Monitor size={13} aria-hidden="true" />
              <span className="theme-seg-btn__label">Auto</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={themeMode === 'light'}
              className={`theme-seg-btn ${themeMode === 'light' ? 'active' : ''}`}
              onClick={() => onThemeChange('light')}
              title="Light Theme"
            >
              <Sun size={13} aria-hidden="true" />
              <span className="theme-seg-btn__label">Light</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={themeMode === 'dark'}
              className={`theme-seg-btn ${themeMode === 'dark' ? 'active' : ''}`}
              onClick={() => onThemeChange('dark')}
              title="Dark Theme"
            >
              <Moon size={13} aria-hidden="true" />
              <span className="theme-seg-btn__label">Dark</span>
            </button>
          </div>

          <button
            type="button"
            className="bento-bell-btn"
            onClick={() => {
              onNavigateToAlerts();
              setIsMobileMenuOpen(false);
            }}
            title={
              unreadAlertCount > 0
                ? `${unreadAlertCount} unreviewed threshold alerts — Open Alerts`
                : 'No unreviewed alerts — Open Alerts'
            }
            aria-label={
              unreadAlertCount > 0
                ? `Open Threshold Alerts (${unreadAlertCount} unreviewed)`
                : 'Open Threshold Alerts'
            }
          >
            <Bell size={16} aria-hidden="true" />
            {unreadAlertCount > 0 && (
              <span className="bell-badge-count" aria-hidden="true">
                {unreadAlertCount}
              </span>
            )}
          </button>

          {/* Mobile & Tablet Drawer Toggle (< 1024px) */}
          <button
            ref={toggleBtnRef}
            type="button"
            className="seal-mobile-toggle"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={isMobileMenuOpen}
            aria-controls="seal-mobile-drawer"
          >
            {isMobileMenuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Backdrop + Scrollable Navigation Drawer */}
      {isMobileMenuOpen && (
        <>
          <div
            className="seal-mobile-backdrop"
            aria-hidden="true"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <div id="seal-mobile-drawer" className="seal-mobile-drawer">
            <nav className="seal-mobile-drawer__links" aria-label="Mobile Navigation">
              <button
                type="button"
                className={`seal-mobile-drawer__link ${primaryTab === 'overview' ? 'active' : ''}`}
                aria-current={primaryTab === 'overview' ? 'page' : undefined}
                onClick={() => {
                  onPrimaryTabChange('overview');
                  setIsMobileMenuOpen(false);
                }}
              >
                <LayoutDashboard size={17} aria-hidden="true" />
                <span>Overview (Pond Hero &amp; Live Shelf)</span>
              </button>

              <div className="seal-mobile-drawer__divider-label">About &amp; Analytics Views</div>

              <button
                type="button"
                className={`seal-mobile-drawer__link ${
                  primaryTab === 'about' && aboutSubTab === 'forecast' ? 'active' : ''
                }`}
                aria-current={primaryTab === 'about' && aboutSubTab === 'forecast' ? 'page' : undefined}
                onClick={() => {
                  onOpenAboutSubTab('forecast');
                  setIsMobileMenuOpen(false);
                }}
              >
                <TrendingUp size={17} aria-hidden="true" />
                <span>Forecast (30m – 6h Ahead)</span>
              </button>

              <button
                type="button"
                className={`seal-mobile-drawer__link ${
                  primaryTab === 'about' && aboutSubTab === 'water_quality' ? 'active' : ''
                }`}
                aria-current={primaryTab === 'about' && aboutSubTab === 'water_quality' ? 'page' : undefined}
                onClick={() => {
                  onOpenAboutSubTab('water_quality');
                  setIsMobileMenuOpen(false);
                }}
              >
                <Droplets size={17} aria-hidden="true" />
                <span>Water Quality &amp; Fuzzy Rules</span>
              </button>

              <button
                type="button"
                className={`seal-mobile-drawer__link ${
                  primaryTab === 'about' && aboutSubTab === 'alerts' ? 'active' : ''
                }`}
                aria-current={primaryTab === 'about' && aboutSubTab === 'alerts' ? 'page' : undefined}
                onClick={() => {
                  onOpenAboutSubTab('alerts');
                  setIsMobileMenuOpen(false);
                }}
              >
                <AlertTriangle size={17} aria-hidden="true" />
                <span>Threshold Alerts</span>
                {unreadAlertCount > 0 && (
                  <span className="top-pill-badge" style={{ marginLeft: 'auto' }}>
                    {unreadAlertCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                className={`seal-mobile-drawer__link ${
                  primaryTab === 'about' && aboutSubTab === 'history' ? 'active' : ''
                }`}
                aria-current={primaryTab === 'about' && aboutSubTab === 'history' ? 'page' : undefined}
                onClick={() => {
                  onOpenAboutSubTab('history');
                  setIsMobileMenuOpen(false);
                }}
              >
                <History size={17} aria-hidden="true" />
                <span>History &amp; CSV Export</span>
              </button>

              <button
                type="button"
                className={`seal-mobile-drawer__link ${
                  primaryTab === 'about' && aboutSubTab === 'device' ? 'active' : ''
                }`}
                aria-current={primaryTab === 'about' && aboutSubTab === 'device' ? 'page' : undefined}
                onClick={() => {
                  onOpenAboutSubTab('device');
                  setIsMobileMenuOpen(false);
                }}
              >
                <Cpu size={17} aria-hidden="true" />
                <span>Device BOM &amp; ESP32/Blynk Bridge</span>
              </button>
            </nav>

            {/* Mobile Controls Row: Theme Switcher + 5s Live Stream Toggle */}
            <div className="seal-mobile-drawer__footer">
              <div className="top-theme-segmented" role="radiogroup" aria-label="Theme Mode Selection">
                <button
                  type="button"
                  role="radio"
                  aria-checked={themeMode === 'system'}
                  className={`theme-seg-btn ${themeMode === 'system' ? 'active' : ''}`}
                  onClick={() => onThemeChange('system')}
                >
                  <Monitor size={13} aria-hidden="true" />
                  <span>Auto</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={themeMode === 'light'}
                  className={`theme-seg-btn ${themeMode === 'light' ? 'active' : ''}`}
                  onClick={() => onThemeChange('light')}
                >
                  <Sun size={13} aria-hidden="true" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={themeMode === 'dark'}
                  className={`theme-seg-btn ${themeMode === 'dark' ? 'active' : ''}`}
                  onClick={() => onThemeChange('dark')}
                >
                  <Moon size={13} aria-hidden="true" />
                  <span>Dark</span>
                </button>
              </div>

              <button
                type="button"
                className={`top-live-poll-pill ${livePolling ? 'active' : 'paused'}`}
                onClick={onToggleLivePolling}
                aria-pressed={livePolling}
              >
                {livePolling ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                <span>{livePolling ? `5s Stream (${secondsUntilNextPoll}s)` : 'Stream Paused'}</span>
              </button>
            </div>
          </div>
        </>
      )}
    </header>
  );
};
