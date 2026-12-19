import { beforeEach, describe, expect, it } from 'vitest';
import { forgetLogin, rememberedLogin, rememberLogin } from './rememberedLogin';

describe('remembered login', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps the username for the same kind of account only', () => {
    rememberLogin({ kind: 'member', username: '  ravi ', method: 'pin' });
    expect(rememberedLogin('member')).toEqual({ kind: 'member', username: 'ravi', method: 'pin' });
    expect(rememberedLogin('moderator')).toBeNull();
  });

  it('stores nothing but the username and method', () => {
    rememberLogin({ kind: 'moderator', username: 'ananya@example.com', method: 'password' });
    expect(
      Object.keys(JSON.parse(localStorage.getItem('fairsplit-remembered-login') ?? '{}') as object).sort(),
    ).toEqual(['kind', 'method', 'username']);
  });

  it('forgets, and ignores anything malformed', () => {
    rememberLogin({ kind: 'member', username: 'ravi', method: 'pin' });
    forgetLogin();
    expect(rememberedLogin('member')).toBeNull();
    localStorage.setItem('fairsplit-remembered-login', '{"kind":"member","username":"","method":"pin"}');
    expect(rememberedLogin('member')).toBeNull();
    localStorage.setItem('fairsplit-remembered-login', 'not json');
    expect(rememberedLogin('member')).toBeNull();
  });
});
