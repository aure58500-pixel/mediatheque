import { QueryClient } from '@tanstack/react-query'

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Local data only changes through our own mutations.
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: false,
        // IndexedDB works offline: never pause queries when the network is down.
        networkMode: 'always',
      },
      mutations: {
        networkMode: 'always',
        retry: false,
      },
    },
  })
}

export const queryKeys = {
  scores: ['scores'] as const,
  collections: ['collections'] as const,
  thumbnail: (scoreId: string) => ['thumbnail', scoreId] as const,
}
