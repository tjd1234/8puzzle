#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["pyobjc-framework-IOBluetooth"]
# ///
"""The 8-puzzle animation from eightpuzzle.js, on a real PIXOO-MAX (Mac only).

Pair the display in System Settings > Bluetooth, close the Divoom phone app
(the display takes one connection at a time), then:

    uv run eightpuzzle_pixoo.py

It runs until you press Ctrl-C. To use plain python3 instead of uv, first do
python3 -m pip install pyobjc-framework-IOBluetooth

Like eightpuzzle.js it has three parts: the puzzle, the animation (which draws
into a 32 x 32 RGB framebuffer), and the display. The first two follow the
JavaScript closely, so see it for more about how they work.

It talks to the display through macOS's Bluetooth framework rather than the
/dev/cu.Pixoo-Max serial port, because that port can open and accept data even
when nothing is reaching the display.
"""

import argparse
import math
import random
import sys
import time

# These mean the same as in eightpuzzle.js, where they're explained.
settings = {
    "scramble_slide_millis": 180,
    "solve_slide_millis": 1000,
    "solve_pause_millis": 150,
    "ease_slides": True,
    "blend_slides": True,
    "dust": True,
    "dust_when_scrambling": False,
    "dust_grains": 4,
    "dust_min_distance": 1,
    "dust_max_distance": 2.5,
    "dust_millis": 1200,
    "dust_brightness": 0.5,
    "dust_tint": 0,
    "before_solving_millis": 1200,
    "admire_millis": 6000,
    "backs_fade_out_millis": 1000,
    "backs_fade_in_millis": 1000,
    "min_scramble_distance": 20,
    "max_scramble_distance": 26,
    "max_scramble_moves": 400,
}

#
# Part 1: the puzzle
#
# A position is a tuple of 9 numbers, read left to right and top to bottom;
# 1 to 8 are the tiles and 0 is the blank.
#

SOLVED = (1, 2, 3, 4, 5, 6, 7, 8, 0)
SIZE = 3


def make_neighbours():
    """The cells a tile in each cell can slide to."""
    result = []
    for i in range(9):
        row, col = divmod(i, SIZE)
        cells = []
        if row > 0:
            cells.append(i - SIZE)
        if row < SIZE - 1:
            cells.append(i + SIZE)
        if col > 0:
            cells.append(i - 1)
        if col < SIZE - 1:
            cells.append(i + 1)
        result.append(cells)
    return result


NEIGHBOURS = make_neighbours()


def slide(position, cell):
    """The position after the tile at `cell` slides into the blank."""
    result = list(position)
    result[position.index(0)] = position[cell]
    result[cell] = 0
    return tuple(result)


def make_distances():
    """The fewest moves from each reachable position to the solved one."""
    distances = {SOLVED: 0}
    frontier = [SOLVED]
    while frontier:
        next_frontier = []
        for position in frontier:
            for cell in NEIGHBOURS[position.index(0)]:
                new = slide(position, cell)
                if new not in distances:
                    distances[new] = distances[position] + 1
                    next_frontier.append(new)
        frontier = next_frontier
    return distances


def random_choice(items):
    return items[int(random.random() * len(items))]


def random_int_between(lo, hi):
    return lo + int(random.random() * (hi - lo + 1))


#
# Part 2: the animation, drawn into a 32 x 32 framebuffer
#
# The framebuffer is a bytearray of 3 bytes (red, green, blue) per pixel, row
# by row.
#

WIDTH = HEIGHT = 32
TILE_SIZE = 10
TILE_STEP = TILE_SIZE + 1  # 1-pixel gap between tiles
TILE_DIMMING = 0.3         # how bright a tile's back is, next to its digit

TILE_COLORS = [
    None,             # the blank
    (255, 60, 50),    # 1 red
    (255, 140, 0),    # 2 orange
    (255, 215, 0),    # 3 yellow
    (60, 220, 60),    # 4 green
    (0, 210, 210),    # 5 cyan
    (40, 110, 255),   # 6 blue
    (160, 80, 255),   # 7 purple
    (255, 80, 180),   # 8 pink
]

DIGITS = {
    1: ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    3: ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
    4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    6: ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
    7: ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
}
DIGIT_X = 3  # where the digit goes in its tile
DIGIT_Y = 2

DUST_GREY = (160, 160, 160)


def round_half_up(x):
    """Round as JavaScript does; Python's round() takes 0.5 to 0."""
    return math.floor(x + 0.5)


def sign(x):
    return (x > 0) - (x < 0)


def make_framebuffer():
    return bytearray(WIDTH * HEIGHT * 3)


def add_pixel(fb, x, y, color, weight):
    """Add `weight` (0 to 1) of a color to a pixel."""
    if 0 <= x < WIDTH and 0 <= y < HEIGHT:
        i = (y * WIDTH + x) * 3
        for k in range(3):
            fb[i + k] = min(255, fb[i + k] + round_half_up(color[k] * weight))


def add_soft_pixel(fb, x, y, color, weight):
    """Add a color at a point between pixels, shared among the four nearest."""
    left, top = math.floor(x), math.floor(y)
    fx, fy = x - left, y - top
    add_pixel(fb, left, top, color, weight * (1 - fx) * (1 - fy))
    add_pixel(fb, left + 1, top, color, weight * fx * (1 - fy))
    add_pixel(fb, left, top + 1, color, weight * (1 - fx) * fy)
    add_pixel(fb, left + 1, top + 1, color, weight * fx * fy)


def draw_tile(fb, tile, x, y, backing=1, weight=1):
    """Add a tile with its top-left corner at (x, y).

    `backing` (0 to 1) is how brightly its back is lit. Tiles never overlap
    anything lit, so adding is the same as drawing.
    """
    color = TILE_COLORS[tile]
    back = [round_half_up(c * TILE_DIMMING * backing) for c in color]
    ends = (0, TILE_SIZE - 1)
    for dy in range(TILE_SIZE):
        for dx in range(TILE_SIZE):
            row, col = dy - DIGIT_Y, dx - DIGIT_X
            if 0 <= row < 7 and 0 <= col < 5 and DIGITS[tile][row][col] == "#":
                add_pixel(fb, x + dx, y + dy, color, weight)
            elif not (dx in ends and dy in ends):  # corners stay unlit
                add_pixel(fb, x + dx, y + dy, back, weight)


def eased(progress):
    if not settings["ease_slides"]:
        return progress
    if progress < 0.5:
        return 4 * progress ** 3
    return 1 - (-2 * progress + 2) ** 3 / 2


def slid_pixels(progress):
    """How far a sliding tile has moved, to the nearest 1/16 pixel."""
    steps = 16 if settings["blend_slides"] else 1
    return round_half_up(eased(progress) * TILE_STEP * steps) / steps


def cell_xy(cell):
    row, col = divmod(cell, SIZE)
    return col * TILE_STEP, row * TILE_STEP


def draw_position(fb, position, move, backing):
    fb[:] = bytes(len(fb))
    for cell, tile in enumerate(position):
        if tile == 0:
            continue
        x, y = cell_xy(cell)
        if move is None or cell != move["from"]:
            draw_tile(fb, tile, x, y, backing)
            continue
        # a tile partway between two pixels is a blend of the two
        to_x, to_y = cell_xy(position.index(0))
        sx, sy = sign(to_x - x), sign(to_y - y)
        pixels = slid_pixels(move["progress"])
        whole = math.floor(pixels)
        part = pixels - whole
        draw_tile(fb, tile, x + sx * whole, y + sy * whole, backing, 1 - part)
        if part > 0:
            draw_tile(fb, tile, x + sx * (whole + 1), y + sy * (whole + 1), backing, part)


def make_dust(position, tile, start, cell, now):
    """A puff of dust for `tile`, which slid from `start` and landed in `cell`."""
    x, y = cell_xy(cell)
    x0, y0 = x - 1, y - 1  # the ring of pixels just outside the tile
    x1, y1 = x0 + TILE_SIZE + 1, y0 + TILE_SIZE + 1
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    start_x, start_y = cell_xy(start)
    mx, my = sign(x - start_x), sign(y - start_y)

    # half the dust takes the color of the tile that stopped this one, if any
    row, col = divmod(cell, SIZE)
    stop_col, stop_row = col + mx, row + my
    on_board = 0 <= stop_col < SIZE and 0 <= stop_row < SIZE
    stopper = position[stop_row * SIZE + stop_col] if on_board else tile
    tint = settings["dust_tint"]
    colors = [
        [round_half_up((1 - tint) * g + tint * c) for g, c in zip(DUST_GREY, TILE_COLORS[t])]
        for t in (tile, stopper)
    ]
    odd_one = random_int_between(0, 1)

    ring = [
        (px, py)
        for px in range(x0, x1 + 1)
        for py in range(y0, y1 + 1)
        if (px in (x0, x1) or py in (y0, y1)) and 0 <= px < WIDTH and 0 <= py < HEIGHT
    ]
    # start in the gap along the tile's leading edge, or at the two leading
    # corners if that gap is off the display
    lead_x = x1 if mx == 1 else x0
    lead_y = y1 if my == 1 else y0

    def near_lead(within):
        return [
            (px, py) for px, py in ring
            if (mx and abs(px - lead_x) <= within) or (my and abs(py - lead_y) <= within)
        ]

    starts = near_lead(0) or near_lead(2)
    grains = []
    count = settings["dust_grains"]
    for i in range(count):
        px, py = random_choice(starts)
        angle = math.atan2(py - cy, px - cx) + (random.random() - 0.5) * 0.8
        lo, hi = settings["dust_min_distance"], settings["dust_max_distance"]
        distance = lo + random.random() * (hi - lo)
        color = colors[odd_one] if i == count - 1 and i % 2 == 0 else colors[i % 2]
        grains.append((px, py, math.cos(angle) * distance, math.sin(angle) * distance, color))
    return {"start": now, "grains": grains}


def draw_dust(fb, puff, now):
    age = (now - puff["start"]) / settings["dust_millis"]
    if age >= 1:
        return
    drifted = math.sin(age * math.pi / 2)
    rise = min(1, age / 0.15)
    fade = min(1, (1 - age) / 0.85)
    brightness = settings["dust_brightness"] * math.sin(rise * math.pi / 2) * fade * fade
    for x, y, dx, dy, color in puff["grains"]:
        add_soft_pixel(fb, x + dx * drifted, y + dy * drifted, color, brightness)


class Animation:
    """Scrambling -> solving -> admiring -> ..., forever.

    Call update(now) with the time in milliseconds as often as you like; it
    returns True when the picture has changed and should be drawn again.
    """

    def __init__(self):
        self.distances = make_distances()
        self.position = SOLVED
        self.mode = "admiring"
        self.wait_until = 0
        self.move = None
        self.last_blank = -1  # sliding the tile here back would undo a move
        self.scramble_goal = 0
        self.scramble_moves = 0
        self.last_drawn = None
        self.admire_start = -math.inf
        self.backing = 1
        self.dust = []
        self.now = 0

    def distance(self):
        return self.distances[self.position]

    def start_move(self, cell, now, millis):
        self.move = {"from": cell, "start": now, "millis": millis, "progress": 0, "dusted": False}

    def next(self, now):
        """Pick the next move, or the next mode."""
        cells = NEIGHBOURS[self.position.index(0)]
        if self.mode == "scrambling":
            if (self.distance() >= self.scramble_goal
                    or self.scramble_moves >= settings["max_scramble_moves"]):
                self.mode = "solving"
                self.wait_until = now + settings["before_solving_millis"]
                return
            self.scramble_moves += 1
            cell = random_choice([c for c in cells if c != self.last_blank])
            self.start_move(cell, now, settings["scramble_slide_millis"])
        elif self.mode == "solving":
            if self.distance() == 0:
                self.mode = "admiring"
                self.admire_start = now
                self.wait_until = now + settings["admire_millis"]
                return
            closer = self.distance() - 1
            cell = random_choice(
                [c for c in cells if self.distances[slide(self.position, c)] == closer])
            self.start_move(cell, now, settings["solve_slide_millis"])
        else:
            self.mode = "scrambling"
            self.scramble_moves = 0
            self.scramble_goal = random_int_between(
                settings["min_scramble_distance"], settings["max_scramble_distance"])

    def update(self, now):
        move = self.move
        if move is not None:
            move["progress"] = min(1, (now - move["start"]) / move["millis"])
            # dust starts once the tile looks settled, just before it stops
            pixels_left = (1 - eased(move["progress"])) * TILE_STEP
            wants_dust = settings["dust" if self.mode == "solving" else "dust_when_scrambling"]
            if wants_dust and not move["dusted"] and pixels_left <= 0.25:
                move["dusted"] = True
                tile = self.position[move["from"]]
                blank = self.position.index(0)
                self.dust.append(make_dust(self.position, tile, move["from"], blank, now))
            if move["progress"] >= 1:
                self.last_blank = self.position.index(0)
                self.position = slide(self.position, move["from"])
                self.move = None
                if self.mode == "solving":
                    self.wait_until = now + settings["solve_pause_millis"]
        if self.move is None and now >= self.wait_until:
            self.next(now)

        # the backs of the tiles fade out as admiring starts, and in as it ends
        self.backing = 1
        if self.mode == "admiring":
            fading_out = 1 - (now - self.admire_start) / settings["backs_fade_out_millis"]
            fading_in = 1 - (self.wait_until - now) / settings["backs_fade_in_millis"]
            level = min(1, max(0, fading_out, fading_in))
            self.backing = round_half_up(20 * level) / 20

        self.now = now
        millis = settings["dust_millis"]
        self.dust = [puff for puff in self.dust if now - puff["start"] < millis]
        key = (
            self.position,
            self.move and (self.move["from"], slid_pixels(self.move["progress"])),
            self.backing,
            [math.floor(40 * (now - puff["start"]) / millis) for puff in self.dust],
        )
        changed = key != self.last_drawn
        self.last_drawn = key
        return changed

    def draw(self, fb):
        draw_position(fb, self.position, self.move, self.backing)
        for puff in self.dust:
            draw_dust(fb, puff, self.now)


#
# Part 3: the display
#
# The message format is from the reverse-engineered hass-divoom and go-divoom
# projects.
#

GET_STATUS = 0x46
SHOW_IMAGE = 0x44
SET_BRIGHTNESS = 0x74
RFCOMM_CHANNEL = 1


def make_command(command, args=b""):
    """Wrap a command as: 0x01, length, command, args, checksum, 0x02."""
    body = (len(args) + 3).to_bytes(2, "little") + bytes([command]) + args
    checksum = sum(body)
    return b"\x01" + body + checksum.to_bytes(2 if checksum < 0xFFFF else 4, "little") + b"\x02"


def encode_image(fb):
    """Encode a framebuffer as a palette plus bit-packed palette indices."""
    # a palette holds 256 colors; in the unlikely case there are more, drop
    # the lowest bits of the colors until they fit
    data = bytes(fb)
    drop = 0
    while True:
        pixels = [data[i:i + 3] for i in range(0, len(data), 3)]
        palette = list(dict.fromkeys(pixels))
        if len(palette) <= 256:
            break
        drop += 1
        data = bytes(c >> drop << drop for c in fb)
    index = {color: i for i, color in enumerate(palette)}
    bits = max(1, (len(palette) - 1).bit_length())
    packed = 0
    for i, pixel in enumerate(pixels):
        packed |= index[pixel] << (i * bits)
    frame = (
        b"\x00\x00\x03"  # frame time 0, 32 x 32 format
        + len(palette).to_bytes(2, "little")
        + b"".join(palette)
        + packed.to_bytes(len(pixels) * bits // 8, "little")
    )
    return b"\xaa" + (len(frame) + 3).to_bytes(2, "little") + frame


class PixooError(Exception):
    pass


def load_bluetooth():
    """Import the Mac's Bluetooth framework, and make the delegate class."""
    global IOBluetooth, NSDate, NSRunLoop, ChannelDelegate
    try:
        import IOBluetooth
        import objc
        from Foundation import NSDate, NSObject, NSRunLoop
    except ImportError:
        sys.exit(
            "This needs macOS and pyobjc-framework-IOBluetooth. Either run it with\n"
            "    uv run eightpuzzle_pixoo.py\n"
            "or first do\n"
            "    python3 -m pip install pyobjc-framework-IOBluetooth")

    class ChannelDelegate(NSObject):
        """Hears about what happens on the Bluetooth channel."""

        def init(self):
            self = objc.super(ChannelDelegate, self).init()
            self.status = None  # 0 once the channel has opened
            self.closed = False
            self.received = b""
            return self

        def rfcommChannelOpenComplete_status_(self, channel, status):
            self.status = status

        def rfcommChannelData_data_length_(self, channel, data, length):
            self.received += bytes(data[:length])

        def rfcommChannelClosed_(self, channel):
            self.closed = True


def run_loop(seconds, until=lambda: False):
    """Wait, letting Bluetooth events arrive; True if `until` became true."""
    end = time.monotonic() + seconds
    while not until():
        left = end - time.monotonic()
        if left <= 0:
            return False
        NSRunLoop.currentRunLoop().runUntilDate_(
            NSDate.dateWithTimeIntervalSinceNow_(min(left, 0.02)))
    return True


class Pixoo:
    def __init__(self, address=None):
        self.device = self.find(address)
        self.delegate = ChannelDelegate.alloc().init()
        self.channel = None
        try:
            if self.device.openConnection() != 0:
                raise PixooError("Couldn't connect to the display.")
            status, self.channel = self.device.openRFCOMMChannelAsync_withChannelID_delegate_(
                None, RFCOMM_CHANNEL, self.delegate)
            if status != 0:
                raise PixooError("Couldn't open a channel to the display.")
            run_loop(8, lambda: self.delegate.status is not None)
            if self.delegate.status != 0:
                raise PixooError("The display didn't accept the connection.")
            self.sync()
        except BaseException:
            self.close()
            raise

    @staticmethod
    def find(address):
        if address:
            return IOBluetooth.IOBluetoothDevice.deviceWithAddressString_(address)
        for device in IOBluetooth.IOBluetoothDevice.pairedDevices() or []:
            if (device.name() or "").lower().startswith("pixoo"):
                return device
        raise PixooError("No paired Pixoo found.")

    def send(self, message):
        size = self.channel.getMTU()
        for i in range(0, len(message), size):
            part = message[i:i + size]
            if self.delegate.closed or self.channel.writeSync_length_(part, len(part)) != 0:
                raise PixooError("Lost the connection to the display.")

    def sync(self):
        """Wait until the display has dealt with everything sent so far.

        It often ignores the first message after connecting, so ask for its
        status a few times.
        """
        self.delegate.received = b""
        for _ in range(4):
            self.send(make_command(GET_STATUS))
            if run_loop(1, lambda: self.delegate.received):
                return
        raise PixooError("The display did not reply.")

    def brightness(self, percent):
        self.send(make_command(SET_BRIGHTNESS, bytes([percent])))

    def show(self, fb):
        self.send(make_command(SHOW_IMAGE, b"\x00\x0a\x0a\x04" + encode_image(fb)))

    def close(self):
        if self.channel is not None:
            self.channel.closeChannel()
        self.device.closeConnection()
        run_loop(0.2)


def play(pixoo, animation, fps):
    """Show the animation until something goes wrong or Ctrl-C is pressed."""
    fb = make_framebuffer()
    animation.last_drawn = None  # so the first picture is always sent
    while True:
        start = time.monotonic()
        if animation.update(start * 1000):
            animation.draw(fb)
            pixoo.show(fb)
        run_loop(max(0, start + 1 / fps - time.monotonic()))


def main():
    parser = argparse.ArgumentParser(description="Show a constantly moving 8-puzzle on a PIXOO-MAX.")
    parser.add_argument("--address", help="Bluetooth address (default: the first paired Pixoo)")
    parser.add_argument("--brightness", type=int, choices=range(101), metavar="0-100",
                        help="set the display's brightness (default: leave it alone)")
    parser.add_argument("--fps", type=int, choices=range(1, 31), default=20, metavar="1-30",
                        help="most frames to send per second (default: 20)")
    args = parser.parse_args()

    load_bluetooth()
    animation = Animation()
    shown = False
    try:
        while True:
            pixoo = None
            try:
                pixoo = Pixoo(args.address)
                if args.brightness is not None:
                    pixoo.brightness(args.brightness)
                print("Connected. Press Ctrl-C to stop.", flush=True)
                shown = True
                play(pixoo, animation, args.fps)
            except PixooError as err:
                if not shown:  # it has never worked, so don't keep trying
                    sys.exit(f"{err}\nCheck that the display is on, paired with this Mac, "
                             "and that the Divoom app is closed.\n"
                             "If that doesn't help, turn the display off and on.")
                print(f"{err} Trying again in 5 seconds.", flush=True)
            finally:
                if pixoo is not None:
                    pixoo.close()
            time.sleep(5)
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
