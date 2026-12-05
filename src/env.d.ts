/// <reference types="vite/client" />

interface ImportMetaEnv {
  // The base every content URL resolves against (src/util/content.ts); the
  // GitHub Pages release build sets it to the pinned reference content.
  readonly VITE_CONTENT_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}