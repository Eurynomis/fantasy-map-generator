import { defineConfig } from 'vitest/config';

// Relative base so the build works on GitHub Pages under /<repo>/ as well as at a root.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  // Generating worlds takes 1–5 s here and about twice that on a shared CI runner: the 5 s default made slow runs fail at random.
  // Tests that check speed measure it themselves, so a longer limit does not hide a slowdown.
  test: { testTimeout: 30000, hookTimeout: 30000 },
});
