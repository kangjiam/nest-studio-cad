"""Sparrow Studio JSONL adapter to seanys/2D-Irregular-Packing-Algorithm."""

from functools import cached_property, lru_cache
import json
import math
import random
import sys
import time

import pyclipper as clip
from .bottom_left_fill import BottomLeftFill, GeoFunc

SCALE = 10_000_000
LIMIT = 100_000 * SCALE


def turn(a, b, c):
    return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])


def hull(points):
    # Strictly convex CCW vertices, starting at the lowest then leftmost.
    points = sorted(set(points))

    def half(seq):
        result = []
        for point in seq:
            while len(result) >= 2 and turn(result[-2], result[-1], point) <= 0:
                result.pop()
            result.append(point)
        return result[:-1]

    ring = half(points) + half(reversed(points))
    if len(ring) < 3:
        raise ValueError("A contour is too small at this solver's precision.")
    pivot = min(range(len(ring)), key=lambda i: (ring[i][1], ring[i][0]))
    return ring[pivot:] + ring[:pivot]


def convex_nfp(a, b):
    # Merge already angle-ordered convex edges in linear time.
    i = j = 0
    n, m = len(a), len(b)
    points = []
    while i < n or j < m:
        ax, ay = a[i % n]
        bx, by = b[j % m]
        points.append((ax+bx, ay+by))
        ex, ey = a[(i+1) % n]
        fx, fy = b[(j+1) % m]
        cross = (ex-ax)*(fy-by) - (ey-ay)*(fx-bx)
        take_a = i < n and (j == m or cross >= 0)
        take_b = j < m and (i == n or cross <= 0)
        i += take_a
        j += take_b
    return points


def cover(ring, convex, depth=0):
    """Tighten high-detail concave envelopes by cutting at their largest bays.

    No original vertex is discarded from the drawing. Only the obstacles
    supplied to BLF are conservative. Clip both halves in integer units.
    """
    area = abs(clip.Area(ring))
    if depth >= 2 or area > .965 * clip.Area(convex):
        return [convex]
    path = list(map(tuple, ring))
    if not clip.Orientation(path):
        path.reverse()
    indices = {p: i for i, p in enumerate(path)}
    score = 0
    pivot = None
    for p, q in zip(convex, convex[1:] + convex[:1]):
        start, end = indices[p], indices[q]
        if end <= start:
            end += len(path)
        for k in range(start+1, end):
            v = path[k % len(path)]
            d = turn(p, q, v)
            if d > score:
                score, pivot = d, v
    if pivot is None:
        return [convex]
    xmin, ymin = map(min, zip(*convex))
    xmax, ymax = map(max, zip(*convex))
    x, y = pivot
    cuts = []
    if xmin < x < xmax:
        cuts.append(((xmin, ymin, x, ymax), (x, ymin, xmax, ymax)))
    if ymin < y < ymax:
        cuts.append(((xmin, ymin, xmax, y), (xmin, y, xmax, ymax)))
    best = clip.Area(convex)
    pieces = []
    for boxes in cuts:
        tentative = []
        for x0, y0, x1, y1 in boxes:
            operation = clip.Pyclipper()
            operation.AddPath(path, clip.PT_SUBJECT, True)
            operation.AddPath([(x0,y0),(x1,y0),(x1,y1),(x0,y1)], clip.PT_CLIP, True)
            for piece in operation.Execute(clip.CT_INTERSECTION):
                if clip.Orientation(piece):
                    tentative.append((piece, hull(map(tuple, piece))))
        if not (2 <= len(tentative) <= 4):
            continue
        cost = sum(clip.Area(h) for _, h in tentative)
        if cost < best and sum(clip.Area(p) for p, _ in tentative) >= area*.999999:
            best, pieces = cost, tentative
    if not pieces:
        return [convex]
    if len(pieces) > 2:
        return [h for _, h in pieces]
    return [item for p, h in pieces for item in cover(p, h, depth+1)]


class Shape:
    def __init__(self, outer, angle, area):
        self.angle = angle
        s, c = math.sin(math.radians(angle)), math.cos(math.radians(angle))
        raw = [(x*c-y*s, x*s+y*c) for x, y in outer]
        self.x0, self.y0 = map(min, zip(*raw))
        self.w = max(x for x, _ in raw) - self.x0
        self.h = max(y for _, y in raw) - self.y0
        self.outer = outer
        self.area = area

    def prepare(self):
        if hasattr(self, "points"):
            return
        s, c = math.sin(math.radians(self.angle)), math.cos(math.radians(self.angle))
        self.points = tuple((round((x*c-y*s-self.x0)*SCALE), round((x*s+y*c-self.y0)*SCALE))
                            for x, y in self.outer)
        self.u, self.v = self.points[GeoFunc.checkTop(self.points)]
        self.pattern = [(self.u-x, self.v-y) for x, y in self.points]
        self.convex = hull(self.points)
        self.is_convex = len(self.convex) == len(self.points)
        self.exact_box = self.is_convex and len(self.points) == 4 and all(
            (x == xx or y == yy)
            for (x, y), (xx, yy) in zip(self.points, self.points[1:]+self.points[:1])
        ) and max(abs(self.w*SCALE-round(self.w*SCALE)), abs(self.h*SCALE-round(self.h*SCALE))) < 1e-4

    @cached_property
    def cover(self):
        return cover(self.points, self.convex)

    @cached_property
    def reflected_cover(self):
        return [hull((self.u-x, self.v-y) for x, y in piece) for piece in self.cover]


class NoFits:
    """Implement the upstream NFPAssistant.getDirectNFP extension point."""

    def __init__(self, clearance, deadline, largest_ring):
        self.gap = math.ceil(clearance*SCALE)
        self.deadline = deadline
        self.shapes = {}
        cache_size = max(2, min(4096, 450_000 // largest_ring))
        self.region = lru_cache(maxsize=cache_size)(self.make_region)

    def make_region(self, a, b):
        if not (a.is_convex and b.is_convex) and len(a.points)*len(b.points) <= 512:
            # A closed boundary sweep can leave spurious central holes. Reserve
            # the whole outside contour, as Studio does for holes in parts.
            paths = clip.MinkowskiSum(b.pattern, a.points, True)
            paths = [p for p in paths if clip.Orientation(p)]
            if len(paths) != 1:
                paths = [convex_nfp(a.convex, hull(b.pattern))]
        else:
            paths = [convex_nfp(u, v) for u in a.cover for v in b.reflected_cover]
            if len(paths) > 1:
                merge = clip.Pyclipper()
                merge.AddPaths(paths, clip.PT_SUBJECT, True)
                paths = [p for p in merge.Execute(clip.CT_UNION, clip.PFT_NONZERO) if clip.Orientation(p)]
        # Offset forbidden translations, never the original drawn shapes.
        delta = self.gap + (0 if a.exact_box and b.exact_box else 32)
        if delta:
            offset = clip.PyclipperOffset()
            offset.AddPaths(paths, clip.JT_SQUARE, clip.ET_CLOSEDPOLYGON)
            paths = [p for p in offset.Execute(delta) if clip.Orientation(p)]
        if not paths:
            raise ValueError("Could not construct a no-fit polygon for these shapes.")
        return paths

    def getDirectNFP(self, main, adjoin):
        if time.monotonic() >= self.deadline:
            raise TimeoutError
        a, b = self.shapes[id(main)], self.shapes[id(adjoin)]
        dx, dy = main[0][0]-a.points[0][0], main[0][1]-a.points[0][1]
        return [[(x+dx, y+dy) for x, y in p] for p in self.region(a, b)]


def choices(part, width, deadline):
    outer = part["outer"]
    area = abs(clip.Area([(round(x*SCALE), round(y*SCALE)) for x, y in outer]))
    rule = part["rotations"]
    if rule["kind"] == "discrete":
        angles = list(dict.fromkeys(rule["degrees"]))
    else:
        angles = list(range(0, 360, 15))
    shapes = []
    for angle in angles:
        if time.monotonic() >= deadline:
            raise ValueError("Time limit reached while evaluating allowed angles.")
        choice = Shape(outer, angle, area)
        if choice.h <= width + 1e-8 and choice.w <= LIMIT / SCALE + 1e-8:
            shapes.append(choice)
    if not shapes and rule["kind"] == "continuous":
        # A strip may only admit an angle between regular samples. A minimum
        # projected height occurs with some hull edge parallel to the X axis.
        points = hull(map(tuple, outer))
        for (x, y), (u, v) in zip(points, points[1:]+points[:1]):
            if time.monotonic() >= deadline:
                raise ValueError("Time limit reached while evaluating free rotation.")
            deg = -math.degrees(math.atan2(v-y, u-x)) % 360
            rad = math.radians(deg)
            s, c = math.sin(rad), math.cos(rad)
            projected = [x*s+y*c for x, y in points]
            if max(projected)-min(projected) <= width + 1e-8:
                choice = Shape(outer, deg, area)
                if choice.w <= LIMIT / SCALE + 1e-8:
                    shapes.append(choice)
                    break
    if not shapes:
        raise ValueError(f"Part {part['id']} cannot fit at the permitted angles.")
    return shapes


def solve(job):
    settings = job["settings"]
    width = float(settings["materialWidthMm"])
    clearance = float(settings["clearanceMm"])
    seconds = min(600, float(settings.get("timeLimitSeconds") or 15))
    if not (0 < width <= 100000 and 0 <= clearance <= 100000 and seconds > 0):
        raise ValueError("Invalid material settings.")
    deadline = time.monotonic() + max(.1, seconds if job.get("comparison") else seconds-.2)
    parts = job["parts"]
    count = sum(part["quantity"] for part in parts)
    if not (1 <= count <= 500):
        raise ValueError("Expected 1-500 demanded copies.")
    rng = random.Random(str(job.get("seed", "")))
    demand = []
    for part in parts:
        if not part["quantity"]:
            continue
        variants = choices(part, width, deadline)
        for copy in range(part["quantity"]):
            demand.append((part["id"], copy, variants))
    assistant = NoFits(clearance, deadline, max(len(p["outer"]) for p in parts))
    best = math.inf
    tried = set()
    for trial in range(12):
        if time.monotonic() >= deadline:
            break
        if trial % 3 == 0:
            order = sorted(demand, key=lambda item: -item[2][0].area)
        elif trial % 3 == 1:
            order = sorted(demand, key=lambda item: -max(item[2][0].w, item[2][0].h))
        else:
            order = sorted(demand, key=lambda item: -item[2][0].area * rng.uniform(.25, 2))
        selected = []
        for key, copy, variants in order:
            if trial == 0:
                shape = min(variants, key=lambda v: round(v.w, 8))
            elif trial == 1:
                shape = variants[0]
            elif trial == 2:
                shape = min(variants, key=lambda v: round(v.h, 8))
            else:
                shape = rng.choice(variants)
            selected.append((key, copy, shape))
        signature = tuple((key, shape.angle) for key, _, shape in selected)
        if signature in tried:
            continue
        tried.add(signature)
        for _, _, shape in selected:
            shape.prepare()
        polygons = [[list(pt) for pt in shape.points] for _, _, shape in selected]
        assistant.shapes = {id(poly): item[2] for poly, item in zip(polygons, selected)}
        try:
            # Four ticks preserve exact strip-height contacts in area-only
            # clipping. The extension is below Studio's 1e-6 mm tolerance.
            BottomLeftFill(round(width*SCALE)+4, polygons, limit=LIMIT+4, NFPAssistant=assistant)
        except TimeoutError:
            break
        except (ValueError, clip.ClipperException):
            continue
        length = 0.0
        placements = []
        for (key, index, shape), poly in zip(selected, polygons):
            x = (poly[0][0]-shape.points[0][0])/SCALE
            y = (poly[0][1]-shape.points[0][1])/SCALE
            # Undo the small IFR extension in the actual, unrounded geometry.
            y = max(0.0, min(y, width-shape.h))
            length = max(length, x + shape.w)
            placements.append(dict(partId=key, copyIndex=index, xMm=x-shape.x0,
                                   yMm=y-shape.y0, angleDeg=shape.angle))
        if length <= 100000+1e-8 and length < best - 1e-8:
            best = length
            yield {"usedLengthMm": min(length, 100000), "placements": placements}
    if not math.isfinite(best):
        raise ValueError("2D-Irregular-Packing-Algorithm could not finish a layout within the length and time limits.")


if __name__ == "__main__":
    try:
        for solution in solve(json.loads(sys.stdin.buffer.readline())):
            print(json.dumps(solution, separators=(",", ":"), allow_nan=False), flush=True)
    except Exception as exc:
        print(json.dumps({"error": str(exc) or "Invalid input to 2D-Irregular-Packing-Algorithm."}), flush=True)
