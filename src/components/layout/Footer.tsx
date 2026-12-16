'use client';

import React from 'react';
import { Clock, ShieldCheck, Cpu, Waves } from 'lucide-react';
import { formatDateTimeGmt7 } from '@/app/lib/format';
import { TARGET_SPECIES, type AboutSubTab, type PrimaryTab } from '@/app/lib/water';

interface FooterProps {
  mode: 'live' | 'placeholder';
  lastReadingAt: number | null;
  unreviewedAlertCount: number;
  onPrimaryTabChange: (tab: PrimaryTab) => void;
  onOpenAboutSubTab: (sub: AboutSubTab) => void;
}

export const Footer: React.FC<FooterProps> = ({
  mode,
  lastReadingAt,
  unreviewedAlertCount,
  onPrimaryTabChange,
  onOpenAboutSubTab,
}) => {
  return (
    <footer className="seal-footer" aria-label="PLAS Application Footer">
      <div className="seal-footer__inner">
        <div className="seal-footer__brand-col">
          <div className="seal-footer__brand">
            <span className="seal-footer__logo" aria-hidden="true">
              <Waves size={16} />
            </span>
            <div>
              <strong className="seal-footer__title">PLAS — Precision Lobster Aquaculture System</strong>
              <span className="seal-footer__subtitle">
                {TARGET_SPECIES.commonName} (<em>{TARGET_SPECIES.scientificName}</em>) · Telkom University Surabaya
              </span>
            </div>
          </div>
          <p className="seal-footer__note">
            Automated 3-sensor telemetry (Temperature, pH, Turbidity · Decision D7). Monitoring and alerting only
            without actuator control (Rule R11). Salinity checked manually via refractometer; dissolved oxygen
            maintained by 24/7 campus blower.
          </p>
        </div>

        <nav className="seal-footer__nav" aria-label="Footer Quick Navigation">
          <div className="seal-footer__nav-heading">Quick Navigation</div>
          <div className="seal-footer__links">
            <button
              type="button"
              className="seal-footer__link"
              onClick={() => onPrimaryTabChange('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              className="seal-footer__link"
              onClick={() => onOpenAboutSubTab('forecast')}
            >
              Forecast (30m–6h)
            </button>
            <button
              type="button"
              className="seal-footer__link"
              onClick={() => onOpenAboutSubTab('water_quality')}
            >
              Water Quality
            </button>
            <button
              type="button"
              className="seal-footer__link"
              onClick={() => onOpenAboutSubTab('alerts')}
            >
              Alerts {unreviewedAlertCount > 0 ? `(${unreviewedAlertCount})` : ''}
            </button>
            <button
              type="button"
              className="seal-footer__link"
              onClick={() => onOpenAboutSubTab('history')}
            >
              History &amp; CSV
            </button>
            <button
              type="button"
              className="seal-footer__link"
              onClick={() => onOpenAboutSubTab('device')}
            >
              Device BOM
            </button>
          </div>
        </nav>

        <div className="seal-footer__meta">
          <div className="seal-footer__meta-item">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>
              Source: <strong>{mode === 'live' ? 'Live ESP32 Log' : 'Placeholder 3-Sensor CSV'}</strong>
            </span>
          </div>
          <div className="seal-footer__meta-item">
            <Cpu size={14} aria-hidden="true" />
            <span>ESP32-WROOM-32 (CP2102) Direct-ADC · 16×2 LCD</span>
          </div>
          <div className="seal-footer__meta-item">
            <Clock size={14} aria-hidden="true" />
            <span>
              Latest Tick (GMT+7): <strong>{formatDateTimeGmt7(lastReadingAt)}</strong>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
};
