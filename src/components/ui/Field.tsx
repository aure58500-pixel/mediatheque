import { ChevronDown, Search, X } from 'lucide-react'
import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { Kbd } from './Kbd'

export const inputClass =
  'h-10 w-full min-w-0 rounded-[10px] bg-canvas px-3 text-[15px] text-fg ring-1 ring-inset ring-line-strong ' +
  'transition-[box-shadow,background-color] duration-150 outline-none placeholder:text-fg-3 ' +
  'hover:ring-fg-3/60 focus:ring-2 focus:ring-fg disabled:opacity-50 sm:text-sm ' +
  'aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-fg'

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: ReactNode
  error?: string | null
  hideLabel?: boolean
  ref?: Ref<HTMLInputElement>
  containerClassName?: string
}

export function TextField({
  label,
  hint,
  error,
  hideLabel,
  className,
  containerClassName,
  id,
  ...props
}: TextFieldProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const hintId = `${inputId}-hint`
  const errorId = `${inputId}-error`
  return (
    <div className={containerClassName}>
      <label htmlFor={inputId} className={cn('mb-1.5 block text-[13px] font-medium text-fg-2', hideLabel && 'sr-only')}>
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined}
        className={cn(inputClass, className)}
        {...props}
      />
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-fg-3">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-fg">
          {error}
        </p>
      )}
    </div>
  )
}

interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'size'> {
  value: string
  onValueChange: (value: string) => void
  label: string
  size?: 'md' | 'lg'
  shortcutHint?: string
  ref?: Ref<HTMLInputElement>
}

export function SearchField({
  value,
  onValueChange,
  label,
  size = 'md',
  shortcutHint,
  className,
  ref,
  ...props
}: SearchFieldProps) {
  const large = size === 'lg'
  return (
    <div className={cn('group relative', className)}>
      <Search
        aria-hidden
        size={large ? 19 : 17}
        strokeWidth={1.5}
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 text-fg-3 transition-colors group-focus-within:text-fg',
          large ? 'left-4' : 'left-3',
        )}
      />
      <input
        ref={ref}
        type="search"
        value={value}
        aria-label={label}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.preventDefault()
            onValueChange('')
          }
        }}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        className={cn(
          inputClass,
          '[&::-webkit-search-cancel-button]:appearance-none',
          large
            ? 'h-12 rounded-[14px] bg-subtle pr-12 pl-11 text-base ring-transparent hover:ring-line-strong focus:bg-canvas sm:text-[15px]'
            : 'pr-9 pl-9',
        )}
        {...props}
      />
      <div className={cn('absolute top-1/2 flex -translate-y-1/2 items-center', large ? 'right-3' : 'right-2')}>
        {value ? (
          <button
            type="button"
            aria-label="Effacer la recherche"
            onClick={() => onValueChange('')}
            className="flex size-6 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-muted hover:text-fg"
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        ) : (
          shortcutHint && <Kbd className="hidden can-hover:inline-flex">{shortcutHint}</Kbd>
        )}
      </div>
    </div>
  )
}

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  hideLabel?: boolean
  containerClassName?: string
}

/** Native select: best accessibility and the system picker on touch devices. */
export function SelectField({ label, hideLabel, className, containerClassName, id, children, ...props }: SelectFieldProps) {
  const autoId = useId()
  const selectId = id ?? autoId
  return (
    <div className={containerClassName}>
      <label htmlFor={selectId} className={cn('mb-1.5 block text-[13px] font-medium text-fg-2', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div className="relative">
        <select id={selectId} className={cn(inputClass, 'appearance-none pr-9', className)} {...props}>
          {children}
        </select>
        <ChevronDown
          aria-hidden
          size={16}
          strokeWidth={1.5}
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-fg-3"
        />
      </div>
    </div>
  )
}
