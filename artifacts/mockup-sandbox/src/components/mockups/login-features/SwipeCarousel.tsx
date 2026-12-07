import './_group.css';
import { FeatureCarousel } from './_shared';

export function SwipeCarousel() {
  return <main className="login-feature-preview">
    <header className="login-feature-preview-header">
      <div className="eyebrow">Swipeable login features</div>
      <h1>Explore Beast Fusion</h1>
      <p>One feature at a time, with images, descriptions, and direct navigation.</p>
    </header>
    <FeatureCarousel />
  </main>;
}
