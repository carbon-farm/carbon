import { Link } from 'react-router-dom';
import { Bi, BiValue } from '../i18n/Bi';
import { strings } from '../i18n/strings';

export function LandingPage() {
  return (
    <div>
      <section className="hero">
        <div className="hero-inner">
          <img className="hero-logo" src="/logo-512.webp" width="200" height="200" alt="" />
          <Bi id="brand" as="h1" />
          <BiValue value={strings.landingTagline} as="p" className="hero-tagline" />
          <div className="hero-actions">
            <div className="hero-choice">
              <BiValue value={strings.landingLoginCaption} as="p" className="hero-caption" />
              <Link to="/login">
                <button type="button">
                  <Bi id="loginButton" />
                </button>
              </Link>
            </div>
            <div className="hero-choice">
              <BiValue value={strings.landingRegisterCaption} as="p" className="hero-caption" />
              <Link to="/register">
                <button type="button" className="secondary">
                  <Bi id="createAccountLink" />
                </button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="landing-footer">
        <BiValue value={strings.landingFooterNote} />
      </div>
    </div>
  );
}
