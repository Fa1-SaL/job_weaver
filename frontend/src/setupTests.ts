import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// jsdom does not yet implement the native dialog methods.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
}

Object.defineProperty(window, 'scrollTo', {
  configurable: true,
  value: vi.fn()
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  delete (window as any)._toastTimeout;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
