export class SketchPad {
    constructor(canvas, onChange) {
        this.canvas = canvas;
        this.context = canvas.getContext('2d');
        // Striche (und ein importiertes Altbild) liegen auf einer eigenen Ebene. Der Radierer
        // (destination-out) wirkt nur dort; Weiss und Raster setzt render() darunter wieder zusammen.
        this.layer = document.createElement('canvas');
        this.layer.width = canvas.width;
        this.layer.height = canvas.height;
        this.layerContext = this.layer.getContext('2d');
        this.onChange = onChange;
        this.revision = 0;
        this.savedRevision = 0;
        this.strokes = [];
        this.redoStack = [];
        this.active = null;
        this.tool = 'pen';
        this.color = '#000000';
        this.grid = true;
        this.baseImage = null;
        this.bind();
        this.render();
    }

    bind() {
        this.canvas.addEventListener('pointerdown', event => this.start(event));
        this.canvas.addEventListener('pointermove', event => this.move(event));
        ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(type => this.canvas.addEventListener(type, event => this.stop(event)));
    }

    point(event) {
        const rect = this.canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) * this.canvas.width / rect.width, y: (event.clientY - rect.top) * this.canvas.height / rect.height };
    }

    start(event) {
        if (this.active || (event.button !== undefined && event.button !== 0)) return;
        // Eine zweite Berührung darf einen laufenden Stiftstrich weder ersetzen noch abschliessen.
        this.pointerId = event.pointerId;
        // Wirft bei bereits beendeten Zeigern (z. B. sehr kurzes Tippen); gezeichnet wird trotzdem.
        try { this.canvas.setPointerCapture?.(event.pointerId); } catch { /* ohne Capture weiter */ }
        this.active = { tool: this.tool, color: this.color, width: this.tool === 'eraser' ? 32 : 4, points: [this.point(event)] };
        this.redoStack = [];
    }

    move(event) {
        if (!this.active || event.pointerId !== this.pointerId) return;
        this.active.points.push(this.point(event));
        this.render(this.active);
    }

    stop(event) {
        if (!this.active || event.pointerId !== this.pointerId) return;
        if (this.active.points.length === 1) this.active.points.push({ ...this.active.points[0], x: this.active.points[0].x + 0.1 });
        this.strokes.push(this.active);
        this.active = null;
        this.render();
        this.changed();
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
        const ctx = this.layerContext;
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
        const { width, height } = this.canvas;
        this.layerContext.clearRect(0, 0, width, height);
        if (this.baseImage) this.layerContext.drawImage(this.baseImage, 0, 0, width, height);
        this.strokes.forEach(stroke => this.drawStroke(stroke));
        if (active) this.drawStroke(active);
        this.context.fillStyle = '#fff';
        this.context.fillRect(0, 0, width, height);
        if (this.grid) this.drawGrid();
        this.context.drawImage(this.layer, 0, 0);
    }

    // Passt die Zeichenfläche im Format der Leinwand (3:2) in den Container ein, damit die Skizze ohne
    // Scrollen vollständig sichtbar ist. Die interne Auflösung bleibt, gespeicherte Striche passen weiter.
    fitInto(container) {
        const fit = () => {
            const { clientWidth, clientHeight } = container;
            if (!clientWidth || !clientHeight) return;
            const ratio = this.canvas.width / this.canvas.height;
            const width = Math.floor(Math.min(clientWidth, clientHeight * ratio));
            this.canvas.style.width = `${width}px`;
            this.canvas.style.height = `${Math.floor(width / ratio)}px`;
        };
        new ResizeObserver(fit).observe(container);
        fit();
    }

    setTool(tool, color = this.color) { this.tool = tool; this.color = color; }
    changed() { this.revision++; this.onChange?.(); }
    setGrid(enabled) { this.grid = Boolean(enabled); this.render(); this.changed(); }
    undo() { if (!this.strokes.length) return; this.redoStack.push(this.strokes.pop()); this.render(); this.changed(); }
    redo() { if (!this.redoStack.length) return; this.strokes.push(this.redoStack.pop()); this.render(); this.changed(); }
    clear() { this.strokes = []; this.redoStack = []; this.baseImage = null; this.render(); this.changed(); }
    async load(data = {}) {
        this.active = null;
        this.savedRevision = ++this.revision;
        this.strokes = structuredClone(data.strokes || []);
        // Importierte Striche ohne Vorschaubild beim nächsten Speichern einmal rendern.
        if (this.strokes.length && !data.image) this.revision++;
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
