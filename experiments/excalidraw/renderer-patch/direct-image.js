// Inserted into the pinned SDK module, where its existing helpers are in scope.
// Adapted from Excalidraw rendering logic; see LICENSE.excalidraw.
// Draw into the viewport canvas rather than a size-capped per-image canvas.
function muraDrawImageDirect(element, elementsMap, rc, context, renderConfig, appState) {
  const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
  context.save();
  context.translate((x1 + x2) / 2 + appState.scrollX, (y1 + y2) / 2 + appState.scrollY);
  context.rotate(element.angle);
  if (!isPendingImageElement(element, renderConfig)) {
    context.scale(element.scale[0], element.scale[1]);
  }
  context.translate(-element.width / 2, -element.height / 2);
  // Pending/error placeholders and SVG retain the SDK theme; decoded rasters do not.
  if (shouldResetImageFilter(element, renderConfig, appState)) context.filter = "none";
  drawElementOnCanvas(element, rc, context, renderConfig, appState);
  context.restore();
}
