import { ArrowRightIcon } from 'lucide-react'
import type { LandingContent } from '../../domain/content/landing-content.js'
import { Button } from '../ui/button.js'

export function SiteHeader({ content, localeHrefs }: { content: LandingContent; localeHrefs?: Record<LandingContent['locale'], string> }) {
  const { ui, locale } = content
  const home = locale === 'en' ? '/en' : '/'
  const nav = [
    { href: `${home}#fonctionnalites`, label: ui.nav.features },
    { href: `${home}#demarrer`, label: ui.nav.start },
    { href: `${home}#faq`, label: ui.nav.faq },
  ]

  return (
    <header className="absolute inset-x-0 top-0 z-20">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 py-5 sm:px-8">
        <a href={home} aria-label="Garde-manger" className="flex items-center gap-2.5 rounded-full font-extrabold text-ink">
          <img src="/logo-144.webp" alt="" width={36} height={36} className="size-9 rounded-[10px]" />
          <span className="hidden text-lg tracking-tight sm:inline">Garde-manger</span>
        </a>
        <nav aria-label={locale === 'en' ? 'Main navigation' : 'Principale'} className="hidden md:block">
          <ul className="flex items-center gap-9 text-[15px] font-medium text-ink">
            {nav.map((item) => (
              <li key={item.href}>
                <a href={item.href} className="rounded-full hover:text-ink-secondary">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-4">
          <LocaleSwitcher locale={locale} hrefs={localeHrefs} />
          <Button asChild>
            <a href={content.webAppUrl}>
              <span className="sm:hidden">{ui.footer.links.webApp}</span>
              <span className="hidden sm:inline">{ui.cta.openWebApp}</span>
              <ArrowRightIcon aria-hidden data-motion="nudge" />
            </a>
          </Button>
        </div>
      </div>
    </header>
  )
}

function LocaleSwitcher({ locale, hrefs }: { locale: LandingContent['locale']; hrefs?: Record<LandingContent['locale'], string> }) {
  return (
    <p className={`${hrefs ? 'flex' : 'hidden sm:flex'} items-center gap-1 text-sm font-semibold text-ink-secondary`} lang="und">
      <a href={hrefs?.fr ?? '/'} hrefLang="fr" aria-current={locale === 'fr' ? 'page' : undefined} className={locale === 'fr' ? 'text-ink' : 'hover:text-ink'}>
        FR
      </a>
      <span aria-hidden>/</span>
      <a href={hrefs?.en ?? '/en'} hrefLang="en" aria-current={locale === 'en' ? 'page' : undefined} className={locale === 'en' ? 'text-ink' : 'hover:text-ink'}>
        EN
      </a>
    </p>
  )
}
