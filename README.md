# 8-puzzle

[See it running here.](https://tjd1234.github.io/8puzzle/)

<img src="images/solve.gif" width="408" alt="The 8-puzzle being solved, one sliding tile at a time">

A constantly moving 8-puzzle, drawn on a 32 x 32 grid of pixels that look like
the LEDs of a PIXOO-MAX display. It runs forever in three modes:

- **scrambling**: random tiles slide into the blank, never undoing the last
  move, until the puzzle is 20 to 26 moves from solved
- **solving**: tiles slowly slide back to the solved position, by a shortest
  possible route
- **admiring**: the solved puzzle stays still for a few seconds while the
  backs of the tiles fade away, leaving just the digits on black; they fade
  back in just before scrambling starts again

<p>
  <img src="images/scrambled.png" width="250" alt="The scrambled puzzle">
  <img src="images/solving.png" width="250" alt="A tile sliding while the puzzle is being solved">
  <img src="images/solved.png" width="250" alt="The solved puzzle, with just the digits lit">
</p>

To run it, open `index.html` in a browser. It's plain JavaScript with no build
step, so it can be put on any web server (e.g. GitHub Pages) as is.

## How it works

`eightpuzzle.js` has three parts:

1. **The puzzle.** When the page loads, a breadth-first search from the solved
   position finds the fewest moves to solve each of the 181,440 reachable
   positions (it takes a fraction of a second). Solving moves to any
   neighbouring position one move closer, so every solve is as short as
   possible; scrambling continues until the puzzle is far enough away.
2. **The animation.** The scrambling/solving/admiring cycle, which draws each
   frame into a 32 x 32 RGB framebuffer (3 bytes per pixel, row by row). Tiles
   are 10 x 10 pixels with 1-pixel gaps, and slide one whole pixel at a time,
   as they would on the real display.
3. **The display.** Shows the framebuffer on a canvas, each pixel drawn as a
   square LED.

Speeds, pauses, and how far to scramble are in `settings` at the top of
`eightpuzzle.js`.

## Running it on a real PIXOO-MAX

`eightpuzzle_pixoo.py` is a Python version that shows the same animation on a
real PIXOO-MAX over Bluetooth. It needs a Mac and
[uv](https://docs.astral.sh/uv/). Pair the display in System Settings >
Bluetooth, close the Divoom phone app, and then:

    uv run eightpuzzle_pixoo.py

Press Ctrl-C to stop it. Add `--help` to see the options, such as
`--brightness 50`. It has the same `settings` at the top as `eightpuzzle.js`.
