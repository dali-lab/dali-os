import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
    // Ensure a single copy of yjs (and related collab libs) is loaded.
    // Duplicate yjs instances silently break sync because each instance
    // has its own internal Y.Doc class identity — updates from one can't
    // be applied to the other.
    dedupe: [
      "yjs",
      "y-prosemirror",
      "y-protocols",
      "@hocuspocus/provider",
      "@tiptap/core",
      "@tiptap/pm",
    ],
  },
  optimizeDeps: {
    include: [
      "yjs",
      "y-prosemirror",
      "@hocuspocus/provider",
      "@blocknote/core",
      "@blocknote/core/yjs",
      "@blocknote/core/locales",
      "@blocknote/react",
      "@blocknote/shadcn",
      "@blocknote/code-block",
      "@blocknote/xl-ai",
      "@blocknote/xl-ai/locales",
      "@ai-sdk/react",
      "ai",
      "y-indexeddb",
      "@codemirror/autocomplete",
      "@codemirror/commands",
      "@codemirror/lang-css",
      "@codemirror/lang-html",
      "@codemirror/lang-javascript",
      "@codemirror/lang-json",
      "@codemirror/lang-markdown",
      "@codemirror/language",
      "@codemirror/lint",
      "@codemirror/search",
      "@codemirror/state",
      "@codemirror/view",
      "@lezer/highlight",
    ],
  },
  ssr: {
    external: [
      "@prisma/client",
      "@prisma/adapter-pg",
      "@hocuspocus/server",
      "@hocuspocus/provider",
      "yjs",
      "y-prosemirror",
      "y-protocols",
    ],
  },
  server: {
    port: 3001,
    host: "0.0.0.0",
    cors: {
      origin: [
        "http://localhost:5173",
        process.env.FRONTEND_URL ?? "",
      ].filter(Boolean),
      credentials: true,
    },
  },
});
