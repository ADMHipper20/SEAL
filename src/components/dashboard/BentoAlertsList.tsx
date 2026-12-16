'use client';

import React, { useState, useMemo } from 'react';
import { AlertCircle, AlertTriangle, ArrowUpRight, CheckCircle2, Check } from 'lucide-react';
import type { ThresholdAlert } from '@/app/lib/data';
import { formatShortDateGmt7 } from '@/app/lib/format';

export type AlertCategoryFilter = 'all' | 'critical' | 'warning';

interface BentoAlertsListProps {
  alerts: ThresholdAlert[];
  reviewedIds: ReadonlySet<string>;
  onToggleReviewed: (id: string) => void;
  offline: boolean;
  mode: 'live' | 'placeholder';
  onNavigateToAlerts?: () => void;
}

export const BentoAlertsList: React.FC<BentoAlertsListProps> = ({
  alerts,
  reviewedIds,
  onToggleReviewed,
  offline,
  mode,
  onNavigateToAlerts,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<AlertCategoryFilter>('all');

  const unreviewedAlerts = useMemo(
    () => alerts.filter((a) => !reviewedIds.has(a.id)),
    [alerts, reviewedIds],
  );

  const filteredAlerts = useMemo(() => {
    return unreviewedAlerts.filter((a) => {
      if (categoryFilter === 'critical') return a.severity === 'critical';
      if (categoryFilter === 'warning') return a.severity === 'warning';
      return true;
    });
  }, [unreviewedAlerts, categoryFilter]);

  const reviewedCount = alerts.length - unreviewedAlerts.length;

  return (
    <section className="bento-card overview-panel" aria-label="Threshold Alerts">
      <div className="overview-panel__header">
        <div>
          <div className="alerts-panel__title-row">
            <h2 className="overview-panel__title">Threshold Alerts</h2>
            <span
              className={`alerts-count-badge ${filteredAlerts.length === 0 ? 'alerts-count-badge--clear' : ''}`}
              title={`${unreviewedAlerts.length} unreviewed threshold alerts`}
            >
              {filteredAlerts.length}
            </span>
          </div>
          <span className="overview-panel__subtitle">
            Unreviewed 30-min episodes across Temperature, pH &amp; Turbidity
            {reviewedCount > 0 ? ` · ${reviewedCount} reviewed` : ''}
          </span>
        </div>

        <div className="overview-panel__controls">
          <div className="alerts-category-filters" role="group" aria-label="Filter threshold alerts">
            <button
              type="button"
              className={`filter-pill-btn ${categoryFilter === 'all' ? 'active' : ''}`}
              aria-pressed={categoryFilter === 'all'}
              onClick={() => setCategoryFilter('all')}
            >
              All
            </button>
            <button
              type="button"
              className={`filter-pill-btn ${categoryFilter === 'critical' ? 'active' : ''}`}
              aria-pressed={categoryFilter === 'critical'}
              onClick={() => setCategoryFilter('critical')}
            >
              Critical
            </button>
            <button
              type="button"
              className={`filter-pill-btn ${categoryFilter === 'warning' ? 'active' : ''}`}
              aria-pressed={categoryFilter === 'warning'}
              onClick={() => setCategoryFilter('warning')}
            >
              Warning
            </button>
          </div>

          {onNavigateToAlerts && (
            <button
              type="button"
              className="bento-action-btn-mini"
              onClick={onNavigateToAlerts}
            >
              <span>Full Log</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="alerts-feed">
        {offline && mode === 'live' && (
          <div className="alerts-feed__row">
            <div className="alerts-feed__content">
              <div className="alerts-feed__top">
                <span className="alerts-feed__meta">TELEMETRY DELAYED</span>
                <span className="condition-status-pill status-warning">Stale</span>
              </div>
              <h3 className="alerts-feed__title">ESP32 Sensor Node Stale</h3>
              <p className="alerts-feed__desc">No reading received in the last 15 minutes</p>
            </div>
          </div>
        )}

        {filteredAlerts.length === 0 ? (
          <div className="bento-no-alerts">
            <CheckCircle2 size={16} style={{ color: 'var(--status-normal)', flexShrink: 0 }} aria-hidden="true" />
            <span>
              {alerts.length > 0 && unreviewedAlerts.length === 0
                ? `All ${alerts.length} alerts in the 7-day window are marked reviewed.`
                : categoryFilter !== 'all'
                  ? 'No unreviewed alerts for this severity filter.'
                  : 'All 3 monitored parameters sit within published target ranges.'}
            </span>
          </div>
        ) : (
          filteredAlerts.slice(0, 5).map((alert) => {
            const isCrit = alert.severity === 'critical';
            return (
              <div key={alert.id} className="alerts-feed__row">
                {/* Sibling interactive layout (no nested <button> inside role="button" — WCAG 4.1.2) */}
                <button
                  type="button"
                  className="alerts-feed__body-btn"
                  onClick={onNavigateToAlerts}
                  title="Open full alert log for details"
                >
                  <div className="alerts-feed__top">
                    <span className="alerts-feed__meta">
                      {isCrit ? (
                        <AlertCircle size={13} style={{ color: 'var(--status-critical)' }} aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={13} style={{ color: 'var(--status-warning)' }} aria-hidden="true" />
                      )}
                      <span>
                        {alert.parameterLabel} · {formatShortDateGmt7(alert.t)} GMT+7
                      </span>
                    </span>

                    <span className={`condition-status-pill status-${isCrit ? 'critical' : 'warning'}`}>
                      {isCrit ? 'Critical' : 'Warning'} · μ={alert.suitabilityPct}%
                    </span>
                  </div>

                  <span className="alerts-feed__title">{alert.title}</span>
                  <span className="alerts-feed__desc">{alert.message}</span>
                </button>

                <button
                  type="button"
                  className="alerts-feed__review-btn"
                  onClick={() => onToggleReviewed(alert.id)}
                  title="Mark alert as reviewed"
                  aria-label={`Mark ${alert.title} as reviewed`}
                >
                  <Check size={14} aria-hidden="true" />
                  <span>Review</span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
