import { Lock, LogOut, RotateCcw } from 'lucide-react'
import { m } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { LogoMark } from '@/components/Logo'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Feedback'
import { APP_NAME } from '@/lib/config'
import { useAuth } from '@/lib/cloud/authContext'

function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-6 py-16">
      <m.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="flex w-full max-w-sm flex-col items-center text-center"
      >
        {children}
      </m.div>
    </main>
  )
}

/** Monochrome “G” (the interface has no colour by design). */
function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="currentColor">
      <path d="M21.35 11.1H12v2.98h5.38c-.24 1.4-1.66 4.1-5.38 4.1a5.98 5.98 0 0 1 0-11.96c1.84 0 3.07.78 3.78 1.46l2.58-2.48C16.7 3.66 14.56 2.7 12 2.7a9.3 9.3 0 0 0 0 18.6c5.37 0 8.93-3.77 8.93-9.09 0-.61-.07-1.08-.16-1.55z" />
    </svg>
  )
}

export function SplashScreen({ label = 'Ouverture de votre médiathèque' }: { label?: string }) {
  return (
    <Screen>
      <LogoMark size={48} />
      <Spinner className="mt-8 text-fg-3" label={label} />
    </Screen>
  )
}

export function SignInScreen({ error }: { error?: string }) {
  const { signIn } = useAuth()
  const [pending, setPending] = useState(false)
  return (
    <Screen>
      <LogoMark size={48} />
      <h1 className="mt-8 text-[28px] leading-tight font-semibold tracking-[-0.03em]">{APP_NAME}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-fg-2">Votre médiathèque personnelle : films, séries, musique, livres, partitions, photos et documents.</p>
      <Button
        size="lg"
        className="mt-10 w-full"
        disabled={pending}
        onClick={() => {
          setPending(true)
          void signIn().finally(() => setPending(false))
        }}
      >
        <GoogleGlyph />
        {pending ? 'Connexion…' : 'Continuer avec Google'}
      </Button>
      {error && (
        <p role="alert" className="mt-4 text-sm font-medium text-fg">
          {error}
        </p>
      )}
      <p className="mt-8 flex items-start gap-2 text-left text-[13px] leading-relaxed text-fg-3">
        <Lock size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        Accès privé : seuls les comptes autorisés par le propriétaire peuvent ouvrir cette médiathèque. Vos fichiers ne sont jamais publics.
      </p>
    </Screen>
  )
}

export function AccessDeniedScreen({ email, error }: { email: string | null; error?: string }) {
  const { signOut, retryAccess } = useAuth()
  return (
    <Screen>
      <span className="flex size-14 items-center justify-center rounded-full text-fg-2 ring-1 ring-line-strong ring-inset">
        <Lock size={24} strokeWidth={1.5} />
      </span>
      <h1 className="mt-6 text-xl font-semibold tracking-[-0.02em]">Accès non autorisé</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-fg-2">
        Le compte <span className="font-medium text-fg">{email ?? 'utilisé'}</span> n’a pas accès à cette médiathèque privée. Demandez au propriétaire de l’ajouter, puis réessayez.
      </p>
      {error && <p className="mt-3 text-sm text-fg-2">{error}</p>}
      <div className="mt-8 flex w-full flex-col gap-2">
        <Button size="lg" onClick={() => void retryAccess()}>
          <RotateCcw size={16} strokeWidth={1.75} /> Réessayer
        </Button>
        <Button size="lg" variant="secondary" onClick={() => void signOut()}>
          <LogOut size={16} strokeWidth={1.75} /> Utiliser un autre compte
        </Button>
      </div>
    </Screen>
  )
}
