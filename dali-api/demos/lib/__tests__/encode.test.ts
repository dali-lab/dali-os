import { describe, expect, it } from 'vitest';
import { demoBaseName, demoName } from '../encode';

describe('demoBaseName', () => {
  it('keeps the whole file name, however long', () => {
    expect(demoBaseName('/repo/dali-api/demos/application-late-note.demo.ts')).toBe('application-late-note');
    expect(demoBaseName('/repo/dali-api/demos/gallery.demo.ts')).toBe('gallery');
  });
});

describe('demoName', () => {
  it('suffixes a second test from the same file', () => {
    const seen = new Map<string, number>();
    expect(demoName('gallery', seen)).toBe('gallery');
    expect(demoName('application-late-note', seen)).toBe('application-late-note');
    expect(demoName('gallery', seen)).toBe('gallery-2');
  });
});
