import type { Layer } from "@deck.gl/core";
import { MaskExtension } from "@deck.gl/extensions";
import { BitmapLayer } from "@hms-dbmi/viv";

// Viv's BitmapLayer (packed RGB, e.g. H&E) creates its tiles with
// `extensions: []`, dropping the lens's MaskExtension while `maskId` still
// arrives. Put it back. Imported for the side effect.
const MASK_EXTENSIONS = [new MaskExtension()];

type VivBitmapThis = { props: { maskId?: string; extensions?: unknown[] } };

const proto = BitmapLayer.prototype as unknown as {
  renderLayers: (this: VivBitmapThis) => Layer | null;
};
const vivRenderLayers = proto.renderLayers;
proto.renderLayers = function () {
  const layer = vivRenderLayers.call(this);
  if (!layer || !this.props.maskId || this.props.extensions?.length) {
    return layer;
  }
  return layer.clone({ extensions: MASK_EXTENSIONS } as never);
};
