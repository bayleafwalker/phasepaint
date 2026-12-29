"""Desktop camera and sparse backing brush. Tk is optional for batch users."""
import json
import tkinter as tk
from pathlib import Path
from tkinter import colorchooser, filedialog, messagebox, ttk

import numpy as np
from PIL import Image, ImageTk


class Desk:
    def __init__(self, root, stage):
        self.root, self.stage = root, stage
        root.title("Phasepaint   /   Camera     ·     " + stage.folder.name)
        root.geometry("1080x680")
        root.minsize(760, 600)
        root.protocol("WM_DELETE_WINDOW", self.close)
        self.undo_stack, self.track = [], []
        self.pending = self.playing = self.dirty = False
        self.timer = None
        self.focus = [stage.w//2, stage.h//2]
        self.color = "#ffba62"
        self.controls = {}
        self.weather = tk.StringVar(value="clear")
        self.highlight = tk.BooleanVar()
        self.status, self.cursor = tk.StringVar(), tk.StringVar()
        sidebar = ttk.Frame(root, padding=14)
        sidebar.pack(side="right", fill="y")
        ttk.Label(sidebar, text="CAMERA   /   01", font=("TkDefaultFont", 12, "bold")).pack(anchor="w")
        for key, lo, hi, initial in [
            ("camera", -stage.radius, stage.radius, 0), ("zoom", 1, 8, 1),
            ("sample", 0, 239, 0), ("sway", -1, 11, -1), ("turn", -1, 11, -1)
        ]:
            value = self.controls[key] = tk.IntVar(value=initial)
            row = ttk.Frame(sidebar)
            row.pack(fill="x")
            ttk.Label(row, text=key.title(), width=8).pack(side="left")
            tk.Scale(row, from_=lo, to=hi, variable=value, orient="horizontal",
                     length=180, command=self.schedule, highlightthickness=0).pack(side="left")
        ttk.Label(sidebar, text="−1 follows the sample clock").pack(anchor="w")
        weather = ttk.Combobox(sidebar, values=("still", "clear", "snow", "rain", "cloud"),
                               state="readonly", textvariable=self.weather)
        weather.pack(fill="x", pady=6)
        weather.bind("<<ComboboxSelected>>", self.schedule)
        self.buttons(sidebar, ("Play / hold", self.toggle), ("Centre", self.centre))
        ttk.Separator(sidebar).pack(fill="x", pady=8)
        ttk.Label(sidebar, text="BACKING   /   02", font=("TkDefaultFont", 12, "bold")).pack(anchor="w")
        ttk.Checkbutton(sidebar, text="Tint revealed paint", variable=self.highlight,
                        command=self.schedule).pack(anchor="w")
        self.swatch = tk.Button(sidebar, text="Brush colour", bg=self.color, command=self.pick)
        self.swatch.pack(fill="x")
        self.buttons(sidebar, ("Fill gaps", self.fill), ("Undo", self.undo), ("Save", self.save))
        ttk.Label(sidebar, text="Drag to paint exposed backing\nRight-click to sample · Shift-click to aim").pack(anchor="w")
        ttk.Separator(sidebar).pack(fill="x", pady=8)
        self.count = tk.StringVar(value="0 frames")
        ttk.Label(sidebar, textvariable=self.count).pack(anchor="w")
        self.buttons(sidebar, ("Append", self.append), ("Pop", self.pop), ("Save take", self.take))
        ttk.Label(root, textvariable=self.cursor, padding=8).pack(side="bottom", fill="x")
        ttk.Label(root, textvariable=self.status, padding=8).pack(side="bottom", fill="x")
        self.canvas = tk.Canvas(root, bg="#131923", highlightthickness=0, cursor="crosshair")
        self.canvas.pack(fill="both", expand=True)
        for event, handler in [("<Configure>", self.schedule), ("<Motion>", self.inspect),
                               ("<Button-3>", self.sample), ("<Shift-Button-1>", self.aim),
                               ("<Button-1>", self.start), ("<B1-Motion>", self.drag)]:
            self.canvas.bind(event, handler)
        root.bind("<Control-z>", self.undo)
        root.bind("<Control-s>", self.save)
        for key, step in [("<Left>", -1), ("<Right>", 1)]:
            root.bind(key, lambda event, n=step: self.pan(n))
        self.view = None
        self.last = None
        self.schedule()

    def buttons(self, parent, *items):
        row = ttk.Frame(parent)
        row.pack(fill="x", pady=3)
        for label, fn in items:
            ttk.Button(row, text=label, command=fn, width=9).pack(side="left", expand=True, fill="x")

    def state(self):
        return dict(weather=self.weather.get(), focus=self.focus.copy(),
                    **{k: v.get() for k, v in self.controls.items()
                       if k not in ("turn", "sway") or v.get() >= 0})

    def schedule(self, *_):
        if not self.pending:
            self.pending = True
            self.root.after_idle(self.draw)

    def draw(self):
        self.pending = False
        s, c = self.stage, self.canvas
        view = self.view = s.frame(**self.state())
        pixels = view.pixels()
        if self.highlight.get():
            active = (view.owner == 0) & (view.provenance >= 2)
            mask = active[np.ix_(view.ys, view.xs)]
            pixels[mask] = pixels[mask]//2 + [0, 110, 86]
        w, h = c.winfo_width(), c.winfo_height()
        scale = min(w/s.w, h/s.h)
        a, b = max(1, int(scale*s.w)), max(1, int(scale*s.h))
        self.rect = ((w-a)//2, (h-b)//2, a, b)
        self.photo = ImageTk.PhotoImage(Image.fromarray(pixels).resize((a, b), Image.Resampling.NEAREST))
        c.delete("all")
        c.create_image(*self.rect[:2], anchor="nw", image=self.photo)
        n = view.holes[np.ix_(view.ys, view.xs)].sum()
        self.status.set(f"{n} pink pixels in view    /    {s.missing().sum()} missing across all views"
                        + ("    ·    Unsaved" if self.dirty else ""))

    def point(self, event):
        if self.view is None:
            return
        left, top, w, h = self.rect
        x, y = event.x-left, event.y-top
        if 0 <= x < w and 0 <= y < h:
            return ((2*x+1)*self.stage.w//(2*w), (2*y+1)*self.stage.h//(2*h))

    def inspect(self, event):
        pt = self.point(event)
        self.cursor.set(self.view.inspect(*pt) if pt else "")

    def aim(self, event):
        self.last = None
        if pt := self.point(event):
            self.focus = [int(self.view.xs[pt[0]]), int(self.view.ys[pt[1]])]
            self.schedule()

    def pick(self):
        color = colorchooser.askcolor(self.color)[1]
        if color:
            self.color = color
            self.swatch.configure(bg=color)

    def sample(self, event):
        if pt := self.point(event):
            self.color = "#" + bytes(self.view.rgb[self.view.ys[pt[1]], self.view.xs[pt[0]]]).hex()
            self.swatch.configure(bg=self.color)

    def remember(self, yy, xx):
        s = self.stage
        self.undo_stack.append((yy, xx, s.back[yy, xx].copy(), s.provenance[yy, xx].copy()))
        del self.undo_stack[:-40]
        self.dirty = True

    def start(self, event):
        if self.playing:
            self.toggle()
        self.last = self.point(event)
        self.drag(event)

    def drag(self, event):
        pt = self.point(event)
        if not pt or not self.last:
            return
        s, v = self.stage, self.view
        n = max(abs(a-b) for a, b in zip(self.last, pt))+1
        x, y = np.rint(np.linspace(self.last, pt, n)).astype(int).T
        self.last = pt
        x, y = v.xs[x], v.ys[y]
        ok = (v.owner[y, x] == 0) & (v.provenance[y, x] != 1)
        if ok.any():
            xx, yy = v.rear_x[x[ok]]+s.pad, y[ok]
            self.remember(yy, xx)
            s.back[yy, xx] = list(bytes.fromhex(self.color[1:]))
            s.provenance[yy, xx] = 3
            self.schedule()

    def fill(self):
        yy, xx = np.nonzero(self.stage.missing())
        if len(yy):
            self.remember(yy, xx)
            self.stage.fill()
            self.schedule()

    def undo(self, *_):
        if self.undo_stack:
            y, x, rgb, tags = self.undo_stack.pop()
            self.stage.back[y, x], self.stage.provenance[y, x] = rgb, tags
            self.dirty = True
            self.schedule()

    def save(self, *_):
        self.stage.save()
        self.dirty = False
        self.schedule()

    def pan(self, step):
        camera = self.controls["camera"]
        camera.set(max(-self.stage.radius, min(self.stage.radius, camera.get()+step)))
        self.schedule()

    def centre(self):
        self.controls["camera"].set(0)
        self.controls["zoom"].set(1)
        self.focus = [self.stage.w//2, self.stage.h//2]
        self.schedule()

    def toggle(self):
        self.playing = not self.playing
        if self.playing:
            self.tick()
        elif self.timer is not None:
            self.root.after_cancel(self.timer)
            self.timer = None

    def tick(self):
        if self.playing:
            value = self.controls["sample"]
            value.set((value.get()+1) % 240)
            self.schedule()
            self.timer = self.root.after(83, self.tick)

    def append(self):
        limit = min(4096, 64000000 // (self.stage.w*self.stage.h))
        if len(self.track) >= limit:
            self.count.set(f"{limit} frames · take full")
        else:
            self.track.append(self.state())
            self.count.set(f"{len(self.track)} frames · unsaved take")

    def pop(self):
        if self.track:
            self.track.pop()
            self.count.set(f"{len(self.track)} frames" + (" · unsaved take" if self.track else ""))

    def take(self):
        if self.track:
            path = filedialog.asksaveasfilename(defaultextension=".json", initialfile="pan.json")
            if path:
                target = Path(path).resolve()
                if target.parent == self.stage.folder.resolve() and target.name in (
                    "maps.json", "spatial.json", "backing.json"
                ):
                    messagebox.showerror("Choose another file", "That file belongs to this project.")
                    return
                with open(path, "w") as out:
                    json.dump(self.track, out, indent=2)
                self.count.set(f"{len(self.track)} frames · saved")

    def close(self):
        if self.dirty or "unsaved" in self.count.get():
            if not messagebox.askyesno("Leave camera", "Discard unsaved edits?"):
                return
        self.root.destroy()


def edit(stage):
    root = tk.Tk()
    Desk(root, stage)
    root.mainloop()
