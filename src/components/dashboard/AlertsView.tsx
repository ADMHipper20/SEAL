'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  CheckCheck,
  RotateCcw,
  Info,
} from 'lucide-react';
import type { ThresholdAlert } from '@/app/lib/data';
import { formatDateTimeGmt7 } from '@/app/lib/format';
import { SENSORS, SENSOR_INFO, TARGET_SPECIES } from '@/app/lib/water';

export type AlertsPageFilter = 'all' | 'unreviewed' | 'reviewed' | 'critical' | 'warning';

interface AlertsViewProps {
  alerts: ThresholdAlert[];
  reviewedIds: ReadonlySet<string>;
  onToggleReviewed: (id: string) => void;
  onMarkAllReviewed: () => void;
  onClearReviewed: () => void;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  alerts,
  reviewedIds,
  onToggleReviewed,
  onMarkAllReviewed,
  onClearReviewed,
}) => {
  const [filter, setFilter] = useState<AlertsPageFilter>('all');
  const [liveStatusMessage, setLiveStatusMessage] = useState<string>('');

  const criticalUnreviewed = useMemo(
    () => alerts.filter((a) => a.severity === 'critical' && !reviewedIds.has(a.id)).length,
    [alerts, reviewedIds],
  );
  const warningUnreviewed = useMemo(
    () => alerts.filter((a) => a.severity === 'warning' && !reviewedIds.has(a.id)).length,
    [alerts, reviewedIds],
  );
  const reviewedActiveCount = useMemo(
    () => alerts.filter((a) => reviewedIds.has(a.id)).length,
    [alerts, reviewedIds],
  );
  const unreviewedCount = alerts.length - reviewedActiveCount;

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      const isReviewed = reviewedIds.has(a.id);
      if (filter === 'unreviewed') return !isReviewed;
      if (filter === 'reviewed') return isReviewed;
      if (filter === 'critical') return a.severity === 'critical';
      if (filter === 'warning') return a.severity === 'warning';
      return true;
    });
  }, [alerts, reviewedIds, filter]);

  const handleToggle = (alert: ThresholdAlert) => {
    const willBeReviewed = !reviewedIds.has(alert.id);
    onToggleReviewed(alert.id);
    setLiveStatusMessage(
      willBeReviewed
        ? `Marked "${alert.title}" (${formatDateTimeGmt7(alert.t)}) as reviewed.`
        : `Reopened "${alert.title}" (${formatDateTimeGmt7(alert.t)}) as unreviewed.`,
    );
  };

  const handleMarkAll = () => {
    onMarkAllReviewed();
    setLiveStatusMessage(`Marked all ${alerts.length} alerts as reviewed.`);
  };

  const handleClearAll = () => {
    onClearReviewed();
    setLiveStatusMessage('Restored all alerts to unreviewed.');
  };

  return (
    <div className="seal-page-container alerts-view">
      {/* Screen-reader live region for review state updates */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveStatusMessage}
      </div>

      {/* Title & Bulk Review Actions */}
      <div className="seal-page-header">
        <div className="seal-page-header__text">
          <h1 className="seal-page-title">
            Informational Threshold Alerts ({TARGET_SPECIES.commonName} ·{' '}
            <em>{TARGET_SPECIES.scientificName}</em>)
          </h1>
          <p className="seal-page-subtitle">
            Non-Optimal 30-minute bins across the 3 automated sensors (Temperature, pH, Turbidity · Rule R14 · GMT+7)
          </p>
        </div>

        {alerts.length > 0 && (
          <div className="alerts-view__bulk-actions">
            <button
              type="button"
              className="seal-action-btn seal-action-btn--primary"
              onClick={handleMarkAll}
              disabled={unreviewedCount === 0}
              title="Mark all active alerts in this 7-day window as reviewed"
            >
              <CheckCheck size={15} aria-hidden="true" />
              <span>Mark All Reviewed ({unreviewedCount})</span>
            </button>
            <button
              type="button"
              className="seal-action-btn"
              onClick={handleClearAll}
              disabled={reviewedActiveCount === 0}
              title="Reset all reviewed alerts back to unreviewed"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Reset Reviewed</span>
            </button>
          </div>
        )}
      </div>

      {/* Summary KPI Cards */}
      <div className="alerts-view__kpi-grid">
        <div className="glass-panel alerts-kpi-card">
          <div className="alerts-kpi-card__top">
            <span className="alerts-kpi-card__label">Outside Tolerance (Critical)</span>
            <AlertOctagon size={17} style={{ color: 'var(--status-critical)' }} aria-hidden="true" />
          </div>
          <div className="alerts-kpi-card__value">{criticalUnreviewed}</div>
          <div className="alerts-kpi-card__hint">
            Unreviewed 30-min bins with at least one sensor at μ = 0
          </div>
        </div>

        <div className="glass-panel alerts-kpi-card">
          <div className="alerts-kpi-card__top">
            <span className="alerts-kpi-card__label">Sub-Optimal Ramp (Warning)</span>
            <AlertTriangle size={17} style={{ color: 'var(--status-warning)' }} aria-hidden="true" />
          </div>
          <div className="alerts-kpi-card__value">{warningUnreviewed}</div>
          <div className="alerts-kpi-card__hint">
            Unreviewed 30-min bins on trapezoidal ramp (0 &lt; μ &lt; 1)
          </div>
        </div>

        <div className="glass-panel alerts-kpi-card">
          <div className="alerts-kpi-card__top">
            <span className="alerts-kpi-card__label">Reviewed (Saved)</span>
            <CheckCircle2 size={17} style={{ color: 'var(--status-normal)' }} aria-hidden="true" />
          </div>
          <div className="alerts-kpi-card__value">
            {reviewedActiveCount}
            <span className="alerts-kpi-card__denom"> / {alerts.length}</span>
          </div>
          <div className="alerts-kpi-card__hint">
            Persisted across tabs &amp; reloads · Alert window N = <code>NEEDS_INFO</code>
          </div>
        </div>
      </div>

      {/* Alert List with Filter Toolbar */}
      <section className="glass-panel alerts-view__list-panel" aria-label="Recent Non-Optimal Episodes">
        <div className="alerts-view__list-header">
          <div>
            <h2 className="alerts-view__section-title">Recent Non-Optimal Episodes (7-Day Window)</h2>
            <p className="alerts-view__section-sub">
              Showing {filteredAlerts.length} of {alerts.length} episodes · {unreviewedCount} unreviewed
            </p>
          </div>

          <div className="param-tabs-row" role="tablist" aria-label="Filter alerts by status">
            {(
              [
                { id: 'all', label: `All (${alerts.length})` },
                { id: 'unreviewed', label: `Unreviewed (${unreviewedCount})` },
                { id: 'reviewed', label: `Reviewed (${reviewedActiveCount})` },
                { id: 'critical', label: 'Critical' },
                { id: 'warning', label: 'Warning' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                className={`param-tab-btn ${filter === tab.id ? 'active' : ''}`}
                onClick={() => setFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="alerts-view__empty">
            <CheckCircle2 size={18} style={{ color: 'var(--status-normal)', flexShrink: 0 }} aria-hidden="true" />
            <span>
              {alerts.length === 0
                ? 'No Warning or Critical bins recorded in the active 7-day window.'
                : filter === 'unreviewed'
                  ? 'All active alerts in this 7-day window have been marked reviewed.'
                  : 'No episodes match the selected filter.'}
            </span>
          </div>
        ) : (
          <div className="alerts-view__items">
            {filteredAlerts.map((a) => {
              const isReviewed = reviewedIds.has(a.id);
              const isCrit = a.severity === 'critical';
              return (
                <article
                  key={a.id}
                  className={`alerts-view__item ${isReviewed ? 'alerts-view__item--reviewed' : ''}`}
                >
                  <div className="alerts-view__item-main">
                    <span
                      className={`condition-status-dot dot-${isCrit ? 'critical' : 'warning'}`}
                      style={{ width: '9px', height: '9px', flexShrink: 0, marginTop: '6px' }}
                      aria-hidden="true"
                    />
                    <div className="alerts-view__item-body">
                      <div className="alerts-view__item-meta">
                        <strong className="alerts-view__item-title">{a.title}</strong>
                        <span className={`condition-status-pill status-${isCrit ? 'critical' : 'warning'}`}>
                          {isCrit ? 'Critical' : 'Warning'} · μ={a.suitabilityPct}%
                        </span>
                        {isReviewed && (
                          <span className="condition-status-pill status-normal">Reviewed</span>
                        )}
                        <span className="alerts-view__item-time">{formatDateTimeGmt7(a.t)}</span>
                      </div>
                      <p className="alerts-view__item-msg">{a.message}</p>
                    </div>
                  </div>

                  <div className="alerts-view__item-actions">
                    <button
                      type="button"
                      className={`alert-review-btn ${isReviewed ? 'alert-review-btn--done' : ''}`}
                      onClick={() => handleToggle(a)}
                      aria-pressed={isReviewed}
                      aria-label={
                        isReviewed
                          ? `Undo reviewed status for ${a.title}`
                          : `Mark ${a.title} as reviewed`
                      }
                    >
                      {isReviewed ? (
                        <>
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>Reviewed</span>
                        </>
                      ) : (
                        <span>Mark Reviewed</span>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Published Tolerance Reference */}
      <section className="glass-panel alerts-view__ref-panel" aria-label="Published Suitability Bounds Summary">
        <div className="alerts-view__ref-header">
          <Info size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} aria-hidden="true" />
          <h3 className="alerts-view__section-title">
            Published Suitability Bounds Summary (3 Automated Sensors · Rule R14)
          </h3>
        </div>
        <p className="alerts-view__ref-desc">
          Fuzzy status values indicate whether 30-minute sensor medians sit inside or outside published literature
          bounds for <em>{TARGET_SPECIES.scientificName}</em>. Covers Temperature, pH, and Turbidity only (Salinity is
          checked manually; DO is maintained by the 24/7 campus blower).
        </p>
        <div className="alerts-view__bounds-grid">
          {SENSORS.map((k) => {
            const info = SENSOR_INFO[k];
            return (
              <div key={k} className="alerts-view__bound-card">
                <strong className="alerts-view__bound-title">{info.label}</strong>
                <div className="alerts-view__bound-line">
                  Optimum (μ=1): <strong>{info.optimalRangeText}</strong>
                </div>
                <div className="alerts-view__bound-line">Tolerance: {info.toleranceRangeText}</div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
