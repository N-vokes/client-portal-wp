import { useContext } from 'react';
import { PlannerEntitlementContext } from './PlannerEntitlementContextValue';

export const usePlannerEntitlement = () => {
  const context = useContext(PlannerEntitlementContext);
  if (!context) {
    throw new Error('usePlannerEntitlement must be used within PlannerEntitlementProvider.');
  }
  return context;
};
