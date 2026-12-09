import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { supabase } from '../lib/supabase';
import {
  parsePlannerEntitlementStatus,
  type PlannerEntitlementStatus,
} from '../lib/plannerEntitlement';
import {
  PlannerEntitlementContext,
  type PlannerEntitlementContextValue,
} from './PlannerEntitlementContextValue';

interface PlannerEntitlementState {
  userId: string | null;
  status: PlannerEntitlementStatus | null;
  loading: boolean;
  error: Error | null;
}

const initialState: PlannerEntitlementState = {
  userId: null,
  status: null,
  loading: false,
  error: null,
};

const pendingRequests = new Map<string, Promise<PlannerEntitlementStatus>>();

const loadPlannerEntitlementStatus = (
  userId: string,
): Promise<PlannerEntitlementStatus> => {
  const pendingRequest = pendingRequests.get(userId);
  if (pendingRequest) return pendingRequest;

  const request = (async () => {
    const { data, error } = await supabase.functions.invoke('planner-entitlement-status');
    if (error) throw error;

    const status = parsePlannerEntitlementStatus(data);
    if (!status) {
      throw new Error('The planner entitlement status response was invalid.');
    }

    return status;
  })();

  pendingRequests.set(userId, request);
  void request.then(
    () => {
      if (pendingRequests.get(userId) === request) pendingRequests.delete(userId);
    },
    () => {
      if (pendingRequests.get(userId) === request) pendingRequests.delete(userId);
    },
  );
  return request;
};

export const PlannerEntitlementProvider: React.FC<{
  userId: string | null;
  children: ReactNode;
}> = ({ userId, children }) => {
  const [state, setState] = useState<PlannerEntitlementState>(initialState);
  const requestVersion = useRef(0);

  const refresh = useCallback(async (requestedUserId: string) => {
    const currentRequestVersion = ++requestVersion.current;
    setState({
      userId: requestedUserId,
      status: null,
      loading: true,
      error: null,
    });

    try {
      const status = await loadPlannerEntitlementStatus(requestedUserId);
      if (requestVersion.current === currentRequestVersion) {
        setState({
          userId: requestedUserId,
          status,
          loading: false,
          error: null,
        });
      }
    } catch (requestError: unknown) {
      if (requestVersion.current === currentRequestVersion) {
        setState({
          userId: requestedUserId,
          status: null,
          loading: false,
          error: requestError instanceof Error
            ? requestError
            : new Error('Planner entitlement status could not be loaded.'),
        });
      }
    }
  }, []);

  useEffect(() => {
    if (!userId) {
      requestVersion.current += 1;
      return undefined;
    }

    const currentRequestVersion = ++requestVersion.current;
    let isCurrent = true;
    const loadStatus = async () => {
      try {
        const status = await loadPlannerEntitlementStatus(userId);
        if (isCurrent && requestVersion.current === currentRequestVersion) {
          setState({
            userId,
            status,
            loading: false,
            error: null,
          });
        }
      } catch (requestError: unknown) {
        if (isCurrent && requestVersion.current === currentRequestVersion) {
          setState({
            userId,
            status: null,
            loading: false,
            error: requestError instanceof Error
              ? requestError
              : new Error('Planner entitlement status could not be loaded.'),
          });
        }
      }
    };

    void loadStatus();
    return () => {
      isCurrent = false;
      requestVersion.current += 1;
    };
  }, [userId]);

  const refreshCurrentUser = useCallback(
    () => (userId ? refresh(userId) : Promise.resolve()),
    [refresh, userId],
  );

  const value = useMemo<PlannerEntitlementContextValue>(() => {
    const stateMatchesUser = state.userId === userId;
    return {
      status: stateMatchesUser ? state.status : null,
      loading: userId !== null && (!stateMatchesUser || state.loading),
      error: stateMatchesUser ? state.error : null,
      refresh: refreshCurrentUser,
    };
  }, [refreshCurrentUser, state, userId]);

  return (
    <PlannerEntitlementContext.Provider value={value}>
      {children}
    </PlannerEntitlementContext.Provider>
  );
};
