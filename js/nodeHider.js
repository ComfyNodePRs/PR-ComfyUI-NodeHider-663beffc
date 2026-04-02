import { app } from "../../scripts/app.js";

const NODE_TITLE_HEIGHT = LiteGraph?.NODE_TITLE_HEIGHT ?? 30;
const SPOILER_PADDING = 3;
const PATTERN_SIZE = 40;
const PATTERN_LINE_WIDTH = 10;

let spoilerPattern = null;

/**
 * Checks if the given mouse position (in graph coordinates) is within the node bounds.
 * Used as a fallback when DOM widgets intercept mouse events and `node_over` becomes unreliable.
 */
function isMouseOverNode(mousePos, node) {
    if (!mousePos) return false;
    const [mx, my] = mousePos;
    const [nx, ny] = node.pos;
    const [nw, nh] = node.size;
    return mx >= nx && mx <= nx + nw && my >= ny && my <= ny + nh;
}

/**
 * Creates (or returns cached) a diagonal-stripe pattern used for the spoiler overlay.
 */
function createSpoilerPattern(ctx) {
    if (spoilerPattern) return spoilerPattern;

    const c = document.createElement("canvas");
    c.width = PATTERN_SIZE;
    c.height = PATTERN_SIZE;
    const cx = c.getContext("2d");

    cx.fillStyle = "#1e1e1e";
    cx.fillRect(0, 0, PATTERN_SIZE, PATTERN_SIZE);
    cx.strokeStyle = "#2a2a2a";
    cx.lineWidth = PATTERN_LINE_WIDTH;
    cx.beginPath();
    cx.moveTo(-10, 50); cx.lineTo(50, -10);
    cx.moveTo(-10, 10); cx.lineTo(10, -10);
    cx.moveTo(30, 50); cx.lineTo(50, 30);
    cx.stroke();

    spoilerPattern = ctx.createPattern(c, "repeat");
    return spoilerPattern;
}

/**
 * Hides DOM-based widget elements by setting CSS opacity and pointer-events.
 */
function hideDomWidgets(widgets, hidden) {
    if (!widgets) return;
    for (const w of widgets) {
        const el = w.element ?? w.inputEl ?? w.textareaEl ?? w.options?.element;
        if (el?.style) {
            el.style.opacity = hidden ? "0" : "1";
            el.style.pointerEvents = hidden ? "none" : "auto";
        }
    }
}

/**
 * Identifies canvas-drawn image preview widgets and temporarily replaces their
 * `drawWidget` method with a no-op to prevent image/video rendering on the canvas.
 * Returns a restore function.
 */
function suppressCanvasPreviews(widgets, suppressed) {
    if (!widgets || !suppressed) return () => {};

    const saved = [];
    for (const w of widgets) {
        const isImagePreview =
            w.name === "$$canvas-image-preview" ||
            w.type === "image-preview" ||
            typeof w.renderPreview === "function";

        if (isImagePreview && typeof w.drawWidget === "function") {
            saved.push({ widget: w, original: w.drawWidget });
            w.drawWidget = () => {};
        }
    }

    return () => {
        for (const { widget, original } of saved) {
            widget.drawWidget = original;
        }
    };
}

/**
 * Draws the spoiler overlay on top of the node.
 * LiteGraph has already translated the context so (0, 0) is the node's top-left corner.
 */
function drawSpoilerOverlay(node, ctx) {
    const [w, h] = node.size;
    const th = NODE_TITLE_HEIGHT;
    const pad = SPOILER_PADDING;

    ctx.save();

    // Background pattern
    ctx.fillStyle = createSpoilerPattern(ctx);
    ctx.beginPath();
    if (ctx.roundRect) {
        ctx.roundRect(-pad, -th - pad, w + pad * 2, h + th + pad * 2, 8);
    } else {
        ctx.rect(-pad, -th - pad, w + pad * 2, h + th + pad * 2);
    }
    ctx.fill();

    // Border
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#000000";
    ctx.stroke();

    // Text labels
    const centerY = (h - th) / 2;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px Arial";
    ctx.fillText("SPOILER", w / 2, centerY - 10);

    ctx.fillStyle = "#aaaaaa";
    ctx.font = "12px Arial";
    ctx.fillText("Hover to reveal", w / 2, centerY + 15);

    ctx.restore();
}

app.registerExtension({
    name: "Comfy.UniversalSpoiler",

    /**
     * Adds the spoiler toggle to every node's context menu.
     */
    beforeRegisterNodeDef(nodeType, nodeData, app) {
        const origGetExtraMenuOptions = nodeType.prototype.getExtraMenuOptions;

        nodeType.prototype.getExtraMenuOptions = function (canvas, options) {
            origGetExtraMenuOptions?.apply(this, arguments);

            const isHidden = !!this.properties?.spoiler_hidden;
            options.push({
                content: isHidden ? "🔓 Remove spoiler" : "🔒 Add spoiler",
                callback: () => {
                    this.properties = this.properties || {};
                    this.properties.spoiler_hidden = !this.properties.spoiler_hidden;
                    canvas?.setDirty(true, true);
                },
            });
        };
    },

    /**
     * Overrides the canvas drawNode method to inject spoiler behavior.
     */
    setup() {
        const origDrawNode = app.canvas.drawNode;

        app.canvas.drawNode = function (node, ctx) {
            const isHidden = !!node.properties?.spoiler_hidden;
            const isHovered =
                this.node_over === node || isMouseOverNode(this.graph_mouse, node);
            const shouldHide = isHidden && !isHovered;

            // Hide DOM widget elements
            hideDomWidgets(node.widgets, shouldHide);

            // Suppress canvas-drawn image/video previews
            const restorePreviews = suppressCanvasPreviews(node.widgets, shouldHide);

            // Draw the original node (ports, slots, widgets, etc.)
            origDrawNode.apply(this, arguments);

            // Restore canvas previews
            restorePreviews();

            // Draw spoiler overlay on top
            if (shouldHide) {
                drawSpoilerOverlay(node, ctx);
            }
        };
    },

    /**
     * Triggers a canvas redraw when the mouse enters or leaves a spoiler-hidden node.
     */
    nodeCreated(node) {
        const origOnMouseEnter = node.onMouseEnter;
        node.onMouseEnter = function (...args) {
            origOnMouseEnter?.apply(this, args);
            if (this.properties?.spoiler_hidden) app.canvas.setDirty(true, false);
        };

        const origOnMouseLeave = node.onMouseLeave;
        node.onMouseLeave = function (...args) {
            origOnMouseLeave?.apply(this, args);
            if (this.properties?.spoiler_hidden) app.canvas.setDirty(true, false);
        };
    },
});
