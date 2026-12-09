export type PlannerEntitlementStatus =
  | {
      accountType: 'planner';
      accessStatus:
        | 'not_provisioned'
        | 'trialing'
        | 'active'
        | 'grace_period'
        | 'expired'
        | 'suspended';
      trialExpiresAt?: string;
      gracePeriodExpiresAt?: string;
      planIdentifier?: string;
      billingInterval?: 'monthly' | 'annual';
      currentPeriodEnd?: string;
      cancelAtPeriodEnd?: boolean;
    }
  | {
      accountType: 'admin';
      accessStatus: 'unrestricted';
    }
  | {
      accountType: 'not_planner';
      accessStatus: 'not_applicable';
    };

const isValidTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  Number.isFinite(Date.parse(value));

export const parsePlannerEntitlementStatus = (
  value: unknown,
): PlannerEntitlementStatus | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  const response = value as Record<string, unknown>;

  if (response.accountType === 'admin' && response.accessStatus === 'unrestricted') {
    return { accountType: 'admin', accessStatus: 'unrestricted' };
  }

  if (response.accountType === 'not_planner' && response.accessStatus === 'not_applicable') {
    return { accountType: 'not_planner', accessStatus: 'not_applicable' };
  }

  const plannerAccessStatuses = [
    'not_provisioned',
    'trialing',
    'active',
    'grace_period',
    'expired',
    'suspended',
  ] as const;
  const accessStatus = plannerAccessStatuses.find(
    (status) => status === response.accessStatus,
  );
  if (response.accountType !== 'planner' || !accessStatus) {
    return null;
  }

  const optionalTimestamps = [
    'trialExpiresAt',
    'gracePeriodExpiresAt',
    'currentPeriodEnd',
  ] as const;
  for (const key of optionalTimestamps) {
    if (key in response && !isValidTimestamp(response[key])) return null;
  }
  if (
    'planIdentifier' in response &&
    (typeof response.planIdentifier !== 'string' || !response.planIdentifier.trim())
  ) {
    return null;
  }
  if (
    'billingInterval' in response &&
    response.billingInterval !== 'monthly' &&
    response.billingInterval !== 'annual'
  ) {
    return null;
  }
  if ('cancelAtPeriodEnd' in response && typeof response.cancelAtPeriodEnd !== 'boolean') {
    return null;
  }

  return {
    accountType: 'planner',
    accessStatus,
    ...(isValidTimestamp(response.trialExpiresAt)
      ? { trialExpiresAt: response.trialExpiresAt }
      : {}),
    ...(isValidTimestamp(response.gracePeriodExpiresAt)
      ? { gracePeriodExpiresAt: response.gracePeriodExpiresAt }
      : {}),
    ...(typeof response.planIdentifier === 'string'
      ? { planIdentifier: response.planIdentifier }
      : {}),
    ...(response.billingInterval === 'monthly' || response.billingInterval === 'annual'
      ? { billingInterval: response.billingInterval }
      : {}),
    ...(isValidTimestamp(response.currentPeriodEnd)
      ? { currentPeriodEnd: response.currentPeriodEnd }
      : {}),
    ...(typeof response.cancelAtPeriodEnd === 'boolean'
      ? { cancelAtPeriodEnd: response.cancelAtPeriodEnd }
      : {}),
  };
};
