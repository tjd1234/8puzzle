# 8-puzzle

[See it running here.](https://tjd1234.github.io/8puzzle/)

A constantly moving 8-puzzle, drawn on a 32 x 32 grid of pixels that look like
the LEDs of a PIXOO-MAX display. It runs forever in three modes:

- **scrambling**: random tiles slide into the blank, never undoing the last
  move, until the puzzle is 20 to 26 moves from solved
- **solving**: tiles slowly slide back to the solved position, by a shortest
  possible route
- **admiring**: the solved puzzle stays still for a few seconds while the
  backs of the tiles fade away, leaving just the digits on black; they fade
  back in just before scrambling starts again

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

Only part 3 knows about the web page. To drive a real display, keep parts 1
and 2, and replace the canvas display with code that sends each framebuffer to
the device whenever `animation.update(now)` returns true. Check how your model
is controlled first; I believe the PIXOO-MAX uses Bluetooth rather than the
Wi-Fi HTTP interface of some other Divoom displays.
