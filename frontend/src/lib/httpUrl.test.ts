import { describe, it, expect } from 'vitest';
import { isHttpUrl } from './httpUrl';

describe('isHttpUrl', () => {
  it('accepts http(s) URLs', () => {
    expect(isHttpUrl('https://api.example.com')).toBe(true);
    expect(isHttpUrl(' http://10.0.0.1:8080/x ')).toBe(true);
  });
  it('rejects garbage and other schemes', () => {
    expect(isHttpUrl('not a url')).toBe(false);
    expect(isHttpUrl('api.example.com')).toBe(false);
    expect(isHttpUrl('ftp://host')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
  });
});
