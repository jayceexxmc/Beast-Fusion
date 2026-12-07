import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ALL_COMPLEX_ABILITIES } from './rules';
import {
  COMPLEX_ABILITY_BATTLE_EFFECTS, abilityBattleEffectSignature, abilityBattleParticles,
  complexAbilityBattleEffect, ABILITY_BATTLE_PARTICLE_DURATION_MS,
  ABILITY_BATTLE_CORE_DURATION_MS, ABILITY_BATTLE_TOTAL_MS,
} from './ability-battle-effects';

test('all abilities have distinct, exhaustive battle effect signatures', () => {
  const entries = Object.entries(COMPLEX_ABILITY_BATTLE_EFFECTS);
  assert.deepEqual(entries.map(([id]) => id).sort(), ALL_COMPLEX_ABILITIES.map(a => a.id).sort());
  assert.equal(new Set(entries.map(([, effect]) => abilityBattleEffectSignature(effect))).size, entries.length);
  for (const [id, effect] of entries) {
    assert.equal(complexAbilityBattleEffect(id), effect);
    assert.ok(effect.cue.trim());
  }
  for (const id of ['hidden', 'hidden_effect', 'toString', 'invalid']) assert.equal(complexAbilityBattleEffect(id), null);
});
test('each ability has bounded, deterministic particles that finish before the next reveal', () => {
  for (const effect of Object.values(COMPLEX_ABILITY_BATTLE_EFFECTS)) {
    const particles = abilityBattleParticles(effect.motion, effect.count);
    assert.ok(particles.length >= 6 && particles.length <= 14);
    assert.deepEqual(particles, abilityBattleParticles(effect.motion, effect.count));
    for (const particle of particles) {
      for (const key of ['fromX', 'fromY', 'toX', 'toY', 'delay', 'rotate', 'scale'] as const) assert.ok(Number.isFinite(particle[key]));
      assert.ok(particle.delay + ABILITY_BATTLE_PARTICLE_DURATION_MS <= ABILITY_BATTLE_TOTAL_MS);
    }
  }
  assert.ok(ABILITY_BATTLE_CORE_DURATION_MS <= ABILITY_BATTLE_TOTAL_MS);
  assert.ok(ABILITY_BATTLE_TOTAL_MS < 1250);
});
test('field battle effects follow their own toggle and the app motion setting', () => {
  const css = readFileSync(new URL('../../components/complex-ability-battle-effects.css', import.meta.url), 'utf8');
  assert.ok(css.includes(`cabx-travel ${ABILITY_BATTLE_PARTICLE_DURATION_MS}ms`));
  assert.ok(css.includes(`cabx-core ${ABILITY_BATTLE_CORE_DURATION_MS}ms`));
  assert.ok(css.includes('html[data-motion-effects="reduced"]'));
  assert.ok(!css.includes('html[data-card-effects="off"] .complex-reveal-particles'));
  assert.ok(!css.includes('prefers-reduced-motion'));
});
