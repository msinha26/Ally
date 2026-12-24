/* The landing page's full body, shared by the sign-up screen (app/page.tsx)
   and the login screen (app/login/page.tsx) so the two look identical
   except for the card in the hero and at the foot:

     - header with the logo
     - hero: left copy + arrival illustration + safety note, right the card
     - full-width portrait band
     - "The 4 big questions" mosaic
     - "Our core belief"
     - closing quote band
     - the foot section with the card again
     - footer

   The card is passed in as `heroCard` / `finalCard` - sign-up passes its
   SignupCard, login passes the log-in card - so each screen keeps its own
   action while the rest of the page is one shared render. */

import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "./Logo";

function Check() {
  return (
    <svg className="lp-check" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

export function LandingShell({
  heroCard,
  finalCard,
  headerLink,
}: {
  heroCard: ReactNode;
  finalCard: ReactNode;
  /** The landing page's header links to /login; the login page's header
      carries no nav link. */
  headerLink?: ReactNode;
}) {
  return (
    <div className="lp">
      <header className="lp-header">
        <div className="lp-container lp-header-inner">
          <Logo width={84} />
          {headerLink}
        </div>
      </header>

      <main>
        {/* ---- hero ---- */}
        <section className="lp-hero">
          <div className="lp-container lp-hero-grid">
            <div>
              <h1 className="lp-h1">Your friend in a new city</h1>
              <p className="lp-lead">
                Find what suits you, build a routine you love, and meet people who get it.
              </p>

              {/* Personalisation first: it is the moat (PRD 1.3) and the
                  brief's "fit over volume" principle (PRD 4.7). Trust
                  second, because a recommendation nobody can check is
                  worth nothing. */}
              <ul className="lp-checklist">
                <li><Check /><span>Picks personalised to you</span></li>
                <li><Check /><span>Local advice you can trust</span></li>
                <li><Check /><span>Company when you want it</span></li>
                <li><Check /><span>Verified and safe</span></li>
              </ul>

              <figure style={{ margin: 0 }}>
                <div className="lp-illus">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="lp-illus-img"
                    src="/landing/arrival.jpg"
                    width={1600}
                    height={640}
                    alt="A moving-in scene: one person pulling a suitcase, another carrying a box, a child with a box of their own, stacked cartons and a potted plant by a tall window"
                  />
                </div>
                <figcaption className="lp-caption">
                  The first hour in a new city. Ally picks up from here.
                </figcaption>
              </figure>

              <div id="safety" className="lp-safety">
                <h2>How Ally keeps you safe</h2>
                <p>
                  Everyone verifies a government photo ID within 14 days. Numbers stay hidden
                  unless you share them. Maps show neighbourhoods, never exact locations.
                </p>
              </div>
            </div>

            <div id="signup">{heroCard}</div>
          </div>
        </section>

        {/* ---- a full-width photograph, the reference's own rhythm:
                 the page opens, then breathes, then explains ---- */}
        <section className="lp-band-outer" aria-label="A newcomer in the city">
          <div className="lp-band">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/landing/portrait-band.jpg" width={1536} height={834}
              alt="A young man in a dark zip-neck sweater standing in a brick archway inside a sunlit building"
            />
          </div>
        </section>

        {/* ---- the four big questions ---- */}
        <section className="lp-section">
          <div className="lp-container lp-split">
            <div>
              <h2 className="lp-h2">The 4 big questions</h2>
              <p className="lp-section-lead">
                Ally helps with all of them. So you can settle in faster, and feel at home sooner.
              </p>
            </div>

            <div className="lp-mosaic">
              <div className="lp-col lp-col-72">
                <article className="lp-card">
                  <span className="lp-badge lp-badge-yellow">Neighbourhood</span>
                  <h3 className="lp-card-title">What&apos;s the right area for me?</h3>
                  <p className="lp-card-copy">
                    Tell Ally how you live and what you need. It shortlists areas that match your
                    routine and your budget, each one measured from where your day actually happens.
                  </p>
                  <div className="lp-card-media">
                    <div className="lp-stage lp-stage-phone" role="img"
                      aria-label="The Ally app on a phone, listing three areas with how far each is from the person's day">
                      <div className="lp-phone">
                        <div className="lp-phone-screen">
                          <div>
                            <div className="lp-phone-status">
                              <span>9:41</span><div className="lp-phone-notch" /><span>5G</span>
                            </div>
                            <div className="lp-phone-greet">Good morning</div>
                            <p className="lp-phone-sub">3 areas that fit your routine</p>
                          </div>
                          <div className="lp-phone-list">
                            {[
                              ["Indiranagar", "Quiet streets · Cafés", "2.1 km"],
                              ["Koramangala", "Walkable · Parks", "3.4 km"],
                              ["Jayanagar", "Direct transit", "5.0 km"],
                            ].map(([name, meta, far]) => (
                              <div className="lp-phone-row" key={name}>
                                <div>
                                  <div className="lp-phone-name">{name}</div>
                                  <div className="lp-phone-meta">{meta}</div>
                                </div>
                                <span className="lp-phone-pill">{far}</span>
                              </div>
                            ))}
                          </div>
                          <div className="lp-phone-bar">
                            <span className="lp-dot lp-dot-on" /><span className="lp-dot" />
                            <span className="lp-dot" /><span className="lp-dot" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>

                <article className="lp-card">
                  <span className="lp-badge lp-badge-green">Daily life</span>
                  <h3 className="lp-card-title">How do I set up my life here?</h3>
                  <p className="lp-card-copy">
                    The small things that make a week work: the chemist that opens late, the bank
                    branch, the bus stand, the school run. Ally answers from today&apos;s public
                    sources, and shows you the source.
                  </p>
                  <div className="lp-card-media">
                    <div className="lp-stage lp-stage-laptop" role="img"
                      aria-label="Ally answering a question about setting up, with the source shown">
                      <div className="lp-lid">
                        <div className="lp-lid-screen">
                          <div className="lp-side">
                            <div className="lp-side-title">ally</div>
                            <div className="lp-side-item lp-side-item-on">First week</div>
                            <div className="lp-side-item">Getting about</div>
                            <div className="lp-side-item">A doctor nearby</div>
                          </div>
                          <div className="lp-lid-main">
                            <div className="lp-msgs">
                              <div className="lp-bubble lp-bubble-user">
                                Which chemist near me is open late?
                              </div>
                              <div className="lp-bubble lp-bubble-ally">
                                Two are open past 11pm, both under a kilometre. Source linked.
                              </div>
                            </div>
                            <div className="lp-inputbar">Ask Ally anything…</div>
                          </div>
                        </div>
                      </div>
                      <div className="lp-base" />
                    </div>
                  </div>
                </article>
              </div>

              <div className="lp-col">
                <article className="lp-card">
                  <span className="lp-badge lp-badge-blue">People</span>
                  <h3 className="lp-card-title">Who are the people around me?</h3>
                  <p className="lp-card-copy">
                    Ask a question and Ally puts it to locals who offered to help - in your own city,
                    verified, and never a dating app. You stay anonymous until you choose otherwise.
                  </p>
                  <div className="lp-card-media">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/landing/people.jpg" width={1024} height={1024}
                      alt="Two adults and a small child sitting together on the floor by a bright window, sharing a meal from a wooden board, a dark dog resting beside them"
                    />
                  </div>
                </article>

                <article className="lp-card">
                  <span className="lp-badge lp-badge-lilac">Belonging</span>
                  <h3 className="lp-card-title">How do I feel at home here?</h3>
                  <p className="lp-card-copy">
                    A rhythm you choose: the places you liked, the walk you keep meaning to take,
                    what&apos;s on near you this week. Ally builds the week around what you said.
                  </p>
                  <div className="lp-card-media">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/landing/belonging.jpg" width={1024} height={1024}
                      alt="A woman in a denim shirt sitting outdoors beside a bearded man in a dark cap, both laughing over coffee in white mugs"
                    />
                  </div>
                </article>
              </div>
            </div>
          </div>
        </section>

        {/* ---- core belief ---- */}
        <section className="lp-section">
          <div className="lp-container lp-split lp-split-belief">
            <div>
              <h2 className="lp-h2">Our core belief</h2>
              <p className="lp-section-lead">
                We built Ally around one idea: the right people and the right place change everything.
              </p>
            </div>

            <div className="lp-mosaic">
              <div className="lp-col lp-col-100">
                <article className="lp-card lp-belief">
                  <div className="lp-belief-head">
                    <span className="lp-badge lp-badge-green">Verified &amp; safe</span>
                  </div>
                  <p className="lp-belief-copy">
                    Everyone verifies a government photo ID within 14 days. Your number stays yours
                    to share, and maps show neighbourhoods, never an exact address.
                  </p>
                  <p className="lp-belief-copy">Your data is yours, and you can delete it any time.</p>
                </article>
              </div>

              <div className="lp-col">
                <article className="lp-card lp-belief">
                  <div className="lp-belief-head">
                    <span className="lp-badge lp-badge-yellow">Personalised</span>
                  </div>
                  <p className="lp-belief-copy">
                    Tell Ally how you live. It learns what fits you, and gets better with every
                    thing you like or cross out.
                  </p>
                </article>

                <article className="lp-card lp-belief">
                  <div className="lp-belief-head">
                    <span className="lp-badge lp-badge-blue">Local-first</span>
                    <span className="lp-pill-new">New</span>
                  </div>
                  <p className="lp-belief-copy">
                    Built around your city and your area, not a global feed. Real places, real
                    distances, real people nearby.
                  </p>
                </article>

                <article className="lp-card lp-belief">
                  <div className="lp-belief-head">
                    <span className="lp-badge lp-badge-lilac">Nothing without a source</span>
                  </div>
                  <p className="lp-belief-copy">
                    Every fact Ally states comes from somewhere it can show you. If it isn&apos;t
                    sure, it says so instead of guessing.
                  </p>
                </article>
              </div>
            </div>
          </div>
        </section>

        <div className="lp-container lp-appline">
          An app that makes moving cities feel as good as arriving home.
        </div>

        {/* The reference's dark band carried a founder's quote. The band
            is here; the words over it are Ally's own closing line, which
            it can stand behind, rather than a quotation from somebody
            who has not said it. */}
        <section className="lp-band-outer" aria-label="What Ally is for">
          <div className="lp-band lp-band-quote">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/landing/quote-band.jpg" width={1536} height={856}
              alt="A quiet, desaturated scene of a person sitting in profile, looking out of a tall window towards a pale city skyline"
            />
            <div className="lp-band-copy">
              <p>
                A new city has a thousand small frictions. Ally takes care of them in the
                background.
              </p>
            </div>
          </div>
        </section>

        {/* ---- the card again, at the foot ---- */}
        <section className="lp-final">
          <div className="lp-container lp-final-grid">
            <div>
              <div className="lp-final-illus">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/settling.jpg" width={1440} height={1536}
                  alt="A drawn scene on a pale ground: two figures walking with wheeled suitcases along a dashed road towards a house under a soft yellow sun"
                />
              </div>
              <p className="lp-caption">
                Your first ninety days, with somebody who knows the city.
              </p>
            </div>
            {finalCard}
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-container">
          <p className="lp-wordmark-big">ally</p>
          <p className="lp-footer-line">
            An app that makes moving cities feel as good as arriving home.
          </p>
          <p className="lp-footer-line">
            <Link href="/privacy">Privacy policy</Link>
            {" · "}
            <Link href="/terms">Terms of service</Link>
          </p>
        </div>
      </footer>
    </div>
  );
}
