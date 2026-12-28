"""JSON-lines bridge for libnest2d NFP / FirstFit via python-libnest2d.
All dimensions on the wire are millimetres, angles are CCW degrees.
"""
import json
import math
import sys
import time
from collections import defaultdict


def hull(points):
    """Monotone-chain convex hull, clockwise as required by Clipper."""
    pts = sorted(set(map(tuple, points)))
    def side(path):
        stack = []
        for x, y in path:
            while len(stack) >= 2:
                a, b = stack[-2:]
                if (b[0]-a[0])*(y-a[1]) > (b[1]-a[1])*(x-a[0]):
                    break
                stack.pop()
            stack.append((x, y))
        return stack[:-1]
    ring = side(pts) + side(reversed(pts))
    if len(ring) < 3:
        raise ValueError("The part is too small or degenerate for libnest2d.")
    return ring[::-1]


def rotate(points, degrees):
    theta = math.radians(degrees)
    c, s = math.cos(theta), math.sin(theta)
    return [(x*c-y*s, x*s+y*c) for x,y in points]


def bounds(ring):
    xs, ys = zip(*ring)
    return min(xs), min(ys), max(xs), max(ys)


def area(ring):
    return abs(sum(ax*by-ay*bx for (ax,ay),(bx,by) in zip(ring,ring[1:]+ring[:1])))*0.5


def angular_distance(x, y):
    return abs((x-y+180)%360-180)


def orientations(part, shape, width):
    rotations = part["rotations"]
    free = rotations["kind"] == "continuous"
    if free:
        candidates = {0,90,180,270}
        # Also test orientations parallel/perpendicular to convex hull edges.
        # Limit the initial search on high-resolution rounded parts.
        edges = list(zip(shape,shape[1:]+shape[:1]))
        edges.sort(key=lambda ab:math.dist(*ab), reverse=True)
        for (ax,ay),(bx,by) in edges[:32]:
            angle = -math.degrees(math.atan2(by-ay,bx-ax))
            candidates.update({angle%360,(angle+90)%360})
    else:
        candidates = rotations["degrees"]
    valid = []
    for angle in candidates:
        x0, y0, x1, y1 = bounds(rotate(shape, angle))
        if y1-y0 <= width+1e-8:
            valid.append((round(x1-x0, 9), angle%360))
    if not valid:
        raise ValueError(f"Part {part['id']} is wider than the material at all sampled legal rotations.")
    base = min(valid)[1]
    offsets = [0,90,180,270] if free else [a for _,a in valid]
    return base, [a if free else (a-base)%360 for a in offsets]


def prepare(job, width, clearance):
    group = []
    allowed = None
    longest = total = 0
    for part in job["parts"]:
        n = part["quantity"]
        if not n:
            continue
        shape = hull(part["outer"])
        base, offsets = orientations(part, shape, width)
        if allowed is None:
            allowed = offsets
        else:
            allowed = [a for a in allowed if any(angular_distance(a,b)<1e-8 for b in offsets)]
        rotated = rotate(shape, base)
        x0,y0,x1,y1 = bounds(rotated)
        longest = max(longest, math.hypot(x1-x0, y1-y0))
        total += n*(area(shape) + (x1-x0+y1-y0+clearance)*clearance)
        group.append((part, shape, base, rotated))
    if not group:
        raise ValueError("No active parts supplied to libnest2d.")
    # libnest2d takes one global rotation list. Pre-rotate each type to a
    # permitted angle, then use only offsets permitted by every part.
    offsets = sorted({round(a,9)%360 for a in allowed} | {0})
    length = min(100000, max(longest*1.2+2*clearance, 1.65*total / width))
    return group, offsets, length


def attempt(lib, group, allowed, length, width, clearance, deadline):
    # Keep internal integer arithmetic in a safe range and add a numerical
    # guard for rounding, integer rotation and the polygon offset operation.
    scale = max(1000,min(100000,int(5e8/max(length,width,1))))
    gap = math.ceil(clearance*scale) + 64
    items = []
    originals = []
    extra_height = 0
    for part, shape, base, rotated in group:
        raw = hull([(round(x*scale), round(y*scale)) for x,y in rotated])
        points = [lib.Point(x,y) for x,y in raw + raw[:1]]
        _, y0, _, y1 = bounds(raw)
        extra_height = max(extra_height, y1-y0+gap+8-math.floor(width*scale))
        for copy in range(part["quantity"]):
            items.append(lib.Item(points))
            originals.append((part, shape, copy, base))
    cfg = lib.NfpConfig()
    cfg.parallel = False
    cfg.explore_holes = False
    cfg.accuracy = 0.45
    cfg.rotations = [math.radians(a) for a in allowed]
    control = lib.NestControl()
    control.stop = lambda: time.monotonic() >= deadline
    box = lib.Box(math.ceil(length*scale)+gap+8, math.floor(width*scale)+extra_height)
    lib.nest(items, box, gap, cfg, control)
    bins = defaultdict(list)
    for item, (part, shape, copy, base) in zip(items, originals, strict=True):
        if item.binId() < 0:
            if time.monotonic() >= deadline:
                raise TimeoutError("libnest2d timed out before placing all copies. Increase the time limit.")
            raise ValueError(f"libnest2d could not place part {part['id']}. Check material width and clearance.")
        angle = (base + math.degrees(item.rotation()))%360
        if part["rotations"]["kind"] == "discrete":
            legal = min(part["rotations"]["degrees"], key=lambda a:angular_distance(angle,a))
            if angular_distance(legal, angle) > 1e-6:
                raise ValueError("libnest2d returned a forbidden rotation.")
            angle = legal
        t = item.translation()
        tx, ty = t.x()/scale, t.y()/scale
        x0, y0, x1, y1 = bounds(rotate(shape,angle))
        transform = dict(partId=part["id"], copyIndex=copy, xMm=tx, yMm=ty, angleDeg=angle)
        bins[item.binId()].append((transform, x0+tx, y0+ty, x1+tx, y1+ty))
    # Studio represents a single strip, libnest2d produces finite rectangular
    # bins. Concatenate any additional bins along X without moving their parts
    # relative to one another, leaving the required clearance between bins.
    placements = []
    right = 0.0
    for bin_id in sorted(bins):
        row = bins[bin_id]
        left = min(v[1] for v in row)
        low = min(v[2] for v in row)
        # The extra 8 integer units on an exact fit accommodate the
        # engine's integer truncation. Remove only that rounding slack.
        if max(v[4] for v in row)-low > width+16/scale:
            raise ValueError("libnest2d returned a layout wider than the material.")
        shift = right-left+(gap/scale if placements else 0)
        for p, _, _, _, top in row:
            p["xMm"] += shift
            p["yMm"] -= low + max(0.0, top-low-width)
            placements.append(p)
        right = max(v[3] for v in row)+shift
    if not 0 < right <= 100000:
        raise ValueError("libnest2d requires more than the Studio limit of 100000 mm.")
    return dict(placements=placements, usedLengthMm=right)


def solve(job):
    try:
        import pynest2d as lib
    except ImportError as error:
        raise RuntimeError("请用 local.cmd setup 重新配置 python-libnest2d。") from error
    settings = job["settings"]
    width = settings["materialWidthMm"]
    clearance = settings["clearanceMm"]
    budget = settings.get("timeLimitSeconds") or 30
    deadline = time.monotonic()+budget
    group, offsets, length = prepare(job,width,clearance)
    return attempt(lib,group,offsets,length,width,clearance,deadline)


if __name__ == "__main__":
    try:
        result = solve(json.loads(sys.stdin.buffer.readline()))
        print(json.dumps(result,allow_nan=False,separators=(",",":")), flush=True)
    except Exception as error:
        print(json.dumps({"error":str(error)}), flush=True)
