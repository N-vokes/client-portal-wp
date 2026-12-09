import React, { useRef, useState } from 'react';
import { usePlannerEntitlement } from '../contexts/usePlannerEntitlement';
import type { PlannerEntitlementStatus } from '../lib/plannerEntitlement';
import { supabase } from '../lib/supabase';

type BillingInterval = 'monthly' | 'annual';

const formatDate = (value: string): string =>
  new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(value));

const formatRemainingDays = (expiresAt: string): string => {
  const days = Math.max(
    0,
    Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000),
  );
  return `${days} ${days === 1 ? 'day' : 'days'}`;
};

const getStatusLabel = (status: PlannerEntitlementStatus): string => {
  if (status.accountType !== 'planner') {
    return status.accountType === 'admin' ? 'Unrestricted' : 'Not applicable';
  }

  switch (status.accessStatus) {
    case 'not_provisioned':
      return 'Not provisioned';
    case 'trialing':
      return 'Free trial';
    case 'active':
      return 'Active';
    case 'grace_period':
      return 'Grace period';
    case 'expired':
      return 'Expired';
    case 'suspended':
      return 'Suspended';
  }
};

const getStatusTone = (status: PlannerEntitlementStatus): string => {
  if (status.accountType !== 'planner') {
    return 'border-[#D9DED6] bg-[#F4F6F2] text-[#59615B]';
  }

  switch (status.accessStatus) {
    case 'trialing':
      return 'border-[#E7D59F] bg-[#FFFBF0] text-[#684B1F]';
    case 'active':
      return 'border-[#C8DDD0] bg-[#E2F0E8] text-[#315744]';
    case 'grace_period':
      return 'border-[#E7D59F] bg-[#FBF0D4] text-[#684B1F]';
    case 'expired':
    case 'suspended':
      return 'border-[#E9C7C5] bg-[#FFF8F7] text-[#783B3A]';
    case 'not_provisioned':
      return 'border-[#D9DED6] bg-[#F4F6F2] text-[#59615B]';
  }
};

const BillingDetail: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <div className="rounded-xl border border-[#E5E0D5] bg-white p-4">
    <dt className="text-xs font-medium uppercase tracking-[0.12em] text-[#73796F]">
      {label}
    </dt>
    <dd className="mt-2 text-sm font-semibold text-[#282D29]">{value}</dd>
  </div>
);

const getPlannerMessage = (
  status: Extract<PlannerEntitlementStatus, { accountType: 'planner' }>,
): string => {
  switch (status.accessStatus) {
    case 'not_provisioned':
      return 'Your planner trial or subscription is not available yet. Contact support if you believe this is an error.';
    case 'trialing':
      return 'You are using the 90-day free trial. No credit card is required, and no automatic charge occurs when the trial expires.';
    case 'active':
      return 'Your Professional subscription is active.';
    case 'grace_period':
      return 'Your subscription needs attention. Review the grace-period information below.';
    case 'expired':
    case 'suspended':
      return 'Editing access is restricted, but your account and existing wedding records remain accessible. Subscribing to Professional will restore editing access.';
  }
};

export const PlannerBillingPage: React.FC = () => {
  const { status, loading, error, refresh } = usePlannerEntitlement();
  const plannerStatus = status?.accountType === 'planner' ? status : null;
  const [checkoutInterval, setCheckoutInterval] = useState<BillingInterval | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [cancellationSubmitting, setCancellationSubmitting] = useState(false);
  const [cancellationRequestAccepted, setCancellationRequestAccepted] = useState(false);
  const [cancellationError, setCancellationError] = useState<string | null>(null);
  const cancellationInFlight = useRef(false);

  const startCheckout = async (billingInterval: BillingInterval) => {
    if (checkoutInterval) return;

    setCheckoutInterval(billingInterval);
    setCheckoutError(null);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        throw new Error('Your sign-in could not be verified. Please sign in again.');
      }
      if (!sessionData.session) {
        throw new Error('Please sign in before starting checkout.');
      }

      const { data, error: checkoutRequestError } = await supabase.functions.invoke<unknown>(
        'planner-create-checkout',
        {
          body: { billingInterval },
          headers: {
            Authorization: `Bearer ${sessionData.session.access_token}`,
          },
        },
      );
      if (checkoutRequestError) {
        throw new Error('Checkout could not be started. Please try again or contact support.');
      }
      if (
        typeof data !== 'object' ||
        data === null ||
        !('checkoutUrl' in data) ||
        typeof data.checkoutUrl !== 'string'
      ) {
        throw new Error('Checkout returned an invalid link. Please try again or contact support.');
      }

      let checkoutUrl: URL;
      try {
        checkoutUrl = new URL(data.checkoutUrl);
      } catch {
        throw new Error('Checkout returned an invalid link. Please try again or contact support.');
      }
      if (checkoutUrl.protocol !== 'https:') {
        throw new Error('Checkout returned an invalid link. Please try again or contact support.');
      }

      window.location.assign(checkoutUrl.href);
    } catch (checkoutFailure: unknown) {
      setCheckoutError(
        checkoutFailure instanceof Error
          ? checkoutFailure.message
          : 'Checkout could not be started. Please try again or contact support.',
      );
      setCheckoutInterval(null);
    }
  };

  const requestCancellation = async () => {
    if (
      cancellationInFlight.current ||
      cancellationRequestAccepted ||
      plannerStatus?.cancelAtPeriodEnd
    ) {
      return;
    }

    const periodEnd = plannerStatus?.currentPeriodEnd
      ? formatDate(plannerStatus.currentPeriodEnd)
      : 'the end of your current billing period';
    if (
      !window.confirm(
        `Schedule your subscription to cancel at ${periodEnd}? Your access will continue through that date.`,
      )
    ) {
      return;
    }

    cancellationInFlight.current = true;
    setCancellationSubmitting(true);
    setCancellationError(null);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        throw new Error('Your sign-in could not be verified. Please sign in again.');
      }
      if (!sessionData.session) {
        throw new Error('Please sign in before scheduling cancellation.');
      }

      const { data, error: cancellationRequestError } =
        await supabase.functions.invoke<unknown>('planner-cancel-subscription', {
          body: {},
          headers: {
            Authorization: `Bearer ${sessionData.session.access_token}`,
          },
        });
      if (cancellationRequestError) {
        throw new Error(
          'Cancellation could not be scheduled. Please try again or contact support.',
        );
      }
      if (
        typeof data !== 'object' ||
        data === null ||
        !('cancellationRequested' in data) ||
        data.cancellationRequested !== true
      ) {
        throw new Error(
          'Cancellation could not be verified. Please refresh your billing status.',
        );
      }

      setCancellationRequestAccepted(true);
      await refresh();
    } catch (cancellationFailure: unknown) {
      cancellationInFlight.current = false;
      setCancellationError(
        cancellationFailure instanceof Error
          ? cancellationFailure.message
          : 'Cancellation could not be scheduled. Please try again or contact support.',
      );
    } finally {
      setCancellationSubmitting(false);
    }
  };

  return (
    <main className="min-h-full bg-[#FAF8F3] px-5 py-10 text-[#282D29] md:px-8 md:py-14">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 border-b border-[#D8E3DB] pb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8A713A]">
            Your account
          </p>
          <h1 className="mt-2 font-serif text-3xl text-[#173A2F] sm:text-4xl">
            Billing
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[#59615B]">
            Review your Professional plan and planner access.
          </p>
        </header>

        {loading && (
          <div
            role="status"
            className="rounded-2xl border border-[#D9E5DD] bg-white p-6 text-sm text-[#59615B] shadow-sm"
          >
            Checking your plan status…
          </div>
        )}

        {!loading && error && (
          <section
            role="alert"
            className="rounded-2xl border border-[#E9C7C5] bg-white p-6 shadow-sm"
          >
            <h2 className="font-serif text-xl text-[#783B3A]">
              Billing information is unavailable
            </h2>
            <p className="mt-2 text-sm leading-6 text-[#59615B]">
              We could not load your current plan status. Please try again.
            </p>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mt-5 inline-flex min-h-10 items-center justify-center rounded-full border border-[#D4A843] bg-white px-5 py-2 text-sm font-semibold text-[#172D26] transition-colors hover:bg-[#FBF0D4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#075B46] focus-visible:ring-offset-2"
            >
              Try again
            </button>
          </section>
        )}

        {!loading && !error && !status && (
          <div
            role="status"
            className="rounded-2xl border border-[#D9E5DD] bg-white p-6 text-sm leading-6 text-[#59615B] shadow-sm"
          >
            Your plan information is not available right now.
          </div>
        )}

        {!loading && !error && status && !plannerStatus && (
          <div
            role="status"
            className="rounded-2xl border border-[#D9E5DD] bg-white p-6 text-sm leading-6 text-[#59615B] shadow-sm"
          >
            Billing information is not available for this account.
          </div>
        )}

        {!loading && !error && plannerStatus && (
          <section
            aria-labelledby="plan-summary-heading"
            className="overflow-hidden rounded-2xl border border-[#D4C18A]/70 bg-white shadow-sm"
          >
            <div className="border-b border-[#E5E0D5] bg-[#FFFEFB] p-6 sm:p-8">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#8A713A]">
                    Current plan
                  </p>
                  <h2
                    id="plan-summary-heading"
                    className="mt-2 font-serif text-2xl text-[#173A2F] sm:text-3xl"
                  >
                    The Ever After Professional
                  </h2>
                </div>
                <span
                  className={`inline-flex w-fit items-center rounded-full border px-3 py-1.5 text-xs font-semibold ${getStatusTone(plannerStatus)}`}
                >
                  {getStatusLabel(plannerStatus)}
                </span>
              </div>
              <p className="mt-4 max-w-3xl text-sm leading-6 text-[#59615B]">
                {getPlannerMessage(plannerStatus)}
              </p>
            </div>

            <dl className="grid gap-3 p-6 sm:grid-cols-2 sm:p-8 lg:grid-cols-3">
              {plannerStatus.trialExpiresAt && (
                <BillingDetail
                  label="Trial expires"
                  value={formatDate(plannerStatus.trialExpiresAt)}
                />
              )}
              {plannerStatus.accessStatus === 'trialing' &&
                plannerStatus.trialExpiresAt && (
                  <BillingDetail
                    label="Trial time remaining"
                    value={formatRemainingDays(plannerStatus.trialExpiresAt)}
                  />
                )}
              {plannerStatus.billingInterval && (
                <BillingDetail
                  label="Billing interval"
                  value={
                    plannerStatus.billingInterval === 'monthly'
                      ? 'Monthly'
                      : 'Annual'
                  }
                />
              )}
              {plannerStatus.currentPeriodEnd && (
                <BillingDetail
                  label="Current period ends"
                  value={formatDate(plannerStatus.currentPeriodEnd)}
                />
              )}
              {plannerStatus.gracePeriodExpiresAt && (
                <BillingDetail
                  label="Grace period ends"
                  value={formatDate(plannerStatus.gracePeriodExpiresAt)}
                />
              )}
              {plannerStatus.cancelAtPeriodEnd !== undefined && (
                <BillingDetail
                  label="Cancellation"
                  value={
                    plannerStatus.cancelAtPeriodEnd
                      ? plannerStatus.currentPeriodEnd
                        ? `Scheduled for ${formatDate(plannerStatus.currentPeriodEnd)}`
                        : 'Scheduled at period end'
                    : cancellationRequestAccepted
                      ? 'Request submitted; awaiting Paddle confirmation'
                      : 'No cancellation scheduled'
                  }
                />
              )}
            </dl>
          </section>
        )}

        {!loading &&
          !error &&
          plannerStatus?.accessStatus === 'active' &&
          plannerStatus.cancelAtPeriodEnd === false && (
            <section
              aria-labelledby="cancellation-heading"
              className="mt-6 rounded-2xl border border-[#D4C18A]/70 bg-white p-6 shadow-sm sm:p-8"
            >
              <h2
                id="cancellation-heading"
                className="font-serif text-2xl text-[#173A2F]"
              >
                Cancel subscription
              </h2>
              <p className="mt-2 text-sm leading-6 text-[#59615B]">
                Cancellation takes effect at the end of your current billing period.
                Your planner access remains active until then.
              </p>
              {cancellationError && (
                <p
                  role="alert"
                  className="mt-4 rounded-xl border border-[#E9C7C5] bg-[#FFF8F7] px-4 py-3 text-sm text-[#783B3A]"
                >
                  {cancellationError}
                </p>
              )}
              {cancellationRequestAccepted ? (
                <div
                  role="status"
                  className="mt-5 rounded-xl border border-[#C8DDD0] bg-[#E2F0E8] px-4 py-3 text-sm leading-6 text-[#315744]"
                >
                  Your request was accepted. We are waiting for Paddle to confirm the
                  scheduled cancellation.
                  <button
                    type="button"
                    onClick={() => void refresh()}
                    className="ml-2 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#075B46] focus-visible:ring-offset-2"
                  >
                    Check status
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={cancellationSubmitting}
                  aria-busy={cancellationSubmitting}
                  onClick={() => void requestCancellation()}
                  className="mt-5 inline-flex min-h-12 items-center justify-center rounded-full border border-[#A8544F] bg-white px-6 py-3 text-sm font-semibold text-[#783B3A] transition-colors hover:bg-[#FFF8F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#075B46] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
                >
                  {cancellationSubmitting
                    ? 'Scheduling cancellation…'
                    : 'Schedule cancellation'}
                </button>
              )}
            </section>
          )}

        {!loading &&
          !error &&
          plannerStatus &&
          (plannerStatus.accessStatus === 'expired' ||
            plannerStatus.accessStatus === 'suspended') && (
            <section
              aria-labelledby="subscription-options-heading"
              className="mt-6 rounded-2xl border border-[#D4C18A]/70 bg-white p-6 shadow-sm sm:p-8"
            >
              <h2
                id="subscription-options-heading"
                className="font-serif text-2xl text-[#173A2F]"
              >
                Subscribe to Professional
              </h2>
              <p className="mt-2 text-sm leading-6 text-[#59615B]">
                Choose monthly or annual billing. All prices are in USD.
              </p>
              {checkoutError && (
                <p
                  role="alert"
                  className="mt-4 rounded-xl border border-[#E9C7C5] bg-[#FFF8F7] px-4 py-3 text-sm text-[#783B3A]"
                >
                  {checkoutError}
                </p>
              )}
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={checkoutInterval !== null}
                  aria-busy={checkoutInterval === 'monthly'}
                  onClick={() => void startCheckout('monthly')}
                  className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#15513E] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#103F31] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B18B3B] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
                >
                  {checkoutInterval === 'monthly'
                    ? 'Opening checkout…'
                    : 'Subscribe monthly — $25/month'}
                </button>
                <button
                  type="button"
                  disabled={checkoutInterval !== null}
                  aria-busy={checkoutInterval === 'annual'}
                  onClick={() => void startCheckout('annual')}
                  className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#D4A843] bg-white px-6 py-3 text-sm font-semibold text-[#172D26] transition-colors hover:bg-[#FBF0D4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#075B46] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
                >
                  {checkoutInterval === 'annual'
                    ? 'Opening checkout…'
                    : 'Subscribe annually — $250/year'}
                </button>
              </div>
            </section>
          )}
      </div>
    </main>
  );
};
