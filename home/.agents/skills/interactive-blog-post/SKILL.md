---
name: interactive-blog-post
description: >
  Use when creating, implementing, or reviewing interactive blog posts,
  visual essays, explorable explanations, educational simulations, or
  articles with embedded interactive visualizations. Covers animation
  performance, canvas rendering, touch interactions, accessibility,
  and reader-controlled experiences.
---

# Interactive Blog Posts

Build interactive explanations that are responsive, accessible,
performant, and give the reader control over their learning.

Apply these principles when building new posts and reviewing existing ones.

## 1. Give the reader control

- Avoid "on rails" animations that advance automatically.
- Let readers determine when things happen and how quickly.
- Prefer buttons, sliders, and direct manipulation.
- Make the relationship between an action and its effect obvious.
- Allow readers to repeat an experiment and return to its initial state.
- Ensure the surrounding prose remains readable at the reader's own pace.

## 2. Prefer browser-native animation

Use this preference order:

1. CSS transitions and animations.
2. Web Animations API (WAAPI).
3. `requestAnimationFrame` when genuinely necessary.

Avoid driving animations frame-by-frame with JavaScript when the browser
can handle them itself.

- JavaScript animation competes for time on the main thread.
- CSS and WAAPI can allow the browser to offload animation work to
  the compositor.
- Prefer animating `transform` and `opacity` where appropriate.
- Some browsers cap `requestAnimationFrame` below the display's native
  refresh rate.

Prefer HTML and SVG over canvas when they can adequately represent
the visualization.

## 3. Stop doing invisible work

Pause animations, simulations, and rendering when their widgets
are outside the viewport.

Use `IntersectionObserver`:

```js
const observer = new IntersectionObserver(([entry]) => {
	if (entry.isIntersecting) {
		resume()
	} else {
		pause()
	}
})

observer.observe(widget)
```

- Preserve simulation state when paused.
- Resume only if the reader had previously started the simulation.
- Avoid continuous rendering when nothing has changed.
- Clean up observers and animation loops when widgets are removed.

A long article with many visualizations should remain inexpensive
to scroll through.

## 4. Handle canvas correctly

When canvas is necessary, account for its rendering characteristics.

### Redraw immediately after resizing

Setting `canvas.width` or `canvas.height` clears the canvas and resets
its drawing context.

Redraw synchronously after resizing. Waiting for the next animation
frame can cause visible flashing during a window resize.

### Support high-DPI displays

Separate the canvas's CSS dimensions from its backing buffer dimensions.

```js
function resizeCanvas(canvas, width, height) {
	const dpr = window.devicePixelRatio || 1

	canvas.width = Math.round(width * dpr)
	canvas.height = Math.round(height * dpr)

	const ctx = canvas.getContext("2d")
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

	draw(ctx)
}
```

Control the displayed dimensions through CSS and use `ResizeObserver`
to detect changes to the available space.

### Handle changes in device pixel ratio

`window.devicePixelRatio` can change when the reader:

- Zooms the page.
- Moves the browser between monitors.
- Changes display scaling.

Use `matchMedia` to detect changes and register a fresh query each time.

```js
function watchPixelRatio() {
	const query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)

	query.addEventListener(
		"change",
		() => {
			resize()
			watchPixelRatio()
		},
		{ once: true },
	)
}

watchPixelRatio()
```

## 5. Prevent layout shift

Interactions should move only the elements that are intended to move.

- Reserve space for visualizations before they render.
- Keep widget dimensions stable across interaction states.
- Prevent changing labels, counters, and controls from shifting
  surrounding content.
- Use CSS `aspect-ratio` for responsive visualizations.

```css
.visualization {
	width: 100%;
	aspect-ratio: 16 / 9;
}
```

Readers should never lose their place in an article because they
interacted with a widget.

## 6. Design for touch

### Put controls below visuals

Place buttons, sliders, and other controls beneath the visualization
so mobile readers can interact without obscuring the result with
their hand.

### Preserve page scrolling

Never let an interactive widget trap the reader's scroll gesture.

This is especially important for edge-to-edge visualizations that
occupy most of a mobile viewport.

Choose `touch-action` deliberately:

```css
.horizontal-drag {
	touch-action: pan-y pinch-zoom;
}

button {
	touch-action: manipulation;
}
```

- Preserve vertical scrolling for horizontally draggable elements.
- Prevent accidental double-tap zoom on buttons.
- Avoid applying `touch-action: none` to entire widgets.
- Preserve browser zoom wherever possible.

### Capture pointers during dragging

Dragging should continue when a finger or cursor leaves the element.

```js
element.addEventListener("pointerdown", (event) => {
	element.setPointerCapture(event.pointerId)
})
```

Handle `pointerup`, `pointercancel`, and lost pointer capture so
interactions cannot become stuck.

## 7. Keep expensive computation off the main thread

Use Web Workers for computationally expensive simulations,
calculations, and data processing.

Consider `OffscreenCanvas` when expensive canvas rendering would
otherwise block the main thread.

The reader should always be able to scroll, interact with controls,
and continue reading while computation is happening.

## 8. Make visualizations accessible

- Never communicate meaning through color alone.
- Provide labels, shapes, patterns, or other redundant visual cues.
- Use semantic HTML and native controls where possible.
- Make controls keyboard accessible.
- Provide meaningful text explanations for visual information.
- Respect `prefers-reduced-motion`.
- Ensure interactive state is understandable to screen reader users.

### Test visual accessibility

Use Chrome DevTools' Rendering panel to emulate:

- Protanopia.
- Deuteranopia.
- Tritanopia.
- Achromatopsia.
- Reduced contrast.
- Blurred vision.

Use the DevTools command menu (`Cmd+Shift+P`) to quickly find
vision deficiency emulation settings.

Verify that the explanation still makes sense under these conditions.

### Test screen reader accessibility

- Inspect the browser's accessibility tree.
- Check accessible names, roles, values, and reading order.
- Use VoiceOver on macOS to hear how the article actually sounds.
- Verify that the reader can understand and operate each interactive
  component without seeing it.

## 9. Verify rendering performance

Use Chrome DevTools' Rendering panel.

### Paint flashing

Enable paint flashing to identify:

- Unexpected repaints.
- Widgets rendering while idle.
- Excessive repaint regions.
- Unrelated elements repainting during interaction.

Investigate unnecessary work before reaching for optimizations.

### Frame rendering statistics

Use the FPS counter as a diagnostic aid.

Be aware that having DevTools open can itself reduce frame rates,
particularly for DOM-heavy visualizations. Verify perceived performance
with DevTools closed as well.

## Before finishing

Test the article in a real browser. Do not rely exclusively on
reading the implementation.

### Interaction

- [ ] Readers control the pace of the explanation.
- [ ] Controls have immediate, understandable effects.
- [ ] Experiments can be repeated or reset.
- [ ] Interactions do not cause unintended layout shifts.

### Mobile

- [ ] Controls are below their corresponding visuals.
- [ ] The entire article can be scrolled naturally.
- [ ] Repeated button taps do not trigger accidental zoom.
- [ ] Dragging continues when the pointer leaves the target.
- [ ] Visualizations fit narrow screens.

### Rendering

- [ ] Animations use native browser APIs where appropriate.
- [ ] Offscreen widgets stop doing unnecessary work.
- [ ] Idle visualizations do not continuously repaint.
- [ ] Canvas rendering is sharp on high-DPI displays.
- [ ] Resizing does not cause flashing.
- [ ] Browser zoom and pixel ratio changes are handled.
- [ ] Heavy computation does not block interaction.

### Accessibility

- [ ] Color is never the sole carrier of meaning.
- [ ] Controls work with a keyboard.
- [ ] Reduced motion preferences are respected.
- [ ] The accessibility tree is meaningful.
- [ ] Visual explanations have accessible equivalents.

Report which checks were performed, which failed, and which
could not be verified.

## References

- [Sam Rose's original thread](https://x.com/samwho/status/2138314134546440269)
- [Sam Rose's visual essays](https://samwho.dev/)
- [Web Animation Performance Tier List](https://motion.dev/magazine/web-animation-performance-tier-list)
- [The Expensive Main Thread](https://kciter.so/posts/the-expensive-main-thread/en/)
- [Intersection Observer API](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API)
- [Web Workers API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API)
- [OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas)
- [Touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action)
