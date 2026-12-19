import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useReducedMotion } from 'motion/react';
import { BookOpen, LayoutDashboard, LogIn, Menu, PlayCircle, UsersRound, X } from 'lucide-react';
import { brand } from '@/app/brand';
import { SiteCredit } from '@/components/layout/SiteCredit';
// import { galleryEnabled } from '@/app/router';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { formatPaise } from '@/lib/money';
import { cn } from '@/lib/cn';
import { AuthPanel, type AuthView } from './AuthPanel';
import { CoinMark } from '@/components/ui/CoinMark';
import {
  balanceOf,
  cafeName,
  coffeeId,
  coffeeName,
  friends,
  nameOf,
  payerName,
  shareOf,
  totalPaise,
} from './story';

const kabir = nameOf('flatmate');
const meera = nameOf('you');
import { ThemeToggle, useResolvedTheme } from '@/components/layout/ThemeToggle';
import { fetchStaffStatus, homeFor } from '@/services/staffAuth';
import { storedSessionEmail, subscribeSession } from '@/services/staffSession';

const CafeScene = lazy(() => import('./scene/CafeScene'));

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Scroll progress through the story, 0 → 1, kept in a ref so scrolling never re-renders React. */
function useStoryProgress(story: RefObject<HTMLElement | null>) {
  const progress = useRef(0);
  useEffect(() => {
    const update = () => {
      const element = story.current;
      if (!element) return;
      const travel = element.offsetHeight - window.innerHeight;
      const scrolled = window.scrollY - element.offsetTop;
      progress.current = travel > 0 ? Math.min(1, Math.max(0, scrolled / travel)) : 0;
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [story]);
  return progress;
}

function Backdrop({ progress }: { progress: RefObject<number> }) {
  const reducedMotion = useReducedMotion() ?? false;
  const theme = useResolvedTheme();
  const [webgl] = useState(hasWebGL);
  const [ready, setReady] = useState(false);
  return (
    <div className="fixed inset-0 z-0 bg-[#eaf1ee] dark:bg-[#0b1d1f]" aria-hidden="true">
      {/* Shown while the scene loads, and instead of it where WebGL is unavailable. */}
      <div className="absolute inset-0 bg-[radial-gradient(60%_45%_at_55%_38%,#fff4dc_0%,#e3eeea_45%,#eaf1ee_100%)] dark:bg-[radial-gradient(60%_45%_at_55%_38%,#3a3320_0%,#14302f_45%,#0b1d1f_100%)]" />
      {webgl && (
        <div
          className={cn(
            'absolute inset-0 transition-opacity duration-700',
            ready ? 'opacity-100' : 'opacity-0',
          )}
        >
          <Suspense fallback={null}>
            <CafeScene
              progress={progress}
              reducedMotion={reducedMotion}
              theme={theme}
              onReady={() => {
                setReady(true);
              }}
            />
          </Suspense>
        </div>
      )}
      {/* Keeps the copy readable over the scene: from the left on wide screens, from below on phones. */}
      <div className="absolute inset-0 bg-[linear-gradient(to_top,rgb(238_244_241/0.97)_0%,rgb(238_244_241/0.85)_40%,rgb(238_244_241/0.4)_55%,transparent_68%)] lg:bg-[linear-gradient(to_right,rgb(238_244_241/0.97)_0%,rgb(238_244_241/0.88)_34%,rgb(238_244_241/0.45)_46%,transparent_58%)] dark:bg-[linear-gradient(to_top,rgb(6_16_15/0.92)_0%,rgb(6_16_15/0.55)_38%,transparent_62%)] dark:lg:bg-[linear-gradient(to_right,rgb(6_16_15/0.88)_0%,rgb(6_16_15/0.5)_34%,transparent_52%)]" />
    </div>
  );
}

function Chapter({ children }: { children: ReactNode }) {
  return (
    <section className="flex min-h-svh items-end px-6 pb-16 sm:px-10 lg:items-center lg:pb-0 lg:pl-[7vw]">
      <div className="max-w-[31rem]">{children}</div>
    </section>
  );
}

const headline = 'font-display font-semibold tracking-[-0.03em] text-ink [font-variation-settings:"opsz"_96]';
const subhead = cn(headline, 'text-headline sm:text-[2.5rem] sm:leading-[1.05]');

function BalanceRow({ id }: { id: string }) {
  const friend = friends.find((f) => f.id === id);
  const balance = balanceOf(id);
  if (!friend) return null;
  return (
    <div className="flex items-baseline justify-between gap-6 py-2">
      <dt className="flex items-center gap-2.5">
        <span className="size-2.5 rounded-full" style={{ background: friend.colour }} aria-hidden="true" />
        {friend.name}
        <span className="text-small text-ink-muted">{balance > 0n ? 'is owed' : 'owes'}</span>
      </dt>
      <dd className={cn('tabular font-medium', balance > 0n ? 'text-receive' : 'text-owe')}>
        {formatPaise(balance < 0n ? -balance : balance)}
      </dd>
    </div>
  );
}

const viewTitles: Record<AuthView, { title: string; description: string }> = {
  member: { title: 'Sign in', description: 'Use the username and MPIN your moderator gave you.' },
  moderator: { title: 'Sign in', description: 'Moderators use their email address or username.' },
  request: { title: 'Request a new group', description: 'For a shared flat, hostel room or trip.' },
};

export function HomePage() {
  const story = useRef<HTMLElement>(null);
  const progress = useStoryProgress(story);
  const [searchParams, setSearchParams] = useSearchParams();
  const linked = searchParams.get('signin');
  const [authOpen, setAuthOpen] = useState(linked !== null);
  const [view, setView] = useState<AuthView>(
    linked === 'staff' || linked === 'moderator' ? 'moderator' : 'member',
  );

  const staffEmail = useSyncExternalStore(subscribeSession, storedSessionEmail, () => null);
  const coffeeShare = shareOf(coffeeId);
  const rest = totalPaise - coffeeShare;

  const openAuth = (next: AuthView) => {
    setView(next);
    setAuthOpen(true);
  };
  const handleAuthOpenChange = (open: boolean) => {
    setAuthOpen(open);
    if (!open && linked !== null) setSearchParams({}, { replace: true });
  };

  return (
    <div className="relative isolate bg-[#eaf1ee] dark:bg-[#0b1d1f]">
      <Backdrop progress={progress} />

      <div className="text-ink relative z-10">
        <SiteHeader
          signedIn={staffEmail !== null}
          onSignIn={() => {
            openAuth('member');
          }}
          onRequest={() => {
            openAuth('request');
          }}
        />

        <main id="main" ref={story}>
          <Chapter>
            <h1 className={cn(headline, 'text-display sm:text-[3.75rem] sm:leading-[1]')}>
              Someone always pays first.
            </h1>
            <p className="text-lead text-ink-muted mt-5 max-w-[40ch]">
              Tonight at {cafeName} it was {payerName}, who paid the whole bill before anyone reached for a
              wallet. {brand.name} works out who owes what, to the paisa, and keeps a running balance for the
              whole flat.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/demo" className={buttonClasses({ size: 'lg' })}>
                <PlayCircle className="size-5" aria-hidden="true" />
                Explore a sample group
              </Link>
              <span className="text-small text-ink-muted">or scroll to split the bill</span>
            </div>
          </Chapter>

          <Chapter>
            <h2 className={subhead}>{formatPaise(totalPaise)}, four friends, one cold coffee.</h2>
            <p className="text-lead text-ink-muted mt-5 max-w-[40ch]">
              {coffeeName} only had a cold coffee. {payerName}, {kabir} and {meera} shared the chai,
              sandwiches and Maggi. A four-way split would be unfair to {coffeeName}, and working it out
              shouldn&apos;t need a calculator.
            </p>
          </Chapter>

          <Chapter>
            <h2 className={subhead}>{coffeeName} pays for the coffee. The rest splits three ways.</h2>
            <p className="text-lead text-ink-muted mt-5 max-w-[42ch]">
              {coffeeName}&apos;s share is exactly {formatPaise(coffeeShare)}. The other {formatPaise(rest)}{' '}
              doesn&apos;t divide by three, so the two spare paise go to set people by a fixed rule. Nothing
              is lost or counted twice.
            </p>
            {/* On phones the floating cards in the scene show these amounts; keep them for screen readers. */}
            <dl className="divide-line text-body sr-only mt-6 max-w-[22rem] divide-y sm:not-sr-only">
              {friends.map((friend) => (
                <div key={friend.id} className="flex items-baseline justify-between gap-6 py-2">
                  <dt>{friend.name}</dt>
                  <dd className="tabular font-medium">{formatPaise(shareOf(friend.id))}</dd>
                </div>
              ))}
            </dl>
          </Chapter>

          <Chapter>
            <h2 className={subhead}>Everyone pays {payerName} back over UPI.</h2>
            <p className="text-lead text-ink-muted mt-5 max-w-[42ch]">
              {coffeeName}, {kabir} and {meera} each scan the QR code on their bill and pay from their own UPI
              app. A payment counts once it&apos;s recorded in the group, not when the app opens.
            </p>
            <dl className="divide-line text-body mt-6 max-w-[22rem] divide-y">
              {friends.map((friend) => (
                <BalanceRow key={friend.id} id={friend.id} />
              ))}
            </dl>
          </Chapter>

          <Chapter>
            <h2 className={subhead}>Back to ₹0. Next up: the Wi-Fi bill.</h2>
            <p className="text-lead text-ink-muted mt-5 max-w-[42ch]">
              Rent, groceries, the Wi-Fi bill, a weekend in Gokarna. {payerName}, {coffeeName}, {kabir} and{' '}
              {meera}
              each see one balance, with a history the whole flat can check.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button
                size="lg"
                onClick={() => {
                  openAuth('member');
                }}
                leadingIcon={<LogIn className="size-5" />}
              >
                Sign in to your group
              </Button>
              <Button
                size="lg"
                variant="secondary"
                onClick={() => {
                  openAuth('request');
                }}
              >
                Request a new group
              </Button>
            </div>
            <p className="text-small text-ink-muted mt-4 max-w-[40ch]">
              Groups are invite-only. Each group&apos;s moderator adds its members by email.
            </p>
          </Chapter>
        </main>

        <SiteFooter
          onSignIn={(next) => {
            openAuth(next);
          }}
        />
      </div>

      <Sheet
        open={authOpen}
        onOpenChange={handleAuthOpenChange}
        title={viewTitles[view].title}
        description={viewTitles[view].description}
      >
        <AuthPanel view={view} onViewChange={setView} />
      </Sheet>
    </div>
  );
}

/** True once the page has scrolled a little, so the header can firm up. */
function useScrolled(offset = 12) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => {
      setScrolled(window.scrollY > offset);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
    };
  }, [offset]);
  return scrolled;
}

const navLink =
  'text-small text-ink-muted hover:text-ink rounded-full px-3.5 py-2 font-medium transition-colors duration-150 hover:bg-[rgb(6_16_15/0.05)] dark:hover:bg-[rgb(255_255_255/0.06)] focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2';

/** Scrolls from the hero to the first chapter of the story. */
const toStory = () => {
  window.scrollTo({ top: window.innerHeight, behavior: 'smooth' });
};

/**
 * A floating, frosted bar: logo on the left, the page's few destinations truly centred, sign-in on
 * the right. Below desktop width the links move into a menu. It firms up once you scroll.
 */
function SiteHeader({
  signedIn,
  onSignIn,
  onRequest,
}: {
  signedIn: boolean;
  onSignIn: () => void;
  onRequest: () => void;
}) {
  const scrolled = useScrolled();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const barRef = useRef<HTMLDivElement>(null);

  // Escape or a click outside closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [menuOpen]);

  const solid = scrolled || menuOpen;
  const close = () => {
    setMenuOpen(false);
  };

  return (
    <header className="pt-safe fixed inset-x-0 top-0 z-20 px-3 sm:px-6">
      <div
        ref={barRef}
        className={cn(
          'mx-auto mt-3 max-w-6xl rounded-2xl border transition-[background-color,box-shadow,border-color] duration-300',
          'backdrop-blur-xl backdrop-saturate-150',
          solid
            ? 'border-line bg-[rgb(255_255_255/0.86)] shadow-[0_12px_32px_-16px_rgb(6_16_15/0.4)] dark:bg-[rgb(13_21_37/0.86)]'
            : 'border-[rgb(255_255_255/0.5)] bg-[rgb(255_255_255/0.5)] dark:border-[rgb(255_255_255/0.06)] dark:bg-[rgb(13_21_37/0.45)]',
        )}
      >
        <div className="grid h-14 grid-cols-[1fr_auto] items-center gap-2 pr-2 pl-4 sm:pl-5 lg:grid-cols-[1fr_auto_1fr]">
          <Link
            to="/"
            className="font-display text-title group flex items-center gap-2.5 justify-self-start font-semibold tracking-[-0.02em]"
          >
            <CoinMark spin />
            {brand.name}
          </Link>

          <nav aria-label="Site" className="hidden items-center gap-1 lg:flex">
            <button type="button" className={navLink} onClick={toStory}>
              How it works
            </button>
            <Link to="/demo" className={navLink}>
              Sample group
            </Link>
            <button type="button" className={navLink} onClick={onRequest}>
              Request a group
            </button>
          </nav>

          <div className="flex items-center gap-1.5 justify-self-end">
            {signedIn ? (
              // Still signed in from earlier: go straight back instead of signing in again.
              <DashboardButton />
            ) : (
              <Button
                size="sm"
                onClick={onSignIn}
                leadingIcon={<LogIn className="size-4" />}
                className="gloss-accent press-3d h-10 rounded-xl px-4 font-semibold"
              >
                Sign in
              </Button>
            )}
            <button
              type="button"
              className="text-ink hover:bg-surface-sunken focus-visible:outline-accent grid size-10 place-items-center rounded-xl transition-colors focus-visible:outline-2 lg:hidden"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => {
                setMenuOpen((open) => !open);
              }}
            >
              {menuOpen ? (
                <X className="size-5" aria-hidden="true" />
              ) : (
                <Menu className="size-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav id={menuId} aria-label="Menu" className="border-line border-t px-2 pt-2 pb-3 lg:hidden">
            <ul className="flex flex-col">
              <li>
                <button
                  type="button"
                  className="hover:bg-surface-sunken rounded-control flex w-full items-center gap-3 px-3 py-3 text-left font-medium"
                  onClick={() => {
                    close();
                    toStory();
                  }}
                >
                  <BookOpen className="text-ink-muted size-4" aria-hidden="true" />
                  How it works
                </button>
              </li>
              <li>
                <Link
                  to="/demo"
                  className="hover:bg-surface-sunken rounded-control flex items-center gap-3 px-3 py-3 font-medium"
                  onClick={close}
                >
                  <PlayCircle className="text-ink-muted size-4" aria-hidden="true" />
                  Explore a sample group
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  className="hover:bg-surface-sunken rounded-control flex w-full items-center gap-3 px-3 py-3 text-left font-medium"
                  onClick={() => {
                    close();
                    onRequest();
                  }}
                >
                  <UsersRound className="text-ink-muted size-4" aria-hidden="true" />
                  Request a group
                </button>
              </li>
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}

/** For someone still signed in on this device: back to their own workspace, whatever their role. */
function DashboardButton() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      loading={busy}
      leadingIcon={<LayoutDashboard className="size-4" />}
      onClick={() => {
        setBusy(true);
        void fetchStaffStatus()
          .then(homeFor)
          .catch(() => '/?signin=member')
          .then((destination) => {
            setBusy(false);
            void navigate(destination);
          });
      }}
    >
      Go to dashboard
    </Button>
  );
}

function SiteFooter({ onSignIn }: { onSignIn: (view: AuthView) => void }) {
  const linkClass =
    'text-ink-muted hover:text-ink transition-colors focus-visible:outline-accent rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2';
  const heading = 'text-small text-ink font-semibold';
  return (
    <footer className="border-line/70 border-t bg-[rgb(238_244_241/0.9)] backdrop-blur-[6px] dark:bg-[rgb(6_16_15/0.8)]">
      <div className="mx-auto max-w-6xl px-6 sm:px-5">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 md:grid-cols-[1.6fr_1fr_1fr_1.1fr] md:py-14">
          <div className="col-span-2 max-w-[36ch] md:col-span-1">
            <Link to="/" className="group inline-flex items-center gap-2.5">
              <CoinMark className="size-8" spin />
              <span className="font-display text-title font-semibold tracking-[-0.02em]">{brand.name}</span>
            </Link>
            <p className="text-small text-ink-muted mt-4 leading-relaxed">
              Shared expenses for flats, hostels and trips in India. Every split worked out to the paisa, with
              a history the whole group can check.
            </p>
          </div>

          <nav aria-label="Get started">
            <h2 className={heading}>Get started</h2>
            <ul className="text-small mt-4 flex flex-col gap-3">
              <li>
                <button type="button" className={linkClass} onClick={toStory}>
                  How it works
                </button>
              </li>
              <li>
                <Link to="/demo" className={linkClass}>
                  Explore a sample group
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => {
                    onSignIn('request');
                  }}
                >
                  Request a group
                </button>
              </li>
            </ul>
          </nav>

          <nav aria-label="Legal">
            <h2 className={heading}>Legal</h2>
            <ul className="text-small mt-4 flex flex-col gap-3">
              <li>
                <Link to="/privacy" className={linkClass}>
                  Privacy policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className={linkClass}>
                  Terms and conditions
                </Link>
              </li>
              <li>
                <Link to="/sitemap" className={linkClass}>
                  Sitemap
                </Link>
              </li>
            </ul>
          </nav>

          <div className="col-span-2 md:col-span-1">
            <h2 className={heading}>Appearance</h2>
            <p className="text-caption text-ink-muted mt-1.5 mb-3">Light or dark, on this device.</p>
            <ThemeToggle showLabels="desktop" className="lg:max-w-[15rem]" />
          </div>
        </div>

        <div className="border-line/70 text-caption text-ink-muted flex flex-col gap-2 border-t py-6 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {brand.name}. Made for students sharing a home.
          </p>
          <SiteCredit inline />
        </div>
      </div>
    </footer>
  );
}
