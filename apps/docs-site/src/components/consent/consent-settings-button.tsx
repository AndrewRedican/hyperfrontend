'use client'

import { GA_MEASUREMENT_ID, measurementAvailable } from '@/lib/analytics'
import { openConsentPreferences } from '@/lib/consent/consent-ui'
import { useEffect, useState } from 'react'

/** Props for {@link ConsentSettingsButton}. */
export interface ConsentSettingsButtonProps {
  /** Extra classes for the button element. */
  className?: string
}

/**
 * The persistent way back into the consent preferences dialog. Renders
 * nothing while the measurement integration is dormant (no ID configured, or
 * a page served away from the canonical origin) — there is no optional
 * tracking to manage, so a settings entry would only mislead.
 * @param props - The {@link ConsentSettingsButtonProps}.
 * @param props.className - Extra classes for the button element.
 * @returns The reopen button, or `null` while dormant.
 */
export function ConsentSettingsButton({ className }: ConsentSettingsButtonProps) {
  // why: the origin is known only in the browser, so the server renders by the build's ID alone and the page's own origin settles it after mount, without a hydration mismatch
  const [available, setAvailable] = useState(Boolean(GA_MEASUREMENT_ID))
  useEffect(() => setAvailable(measurementAvailable()), [])
  if (!available) {
    return null
  }
  return (
    <button type="button" className={className} onClick={openConsentPreferences}>
      Privacy settings
    </button>
  )
}
