import assert from 'node:assert/strict';
import { authEmailRedirectUrl } from '../src/lib/auth-redirect';

assert.equal(authEmailRedirectUrl('https://example.com', '/'), 'https://example.com/login');
assert.equal(authEmailRedirectUrl('https://example.com', '/beast-fusion/'), 'https://example.com/beast-fusion/login');
assert.equal(authEmailRedirectUrl('https://example.com', '/beast-fusion'), 'https://example.com/beast-fusion/login');
assert.equal(authEmailRedirectUrl('https://preview.example.com', ''), 'https://preview.example.com/login');
assert.equal(authEmailRedirectUrl('http://localhost:5173', '/'), 'http://localhost:5173/login');
console.log('Auth email redirect tests passed: published origins, preview origins and artifact base paths.');
