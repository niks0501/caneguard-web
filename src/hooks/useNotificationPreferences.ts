import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  applyPreferencesPatch,
  type NotificationPreferences,
  type NotificationPreferencesPatch,
} from "../domain/notificationPreferences.types";
import { notificationPreferencesRepository } from "../services/notificationPreferences.service";

export const notificationPreferencesKey = ["notification-preferences"] as const;

export function useNotificationPreferences(enabled = true) {
  return useQuery({
    queryKey: notificationPreferencesKey,
    queryFn: () => notificationPreferencesRepository.getPreferences(),
    enabled,
  });
}

/** Optimistic: the switch moves at once, rolls back if the server refuses, and settles on the server's answer. */
export function useUpdateNotificationPreferences() {
  const queryClient = useQueryClient();

  return useMutation<
    NotificationPreferences,
    Error,
    NotificationPreferencesPatch,
    { previous: NotificationPreferences | undefined }
  >({
    mutationFn: (patch) => notificationPreferencesRepository.updatePreferences(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: notificationPreferencesKey });
      const previous = queryClient.getQueryData<NotificationPreferences>(notificationPreferencesKey);
      if (previous) {
        queryClient.setQueryData(notificationPreferencesKey, applyPreferencesPatch(previous, patch));
      }
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) queryClient.setQueryData(notificationPreferencesKey, context.previous);
    },
    onSuccess: (preferences) => queryClient.setQueryData(notificationPreferencesKey, preferences),
  });
}
