/**
 * Integration tests: required-field validation and invalid URL/path rejection.
 * Also covers H2: URL+path conflict edge case.
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from 'vitest';
import { validateProfile } from '../../scripts/lib/brand-validators.js';
import type { BrandProfile } from '../../scripts/lib/brand-config.js';

function baseProfile(overrides: Partial<BrandProfile> = {}): BrandProfile {
  return {
    org_name: 'acme',
    project_name: 'Acme Platform',
    npm_scope: '@acme',
    npm_cli_package: '@acme/skillkit',
    npm_registry_package: '@acme/registry',
    npm_tests_package: '@acme/tests',
    repo_url: 'https://github.com/acme/repo',
    docker_image: 'ghcr.io/acme/registry',
    ...overrides,
  };
}

describe('validateProfile (required fields)', () => {
  it('accepts a fully valid profile', () => {
    expect(() => validateProfile(baseProfile())).not.toThrow();
  });

  it('throws when org_name is missing', () => {
    expect(() => validateProfile(baseProfile({ org_name: '' }))).toThrow(/org_name/i);
  });

  it('throws when project_name is missing', () => {
    expect(() => validateProfile(baseProfile({ project_name: '' }))).toThrow(/project_name/i);
  });

  it('throws when npm_scope is missing', () => {
    expect(() => validateProfile(baseProfile({ npm_scope: '' }))).toThrow(/npm_scope/i);
  });

  it('throws when npm_scope does not start with @', () => {
    expect(() => validateProfile(baseProfile({ npm_scope: 'noscope' }))).toThrow(/npm_scope/i);
  });

  it('throws when npm_cli_package is missing', () => {
    expect(() => validateProfile(baseProfile({ npm_cli_package: '' }))).toThrow(/npm_cli_package/i);
  });

  it('throws when repo_url is not a valid URL', () => {
    expect(() => validateProfile(baseProfile({ repo_url: 'not-a-url' }))).toThrow(/repo_url/i);
  });

  it('throws when docker_image is missing', () => {
    expect(() => validateProfile(baseProfile({ docker_image: '' }))).toThrow(/docker_image/i);
  });
});

describe('validateProfile (optional URL fields)', () => {
  it('throws when wiki_url is provided but not a valid URL', () => {
    expect(() => validateProfile(baseProfile({ wiki_url: 'not-a-url' }))).toThrow(/wiki_url/i);
  });

  it('throws when logo_url is provided but not a valid URL', () => {
    expect(() => validateProfile(baseProfile({ logo_url: 'not-a-url' }))).toThrow(/logo_url/i);
  });

  it('throws when maintainer_url is provided but not a valid URL', () => {
    expect(() =>
      validateProfile(baseProfile({ maintainer_url: 'not-a-url' })),
    ).toThrow(/maintainer_url/i);
  });

  it('accepts valid optional URL fields', () => {
    expect(() =>
      validateProfile(
        baseProfile({
          wiki_url: 'https://wiki.example.com',
          logo_url: 'https://example.com/logo.png',
          maintainer_url: 'https://github.com/maintainer',
        }),
      ),
    ).not.toThrow();
  });
});

describe('validateProfile (logo_path)', () => {
  it('throws when logo_path is an absolute path', () => {
    expect(() => validateProfile(baseProfile({ logo_path: '/absolute/path/logo.png' }))).toThrow(
      /logo_path/i,
    );
  });

  it('accepts logo_path as a relative path', () => {
    expect(() =>
      validateProfile(baseProfile({ logo_path: 'assets/logo.png' })),
    ).not.toThrow();
  });
});

describe('validateProfile (H2: URL+path conflict)', () => {
  it('throws when both logo_url and logo_path are provided', () => {
    expect(() =>
      validateProfile(
        baseProfile({
          logo_url: 'https://example.com/logo.png',
          logo_path: 'assets/logo.png',
        }),
      ),
    ).toThrow(/logo/i);
  });

  it('accepts when only logo_url is provided', () => {
    expect(() =>
      validateProfile(baseProfile({ logo_url: 'https://example.com/logo.png', logo_path: '' })),
    ).not.toThrow();
  });

  it('accepts when only logo_path is provided', () => {
    expect(() =>
      validateProfile(baseProfile({ logo_url: '', logo_path: 'assets/logo.png' })),
    ).not.toThrow();
  });
});
