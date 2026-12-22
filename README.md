# Minerva

Minerva is a web app for viewing large microscopy images and building guided stories around them. A story is a sequence of views with text and annotations. Export it as static files and host it anywhere.

**[Open Minerva](https://app.minerva.im)** · [Example story](https://app.minerva.im/?src=https://lsp-private-data.s3.amazonaws.com/Minerva/CRC01/document.json)

[![Minerva editing a 40-channel CyCIF image of colorectal cancer](docs/screenshot.jpg)](https://app.minerva.im/?src=https://lsp-private-data.s3.amazonaws.com/Minerva/CRC01/document.json)

## Making a story

1. Open an OME-TIFF (file or URL) or a DICOMweb series.
2. Group channels and set their colors.
3. Add waypoints. Each one saves a view with text and annotations.
4. Press play to preview.
5. Export. Images are compressed into Minerva's own format. Host the folder anywhere (e.g. S3, Github Pages).

## Opening by URL

`?src=` opens a story, OME-TIFF or DICOMweb series:

```
https://app.minerva.im/?src=https://example.org/my-story/document.json
```

`src` must come last. Add `mode=present` before it to open the preview. Remote files need CORS.

## Development

```bash
pnpm install
pnpm dev       # https://localhost:5173
pnpm demo      # dev server with the example story
pnpm test      # Vitest
pnpm lint      # Biome
pnpm format    # Biome
pnpm pages     # build the app (dist/) and player (bundle/)
pnpm preview   # build and serve on port 2021
pnpm build     # library build (build/)
```

Git hooks run Biome on commit and `tsc` on push.

UI is in `src/components`, logic in `src/lib`, and the standalone player in `src/player`. The story format is defined in [`documentSchema.ts`](src/lib/stores/documentSchema.ts).

## Deploys

- `main` → [demo.minerva.im](https://demo.minerva.im)
- Pull requests → `demo.minerva.im/pr-preview/pr-<number>/`
- Date tags like `2026.12.17` → [app.minerva.im](https://app.minerva.im)

Exported stories load the player from npm at the `package.json` version, so publish that version first.

## Embedding a story

A published story (`document.json` from Minerva Author) can be embedded as a
React component or from the CDN bundle. Both return the same programmatic
handle.

### React

```
pnpm build:lib   # → lib/minerva.js, lib/minerva.css, lib/types
```

```tsx
import { MinervaStory, type MinervaHandle } from "minerva-core-ui/story";
import "minerva-core-ui/story.css";

const ref = useRef<MinervaHandle>(null);

<div style={{ height: 600 }}>
  <MinervaStory
    ref={ref}
    document="story/document.json" // URL, or the parsed object
    waypoint={2}                   // index, id, or title
    channelGroup="Immune Populations"
    onStateChange={(state) => console.log(state.activeWaypoint)}
  />
</div>;

await ref.current.whenReady();
await ref.current.setChannelVisibility("CD45", false);
await ref.current.setView({ bounds: { x0: 9000, y0: 9000, x1: 13000, y1: 12000 } });
```

- The component fills its parent, so give the parent a height (or pass a
  `className` / `style`).
- A different `document` loads a new story. Object documents are compared by
  content, so rebuilding an equal object each render keeps the story (a stable
  reference skips the comparison). `loadDocument` always loads, even the
  story already shown.
- The story is ready (`whenReady`, `onReady`) once its waypoints and channel
  groups are showing; images may still be opening, and camera moves wait for
  them.
- `waypoint`, `channelGroup` and `view` are applied when the story is ready
  and whenever they change. Readers can still navigate in between; follow along
  with `onStateChange`.
- React 18.2+ or 19 is a peer dependency. Everything else is bundled.
  The library build stubs SAM2 and palette optimization (`psudo`). The CDN
  bundle includes the author app, so a published story can switch to editing
  in place.
- Browser-only (WebGL): in Next.js, load it with
  `dynamic(() => import(…), { ssr: false })`.
- Viewer state lives in module-level stores, so use one Minerva view per page.
- It adds the DM Sans stylesheet from Google Fonts, like the CDN player.
- Stories with feature tables (waypoint cell classes) load DuckDB-Wasm from
  jsDelivr when needed.

To work on the component, run `pnpm dev` and open `/story.html` (CRC demo
story, or `/story.html?document=<url>`). The handle is `window.minerva` in the
console.

### CDN

```js
import { play } from "./bundle/minerva.js";

const story = play({
  documentUrl: "document.json",
  editable: true,
  root,
  waypoint: 2,
});
await story.whenReady();
await story.goToWaypoint("Introduction");
story.destroy();
```

### Commands (agents / MCP)

Every state change goes through a named command with a zod input schema
(`src/api/commands.ts`). `handle.listCommands()` returns
`{ name, description, inputSchema }` with a JSON Schema, which is the MCP
`tools/list` shape. `handle.execute(name, input)` never throws; it resolves to
`{ ok, state }` or `{ ok: false, code, error }`. Commands: `getState`,
`loadDocument`, `goToWaypoint`, `nextWaypoint`, `previousWaypoint`,
`setChannelGroup`, `setChannelVisibility`, `setView`, `resetView`. Coordinates
are image pixels.

## License

MIT. Made at the [Laboratory of Systems Pharmacology](https://labsyspharm.org), Harvard Medical School.
