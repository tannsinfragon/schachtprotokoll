export class SketchPad {
    constructor(canvas, onChange) {
        this.canvas = canvas;
        this.context = canvas.getContext('2d');
        this.onChange = onChange;
        this.strokes = [];
        this.redoStack = [];
        this.active = null;
        this.tool = 'pen';
        this.color = '#172434';
        this.grid = true;
        this.baseImage = null;
        this.bind();
        this.render();
    }

    bind() {
        this.canvas.addEventListener('pointerdown', event => this.start(event));
        this.canvas.addEventListener('pointermove', event => this.move(event));
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => this.canvas.addEventListener(type, event => this.stop(event)));
    }

    point(event) {
        const rect = this.canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) * this.canvas.width / rect.width, y: (event.clientY - rect.top) * this.canvas.height / rect.height };
    }

    start(event) {
        if (event.button !== undefined && event.button !== 0) return;
        this.canvas.setPointerCapture?.(event.pointerId);
        this.active = { tool: this.tool, color: this.color, width: this.tool === 'eraser' ? 32 : 4, points: [this.point(event)] };
        this.redoStack = [];
    }

    move(event) {
        if (!this.active) return;
        this.active.points.push(this.point(event));
        this.render(this.active);
    }

    stop() {
        if (!this.active) return;
        if (this.active.points.length === 1) this.active.points.push({ ...this.active.points[0], x: this.active.points[0].x + 0.1 });
        this.strokes.push(this.active);
        this.active = null;
        this.render();
        this.onChange?.();
    }

    drawGrid() {
        const ctx = this.context;
        ctx.save();
        ctx.strokeStyle = '#c7d1d8';
        ctx.lineWidth = 1;
        for (let x = 0; x <= this.canvas.width; x += 45) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.canvas.height); ctx.stroke();
        }
        for (let y = 0; y <= this.canvas.height; y += 45) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.canvas.width, y); ctx.stroke();
        }
        ctx.restore();
    }

    drawStroke(stroke) {
        if (!stroke?.points?.length) return;
        const ctx = this.context;
        ctx.save();
        ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        stroke.points.slice(1).forEach(point => ctx.lineTo(point.x, point.y));
        ctx.stroke();
        ctx.restore();
    }

    render(active = null) {
        this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if (this.grid) this.drawGrid();
        if (this.baseImage) this.context.drawImage(this.baseImage, 0, 0, this.canvas.width, this.canvas.height);
        this.strokes.forEach(stroke => this.drawStroke(stroke));
        if (active) this.drawStroke(active);
    }

    setTool(tool, color = this.color) { this.tool = tool; this.color = color; }
    setGrid(enabled) { this.grid = Boolean(enabled); this.render(); this.onChange?.(); }
    undo() { if (!this.strokes.length) return; this.redoStack.push(this.strokes.pop()); this.render(); this.onChange?.(); }
    redo() { if (!this.redoStack.length) return; this.strokes.push(this.redoStack.pop()); this.render(); this.onChange?.(); }
    clear() { this.strokes = []; this.redoStack = []; this.baseImage = null; this.render(); this.onChange?.(); }
    async load(data = {}) {
        this.strokes = structuredClone(data.strokes || []);
        this.grid = data.grid !== false;
        this.redoStack = [];
        this.baseImage = null;
        if (!this.strokes.length && data.image instanceof Blob && data.image.size) {
            const url = URL.createObjectURL(data.image);
            try {
                const image = new Image();
                await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
                this.baseImage = image;
            } catch (error) { console.warn('Importierte Skizze konnte nicht dargestellt werden:', error); }
            finally { URL.revokeObjectURL(url); }
        }
        this.render();
    }
    serialize() { return { strokes: structuredClone(this.strokes), grid: this.grid }; }
    toBlob() { return new Promise(resolve => this.canvas.toBlob(resolve, 'image/png')); }
}
