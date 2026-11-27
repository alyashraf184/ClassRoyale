import { displayWorkflowStatus, standingTone, statusTone } from '../utils/workflowDisplay.js';
import './badges.css';

// Schedule or workflow status as a coloured pill. Missing values stay plain text.
export function StatusBadge({ status, fallback = '-' }) {
  if (!status) return <>{fallback}</>;
  return <span className={`staff-status staff-status-${statusTone(status)}`}>{displayWorkflowStatus(status)}</span>;
}

// Academic standing as a coloured pill: good standing green, probation red.
export function StandingBadge({ standing, fallback = '-' }) {
  if (!standing) return <>{fallback}</>;
  return <span className={`staff-status staff-status-${standingTone(standing)}`}>{standing}</span>;
}
