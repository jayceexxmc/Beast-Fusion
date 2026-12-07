import './_group.css';
import { FeatureCard, loginFeatures } from './_shared';

export function Current() {
  return <main className="login-feature-preview">
    <header className="login-feature-preview-header">
      <div className="eyebrow">Current login feature list</div>
      <h1>Explore Beast Fusion</h1>
      <p>All feature cards appear one after another in a long vertical list.</p>
    </header>
    <section className="auth-feature-list" aria-label="Current login features">
      {loginFeatures.map(feature => <FeatureCard key={feature.eyebrow} feature={feature} />)}
    </section>
  </main>;
}
