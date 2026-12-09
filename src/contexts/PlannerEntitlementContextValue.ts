import { createContext } from 'react';
import type { PlannerEntitlementStatus } from '../lib/plannerEntitlement';

export interface PlannerEntitlementContextValue {
  status: PlannerEntitlementStatus | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export const PlannerEntitlementContext =
  createContext<PlannerEntitlementContextValue | null>(null);
